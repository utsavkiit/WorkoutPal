-- Medications and supplements the user takes. Temporal and append-only, like user_goals:
-- a newer row for the same item_id supersedes the older one from its valid_from day on,
-- and active = false stops the item. Doses are not logged; they are assumed taken as set.
create table public.user_regimen (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null,
  kind text not null check (kind in ('medication', 'supplement')),
  name text not null check (name <> ''),
  dose_amount double precision not null check (dose_amount > 0),
  dose_unit text not null check (dose_unit <> ''),
  frequency text not null check (frequency in ('daily', 'weekdays', 'interval', 'as_needed')),
  times_per_day smallint not null check (times_per_day between 1 and 24),
  weekdays smallint[] not null default '{}' check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  interval_days smallint check (interval_days between 2 and 365),
  interval_from date,
  note text,
  nutrients jsonb not null default '{}' check (jsonb_typeof(nutrients) = 'object'),
  active boolean not null,
  valid_from date not null,
  created_at timestamptz not null,
  check ((frequency = 'weekdays') = (cardinality(weekdays) > 0)),
  check ((frequency = 'interval') = (interval_days is not null and interval_from is not null))
);
comment on table public.user_regimen is 'Medications and supplements, one row per version of an item. Append-only. There is no intake log: scheduled doses are assumed taken, not confirmed. Query user_regimen_periods for the period each version applied.';
comment on column public.user_regimen.item_id is 'Same for every version of one item.';
comment on column public.user_regimen.dose_amount is 'Amount in one dose, in dose_unit.';
comment on column public.user_regimen.times_per_day is 'Doses on each day it is taken. Not meaningful for as_needed.';
comment on column public.user_regimen.weekdays is '0 is Sunday. Only for frequency weekdays.';
comment on column public.user_regimen.interval_from is 'Day an every-interval_days schedule counts from.';
comment on column public.user_regimen.nutrients is 'Nutrients in one dose, keyed by the food_log_entries columns, including calories, protein_g, carbs_g and fat_g. Supplements only; a missing key is unknown, not zero.';
comment on column public.user_regimen.active is 'False means the item was stopped from valid_from.';
create index user_regimen_item on public.user_regimen(owner_id, item_id, valid_from, created_at);
alter table public.user_regimen enable row level security;
-- No update or delete: history cannot be rewritten from the app.
revoke all on public.user_regimen from anon, authenticated;
grant select, insert on public.user_regimen to authenticated;
create policy user_regimen_select on public.user_regimen for select to authenticated using ((select auth.uid()) = owner_id);
create policy user_regimen_insert on public.user_regimen for insert to authenticated with check ((select auth.uid()) = owner_id);

create view public.user_regimen_periods with (security_invoker = true) as
select *, lead(valid_from) over newer as valid_to, lead(id) over newer as superseded_by
from public.user_regimen
window newer as (partition by owner_id, item_id order by valid_from, created_at, id);
comment on view public.user_regimen_periods is 'Each version applied from valid_from up to, not including, valid_to. The current list is valid_to is null and active. Equal dates mean it was replaced the same day and never applied.';
revoke all on public.user_regimen_periods from anon, authenticated;
grant select on public.user_regimen_periods to authenticated;

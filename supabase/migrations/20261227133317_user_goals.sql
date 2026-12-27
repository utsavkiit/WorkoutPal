-- Temporal goals. Rows are append-only: a newer row for the same metric supersedes
-- the older one from its valid_from day on, and the older one stays as history.
-- A null target ends the goal.
create table public.user_goals (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  domain text not null check (domain in ('nutrition', 'strength')),
  metric text not null check (metric <> ''),
  target double precision check (target > 0),
  unit text not null,
  valid_from date not null,
  created_at timestamptz not null
);
create index user_goals_metric on public.user_goals(owner_id, domain, metric, valid_from, created_at);
alter table public.user_goals enable row level security;
-- No update or delete: history cannot be rewritten from the app.
revoke all on public.user_goals from anon, authenticated;
grant select, insert on public.user_goals to authenticated;
create policy user_goals_select on public.user_goals for select to authenticated using ((select auth.uid()) = owner_id);
create policy user_goals_insert on public.user_goals for insert to authenticated with check ((select auth.uid()) = owner_id);

-- Each goal with the period it applied: valid_from up to, not including, valid_to.
-- Null valid_to is the goal in force. Equal dates mean it was replaced the same day.
create view public.user_goal_periods with (security_invoker = true) as
select *, lead(valid_from) over newer as valid_to, lead(id) over newer as superseded_by
from public.user_goals
window newer as (partition by owner_id, domain, metric order by valid_from, created_at, id);
revoke all on public.user_goal_periods from anon, authenticated;
grant select on public.user_goal_periods to authenticated;

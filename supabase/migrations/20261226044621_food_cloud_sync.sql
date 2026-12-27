-- Shared USDA/branded reference foods stay on-device. Every log is a complete
-- nutrient snapshot, so it can restore without a catalog row or foreign key.
create table public.foods (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  source text not null default 'custom' check (source = 'custom'),
  fdc_id bigint, category text, brand text,
  serving_label text not null, serving_grams double precision,
  calories double precision not null, protein_g double precision not null,
  carbs_g double precision not null, fat_g double precision not null,
  archived boolean not null default false,
  created_at timestamptz not null, updated_at timestamptz not null
);
create index foods_owner on public.foods(owner_id);
create table public.food_log_entries (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  food_id uuid not null, food_name text not null,
  serving_label text not null, serving_grams double precision,
  quantity double precision not null check (quantity > 0),
  calories double precision not null, protein_g double precision not null,
  carbs_g double precision not null, fat_g double precision not null,
  meal text not null check (meal in ('breakfast','lunch','dinner','snack')),
  logged_on date not null,
  created_at timestamptz not null, updated_at timestamptz not null, deleted_at timestamptz
);
create index food_log_entries_owner_day on public.food_log_entries(owner_id, logged_on);
alter table public.foods enable row level security;
alter table public.food_log_entries enable row level security;
revoke all on public.foods, public.food_log_entries from anon, authenticated;
grant select, insert, update on public.foods, public.food_log_entries to authenticated;
create policy foods_select on public.foods for select to authenticated using ((select auth.uid()) = owner_id);
create policy foods_insert on public.foods for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy foods_update on public.foods for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy food_log_select on public.food_log_entries for select to authenticated using ((select auth.uid()) = owner_id);
create policy food_log_insert on public.food_log_entries for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy food_log_update on public.food_log_entries for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

-- Outbox replay is idempotent and older offline snapshots cannot resurrect a
-- deletion/archive. A newer Undo remains an ordinary timestamped update.
create function public.keep_newest_food_snapshot() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Food owner cannot change' using errcode = '42501';
  end if;
  if new.updated_at <= old.updated_at then return old; end if;
  new.created_at := old.created_at;
  return new;
end;
$$;
revoke all on function public.keep_newest_food_snapshot() from public, anon, authenticated;
create trigger foods_keep_newest before update on public.foods for each row execute function public.keep_newest_food_snapshot();
create trigger food_log_keep_newest before update on public.food_log_entries for each row execute function public.keep_newest_food_snapshot();

-- Two people who both agree can see each other's food log and add food to it.
-- Nothing else is shared: workouts, goals, custom foods and coaching keep their
-- owner-only policies.
create table public.friendships (
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  name_a text not null check (char_length(name_a) between 1 and 40),
  name_b text not null check (char_length(name_b) between 1 and 40),
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  -- One row per pair, whoever sent the invite.
  check (user_a < user_b)
);
create index friendships_user_b on public.friendships(user_b);
alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;
-- No insert or update: a friendship only comes from accepting an invite.
grant select, delete on public.friendships to authenticated;
create policy friendships_select on public.friendships for select to authenticated using ((select auth.uid()) in (user_a, user_b));
create policy friendships_delete on public.friendships for delete to authenticated using ((select auth.uid()) in (user_a, user_b));

-- One live, single-use code per person. Reached only through the functions below.
create table public.friend_invites (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  name text not null check (char_length(name) between 1 and 40),
  expires_at timestamptz not null
);
alter table public.friend_invites enable row level security;
revoke all on public.friend_invites from anon, authenticated;

-- A new code replaces the previous one.
create function public.create_friend_invite(p_name text) returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  caller uuid := auth.uid();
  -- 48 random bits from a version 4 UUID.
  fresh text := upper(left(replace(gen_random_uuid()::text, '-', ''), 12));
begin
  if caller is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  return query
    insert into public.friend_invites as i (owner_id, code, name, expires_at)
    values (caller, fresh, btrim(p_name), now() + interval '7 days')
    on conflict (owner_id) do update set code = excluded.code, name = excluded.name, expires_at = excluded.expires_at
    returning i.code, i.expires_at;
end;
$$;

create function public.accept_friend_invite(p_code text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  invite public.friend_invites;
begin
  if caller is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select * into invite from public.friend_invites
  where code = upper(regexp_replace(p_code, '[^0-9A-Za-z]', '', 'g')) and expires_at > now()
  for update;
  if not found then raise exception 'invite_not_found' using errcode = '22023'; end if;
  if invite.owner_id = caller then raise exception 'invite_is_own' using errcode = '22023'; end if;
  insert into public.friendships (user_a, user_b, name_a, name_b)
  values (
    least(caller, invite.owner_id), greatest(caller, invite.owner_id),
    case when caller < invite.owner_id then btrim(p_name) else invite.name end,
    case when caller < invite.owner_id then invite.name else btrim(p_name) end
  )
  on conflict (user_a, user_b) do update set name_a = excluded.name_a, name_b = excluded.name_b;
  delete from public.friend_invites where owner_id = invite.owner_id;
end;
$$;
revoke all on function public.create_friend_invite(text), public.accept_friend_invite(text, text) from public, anon, authenticated;
grant execute on function public.create_friend_invite(text), public.accept_friend_invite(text, text) to authenticated;

-- Null means the owner logged it. The name is kept so the label survives a disconnect.
alter table public.food_log_entries
  add column added_by uuid references auth.users(id) on delete set null,
  add column added_by_name text;

-- The server decides who added an entry; the app's value is never trusted.
create function public.stamp_food_log_author() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  caller uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if caller is null then return new; end if;
    if caller = new.owner_id then
      new.added_by := null;
      new.added_by_name := null;
    else
      new.added_by := caller;
      new.added_by_name := (
        select case when f.user_a = caller then f.name_a else f.name_b end
        from public.friendships f
        where f.user_a = least(caller, new.owner_id) and f.user_b = greatest(caller, new.owner_id)
      );
    end if;
    return new;
  end if;
  if caller is null then return new; end if;
  -- Once the owner or the friend removes an entry, the friend cannot bring it back.
  if caller <> old.owner_id and old.deleted_at is not null then return old; end if;
  new.added_by := old.added_by;
  new.added_by_name := old.added_by_name;
  return new;
end;
$$;
revoke all on function public.stamp_food_log_author() from public, anon, authenticated;
-- Runs before food_log_keep_newest (triggers fire in name order).
create trigger food_log_author before insert or update on public.food_log_entries for each row execute function public.stamp_food_log_author();

-- A friend reads the whole food log, adds to it, and changes only what they added.
create policy food_log_friend_select on public.food_log_entries for select to authenticated using (
  owner_id in (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end from public.friendships f where (select auth.uid()) in (f.user_a, f.user_b))
);
create policy food_log_friend_insert on public.food_log_entries for insert to authenticated with check (
  added_by = (select auth.uid())
  and owner_id in (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end from public.friendships f where (select auth.uid()) in (f.user_a, f.user_b))
);
create policy food_log_friend_update on public.food_log_entries for update to authenticated using (
  added_by = (select auth.uid())
  and owner_id in (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end from public.friendships f where (select auth.uid()) in (f.user_a, f.user_b))
) with check (
  added_by = (select auth.uid())
  and owner_id in (select case when f.user_a = (select auth.uid()) then f.user_b else f.user_a end from public.friendships f where (select auth.uid()) in (f.user_a, f.user_b))
);

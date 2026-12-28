-- Weekly mobility plans, the moves they can use, and finished mobility sessions.
begin;

-- Every stretch and drill the app has a picture for. Plans can only name these ids.
create table public.mobility_moves (
  id text primary key,
  name text not null unique,
  area text not null,
  kind text not null check (kind in ('hold', 'reps')),
  each_side boolean not null,
  cue text not null
);
insert into public.mobility_moves (id, name, area, kind, each_side, cue) values
  ('calf-stretch', 'Calf stretch', 'Ankles', 'hold', true, 'Hands on the wall, back leg straight, heel down.'),
  ('ankle-rocks', 'Ankle rocks', 'Ankles', 'reps', true, 'Half kneeling, drive your front knee past your toes and back. Keep the heel down.'),
  ('standing-forward-fold', 'Standing forward fold', 'Hamstrings', 'hold', false, 'Hinge at the hips and let your head hang. Bend your knees a little if you need to.'),
  ('seated-forward-fold', 'Seated forward fold', 'Hamstrings', 'hold', false, 'Legs long, reach toward your toes with a long back.'),
  ('half-kneeling-hamstring', 'Half-kneeling hamstring stretch', 'Hamstrings', 'hold', true, 'Front leg straight, toes up. Push your hips back and lean forward.'),
  ('downward-dog', 'Downward dog', 'Hamstrings', 'hold', false, 'Hips high, press your chest back and your heels toward the floor.'),
  ('hip-flexor-stretch', 'Hip flexor stretch', 'Hips', 'hold', true, 'Half kneeling, squeeze the glute of your back leg and shift forward.'),
  ('couch-stretch', 'Couch stretch', 'Hips', 'hold', true, 'Back shin up the wall, front foot flat. Stand tall through your chest.'),
  ('standing-quad-stretch', 'Standing quad stretch', 'Hips', 'hold', true, 'Hold your foot behind you, knees together, hips tucked under.'),
  ('deep-squat-hold', 'Deep squat hold', 'Hips', 'hold', false, 'Heels down, chest up. Press your knees out with your elbows.'),
  ('figure-four-stretch', 'Figure four stretch', 'Hips', 'hold', true, 'On your back, ankle over the other knee. Pull that thigh toward you.'),
  ('butterfly-stretch', 'Butterfly stretch', 'Hips', 'hold', false, 'Soles together, sit tall and let your knees drop.'),
  ('leg-swings', 'Leg swings', 'Hips', 'reps', true, 'Hold the wall and swing one leg forward and back. Stay tall.'),
  ('glute-bridge', 'Glute bridge', 'Hips', 'reps', false, 'Press through your heels, lift your hips and squeeze. Lower slowly.'),
  ('childs-pose', 'Child''s pose', 'Back', 'hold', false, 'Sit back on your heels, reach long and breathe into your back.'),
  ('cobra-stretch', 'Cobra stretch', 'Back', 'hold', false, 'Hips on the floor, press your chest up gently and look ahead.'),
  ('standing-side-bend', 'Standing side bend', 'Back', 'hold', true, 'Reach up and over. Keep both feet flat and your hips level.'),
  ('cat-cow', 'Cat-cow', 'Back', 'reps', false, 'On hands and knees, round your back up, then let it sink. Move with your breath.'),
  ('upper-back-rotation', 'Upper back rotation', 'Back', 'reps', true, 'On hands and knees, reach one arm to the ceiling and follow it with your eyes.'),
  ('chest-stretch', 'Wall chest stretch', 'Shoulders', 'hold', true, 'Hand on the wall behind you at shoulder height. Turn your chest away.'),
  ('lat-stretch', 'Wall lat stretch', 'Shoulders', 'hold', false, 'Hands on the wall, hips back. Let your chest sink between your arms.'),
  ('arm-circles', 'Arm circles', 'Shoulders', 'reps', false, 'Big slow circles, arms long. Go backward for half of them.'),
  ('wall-slides', 'Wall slides', 'Shoulders', 'reps', false, 'Forearms on the wall, slide them up and down without shrugging.');
alter table public.mobility_moves enable row level security;
revoke all on public.mobility_moves from anon, authenticated;
grant select on public.mobility_moves to authenticated;
grant all on public.mobility_moves to service_role;
create policy mobility_moves_read on public.mobility_moves for select to authenticated using (true);

-- Immutable, like training_plans. To change a plan, insert a new one with a later createdAt.
create table public.mobility_plans (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,
  check (coalesce(payload->>'id' = id::text and payload->>'version' = '1', false))
);
create index mobility_plans_owner on public.mobility_plans(owner_id);
alter table public.mobility_plans enable row level security;
revoke all on public.mobility_plans from anon, authenticated;
grant select, insert on public.mobility_plans to authenticated;
grant all on public.mobility_plans to service_role;
create policy mobility_plans_select on public.mobility_plans for select to authenticated using ((select auth.uid()) = owner_id);
create policy mobility_plans_insert on public.mobility_plans for insert to authenticated with check ((select auth.uid()) = owner_id);

-- True for a JSON whole number from low to high. Never raises, whatever the value is.
create function public.mobility_whole_number(value jsonb, low integer, high integer) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric between low and high and (value #>> '{}')::numeric % 1 = 0 else false end;
$$;

-- Mirrors mobilityPlanError in src/mobility/model.ts, so a plan the app cannot show is refused when it is written.
create function public.validate_mobility_plan() returns trigger language plpgsql set search_path = '' as $$
declare s jsonb; m jsonb; known public.mobility_moves; ids text[] := '{}'; p jsonb := new.payload;
begin
  if tg_op = 'UPDATE' then raise exception 'Mobility plans are immutable. Insert a new plan with a later createdAt.'; end if;
  if coalesce(length(btrim(p->>'name')), 0) not between 1 and 100 or length(p->>'name') > 100 then raise exception 'name must be 1 to 100 characters'; end if;
  if coalesce(jsonb_typeof(p->'rationale'), '') <> 'string' then raise exception 'rationale must be text'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p->>'timezone') then raise exception 'timezone must be an IANA name such as America/New_York'; end if;
  if not coalesce(p->>'effectiveWeek' ~ '^\d{4}-\d{2}-\d{2}$', false) or extract(isodow from (p->>'effectiveWeek')::date) <> 1 then raise exception 'effectiveWeek must be a Monday as YYYY-MM-DD'; end if;
  if not coalesce(p->>'createdAt' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$', false) then raise exception 'createdAt must be a time such as 2026-12-28T16:00:00.000Z'; end if;
  perform (p->>'createdAt')::timestamptz;
  if coalesce(jsonb_typeof(p->'sessions'), '') <> 'array' or jsonb_array_length(p->'sessions') not between 1 and 14 then raise exception 'sessions must hold 1 to 14 sessions'; end if;
  for s in select value from jsonb_array_elements(p->'sessions') loop
    if coalesce(jsonb_typeof(s->'id'), '') <> 'string' or btrim(s->>'id') = '' or length(s->>'id') > 100 or s->>'id' = any(ids) then raise exception 'Each session needs its own id'; end if;
    ids := array_append(ids, s->>'id');
    if coalesce(jsonb_typeof(s->'name'), '') <> 'string' or btrim(s->>'name') = '' or length(s->>'name') > 100 then raise exception 'Session % needs a name of 1 to 100 characters', s->>'id'; end if;
    if coalesce(jsonb_typeof(s->'moves'), '') <> 'array' or jsonb_array_length(s->'moves') not between 1 and 15 then raise exception 'Session % must hold 1 to 15 moves', s->>'id'; end if;
    for m in select value from jsonb_array_elements(s->'moves') loop
      select * into known from public.mobility_moves where id = m->>'moveId';
      if not found then raise exception 'Unknown moveId %. Use an id from mobility_moves.', m->>'moveId'; end if;
      if not public.mobility_whole_number(m->'sets', 1, 10) then raise exception '% needs sets from 1 to 10', known.id; end if;
      if known.kind = 'hold' and (not public.mobility_whole_number(m->'seconds', 5, 600) or m->>'reps' is not null) then raise exception '% is a hold: give seconds from 5 to 600 and no reps', known.id; end if;
      if known.kind = 'reps' and (not public.mobility_whole_number(m->'reps', 1, 100) or m->>'seconds' is not null) then raise exception '% is a drill: give reps from 1 to 100 and no seconds', known.id; end if;
    end loop;
  end loop;
  return new;
end $$;
create trigger validate_mobility_plan before insert or update on public.mobility_plans for each row execute function public.validate_mobility_plan();

-- One row per finished session. `moves` holds, for each planned move, the planned dose, completedSets and every completed hold or set.
create table public.mobility_sessions (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null,
  plan_session_id text not null,
  week_start date not null,
  name text not null check (length(name) between 1 and 100),
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at >= started_at),
  active_seconds integer not null check (active_seconds >= 0),
  moves jsonb not null check (jsonb_typeof(moves) = 'array'),
  note text check (length(note) <= 500),
  updated_at timestamptz not null,
  deleted_at timestamptz
);
create index mobility_sessions_owner on public.mobility_sessions(owner_id, week_start);
alter table public.mobility_sessions enable row level security;
revoke all on public.mobility_sessions from anon, authenticated;
grant select, insert, update on public.mobility_sessions to authenticated;
grant all on public.mobility_sessions to service_role;
create policy mobility_sessions_select on public.mobility_sessions for select to authenticated using ((select auth.uid()) = owner_id);
create policy mobility_sessions_insert on public.mobility_sessions for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy mobility_sessions_update on public.mobility_sessions for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

commit;

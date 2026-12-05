begin;
create table public.training_plans (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 payload jsonb not null, unique(owner_id,id),
 check (coalesce(payload->>'id'=id::text and payload->>'version'='1',false))
);
create table public.coach_plan_runs (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 payload jsonb not null, unique(owner_id,id),
 check (coalesce(payload->>'id'=id::text and payload->>'version'='1' and payload->>'status' in ('processing','succeeded','failed'),false))
);
create table public.coach_plan_decisions (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
 plan_id uuid, payload jsonb not null,
 foreign key(owner_id,id) references public.coach_plan_runs(owner_id,id) on delete cascade,
 foreign key(owner_id,plan_id) references public.training_plans(owner_id,id) on delete cascade,
 check (coalesce(payload->>'id'=id::text and payload->>'status' in ('accepted','declined'),false)),
 check ((payload->>'status'='accepted' and plan_id is not null and payload->>'planId'=plan_id::text)
     or (payload->>'status'='declined' and plan_id is null and payload->'planId'='null'::jsonb))
);
create index coach_plan_runs_owner_created on public.coach_plan_runs(owner_id,(payload->>'createdAt'));
create index coach_plan_decisions_owner on public.coach_plan_decisions(owner_id);
alter table public.training_plans enable row level security;
alter table public.coach_plan_runs enable row level security;
alter table public.coach_plan_decisions enable row level security;
revoke all on public.training_plans,public.coach_plan_runs,public.coach_plan_decisions from anon,authenticated;
grant select,insert on public.training_plans,public.coach_plan_decisions to authenticated;
grant select on public.coach_plan_runs to authenticated;
grant all on public.training_plans,public.coach_plan_runs,public.coach_plan_decisions to service_role;
create policy own_plans_read on public.training_plans for select to authenticated using(owner_id=(select auth.uid()));
create policy own_plans_insert on public.training_plans for insert to authenticated with check(owner_id=(select auth.uid()));
create policy own_runs_read on public.coach_plan_runs for select to authenticated using(owner_id=(select auth.uid()));
create policy own_decisions_read on public.coach_plan_decisions for select to authenticated using(owner_id=(select auth.uid()));
create policy own_decisions_insert on public.coach_plan_decisions for insert to authenticated with check(owner_id=(select auth.uid()));

create function public.validate_training_plan() returns trigger language plpgsql set search_path='' as $$
declare d jsonb; e jsonb; ids text[] := '{}'; r jsonb;
begin
 if tg_op='UPDATE' then raise exception 'Training plans are immutable'; end if;
 if coalesce(jsonb_typeof(new.payload->'days'),'')<>'array' or jsonb_array_length(new.payload->'days') not between 1 and 7
 or coalesce(length(btrim(new.payload->>'name')),0) not between 1 and 100
 or not exists(select 1 from pg_timezone_names where name=new.payload->>'timezone')
 or not coalesce(new.payload->>'effectiveWeek' ~ '^\d{4}-\d{2}-\d{2}$',false)
 or new.payload->>'createdAt' is null
 or extract(isodow from (new.payload->>'effectiveWeek')::date)<>1 then raise exception 'Invalid training plan'; end if;
 for d in select value from jsonb_array_elements(new.payload->'days') loop
  if coalesce(d->>'id','')='' or d->>'id'=any(ids) or coalesce(length(btrim(d->>'name')),0) not between 1 and 100
  or coalesce(jsonb_typeof(d->'exercises'),'')<>'array' or jsonb_array_length(d->'exercises') not between 1 and 12 then raise exception 'Invalid plan day'; end if;
  ids:=array_append(ids,d->>'id');
  for e in select value from jsonb_array_elements(d->'exercises') loop
   if not coalesce((e->>'setCount')::integer between 1 and 10,false) or not exists(select 1 from public.exercises x where x.id=(e->>'exerciseId')::uuid and (x.owner_id is null or x.owner_id=new.owner_id) and x.name=e->>'name' and x.type=e->>'type') then raise exception 'Invalid or unavailable plan exercise'; end if;
  end loop;
 end loop;
 if new.payload->>'sourceRunId' is not null then
  select payload into r from public.coach_plan_runs where id=(new.payload->>'sourceRunId')::uuid and owner_id=new.owner_id;
  if r is null or r->>'status'<>'succeeded' or r->>'replayOf' is not null
   or r->'proposal'->>'rationale' is distinct from new.payload->>'rationale'
   or r->'proposal'->'days'<>new.payload->'days' or r->'proposal'->>'name'<>new.payload->>'name'
   or new.id::text<>new.payload->>'sourceRunId' then raise exception 'Plan must match an owned original recommendation'; end if;
 end if;
 return new;
end $$;
create trigger validate_training_plan before insert or update on public.training_plans for each row execute function public.validate_training_plan();
create function public.validate_plan_decision() returns trigger language plpgsql set search_path='' as $$
declare r jsonb;
begin
 select payload into r from public.coach_plan_runs where id=new.id and owner_id=new.owner_id;
 if r is null or r->>'status'<>'succeeded' or r->>'replayOf' is not null or new.payload->>'decidedAt' is null then raise exception 'An owned completed original recommendation is required'; end if;
 if new.payload->>'status'='accepted' and (new.plan_id<>new.id or not exists(select 1 from public.training_plans p where p.id=new.plan_id and p.owner_id=new.owner_id and p.payload->>'sourceRunId'=new.id::text)) then raise exception 'Acceptance must reference the recommended plan'; end if;
 return new;
end $$;
create trigger validate_plan_decision before insert on public.coach_plan_decisions for each row execute function public.validate_plan_decision();
create function public.protect_plan_run() returns trigger language plpgsql set search_path='' as $$
begin
 if old.owner_id<>new.owner_id or old.id<>new.id or old.payload->>'status'<>'processing' then raise exception 'Completed generation records are immutable'; end if;
 if old.payload->'input'<>new.payload->'input' or old.payload->'messages'<>new.payload->'messages' then raise exception 'Generation inputs are immutable'; end if;
 return new;
end $$;
create trigger protect_plan_run before update on public.coach_plan_runs for each row execute function public.protect_plan_run();
alter table public.workout_sessions add column plan_assignment jsonb;
create function public.validate_workout_plan_assignment() returns trigger language plpgsql set search_path='' as $$
declare p jsonb;
begin
 if tg_op='UPDATE' and old.plan_assignment is not null and new.plan_assignment is null then raise exception 'Workout plan association cannot be removed'; end if;
 if new.plan_assignment is null then return new; end if;
 if tg_op='UPDATE' and old.plan_assignment is not null then
  if old.plan_assignment<>new.plan_assignment or old.owner_id<>new.owner_id then raise exception 'Workout plan association is immutable'; end if;
  return new;
 end if;
 select payload into p from public.training_plans where id=(new.plan_assignment->>'planId')::uuid and owner_id=new.owner_id;
 if p is null or p->>'timezone'<>new.plan_assignment->>'timezone'
 or extract(isodow from (new.plan_assignment->>'weekStart')::date)<>1
 or not exists(select 1 from jsonb_array_elements(p->'days') d where d->>'id'=new.plan_assignment->>'dayId') then raise exception 'Workout requires an owned plan day'; end if;
 return new;
end $$;
create trigger validate_workout_plan_assignment before insert or update on public.workout_sessions for each row execute function public.validate_workout_plan_assignment();

create function public.adopt_training_plan(p_plan jsonb,p_decision jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare existing jsonb; owner uuid := auth.uid(); run jsonb;
begin
 if owner is null then raise exception 'Authentication required'; end if;
 select payload into run from public.coach_plan_runs where id=(p_decision->>'id')::uuid and owner_id=owner;
 if run is null or run->>'status'<>'succeeded' or run->>'replayOf' is not null then raise exception 'Owned recommendation required'; end if;
 select payload into existing from public.coach_plan_decisions where id=(p_decision->>'id')::uuid and owner_id=owner;
 if existing is not null then
  if existing<>p_decision then raise exception 'Recommendation already decided differently'; end if;
  return;
 end if;
 if p_plan is not null and p_plan<>'null'::jsonb then
  insert into public.training_plans(id,owner_id,payload) values((p_plan->>'id')::uuid,owner,p_plan) on conflict(id) do nothing;
  select payload into existing from public.training_plans where id=(p_plan->>'id')::uuid and owner_id=owner;
  if existing is distinct from p_plan then raise exception 'Conflicting plan adoption'; end if;
 end if;
 insert into public.coach_plan_decisions(id,owner_id,plan_id,payload) values((p_decision->>'id')::uuid,owner,(p_decision->>'planId')::uuid,p_decision);
end $$;
revoke all on function public.adopt_training_plan(jsonb,jsonb) from public,anon;
grant execute on function public.adopt_training_plan(jsonb,jsonb) to authenticated;
-- Reuse existing account-wide coaching deletion, adding the new derived records.
-- Existing adopted training plans remain user-owned training artifacts, like saved routines.
create or replace function public.delete_my_coaching_data() returns void language plpgsql security definer set search_path='' as $$
declare caller uuid := (select auth.uid()); begin
  if caller is null then raise exception 'Authentication required'; end if;
  delete from public.coach_plan_decisions where owner_id=caller;
  delete from public.coach_plan_runs where owner_id=caller;
  delete from public.coach_fact_evidence where owner_id=caller;
  delete from public.coach_memory_candidates where owner_id=caller;
  delete from public.coach_memory_episodes where owner_id=caller;
  delete from public.coach_chat_sessions where owner_id=caller;
  delete from public.coach_session_summaries where owner_id=caller;
  delete from public.coach_memories where owner_id=caller;
  delete from public.coaching_agent_credentials where owner_id=caller;
  delete from public.coach_routine_proposals where owner_id=caller;
  delete from public.coach_review_feedback where owner_id=caller;
  delete from public.coaching_generation_requests where owner_id=caller;
  delete from public.coach_reviews where owner_id=caller;
  delete from public.coaching_check_ins where owner_id=caller;
  delete from public.coaching_profiles where owner_id=caller;
end; $$;
revoke all on function public.delete_my_coaching_data() from public, anon;
grant execute on function public.delete_my_coaching_data() to authenticated;

create table public.workout_deletions (
 id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade, deleted_at timestamptz not null default now()
);
create index workout_deletions_owner on public.workout_deletions(owner_id);
alter table public.workout_deletions enable row level security;
revoke all on public.workout_deletions from public,anon,authenticated;
grant select,insert on public.workout_deletions to authenticated;
grant all on public.workout_deletions to service_role;
create policy own_workout_deletions_read on public.workout_deletions for select to authenticated using(owner_id=(select auth.uid()));
create policy own_workout_deletions_insert on public.workout_deletions for insert to authenticated with check(owner_id=(select auth.uid()) and exists(select 1 from public.workout_sessions s where s.id=workout_deletions.id and s.owner_id=(select auth.uid())));
create function public.delete_training_workout(p_id uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if exists(select 1 from public.workout_sessions where id=p_id and owner_id=auth.uid()) then
  insert into public.workout_deletions(id,owner_id) values(p_id,auth.uid()) on conflict(id) do nothing;
  delete from public.workout_sessions where id=p_id and owner_id=auth.uid();
 end if;
end $$;
revoke all on function public.delete_training_workout(uuid) from public,anon;
grant execute on function public.delete_training_workout(uuid) to authenticated;

commit;

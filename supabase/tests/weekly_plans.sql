-- Rollback-only fixtures: user records and recommendations never persist.
begin;
insert into auth.users(id) values('93000000-0000-4000-8000-000000000001'),('93000000-0000-4000-8000-000000000002');
create function pg_temp.plan_fixture(plan_id text) returns jsonb language sql as $$
 select jsonb_build_object('version',1,'id',plan_id,'name','Weekly fixture','timezone','UTC','effectiveWeek','2026-11-30','createdAt','2026-12-04T12:00:00Z','sourceRunId',null,'rationale','Created by you','days',jsonb_build_array(jsonb_build_object('id','day-1','name','Press','rationale','Practice','evidenceWorkoutIds','[]'::jsonb,'exercises',jsonb_build_array(jsonb_build_object('exerciseId','00000000-0000-4000-8000-000000000001','name','Barbell Bench Press','type','weighted','setCount',3)))));
$$;
insert into public.training_plans(id,owner_id,payload) select ('94000000-0000-4000-8000-00000000000'||n)::uuid,('93000000-0000-4000-8000-00000000000'||n)::uuid,pg_temp.plan_fixture('94000000-0000-4000-8000-00000000000'||n) from generate_series(1,2)n;
insert into public.coach_plan_runs(id,owner_id,payload) select ('95000000-0000-4000-8000-00000000000'||n)::uuid,('93000000-0000-4000-8000-00000000000'||n)::uuid,jsonb_build_object('version',1,'id','95000000-0000-4000-8000-00000000000'||n,'status','succeeded','replayOf',null,'proposal',jsonb_build_object('name','Weekly fixture','rationale','Created by you','days',pg_temp.plan_fixture('unused')->'days')) from generate_series(1,2)n;
set local role authenticated;
select set_config('request.jwt.claim.sub','93000000-0000-4000-8000-000000000001',true);
do $$
begin
 if (select count(*) from public.training_plans)<>1 then raise exception 'Plan ownership visibility failed'; end if;
 if (select count(*) from public.coach_plan_runs)<>1 then raise exception 'Audit ownership visibility failed'; end if;
 begin
  insert into public.training_plans(id,owner_id,payload) values('96000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000002',pg_temp.plan_fixture('96000000-0000-4000-8000-000000000001'));
  raise exception 'Cross-owner plan accepted';
 exception when insufficient_privilege then null; end;
 begin
  update public.training_plans set owner_id='93000000-0000-4000-8000-000000000002';
  raise exception 'Plan update permission granted';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.coach_plan_runs(id,owner_id,payload) values('96000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','{}');
  raise exception 'Client can forge generation records';
 exception when insufficient_privilege then null; end;
 begin
  insert into public.workout_sessions(id,owner_id,name,status,started_at,updated_at,plan_assignment) values('97000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','Bad','completed',now(),now(),'{"planId":"94000000-0000-4000-8000-000000000002","dayId":"day-1","weekStart":"2026-11-30","timezone":"UTC"}');
  raise exception 'Cross-owner assignment accepted';
 exception when raise_exception then if sqlerrm not like 'Workout requires an owned plan day%' then raise; end if; end;
end $$;
select public.adopt_training_plan(pg_temp.plan_fixture('95000000-0000-4000-8000-000000000001')||'{"sourceRunId":"95000000-0000-4000-8000-000000000001"}'::jsonb,'{"id":"95000000-0000-4000-8000-000000000001","status":"accepted","planId":"95000000-0000-4000-8000-000000000001","decidedAt":"2026-12-04T12:00:00Z"}');
select public.adopt_training_plan(pg_temp.plan_fixture('95000000-0000-4000-8000-000000000001')||'{"sourceRunId":"95000000-0000-4000-8000-000000000001"}'::jsonb,'{"id":"95000000-0000-4000-8000-000000000001","status":"accepted","planId":"95000000-0000-4000-8000-000000000001","decidedAt":"2026-12-04T12:00:00Z"}');
do $$ begin
 if (select count(*) from public.coach_plan_decisions)<>1 then raise exception 'Duplicate adoption'; end if;
 begin
 perform public.adopt_training_plan(null,'{"id":"95000000-0000-4000-8000-000000000001","status":"declined","planId":null,"decidedAt":"2026-12-04T13:00:00Z"}');
 raise exception 'Conflicting adoption accepted';
 exception when raise_exception then if sqlerrm not like 'Recommendation already decided differently%' then raise; end if; end;
end $$;
insert into public.workout_sessions(id,owner_id,name,status,started_at,ended_at,updated_at,plan_assignment) values('97000000-0000-4000-8000-000000000001','93000000-0000-4000-8000-000000000001','Good','completed',now(),now(),now(),'{"planId":"94000000-0000-4000-8000-000000000001","dayId":"day-1","weekStart":"2026-11-30","timezone":"UTC"}');
select public.delete_training_workout('97000000-0000-4000-8000-000000000001');
do $$ begin
 begin
  insert into public.workout_sessions(id,owner_id,name,status,started_at,ended_at,updated_at)
  values('97000000-0000-4000-8000-000000000001',auth.uid(),'Stale offline copy','completed',now(),now(),now());
  raise exception 'Deleted workout was resurrected';
 exception when raise_exception then
  if sqlerrm <> 'Workout has been deleted' then raise; end if;
 end;
end $$;

do $$ begin
 insert into public.training_plans(id,owner_id,payload) values('94000000-0000-4000-8000-000000000009','93000000-0000-4000-8000-000000000001', pg_temp.plan_fixture('94000000-0000-4000-8000-000000000009') || jsonb_build_object('days', jsonb_build_array(
   jsonb_build_object('id','day-1','name','Press','rationale','Practice','evidenceWorkoutIds','[]'::jsonb,'exercises',jsonb_build_array(jsonb_build_object('exerciseId','00000000-0000-4000-8000-000000000001','name','Barbell Bench Press','type','weighted','setCount',3))),
   jsonb_build_object('id','day-2','name','Pull','rationale','Practice','evidenceWorkoutIds','[]'::jsonb,'exercises',jsonb_build_array(jsonb_build_object('exerciseId','00000000-0000-4000-8000-000000000001','name','Barbell Bench Press','type','weighted','setCount',3)))
 )));
 insert into public.workout_sessions(id,owner_id,name,status,started_at,ended_at,updated_at,plan_assignment) values('97000000-0000-4000-8000-000000000002','93000000-0000-4000-8000-000000000001','Link me','completed',now(),now(),now(),'{"planId":"94000000-0000-4000-8000-000000000009","dayId":"day-1","weekStart":"2026-11-30","timezone":"UTC"}');
 -- Owner can unlink and relink a workout (previously immutable).
 update public.workout_sessions set plan_assignment=null where id='97000000-0000-4000-8000-000000000002';
 update public.workout_sessions set plan_assignment='{"planId":"94000000-0000-4000-8000-000000000009","dayId":"day-2","weekStart":"2026-11-30","timezone":"UTC"}' where id='97000000-0000-4000-8000-000000000002';
 if (select plan_assignment->>'dayId' from public.workout_sessions where id='97000000-0000-4000-8000-000000000002') <> 'day-2' then raise exception 'Workout relink failed'; end if;
 begin
  update public.workout_sessions set plan_assignment='{"planId":"94000000-0000-4000-8000-000000000002","dayId":"day-1","weekStart":"2026-11-30","timezone":"UTC"}' where id='97000000-0000-4000-8000-000000000002';
  raise exception 'Cross-owner reassignment accepted';
 exception when raise_exception then if sqlerrm not like 'Workout requires an owned plan day%' then raise; end if; end;
end $$;

do $$ begin if (select count(*) from public.workout_deletions)<>1 then raise exception 'Missing deletion tombstone'; end if; end $$;
select public.delete_my_coaching_data();
do $$ begin
 if (select count(*) from public.coach_plan_runs)<>0 or (select count(*) from public.coach_plan_decisions)<>0 then raise exception 'Coaching deletion retained audit data'; end if;
 if (select count(*) from public.training_plans)<>3 then raise exception 'Coaching deletion removed adopted training artifacts'; end if;
end $$;
reset role;
do $$ begin if (select count(*) from public.coach_plan_runs where owner_id='93000000-0000-4000-8000-000000000002')<>1 then raise exception 'Deletion affected another owner'; end if; end $$;
rollback;

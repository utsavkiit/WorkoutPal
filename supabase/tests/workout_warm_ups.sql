-- Rollback-only checks for plan warm-ups and the moves saved with a workout. Safe against the linked project.
begin;
insert into auth.users(id) values ('ec000000-0000-4000-8000-000000000011'), ('ec000000-0000-4000-8000-000000000012');
create function pg_temp.plan(plan_id uuid, change jsonb) returns jsonb language sql as $$
  select jsonb_build_object('version',1,'id',plan_id,'name','Week','rationale','','timezone','UTC','effectiveWeek','2026-12-28','createdAt','2026-12-28T12:00:00Z','sourceRunId',null,
    'days',jsonb_build_array('{"id":"day-1","name":"Press","rationale":"","evidenceWorkoutIds":[],"exercises":[{"exerciseId":"00000000-0000-4000-8000-000000000001","name":"Barbell Bench Press","type":"weighted","setCount":3}]}'::jsonb || change));
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','ec000000-0000-4000-8000-000000000011',true);
do $$
declare owner uuid := 'ec000000-0000-4000-8000-000000000011'; plan uuid := 'ed000000-0000-4000-8000-000000000011'; bad jsonb; accepted boolean;
begin
  insert into public.training_plans values (plan, owner, pg_temp.plan(plan, '{"warmUp":[{"moveId":"march-in-place","sets":1,"reps":20},{"moveId":"arm-circles","sets":2,"reps":10}],"coolDown":[{"moveId":"chest-stretch","sets":1,"seconds":30}]}'));
  insert into public.training_plans values ('ed000000-0000-4000-8000-000000000012', owner, pg_temp.plan('ed000000-0000-4000-8000-000000000012', '{}'));
  foreach bad in array array[
    '{"warmUp":[]}', '{"warmUp":null}', '{"coolDown":"chest-stretch"}', '{"warmUp":["cat-cow"]}',
    '{"warmUp":[{"moveId":"made-up","sets":1,"reps":10}]}', '{"warmUp":[{"moveId":"cat-cow","reps":10}]}', '{"warmUp":[{"moveId":"cat-cow","sets":1,"seconds":30}]}',
    '{"coolDown":[{"moveId":"chest-stretch","sets":1,"seconds":"30"}]}', '{"coolDown":[{"moveId":"chest-stretch","sets":1,"seconds":30,"reps":5}]}',
    '{"warmUp":[{"moveId":"cat-cow","sets":1,"reps":10},{"moveId":"cat-cow","sets":1,"reps":8}]}'
  ]::jsonb[] loop
    accepted := true;
    begin insert into public.training_plans values ('ed000000-0000-4000-8000-000000000013', owner, pg_temp.plan('ed000000-0000-4000-8000-000000000013', bad));
    exception when raise_exception then accepted := false; end;
    if accepted then raise exception 'Bad warm-up accepted: %', bad; end if;
  end loop;

  insert into public.workout_sessions(id,owner_id,name,status,started_at,ended_at,updated_at,moves) values ('ee000000-0000-4000-8000-000000000011',owner,'Press','completed',now(),now(),now(),'{"warmUp":[{"moveId":"arm-circles","sets":1,"reps":10,"completedAt":"2026-12-28T12:00:00Z"}],"coolDown":[]}');
  -- Older app versions do not send the column.
  update public.workout_sessions set name = 'Renamed' where id = 'ee000000-0000-4000-8000-000000000011';
  if (select jsonb_array_length(moves->'warmUp') from public.workout_sessions where id = 'ee000000-0000-4000-8000-000000000011') <> 1 then raise exception 'Moves lost'; end if;
  insert into public.workout_sessions(id,owner_id,name,status,started_at,ended_at,updated_at) values ('ee000000-0000-4000-8000-000000000012',owner,'Old','completed',now(),now(),now());
  begin update public.workout_sessions set moves = '{"warmUp":[]}'; raise exception 'Incomplete moves accepted'; exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','ec000000-0000-4000-8000-000000000012',true);
do $$ begin if exists (select 1 from public.workout_sessions) or exists (select 1 from public.training_plans) then raise exception 'Another account can read these rows'; end if; end $$;
reset role;
select 'workout_warm_ups_passed' as result;
rollback;

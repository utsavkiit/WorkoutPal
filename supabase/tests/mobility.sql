-- Rollback-only checks for mobility plan validation, ownership and deletion. Safe against the linked project.
begin;
insert into auth.users(id) values ('ec000000-0000-4000-8000-000000000001'), ('ec000000-0000-4000-8000-000000000002');
create function pg_temp.plan(plan_id uuid, change jsonb) returns jsonb language sql as $$
  select jsonb_build_object('version',1,'id',plan_id,'name','Hips','rationale','Test','timezone','America/New_York','effectiveWeek','2026-12-28','createdAt','2026-12-28T12:00:00.000Z',
    'sessions','[{"id":"s1","name":"Hips","moves":[{"moveId":"calf-stretch","sets":2,"seconds":45},{"moveId":"cat-cow","sets":2,"reps":10}]}]'::jsonb) || change;
$$;
insert into public.mobility_plans values ('ed000000-0000-4000-8000-000000000002','ec000000-0000-4000-8000-000000000002',pg_temp.plan('ed000000-0000-4000-8000-000000000002','{}'));
set local role authenticated;
select set_config('request.jwt.claim.sub','ec000000-0000-4000-8000-000000000001',true);
do $$
declare owner uuid := 'ec000000-0000-4000-8000-000000000001'; bad jsonb; plan uuid := 'ed000000-0000-4000-8000-000000000001'; accepted boolean;
begin
  insert into public.mobility_plans values (plan, owner, pg_temp.plan(plan,'{}'));
  if (select count(*) from public.mobility_plans) <> 1 then raise exception 'Plan visibility failed'; end if;
  if (select count(*) from public.mobility_moves) < 20 then raise exception 'Moves missing'; end if;
  foreach bad in array array[
    '{"effectiveWeek":"2026-12-29"}', '{"timezone":"Nowhere"}', '{"createdAt":"today"}', '{"name":""}', '{"rationale":null}', '{"sessions":[]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"made-up","sets":1,"seconds":30}]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"calf-stretch","sets":2,"reps":10}]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"calf-stretch","sets":2,"seconds":"45"}]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"cat-cow","sets":1.5,"reps":10}]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"cat-cow","sets":1,"reps":10,"seconds":30}]}]}',
    '{"sessions":[{"id":"s1","name":"A","moves":[{"moveId":"cat-cow","sets":1,"reps":10}]},{"id":"s1","name":"B","moves":[{"moveId":"cat-cow","sets":1,"reps":10}]}]}'
  ]::jsonb[] loop
    accepted := true;
    begin insert into public.mobility_plans values ('ed000000-0000-4000-8000-000000000003', owner, pg_temp.plan('ed000000-0000-4000-8000-000000000003', bad));
    exception when raise_exception then accepted := false; end;
    if accepted then raise exception 'Bad plan accepted: %', bad; end if;
  end loop;
  begin update public.mobility_plans set payload = payload; raise exception 'Plan edit allowed'; exception when insufficient_privilege then null; end;
  begin insert into public.mobility_plans values ('ed000000-0000-4000-8000-000000000004','ec000000-0000-4000-8000-000000000002',pg_temp.plan('ed000000-0000-4000-8000-000000000004','{}')); raise exception 'Cross owner plan allowed'; exception when insufficient_privilege then null; end;

  insert into public.mobility_sessions values ('ee000000-0000-4000-8000-000000000001',owner,plan,'s1','2026-12-28','Hips','2026-12-28T12:00:00Z','2026-12-28T12:08:00Z',470,'[]','Tight',now(),null);
  update public.mobility_sessions set deleted_at = now(), updated_at = now();
  if (select count(*) from public.mobility_sessions where deleted_at is not null) <> 1 then raise exception 'Deletion not stored'; end if;
  begin insert into public.mobility_sessions values (gen_random_uuid(),'ec000000-0000-4000-8000-000000000002',plan,'s1','2026-12-28','Hips',now(),now(),1,'[]',null,now(),null); raise exception 'Cross owner session allowed'; exception when insufficient_privilege then null; end;
  begin update public.mobility_sessions set owner_id = 'ec000000-0000-4000-8000-000000000002'; raise exception 'Session handover allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.mobility_sessions; raise exception 'Hard delete allowed'; exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.mobility_plans; raise exception 'Anonymous plan read allowed'; exception when insufficient_privilege then null; end;
  begin perform * from public.mobility_sessions; raise exception 'Anonymous session read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'mobility_passed' as result;
rollback;

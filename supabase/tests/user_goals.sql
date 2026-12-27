-- Rollback-only checks for goal ownership, history and supersession. Safe against the linked project.
begin;
insert into auth.users(id) values ('fc000000-0000-4000-8000-000000000001'), ('fc000000-0000-4000-8000-000000000002');
insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at)
values ('fd000000-0000-4000-8000-000000000009','fc000000-0000-4000-8000-000000000002','nutrition','calories',1800,'kcal','2026-12-01','2026-12-01');
set local role authenticated;
select set_config('request.jwt.claim.sub','fc000000-0000-4000-8000-000000000001',true);
do $$
begin
  insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at) values
    ('fd000000-0000-4000-8000-000000000001','fc000000-0000-4000-8000-000000000001','nutrition','calories',2200,'kcal','2026-12-01','2026-12-01'),
    ('fd000000-0000-4000-8000-000000000002','fc000000-0000-4000-8000-000000000001','nutrition','calories',2000,'kcal','2026-12-20','2026-12-20'),
    ('fd000000-0000-4000-8000-000000000003','fc000000-0000-4000-8000-000000000001','nutrition','protein_g',160,'g','2026-12-01','2026-12-01');
  -- Replaying an upload is harmless and cannot change the stored row.
  insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at)
  values ('fd000000-0000-4000-8000-000000000001','fc000000-0000-4000-8000-000000000001','nutrition','calories',9999,'kcal','2026-12-01','2026-12-01') on conflict (id) do nothing;
  if (select count(*) from public.user_goals) <> 3 or (select count(*) from public.user_goal_periods) <> 3 then raise exception 'Owner visibility failed'; end if;
  if (select (target,valid_to,superseded_by) is distinct from (2200::float8,'2026-12-20'::date,'fd000000-0000-4000-8000-000000000002'::uuid) from public.user_goal_periods where id='fd000000-0000-4000-8000-000000000001') then raise exception 'Old goal not superseded'; end if;
  if (select count(*) from public.user_goal_periods where valid_to is null) <> 2 then raise exception 'Current goals wrong'; end if;
  begin update public.user_goals set target=1; raise exception 'History rewrite allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.user_goals; raise exception 'Hard delete allowed'; exception when insufficient_privilege then null; end;
  begin
    insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at) values (gen_random_uuid(),'fc000000-0000-4000-8000-000000000002','nutrition','fat_g',70,'g','2026-12-01',now());
    raise exception 'Cross owner insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at) values (gen_random_uuid(),'fc000000-0000-4000-8000-000000000001','nutrition','fat_g',0,'g','2026-12-01',now());
    raise exception 'Zero target allowed';
  exception when check_violation then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.user_goals; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end;
  begin perform * from public.user_goal_periods; raise exception 'Anonymous history read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'user_goals_passed' as result;
rollback;

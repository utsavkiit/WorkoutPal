-- Rollback-only checks for medication and supplement ownership, history and supersession. Safe against the linked project.
begin;
insert into auth.users(id) values ('fe000000-0000-4000-8000-000000000001'), ('fe000000-0000-4000-8000-000000000002');
insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,active,valid_from,created_at)
values ('ff000000-0000-4000-8000-000000000009','fe000000-0000-4000-8000-000000000002','ff000000-0000-4000-8000-0000000000aa','medication','Other',1,'tablet','daily',1,true,'2026-12-01','2026-12-01');
set local role authenticated;
select set_config('request.jwt.claim.sub','fe000000-0000-4000-8000-000000000001',true);
do $$
declare
  me constant uuid := 'fe000000-0000-4000-8000-000000000001';
  item constant uuid := 'ff000000-0000-4000-8000-0000000000bb';
begin
  insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,weekdays,nutrients,active,valid_from,created_at) values
    ('ff000000-0000-4000-8000-000000000001',me,item,'supplement','Zinc',15,'mg','daily',1,'{}','{"zinc_mg":15}',true,'2026-12-01','2026-12-01'),
    ('ff000000-0000-4000-8000-000000000002',me,item,'supplement','Zinc',15,'mg','weekdays',1,'{1,5}','{"zinc_mg":15}',true,'2026-12-20','2026-12-20');
  -- Replaying an upload is harmless and cannot change the stored row.
  insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,active,valid_from,created_at)
  values ('ff000000-0000-4000-8000-000000000001',me,item,'supplement','Changed',15,'mg','daily',1,true,'2026-12-01','2026-12-01') on conflict (id) do nothing;
  if (select count(*) from public.user_regimen) <> 2 or (select count(*) from public.user_regimen_periods) <> 2 then raise exception 'Owner visibility failed'; end if;
  if (select (name,valid_to,superseded_by) is distinct from ('Zinc'::text,'2026-12-20'::date,'ff000000-0000-4000-8000-000000000002'::uuid) from public.user_regimen_periods where id='ff000000-0000-4000-8000-000000000001') then raise exception 'Old version not superseded'; end if;
  if (select count(*) from public.user_regimen_periods where valid_to is null and active) <> 1 then raise exception 'Current list wrong'; end if;
  begin update public.user_regimen set dose_amount=1; raise exception 'History rewrite allowed'; exception when insufficient_privilege then null; end;
  begin delete from public.user_regimen; raise exception 'Hard delete allowed'; exception when insufficient_privilege then null; end;
  begin
    insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,active,valid_from,created_at) values (gen_random_uuid(),'fe000000-0000-4000-8000-000000000002',item,'supplement','Zinc',15,'mg','daily',1,true,'2026-12-01',now());
    raise exception 'Cross owner insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,active,valid_from,created_at) values (gen_random_uuid(),me,item,'supplement','Zinc',15,'mg','weekdays',1,true,'2026-12-01',now());
    raise exception 'Weekday schedule without days allowed';
  exception when check_violation then null; end;
  begin
    insert into public.user_regimen(id,owner_id,item_id,kind,name,dose_amount,dose_unit,frequency,times_per_day,interval_days,active,valid_from,created_at) values (gen_random_uuid(),me,item,'supplement','Zinc',15,'mg','interval',1,3,true,'2026-12-01',now());
    raise exception 'Interval without a start allowed';
  exception when check_violation then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.user_regimen; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end;
  begin perform * from public.user_regimen_periods; raise exception 'Anonymous history read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'user_regimen_passed' as result;
rollback;

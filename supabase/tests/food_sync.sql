-- Rollback-only security and replay checks. Safe against the linked project.
begin;
insert into auth.users(id) values ('fa000000-0000-4000-8000-000000000001'), ('fa000000-0000-4000-8000-000000000002');
insert into public.foods(id,owner_id,name,serving_label,calories,protein_g,carbs_g,fat_g,created_at,updated_at)
select ('fb000000-0000-4000-8000-00000000000'||n)::uuid, ('fa000000-0000-4000-8000-00000000000'||n)::uuid, 'Food sync fixture','1 serving',100,10,10,2,'2026-01-01','2026-01-01' from generate_series(1,2) n;
insert into public.food_log_entries(id,owner_id,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,logged_on,created_at,updated_at)
select id,owner_id,id,name,serving_label,2,200,20,20,4,'lunch','2026-12-25','2026-01-01','2026-01-01' from public.foods where name='Food sync fixture';
set local role authenticated;
select set_config('request.jwt.claim.sub','fa000000-0000-4000-8000-000000000001',true);
do $$
declare n integer;
begin
  if (select count(*) from public.foods) <> 1 or (select count(*) from public.food_log_entries) <> 1 then raise exception 'Owner visibility failed'; end if;
  update public.foods set archived=true,updated_at='2026-02-01';
  update public.food_log_entries set deleted_at='2026-02-01',updated_at='2026-02-01';
  -- A stale replay must preserve the deletion and archive, including equal timestamps.
  update public.food_log_entries set deleted_at=null,updated_at='2026-01-15';
  update public.food_log_entries set deleted_at=null,updated_at='2026-02-01';
  update public.foods set archived=false,updated_at='2026-01-15';
  if exists(select from public.food_log_entries where deleted_at is null) or exists(select from public.foods where not archived) then raise exception 'Stale snapshot resurrected data'; end if;
  update public.food_log_entries set deleted_at=null,updated_at='2026-03-01';
  if exists(select from public.food_log_entries where deleted_at is not null) then raise exception 'Newer undo failed'; end if;
  -- Confidence: older rows are unrated, only the three levels are accepted, and a snapshot without the field keeps it.
  if exists(select from public.food_log_entries where confidence is not null) then raise exception 'Existing log was rated'; end if;
  update public.food_log_entries set confidence='medium',updated_at='2026-03-02';
  update public.food_log_entries set quantity=1,updated_at='2026-03-03';
  if (select confidence from public.food_log_entries) is distinct from 'medium' then raise exception 'Confidence not kept'; end if;
  begin
    update public.food_log_entries set confidence='certain',updated_at='2026-03-04';
    raise exception 'Invalid confidence allowed';
  exception when check_violation then null; end;
  -- Nutrients: older rows are unknown rather than zero, and a snapshot without the fields keeps them.
  if exists(select from public.food_log_entries where vitamin_d_mcg is not null) or exists(select from public.foods where fiber_g is not null) then raise exception 'Existing rows were given nutrients'; end if;
  update public.food_log_entries set vitamin_d_mcg=2.5,sodium_mg=0,updated_at='2026-03-05';
  update public.food_log_entries set quantity=2,updated_at='2026-03-06';
  if (select (vitamin_d_mcg,sodium_mg,iron_mg) is distinct from (2.5::float8,0::float8,null::float8) from public.food_log_entries) then raise exception 'Nutrients not kept'; end if;
  update public.food_log_entries set food_name='Cross owner' where owner_id='fa000000-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Cross owner update allowed'; end if;
  begin
    update public.foods set owner_id='fa000000-0000-4000-8000-000000000002',updated_at='2026-04-01';
    raise exception 'Owner reassignment allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.food_log_entries set owner_id='fa000000-0000-4000-8000-000000000002',updated_at='2026-04-01';
    raise exception 'Log owner reassignment allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.foods(id,owner_id,name,serving_label,calories,protein_g,carbs_g,fat_g,created_at,updated_at)
    values ('fb000000-0000-4000-8000-000000000003','fa000000-0000-4000-8000-000000000002','bad','1',1,1,1,1,now(),now());
    raise exception 'Cross owner insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.food_log_entries(id,owner_id,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,logged_on,created_at,updated_at)
    values ('fb000000-0000-4000-8000-000000000003','fa000000-0000-4000-8000-000000000002','fb000000-0000-4000-8000-000000000003','bad','1',1,1,1,1,1,'lunch','2026-12-25',now(),now());
    raise exception 'Cross owner log insert allowed';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.food_log_entries;
    raise exception 'Hard delete allowed';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.food_log_entries; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end;
  begin perform * from public.foods; raise exception 'Anonymous catalog read allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'food_sync_rls_and_replay_passed' as result;
rollback;

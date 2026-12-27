-- Rollback-only checks for invites, shared food logs and what stays private. Safe against the linked project.
-- 1 and 2 become friends; 3 is a stranger.
begin;
insert into auth.users(id) select ('fe000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,3) n;
insert into public.food_log_entries(id,owner_id,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,logged_on,created_at,updated_at)
select ('ff000000-0000-4000-8000-00000000000'||n)::uuid,('fe000000-0000-4000-8000-00000000000'||n)::uuid,gen_random_uuid(),'Own meal','1',1,100,1,1,1,'lunch','2026-12-25','2026-01-01','2026-01-01' from generate_series(1,3) n;
insert into public.foods(id,owner_id,name,serving_label,calories,protein_g,carbs_g,fat_g,created_at,updated_at)
values ('ff000000-0000-4000-8000-000000000020','fe000000-0000-4000-8000-000000000002','Private food','1',1,1,1,1,now(),now());
insert into public.user_goals(id,owner_id,domain,metric,target,unit,valid_from,created_at)
values ('ff000000-0000-4000-8000-000000000021','fe000000-0000-4000-8000-000000000002','nutrition','calories',1800,'kcal','2026-12-01',now());

create temp table invite(code text) on commit drop;
grant all on invite to authenticated;
create function pg_temp.act_as(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub','fe000000-0000-4000-8000-00000000000'||n,true), set_config('request.jwt.claims',json_build_object('sub','fe000000-0000-4000-8000-00000000000'||n,'role','authenticated')::text,true) $$;
create function pg_temp.add_for(p_id text, p_owner int, p_author int) returns void language sql as $$
  insert into public.food_log_entries(id,owner_id,added_by,added_by_name,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,logged_on,created_at,updated_at)
  values (p_id::uuid,('fe000000-0000-4000-8000-00000000000'||p_owner)::uuid,('fe000000-0000-4000-8000-00000000000'||p_author)::uuid,'Forged','ff000000-0000-4000-8000-000000000099','Shared pasta','1 bowl',0.5,300,10,40,8,'dinner','2026-12-26','2026-02-01','2026-02-01') $$;

set local role authenticated;
select pg_temp.act_as(1);
do $$
begin
  -- Before connecting, nothing is visible or writable.
  if (select count(*) from public.food_log_entries) <> 1 then raise exception 'Stranger log visible'; end if;
  begin perform pg_temp.add_for('ff000000-0000-4000-8000-000000000010',2,1); raise exception 'Stranger insert allowed'; exception when insufficient_privilege then null; end;
  insert into invite select code from public.create_friend_invite('Old');
  update invite set code = (select code from public.create_friend_invite(' Utsav ')) ;
  begin perform public.accept_friend_invite((select code from invite),'Me'); raise exception 'Own invite accepted'; exception when invalid_parameter_value then null; end;
  begin perform * from public.friend_invites; raise exception 'Invites readable'; exception when insufficient_privilege then null; end;
  begin
    insert into public.friendships(user_a,user_b,name_a,name_b) values ('fe000000-0000-4000-8000-000000000001','fe000000-0000-4000-8000-000000000002','a','b');
    raise exception 'Friendship forced without consent';
  exception when insufficient_privilege then null; end;
end $$;

select pg_temp.act_as(2);
do $$
begin
  begin perform public.accept_friend_invite('000000000000','Priya'); raise exception 'Wrong code accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.accept_friend_invite((select code from invite),'  '); raise exception 'Empty name accepted'; exception when check_violation then null; end;
  -- Typed with separators and in lower case.
  perform public.accept_friend_invite((select lower(left(code,4)||'-'||substr(code,5,4)||' '||right(code,4)) from invite),'Priya');
  if (select (name_a,name_b) is distinct from ('Utsav','Priya') from public.friendships) then raise exception 'Names wrong'; end if;
end $$;

select pg_temp.act_as(3);
do $$
begin
  begin perform public.accept_friend_invite((select code from invite),'Stranger'); raise exception 'Invite used twice'; exception when invalid_parameter_value then null; end;
  if exists(select from public.friendships) or (select count(*) from public.food_log_entries) <> 1 then raise exception 'Friendship visible to a stranger'; end if;
end $$;

select pg_temp.act_as(1);
do $$
declare n integer;
begin
  if (select count(*) from public.food_log_entries) <> 2 then raise exception 'Friend log not visible'; end if;
  if exists(select from public.foods) or exists(select from public.user_goals) then raise exception 'Private data shared'; end if;
  -- The author is stamped by the server, even when the app claims someone else.
  perform pg_temp.add_for('ff000000-0000-4000-8000-000000000010',2,3);
  perform pg_temp.add_for('ff000000-0000-4000-8000-000000000011',1,2);
  if (select (added_by,added_by_name) is distinct from ('fe000000-0000-4000-8000-000000000001'::uuid,'Utsav') from public.food_log_entries where id='ff000000-0000-4000-8000-000000000010') then raise exception 'Author not stamped'; end if;
  if (select added_by is not null or added_by_name is not null from public.food_log_entries where id='ff000000-0000-4000-8000-000000000011') then raise exception 'Own entry credited to a friend'; end if;
  -- An outbox replay by the friend updates the same entry.
  insert into public.food_log_entries(id,owner_id,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,logged_on,created_at,updated_at)
  values ('ff000000-0000-4000-8000-000000000010','fe000000-0000-4000-8000-000000000002','ff000000-0000-4000-8000-000000000099','Shared pasta','1 bowl',0.5,310,10,40,8,'dinner','2026-12-26','2026-02-01','2026-02-01 01:00')
  on conflict (id) do update set calories=excluded.calories,updated_at=excluded.updated_at;
  if (select calories from public.food_log_entries where id='ff000000-0000-4000-8000-000000000010') <> 310 then raise exception 'Friend replay failed'; end if;
  begin perform pg_temp.add_for('ff000000-0000-4000-8000-000000000012',3,1); raise exception 'Stranger insert allowed'; exception when insufficient_privilege then null; end;
  -- What the friend logged themselves stays theirs.
  update public.food_log_entries set calories=1,updated_at='2026-03-01' where id='ff000000-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Friend own meal changed'; end if;
  begin delete from public.food_log_entries; raise exception 'Hard delete allowed'; exception when insufficient_privilege then null; end;
end $$;

select pg_temp.act_as(2);
do $$
begin
  -- The owner's snapshot has no author, keeps the label, and can delete the entry.
  insert into public.food_log_entries(id,owner_id,food_id,food_name,serving_label,quantity,calories,protein_g,carbs_g,fat_g,meal,confidence,logged_on,created_at,updated_at)
  values ('ff000000-0000-4000-8000-000000000010','fe000000-0000-4000-8000-000000000002','ff000000-0000-4000-8000-000000000099','Shared pasta','1 bowl',0.5,300,10,40,8,'dinner','low','2026-12-26','2026-02-01','2026-02-02')
  on conflict (id) do update set confidence=excluded.confidence,updated_at=excluded.updated_at;
  if (select (added_by_name,confidence) is distinct from ('Utsav','low') from public.food_log_entries where id='ff000000-0000-4000-8000-000000000010') then raise exception 'Owner edit lost the label'; end if;
  update public.food_log_entries set deleted_at='2026-03-01',updated_at='2026-03-01' where id='ff000000-0000-4000-8000-000000000010';
end $$;

select pg_temp.act_as(1);
do $$
declare n integer;
begin
  update public.food_log_entries set deleted_at=null,updated_at='2026-04-01' where id='ff000000-0000-4000-8000-000000000010';
  if (select deleted_at is null from public.food_log_entries where id='ff000000-0000-4000-8000-000000000010') then raise exception 'Friend restored a removed entry'; end if;
  -- Either side can end it, and access stops at once.
  delete from public.friendships;
  if (select count(*) from public.food_log_entries) <> 2 then raise exception 'Log visible after disconnecting'; end if;
  begin perform pg_temp.add_for('ff000000-0000-4000-8000-000000000013',2,1); raise exception 'Insert allowed after disconnecting'; exception when insufficient_privilege then null; end;
  update public.food_log_entries set calories=1,updated_at='2026-05-01' where owner_id='fe000000-0000-4000-8000-000000000002';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'Update allowed after disconnecting'; end if;
end $$;

reset role;
insert into public.friend_invites(owner_id,code,name,expires_at) values ('fe000000-0000-4000-8000-000000000003','EXPIRED00000','Late',now()-interval '1 minute');
set local role authenticated;
do $$ begin
  begin perform public.accept_friend_invite('EXPIRED00000','Utsav'); raise exception 'Expired invite accepted'; exception when invalid_parameter_value then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform * from public.friendships; raise exception 'Anonymous read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.create_friend_invite('x'); raise exception 'Anonymous invite allowed'; exception when insufficient_privilege then null; end;
  begin perform public.accept_friend_invite('x','x'); raise exception 'Anonymous accept allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'food_friends_passed' as result;
rollback;

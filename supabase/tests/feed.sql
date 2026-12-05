-- Rollback-only fitness feed fixtures: no accounts, cards, or feedback persist.
begin;
insert into auth.users(id) values
  ('f1000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000002');

create function pg_temp.feed_card(cat text, key text) returns jsonb language sql as $$
select jsonb_build_object(
  'schema_version',1,'category',cat,'headline','Headline for '||key,'summary','Summary for '||key,
  'metric',jsonb_build_object('label','Increase','value',80,'unit','%','prefix','+','trend','up'),
  'visualization',jsonb_build_object('type','bar_chart','title','Progression','unit','lb',
    'series',jsonb_build_array(jsonb_build_object('label','Weight','points',jsonb_build_array(
      jsonb_build_object('label','Nov 26','value',25),jsonb_build_object('label','Dec 1','value',45))))),
  'evidence',jsonb_build_object('exercise','Back Squat'),
  'sources',jsonb_build_array('workout_pal'),
  'insight_key',key,'period_start','2026-11-26','period_end','2026-12-01')
$$;

-- Publish (postgres = superuser, standing in for service_role).
do $publish$
declare
  owner1 uuid := 'f1000000-0000-4000-8000-000000000001';
  owner2 uuid := 'f1000000-0000-4000-8000-000000000002';
  c1 uuid; c1_again uuid; c2 uuid; c3 uuid; n integer;
begin
  c1 := public.publish_fitness_feed_card(owner1, pg_temp.feed_card('strength_progress','key-1'));
  c1_again := public.publish_fitness_feed_card(owner1, pg_temp.feed_card('strength_progress','key-1'));
  if c1 <> c1_again then raise exception 'Publication is not idempotent'; end if;
  c2 := public.publish_fitness_feed_card(owner2, pg_temp.feed_card('recovery','key-2'));
  c3 := public.publish_fitness_feed_card(owner1, pg_temp.feed_card('milestones','key-3'));
  select count(*) into n from public.fitness_feed_cards;
  if n <> 3 then raise exception 'Expected 3 cards, found %',n; end if;

  -- Invalid payloads are rejected.
  begin
    perform public.publish_fitness_feed_card(owner1, pg_temp.feed_card('strength_progress','bad key'));
    raise exception 'Invalid insight_key accepted';
  exception when raise_exception then if sqlerrm not like 'Card does not match%' then raise; end if; end;
  begin
    perform public.publish_fitness_feed_card(owner1, jsonb_set(pg_temp.feed_card('strength_progress','key-x'),'{schema_version}','2'));
    raise exception 'Unsupported schema_version accepted';
  exception when raise_exception then if sqlerrm not like 'Card does not match%' then raise; end if; end;
  begin
    perform public.publish_fitness_feed_card(owner1, jsonb_set(pg_temp.feed_card('strength_progress','key-x'),'{headline}',to_jsonb('<script>bad</script>'::text)));
    raise exception 'Markup accepted';
  exception when raise_exception then if sqlerrm not like 'Card does not match%' then raise; end if; end;

  -- Archival preserves the row but marks it archived.
  perform public.archive_fitness_feed_card(owner1, c1);
  if (select archived_at is null from public.fitness_feed_cards where id=c1) then raise exception 'Archive did not set archived_at'; end if;
end $publish$;

-- Authenticated read isolation + no write/publish grants.
set local role authenticated;
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims',json_build_object('sub','f1000000-0000-4000-8000-000000000001','role','authenticated')::text,true);

do $rls$
declare
  owner1 uuid := 'f1000000-0000-4000-8000-000000000001';
  owner2 uuid := 'f1000000-0000-4000-8000-000000000002';
  c integer; mine uuid; theirs uuid;
begin
  -- Owner sees only their own cards (including the archived one).
  select count(*) into c from public.fitness_feed_cards;
  if c <> 2 then raise exception 'Owner1 should see 2 cards, saw %',c; end if;
  select id into mine from public.fitness_feed_cards where insight_key='key-1';
  if mine is null then raise exception 'Owner card hidden'; end if;
  select count(*) into c from public.fitness_feed_cards where owner_id=owner2;
  if c <> 0 then raise exception 'Other owner cards exposed'; end if;

  -- No direct insert and no publish grant for authenticated users.
  begin
    insert into public.fitness_feed_cards(id,owner_id,schema_version,category,headline,summary,metric,visualization,evidence,sources,insight_key,published_at,payload)
      values(gen_random_uuid(),owner1,1,'x','x','x','{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'[]'::jsonb,'forged',now(),'{}'::jsonb);
    raise exception 'Authenticated insert into feed_cards allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform public.publish_fitness_feed_card(owner1, pg_temp.feed_card('cardio','forged-2'));
    raise exception 'Authenticated publish allowed';
  exception when insufficient_privilege then null; end;

  -- Feedback: own card ok, other owner's card rejected by the owner trigger.
  insert into public.fitness_feed_feedback(card_id,owner_id,usefulness,payload,created_at,updated_at)
    values(mine,owner1,'not_useful',jsonb_build_object('feedbackVersion',1,'cardId',mine,'usefulness','not_useful'),now(),now());
  select id into theirs from public.fitness_feed_cards where owner_id=owner2;
  begin
    insert into public.fitness_feed_feedback(card_id,owner_id,usefulness,payload,created_at,updated_at)
      values(theirs,owner1,'not_useful',jsonb_build_object('feedbackVersion',1,'cardId',theirs,'usefulness','not_useful'),now(),now());
    raise exception 'Cross-owner feedback accepted';
  exception when raise_exception then if sqlerrm not like 'Feedback must reference an owned card%' then raise; end if; end;
end $rls$;

-- Cross-user isolation holds from the second owner's perspective too.
select set_config('request.jwt.claim.sub','f1000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims',json_build_object('sub','f1000000-0000-4000-8000-000000000002','role','authenticated')::text,true);
do $rls2$
declare c integer;
begin
  select count(*) into c from public.fitness_feed_cards;
  if c <> 1 then raise exception 'Owner2 should see 1 card, saw %',c; end if;
  select count(*) into c from public.fitness_feed_feedback;
  if c <> 0 then raise exception 'Owner2 should see no feedback, saw %',c; end if;
end $rls2$;

reset role;
do $final$
declare c integer;
begin
  select count(*) into c from public.fitness_feed_cards where owner_id='f1000000-0000-4000-8000-000000000001';
  if c <> 2 then raise exception 'Owner1 card count wrong after reset'; end if;
end $final$;

rollback;
select 'PASS: feed card publication idempotency, validation, archival, RLS read isolation, no-write grants, and owner-scoped feedback hold; fixtures rolled back' as result;

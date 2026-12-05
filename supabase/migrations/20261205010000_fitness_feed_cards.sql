begin;

-- Personalized fitness news feed (WP-039).
--
-- An external agent publishes versioned insight cards; the app only reads its
-- own cards. Publication and archival are restricted to service_role through
-- dedicated functions; authenticated users have read-only access to cards and
-- own-scoped write access to their "Not useful" feedback. Privileged
-- credentials never reach the iOS app.

create table public.fitness_feed_cards (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  schema_version integer not null check (schema_version = 1),
  category text not null check (char_length(category) between 1 and 40),
  headline text not null check (char_length(headline) between 1 and 140),
  summary text not null check (char_length(summary) between 1 and 500),
  metric jsonb,
  visualization jsonb,
  evidence jsonb,
  sources jsonb,
  insight_key text not null check (insight_key ~ '^[A-Za-z0-9._:-]{1,120}$'),
  period_start date,
  period_end date,
  created_at timestamptz not null default now(),
  published_at timestamptz not null,
  archived_at timestamptz,
  payload jsonb not null,
  constraint feed_period_order check (period_end is null or period_start is null or period_end >= period_start),
  constraint feed_card_idempotent unique (owner_id, insight_key)
);

create index fitness_feed_cards_owner_newest on public.fitness_feed_cards(owner_id, published_at desc, id desc);
create index fitness_feed_cards_owner_active on public.fitness_feed_cards(owner_id, published_at desc) where archived_at is null;

alter table public.fitness_feed_cards enable row level security;
revoke all on public.fitness_feed_cards from anon, authenticated;
grant select on public.fitness_feed_cards to authenticated;
grant all on public.fitness_feed_cards to service_role;

create policy "read own feed cards" on public.fitness_feed_cards for select to authenticated
  using (owner_id = auth.uid());

-- Contract validator: strict key whitelist, enum checks, length caps, finite
-- numbers, and a markup guard. Runs as the caller (service_role only).
create function public.fitness_feed_card_payload_is_valid_v1(p_card jsonb)
returns boolean language plpgsql immutable security invoker set search_path = ''
as $$
declare
  k text;
  src jsonb;
  m jsonb;
  v jsonb;
begin
  if jsonb_typeof(p_card) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(p_card) loop
    if k <> all(array['schema_version','category','headline','summary','metric','visualization','evidence','sources','insight_key','period_start','period_end']) then
      return false;
    end if;
  end loop;
  if (p_card->>'schema_version')::integer <> 1
    or coalesce(char_length(btrim(p_card->>'headline')),0) not between 1 and 140
    or coalesce(char_length(btrim(p_card->>'summary')),0) not between 1 and 500
    or coalesce(char_length(btrim(p_card->>'category')),0) not between 1 and 40
    or (p_card->>'insight_key') is null
    or not ((p_card->>'insight_key') ~ '^[A-Za-z0-9._:-]{1,120}$')
    or coalesce(jsonb_typeof(p_card->'sources'),'') <> 'array'
    or jsonb_array_length(p_card->'sources') not between 1 and 8
  then return false; end if;

  -- Markup guard: no '<' or '>' anywhere in the text fields.
  if p_card->>'headline' ~ '[<>]' or p_card->>'summary' ~ '[<>]' or p_card->>'category' ~ '[<>]' then return false; end if;
  for src in select value from jsonb_array_elements(p_card->'sources') loop
    if jsonb_typeof(src) <> 'string' or char_length(src #>> '{}') not between 1 and 40 or src #>> '{}' ~ '[<>]' then return false; end if;
  end loop;

  if p_card->>'period_start' is not null and (p_card->>'period_start') !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  if p_card->>'period_end' is not null and (p_card->>'period_end') !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;

  m := p_card->'metric';
  if m is not null and jsonb_typeof(m) <> 'null' then
    if jsonb_typeof(m) <> 'object'
      or jsonb_typeof(m->'value') <> 'number'
      or coalesce(char_length(btrim(m->>'label')),0) not between 1 and 80
      or (m->>'trend' is not null and m->>'trend' not in ('up','down','flat'))
    then return false; end if;
  end if;

  v := p_card->'visualization';
  if v is not null and jsonb_typeof(v) <> 'null' then
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v->'type') <> 'string' or char_length(btrim(v->>'type')) = 0 then
      return false;
    end if;
  end if;

  if p_card->'evidence' is not null and jsonb_typeof(p_card->'evidence') <> 'null' and jsonb_typeof(p_card->'evidence') <> 'object' then
    return false;
  end if;

  return true;
exception when others then
  return false;
end $$;

revoke all on function public.fitness_feed_card_payload_is_valid_v1(jsonb) from public, anon, authenticated;

-- Idempotent publisher (service_role only). Binds id, owner, and publication
-- time; re-publishing the same (owner_id, insight_key) returns the existing id.
create function public.publish_fitness_feed_card(p_owner_id uuid, p_card jsonb)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_time timestamptz := date_trunc('milliseconds', clock_timestamp());
  v_existing uuid;
begin
  if p_owner_id is null then raise exception 'owner_id is required'; end if;
  if not public.fitness_feed_card_payload_is_valid_v1(p_card) then
    raise exception 'Card does not match the WorkoutPal fitness feed contract v1';
  end if;
  select id into v_existing from public.fitness_feed_cards
    where owner_id = p_owner_id and insight_key = p_card->>'insight_key';
  if v_existing is not null then return v_existing; end if;
  v_id := gen_random_uuid();
  insert into public.fitness_feed_cards (
    id, owner_id, schema_version, category, headline, summary, metric, visualization,
    evidence, sources, insight_key, period_start, period_end, created_at, published_at, archived_at, payload
  ) values (
    v_id, p_owner_id,
    (p_card->>'schema_version')::integer,
    p_card->>'category', p_card->>'headline', p_card->>'summary',
    coalesce(p_card->'metric','null'::jsonb),
    coalesce(p_card->'visualization','null'::jsonb),
    coalesce(p_card->'evidence','{}'::jsonb),
    coalesce(p_card->'sources','[]'::jsonb),
    p_card->>'insight_key',
    case when p_card->>'period_start' is null then null else (p_card->>'period_start')::date end,
    case when p_card->>'period_end' is null then null else (p_card->>'period_end')::date end,
    v_time, v_time, null, p_card
  );
  return v_id;
end $$;

revoke all on function public.publish_fitness_feed_card(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.publish_fitness_feed_card(uuid, jsonb) to service_role;
comment on function public.publish_fitness_feed_card(uuid, jsonb) is
  'Trusted-agent publisher (service_role only). Accepts the owner and the v1 wire card (schema_version, category, headline, summary, metric?, visualization?, evidence, sources, insight_key, period_start, period_end). The database binds id, owner, and publication time; re-publishing the same (owner_id, insight_key) is idempotent.';

-- Archival (service_role only). Preserves the row while hiding it from the default feed.
create function public.archive_fitness_feed_card(p_owner_id uuid, p_id uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update public.fitness_feed_cards set archived_at = coalesce(archived_at, now())
    where id = p_id and owner_id = p_owner_id;
end $$;

revoke all on function public.archive_fitness_feed_card(uuid, uuid) from public, anon, authenticated;
grant execute on function public.archive_fitness_feed_card(uuid, uuid) to service_role;

-- Owner-scoped "Not useful" feedback.
create table public.fitness_feed_feedback (
  card_id uuid primary key references public.fitness_feed_cards(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  usefulness text not null check (usefulness in ('not_useful')),
  payload jsonb not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

alter table public.fitness_feed_feedback enable row level security;
revoke all on public.fitness_feed_feedback from anon, authenticated;
grant select, insert, update, delete on public.fitness_feed_feedback to authenticated;
grant all on public.fitness_feed_feedback to service_role;

create policy "read own feed feedback" on public.fitness_feed_feedback for select to authenticated
  using (owner_id = auth.uid());
create policy "insert own feed feedback" on public.fitness_feed_feedback for insert to authenticated
  with check (owner_id = auth.uid());
create policy "update own feed feedback" on public.fitness_feed_feedback for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "delete own feed feedback" on public.fitness_feed_feedback for delete to authenticated
  using (owner_id = auth.uid());

-- Feedback must reference a card owned by the same user (defense in depth).
create function public.validate_feed_feedback_owner() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from public.fitness_feed_cards c where c.id = new.card_id and c.owner_id = new.owner_id) then
    raise exception 'Feedback must reference an owned card';
  end if;
  return new;
end $$;
create trigger validate_feed_feedback_owner before insert or update on public.fitness_feed_feedback
  for each row execute function public.validate_feed_feedback_owner();

commit;

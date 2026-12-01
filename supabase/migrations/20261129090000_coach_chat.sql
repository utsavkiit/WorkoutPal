begin;

create table if not exists public.coach_memories (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null, status text not null check (status in ('active','archived')),
  created_at timestamptz not null, updated_at timestamptz not null
);
create table if not exists public.coach_session_summaries (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null, ended_at timestamptz not null, updated_at timestamptz not null
);
create table if not exists public.coach_chat_sessions (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null, ended_at timestamptz, consolidated_at timestamptz,
  consolidation_attempts integer not null default 0 check (consolidation_attempts between 0 and 3),
  consolidation_error text, updated_at timestamptz not null, deleted_at timestamptz,
  unique (owner_id, id)
);
create table if not exists public.coach_chat_messages (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null, role text not null check (role in ('user','assistant')),
  origin text not null check (origin in ('user','coach')), trigger text, text text not null check (char_length(text) between 1 and 24000),
  trace_id text, memory_op_ids jsonb not null default '[]'::jsonb, reply_id uuid,
  send_status text check (send_status in ('pending','sent','failed') or send_status is null),
  created_at timestamptz not null, updated_at timestamptz not null,
  foreign key (owner_id, session_id) references public.coach_chat_sessions(owner_id, id) on delete cascade
);

create index if not exists coach_memories_owner_updated on public.coach_memories(owner_id, updated_at desc);
create index if not exists coach_summaries_owner_ended on public.coach_session_summaries(owner_id, ended_at desc);
create index if not exists coach_chat_messages_owner_page on public.coach_chat_messages(owner_id, created_at desc, id desc);
create index if not exists coach_chat_messages_session on public.coach_chat_messages(owner_id, session_id, created_at);

alter table public.coach_memories enable row level security;
alter table public.coach_session_summaries enable row level security;
alter table public.coach_chat_sessions enable row level security;
alter table public.coach_chat_messages enable row level security;

revoke all on public.coach_memories, public.coach_session_summaries, public.coach_chat_sessions, public.coach_chat_messages from anon, authenticated;
grant select, insert, update, delete on public.coach_memories, public.coach_session_summaries, public.coach_chat_sessions, public.coach_chat_messages to authenticated;

create policy coach_memories_owner_all on public.coach_memories for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy coach_summaries_owner_all on public.coach_session_summaries for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy coach_sessions_owner_all on public.coach_chat_sessions for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy coach_messages_owner_all on public.coach_chat_messages for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create or replace function public.delete_my_coaching_data() returns void language plpgsql security definer set search_path='' as $$
declare caller uuid := (select auth.uid()); begin
  if caller is null then raise exception 'Authentication required'; end if;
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

commit;

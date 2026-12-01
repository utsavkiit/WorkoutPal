begin;
-- Older hosted instances predate the composite owner key now present in the
-- original chat migration. Ensure evidence can enforce same-owner references.
create unique index if not exists coach_memories_owner_id_key on public.coach_memories(owner_id, id);
create table public.coach_memory_episodes (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null, payload jsonb not null, salience smallint not null check (salience between 1 and 5),
  created_at timestamptz not null, consolidated_at timestamptz, archived_at timestamptz,
  unique (owner_id, id),
  foreign key (owner_id, session_id) references public.coach_chat_sessions(owner_id, id) on delete cascade
);
create table public.coach_memory_candidates (
  id uuid primary key, owner_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null, status text not null check (status in ('pending','promoted','rejected','conflict')),
  created_at timestamptz not null, updated_at timestamptz not null,
  unique (owner_id, id)
);
create table public.coach_fact_evidence (
  fact_id uuid not null,
  episode_id uuid not null,
  candidate_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null,
  primary key (fact_id, episode_id, candidate_id),
  foreign key (owner_id, fact_id) references public.coach_memories(owner_id, id) on delete cascade,
  foreign key (owner_id, episode_id) references public.coach_memory_episodes(owner_id, id) on delete cascade,
  foreign key (owner_id, candidate_id) references public.coach_memory_candidates(owner_id, id) on delete cascade
);
create index coach_memory_episodes_owner_retrieval on public.coach_memory_episodes(owner_id, archived_at, created_at desc, salience desc);
create index coach_memory_candidates_owner_status on public.coach_memory_candidates(owner_id, status, updated_at desc);
create index coach_fact_evidence_owner_fact on public.coach_fact_evidence(owner_id, fact_id);
alter table public.coach_memory_episodes enable row level security;
alter table public.coach_memory_candidates enable row level security;
alter table public.coach_fact_evidence enable row level security;
revoke all on public.coach_memory_episodes, public.coach_memory_candidates, public.coach_fact_evidence from anon, authenticated;
grant select, insert, update, delete on public.coach_memory_episodes, public.coach_memory_candidates, public.coach_fact_evidence to authenticated;
create policy coach_memory_episodes_select on public.coach_memory_episodes for select to authenticated using (owner_id=(select auth.uid()));
create policy coach_memory_episodes_insert on public.coach_memory_episodes for insert to authenticated with check (owner_id=(select auth.uid()));
create policy coach_memory_episodes_update on public.coach_memory_episodes for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy coach_memory_episodes_delete on public.coach_memory_episodes for delete to authenticated using (owner_id=(select auth.uid()));
create policy coach_memory_candidates_select on public.coach_memory_candidates for select to authenticated using (owner_id=(select auth.uid()));
create policy coach_memory_candidates_insert on public.coach_memory_candidates for insert to authenticated with check (owner_id=(select auth.uid()));
create policy coach_memory_candidates_update on public.coach_memory_candidates for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy coach_memory_candidates_delete on public.coach_memory_candidates for delete to authenticated using (owner_id=(select auth.uid()));
create policy coach_fact_evidence_select on public.coach_fact_evidence for select to authenticated using (owner_id=(select auth.uid()));
create policy coach_fact_evidence_insert on public.coach_fact_evidence for insert to authenticated with check (owner_id=(select auth.uid()));
create policy coach_fact_evidence_update on public.coach_fact_evidence for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy coach_fact_evidence_delete on public.coach_fact_evidence for delete to authenticated using (owner_id=(select auth.uid()));
create or replace function public.delete_my_coaching_data() returns void language plpgsql security definer set search_path='' as $$
declare caller uuid := (select auth.uid()); begin
  if caller is null then raise exception 'Authentication required'; end if;
  delete from public.coach_fact_evidence where owner_id=caller;
  delete from public.coach_memory_candidates where owner_id=caller;
  delete from public.coach_memory_episodes where owner_id=caller;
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

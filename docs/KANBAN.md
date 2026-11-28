# WorkoutPal Kanban

Updated: September 11, 2026. Single-agent queue. Baseline review was code-only, not device-tested; WP-009/WP-010/WP-031 are implemented but likewise not yet device-tested. A dev build with WP-009/WP-010 was installed and launched on the physical iPhone this session; on-device results are still pending from the user.

## Workflow

- Follow the user's scope; otherwise take the first Ready task. Move its whole line between lanes; keep IDs stable. One active task, no ownership fields.
- Task text is acceptance criteria. Dependencies appear as `after ID`; priority alone is not a dependency. Promote eligible tasks from Backlog.
- Use Verify for unfinished checks and Blocked for external input/access, recording the exact unblock action in Handoff. Done requires acceptance and applicable checks below.
- Before stopping, overwrite Handoff with the current state, files/decisions, validation, and exact next action. Do not accumulate a session log. Read operational docs only when needed.
- Keep Done entries to ID, outcome, and commit/PR or evidence; archive older entries if they grow large.

## Handoff

- **WP-033 CC-004 chat model (November 28, 2026): done, pure TypeScript, no keys, no network, no deploy.** `src/coaching/chat.ts` + `src/coaching/chat.test.ts`: `ChatMessageV1`; 30-minute session rollover plus explicit `newSessionId`; typed `buildChatRequest`; response validation composed with the CC-002/CC-003 operation validators; and pure pending/sent/failed/retry helpers.
  - Signature decisions: ID creation is injected (`newSessionId(makeId)`, `newReplyId(makeId)`) so the model stays platform-independent and deterministic in tests. `buildChatRequest({ sessionId, replyId, messages, context, memories, summaries, now, memoryBudget? })` returns `{ok, value}` / `{ok, errors}`; it caps current-session history at 20 messages and 24,000 text characters, selects memories/episodes through the existing helpers, and sends episode open threads only in the dedicated list. Its compact context always includes profile goals/constraints/preferences, includes opted-in check-ins, omits the exercise catalog, and adds the routine/metrics/evidence/truncation `workout` block only when `shareWorkoutHistory` is true. `validateChatResponse(input, memories, summaries)` validates `{reply, memoryOps, threadOps, traceId}` and rejects unknown operation targets. A `PendingChatTurn` carries the generated `replyId` alongside the pending user message for CC-005 persistence; retry preserves that id.
  - Validation: `npm run typecheck` exit 0; `npm test` 91/91 pass (10/10 new chat tests); `npx expo export --platform ios` exit 0 (`Exported: dist`); `git diff --check` clean. Detox/e2e and iOS builds were not run per the task's disk constraints.
  - Exact next action: CC-005 local persistence only — add the four SQLite tables/functions, persist the pending turn's `replyId`, and apply reply plus memory/thread ops transactionally; do not start Edge Functions, deploys, or live calls.
- **WP-033 CC-003 episode model (November 28, 2026): done, pure TypeScript, no keys, no network, no deploy.** `src/coaching/episodes.ts` + `src/coaching/episodes.test.ts`: `CoachSessionSummaryV1`, `CoachOpenThreadV1`, `ThreadOp` (`resolve_thread`), `validateSessionSummary` (summary ≤600, ≤5 topics each ≤80, ≤5 threads with unique ids and text ≤200, ISO `startedAt`/`endedAt`/`updatedAt` with end ≥ start, `followUpAfter` YYYY-MM-DD or null, `resolvedAt` ISO or null), `validateThreadOps(ops, summaries)` (unknown summary/thread ids, invalid type), `applyThreadOps(summaries, ops, now)` pure reducer (sets `resolvedAt` and the summary's `updatedAt`; idempotent: an already-resolved or unknown thread returns the summary unchanged), `isThreadDue` / `dueThreads(summaries, today)` (unresolved with `followUpAfter <= today`, oldest due first), `selectEpisodesForPrompt(summaries, now)` → `{recent, openThreads, index, indexOmittedCount}` (last 3 by `endedAt`; unresolved threads from summaries whose `endedAt` is under 30 days before `now`, exactly 30 days excluded; compact `{id, startedAt, endedAt, topics}` index capped at 50).
  - Decisions: thread age is the parent summary's `endedAt` (threads carry no timestamp of their own). `openThreads` lists every qualifying thread, including those in `recent`; CC-004's request builder should avoid rendering them twice. No per-turn thread-op count limit (the plan specifies none).
  - Validation: `npm run typecheck` exit 0; `npm test` 81/81 pass (11/11 new episode tests); `npx expo export --platform ios` passed ("Exported: dist"); `git diff --check` clean. Detox not run (not part of CC-003 acceptance; disk ~2.5 GiB free).
  - Next: CC-004 (`src/coaching/chat.ts`: sessions, `buildChatRequest` with consent gating/trimming using `selectMemoriesForPrompt` + `selectEpisodesForPrompt`, `validateChatResponse` including `threadOps` via `validateThreadOps`).
- **WP-033 CC-001 spike (November 28, 2026): done, compatibility-only, with no keys, no live calls and no deploy.** Details and rerun steps: `supabase/functions/_spike-cc001/README.md` (throwaway; not in `config.toml`, not imported anywhere).
  - (a) AI SDK: verified, so no fallback adapter is needed. `ai@7.0.183` + `@ai-sdk/anthropic@4.0.110` + `@ai-sdk/openai@4.0.125` (Responses API) + zod 4 load and run in Deno 2.9.8. One `generateText` call with `tool()` completes a tool call, the tool result and the final reply in 2 steps under `stopWhen: isStepCount(4)`, against a local mock of each provider's HTTP API. `isStepCount(2)` stops a model that keeps calling tools. v7 notes: use `telemetry` (not `experimental_telemetry`) and `isStepCount`; pin versions older than 24 h (Deno's min-dependency-age policy blocked `ai@7.0.184`).
  - (b) Langfuse: the primary OTel path works, so the hand-built Langfuse SDK fallback isn't needed. The setup is `@ai-sdk/otel` `OpenTelemetry({tracer})` + `@langfuse/otel@6.1.1` `LangfuseSpanProcessor` on a `BasicTracerProvider` (`sdk-trace-base@2.12.1`) + a global `AsyncLocalStorageContextManager` (2.x; keep OTel at 2.x and the exporter below 0.300). The user, session, tags and metadata come from `propagateAttributes` inside `startActiveObservation`. `await processor.forceFlush()` before returning sent the root, `invoke_agent`, step, `chat` and `execute_tool` spans with `user.id`, `session.id` and `gen_ai.*` usage to a mock OTLP endpoint (gzip JSON, Basic auth). Initialize once per isolate; this was verified across a cold and a warm handler call.
  - (c) Langfuse Hobby: **50k units/month, 30 days data access, 2 users, free.** The 90 days / 100k units figure belongs to Core ($29/month). Source: `curl -sL https://langfuse.com/pricing`, fetched November 28, 2026. The page says older data is still stored and becomes visible again after an upgrade. Decision: accept Hobby's 30 days for now and keep eval-worthy traces as dataset items. One tool turn exported 7 observations (≈8 units), so roughly 6k turns/month fit.
  - (d) Verified without keys: package loading, the tool loop, the step limit and the OTLP export/flush, in plain Deno and in `index.ts` under `Deno.serve`. These used only `--allow-net --allow-env --allow-sys=hostname`. Not verified: the real Supabase edge runtime. `supabase functions serve` needs no login but needs Docker plus the local stack (`ServeLocalDbInspectError`), and a Colima VZ VM would not boot on this headless Mac mini, so it was deleted. Risk: `import 'ai'` → `@ai-sdk/gateway` → `@vercel/oidc` calls `os.hostname()` at load. Check that first under `functions serve`; if the runtime rejects it, use the plan's fetch-adapter fallback. Still needs keys: live Anthropic/OpenAI calls (tool use, caching, cost) and live Langfuse ingestion and rendering.
  - Next: CC-002 may proceed. The edge-runtime check moves to the first `supabase functions serve` run on a machine with Docker, no later than CC-009.
- Current: None. WP-031's Supabase CLI blocker cleared this session (see below); [AI_COACHING_PRD.md](AI_COACHING_PRD.md) remains a draft only, no implementation authorized, WP-032 remains in Backlog for refinement.
- Decisions: Versioned agent guide exposed through database briefing; WorkoutPal data is the baseline, with authorized session-available external context as optional enrichment. Reviews disclose sources/coverage; reusable external preferences require user confirmation. Existing Supabase MCP, offline UI, and user-approved routine proposals remain the direction. Access boundaries, scheduling, and external-source availability remain open. Operational note for future Supabase changes: `npx supabase migration list --linked` shows both 001 and 002 as unapplied remotely, but 001's schema is already live (it was applied out-of-band, not through tracked `db push`) — running `supabase db push` as-is would replay 001's `create table` statements and fail. Apply new SQL via `npx supabase db query --linked --file <path>` instead (same mechanism already used for `supabase/tests/rls.sql`), or repair the migration ledger first if switching to `db push`.
- Validation: WP-031 — `npx supabase login` succeeded (the CLI had no stored token, and `projects list` without `--debug` hung rather than failing fast; `--debug` showed it actually was authenticated). Applied `supabase/migrations/002_delete_completed_workouts.sql` via `db query --file`, then fixed a bug in my own `supabase/tests/rls.sql` addition (it inserted rows for two different owners after the session had already switched to the `authenticated` role/JWT for one owner, which RLS correctly rejected; moved that fixture insert before `set local role authenticated`) and confirmed `db query --file supabase/tests/rls.sql` now prints PASS, including the completed-workout delete check. AI coaching draft: documentation and relative links reviewed, no runtime changes or tests needed.
- Existing blockers: None. WP-009, WP-010, and WP-031 are all implemented and now sit in Verify awaiting the on-device checks listed there (WP-031's remote delete path is confirmed server-side via the RLS test, but not yet exercised from the app on the phone).
- Exact next action: Reopen the AI coaching draft's "Decisions to revisit before implementation" with the user when returning to that thread; do not build it yet. Otherwise the next Ready task remains WP-001; inspect `src/data/database.ts` and `app/workout.tsx`.

## Ready

- **WP-001 Copy history:** Look up the latest completed session containing an exercise; return its sets in order without mixing sessions. Handle no history and unequal set counts.
- **WP-003 Copy preceding set:** New sets inherit available weight/reps from the preceding set, remain incomplete, and preserve bodyweight behavior.
- **WP-005 Exercise records:** Calculate local history, heaviest weight, reps at a given weight, and bodyweight rep records. Normalize units, exclude incomplete sets, distinguish ties/new records, and reflect history corrections.
- **WP-011 Reuse history:** Repeat with fresh IDs and incomplete sets, preserving the original and respecting an existing active workout. Save exercise order/set counts as a named routine.

## In progress

None.

## Verify

- **WP-009 Edit history data:** Validate completed weight/reps, name, and date edits; persist offline, enqueue changes, and preserve corrections through remote merge. Implemented via `saveHistoryEdits`; typecheck/tests/export pass. Needs on-device check: edit while offline, restart app, confirm correction persists and later syncs/merges without reverting.
- **WP-010 Edit history UI:** Clear save/cancel and input validation; after WP-009. Implemented in `app/history/[id].tsx`. Needs on-device check: VoiceOver/large-text pass on the new inputs, and that Cancel truly discards in-progress edits.
- **WP-031 Delete history:** Delete a whole completed workout, a single exercise from a past workout, or a single completed set, with the deletion persisting through sync (not just locally). Guards against leaving a workout with zero exercises or an exercise with zero sets — delete the parent instead. Implemented (`deleteWorkout`/`deleteHistoryExercise`/`deleteHistorySet` in `src/data/database.ts`, remote delete handling in `src/data/sync.ts`, trash-icon UI in `app/history/[id].tsx`). `supabase/migrations/002_delete_completed_workouts.sql` is now applied to the linked project and `supabase/tests/rls.sql` passes (confirms an owner can delete their own completed workout and not another owner's). Needs on-device check: delete a set/exercise/workout while offline, confirm it stays deleted after restart and after the next sync (no resurrection via pull), and that the "only exercise"/"only set" guard alerts fire correctly.

## Blocked

None.

## Backlog

Ordered by feature priority; dependencies constrain eligibility.

- **WP-002 Use last workout:** Explicit action fills only empty values, converts lb/kg numerically, handles bodyweight/missing history/set counts, and never completes sets; after WP-001.
- **WP-004 Copy QA:** Verify offline/restart, unit conversion, and set matching; after WP-002, WP-003.
- **WP-006 Exercise detail:** Dated sets, defined record values, simple trend chart, and first-workout/empty states; reachable from workout/history; after WP-005.
- **WP-007 Record feedback:** Noninterrupting new-record indication or post-workout summary; after WP-005.
- **WP-008 Progress QA:** Mixed units, ties, first sessions, corrected history, and iPhone chart readability; after WP-006, WP-007; recheck after WP-012. If estimated 1RM is later added, label the estimate and document formula/valid inputs.
- **WP-012 History QA:** Corrections/reuse work offline, after restart/sync; originals remain intact and previous values reflect edits; after WP-010, WP-011.
- **WP-013 Routine target design:** Optional rep ranges, weight targets, and exercise rest durations; define precedence over copied history.
- **WP-014 Target storage:** Compatible local/remote persistence and sync with defaults preserving existing routines; after WP-013.
- **WP-015 Target UI:** Edit/display targets distinctly from actual performance; targets never complete sets. Verify offline/sync; after WP-014.
- **WP-016 Notes:** Reusable exercise notes; distinguish session notes if included. Implement persistence, sync, and editing.
- **WP-017 Set types:** Warm-up/working labels, existing sets default to working; define consistent treatment in totals, charts, and records.
- **WP-018 Effort tracking decision:** Explicitly defer or implement one explained scale with storage/logging behind an opt-in setting.
- **WP-019 Metadata QA:** Notes/types survive offline logging, reuse, history editing, and sync; after WP-016, WP-017, and WP-018 if implemented.
- **WP-020 Timer controls:** +30 seconds/restart; reschedule notifications and cancel obsolete alerts.
- **WP-021 Exercise rest:** Exercise duration with global fallback; reuse target storage; after WP-014.
- **WP-022 Timer QA:** Adjustments, cancellation, background/foreground accuracy, and notification delivery on physical iPhone; after WP-020, WP-021.
- **WP-023 Live Activity (later):** Scope/implement Lock Screen timer and native lifecycle; separate from basic timer completion.
- **WP-024 Weekly data:** Local completed-workout count and optional weekly goal; define/test local week boundaries.
- **WP-025 Weekly UI:** Home summary and history calendar with empty states; after WP-024.
- **WP-026 Weekly QA:** Offline updates, history date corrections, midnight/DST boundaries; after WP-025.
- **WP-027 Superset data:** Routine/session grouping, repeat/save/sync persistence, and rest timing semantics.
- **WP-028 Superset UI:** Grouping controls and alternating-set flow; preserve ordinary workouts; after WP-027.
- **WP-029 Substitution:** Session-only replacement preserves position and logged performance, uses replacement history, and makes saved-routine changes explicit. Independently deliverable from supersets.
- **WP-030 Group/substitution QA:** Offline, restart, repeat, and sync; after WP-028, WP-029.
- **WP-032 AI coaching concept:** Refine [draft PRD](AI_COACHING_PRD.md) with the user; resolve agent access, scheduling, context/output contract, and proposal acceptance before creating implementation tasks. Idea only; not approved to build.
- **QA-001:** Physical-iPhone offline logging, reconnect, and sync.
- **QA-002:** Active-workout recovery and timer across backgrounding/restart.
- **QA-003:** Larger text, VoiceOver, touch targets, and keyboard in active workouts.

## Done

- **WP-033 CC-001 spike:** AI SDK v7 tool loop + step limit and the Langfuse OTel export/flush were verified in Deno without keys; Langfuse Hobby is 50k units and 30 days. Edge-runtime and live-key checks are still pending (see Handoff). Evidence: `supabase/functions/_spike-cc001/README.md`, 7/7 checks on November 28, 2026.
None.

## Code entry points

- Copy/logging: `app/workout.tsx`, `src/data/database.ts` (`hydrateSession`, `createWorkout`, `addSet`), `src/domain.ts`.
- Progress/history: `app/history/[id].tsx`, `src/data/{database,repository,sync}.ts`, `src/{domain,types}.ts`; exercise detail needs a route.
- Targets/notes/grouping: `app/routine/[id].tsx`, `app/workout.tsx`, `src/types.ts`, `src/data/database.ts`, `src/components/ExercisePicker.tsx`.
- Timer: `app/workout.tsx` (`TimerBanner`), `src/services/timer.ts`, `src/context/AppContext.tsx`, `app/(tabs)/settings.tsx`.
- Weekly: `app/(tabs)/{index,history}.tsx`, `src/data/database.ts`, `src/utils.ts`.

## Shared acceptance

- Follow `AGENTS.md`: local-first writes, stable client IDs, serialized SQLite/sync, RLS ownership boundaries, and accessible workout controls with minimal prompts. Keep advanced fields optional.
- Persistence changes preserve existing records and cover SQLite upgrades, outbox payloads, remote migrations, and merge behavior as applicable. Relevant flows work offline, after restart, and after sync.
- Verify task criteria and meaningful calculation/transformation regressions. Material changes require `npm run typecheck`, `npm test`, and `npx expo export --platform ios`.
- Record actual results and pending device checks in Handoff; required unverified checks keep the task in Verify.
- **WP-033 CC-002 memory model (November 28, 2026): done, pure TypeScript, no keys, no network, no deploy.** `src/coaching/memory.ts` + `src/coaching/memory.test.ts`: `MemoryCategory`, `CoachMemoryV1`, `MemoryOp`, `validateMemoryOps` (unknown ids, text over 280 chars, more than 5 ops per turn; limit parameter defaults to 5, up to 15 for the end-of-session pass), `applyMemoryOps` pure reducer (a normalized-text save becomes an update), `invertMemoryOp`, `isDueForReview`, `selectMemoriesForPrompt` (injury/goal/constraint always included, rest by most recently updated; returns `{included, omitted, omittedCount}`).
  - Validation: `npm run typecheck` exit 0; `npm test` 70/70 pass (11/11 new memory tests); `npx expo export --platform ios` exit 0; `git diff --check` clean.
  - Note: Codex crashed mid-run when the Mini disk hit 100% ("No space left on device") during an extra Detox build it started after the four checks had passed; the disk was freed by removing the regenerable `~/.cache/uv` cache (2.5 GiB free after) and the four checks were re-run independently with the same green results. Detox was not re-run; it is not part of CC-002 acceptance. Disk is still tight: Docker Desktop holds ~41 GiB (`~/Library/Containers/com.docker.docker`) — a `docker system prune` / disk-image resize is Utsav's call.
  - Next: CC-003 (episodes model) may proceed. (Done; see above.)
- **WP-033 AI Coach chat with memory:** Conversational coach in the Coach tab that learns goals, preferences, injuries, and other facts as user-editable memories (long-term facts, episodic session summaries, short-term session context), with full chat history synced to Supabase, traced and evaluated in Langfuse. Plan, architecture diagram, and CC-001–CC-017 task breakdown: [AI_COACH_CHAT_PLAN.html](AI_COACH_CHAT_PLAN.html). Start with the CC-001 spike; work on branch `feature/coach-chat`; after WP-032. CC-002 and CC-003 done on November 28, 2026 (see Handoff); next is CC-004.

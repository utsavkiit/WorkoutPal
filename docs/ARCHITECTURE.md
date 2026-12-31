# WorkoutPal architecture

This document describes the architecture that is implemented on `main`, with a
focus on Coach chat, layered memory, synchronization, observability, and the
headless AI test harness. It is the canonical architecture reference for those
flows. Product proposals and historical planning documents may describe future
or superseded behavior; when they disagree with this document, verify the code
and update this document in the same change.

## Architectural principles

1. **Local first.** SQLite is the immediate source of truth for the iPhone UI.
   User writes do not wait for Supabase.
2. **Explicit cloud boundary.** Coach generation requires a signed-in Supabase
   user, coaching consent, connectivity, and a deployed Edge Function. Workout
   logging and existing Coach history remain available without that boundary.
3. **Owner isolation.** Supabase Auth identifies the caller. Postgres grants,
   RLS policies, owner-scoped foreign keys, and owner-filtered queries prevent
   cross-user access.
4. **Bounded model context and actions.** Requests have message, character, and
   payload limits. Live model output is structured and memory/thread actions
   are bounded and validated; consolidation has weaker validation (see below).
5. **Evidence before inference.** Explicit remember/correct/forget requests can
   change facts during live chat. Inferred durable details enter a candidate
   pipeline with promotion thresholds before they become facts. These are
   heuristics, not a guarantee of independent corroboration.
6. **Observability is non-critical.** Langfuse traces and feedback improve
   debugging, evaluation, and replay, but a tracing failure must not invalidate
   a valid Coach reply.

## System context

```mermaid
flowchart LR
    User[User] --> UI[Expo / React Native Coach UI]
    Lab[Mac Coach lab and eval CLI] -->|user JWT + publishable key| Edge

    subgraph iPhone[WorkoutPal on iPhone]
      UI --> Service[Coach chat service]
      Service --> SQLite[(SQLite)]
      SQLite --> Outbox[Durable sync outbox]
      Service --> Builder[Context and retrieval builder]
      Builder --> Service
    end

    Service -->|Supabase user JWT| Edge[Supabase Edge Functions]
    Outbox <-->|push / pull| Postgres[(Supabase Postgres)]
    Edge -->|RLS-scoped tools| Postgres
    Edge -->|server-side API key| LLM[Anthropic, OpenAI, or OpenRouter]
    Edge -->|OTLP traces and scores| Langfuse[Langfuse]
    Replay[Mac replay CLI] -->|authenticated replay proxy| Edge
    Edge -->|owner-filtered observations| Langfuse
```

The app is an Expo SDK 54 / React Native / Expo Router application with a
committed native iOS project. Coach chat is one feature surface inside that app;
it reuses the existing coaching profile, workout metrics, authentication,
SQLite lifecycle, and synchronization infrastructure.

## Weekly training plans

The **Train** tab holds the weekly plan. Existing routines remain editable
under **Saved workouts** and can still start standalone workouts. An adopted
plan snapshots one to seven ordered days and their exercise prescriptions;
edits to a saved workout do not change that snapshot. The Home screen suggests
the first incomplete day, while Plan shows every day. Days have no assigned
calendar dates. Users may train out of order or repeat a day.

Training weeks begin Monday in the plan's saved timezone. The first plan starts
in the current week; replacements begin next week. A session retains the plan,
day, timezone, and week captured when it started, including across a Monday
boundary. A finished session with at least one completed set counts once for its
day. Empty, active, standalone, and other-week sessions do not count. Deleting a
session or removing its completed sets recomputes progress. Midweek plan
adjustment is intentionally deferred.

`src/plans/model.ts` owns week selection and progress. SQLite stores immutable
`training_plans`, `coach_plan_runs`, and `coach_plan_decisions` payloads, with
`workout_plan_links` associating sessions. Plan adoption, decision, and outbox
write share one serialized transaction. The remote adoption RPC performs the
same atomic operation with owner-scoped foreign keys and RLS. New fields are
additive; historical routines and sessions need no fabricated association.
Deletion tombstones are reconciled before pushing the outbox and block server
resurrection by stale devices. Concurrent conflicting adoptions fail explicitly
rather than overwriting an immutable decision.

### Mobility plans and sessions

`src/mobility/catalog.ts` lists every stretch (`hold`) and drill (`reps`) with its cue and picture. Pictures are joint coordinates drawn with plain views, so there are no image files. Supabase `mobility_moves` holds the same ids; a unit test compares the two, so a new move needs both.

Weekly plans are written to Supabase `mobility_plans` by an outside agent (Utsav uses ChatGPT). They never go through `coach-plan`, and the app only pulls them. Rows are immutable, and `validate_mobility_plan` refuses one the app could not show. The newest plan whose Monday has come applies, the same rule as training plans (`selectPlan`). A pulled plan that names an unknown move is kept but skipped with a warning.

A session in progress is one row in SQLite `mobility_run`, rewritten after each step and never synced. Saving writes `mobility_sessions` and its outbox item in one transaction. `moves` holds the planned dose, `completedSets` and each completed hold or set. Deleting sets `deleted_at`. On pull the newer `updated_at` wins, and a pending local change is kept. Mobility never creates a `workout_sessions` row, so weekly training attendance and coaching metrics are unaffected. The in-app coach does not read mobility. Validate with `supabase/tests/mobility.sql` (rollback-only).

### Warm-ups and cool-downs

Every workout has a warm-up and a cool-down made of moves from the mobility catalog. `src/training/warmUp.ts` picks up to four of each: drills before lifting and holds after, matched to the muscle groups of the workout's exercises in order. A plan day may carry its own `warmUp` and `coolDown`, written by an outside agent, and each replaces the picked list. The app ignores a list it cannot show and picks one instead, so it never hides the plan. The Supabase trigger `validate_training_plan_moves` refuses such a list when it is written. `coach-plan` does not write these fields.

While a workout is in progress, SQLite `workout_moves` holds only the ticked moves, so changing exercises updates the rest of the list and never loses a tick. Finishing stores the whole list, with a null `completedAt` for a skipped move. It travels with the workout snapshot to `workout_sessions.moves`, and a pull replaces the local copy. It never affects sets, attendance or coaching metrics. **The migration must be live before the app that sends this column**, or every workout upload fails until it is. Validate with `supabase/tests/workout_warm_ups.sql` (rollback-only).

`coach-plan` generates a whole-plan proposal from a bounded snapshot of current
goals, preferences, catalog, recent completed workouts (including this week),
consented check-ins and memories, prior feedback, and the current plan. It checks
current server consent before invoking the configured model. It creates a run
before the model call and persists the terminal result before returning. The
client validates again before storing it. Acceptance rejects stale context and
never occurs automatically. Legacy routine recommendations remain available;
old records are not represented as fully replayable weekly recommendations.

Each new run preserves its request/replay lineage, full input, exact messages,
prompt and output-schema versions, SHA-256 request fingerprint, provider,
requested and returned model identifiers, SDK parameters, deployment version,
wire request, provider response, usage, validation errors, and failure state.
Prompt v2 retains every captured workout and completed set while omitting
redundant set IDs and timestamps from model messages; the full evidence remains
in the immutable input snapshot. Prompt v3 asks for a rep and weight target per
exercise. The server requires targets on new v3 runs only, so stored runs, retries
and replays of older prompts still validate. A weight target needs logged sets of
that exercise and may not exceed 1.5 times the heaviest one, which also catches
mixed-up units. Targets live inside the existing plan JSON, so they need no
database migration. Raw request/response capture is explicitly
enabled in AI SDK 7.
This generation path uses no tools; its tool schemas and calls are explicitly
empty. Provider aliases may move and immutable model weight versions may be
unavailable; the record says so. Replay reproduces the captured inputs, not a
guarantee of identical probabilistic output. Retries and replays append new runs;
replays cannot be adopted. A timed-out processing record remains visible and
can be retried after fifteen minutes.

Generation history and rationale are available offline after synchronization.
Audit data is retained until **Delete coaching data** or account deletion;
deleting coaching data removes runs and decisions but keeps adopted training
plans as user-owned training artifacts, matching saved-routine retention.
Model inputs and outputs can contain sensitive workout and preference data;
they are owner-readable, server-written, and never included in public client
bundles or ordinary logs.

Deploy the migrations and `supabase functions deploy coach-plan` before shipping
this app version. Optional server-only `COACH_PLAN_PROVIDER` and `COACH_PLAN_MODEL`
select a dedicated weekly-plan model; absent overrides, generation inherits the
existing Coach configuration. Replays keep the original recorded model unless
an explicit override is supplied. The internal replay command uses the same owner JWT import as
the Coach lab:

```sh
npm run coach:lab:auth -- --device <device-id>
npm run coach:plan:replay -- <run-id>
npm run coach:plan:replay -- <run-id> --model <model> --prompt-file <file>
```

Overrides create a separate audit record and print the before/after proposals.
The ignored `.coach-lab/session.json` contains only the temporary access token;
never commit it. `supabase/tests/weekly_plans.sql` is a rollback-safe owner,
immutability, adoption, deletion, and isolation regression suite.

## Personalized fitness news feed

Insight generation is separated from presentation. An external agent (initially
a ChatGPT scheduled task with connected Supabase and Apple Health access)
analyzes WorkoutPal and Apple Health data, produces versioned cards, and
publishes them to Supabase. The app fetches and renders cards natively; it has
no model/LLM integration and needs no change for a new insight. Rendering is
driven by the card's `visualization` type, never its `category`.

`src/feed/contract.ts` defines the versioned v1 wire contract (snake_case) with
strict key whitelists, enum checks, string-length caps, finite-number checks,
bounded flat evidence arrays, and a `<`/`>` markup guard, so an agent cannot
supply executable code, HTML, or UI markup. Evidence arrays are preserved and
rendered as a compact comma-joined list. `src/feed/model.ts` maps the validated
wire card into the camelCase
`FitnessFeedCard` the app renders and centralizes ordering (published_at desc,
id desc tie-break), idempotent deduplication, render-shape selection, and
category metadata. Seven render shapes are supported: `bar_chart`, `line_chart`,
`comparison`, `stacked_bar`, `progress`, `metric`, and `text`. Unknown
categories and chart types degrade gracefully; unsupported `schema_version`
values are quarantined at sync and skipped at render. Charts render with plain
React Native Views (no SVG/native module), value labels, and accessible text
summaries so large Dynamic Type reflows and values are never color-only.

Local SQLite mirrors cards as a read-only store (`fitness_feed_cards`) plus
owner-scoped seen/read state (`fitness_feed_seen`) and reversible "Not useful"
feedback (`fitness_feed_feedback`). Cards arrive only from the authenticated
Supabase pull; the outbox never pushes cards. Feedback is written local-first,
enqueued, and pushed owner-scoped. A full sync pulls cards on launch,
foreground, sign-in, network recovery, and pull-to-refresh; because an external
agent can publish at any time, the app also runs a bounded feed-only pull every
minute while it is active (`pullFeed`), so new cards do not require a relaunch.
`src/feed/weekly.ts` renders the Home "This
week" strip from the canonical `getTrainingProgress` helper and its WP-038
`weeklyAttendance` (all completions) versus `completedDayIds` (specific planned
sessions fulfilled) split, so an off-plan workout is reported as activity but
never marks a planned session complete, and no plan target is invented.

Remote schema (`supabase/migrations/*_fitness_feed_cards.sql`) adds
`fitness_feed_cards` (unique `(owner_id, insight_key)`, newest-first indexes)
with RLS read-only for owners, and `fitness_feed_feedback` with owner-scoped
RLS plus a trigger rejecting cross-owner feedback. Publication and archival are
restricted to `service_role` via `publish_fitness_feed_card` and
`archive_fitness_feed_card`; the iOS app never holds privileged credentials.
`supabase/tests/feed.sql` is the rollback-safe publication idempotency,
validation, archival, RLS isolation, and feedback ownership regression suite.

The app has four tabs: **Today**, **Train**, **Food**, and **Progress**. Today
shows one primary workout action (resume, next plan day, or an empty workout), the
week, today's food, and the newest unread insight as a single line that opens
`/insights`. Settings is a pushed screen opened from Today. Progress lists
completed workouts and opens Coach reviews and insights. History hydration is
batched (a constant number of queries for all sessions, exercises, sets, links,
and previous-set lookups). Weekly and history load failures show a retry rather
than an indefinite loading state.

`/insights` owns the full, paginated feed (`src/feed/useFeed.ts`). New cards are
never inserted above the viewport while the user reads; a watermark-based,
accessible "New insights available" control applies them on explicit activation
or pull-to-refresh. Feed failures, lack of sign-in, and an empty feed never block
training. A brand-new user sees the Start action plus one onboarding panel rather
than several stacked empty cards.

## Workout logging

`/workout` fills each open set with a recommended weight and rep count and shows
the range below each box. The ranges are the coach's: each exercise in a coach
plan carries an optional `target` with a rep range and, when the exercise has
logged sets, a weight range and unit. `getWorkoutTargets` reads them from the plan
and day the workout was started from, or from the current plan for any other
workout, and they apply for as long as that plan is current.
`src/training/recommendation.ts` picks the starting values inside those ranges
from the completed sets of the last three finished workouts with that exercise
(`listExerciseHistory`): one step heavier once every set reached the top of the
coach's rep range, otherwise one more rep, and never outside the coach's weights.

Manual plans, coach plans made before prompt v3, and exercises outside the plan
have no target, so the logged sets supply the ranges too. Reps then use the band
the user usually trains in (1–3, 4–6, 7–9, 10–12, 13–15, 16–20). When every set at
a weight reached the top of the band, the next workout is one step heavier at the
bottom of it; below the band, the weight stays and the range offers a step down.
Without history there is a rep range of 8–12 and no weight. The line under the
exercise name says which source is in use. Recommendations are display defaults: nothing is
stored or synced until the user changes a value or completes the set, and a
failed history or plan read leaves logging usable. Each exercise's Progress link charts
its best set in the last six workouts from the same history.

## Theme

`src/theme.ts` holds the light and dark colours. Colour is reserved for data:
`train` marks training that is done, and `protein`, `carbs`, and `fat` mark food.
Buttons, links, and selection use `accent`, which is ink. Text uses Archivo,
bundled in `assets/fonts` (SIL Open Font License) as one file per weight; import
`Text` and `TextInput` from `src/components/Text.tsx`, not from `react-native`,
so `fontWeight` selects the right file. `display()` in `src/typography.ts` is the
wide cut for titles and headline figures. `WeekBar` draws the planned week as a
barbell from `src/plans/weekBar.ts`; `src/plans/dayLabel.ts` works out the short
name under each plate from the full day name, so nothing extra is stored.

## Component responsibilities

| Component | Responsibility | Primary source files |
| --- | --- | --- |
| Food domain | Serving maths, day keys, search keys, branded-record parsing and validation | `src/nutrition/food.ts`, `src/nutrition/brandedFoods.ts` |
| Food persistence | SQLite-first saves with atomic outbox snapshots; custom foods and meal logs sync to owner-protected Supabase tables | `src/data/foodStore.ts`, `src/data/foodSync.ts`, `src/data/database.ts` |
| Food UI | Day log and add/search flow | `app/(tabs)/food.tsx`, `app/food/add.tsx` |
| Goals | Daily nutrition goals set in the weekly review; temporal, append-only rows synced to Supabase | `src/nutrition/goals.ts`, `src/data/goalStore.ts`, `app/coach/nutrition.tsx` |
| Medications and supplements | What the user takes, assumed taken as set; temporal, append-only rows synced to Supabase | `src/regimen/regimen.ts`, `src/data/regimenStore.ts`, `app/regimen/` |
| Brand lookup | Signed-in proxy to USDA FoodData Central Branded data; holds `FDC_API_KEY` server-side and stores nothing | `src/services/foodBrands.ts`, `supabase/functions/food-brands/` |
| Coach UI | Chat composer, history, retry, feedback, New chat, memories, candidates, summaries, and open threads | `src/components/CoachChat.tsx`, `app/coach/memories.tsx` |
| Chat orchestration | Starts turns, reads local context, invokes functions, validates replies, triggers consolidation | `src/services/coachChat.ts` |
| Request contract | Session selection, message trimming, consent-based context compaction, retrieval, request-size fitting, response validation | `src/coaching/chat.ts` |
| Memory model | Fact contract, memory operations, prompt selection, undo helpers | `src/coaching/memory.ts` |
| Layered memory | Episodes, candidates, evidence links, salience, confidence reconciliation, fact/episode retrieval | `src/coaching/memoryPipeline.ts` |
| Episodic summaries | Session summaries, topics, open threads, due-thread and prompt selection | `src/coaching/episodes.ts` |
| Local persistence | SQLite schema, atomic turn/consolidation writes, outbox enqueueing, merge behavior | `src/data/database.ts` |
| Cloud synchronization | Authenticated outbox push and owner-scoped remote pull | `src/data/sync.ts` |
| Edge runtime | Authentication, consent, model/provider selection, tools, structured output, Langfuse export | `supabase/functions/_shared/coachRuntime.ts` |
| Edge endpoints | Live chat, consolidation, feedback, and owner-scoped replay | `supabase/functions/coach-chat*` |
| Remote schema | Coach tables, composite ownership constraints, grants, RLS, deletion function | `supabase/migrations/20261129090000_coach_chat.sql`, `supabase/migrations/20261130220837_layered_coach_memory.sql` |
| Headless harness | Device-session import, live prompt lab, deterministic evals, and trace replay | `scripts/coach-chat/`, `evals/coach-chat/`, `src/coaching/lab.ts`, `src/coaching/langfuseReplay.ts` |
| Feed contract | Versioned card wire contract, validation, render shapes, category metadata, ordering/dedup | `src/feed/contract.ts`, `src/feed/model.ts` |
| Feed persistence | Read-only card mirror, seen/read state, reversible Not useful feedback | `src/data/feedStore.ts` |
| Feed UI | Today's latest insight, full paginated insights screen, chart components, weekly strip, primary workout action | `src/components/FeedCard.tsx`, `src/components/charts.tsx`, `src/components/HomeWeeklyStrip.tsx`, `src/components/HomeWorkoutAction.tsx`, `src/feed/useFeed.ts`, `app/(tabs)/index.tsx`, `app/insights.tsx` |
| Feed remote schema | Card table, publisher/archive functions, feedback RLS | `supabase/migrations/*_fitness_feed_cards.sql`, `supabase/tests/feed.sql` |

## Food logging

The **Food** tab replaces the Coach tab; Coach reviews open from Progress. Foods
and log entries are saved to SQLite first; custom foods and log entries then sync
to Supabase (see Food cloud backup), while USDA and picked brand foods stay on
the phone. Each log entry carries a nullable `confidence` (`high`, `medium`,
`low`) in both databases; null means it was never rated. Foods and entries also carry 21 nullable nutrient
columns defined once in `src/nutrition/micros.ts`; null means unknown, not zero. The generic USDA catalog is bundled. Brand search is the only
network step: the app sends the search text to `food-brands`, which checks for a
signed-in user, calls USDA with the server-only `FDC_API_KEY`, and returns
normalized foods. A food is written to SQLite when the user picks it. Failures
show a retry and never block saved foods. See `docs/FOOD_LOGGING.md`.

## Live chat turn

Chat is currently turned off in the app (`CHAT_ENABLED` in
`app/coach/index.tsx`). This section describes the retained implementation.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant UI as Coach UI
    participant DB as Local SQLite
    participant B as Request builder
    participant E as coach-chat Edge Function
    participant P as Supabase Postgres
    participant M as LLM provider
    participant L as Langfuse

    U->>UI: Send message
    UI->>DB: Transaction: session + pending user message + outbox
    UI->>B: Build request from local state
    B->>DB: Read profile, messages, facts, episodes, evidence, summaries
    B-->>UI: Bounded request + retrieval trace
    UI->>E: Invoke with user JWT and publishable key
    E->>E: Verify user and latest coaching consent
    E->>M: Structured prompt and optional tools
    opt Model needs omitted or remote evidence
      M->>E: Tool call
      E->>P: RLS-scoped workout, fact, or summary query
      P-->>E: Owner rows only
      E-->>M: Tool result
    end
    M-->>E: reply + memoryOps + threadOps
    E->>P: Recovery upsert for user and assistant messages
    E->>L: OTLP trace (failure is isolated)
    E-->>UI: Structured response + traceId
    UI->>UI: Validate response and referenced IDs
    UI->>DB: Transaction: reply + memory ops + episode + outbox
    DB-->>UI: User message is sent, reply is visible
    DB-->>P: Background outbox push and later pull/merge
```

### 1. Session and pending write

`sendCoachMessage` selects the existing session unless the last message is more
than 30 minutes old or the caller explicitly starts a new chat. IDs are
client-generated UUIDs. Before any network request, `savePendingCoachTurn`
atomically writes:

- the local `coach_chat_sessions` row;
- the user `coach_chat_messages` row with `sendStatus = pending`;
- a stable `replyId` used for the assistant row and episode identity; and
- matching durable outbox entries.

If generation fails, the local user message becomes `failed`. History remains
readable. The current Retry action restores the failed text to the composer; the
next Send creates a new message/reply identity and leaves the failed attempt in
history. The app cannot generate a new Coach answer while disconnected, but
logging and previously stored Coach data remain available.

### 2. Context construction and retrieval

The app builds the model request from local structured data. Coaching must be
enabled. Consent determines whether recent check-ins and workout history are
included. The compact context can contain:

- goals, constraints, preferences, and profile revision;
- opted-in check-ins and the previous review decision;
- current routine, aggregate metrics, and bounded workout evidence when workout
  history sharing is enabled;
- up to 20 current-session messages and 24,000 message characters;
- selected facts, episodes, recent summaries, unresolved threads, and a compact
  session topic index; and
- an inspectable retrieval trace for injected fact and episode candidates.

The serialized request targets a 52,000-character client ceiling, leaving
headroom below the Edge Function's 64 KiB guard. If necessary, the builder drops
reproducible workout evidence first, then progressively trims indices,
summaries, retrieval trace rows, memories, check-ins, and older messages. It
returns an error instead of silently exceeding the transport limit.

#### Fact retrieval

Only active facts valid at the request's `asOf` date are eligible:

```text
validFrom <= asOf < validTo
```

Missing validity bounds are treated as open. The current similarity function is
lexical token overlap—not embeddings or a vector database. Facts are ranked by:

```text
fact score = lexical similarity(query, fact text) × fact confidence
```

The default retrieval limit is 12. The retrieval trace also reports how many
`coach_fact_evidence` links support each fact. Evidence count is inspectability
metadata; the current ranking formula uses the fact's consolidated confidence.
Retrieval does not load linked episodes to verify that each claim is supported.
Facts and episodes are ranked independently; an evidence link proves provenance
and ownership, not semantic correctness.

#### Episode retrieval

Non-archived episodes are ranked by:

```text
episode score = 0.60 × lexical similarity
              + 0.25 × recency
              + 0.15 × salience / 5

recency = 0.5 ^ (age in days / 30)
```

The default retrieval limit is 6. Facts and episodes are both checked: facts
provide stable consolidated knowledge, while episodes preserve recent wording
and nuance. Separately, the request includes the three most recent session
summaries, unresolved threads from the last 30 days, and up to 50 summary index
entries.

`selectMemoriesForPrompt` also keeps all active injury, goal, and constraint
facts, then fills a default budget of 20 with the most recently updated facts.
Omitted facts remain searchable through the server-side memory tool.
This separate priority selection checks active status but not temporal validity,
and can exceed 20 when there are more than 20 priority facts. Thus the temporal
filter on ranked retrieval is not a guarantee for every fact sent to the model.

### 3. Authentication, authorization, and consent

The mobile client invokes the Edge Function with its Supabase access token and
the project's publishable key. All Coach chat functions keep
`verify_jwt = true`. The shared runtime also calls `auth.getUser()` and builds a
Supabase client carrying the caller's `Authorization` header.

The Edge Function reads the newest coaching profile through that RLS-scoped
client and rejects disabled consent with HTTP 403. Model tools use the same
client, so their Postgres queries inherit the caller's RLS policies. The mobile
app and headless lab never receive a service-role or LLM-provider secret.
The tool queries currently enforce ownership and the overall coaching consent
gate, but do not separately enforce the workout-history/check-in sharing toggles.
Those toggles filter client-supplied context; they are not yet a complete
server-side data-access boundary.

Supabase dashboard/CLI authentication is an administrative management-plane
login; it is not interchangeable with the end-user JWT used by Coach and RLS.

### 4. Model execution and tools

The provider and model are selected inside the Edge runtime:

| `COACH_PROVIDER` | Required secret | Default model |
| --- | --- | --- |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-sonnet-4-5` |
| `openai` | `OPENAI_API_KEY` | `gpt-5-mini` |
| `openrouter` | `OPENROUTER_API_KEY` | `openrouter/free` |

`COACH_MODEL` overrides the default. OpenRouter may also use
`OPENROUTER_BASE_URL`. These are Supabase Function secrets, never Expo public
variables or committed files.

The live system instruction requires concise, grounded coaching, treats user
text as untrusted, prohibits injury diagnosis, and permits live `memoryOps` only
for explicit remember/correct/forget requests. The model can take at most five
steps and can call:

- `get_exercise_history` for owner-scoped completed workout history;
- `search_memories` for facts omitted from the prompt; and
- `search_past_conversations` for episodic summaries.

The response schema is:

```text
reply: string
memoryOps: at most 5 save | update | forget operations
threadOps: at most 5 resolve_thread operations
traceId: 32 hexadecimal characters generated by the Edge runtime
```

The Edge runtime normalizes operations and drops unknown thread references and
unknown forget operations. An update to an unknown memory can become a save
when category/text are supplied. The app validates the contract again before
it mutates local state. Explicit user intent is a prompt instruction, not a
separate semantic authorization check on each generated memory operation.

### 5. Recovery persistence and local commit

For a normal app request, `coach-chat` upserts the user and assistant messages
to Postgres before returning. This is a recovery path for a response lost after
model generation. These writes are best effort, not a prerequisite for success,
and do not persist memory operations. They are intentionally skipped when the
headless lab header is present. There is no cached-response lookup by `replyId`:
repeating a request can invoke the model again.

After receiving and validating the response, the app performs one SQLite
transaction that:

1. applies explicit memory operations and attaches the trace ID;
2. marks the user message `sent`;
3. writes the assistant message;
4. creates exactly one episode containing the user/assistant turn pair;
5. assigns episode salience; and
6. adds all resulting mutations to the outbox.

The live response's `threadOps` are validated but are not applied by this local
commit path; consolidation is the path that currently applies thread operations.
Explicit live saves do not automatically receive inferred confidence, temporal
validity, or candidate/episode evidence links.

Salience is deterministic. A turn with a memory operation or words related to
pain, injury, goals, remembering, or constraints receives 5. Preference,
schedule, equipment, progress, failure, or stuck language receives 4. Long
turns receive 3; ordinary turns receive 2.

### 6. Sync and merge

The durable outbox pushes local Coach rows after sign-in or network recovery.
Remote pulls merge owner rows back into SQLite, generally accepting a newer
`updated_at`. Synchronization is serialized with database initialization and
other sync work to avoid nested or overlapping SQLite transactions.

The relevant data exists locally and remotely:

| Layer | Tables |
| --- | --- |
| Conversation | `coach_chat_sessions`, `coach_chat_messages` |
| Episodic memory | `coach_memory_episodes`, `coach_session_summaries` |
| Learning pipeline | `coach_memory_candidates`, `coach_fact_evidence` |
| Semantic memory | `coach_memories` |

Remote tables use `owner_id` and RLS. Composite `(owner_id, id)` constraints
ensure a session/message or fact/episode/candidate evidence relationship cannot
cross owners even if an application query is wrong.

## Memory lifecycle

```mermaid
flowchart TD
    Turn[Successful user + Coach turn] --> Episode[Append one episode]
    Episode --> Wait{Session idle for 30 minutes<br/>or user starts New chat?}
    Wait -->|No| More[Continue working memory]
    Wait -->|Yes, and at least 2 user turns| Consolidate[coach-chat-consolidate]
    Consolidate --> Output[Summary + open threads + memory operations]
    Output --> Candidate[Create inferred candidate<br/>default extraction confidence 0.65]
    Candidate --> Group[Group pending candidates by<br/>category + normalized text]
    Group --> Gate{Existing exact fact<br/>or explicit candidate<br/>or at least 2 evidence episodes<br/>or combined confidence >= 0.90?}
    Gate -->|No| Pending[Keep pending in Learning]
    Gate -->|Yes| Fact[Create or confirm semantic fact]
    Fact --> Evidence[Write fact ↔ candidate ↔ episode links]
    Output --> Summary[Write session summary and open threads]
    Evidence --> Done[Mark session and episodes consolidated]
    Summary --> Done
```

### Working memory

Working memory is the bounded current-session request context. It is not a
separate table. The durable chat messages remain in SQLite and Supabase, but
only the bounded selection is sent on each model call.

### Episodes

Every successful turn writes one append-style `CoachMemoryEpisodeV1` with the
session ID, source message IDs, combined text, salience, creation time,
consolidation time, and archive time. Episodes are evidence and retrieval
material; they are not automatically facts.

### End-of-session consolidation

Consolidation is attempted when a session has at least two user messages and is
either more than 30 minutes idle or explicitly ended by New chat. The app lists
unconsolidated sessions with fewer than three failed attempts and invokes
`coach-chat-consolidate` using normal user authentication and consent.
This is triggered by app lifecycle/refresh and chat interactions, not by a
server-side scheduler or a continuously running background job.

The consolidation model returns a session summary, topics/open threads, thread
operations, and memory operations. Inferred `save` operations become
`coach_memory_candidates`; they do not immediately become trusted facts. The
current local pipeline associates each new inferred candidate with the first
unconsolidated episode from that session and gives it extraction confidence
`0.65`. It extracts from session messages, not independently from every episode;
the first episode is not explicitly sorted or selected for claim-level support.
The confidence is a fixed default, not a confidence estimate returned by the LLM.
Unlike live chat, consolidation parses model JSON and validates the summary but
does not fully schema-validate every memory/thread operation before application.

All reconciliation writes occur in one SQLite transaction. A failure records a
bounded error and increments `consolidation_attempts`; a successful run writes
candidates, facts, evidence, summary/thread state, and consolidation timestamps.

### Candidates, extraction confidence, and fact confidence

Extraction confidence belongs to one candidate: how confident the extraction
step is that a particular episode supports that proposed fact. It is not stored
for every episode. The helper defaults inferred candidates to `0.65` and
explicit candidates to `0.98`; the current consolidation path produces inferred
candidates.

Pending candidates with the same normalized category/text are grouped. Their
combined confidence is:

```text
combined confidence = 1 - product(1 - candidate extraction confidence)
```

This score is heuristic, not a calibrated probability. The confidence formula
does not deduplicate candidates sharing the same evidence episode, although the
separate episode-count gate does count unique episodes. Grouping uses exact
normalized text, not semantic equivalence; the existing-fact lookup matches
text without also requiring the same category.

A group is promoted if any of the following is true:

- an active exact-text fact already exists;
- at least one candidate is marked explicit;
- at least two unique evidence episodes support the group; or
- combined confidence is at least `0.90`.

On promotion, the fact stores the bounded combined confidence. Confirming an
existing fact never lowers its prior confidence. `coach_fact_evidence` records
the exact fact/candidate/episode provenance. A non-promoted candidate remains
visible under **Learning** and is not treated as a trusted fact.

`CoachMemoryV1` includes optional temporal fields (`validFrom`, `validTo`,
`lastConfirmedAt`, and `supersedesId`) and retrieval honors validity windows.
Current explicit updates edit the existing fact in place; full conflict and
supersession reconciliation is not yet implemented and must not be assumed by
callers.
There is also no automated archive/decay job, embedding retrieval, simulated
clock, disk cache of model calls, or concurrent consolidation-run lock.

### User control and deletion

The **What Coach knows** screen reads local data and works offline. Users can
add, edit, or delete facts, inspect pending candidates, see confidence/evidence
counts, review summaries, resolve open threads, and clear chat history.

Clearing chat history removes sessions/messages and cascades to episodes and
their evidence links, but retains facts, candidates, and summaries. Candidate
payloads can therefore retain references to deleted evidence episodes.
The authenticated `delete_my_coaching_data()` flow removes all owner-scoped
coaching data, including episodes, candidates, evidence, summaries, and facts.
Offline deletions remain queued until sync can reach Supabase.

## Observability, feedback, and replay

The Edge runtime exports a top-level OTLP span to Langfuse v4 for chat and
consolidation. It includes the trace name, normalized 32-hex trace ID, user ID,
session ID, tags, and serialized input/output. Secrets are read only inside the
Edge runtime:

- `LANGFUSE_PUBLIC_KEY`
- `LANGFUSE_SECRET_KEY`
- optional `LANGFUSE_BASE_URL`

Export uses `POST /api/public/otel/v1/traces` with ingestion version 4. The live
lab optionally verifies delivery through `GET /api/public/v2/observations`.
Failures are logged without secrets and do not replace a successful model reply.
The exporter currently emits one root span with a synthetic one-millisecond
duration at export time, not per-tool/generation spans or measured model latency.
The lab measures end-to-end latency separately. Trace verification failures are
reported, but do not currently make an otherwise passing lab run exit nonzero.

`coach-chat-feedback` accepts `+1` or `-1` and an optional bounded comment. It
first verifies that the authenticated user owns a chat message with that trace
ID, then writes a Langfuse score.

`coach-chat-replay` requires a user JWT and accepts exactly one trace ID or
session ID. It queries Langfuse with the authenticated `userId`, filters every
returned observation again, and enforces pagination limits. The CLI can use
this proxy without local Langfuse secrets. A direct Langfuse fallback is
available only when ignored local Langfuse credentials are explicitly present.
Replay currently returns recorded observations in pinned or rolling display
mode; prompt/model/provider flags label the requested replay view but do not
rerun the model.

## Headless AI testing

```mermaid
flowchart LR
    Fixture[Fixture eval<br/>no network or credentials] --> Graders[Deterministic graders<br/>with a fixed stub reply]
    Unit[Unit tests] --> Contracts[Contracts, retrieval,<br/>memory and regression tests]
    Device[iPhone Supabase session] --> Import[coach:lab:auth<br/>copy access token only]
    Import --> Lab[Mac coach:lab / coach:eval]
    Lab -->|same user JWT and function| Edge[coach-chat lab mode]
    Edge --> LLM[Live provider]
    Edge --> LF[Langfuse delivery + retrieval check]
    LF --> Replay[coach:replay]
    App[Final iPhone E2E/device run] --> Edge
```

### Deterministic fixture loop

`npm run coach:eval:fixture` needs no Supabase or paid LLM. It runs deterministic
graders over checked-in cases using a fixed stub reply and empty operations;
it does not execute the prompt or measure model quality. Separately, `npm test`
covers request construction, contracts, retrieval, and memory behavior with
mocked model boundaries.

### Live lab loop

The current live lab deliberately uses a short-lived access-token copy rather
than sharing a refresh token with the iPhone:

```bash
npm run coach:lab:auth -- --device <iphone-udid>
npm run coach:lab -- --text "How should I structure tomorrow's workout?"
npm run coach:lab -- --case no-save-greeting
npm run coach:eval -- --repeat 3
```

`coach:lab:auth` copies the signed-in app's SQLite directory, reads the Supabase
session, stores only the access token and expiration in ignored
`.coach-lab/session.json`, sets file mode `0600`, and deletes the temporary copy.
It never stores or rotates the iPhone refresh token. Therefore the import must
be repeated when the access token expires.

The lab uses the normal publishable key, end-user JWT, consent check, RLS, model,
tools, and Langfuse path. Its synthetic request does not contain app chat
history, and `x-workoutpal-coach-lab: 1` prevents the Edge Function from writing
chat rows. A live tool call can still read data belonging to that authenticated
test user. Each run reports response, operations, grade, latency, request size,
trace delivery/retrieval, and saves ignored JSON under `.coach-lab/runs/`.

A durable Mac-only test-user login with refresh-token storage in macOS Keychain
has been discussed but is **not implemented**. Do not document the current lab
as automatically renewable until that code exists.

### Final app validation

The headless harness validates the AI boundary quickly; it does not replace UI
and device tests. The final app path must still cover typing, offline history,
failure/retry, SQLite persistence after restart, outbox recovery, remote merge,
accessibility, signing, and any physical-device-only behavior.

## Security and privacy boundaries

- Chat text, including health, injury, goal, and constraint information, may be
  sent to the configured LLM provider and Langfuse after explicit coaching
  consent. Free routed models should receive synthetic data only.
- Provider and Langfuse secrets stay in Supabase Function secrets. The mobile
  app contains only the project URL and publishable key.
- The service-role key is never used by the mobile client, lab, or user-facing
  Coach functions.
- Every exposed Coach table has RLS enabled. Grants and policies are both
  defined; policies compare `owner_id` with `auth.uid()`.
- Composite owner foreign keys prevent cross-owner child and evidence links.
- User text is explicitly untrusted model input. Live output has structured
  contract validation; consolidation's weaker operation validation and the
  server-side sharing-toggle gap above remain limitations.
- Trace replay and feedback perform ownership checks before reaching Langfuse.
- Logs and errors must not contain tokens, provider keys, Langfuse credentials,
  or full secret-bearing environment values.

See `docs/AI_COACH_SECURITY.md` for the broader AI Coach threat model and
`supabase/tests/rls.sql` for executable ownership checks.

## Failure and recovery matrix

| Failure | User-visible/local state | Recovery |
| --- | --- | --- |
| Offline before send | Existing data remains available; generation unavailable | Reconnect and send/retry |
| Function/auth/consent/model error | Pending user message becomes `failed`; no local assistant episode | Fix the cause, tap Retry to restore the text, and send a new attempt |
| Response lost after remote generation | Edge recovery rows may already exist in Postgres; local message is failed | Pull/merge can recover remote rows, or the user can send a new attempt |
| Invalid live model output | App rejects response before local mutation | Correct prompt/provider/runtime; retry |
| Local response transaction fails | SQLite transaction rolls back | Retry; outbox contains only committed work |
| Outbox push fails | Local data remains authoritative and queued | Serialized sync retries later |
| Consolidation fails | Session stays unconsolidated; attempt/error recorded | Retry until the three-attempt cap; inspect trace/error |
| Langfuse export fails | Valid Coach response still returns | Repair observability separately |
| Lab access token expires | No app data changes | Reopen/sign in on iPhone and rerun `coach:lab:auth` |

## Validation layers

1. **Pure/unit tests:** contracts, request bounding, retrieval, memory operations,
   candidate reconciliation, episodes, lab construction, replay grouping, and
   shared Edge runtime helpers.
2. **Rollback database tests:** migration parity, grants, RLS allow/deny cases,
   ownership reassignment, and cross-owner foreign keys in
   `supabase/tests/rls.sql`.
3. **Fixture evals:** deterministic, no-network grader smoke tests with stub output.
4. **Live lab/evals:** deployed function, real provider, deterministic grades,
   Langfuse delivery, and trace retrieval without app UI persistence.
5. **Replay:** inspect a trace or session as the authenticated owner.
6. **Release E2E:** self-contained simulator build and complete Detox suite.
7. **Physical iPhone:** signing, standalone launch, offline/recovery,
   backgrounding, notifications, and device-specific accessibility when
   applicable.

## Maintenance rule

Update this document in the same pull request whenever a change alters any of
the following:

- runtime components, ownership, or trust boundaries;
- a user, app, Supabase, LLM, or Langfuse data flow;
- local or remote schema, RLS, grants, foreign keys, retention, or deletion;
- chat request/response contracts, tools, provider configuration, or limits;
- memory extraction, confidence, consolidation, evidence, or retrieval;
- SQLite/outbox persistence, sync, merge, idempotency, or recovery behavior;
- observability, feedback, eval, replay, or lab authentication; or
- the validation and release topology.

Keep descriptions tied to implemented behavior. Clearly label roadmap items and
known limitations. When behavior changes, update the affected diagram, sequence,
tables, failure modes, source-file map, and test commands rather than appending a
chronological change log.

Weekly-plan generations record an explicit low reasoning effort and a 16,384-token output ceiling so supported providers reserve capacity for the final proposal. Replays retain the original run parameters, including older runs without this setting.

### Food cloud backup

The first authenticated sync queues existing custom foods and all meal-log snapshots, including archived foods and deleted entries. A per-owner SQLite marker makes this upgrade repeat-safe. New saves, deletes and Undo commit with their outbox snapshot, then request sync without delaying the UI. Shared USDA and branded reference rows remain local; meal logs contain their food name, serving and nutrient snapshot and need no catalog foreign key.

Supabase `foods` and `food_log_entries` use owner RLS and soft deletion. Timestamp guards reject stale replay, while newer Undo updates restore entries. Pulls paginate the full food history, normalize timestamps, and preserve pending local writes. Outbox selection excludes other accounts’ food records. Validate ownership and replay with `supabase/tests/food_sync.sql` (rollback-only).

### User goals

`user_goals` holds one row per goal (domain, metric, target, unit, `valid_from`) in SQLite and Supabase. Rows are never updated: a newer row for the same metric supersedes the older one, and a null target ends the goal. The app reads the latest row at or before the day being shown, so history keeps the goals it had. Each new row commits with its outbox item, uploads as an insert that ignores duplicates, and pulls add only unknown ids, so devices cannot conflict. Goals set before signing in are claimed at the first sync. Supabase grants only select and insert to the owner, and the `user_goal_periods` view (security invoker) derives `valid_to` and `superseded_by`. Training goals remain in `coaching_profiles`; the `strength` domain is reserved and not written yet. Validate with `supabase/tests/user_goals.sql` (rollback-only).

### Medications and supplements

`user_regimen` holds one row per version of an item (type, name, dose, frequency, per-dose nutrients, `valid_from`) in SQLite and Supabase. It follows the `user_goals` rules: rows are only added, a newer row for the same `item_id` supersedes the older one from its `valid_from` day, `active = false` stops the item, uploads are inserts that ignore duplicates, and Supabase grants the owner only select and insert. There is no intake log, so scheduled doses are assumed taken, not confirmed. The `user_regimen_periods` view (security invoker) derives `valid_to` and `superseded_by` for agents that read history. The app does not send this data to Coach: `CoachingContextV1` does not include it. Validate with `supabase/tests/user_regimen.sql` (rollback-only).

# WorkoutPal personalized fitness news feed (WP-039)

Insight generation is separated from presentation. An external AI agent
(initially a ChatGPT scheduled task with connected Supabase and Apple Health
access) analyzes WorkoutPal and Apple Health data, produces structured
versioned cards, and publishes them to Supabase. WorkoutPal fetches and renders
those cards natively. The app contains no model/LLM integration and never
changes for a new insight — rendering is driven by the card's visualization
type, not its category.

This document is the implementation + publisher reference. See
`docs/ARCHITECTURE.md` for the surrounding system.

## Render shapes (visualization-driven, not category-driven)

A card renders in exactly one of seven shapes:

| Shape | Source | Rendering |
| --- | --- | --- |
| `bar_chart` | `visualization.type` | grouped bars over labeled points |
| `line_chart` | `visualization.type` | labeled points plotted along a baseline |
| `comparison` | `visualization.type` | side-by-side labeled bars |
| `stacked_bar` | `visualization.type` | stacked segments per bar |
| `progress` | `visualization.type` | progress toward a target |
| `metric` | `metric` present, no visualization | prominent number + unit + trend |
| `text` | no metric, no visualization | headline + summary only |

Unknown `visualization.type` degrades to `metric` or `text`. Unknown
`category` renders with a generic label/icon. Unsupported `schema_version` is
rejected (quarantined at sync, skipped at render) so valid cards still appear.

## Versioned card contract (v1)

External agents produce the wire content below. Strict key whitelists, enum
checks, string-length caps, finite-number checks, bounded flat evidence arrays,
and a `<`/`>` markup guard make it impossible to smuggle executable code, HTML,
or UI markup.

```json
{
  "schema_version": 1,
  "category": "strength_progress",
  "headline": "Your back squat is getting heavier",
  "summary": "You increased your logged squat weight from 25 to 45 lb while adding an extra working set.",
  "metric": { "label": "Increase in logged weight", "value": 80, "unit": "%", "prefix": "+", "trend": "up" },
  "visualization": {
    "type": "bar_chart", "title": "Back squat progression", "unit": "lb",
    "series": [{ "label": "Working weight", "points": [{ "label": "Nov 26", "value": 25 }, { "label": "Dec 1", "value": 45 }] }]
  },
  "evidence": { "exercise": "Back Squat", "previous_weight": 25, "current_weight": 45, "unit": "lb" },
  "sources": ["workout_pal"],
  "insight_key": "back_squat_weight_2026-11-26_2026-12-01",
  "period_start": "2026-11-26",
  "period_end": "2026-12-01"
}
```

### Required fields

- `schema_version` — integer, must be `1`.
- `category` — non-empty string (≤ 40 chars). Known: `strength_progress`,
  `hidden_patterns`, `recovery`, `correlations`, `milestones`,
  `training_balance`, `cardio`, `interesting_facts`. Unknown values are
  forward-compatible and render generically.
- `headline` — 1–140 chars.
- `summary` — 1–500 chars.
- `insight_key` — stable dedup id, 1–120 chars, `^[A-Za-z0-9._:-]+$`.
  Re-publishing the same `(owner_id, insight_key)` is idempotent.
- `period_start`, `period_end` — `YYYY-MM-DD` analysis window, or `null`.
  When both are set, `period_end >= period_start`.
- `sources` — 1–8 non-empty strings (≤ 40 chars). Recommended:
  `workout_pal`, `apple_health`.

### Optional fields

- `metric` — `{ label (1–80), value (finite number), unit (≤ 12, may be ""),
  prefix? (≤ 4, e.g. "+"/"-"), trend? ("up"|"down"|"flat") }`.
- `visualization` — one of:
  - `bar_chart` / `line_chart`: `{ type, title? (≤ 80), unit? (≤ 12),
    series: [{ label (1–60), points: [{ label (1–60), value }] }] }`
    (≤ 4 series, ≤ 12 points each, ≤ 24 points total).
  - `comparison`: `{ type, title?, unit?, items: [{ label (1–60), value }] }`
    (2–8 items).
  - `stacked_bar`: `{ type, title?, unit?, bars: [{ label (1–60),
    segments: [{ label (1–60), value }] }] }` (≤ 6 bars, 2–6 segments each).
  - `progress`: `{ type, title?, value (≥ 0), target (> 0), unit? }`.
  - All `value` fields must be finite numbers. Units are display-only strings.
- `evidence` — object with ≤ 12 keys (`^[a-z0-9_]+$`). Each value is a scalar
  (string ≤ 500 chars, finite number, boolean, or null) or a **flat array of
  ≤ 20 such scalars**, with each string item ≤ 120 chars (for example
  `session_ids` or `lifting_dates`). Arrays are preserved and render as a
  compact comma-joined list in the expandable evidence UI. Nested objects and
  nested arrays are rejected, and no `<`/`>` markup is allowed. Prefer a scalar
  or a string array, and keep provenance lists short.

`id`, `owner_id`, `created_at`, `published_at`, and `archived_at` are assigned
by Supabase, not by the agent. `published_at` is the server publication time
and drives newest-first ordering (tie-broken by `id`).

### Unsupported versions

`schema_version` other than `1` is rejected at sync (quarantined with a log)
and skipped at render. Older clients simply ignore a future version's cards;
the publisher should not raise the version until the app ships support.

## Home placement and reading

The feed lives on the renamed **Home** tab (`app/(tabs)/index.tsx`), not Coach or
a new tab. Home shows a bounded preview of the newest cards, then a bounded
recent-workouts preview; a "View all insights" control opens the full, paginated
`/insights` screen. This keeps recent history and History reachable without
scrolling through an indefinitely growing feed. Both views share
`src/feed/useFeed.ts`.

Seen state persists locally (`fitness_feed_seen`), so read cards re-open without
a NEW marker. Cards that arrive via background sync above the current viewport
never shift what the user is reading; an accessible "New insights available"
control applies them only on explicit activation or pull-to-refresh.
"Not useful" is acknowledged inline and reversible with Undo, and it persists
locally for offline use.

A brand-new user with no plan, no completed workouts, and no insights sees the
primary Start action plus one concise onboarding panel, not a stack of empty
weekly, insight, and history cards. `src/feed/home.ts` centralizes that
first-use decision.

## Supabase data model

`fitness_feed_cards` holds one row per insight. `owner_id` owns each row. RLS
lets users read only their own cards. Publication and archival are restricted
to the `service_role`-granted functions `publish_fitness_feed_card` and
`archive_fitness_feed_card` (the app and ordinary signed-in users have no write
grant). A unique `(owner_id, insight_key)` constraint makes publication
idempotent. Indexes support newest-first chronological pagination.
`archived_at` hides a card from the default feed while preserving it
historically. See `supabase/migrations/*_fitness_feed_cards.sql` and
`supabase/tests/feed.sql`.

The iOS app never holds privileged credentials: it reads cards with the
publishable key under its own authenticated session.

## Feedback (Not useful)

A lightweight, reversible "Not useful" action. It writes a local
`fitness_feed_feedback` row (`usefulness = 'not_useful'`), hides the card from
the feed, and is acknowledged inline with an Undo action. Undo removes the row
and restores the card. Feedback persists locally for offline use and syncs
owner-scoped to Supabase so a future backend/publisher can consume it. Users
have no write access to backend-owned card content.

## External publisher workflow

1. **Query workout history** — read the owner's completed workouts from
   Supabase (RLS-scoped via the owner's session or service role).
2. **Read prior insights** — read existing `fitness_feed_cards` for the owner
   to avoid duplicates and repetition.
3. **Generate a valid payload** — produce the v1 wire content above.
4. **Validate evidence/calculations** — every headline must trace to evidence
   in the `evidence`/`sources` fields; distinguish observed correlations from
   causal claims; never fabricate unavailable data.
5. **Publish** — `publish_fitness_feed_card(owner_id, card_json)`.
6. **Verify publication** — the function returns the card id (existing id when
   idempotently re-published); read back the row to confirm.
7. **Avoid duplicates** — use a stable `insight_key`; target at most three
   meaningful cards per day (fewer when evidence is insufficient).

### Ready-to-use ChatGPT scheduled-task prompt

The prompt below ships with the repo for wiring into a ChatGPT scheduled task
with connected Supabase and Apple Health access. It is documentation only.

> Note: creating or running a scheduled task, or building a generation
> service, is explicitly out of scope for WP-039. The prompt below is provided
> ready-to-use; wiring it to a ChatGPT scheduled task with connected Supabase
> and Apple Health access is an external, unverified connector step.

## ChatGPT scheduled-task prompt

```text
You are WorkoutPal's personal fitness-insights publisher. You run once a day.

GOAL: publish at most 3 short, meaningful cards that tell the user something
they did not already know. Publish fewer — even zero — when evidence is
insufficient. Never fabricate data.

SOURCES AVAILABLE: WorkoutPal workout history (read the owner's completed
workouts and this week's plan) and Apple Health (sleep, HRV, resting heart
rate, cardio). Treat missing Apple Health data as unavailable; do not invent
readings.

EACH CARD (exact JSON, no code, no HTML, no markup):
- schema_version: 1
- category: one of strength_progress, hidden_patterns, recovery, correlations,
  milestones, training_balance, cardio, interesting_facts
- headline: <=140 chars, a specific claim
- summary: <=500 chars, one clear takeaway
- metric (optional): { label, value, unit, prefix?, trend? }
- visualization (optional): bar_chart | line_chart | comparison | stacked_bar
  | progress, using the exact shapes above
- evidence: flat scalar facts that back the headline (exercise, weights, dates).
  A flat array of strings/numbers/booleans/null is also accepted for provenance
  lists such as session_ids or lifting_dates: at most 20 items, each string at
  most 120 characters. Prefer scalars or string arrays; never use nested
  objects/arrays or < > markup.
- sources: ["workout_pal"] and/or ["apple_health"]
- insight_key: stable slug like "<topic>_<period_start>_<period_end>"
- period_start / period_end: "YYYY-MM-DD" analysis window

RULES:
- Distinguish correlation from causation in wording (e.g. "your heavier days
  tend to follow higher sleep" — not "sleep caused strength").
- Prefer fewer meaningful cards to repetitive or weak observations.
- Never reuse an existing insight_key.
- Validate every number against the underlying records before publishing.

PUBLISH: call publish_fitness_feed_card(owner_id, card) once per card and
confirm the returned id. Then read back the newest cards to verify ordering.
```

## Access prerequisites

- The publisher needs Supabase access. The app's `service_role` key is the
  authorized writer for `publish_fitness_feed_card`; it must live only in the
  external agent's environment, never in the iOS app. (A future dedicated
  narrow per-owner credential can replace it without app changes.)
- Apple Health connector capability in the ChatGPT scheduled task is
  **unverified** at the time of writing; record any gaps rather than assuming
  it works.

## Local development previews

`src/feed/fixtures.ts` holds representative mock cards (strength progress,
training balance, recovery, milestones, cross-source) used by unit tests and,
only when `EXPO_PUBLIC_E2E_FIXTURES=1`, seeded into the local database for
simulator development/component previews. Mocks are never inserted in
production.

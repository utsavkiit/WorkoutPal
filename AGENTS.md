# WorkoutPal agent guidance

WorkoutPal is an iPhone-first, offline-first strength logger. Read `README.md` and `docs/DEVELOPMENT_HANDOFF.md` when setup or operational details are needed.

## Task board (kanban-md)

Tasks live on a [kanban-md](https://antopolskiy.github.io/kanban-md/) board **outside this repo** at `~/kanban/workoutpal`. It is the single source of truth for priorities, tasks, acceptance criteria, and handoffs. Do not recreate `docs/KANBAN.md` or put task tracking in repo files.

- Setup: `brew install antopolskiy/tap/kanban-md`. The repo root has a git-ignored `kanban` symlink to the board, so plain `kanban-md …` works from the repo root. If the symlink is missing, recreate it with `ln -s ~/kanban/workoutpal kanban`, or pass `--dir ~/kanban/workoutpal` to every command.
- Columns: `backlog` → `ready` → `in-progress` → `verify` → `done` (and `archived`). Use `verify` for unfinished checks. When a task needs external input or access, mark it with `kanban-md edit ID --block "exact unblock action"` and clear it with `--unblock`.
- Task titles keep their legacy IDs (WP-*, QA-*, OPS-*, AIC-*, CC-*). The CLI uses the numeric `id`. AIC-* tasks are children of WP-032 and CC-* tasks are children of WP-033. Dependencies are `depends_on`; priority alone is not a dependency.
- Start of a session: `kanban-md board`, then `kanban-md list --status in-progress,verify,ready --compact` and `kanban-md show ID`. Follow the user's scope. Otherwise take the first `ready` task (`kanban-md list --status ready --unblocked`) or promote an unblocked backlog task.
- One agent works at a time, and one task is active. Move it with `kanban-md move ID in-progress`, and so on. The task body is its acceptance criteria. Create new tasks with `kanban-md create "PREFIX-NNN Title" --status backlog --tags … --body "acceptance criteria"`, adding `--parent`/`--depends-on` where they apply.
- Before stopping, record the handoff in the task: `kanban-md edit ID -t --append-body "Handoff: state, files/decisions, validation evidence, blockers, exact next action"`. Then move the task to `verify` or `done`, or leave it `in-progress`. Keep handoffs short and current; do not keep a session log.
- `done` requires the acceptance criteria and the applicable checks below. Mark a task done with `kanban-md move ID done`.
- The board directory is its own git repo. Commit board changes at the end of a session: `git -C ~/kanban/workoutpal add -A && git -C ~/kanban/workoutpal commit -m "<summary>"`. The pre-migration Markdown boards are kept read-only in `~/kanban/workoutpal/legacy/`.
- Use `kanban-md tui` to browse the board interactively. `kanban-md --help` lists all commands.

## Shared acceptance

- Persistence changes must preserve existing records and cover SQLite upgrades, outbox payloads, remote migrations, and merge behavior as applicable. Relevant flows must work offline, after restart, and after sync. Keep advanced fields optional.
- Record actual results and pending device checks in the task's handoff. A task with required checks still unverified stays in `verify`.

## Architecture

- Expo SDK 54, React Native, TypeScript, Expo Router, and a committed native iOS project.
- SQLite is the immediate source of truth; Supabase Auth/Postgres sync through a durable outbox.
- Key paths: `app/` for screens, `src/data/database.ts` for SQLite, `src/data/sync.ts` for Supabase, and `src/context/AppContext.tsx` for lifecycle state.
- Supabase schema, RLS, seed data, and tests live under `supabase/`.

## Rules

- Preserve local-first behavior: UI writes must never wait for Supabase.
- Use client-generated UUIDs and keep seeded exercise IDs identical locally and remotely.
- Keep service-role keys, `.env`, Apple credentials, Pods, and build output out of Git.
- Keep RLS enabled and validate ownership boundaries for cloud changes.
- Serialize SQLite initialization and synchronization; never allow overlapping transactions.
- Prefer large touch targets and minimal prompts during active workouts.
- Open `ios/WorkoutPal.xcworkspace`; use `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` for CocoaPods and Xcode commands.
- Run `npm run typecheck`, `npm test`, and an iOS export after material changes.

Current development uses local Xcode builds on a physical iPhone. Expo Go, EAS, and TestFlight are not required for the development loop.

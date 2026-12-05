# WorkoutPal agent guidance

WorkoutPal is an iPhone-first, offline-first strength logger. Read `README.md` and `docs/DEVELOPMENT.md` when setup or operational details are needed.

## Task board (kanban-md)

Tasks live on a [kanban-md](https://antopolskiy.github.io/kanban-md/) board **outside this repo** at `~/kanban/workoutpal`. It is the single source of truth for priorities, tasks, acceptance criteria, and validation results. Do not recreate `docs/KANBAN.md` or put task tracking in repo files.

- Setup: `brew install antopolskiy/tap/kanban-md`. The repo root has a git-ignored `kanban` symlink to the board, so plain `kanban-md …` works from the repo root. If the symlink is missing, recreate it with `ln -s ~/kanban/workoutpal kanban`, or pass `--dir ~/kanban/workoutpal` to every command.
- Columns: `backlog` → `ready` → `in-progress` → `verify` → `done` (and `archived`). Use `verify` for unfinished checks. When a task needs external input or access, mark it with `kanban-md edit ID --block "exact unblock action"` and clear it with `--unblock`.
- Task titles keep their legacy IDs (WP-*, QA-*, OPS-*, AIC-*, CC-*). The CLI uses the numeric `id`. AIC-* tasks are children of WP-032 and CC-* tasks are children of WP-033. Dependencies are `depends_on`; priority alone is not a dependency.
- Start of a session: `kanban-md board`, then `kanban-md list --status in-progress,verify,ready --compact` and `kanban-md show ID`. Follow the user's scope. Otherwise take the first `ready` task (`kanban-md list --status ready --unblocked`) or promote an unblocked backlog task.
- One agent works at a time, and one task is active. Move it with `kanban-md move ID in-progress`, and so on. The task body is its acceptance criteria. Create new tasks with `kanban-md create "PREFIX-NNN Title" --status backlog --tags … --body "acceptance criteria"`, adding `--parent`/`--depends-on` where they apply.
- `done` requires the acceptance criteria and the applicable checks below. Mark a task done with `kanban-md move ID done`.
- The board directory is its own git repo. Commit board changes at the end of a session: `git -C ~/kanban/workoutpal add -A && git -C ~/kanban/workoutpal commit -m "<summary>"`. The pre-migration Markdown boards are kept read-only in `~/kanban/workoutpal/legacy/`.
- Use `kanban-md tui` to browse the board interactively. `kanban-md --help` lists all commands.

## Shared acceptance

- Persistence changes must preserve existing records and cover SQLite upgrades, outbox payloads, remote migrations, and merge behavior as applicable. Relevant flows must work offline, after restart, and after sync. Keep advanced fields optional.
- Record actual validation results and pending device checks on the task. A task with required checks still unverified stays in `verify`.

## End-to-end feature delivery

Every user request to add or change a feature carries standing authorization to complete the repository delivery lifecycle without asking separately for each step: create an isolated worktree and branch, implement the change and regression coverage, validate it, commit, push, open a pull request, enable auto-merge, wait for required checks, merge only when green, and clean up the merged worktree. If a required check needs user action or cannot run, stop before merge and leave the PR open with the blocker recorded.

Before editing feature files:

1. Fetch `origin` and create a linked worktree from the latest `origin/main` on a `codex/<short-feature-name>` branch. Never develop a feature in the primary checkout or directly on `main`.
2. Run `npm run verify:worktree` inside that worktree. If it fails, move the work to a proper linked worktree before continuing.
3. Move the task to `in-progress` on the kanban-md board (linked worktrees have no `kanban` symlink, so pass `--dir ~/kanban/workoutpal`) and keep all changes for that feature in the same worktree/branch.

## Architecture

- `docs/ARCHITECTURE.md` is the canonical description of the implemented system and Coach chat data flows. Read it before architecture work. Update it in the same PR whenever a change affects components, trust boundaries, request/response contracts, persistence or sync, local/remote schema, Supabase Auth/RLS/Edge Functions, LLM tools/providers, memory retrieval or consolidation, Langfuse/evals/replay, failure recovery, or validation topology. Keep it implementation-accurate and label unimplemented roadmap behavior explicitly.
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

## iPhone deployment — choose the connection first

Use normal USB or local Wi-Fi deployment by default. Use the Tailscale bridge only when the iPhone is confirmed to be away from the Mac's local network and connected to another Wi-Fi network with Tailscale enabled.

- Same local network or USB connected: stop the bridge if running, then use normal CoreDevice deployment.
- Different Wi-Fi networks: start the bridge and verify a live CoreDevice connection before installing.
- Cellular only: do not attempt bridge deployment.
- Network location unclear: check available network evidence; ask the user if it cannot be established.

Tailscale being connected does not prove the phone is away from home. Never start the bridge solely because normal discovery failed. See `docs/DEVELOPMENT.md` for the full CoreDevice install and Metro-over-LAN commands.

## Feature delivery and merge gate

Every feature or behavior change must be verified before it is described as complete or merged. Add or update regression coverage for the changed behavior and record exact evidence on the kanban-md task.

Required local checks for every feature:

1. Run `npm run typecheck`, `npm test`, `npx expo export --platform ios`, and `git diff --check`.
2. Build the self-contained Release simulator app with `npm run e2e:build:ios` and run the complete `npm run e2e:ios` suite. Targeted Detox tests are only for iteration.
3. Exercise the exact success journey introduced or repaired and its important failure/recovery path. Add stable accessibility labels or test IDs; do not replace assertions with sleeps or disabled synchronization.
4. For physical-device behavior—offline use, notifications, backgrounding, signing, standalone launch, or accessibility—install the signed Release app on the iPhone and perform the applicable checks.
5. For Supabase changes, verify migration parity, RLS and ownership boundaries, rollback-safe database tests, and authenticated sync as applicable. Preserve local-first writes.
6. Review the final diff for unrelated or generated files and credentials, then record validation results and any blockers on the task.

Required delivery sequence after local checks pass:

1. Commit all intended feature files and push the `codex/*` branch.
2. Open a PR to `main`, include the validation evidence, and enable auto-merge with squash. A feature request is standing authorization for these delivery actions; do not wait for another “commit,” “push,” “open PR,” or “merge” prompt.
3. Wait for the repository's required hosted `Quality` check. The hosted `iOS UI` job is temporarily disabled; the complete local Release build and Detox suite remain mandatory before push. Do not merge around branch protection, use an admin bypass, weaken the remaining check, or claim that queued checks passed.
4. Merge only after every required local, CI, device, and Supabase check applicable to the feature is green. If anything is failing, skipped, stale, or needs user confirmation, keep the PR open and the board task in `verify` (blocked with `--block` if it needs external input).
5. After merge, confirm `main` contains the merge, then remove the clean feature worktree and delete the merged branch. Never delete a worktree with uncommitted changes.

GitHub Actions and `main` branch protection are the machine-enforced merge gate. Repository instructions define the additional local/device checks that hosted CI cannot perform.

Current development uses local Xcode builds on a physical iPhone. Expo Go, EAS, and TestFlight are not required for the development loop.

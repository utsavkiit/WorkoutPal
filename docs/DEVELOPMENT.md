# WorkoutPal development guide

This file contains the reproducible local workflow and current technical state. Read it with `AGENTS.md` before resuming work.

## Current stack and decisions

- Expo SDK 54, React Native 0.81.5, React 19.1, Expo Router 6, and TypeScript 5.9.
- SQLite is the immediate source of truth. Supabase Auth and Postgres provide cloud backup and synchronization through a durable local outbox.
- Development builds are signed and installed locally with Xcode 16.4. EAS, TestFlight, and Expo Go are outside the normal development loop.
- iOS bundle ID is `com.utsavmehta.workoutpal`; Apple team ID is `N6Y7G2993R`.
- The generated native project is committed. Open `ios/WorkoutPal.xcworkspace`. Avoid `expo prebuild --clean` unless native regeneration is intentional because it can replace the Podfile locale fix.

## Install and validate

```bash
npm install
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install --project-directory=ios
npm run typecheck
npm test
npx expo export --platform ios
```

Use the test runner's current results rather than a fixed expected count. After dependency changes, also run `npx expo-doctor` and address all actionable SDK compatibility findings.

## Feature and PR verification checklist

Before any feature PR is merged, follow the repository merge gate in `AGENTS.md` and record validation results on the kanban-md task:

```bash
npm run typecheck
npm test
npx expo export --platform ios
npm run e2e:build:ios
npm run e2e:ios
git diff --check
```

The full Detox suite is the merge gate even when a targeted test passed during development. New or repaired UI behavior needs an automated journey covering the success path and the relevant recovery/error path. Device-specific changes also require the matching signed Release/iPhone check; Supabase changes require migration/RLS/ownership and sync evidence. A skipped or unavailable requirement must remain explicitly unverified, and the PR must not be merged as complete.

## Automatic feature delivery

Feature requests use the standing end-to-end authorization in `AGENTS.md`. The assigned agent must create a linked `codex/*` worktree from the latest `origin/main`, deliver the feature on that branch, and continue through commit, push, PR creation, required checks, and merge without waiting for separate prompts for those routine steps.

Start every feature with:

```bash
git fetch origin
git worktree add -b codex/<feature-name> <worktree-path> origin/main
cd <worktree-path>
npm run verify:worktree
```

The local merge gate is:

```bash
npm run typecheck
npm test
npx expo export --platform ios
npm run e2e:build:ios
npm run e2e:ios
npm run ui:performance:ios
git diff --check
```

The complete Detox suite is required even when a targeted test passed during iteration. Add a stable automated journey for the feature's success path and important failure/recovery path. Run the separate XCUITest performance suite for UI responsiveness work; it records three samples per interaction and enforces median and worst-case Simulator budgets. See `e2e/README.md` and `docs/UI_AUTOMATION.md` for current coverage.

After local validation, commit and push the `codex/*` branch, open a PR to `main`, and enable squash auto-merge. GitHub's protected `main` branch currently requires the hosted `Quality` job. The hosted `iOS UI` job is temporarily disabled because its clean GitHub Mac build is too slow; the complete local Release build and Detox suite above remain mandatory before push. Do not bypass protection.

Hosted CI cannot prove behavior that requires the connected iPhone, a personal authenticated session, notifications, backgrounding, or production Supabase. Run and record those checks locally whenever applicable. If one still needs the user or external access, leave the PR open and the task in Verify/Blocked rather than merging.

After a successful merge, confirm the merge is on `origin/main`, then remove only the clean merged worktree and branch. Never remove a worktree containing uncommitted work.

## Build and run on the development iPhone

### Choose the connection before deploying

Use normal USB or local Wi-Fi deployment by default. Use the Tailscale bridge only when the iPhone is confirmed to be away from the Mac's local network and connected to another Wi-Fi network with Tailscale enabled.

- Same local network or USB connected: stop the bridge if running, then use normal CoreDevice deployment.
- Different Wi-Fi networks: start the bridge and verify a live CoreDevice connection before installing.
- Cellular only: do not attempt bridge deployment.
- Network location unclear: check available network evidence; ask the user if it cannot be established.

Tailscale being connected does not prove the phone is away from home. Never start the bridge solely because normal discovery failed.

List available devices instead of assuming the saved identifier is still valid:

```bash
xcrun devicectl list devices
```

Build from Xcode, or use this pattern with the physical device UDID returned above:

```bash
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 xcodebuild \
  -workspace ios/WorkoutPal.xcworkspace \
  -scheme WorkoutPal \
  -configuration Debug \
  -destination 'id=<DEVICE_UDID>' \
  -derivedDataPath /private/tmp/WorkoutPalDerivedData \
  -allowProvisioningUpdates build
```

Install the resulting app with the CoreDevice identifier from `devicectl list devices`:

```bash
xcrun devicectl device install app \
  --device <CORE_DEVICE_ID> \
  /private/tmp/WorkoutPalDerivedData/Build/Products/Debug-iphoneos/WorkoutPal.app
```

Start Metro while the Mac and iPhone share a network:

```bash
npx expo start --dev-client --lan
```

Open WorkoutPal normally, or launch it with a deep link using the Mac's current LAN IP:

```bash
xcrun devicectl device process launch \
  --device <CORE_DEVICE_ID> \
  --terminate-existing \
  --payload-url 'workoutpal://expo-development-client/?url=http%3A%2F%2F<MAC_LAN_IP>%3A8081' \
  com.utsavmehta.workoutpal
```

The iPhone must be unlocked, paired, in Developer Mode, and trusted. A cable is useful for initial installation; Metro can run over the same Wi-Fi afterward.

## Build a standalone gym-ready app

The Debug development build requires Metro. For an app that works away from the Mac, build Release so the JavaScript bundle is embedded:

```bash
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 xcodebuild \
  -workspace ios/WorkoutPal.xcworkspace \
  -scheme WorkoutPal \
  -configuration Release \
  -destination 'id=<XCODE_DEVICE_UDID>' \
  -derivedDataPath /private/tmp/WorkoutPalReleaseData \
  -allowProvisioningUpdates build

xcrun devicectl device install app \
  --device <CORE_DEVICE_ID> \
  /private/tmp/WorkoutPalReleaseData/Build/Products/Release-iphoneos/WorkoutPal.app
```

Installing over the same bundle ID upgrades the app and preserves its container; do not uninstall when workout data must be retained. If Xcode reports a missing versioned Homebrew Node path, set the ignored `ios/.xcode.env.local` to `export NODE_BINARY=/opt/homebrew/bin/node`. The phone must be unlocked before launching from `devicectl`.

## Supabase

- Linked project ref: `aafxbjevyxrpgyxikxrg`.
- `.env` is ignored and must contain `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Never use a service-role key in the mobile application.
- Native auth redirect: `workoutpal://auth/callback`.
- Remote schema and RLS live in `supabase/migrations/001_workoutpal.sql`; deterministic catalog data lives in `supabase/seed.sql`.

Authenticate the Mac CLI when direct administrative queries are needed:

```bash
npx supabase login --agent no
npx supabase projects list
```

Run the rollback-only RLS verification with:

```bash
npx supabase db query --linked --file supabase/tests/rls.sql
```

The app logs `[sync] Supabase push and pull completed` after an authenticated round trip. Sync startup is intentionally gated on SQLite readiness and serialized to prevent nested transactions. Supabase failures are retained in the outbox and logged with their returned message.

## AI Coach chat operations

Deploy `coach-chat`, `coach-chat-consolidate`, and `coach-chat-feedback` with JWT verification enabled. Set `COACH_PROVIDER` (`anthropic`, `openai`, or `openrouter`), `COACH_MODEL`, the matching `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `OPENROUTER_API_KEY`, and `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and optional `LANGFUSE_BASE_URL` as Supabase Function secrets. OpenRouter also accepts an optional `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`); `openrouter/free` is suitable for synthetic smoke testing. Never place these values in Expo public environment variables or Git, and do not send real health or injury data through a routed free model.

Also deploy `coach-chat-replay` with JWT verification enabled. Inspect recorded
observations for one trace or a whole session through the authenticated replay
proxy (or the direct fallback with local, ignored Langfuse credentials):

```bash
npm run coach:replay -- <trace-id>
npm run coach:replay -- --session <session-id> --rolling
```

Replay displays stored input/output; it does not rerun the model or apply a new
prompt. See [the architecture reference](ARCHITECTURE.md) for current limits.

For rapid live-model iteration without rebuilding or opening the iPhone, import
the existing signed-in device session once, then run the production request
contract against the deployed function in non-persisting lab mode:

```bash
npm run coach:lab:auth -- --device <iphone-udid>
npm run coach:lab
npm run coach:lab -- --text "How should I structure tomorrow's workout?"
npm run coach:lab -- --case no-save-greeting
npm run coach:eval -- --repeat 1
```

Each run prints the HTTP status, latency, request size, model output, memory and
thread operations, deterministic grade, and Langfuse trace ID. Full JSON is
saved under the ignored `.coach-lab/runs/` directory. Lab requests still use
normal user authentication and owner-scoped tools, but do not write chat rows.
`coach:eval` runs every checked-in case through this live path;
`coach:eval:fixture` retains the fast, no-network deterministic smoke runner.

The evaluation cases under `evals/coach-chat/cases/` are the source of truth.
With Langfuse credentials exported in the shell, upload them and run live cases:

```bash
npm run coach:eval:sync
npm run coach:eval -- --repeat 3
```

A fixture-only run grades a fixed stub response; it is not a live-model baseline.
Record live run identifiers, hard-check results, model/provider, and prompt
version on the external kanban-md task before changing prompts or tools. Trace
delivery failures are reported separately and do not currently fail the lab's
exit status.

## Recent fixes and remaining work

- Fixed all local `workout_sets` inserts to name and supply the table's eight columns.
- Added a reachable full-width finish-workout action and constrained long workout titles.
- Fixed repeated Supabase auth subscriptions, duplicate session updates, concurrent sync calls, and startup sync before SQLite initialization.
- Direct CLI workout counting still requires completing the Mac's Supabase CLI login. App-level authenticated push and pull has succeeded.
- Still validate offline/online recovery, notification delivery, background behavior, accessibility, and the eventual TestFlight production path.

## Automatic build cleanup

The simulator, UI-test, performance-test, and `npm run build:ios:device` scripts
run conservative cleanup before building. Only verified WorkoutPal DerivedData
under `/private/tmp`, known WorkoutPal test-result directories, and known
build/test logs older than seven days qualify. Cleanup keeps the two newest
build caches and the output directory used by the current command. It skips
cleanup if any Xcode build is running, rejects symlinks and unexpected directory
contents, and does not touch source worktrees, device data, Pods, or general
system caches. Direct Xcode GUI builds do not invoke this script.

Use `npm run clean:builds` to preview candidates or
`npm run clean:builds -- --apply` to remove them. To keep another cache, append
`--keep /absolute/path`. For signed device builds use `npm run build:ios:device`;
`WORKOUTPAL_DEVICE_BUILD_DIR` optionally selects a cache directory.

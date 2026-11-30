# WorkoutPal UI automation strategy

## Goal

Use deterministic tests for pass/fail decisions and use an AI agent only to orchestrate the runner and diagnose compact failure evidence. UI automation must preserve WorkoutPal's offline-first behavior and must not touch the developer's real local database.

## Test layers

1. `npm run typecheck` and `npx expo export --platform ios` catch TypeScript, routing, and bundle failures.
2. `npm test` covers fast domain behavior. SQLite integration coverage should grow alongside persistence features.
3. Supabase SQL and app-level sync tests cover the durable outbox, merges, deletes, and RLS ownership boundaries.
4. XCUITest on an iOS Simulator covers repeatable navigation and workout flows.
5. A separate repeated-sample XCUITest suite guards Simulator launch and tap-to-visible-result latency.
6. The same critical XCUITest cases run on a connected physical iPhone for launch, keyboard, backgrounding, notifications, and real-device behavior.
7. Manual release checks remain for subjective VoiceOver quality, large text, touch comfort, and true network transitions.

## Orchestration

`scripts/run-ui-tests.sh` builds a Release configuration with bundled JavaScript, installs a separate `com.utsavmehta.workoutpal.uitesting` application, runs `WorkoutPalUITests`, and writes an `.xcresult` bundle beneath a temporary directory. The separate bundle identifier gives the test app its own iOS sandbox and SQLite database. Native build products are reused from `/private/tmp/WorkoutPalUITestDerivedData`; set `UI_TEST_DERIVED_DATA` to override that cache location.

The default destination is the local iPhone 16 simulator:

```bash
scripts/run-ui-tests.sh
```

Pass a destination to run the same suite on a connected phone:

```bash
scripts/run-ui-tests.sh 'id=<XCODE_DEVICE_UDID>' -allowProvisioningUpdates
```

Use the Xcode destination ID reported by `xcodebuild -showdestinations -scheme WorkoutPal -workspace ios/WorkoutPal.xcworkspace`; it can differ from the CoreDevice identifier printed by `devicectl`.

Physical-device execution also requires an Apple developer account in Xcode and automatically managed development profiles for the isolated app and XCTest runner bundle identifiers. Open Xcode Settings > Accounts if `xcodebuild` reports `No Accounts`.

## Test design rules

- Use stable React Native `testID` values for selectors; do not depend on coordinates or visual text where a stable identifier is available.
- Every mutating test must start in the isolated UI-test app sandbox and create its own records.
- Disable animations only if timing proves flaky; prefer `waitForExistence` over sleeps.
- Keep cloud sync tests separate from local UI tests and use dedicated test accounts.
- Save the `.xcresult` bundle for failures. Give an AI agent the failing assertion, a short log excerpt, and selected screenshots rather than the full build log.
- Simulator smoke tests may gate changes. Physical-device tests are on-demand until a permanently connected test phone is available.

## Current Simulator suite

Each of the six tests starts with clean isolated SQLite state unless it is intentionally verifying a relaunch:

1. Primary-tab navigation and empty states.
2. Weight-unit and rest-timer preference persistence across relaunch.
3. Routine validation, creation, relaunch, rename, set-count edit, duplication, and deletion.
4. Workout completion validation, exercise ordering/removal, set add/remove, and discard confirmation.
5. Weighted-set logging, rest timer, active-workout recovery after relaunch, completion, history editing, edit persistence after a second relaunch, guard validation, and history deletion.
6. Custom bodyweight-exercise creation and logging.

The runner prints a compact summary from the `.xcresult` bundle after every run. On a failure, inspect only the failing assertion, its UI hierarchy/screenshot, and the relevant short log excerpt before expanding to the full result bundle.

## Simulator performance suite

Run the performance-regression layer separately from functional correctness:

```bash
npm run ui:performance:ios
```

`scripts/run-ui-performance-tests.sh` uses the same isolated Release test app, stores build products in `/private/tmp/WorkoutPalUIPerformanceDerivedData`, and writes a temporary `.xcresult`. Set `UI_PERF_DERIVED_DATA` or `UI_PERF_RESULTS_DIR` to override those locations.

Each scenario starts from controlled state, runs three times, records its samples as a JSON attachment and `[UI-PERF]` log line, then checks both the median and the worst sample against explicit budgets. The current scenarios cover:

1. Process launch to a usable Workout screen.
2. Workout-to-Routines tab transition.
3. Starting an empty workout.
4. Opening the exercise picker.
5. Exercise search to a visible matching result.
6. Completing a set to a visible rest timer.
7. Finishing a workout to visible History.
8. Relaunching to recovered active-workout state.
9. Saving a History edit to the updated visible title.

These timings include XCUITest's tap or typing synthesis and the app's visible update. Preparation is outside the measured interval. Treat the budgets as regression guards on the pinned Simulator/Xcode environment, not as claims about physical-iPhone frame rate or absolute production performance. Tighten budgets only after collecting a stable baseline; investigate a sustained regression rather than accepting a single noisy run.

## Deliberate exclusions

- Supabase authentication, cloud sync, conflict/merge behavior, and RLS require a separate suite with disposable accounts.
- Notification delivery, background timing accuracy, and physical-device performance remain in the deferred connected-iPhone layer.
- Absolute frame rate, CPU/GPU behavior, haptics, VoiceOver quality, large-text layout, touch comfort, and subjective polish still require Instruments or human acceptance on a physical iPhone.
- Simulator timing budgets catch relative launch and interaction regressions, but they do not replace physical-device profiling for dropped frames, thermal behavior, or real hardware latency.

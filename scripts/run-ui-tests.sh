#!/bin/zsh
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
destination="platform=iOS Simulator,name=iPhone 16,OS=18.6"
if (( $# > 0 )); then
  destination="$1"
  shift
fi
results_root="${UI_TEST_RESULTS_DIR:-$(mktemp -d /private/tmp/workoutpal-ui-tests.XXXXXX)}"
result_bundle="$results_root/WorkoutPal.xcresult"
derived_data="${UI_TEST_DERIVED_DATA:-/private/tmp/WorkoutPalUITestDerivedData}"

python3 "$repo_root/scripts/cleanup-builds.py" --apply --keep "$derived_data" --keep "$results_root"

mkdir -p "$results_root"

echo "Running WorkoutPal UI tests on: $destination"
echo "Result bundle: $result_bundle"
echo "Derived Data cache: $derived_data"

set +e
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 xcodebuild test \
  -workspace "$repo_root/ios/WorkoutPal.xcworkspace" \
  -scheme WorkoutPal \
  -configuration Release \
  -destination "$destination" \
  -derivedDataPath "$derived_data" \
  -resultBundlePath "$result_bundle" \
  -only-testing:WorkoutPalUITests/WorkoutPalUITests \
  WORKOUTPAL_APP_BUNDLE_IDENTIFIER=com.utsavmehta.workoutpal.uitesting \
  COMPILER_INDEX_STORE_ENABLE=NO \
  ONLY_ACTIVE_ARCH=YES \
  ARCHS=arm64 \
  "$@"
test_status=$?
set -e

if [[ -d "$result_bundle" ]]; then
  echo "UI test summary:"
  xcrun xcresulttool get test-results summary --path "$result_bundle" || true
fi

exit "$test_status"

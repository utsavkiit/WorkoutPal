#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
derived_data="${WORKOUTPAL_DEVICE_BUILD_DIR:-/private/tmp/WorkoutPalReleaseData}"
python3 scripts/cleanup-builds.py --apply --keep "$derived_data"
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
xcodebuild -workspace ios/WorkoutPal.xcworkspace -scheme WorkoutPal \
  -configuration Release -destination 'generic/platform=iOS' \
  -derivedDataPath "$derived_data" -allowProvisioningUpdates build "$@"

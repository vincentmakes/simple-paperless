#!/usr/bin/env bash
# Writes apple/Version.xcconfig from the file VERSION, the one place for the version of the app.
#
# The App Store takes each build number once. The number of commits grows by itself; BUILD_NUMBER sets
# another one, for a second upload of the same commit or from a clone without the history.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
version="$(tr -d '[:space:]' < "$root/VERSION")"
build="${BUILD_NUMBER:-$(git -C "$root" rev-list --count HEAD 2>/dev/null || echo 1)}"

# The App Store knows nothing but numbers.
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ || ! "$build" =~ ^[0-9]+$ ]]; then
  echo "Not a version for the App Store: '$version', build '$build'" >&2
  exit 1
fi

cat > "$root/apple/Version.xcconfig" <<CONFIG
// Written by apple/scripts/write-version.sh.
MARKETING_VERSION = $version
CURRENT_PROJECT_VERSION = $build
CONFIG
echo "Version $version, build $build"

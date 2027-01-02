#!/usr/bin/env bash
# A build phase of the app: copies the built web client into the bundle as the folder "web". Xcode sets the
# variables.
set -euo pipefail

client="$SRCROOT/../frontend/dist"
target="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/web"

if [[ ! -f "$client/index.html" ]]; then
  echo "error: The web client is not built. Run 'make apple' at the root of the repository, or 'npm run build' in frontend/."
  exit 1
fi

# Anew each time: the names in assets/ change with every build, and the old files would stay.
rm -rf "$target"
mkdir -p "$target"
# "/." and not "/": that means the contents to every cp, and the folder itself to none.
cp -R "$client/." "$target/"
# The app does not serve what installs a web app (StaticFiles.swift).
rm -f "$target/sw.js" "$target/registerSW.js" "$target/manifest.webmanifest"

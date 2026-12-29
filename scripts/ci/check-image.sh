#!/usr/bin/env bash
# Starts a built image the way docker-compose.yml does, read-only and without capabilities, and
# checks that it serves the web client.
#
#   scripts/ci/check-image.sh <image> [platform]
#   scripts/ci/check-image.sh simple-paperless:ci
#   scripts/ci/check-image.sh simple-paperless:ci-arm64 linux/arm64
#
# The platform is for an image of another architecture, which needs QEMU on the host. When a check
# fails, the log of the container is printed; the container is removed either way.
#
# CI runs this on every image it builds, and .github/workflows/publish.yml before it pushes one.
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: $0 <image> [platform]" >&2
  exit 2
fi
image="$1"
platform=()
if [[ -n "${2:-}" ]]; then
  platform=(--platform "$2")
fi
name="check-image-$$"

finish() {
  local status=$?
  if [[ "$status" != 0 ]]; then
    echo "The check of $image failed. Log of the container:" >&2
    docker logs "$name" >&2 || true
  fi
  docker rm --force "$name" >/dev/null 2>&1 || true
}
trap finish EXIT

# expect "<what is checked>" "<text to look in>" <arguments of grep>...
# The text is fetched first: "curl | grep -q" fails under pipefail when grep stops reading early.
expect() {
  local what="$1" text="$2"
  shift 2
  if ! grep -q "$@" <<<"$text"; then
    echo "FAIL: $what" >&2
    exit 1
  fi
  echo "ok: $what"
}

# Docker picks a free port of the host.
docker run -d --name "$name" "${platform[@]}" --read-only --tmpfs /tmp --cap-drop ALL \
  -p 127.0.0.1::8000 \
  -e PAPERLESS_URL=http://paperless.invalid \
  -e SECRET_KEY=only-for-this-check-only-for-this-check \
  "$image" >/dev/null
url="http://$(docker port "$name" 8000/tcp)"

get() { curl --noproxy '*' --max-time 10 -fsS "$@"; }

# About a minute: under emulation, Python alone takes many seconds to start.
get --retry 60 --retry-delay 1 --retry-all-errors "$url/api/v1/health" 2>/dev/null || {
  echo "FAIL: the health endpoint does not answer" >&2
  exit 1
}
echo

page="$(get "$url/")"
expect "the root page is the web client" "$page" '<div id="root">'
headers="$(get -I "$url/sw.js")"
expect "the service worker is not cached" "$headers" -i '^cache-control: no-cache'
manifest="$(get "$url/manifest.webmanifest")"
expect "the app can be installed" "$manifest" '"display":"standalone"'
licences="$(get "$url/licences.txt")"
expect "the licences of the client are served" "$licences" 'SIL OPEN FONT LICENSE'

docker exec "$name" ls LICENSE THIRD_PARTY_NOTICES.md
uid="$(docker exec "$name" id -u)"
if [[ "$uid" == 0 ]]; then
  echo "FAIL: the app runs as root" >&2
  exit 1
fi
echo "ok: the app runs as user $uid"

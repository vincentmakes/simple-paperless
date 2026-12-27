#!/usr/bin/env bash
# Signs in to a demo started by `scripts/demo.sh start`, with the headers that the port forwarder
# of GitHub Codespaces sends. CI runs it, because nobody notices a broken demo button otherwise.
#
# CODESPACE_NAME and GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN must be the ones the demo was
# started with; any values will do.
set -euo pipefail

port="${DEMO_PORT:-8989}"
host="$CODESPACE_NAME-$port.$GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN"
api="http://127.0.0.1:$port/api/v1"
answer="$(mktemp)"
trap 'rm -f "$answer"' EXIT

# request <expected status> <method> <path> [curl arguments]
request() {
  local expected="$1" method="$2" path="$3" status
  shift 3
  status="$(curl -s -i -o "$answer" -w '%{http_code}' --max-time 20 --noproxy '*' \
    -X "$method" "$api$path" -H 'X-Requested-With: SimplePaperless' "$@")"
  echo "  $method $path -> $status"
  if [[ "$status" != "$expected" ]]; then
    echo "Expected $expected. The answer was:" >&2
    cat "$answer" >&2
    exit 1
  fi
}

login=(-H 'Content-Type: application/json' -d '{"username":"demo","password":"demo"}')

# round <title> <origin> [curl arguments for the forwarder's headers]
round() {
  echo "$1"
  local origin="$2" cookie
  shift 2
  request 200 POST /auth/login -H "Origin: $origin" "$@" "${login[@]}"
  # By hand: curl does not return a Secure cookie to a plain http address.
  cookie="$(sed -n 's/^set-cookie: \(__Host-sp_session=[^;]*\).*/\1/ip' "$answer")"
  if [[ -z "$cookie" ]]; then
    echo "No __Host- session cookie: is this the production configuration?" >&2
    exit 1
  fi
  request 200 GET '/documents?page_size=1' "$@" -H "Cookie: $cookie"
  request 204 POST /auth/logout -H "Origin: $origin" "$@" -H "Cookie: $cookie"
  request 403 POST /auth/login -H 'Origin: https://evil.example' "$@" "${login[@]}"
}

request 200 GET /health
round "Host rewritten, original in X-Forwarded-Host" "https://$host" \
  -H "Host: localhost:$port" -H "X-Forwarded-Host: $host" -H 'X-Forwarded-Proto: https'
round "Host kept" "https://$host" -H "Host: $host" -H 'X-Forwarded-Proto: https'
round "Host rewritten, nothing about the original" "https://$host" -H "Host: localhost:$port"
round "Host and Origin rewritten" "https://localhost:$port" \
  -H "Host: localhost:$port" -H "X-Forwarded-Host: $host" -H 'X-Forwarded-Proto: https'
round "Host and Origin rewritten, Origin as http" "http://localhost:$port" \
  -H "Host: localhost:$port" -H "X-Forwarded-Host: $host" -H 'X-Forwarded-Proto: https'
echo "The demo works behind the forwarder."

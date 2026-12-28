#!/usr/bin/env bash
# The demo: the built web client and the gateway, in front of the simulated Paperless-ngx.
#
#   scripts/demo.sh run     in the foreground, until Ctrl+C (`make demo`)
#   scripts/demo.sh start   in the background; does nothing if it is running already
#   scripts/demo.sh stop    ends what `start` started
#
# It serves whatever is in frontend/dist. `npm run build:demo` in frontend/ makes the client meant
# for it, whose sign-in page has an account filled in and names the others. An ordinary build
# works as well, without that.
#
# The dev container calls `start`. What decides where the demo leads is set here on purpose: a
# variable that happens to be set, such as a PAPERLESS_URL among someone's Codespaces secrets, must
# not point the demo at a real server. This script itself reads
#   DEMO_PORT (8989), DEMO_FAKE_PORT (8010), SESSION_COOKIE_SECURE (true)
# and, in a codespace, the two variables with its public address. The servers inherit the rest of
# the environment and read from it what is not set below:
#   the simulated server   FAKE_TROUBLE, FAKE_BULK_ASYNC, FAKE_VERSION
#   the gateway            its other settings, such as MAX_UPLOAD_MB (dev/ARCHITECTURE.md)
#   uvicorn                FORWARDED_ALLOW_IPS, WEB_CONCURRENCY, UVICORN_* for options not given below
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
port="${DEMO_PORT:-8989}"
fake_port="${DEMO_FAKE_PORT:-8010}"
python="$root/backend/.venv/bin/python"
state="$root/.demo"
log="$state/demo.log"
pid_file="$state/demo.pid"
fake="" gateway="" # process ids, for the trap in run()

in_codespace() {
  [[ -n "${CODESPACE_NAME:-}" && -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]]
}

address() {
  if in_codespace; then
    echo "https://$CODESPACE_NAME-$port.$GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN"
  else
    echo "http://localhost:$port"
  fi
}

# Any answer counts for the simulated server; the gateway has a health check.
fake_answers() { curl -s -o /dev/null --max-time 2 --noproxy '*' "http://127.0.0.1:$fake_port/"; }
gateway_answers() {
  curl -fs --max-time 2 --noproxy '*' "http://127.0.0.1:$port/api/v1/health" >/dev/null 2>&1
}

run() {
  if [[ ! -x "$python" ]]; then
    echo "The dependencies are missing: run 'make install' first." >&2
    exit 1
  fi
  if [[ ! -f "$root/frontend/dist/index.html" ]]; then
    echo "The web client is not built: run 'npm run build:demo' in frontend/ first." >&2
    exit 1
  fi

  # The forwarder of Codespaces presents the browser's Origin either as it is or rewritten to
  # localhost. Name both, so that signing in does not depend on the headers it sends along.
  local origins=""
  if in_codespace; then
    origins="$(address),http://localhost:$port,https://localhost:$port"
  fi

  cd "$root/backend"
  trap 'kill $fake $gateway 2>/dev/null || true' EXIT
  trap 'exit 0' INT TERM

  "$python" -m fake_paperless --port "$fake_port" &
  fake=$!
  until fake_answers; do
    kill -0 "$fake" 2>/dev/null || exit 1
    sleep 0.2
  done

  # A new key at every start: nothing secret is in the repository, and a restart only signs out.
  # The sign-in limit counts by address, and behind a forwarder everybody has the same one.
  env \
    ENVIRONMENT=production \
    PAPERLESS_URL="http://localhost:$fake_port" \
    PAPERLESS_PUBLIC_URL= \
    PAPERLESS_CA_BUNDLE= \
    SECRET_KEY="$("$python" -c 'import secrets; print(secrets.token_urlsafe(48))')" \
    SESSION_COOKIE_SECURE="${SESSION_COOKIE_SECURE:-true}" \
    ALLOWED_ORIGINS="$origins" \
    LOGIN_RATE_LIMIT=60/minute \
    STATIC_DIR="$root/frontend/dist" \
    "$python" -m uvicorn --factory app.main:create_app \
    --port "$port" --no-server-header --no-access-log --log-level warning &
  gateway=$!

  until gateway_answers; do
    kill -0 "$gateway" 2>/dev/null || exit 1
    sleep 0.2
  done
  echo "Simple Paperless demo: $(address) (demo/demo)"

  # One without the other is of no use. (`wait -n` is missing in the bash of macOS.)
  while kill -0 "$fake" 2>/dev/null && kill -0 "$gateway" 2>/dev/null; do sleep 1; done
  echo "One of the two servers has stopped; see the messages above." >&2
  exit 1
}

start() {
  if gateway_answers; then
    echo "Already running: $(address)"
    return
  fi
  mkdir -p "$state"
  # A session of its own, so that it outlives the shell of the dev container's start command.
  local detach=(nohup)
  if command -v setsid >/dev/null; then detach=(setsid nohup); fi
  "${detach[@]}" bash "$root/scripts/demo.sh" run >"$log" 2>&1 </dev/null &
  local pid=$!
  echo "$pid" >"$pid_file"
  for _ in {1..120}; do
    if gateway_answers; then
      echo "Simple Paperless demo: $(address)"
      echo "Sign in as demo / demo. Messages of the servers: $log"
      return
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  echo "The demo did not start:" >&2
  tail -n 20 "$log" >&2
  exit 1
}

stop() {
  local pid=""
  if [[ -f "$pid_file" ]]; then pid="$(<"$pid_file")"; fi
  rm -f "$pid_file"
  # After a restart of the container the number can belong to another process.
  if [[ -z "$pid" || "$(ps -p "$pid" -o args= 2>/dev/null)" != *demo.sh\ run* ]]; then
    echo "Not running."
    return
  fi
  kill "$pid"
  while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
  echo "Stopped."
}

case "${1:-}" in
  run | start | stop) "$1" ;;
  *)
    echo "Usage: scripts/demo.sh run|start|stop" >&2
    exit 2
    ;;
esac

#!/usr/bin/env bash
# The examples that scripts/ci/areas.sh has to get right. A wrong rule there skips a job without a
# word, so CI runs this first, and a new rule comes with its line here.
#
#   bash scripts/ci/areas.test.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
everything="backend frontend unit e2e demo image"
failed=0

# expect "<jobs in the order above, or none>" <path>...
expect() {
  local expected="$1" actual
  shift
  actual="$(printf '%s\n' "$@" | bash "$here/areas.sh" | sed -n 's/=true$//p' | tr '\n' ' ')"
  actual="${actual% }"
  if [[ "${actual:-none}" != "$expected" ]]; then
    echo "FAIL: $*" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   ${actual:-none}" >&2
    failed=1
  fi
}

# Nothing to run for what only people read.
expect none README.md
expect none CHANGELOG.md CLAUDE.md .claude/rules/gateway.md
expect none .github/pull_request_template.md .github/SECURITY_PIPELINE.md .github/dependabot.yml
expect none .github/workflows/code-scanning-report.yml .github/workflows/publish.yml
expect none frontend/UI_GUIDELINES.md docs/screenshots/grid.png .gitignore

# Everything for the workflow itself, for the version, and for a file nobody has heard of.
expect "$everything" .github/workflows/ci.yml
expect "$everything" scripts/ci/areas.sh
expect "$everything" VERSION
expect "$everything" something-new.toml
expect "$everything" README.md new-folder/file.py
# Git puts an unusual name in quotes; it is not looked into.
expect "$everything" '"docs/caf\303\251.png"'

# Backend.
expect "backend" backend/tests/api/test_documents.py
expect "backend e2e demo" backend/fake_paperless/archive.py
expect "backend e2e demo image" backend/app/api/v1/documents.py
expect "backend e2e demo image" backend/pyproject.toml
expect "backend e2e demo image" backend/requirements.txt

# Frontend: its tests do not go into the client, and each kind has a runner of its own.
expect "frontend unit" frontend/src/features/documents/DocumentsPage.test.tsx
expect "frontend unit" frontend/src/lib/dates.test.ts frontend/src/test/render.tsx
expect "frontend unit" frontend/vitest.config.ts
expect "frontend e2e" frontend/e2e/documents.spec.ts frontend/playwright.config.ts
expect "frontend unit e2e" frontend/e2e/fixtures.ts frontend/src/api/client.test.ts
expect "frontend unit e2e demo image" frontend/src/features/documents/DocumentsPage.tsx
expect "frontend unit e2e demo image" frontend/package-lock.json
expect "frontend unit e2e demo image" frontend/src/i18n/locales/en/common.json
expect "frontend unit e2e demo image" frontend/README.md

# Files that a test of another area reads.
expect "backend unit" dev/ARCHITECTURE.md
expect "unit" docs/logo.svg docs/logo-dark.svg

# The image and the demo.
expect "image" Dockerfile
expect "image" .dockerignore docker-compose.yml .env.example LICENSE THIRD_PARTY_NOTICES.md
expect "demo" .devcontainer/devcontainer.json
expect "demo" Makefile scripts/demo.sh scripts/security/code-scanning-report.sh

# Several areas at once add up, in whatever order they come.
expect "backend frontend unit" frontend/src/lib/dates.test.ts backend/tests/conftest.py
expect "backend demo image" Dockerfile Makefile backend/tests/conftest.py README.md

# No change at all, and a last line without its line end.
expect none ""
actual="$(printf 'README.md\nDockerfile' | bash "$here/areas.sh" | grep -c '=true$' || true)"
if [[ "$actual" != 1 ]]; then
  echo "FAIL: a last line without a line end was not read" >&2
  failed=1
fi

# On main, and for a run by hand.
actual="$(bash "$here/areas.sh" --all </dev/null | grep -c '=true$' || true)"
if [[ "$actual" != 6 ]]; then
  echo "FAIL: --all gives $actual jobs, not all six" >&2
  failed=1
fi

if [[ "$failed" != 0 ]]; then
  exit 1
fi
echo "areas.sh: every example gives the expected jobs"

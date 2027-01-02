#!/usr/bin/env bash
# The examples that scripts/ci/areas.sh has to get right. A wrong rule there skips a job without a
# word, so CI runs this first, and a new rule comes with its line here.
#
#   bash scripts/ci/areas.test.sh
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
everything="backend frontend unit e2e demo image site i18n gateway apple"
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
expect none CLAUDE.md .claude/rules/gateway.md .claude/rules/website.md
expect none .github/pull_request_template.md .github/SECURITY_PIPELINE.md .github/dependabot.yml
expect none .github/workflows/code-scanning-report.yml .github/workflows/publish.yml
expect none frontend/UI_GUIDELINES.md .gitignore

# Everything for the workflow itself, for the version, and for a file nobody has heard of.
expect "$everything" .github/workflows/ci.yml
expect "$everything" scripts/ci/areas.sh
expect "$everything" VERSION
expect "$everything" something-new.toml
expect "$everything" README.md new-folder/file.py
# Git puts an unusual name in quotes; it is not looked into.
expect "$everything" '"docs/caf\303\251.png"'

# Backend.
expect "backend gateway" backend/tests/api/test_documents.py
expect "backend e2e demo gateway apple" backend/fake_paperless/archive.py
expect "backend e2e demo image gateway" backend/app/api/v1/documents.py
expect "backend e2e demo image gateway" backend/pyproject.toml
expect "backend e2e demo image gateway" backend/requirements.txt

# Frontend: its tests do not go into the client, and each kind has a runner of its own.
expect "frontend unit" frontend/src/features/documents/DocumentsPage.test.tsx
expect "frontend unit" frontend/src/lib/dates.test.ts frontend/src/test/render.tsx
expect "frontend unit" frontend/vitest.config.ts
expect "frontend unit e2e" frontend/e2e/documents.spec.ts
expect "frontend e2e" frontend/playwright.config.ts frontend/tsconfig.e2e.json
expect "frontend unit e2e" frontend/e2e/fixtures.ts frontend/src/api/client.test.ts
expect "frontend unit e2e demo image apple" frontend/src/features/documents/DocumentsPage.tsx
expect "frontend unit e2e demo image apple" frontend/package-lock.json
expect "frontend unit e2e demo image apple" frontend/README.md

# Translations: a language other than English concerns its own job only.
expect "i18n" frontend/src/i18n/locales/de/common.json
expect "i18n" frontend/src/i18n/locales/zh-CN/common.json
expect "i18n" frontend/src/i18n/locales/de/common.json CLAUDE.md
expect "site i18n" frontend/src/i18n/locales/de/common.json README.md
expect "frontend unit e2e demo image i18n apple" frontend/src/i18n/locales/de/common.json frontend/src/routes.tsx
expect "frontend unit e2e demo image i18n apple" frontend/src/i18n/locales/en/common.json
# The website has texts and names of the languages from there.
expect "site i18n" frontend/src/i18n/locales/de/website.json
expect "site i18n" frontend/src/i18n/locales/en/website.json
expect "site i18n" frontend/src/i18n/locales/zh-CN/language.json
expect "frontend unit e2e demo image site i18n apple" frontend/src/i18n/locales/en/language.json
expect "frontend unit e2e demo image i18n apple" frontend/src/i18n/index.ts
expect "frontend unit e2e demo image i18n apple" frontend/src/i18n/tools.ts
expect "frontend unit e2e demo image i18n apple" frontend/scripts/i18n.mjs
expect "frontend unit i18n" frontend/src/i18n/locales.test.ts
expect "frontend unit i18n" frontend/src/i18n/keys.test.ts frontend/src/i18n/tools.test.ts

# Files that a test of another area reads.
expect "backend unit" dev/ARCHITECTURE.md
expect "unit site" docs/logo.svg docs/logo-dark.svg
expect "unit site" website/css/tokens.css

# The website and the documentation. The scripts of the build hooks are not the demo's.
expect "site" website/index.html website/css/site.css website/build.sh website/requirements.txt
expect "site" website/requirements.in website/tools/check_site.py website/tools/README.md website/assets/about/photo.jpeg
expect "site" mkdocs.yml docs/index.md docs/configuration/settings.md docs/stylesheets/extra.css
expect "site" docs/screenshots/grid.png docs/fonts/inter-latin-wght-normal.woff2
expect "site" scripts/docs/llms_txt.py
expect "site" README.md
expect "site" CHANGELOG.md
expect "site" TRANSLATING.md
# Their build reads what the generator wrote, not the generator or the tokens.
expect "frontend unit e2e demo image apple" frontend/src/theme/tokens.ts
expect "frontend unit e2e demo image apple" frontend/scripts/gen-website.mjs frontend/scripts/website-tokens.ts

# The Apple app: two packages that are tested on Linux, and the app around the built client.
expect "gateway apple" apple/Gateway/Sources/Gateway/Core/Gateway.swift apple/Shell/Package.swift
expect "gateway apple" apple/App/Sources/AppModel.swift apple/App/Resources/Localizable.xcstrings
expect "gateway apple" apple/project.yml apple/scripts/copy-client.sh apple/README.md
# A test of the client reads the form that the app is tested with.
expect "unit gateway apple" apple/Shell/Tests/Fixtures/client-form.multipart
# A test of the shell reads the names of the bridge and of the outbox.
expect "frontend unit e2e demo image gateway apple" frontend/src/lib/nativeShell.ts

# The image and the demo.
expect "image" Dockerfile
expect "image" .dockerignore docker-compose.yml .env.example LICENSE THIRD_PARTY_NOTICES.md
expect "demo" .devcontainer/devcontainer.json
expect "demo apple" Makefile
expect "demo" scripts/demo.sh scripts/security/code-scanning-report.sh

# Several areas at once add up, in whatever order they come.
expect "backend frontend unit gateway" frontend/src/lib/dates.test.ts backend/tests/conftest.py
expect "backend demo image site gateway apple" Dockerfile Makefile backend/tests/conftest.py README.md

# No change at all, and a last line without its line end.
expect none ""
actual="$(printf 'CLAUDE.md\nDockerfile' | bash "$here/areas.sh" | grep -c '=true$' || true)"
if [[ "$actual" != 1 ]]; then
  echo "FAIL: a last line without a line end was not read" >&2
  failed=1
fi

# On main, and for a run by hand.
actual="$(bash "$here/areas.sh" --all </dev/null | grep -c '=true$' || true)"
if [[ "$actual" != 10 ]]; then
  echo "FAIL: --all gives $actual jobs, not all ten" >&2
  failed=1
fi

if [[ "$failed" != 0 ]]; then
  exit 1
fi
echo "areas.sh: every example gives the expected jobs"

#!/usr/bin/env bash
# Says which jobs of .github/workflows/ci.yml a set of changed files concerns.
#
#   git diff --name-only --no-renames <base> <head> | scripts/ci/areas.sh
#   scripts/ci/areas.sh --all        every job, without reading anything
#
# Reads one path per line and prints one line per job, `backend=true` or `backend=false`, which is
# the form $GITHUB_OUTPUT takes:
#
#   backend    Backend lint and tests
#   frontend   Frontend lint and build
#   unit       Frontend tests
#   e2e        End-to-end tests
#   demo       Codespaces demo
#   image      Docker image
#   site       Website
#   i18n       Translations
#   gateway    Apple gateway
#   apple      Apple app
#
# A path that no rule below knows concerns all of them: a new file may cost time, but it can never
# hide a failure. For the same reason a rule is only ever narrowed on purpose. A test that reads a
# file outside its own area (dev/ARCHITECTURE.md, docs/logo.svg) needs its job on that file's rule.
#
# scripts/ci/areas.test.sh holds the examples; CI runs it before it trusts an answer from here.
set -euo pipefail

all=(backend frontend unit e2e demo image site i18n gateway apple)
wanted=" "

want() {
  local job
  for job in "$@"; do
    [[ "$wanted" == *" $job "* ]] || wanted+="$job "
  done
}

if [[ "${1:-}" == "--all" ]]; then
  want "${all[@]}"
  exec </dev/null
fi

# The names come from a pull request, so they are compared and never run. The first rule that
# matches decides; in these patterns a * also matches the slashes of a longer path.
while IFS= read -r path || [[ -n "$path" ]]; do
  case "$path" in
    "") ;;

    # The workflow, these rules, and the version that every build and the backend's tests read.
    .github/workflows/ci.yml | scripts/ci/* | VERSION) want "${all[@]}" ;;

    # The table of error codes: tests on both sides compare the code with it.
    dev/ARCHITECTURE.md) want backend unit ;;
    # LogoMark.test.tsx compares the generated logos with the component. The site shows them too.
    docs/*.svg) want unit site ;;
    # websiteTokens.test.ts compares the generated style sheet with the app's design tokens.
    website/css/tokens.css) want unit site ;;

    # The website and the documentation, with the changelog and the translation guide as pages of
    # it. Of frontend/, their build reads the texts of the page and the names of the languages, which
    # have their rules below. What else they take from there is generated and committed.
    # website/tools/check_site.py follows the links in README.md to these pages.
    website/* | mkdocs.yml | docs/* | scripts/docs/* | README.md | CHANGELOG.md | \
      TRANSLATING.md) want site ;;

    # The gateway of the Apple app answers the API tests too, recorded as cases ("make contract"). So
    # a change of the Python gateway has to show there. The app itself only needs the fake.
    backend/tests/*) want backend gateway ;;
    # The fake is never in the image.
    backend/fake_paperless/*) want backend e2e demo gateway apple ;;
    backend/*) want backend e2e demo image gateway ;;

    # multipart.test.ts compares the form of the client with the one that the app is tested with.
    apple/Shell/Tests/Fixtures/client-form.multipart) want unit gateway apple ;;
    # The packages are in the app, and their tests read its texts and its Info.plist.
    apple/*) want gateway apple ;;

    # Read by people only.
    frontend/UI_GUIDELINES.md) ;;

    # The texts of the website, English ones included: its build reads them, and the client does not.
    frontend/src/i18n/locales/*/website.json) want site i18n ;;
    # The names of the languages are in the menu of the website too.
    frontend/src/i18n/locales/en/language.json) want frontend unit e2e demo image site i18n apple ;;
    frontend/src/i18n/locales/*/language.json) want site i18n ;;
    # The English texts are in the client, and every translation is compared with them.
    frontend/src/i18n/locales/en/*) want frontend unit e2e demo image i18n apple ;;
    # Every other language: narrowed on purpose. These files are data that the client loads when the
    # language is chosen, no other test reads them, and "Translations" checks all that can be wrong
    # with them.
    frontend/src/i18n/locales/*) want i18n ;;
    # The rules for translations and their tests, before the general rules below.
    frontend/src/i18n/*.test.ts) want frontend unit i18n ;;
    frontend/src/i18n/* | frontend/scripts/i18n*) want frontend unit e2e demo image i18n apple ;;

    # ESLint and the type check of "Frontend lint and build" cover the tests of both kinds.
    # fileNames.test.ts compares the names of the files in e2e/ too.
    frontend/e2e/*) want frontend unit e2e ;;
    frontend/playwright.config.ts | frontend/tsconfig.e2e.json) want frontend e2e ;;
    frontend/src/test/* | frontend/src/*.test.ts | frontend/src/*.test.tsx | \
      frontend/vitest.config.ts | frontend/tsconfig.test.json) want frontend unit ;;
    # ShellMessagesTests.swift compares the names of the bridge and of the outbox with those in here.
    frontend/src/lib/nativeShell.ts) want frontend unit e2e demo image gateway apple ;;
    frontend/*) want frontend unit e2e demo image apple ;;

    # What the image is built from besides the two folders above; see .dockerignore.
    Dockerfile | .dockerignore | docker-compose.yml | .env.example | LICENSE | THIRD_PARTY_NOTICES.md)
      want image ;;

    # The demo job runs the dev container's commands and checks every script with shellcheck.
    .devcontainer/* | scripts/*) want demo ;;
    # "Apple app" makes its project with "make apple".
    Makefile) want demo apple ;;

    # Other documents, instructions for assistants, and what GitHub reads besides the workflow above.
    *.md | .claude/* | .github/* | .gitignore) ;;

    *) want "${all[@]}" ;;
  esac
done

for job in "${all[@]}"; do
  if [[ "$wanted" == *" $job "* ]]; then
    echo "$job=true"
  else
    echo "$job=false"
  fi
done

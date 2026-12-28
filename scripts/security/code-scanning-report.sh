#!/usr/bin/env bash
# Lists the repository's open code scanning alerts (CodeQL) as a table, so that they can be triaged
# without opening the Security tab.
#
# Usage:
#   ./scripts/security/code-scanning-report.sh             # table to stdout
#   ./scripts/security/code-scanning-report.sh --json      # raw JSON to stdout
#
# Requires: gh (authenticated via `gh auth login`), jq and, for the table, column.
# The CI equivalent is the "Code Scanning Report" workflow
# (.github/workflows/code-scanning-report.yml).
set -euo pipefail

REPO="${REPO:-vincentmakes/simple-paperless}"

required=(gh jq)
# Only the table is laid out with column, so --json does not ask for it.
if [[ "${1:-}" != "--json" ]]; then
  required+=(column)
fi

for bin in "${required[@]}"; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "error: '$bin' is required but not installed." >&2
    exit 1
  fi
done

# --slurp folds the pages into one array, so that a second page is counted with the first.
alerts="$(gh api --paginate --slurp \
  "repos/$REPO/code-scanning/alerts?state=open&per_page=100" | jq '[.[][]]')"

if [[ "${1:-}" == "--json" ]]; then
  echo "$alerts"
  exit 0
fi

count="$(jq 'length' <<<"$alerts")"
echo "Open code-scanning alerts for $REPO: $count"
echo

jq -r '.[] | [
  (.number | tostring),
  .tool.name,
  (.most_recent_instance.category // "n/a"),
  .rule.id,
  (.rule.security_severity_level // .rule.severity // "n/a"),
  "\(.most_recent_instance.location.path):\(.most_recent_instance.location.start_line)",
  (.rule.description // .most_recent_instance.message.text | gsub("\n"; " "))
] | @tsv' <<<"$alerts" | column -t -s "$(printf '\t')"

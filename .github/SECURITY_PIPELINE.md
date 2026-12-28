# Security findings

To "check vulnerabilities and code scanning findings", work through *Listing the current findings*.

## What scans this repository

All of it is managed by GitHub; there is no workflow file for any of it.

| Scanner | Covers | Results |
| --- | --- | --- |
| CodeQL, default setup | Actions, JavaScript/TypeScript and Python; on pushes to `main`, on pull requests and weekly | Security tab, *Code scanning*; the *CodeQL* check of a pull request |
| Code scanning AI findings | Pull requests | Review comments by `github-advanced-security[bot]` |
| AI security scan, job *Run AI Scan* | Seen on a push to `main` (first on 2026-12-28) | Its analyses are listed in the report (tool `AI Scan`, category `security-generic`); no finding of it seen yet |
| Dependabot alerts | Dependencies with a known vulnerability | Security tab, *Dependabot* |
| Dependabot security updates | The same; there is no `dependabot.yml` | Pull requests |
| Secret scanning, with push protection | Committed secrets; a push that contains one is refused | Security tab, *Secret scanning* |

## Listing the current findings

What a Claude Code cloud session can read (verified on 2026-12-28):

| Findings | Directly? | Otherwise |
| --- | --- | --- |
| Dependabot alerts | Yes | |
| Code scanning alerts and analyses | No: `403 Resource not accessible by integration` | *Code Scanning Report* workflow |
| Findings on one pull request | Yes | |
| Secret scanning alerts | No: the session's proxy refuses the path | The same workflow, only with `SECURITY_ALERTS_TOKEN` |

### Dependabot alerts

```bash
gh api "repos/vincentmakes/simple-paperless/dependabot/alerts?state=open&per_page=100"
```

Without `state=open` it also lists dismissed and fixed alerts. The endpoint refuses the `page`
parameter; it pages by cursor.

### Code scanning alerts

The [*Code Scanning Report*](workflows/code-scanning-report.yml) workflow prints every open alert
and the recent analyses. It runs weekly; start it for a current list:

```bash
gh api -X POST repos/vincentmakes/simple-paperless/actions/workflows/code-scanning-report.yml/dispatches -f ref=main
```

This works from a Claude Code cloud session (verified on 2026-12-28). The call prints nothing; the run
shows up within seconds, with the event `workflow_dispatch`. If it is ever refused, read the newest
weekly run or ask the maintainer to press *Run workflow*.

With a normal `gh`, `gh workflow run code-scanning-report.yml` does the same, as does *Run workflow*
in the Actions tab. Then find the run, its job, and read the job's log, or download the run's artifact:

```bash
gh api "repos/vincentmakes/simple-paperless/actions/workflows/code-scanning-report.yml/runs?per_page=5"
gh api repos/vincentmakes/simple-paperless/actions/runs/<run id>/jobs
gh api repos/vincentmakes/simple-paperless/actions/jobs/<job id>/logs
gh api repos/vincentmakes/simple-paperless/actions/runs/<run id>/artifacts
gh api repos/vincentmakes/simple-paperless/actions/artifacts/<artifact id>/zip > alerts.zip
```

The log echoes each step's script first, so look for the lines with a number in them.
`Open code-scanning alerts: <n>` heads a table (number, tool, category, rule, severity, `file:line`,
title), then `Messages:` has one line per alert with its state, date, line range and message.
`Recent code-scanning analyses: <n>` heads the second table (id, tool, category, ref, commit,
created, results, error, warning). The run summary shows the same tables.

The artifact is a zip with `alerts.json` and `analyses.json`, plus `dependabot.json` and
`secret-scanning.json` when `SECURITY_ALERTS_TOKEN` is set. The JSON has what the tables leave out,
such as a location's columns and `classifications` (CodeQL marks findings in test code with `test`).

On your own machine, with a signed-in `gh`, `jq` and `column`,
`./scripts/security/code-scanning-report.sh` prints the alerts (`--json` for the raw payload, without
`column`).

A workflow that is not on `main` yet cannot be dispatched. To try a change to the report before it is
merged, add a temporary `push` trigger for your own branch, read that run, and remove the trigger
before the pull request.

### Findings on one pull request

Read the comments of `github-advanced-security[bot]` in
`gh api repos/vincentmakes/simple-paperless/pulls/<n>/comments`. The *CodeQL* check run on the head
commit says whether the pull request adds alerts.

### Secret scanning alerts

The workflow's `GITHUB_TOKEN` cannot read them. They need the optional repository secret
`SECURITY_ALERTS_TOKEN`: a fine-grained personal access token for this repository with *Dependabot
alerts: read* and *Secret scanning alerts: read*. With it the report lists both; without it, it
prints *skipped* for both, which does not mean "no alerts". It never copies a secret's value.

## The repository is public

Anyone signed in to GitHub can read the report's log, summary and artifact, and they list rule, file,
line and message of every open finding. `turbo-ea` does it the same way, and it is the maintainer's
decision. So fix or dismiss a finding rather than letting it sit.

## How an alert closes

- **Dependabot**: when the lockfile on `main` no longer holds a vulnerable version.
- **CodeQL**: when the next analysis of `main` in the same category (one per language, such as
  `/language:python`) no longer reports it. The report shows a fix only after the merge and that
  analysis. After a merge, wait until the *CodeQL* run of the push to `main` has completed (a minute
  or two) before starting the report; otherwise it still shows the state before the merge. Before the
  merge, the results per language of the pull request's analyses (ref `refs/pull/<n>/head`; `main` is
  `refs/heads/main`) show whether its code still triggers a rule: PR #11 had 2 for
  javascript-typescript on its first commit, 0 on its second.
- **False positive**: the maintainer dismisses it in the Security tab, with a reason. An assistant
  does not write on GitHub (see `CLAUDE.md`).

## Overrides in force

A vulnerable transitive npm package whose parents have no fixed release gets an `overrides` entry in
`frontend/package.json`, scoped to the parent, and a row here.

| Package | Override | Why | Remove when |
| --- | --- | --- | --- |
| `glob` under `workbox-build` | `^15.0.17` | glob 11 and its minimatch 10 carry GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4; `workbox-build` 7.4.1, the latest, still asks for `glob ^11.0.1` | `workbox-build` depends on glob 14.0.2 or later |

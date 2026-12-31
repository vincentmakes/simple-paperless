# Security findings

To "check vulnerabilities and code scanning findings", work through *Listing the current findings*.

## What scans this repository

All of it is managed by GitHub; there is no workflow file for any of it. What Dependabot may open is
in [`dependabot.yml`](dependabot.yml).

| Scanner | Covers | Results |
| --- | --- | --- |
| CodeQL, default setup | Actions, JavaScript/TypeScript and Python; on pushes to `main`, on pull requests and weekly | Security tab, *Code scanning*; the *CodeQL* check of a pull request |
| Code scanning AI findings | Pull requests | Review comments by `github-advanced-security[bot]` |
| AI security scan, job *Run AI Scan* | Seen on a push to `main` (first on 2026-12-28) | Its analyses are listed in the report (tool `AI Scan`, category `security-generic`); no finding of it seen yet |
| Dependabot alerts | Packages with a known vulnerability: npm (`frontend/package-lock.json`) and Python (`backend/requirements.txt`, `backend/requirements-dev.txt`, and for the website `website/requirements.txt`). The dependency graph lists the Python packages of the lockfiles with their versions, transitive ones included (seen on 2026-12-28). Not the actions, which are pinned by commit | Security tab, *Dependabot* |
| Dependabot security updates | The same packages | Pull requests |
| Dependabot version updates | The actions in `.github/workflows/`, weekly; switched off for npm and Python | One pull request for all actions. The first one replaced both the commit hash and the version comment beside it, everywhere the action is used (seen on 2026-12-28) |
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
parameter; it pages by cursor. The dismissed alerts alone, with the reason and the date:

```bash
gh api "repos/vincentmakes/simple-paperless/dependabot/alerts?state=dismissed&per_page=100" --jq '.[] | "\(.number)\t\(.dependency.package.name)\t\(.dismissed_reason)\t\(.dismissed_at)"'
```

A check of vulnerabilities also goes through
[*Dismissed alerts to come back to*](#dismissed-alerts-to-come-back-to), because the open list no longer
shows what is in that table.

To check what GitHub knows about the Python packages, count them in the dependency graph:

```bash
gh api repos/vincentmakes/simple-paperless/dependency-graph/sbom --jq '[.sbom.packages[] | select(any(.externalRefs[]?; .referenceLocator | startswith("pkg:pypi")))] | {python: length, with_version: (map(select(.versionInfo)) | length)}'
```

`with_version` counts the pins of `backend/requirements-dev.txt`, which include those of
`backend/requirements.txt`, and the rest of `python` are the ranges declared in
`backend/pyproject.toml`, which have no version (on 2026-12-28: `python` 53,
`with_version` 39, so 14 ranges).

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

The workflow's `GITHUB_TOKEN` cannot read them. They need the optional secret
`SECURITY_ALERTS_TOKEN`: a fine-grained personal access token for this repository with *Dependabot
alerts: read* and *Secret scanning alerts: read*. With it the report lists both; without it, it
prints *skipped* for both, which does not mean "no alerts".

Of a secret scanning alert the report shows the number, the type and the creation date, in the log, the
summary and the artifact alike. The file, the link and whether the secret still works are left out,
because the report is public; look them up in the Security tab.

The token is not set today. If it is ever added, store it as a secret of an *environment* whose deployment
branches are limited to `main`, name that environment in the job (`environment:`), and give the token an
expiry date. A repository secret is available to a workflow on any branch.

## The repository is public

Anyone signed in to GitHub can read the report's log, summary and artifact, and they list rule, file,
line and message of every open finding. `turbo-ea` does it the same way, and it is the maintainer's
decision. So fix or dismiss a finding rather than letting it sit.

## How an alert closes

- **Dependabot**: when the lockfiles on `main` no longer hold a vulnerable version:
  `frontend/package-lock.json` for npm, `backend/requirements.txt`, `backend/requirements-dev.txt` and
  `website/requirements.txt` for Python.
- **Dependabot, without a fixed release**: if the vulnerable code is reached, act: pin an older safe
  version, or replace or remove the package. If it is not, the maintainer dismisses the alert in the
  Security tab with the reason "Vulnerable code is not actually used", and it gets a row in
  [*Dismissed alerts to come back to*](#dismissed-alerts-to-come-back-to).
- **CodeQL**: when the next analysis of `main` in the same category (one per language, such as
  `/language:python`) no longer reports it. The report shows a fix only after the merge and that
  analysis. After a merge, wait until the *CodeQL* run of the push to `main` has completed (a minute
  or two) before starting the report; otherwise it still shows the state before the merge. Before the
  merge, the results per language of the pull request's analyses (ref `refs/pull/<n>/head`; `main` is
  `refs/heads/main`) show whether its code still triggers a rule: PR #11 had 2 for
  javascript-typescript on its first commit, 0 on its second.
- **False positive**: the maintainer dismisses it in the Security tab, with a reason. An assistant
  does not write on GitHub (see `CLAUDE.md`).

## The Python lockfiles

`backend/pyproject.toml` declares the dependencies and their ranges. `make lock` (needs
[uv](https://docs.astral.sh/uv/)) writes `backend/requirements.txt`, which the image installs, and
`backend/requirements-dev.txt`, which CI and `make install` use, with the hash of every file. It also writes
`website/requirements.txt` from the exact versions in `website/requirements.in`, for the build of the website.

```bash
make lock                                          # after a change in pyproject.toml or requirements.in
make lock LOCK_ARGS="--upgrade-package starlette"  # one package, such as one with an alert
make lock LOCK_ARGS=--upgrade                      # everything, within the ranges
```

GitHub lists the packages of these files with their versions, transitive ones included (seen on
2026-12-28; the command is under [*Dependabot alerts*](#dependabot-alerts)).

Not yet observed:

- whether Dependabot renews the hashes and both files when it updates a Python package. If it does not, CI
  fails on its pull request, because pip refuses a file without a matching hash and
  `backend/tests/test_lockfile.py` a difference between the two files. Run `make lock` for that package
  instead; the lasting remedy would be a `requirements.in`;
- that `open-pull-requests-limit: 0` in [`dependabot.yml`](dependabot.yml) leaves security updates
  switched on for pip and npm. The file was written on that assumption. One alert has been
  open since (#4, Pillow, on 2026-12-28), but it has no fixed release, so no security update could follow
  from it.

## Overrides in force

A vulnerable transitive npm package whose parents have no fixed release gets an `overrides` entry in
`frontend/package.json`, scoped to the parent, and a row here.

| Package | Override | Why | Remove when |
| --- | --- | --- | --- |
| `glob` under `workbox-build` | `^15.0.17` | glob 11 and its minimatch 10 carry GHSA-3g3m-2fjr-6pw4, GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4; `workbox-build` 7.4.1, the latest, still asks for `glob ^11.0.1` | `workbox-build` depends on glob 14.0.2 or later |

## Dismissed alerts to come back to

A Dependabot alert whose package has no fixed release, and whose vulnerable code is not reached here, is
dismissed by the maintainer and gets a row here. Whether a dismissed alert returns when a fixed release
appears is not known; the safe assumption is that it does not, so this table is the reminder.

| Alert | Why dismissed | Come back when |
| --- | --- | --- |
| #4, Pillow, GHSA-rr9w-vmjp-9cg9 (moderate): a crafted TIFF can crash the process through the integer divide and modulo of `ImageMath`; affects 13.0.0, the latest, and everything before it | Dismissed on 2026-12-28. Pillow is in `backend/requirements-dev.txt` and in `website/requirements.txt`, not in the image. The simulated Paperless-ngx server uses it (`backend/fake_paperless/files.py`), and so does the build of the website (`website/tools/build_images.py`), which reads only this repository's own PNG pictures. Neither of them calls `ImageMath`, nor does fpdf2, which also depends on Pillow | A Pillow release above 13.0.0 fixes it: raise the exact pin in `website/requirements.in`, which `--upgrade-package` cannot move, then run `make lock LOCK_ARGS="--upgrade-package pillow"` and remove this row. If the fix only comes with 14, first raise the limit `<14` in `backend/pyproject.toml` |

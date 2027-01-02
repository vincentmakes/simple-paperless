<!-- Fill in every section. Leave boxes that do not apply unticked instead of deleting them. -->

## Summary

<!-- One to three sentences: what changes, and why. -->

## Merge assessment

<!-- For the person who merges. -->

- **Verdict**: <!-- exactly one of: Safe to merge / Merge after the checks below / Do not merge yet -->
- **Impact**: <!-- who notices what; new or changed settings; what happens to open sessions -->
- **Verified**: <!-- what was tried, and how -->
- **Not verified**: <!-- e.g. a real Paperless-ngx server, a real phone, the dark theme. "Nothing" only if true. -->
- **Check by hand before merging**: <!-- concrete steps, or "Nothing" -->
- **Decisions taken**: <!-- each choice made without asking, with the alternative and the reason, or "None" -->

## Type

- [ ] Bug fix
- [ ] New feature
- [ ] Change that needs action from whoever runs the app (setting, reverse proxy, new sign-in)
- [ ] Refactoring without a change in behaviour
- [ ] Documentation, tests or CI only

## Changes

<!-- The main changes, one line each. -->

-

## Test Plan

<!-- How you know that it works. Name the tests you added. For a UI change, add screenshots. -->

<!-- A pull request runs only the jobs its files concern. Tick what ran and passed; a skipped job stays unticked. -->

- [ ] CI: Backend lint and tests
- [ ] CI: Frontend lint and build
- [ ] CI: Frontend tests (all three shards)
- [ ] CI: End-to-end tests (all three shards)
- [ ] CI: Codespaces demo
- [ ] CI: Docker image
- [ ] CI: Website
- [ ] CI: Translations
- [ ] CI: Apple gateway
- [ ] CI: Apple app
- [ ] Tests added or changed for every change in behaviour; a bug fix has one that failed before
- [ ] Tried in a browser against the fake server
- [ ] Tried against a real Paperless-ngx server (version: )

## Checklist

### Gateway

- [ ] New endpoints are typed routes with allow-listed parameters and a shaped response
- [ ] No upstream URL is built outside `backend/app/services/paperless_client.py`
- [ ] Route handlers are `async def` and get their client from `PaperlessDep`; the lists in
      `backend/tests/api/test_security.py` are up to date
- [ ] No token, search text, file name or document content is logged or returned in an error

### Web client

- [ ] Actions the user may not perform are hidden (`can(…)`, `user_can_change`)
- [ ] Every text is a translation key, `aria-label`s included
- [ ] Colours, radii, icon sizes and durations come from the design tokens
- [ ] Looked at in the light and the dark theme, at 390 px and at 1280 px
- [ ] Usable with the keyboard; controls are at least 44 px on a phone

### Apple app

- [ ] A change of the Python gateway's behaviour is ported to `apple/Gateway`, and the cases of a new `make contract` pass there
- [ ] No list that leaves cases out was widened to get a job green
- [ ] Nothing in `apple/App/`, `apple/Share/` or `apple/Common/` is said to compile or work unless *Apple app* ran or a Mac was used
- [ ] No token, server address or file name is in a log line, and no token, server address or path in a message of the bridge

### Always

- [ ] `VERSION` and `CHANGELOG.md` are updated if a user can notice the change
- [ ] `README.md`, the pages in `docs/`, `dev/ARCHITECTURE.md`, `CLAUDE.md`, `.claude/rules/` and
      `frontend/UI_GUIDELINES.md` still say what the code does
- [ ] No guard test, lint rule or security header was weakened

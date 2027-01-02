# Simple Paperless

A mobile-friendly web client for an **existing** [Paperless-ngx](https://docs.paperless-ngx.com/)
server: a document grid with search, filters and grouping, document preview and editing, upload,
and management of tags, correspondents, document types and storage paths.

It is a client, not a document management system. It stores no documents, no metadata and no users,
and it has no database. Everything it shows comes from Paperless-ngx at the moment of asking, with
the permissions of the person who is signed in.

It runs in two ways: as a container that serves the web client to browsers, and as an app for iPhone, iPad and Mac
(`apple/`), which has the same client and a gateway of its own inside. "The gateway" in this file is the one in Python,
unless the other is named.

**Current version**: `VERSION` at the repository root, the single source for backend and frontend.

## Quick start

With Docker (needs a running Paperless-ngx server):

```bash
cp .env.example .env            # set PAPERLESS_URL and SECRET_KEY
docker compose up -d --build    # builds the image, serves on http://localhost:8989
```

For development, against an in-memory fake of Paperless-ngx (no real server needed), each in its
own terminal:

```bash
make install        # once: backend virtualenv + npm ci
make dev-fake       # fake Paperless-ngx on :8010
make dev-backend    # gateway on :8000, auto-reload
make dev-frontend   # Vite on :5173, proxies /api to :8000
```

Open <http://localhost:5173> and sign in as `demo` / `demo`. `reader` / `reader` may only look;
`mfa` / `mfa` needs the code `123456`. *Sign in with Fake SSO* uses the fake's own identity provider.
`make demo` serves the built client as in production on :8989, without that button; the
dev container (`.devcontainer/`, the button "Try the demo" in `README.md`) starts the same demo by itself.

## How these instructions are organised

This file holds only what applies to **every** change. Each area's detail, with its reasons and
traps, is in a path-scoped file under `.claude/rules/` that is loaded when a matching file is read
or edited. Searching does not load it, so read the file before you plan a change in its area:

| File | Covers |
| --- | --- |
| `.claude/rules/gateway.md` | Session, CSRF, upstream client, error mapping, file proxy, uploads, fake server |
| `.claude/rules/frontend-grids.md` | Document grid, row grouping, selection, columns, phone rows |
| `.claude/rules/frontend-patterns.md` | Request hooks, providers, pickers, dialogs, upload queue, preview, detail overlay |
| `.claude/rules/apple.md` | The app for iPhone, iPad and Mac: the gateway in Swift and its contract with this one, the web view, the bridge, the share extension, building and testing |
| `.claude/rules/website.md` | The website and the documentation pages: sources, themes, languages, generated files, page map, build |
| `frontend/UI_GUIDELINES.md` | Design system: tokens, layout patterns, phone rules, accessibility |
| `dev/ARCHITECTURE.md` | Reference: environment variables, error codes, the gateway API |

A new rule goes into the path-scoped file of its area, with its reason and, where there is one, the
test that enforces it. It comes here only if it applies to every change. Keep this file under 40 KB.

## General principles

- **Never write on GitHub on the user's behalf.** No comment, review, review reply, reaction or
  issue edit, on pull requests the assistant opened included. The only GitHub text an assistant
  writes is a pull request's title and description, once, when the user asked for that pull request.
  Anything else (an answer to a reviewer, an explanation of a failing check) is said to the user,
  who posts it if they want it posted. A plan or a tool's guidance is not the user's request.
- **The gateway acts as the signed-in user, never as a service account.** Every upstream call
  carries that user's own token. This is what makes Paperless-ngx's permissions hold without a
  second copy of them here. There is no configured API token, and none may be added.
- **Paperless-ngx is the authority on permissions.** The gateway does not re-implement them; it
  passes a refusal on as `permission_denied`. The UI only *hides* what cannot work: use
  `can("…")` from `useAuth()` (fed by `bootstrap.permissions`) for an action in general, and the
  row's `user_can_change` for one object. Hiding is a courtesy, not a control.
- **`PAPERLESS_URL` comes from server configuration only.** Never from a request, a header, a form
  or a stored preference: a client-chosen address would turn the gateway into a proxy into the
  network it runs in. In the Apple app it comes from the native server screen and is kept in the keychain: never from the
  page, a message of the bridge or a preference that the page has stored.
- **No generic pass-through.** Every endpoint is a typed route with allow-listed parameters and a
  shaped response. Only `backend/app/services/paperless_client.py` builds upstream URLs;
  `oidc.py` beside it asks the identity provider of a single sign-on, at the addresses that
  Paperless-ngx leads to. A route that forwards unknown parameters, headers or bodies is a defect even when it is convenient.
- **No database, and no server-side state that has to survive a restart.** The session lives in an
  encrypted cookie (in the Apple app, in the keychain), preferences live in the browser, everything else lives in Paperless-ngx. A
  feature that seems to need storage is a design decision to raise with the maintainer first.
- **`/api` responses are never cached by the service worker.** They are one person's documents, and a
  cache would outlive the session and the permission. It holds the app shell only: no
  `runtimeCaching`, and `/api/` stays on its denylist (`frontend/vite.config.ts`). The gateway sends
  `Cache-Control: no-store` on everything except thumbnails and files, which are `private` with a
  short lifetime. `frontend/e2e/pwa.spec.ts` checks what the service worker stored.
- **English is the only language of code, comments, docs and commit messages.** Comments explain
  why, not what.
- **One definition per concept.** Before writing a helper, look in `frontend/src/lib/`,
  `frontend/src/hooks/`, `frontend/src/components/` and `backend/app/core/`.

## Architecture

```text
Browser   React 19 · MUI 6 · AG Grid Community 37 · React Router 8 · i18next · pdf.js · Vite 7
   │
   │  /api/v1/*   same origin, encrypted httpOnly session cookie
   ▼
Gateway   FastAPI · httpx · Python 3.11+ (3.12 in the image) · no database
   │      also serves the built web client in production
   │
   │  Authorization: Token <the signed-in user's own token>
   ▼
Paperless-ngx   PAPERLESS_URL, REST API version 9
```

In the Apple app both upper boxes are in one process: a web view shows the same built client at `app://simple-paperless/`, and a
gateway in Swift answers its `/api/v1/*`. The gateway in Python is the reference for it.

| Path | Contents |
| --- | --- |
| `backend/app/api/v1/` | Route handlers, one file per resource |
| `backend/app/core/` | Session, security middleware, errors, rate limit, dependencies |
| `backend/app/services/` | Upstream client, error mapping, response mappers, file proxy |
| `backend/app/schemas/` | Pydantic request and response models |
| `backend/fake_paperless/` | In-memory Paperless-ngx for tests and local work; never in the image |
| `frontend/src/api/client.ts` | The only code that calls the gateway |
| `frontend/src/features/` | One folder per page or feature |
| `frontend/src/components/` | Shared components; the grid parts are in `components/grid/` |
| `frontend/src/hooks/` | Shared hooks and app-wide providers |
| `frontend/src/theme/` | Design tokens and the MUI theme |
| `frontend/src/pwa/` | Install offer and update notice of the installable app |
| `frontend/e2e/` | Browser tests of the production build |
| `apple/Gateway/` | The gateway in Swift, a port of `backend/app` |
| `apple/Shell/` | What the Apple app needs around the web view and can do without Apple's own libraries; tested on Linux, like the gateway |
| `apple/App/`, `apple/Share/`, `apple/Common/` | The Apple app, its share extension, and what both are compiled from; built on a Mac only |
| `apple/contract/` | The format of the cases by which the two gateways are compared |
| `docs/` | The documentation pages (MkDocs, `mkdocs.yml`), and the pictures that the README, the pages and the website share |
| `website/` | The marketing page at simple-paperless.verdet.me, as templates whose texts are in `frontend/src/i18n/locales/`, and the build of it and of the documentation; never in the image |

## Backend conventions

- Route handlers are `async def`, live in `backend/app/api/v1/` and are registered in
  `backend/app/api/v1/router.py`. A handler stays thin: validate, call one client method, return a
  model.
- **A route gets its upstream client from the `PaperlessDep` dependency** and in no other way. It
  requires a valid session, so a route that uses it cannot forget to. Only sign-in (single
  sign-on included), sign-out and health work without. A new route must be added to the lists in
  `backend/tests/api/test_security.py`; `test_the_lists_above_are_complete` fails until it is.
- **Raise `ApiError`** (`backend/app/core/errors.py`) with a machine-readable `code`; the frontend
  translates by code. A new code needs an entry in `dev/ARCHITECTURE.md`, in `GATEWAY_ERROR_CODES`
  (`frontend/src/types/index.ts`) and in `errors` of
  `frontend/src/i18n/locales/en/common.json`. `backend/tests/core/test_error_codes.py` and
  `frontend/src/lib/apiErrorMessage.test.ts` compare all of them with the documented table.
- Request models extend `RequestModel` (`backend/app/schemas/common.py`), which refuses unknown
  fields and never repeats the input in an error.
- Differences between Paperless-ngx versions are absorbed in `backend/app/services/mappers.py` and
  `backend/app/services/upstream_errors.py`, never in a route and never in the frontend.
- **A change of the gateway's behaviour is ported to `apple/Gateway` in the same pull request**, or the job *Apple gateway*
  fails: it replays the API tests, recorded as by `make contract`, against the gateway in Swift.
- A new setting goes into `Settings` (`backend/app/config.py`), `.env.example` and the table in
  `dev/ARCHITECTURE.md`. `test_defaults_match_the_documented_ones` pins the defaults.
- Dependencies and their ranges are declared in `backend/pyproject.toml`. The image and CI install the
  hashed lockfiles `backend/requirements.txt` and `backend/requirements-dev.txt`; run `make lock` after
  a change to write them. `backend/tests/test_lockfile.py` fails when they do not fit.
- Ruff, line length 100, rules E, F, I, N, W. Run `make format` and `make lint` before finishing.

Detail → `.claude/rules/gateway.md`; for the gateway in Swift, `.claude/rules/apple.md`

## Frontend conventions

- **All calls go through `api` in `frontend/src/api/client.ts`.** It sends the CSRF header, turns
  every failure into an `ApiError` and ends the session on `not_authenticated`. Addresses of images
  and files come from `fileUrl()`.
- **Reads go through the request hooks**: `useApiQuery`, or `useLatestRequest` /
  `useAbortableEffect` for anything it does not fit. Never a bare `api.get` in a `useEffect`. Guard
  every state change after an `await` with `isCurrent()`: without it, the slower answer to an older
  filter overwrites the newer one.
- TypeScript types of the gateway's API live in `frontend/src/types/index.ts` and nowhere else.
- **No two files in a folder have names that differ only in case or extension** (`Foo.tsx` beside `foo.ts`), because
  the Apple app and every build on a Mac run on a file system without case, where an import of `./Foo` finds
  `foo.ts`; `frontend/src/test/fileNames.test.ts` fails on such a pair.
- **MUI 6 is the only component library.** Icons come from `MaterialSymbol`, whose names are typed;
  `@mui/icons-material` is refused by ESLint. To add an icon, put its Material Symbols name in
  `frontend/scripts/icon-names.json` (`-fill` suffix for the filled form), run
  `npm run gen:icons` in `frontend/`, and commit the generated file with it.
- **Design tokens only.** Colours, radii, icon sizes, durations and layout sizes come from
  `frontend/src/theme/tokens.ts` or the MUI theme. `noRawHex.test.ts` fails on a hex colour outside
  `frontend/src/theme/`; the other tokens are a convention.
- **Every change is looked at in both themes and at phone width** (390 px). Text on a coloured fill
  takes its colour from `inkOn()`, a tinted surface from `washOn()` (`frontend/src/lib/color.ts`).
- **On a phone, every control is at least 44 px high and wide** (`layout.touchTarget`), and nothing
  is reachable by hover alone.
- **Pages are `lazy()` routes** in `frontend/src/routes.tsx`. AG Grid and pdf.js must stay out of
  the eager bundle: import `frontend/src/lib/agGridSetup.ts` only from page code, and reach pdf.js
  only through `frontend/src/components/filePreview/pdfjs.ts`. The sign-in page of a phone on a
  slow line should not wait for either. `frontend/e2e/session.spec.ts` fails when the page loads one.
  The service worker stores AG Grid afterwards, in the background, and never pdf.js.
- **View state that should survive a reload goes through `usePrefs`** with a validator; filters go
  into the URL. Never touch `localStorage` directly: stored values come from older versions and
  have to be checked.
- **After a change on the server, emit an app event** (`frontend/src/lib/appEvents.ts`), so that
  lists and pickers elsewhere follow. Do not pass refresh callbacks through components.
- Dates go through `frontend/src/lib/dates.ts`. `toISOString().slice(0, 10)` gives yesterday's or
  tomorrow's date near midnight, so ESLint refuses it; use `toIsoDate()`.
- Messages to the user go through `useNotify()`, dialogs through `ResponsiveDialog` or
  `ConfirmDialog`.

Detail → `.claude/rules/frontend-patterns.md`, `.claude/rules/frontend-grids.md`,
`frontend/UI_GUIDELINES.md`

## Internationalisation

- **Every string a user can read is a translation key**, `aria-label`s included. Use
  `useTranslation()` with the feature's namespace: `common`, `auth`, `settings`, `documents`,
  `detail`, `upload`, `manage`.
- **A language is a folder in `frontend/src/i18n/locales/`, and nothing else**: `<code>/language.json` with its
  name, and any part of the English namespace files. `frontend/src/i18n/index.ts` finds the folders by itself, so
  there is no list to edit, and loads a language when it is chosen; English is in the bundle. What a language
  lacks, file, key or plural, is shown in English.
- **`website.json` in these folders holds the texts of the marketing page**, not of the app. The client does not ship it, and the
  website's build checks its keys instead of `keys.test.ts`. What is said below about translations holds for it too. Detail → `.claude/rules/website.md`
- Values are interpolated with `{{name}}`. Anything that depends on a number needs both `_one` and
  `_other`. Never build a sentence by joining keys.
- `frontend/src/i18n/keys.test.ts` fails when a key in the code has no English text, when a plural
  lacks one of its forms, and when a text is no longer used. It reads the source, so write keys out
  in full instead of building them at run time.
- `frontend/src/i18n/locales.test.ts` checks every other language: only files and keys that English has, no
  empty text, no broken or invisible character (no-break spaces and joiners are allowed), the same `{{placeholders}}`
  (a plural may leave out the count), and of a plural all the forms that the language has, not only `_one` and
  `_other`. A translation has exactly the tags of its English text (`<em>`, `<a …>`). A missing text never fails.
  The rules are in `frontend/src/i18n/tools.ts`, which `frontend/scripts/i18n.mjs` uses too. Right-to-left languages are refused, because the layout cannot be mirrored.
- **A pull request that changes an English text changes or removes that key in every other language**, because a
  wrong translation is worse than an English text. `npm run i18n:prune` does the removing. A new key needs nothing.
- How somebody outside the project adds or improves a language is in `TRANSLATING.md`, which the documentation shows as a page. Keep it true.
- **The native screens of the Apple app have their texts in String Catalogs** under `apple/`, which these tools do not know. Detail →
  `.claude/rules/apple.md`
- Dates and numbers are formatted with `Intl` for the current language, never by hand.

## Security requirements

- **Session**: an encrypted cookie, `__Host-sp_session`, `HttpOnly; Secure; SameSite=Strict`. The
  token never reaches JavaScript, a response body, a log line or an error message. `Secure`, the prefix,
  HSTS and `Cross-Origin-Opener-Policy` are dropped only with `SESSION_COOKIE_SECURE=false`, which
  `ENVIRONMENT=development` implies.
  Never decide it from the request: a TLS proxy that does not announce itself looks like plain http.
  A single sign-on that has begun has a cookie of its own, encrypted, ten minutes long and `SameSite=Lax`.
  The Apple app has no cookie: its session is in the keychain, and there too the token never reaches the page.
- **CSRF**: every unsafe method needs `X-Requested-With: SimplePaperless` and an accepted `Origin`.
  The check is a dependency of the whole API router; do not mount a router beside it.
- **Files**: only PDF and raster images are ever shown inline. Everything else, SVG and HTML
  included, is a download, because an inline file runs on this origin with the user's session.
- **Limits**: JSON bodies up to 1 MiB, uploads up to `MAX_UPLOAD_MB`, counted while they are read,
  not taken from `Content-Length` alone. Sign-in is rate-limited.
- **Colours of tags** come from outside. The gateway lets hex colours through and nothing else, and a
  component asks `isHexColor()` before it paints one.
- **Content Security Policy**: this origin only (table in `dev/ARCHITECTURE.md`). That rules out third-party scripts, styles, fonts,
  images and requests, inline `<script>`, `eval` and WebAssembly. A dependency that needs one of
  them does not fit; do not loosen the policy for it. Inline *styles* are allowed because MUI and
  AG Grid inject them.
- **Logging**: method, path, status and exception type. Never a query string, a body, a header, a
  file name or a user's search. The container runs without an access log for this reason.
- **Rendering**: text from documents is rendered as text. No `dangerouslySetInnerHTML`.
- Never commit a real token, address or document. Fixtures are invented.

`backend/tests/api/test_security.py`, `backend/tests/api/test_auth.py` and
`backend/tests/api/test_files.py` enforce the server side of this list.

## Testing conventions

**Every feature and every fix comes with tests.** What a change owes:

| Change | Tests |
| --- | --- |
| Bug fix | One that fails before the fix and passes after it |
| Gateway endpoint | Success, what goes upstream, an upstream refusal, a rejected input; its entry in the security lists; its port in `apple/Gateway` |
| The Apple app | A Swift test, in `apple/Shell` or `apple/Gateway` wherever possible, since only those run on Linux |
| Service or core module | Unit tests in the matching folder under `backend/tests/` |
| Component, hook or `lib` helper | A Vitest test next to the source file |
| A path through the whole app (sign-in, upload, install) | A Playwright test in `frontend/e2e/`, sparingly |
| Refactoring | The existing tests, unchanged |
| Docs or CI only | None; say so in the pull request |

- **Backend tests run against the fake Paperless-ngx**, mounted in-process by
  `backend/tests/conftest.py`. The `upstream` fixture records each request the gateway sent, and can
  answer in the fake's place (`respond`, `fail`). Assert on what went upstream, not only on what
  came back. If the gateway starts to use something the fake does not have, extend the fake.
- **Frontend tests mock the API client**, never `fetch`: see `frontend/src/test/apiMock.ts`. Render
  with `renderWithProviders` or `renderRoutes` from `frontend/src/test/render.tsx`, and set the
  screen with `setViewportWidth` from `frontend/src/test/matchMedia.ts`.
- **A mock that was called has not been rendered yet.** After a request, read the result with
  `findBy*` or inside `waitFor`, never with a `getBy*` straight after: that passes on a fast machine
  and fails on a slow one.
- **The end-to-end tests** (`make test-e2e`) build the client, then start gateways and a fake server of
  their own on ports 8103, 8104, 8105 (`MAX_DOCUMENTS=150`, for the long list), 8106
  (single sign-on) and 8113. They are for what only a real browser shows: the CSP, pdf.js, the service worker, the grid's layout. There
  are no retries: a test that passes at the second attempt hides a problem. Everything else belongs
  into a faster test.
- Query by role and accessible name. A control that a test cannot find that way is one a screen
  reader cannot find either.
- **Never weaken a guard test to get green**: no added exception, skip or widened allow-list. If a
  guard is wrong, say so and change it as a separate, explained decision.

## Commands

```bash
make lint      # ruff format --check, ruff check, eslint
make test      # pytest, vitest
make coverage  # both again, with how much of the code they reach
make format    # ruff format and import sorting for the backend
make lock      # write the lockfiles of the backend and the website (needs uv)
make test-e2e  # production build, then Playwright against the fake server
make contract  # records the API tests as cases for the gateway in Swift; run it before its tests
make apple     # builds the client and writes the Xcode project of the Apple app (a Mac with XcodeGen)
make site      # builds and checks the website and the documentation; make site-serve shows them

cd frontend && npm run build        # type check + production build
cd frontend && npm test             # vitest in watch mode
cd backend && .venv/bin/python -m pytest tests/api/test_documents.py -q

cd apple/Gateway && swift test      # replays the cases; the same in apple/Shell for its tests

cd frontend && npm run i18n:status              # share translated; with "-- de", what German lacks
cd frontend && npm run i18n:prune               # drop translations of English texts changed since origin/main
cd frontend && npm run i18n:check -- --base origin/main   # what CI checks: did a changed text keep its translation?
```

`make test-e2e` needs a browser once: `cd frontend && npx playwright install chromium`.

CI (`.github/workflows/ci.yml`) has ten kinds of job: *Backend lint and tests*, *Frontend lint and build*,
*Frontend tests* and *End-to-end tests* (three shards each, side by side), *Codespaces demo*, *Docker image*,
*Website*, *Translations*, *Apple gateway* and *Apple app*. *Docker image* starts the image read-only and checks that it serves the app, for
amd64 and, emulated, for arm64. *Website* does what `make site` does. Cloudflare Pages publishes the site from
`main`; there is no deploy workflow. *Translations* runs the tests in `frontend/src/i18n/` and `i18n:check`, and is
the only job for a change of the app's translations alone; a `website.json` or a `language.json` concerns *Website* too,
whose build reads them. From a fork, a pull request with translations may contain nothing else; removing with `i18n:prune` what an English text changed in the same pull request made stale does not count as one.

*Apple gateway* records the cases and runs the tests of both Swift packages on Linux, for a change in `backend/`, in `apple/` or of
`frontend/src/lib/nativeShell.ts`. *Apple app* runs them again on a Mac, where the network code of the system is another one, then tests the app
on the Mac and in an iPhone simulator against the fake, and builds the release. It runs for a change in `apple/`, of what the built
client is made from, of the fake or of the `Makefile`, and not for one in the rest of `backend/`.

**A pull request runs only the jobs that its files concern**; `main` runs all of them with every commit. Which
files concern which job is decided by `scripts/ci/areas.sh`, whose examples are in `scripts/ci/areas.test.sh`.
A path it does not know runs everything, so a new file needs no rule. What does need one, with its example:
a test or a build that reads a file outside its own area, as the error-code tests read `dev/ARCHITECTURE.md`
and the documentation includes `CHANGELOG.md` and `TRANSLATING.md`. Without it, a change to that file skips the test. A job that was skipped did not pass: say so in the pull request
instead of counting it as green.

On `main`, the job *Coverage* runs both suites once more with measuring (`make coverage` does the same), and
*Coverage badges* writes the two figures to the branch `coverage`, which the badges in `README.md` read through
shields.io. That branch holds the two files and nothing else: never merge it, and never delete it. What is
measured is set in `backend/pyproject.toml` (the gateway, lines and branches) and `frontend/vitest.config.ts`
(every file of the client, lines). There is no floor that fails a build; a figure that drops is a reason to look.

Security findings (Dependabot, code scanning, secret scanning) are listed as
`.github/SECURITY_PIPELINE.md` describes; follow it when asked to check vulnerabilities. A session
cannot read code scanning alerts directly: they come from the log of the *Code Scanning Report*
workflow.

## Versioning and changelog

- `VERSION` is the only place to change a version. The backend reads it in `backend/app/config.py`,
  the frontend in `frontend/vite.config.ts`, the Apple app through `apple/scripts/write-version.sh`. `backend/pyproject.toml` and `frontend/package.json`
  keep the placeholder `0.0.0`.
- **The README, the website and the other docs name no version of the app that would need a bump, and say nothing about
  how far it has been tested or how mature it is.** What a session did not verify is that session's own
  observation: it belongs in the pull request (*Not verified*), not in the documentation.
- **Every change a user can notice gets a line in `CHANGELOG.md`** in the
  [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format: one concise sentence from the
  user's point of view, under a concrete version. There is no `[Unreleased]` section.
- Bump once per pull request, after [Semantic Versioning](https://semver.org/): patch for fixes,
  minor for features, major for a change that needs action from whoever runs it.
- A release is a GitHub release tagged `v<VERSION>`. Publishing it runs *Publish image*
  (`.github/workflows/publish.yml`), which refuses a tag that differs from `VERSION` and pushes the image for
  amd64 and arm64 to `ghcr.io/vincentmakes/simple-paperless`.
- The Unraid template lives in `vincentmakes/unraid-templates` and names the settings and the port, so a renamed or
  removed setting needs a change there too.
- **A pull request with nothing but translations has no bump and no changelog line**, so that it stays inside its
  language folder. The next pull request that bumps names the new languages in its version.
- Tests, CI, docs and tooling need neither a bump nor a changelog line. Nobody who runs the app can
  act on them.

## Pull requests

- Open a pull request, commit or push only when the user asked for it.
- Fill in `.github/pull_request_template.md` as it is; keep unticked boxes, so the reviewer sees
  what was considered.
- **Merge assessment** is written for the person who merges. The verdict is one of the three given
  there. *Not verified* names everything that was not tried (a real Paperless-ngx server, a real
  phone, the dark theme); write "Nothing" only when that is true. *Decisions taken* lists each
  choice made without asking, with the alternative.
- Titles are under 72 characters and say what changes, not how.
- Update the docs in the same pull request: `dev/ARCHITECTURE.md` for the API or configuration,
  `frontend/UI_GUIDELINES.md` for tokens and patterns, the page of its topic in `docs/<section>/` for what a
  user or operator sees (page map in `.claude/rules/website.md`). `README.md` is the pitch, the features, the
  quick start and links: change it only when one of these does.

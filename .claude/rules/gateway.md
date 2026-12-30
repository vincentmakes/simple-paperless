---
paths:
  - "backend/**"
  - "Dockerfile"
  - "docker-compose.yml"
  - "scripts/**"
  - ".devcontainer/**"
  - ".env.example"
---

# Gateway

> Loaded when you touch the backend, the demo scripts, the container files or `.env.example`. Reference tables
> (settings, error codes, endpoints) are in `dev/ARCHITECTURE.md`.

## Session

- **The cookie is the whole session.** `backend/app/core/session.py` encrypts the user's
  Paperless-ngx token, the user name and an issued-at stamp with Fernet into one cookie. The key
  is derived from `SECRET_KEY` with a purpose string (`backend/app/core/encryption.py`). There is
  nothing on the server to look up, so there is also nothing to revoke: changing `SECRET_KEY` signs
  everybody out, and nothing less does.
- **Age is checked on the server**, from the encrypted stamp. The cookie's own `Max-Age` is a hint
  to the browser and can be edited.
- **A payload change needs a new purpose string.** Old cookies then fail to decrypt and count as no
  session. Do not write code that reads two formats.
- **Any `not_authenticated` answer also clears the cookie**, so a revoked token ends as a sign-in
  page and not as a loop.
- **`Secure` follows `SESSION_COOKIE_SECURE`** (`Settings.cookie_secure`), and so does HSTS: a
  deployment on plain http must not tell browsers to come back over https. Do not detect plain http
  and refuse it; a TLS proxy that does not announce itself looks the same and works
  (`test_plain_http_is_not_refused`). The browser knows, so the client explains it.
- **The cookie's name follows it too**: `__Host-sp_session` when it is `Secure`, `sp_session`
  otherwise, because browsers refuse the prefix without `Secure`. The prefix keeps a sibling subdomain
  from planting a session. Take the name from `session_cookie_name()`, never write it out.
- **Deleting the cookie also sends `Clear-Site-Data: "cache"`**, because thumbnails and files stay in
  the browser's HTTP cache otherwise. Never `"storage"` or `"*"`: that would remove the installed app
  and the preferences. `frontend/e2e/session.spec.ts` and `frontend/e2e/pwa.spec.ts` check both sides.
- **Signing out does not revoke the token.** Paperless-ngx has one token per user, shared with that
  user's other clients.

Enforced by `backend/tests/core/test_session.py` and `backend/tests/api/test_auth.py`.

## CSRF and trust in headers

`csrf_protect` in `backend/app/core/security.py` is a dependency of the whole API router.

- An unsafe method needs `X-Requested-With: SimplePaperless`. A page of another origin cannot send
  that header without a preflight, and the gateway answers none. There is no CORS support; do not
  add any.
- If the browser sends an `Origin`, it has to be this app's own. "Own" is the `Host`, or
  `X-Forwarded-Host`, with the scheme from `X-Forwarded-Proto` or the request, plus
  `ALLOWED_ORIGINS`.
- **Forwarded headers are believed from any peer here, and only here.** That is safe for this one
  check: the attacker is a web page in the user's browser, which cannot set them. For anything
  about the *client*, the rate limit above all, they are believed only from `FORWARDED_ALLOW_IPS`,
  because there the attacker is the client.
- An `https` origin of the own host is always accepted, since a TLS proxy may not announce itself.
  Behind such a proxy the request looks like `http`, and an `http` origin of the same host passes as
  well; it is refused only when the request is known to be `https`. That is safe: someone who can put a
  page on `http://` of this host still cannot send the custom header from there without a preflight.

Enforced by `test_csrf_header_is_required`, `test_origin_check` and
`test_tls_proxy_that_does_not_announce_itself` in `backend/tests/api/test_security.py`.

## Middleware

- **Middleware is plain ASGI, not `BaseHTTPMiddleware`**, which puts a queue between the route and
  the client. Files of 100 MB pass through here.
- `SecurityHeadersMiddleware` is outermost, so errors, 404s and refused bodies carry the headers as
  well. `test_security_headers_on_every_kind_of_response` checks each kind.
- `ConnectionMiddleware` finds uvicorn's transport through `receive`, so it stays outside of every layer that
  wraps `receive`, as `BodyLimitMiddleware` does.
- `BodyLimitMiddleware` looks at `Content-Length` first and then counts what arrives, since the
  header can be missing or wrong. JSON bodies may have 1 MiB, uploads `MAX_UPLOAD_MB` plus room for
  the form around the file.
- An unknown `/api/*` path is a JSON 404, never the web client's HTML. A missing file under
  `assets/` is a 404 too: HTML in place of a script gives an error nobody can read.

## Talking to Paperless-ngx

- **Only `backend/app/services/paperless_client.py` does.** Paths are written out there; callers
  pass typed ids and allow-listed parameters.
- **One shared `httpx.AsyncClient` serves all users, so it must not remember anything about one.**
  Its cookie jar refuses every cookie; otherwise the Paperless-ngx session cookie of one user would
  go out with the next user's request (`test_users_do_not_share_upstream_cookies`). The token is
  set per request, never on the client.
- `trust_env=False`: an `HTTPS_PROXY` meant for something else must not receive tokens.
- `follow_redirects=False`: a redirect would take the token to an address nobody configured. A 3xx
  becomes `paperless_error` with the advice to check `PAPERLESS_URL`
  (`test_redirects_are_not_followed`).
- **Lists ask for the row's fields only** (`_ROW_FIELDS`), never `content`, the extracted text,
  which is larger than everything else together
  (`test_list_asks_upstream_for_the_row_fields_only`). A new column needs its field there, in the
  mapper, in the schema and in `frontend/src/types/index.ts`.
- **Every parameter of the document list is translated by name**
  (`test_every_parameter_is_translated_and_nothing_else_is_forwarded`). A new filter is a new typed
  parameter plus its line in that test.

### Counts

- **How many documents an item has comes from `GET /documents/counts`, never from `document_count` of its list.**
  Paperless-ngx counts every row there, old versions of documents included (`root_document` is set), and an empty inbox
  said 5. The documents list, its filters and its selection data are about root documents only
  (`test_counts_leave_out_old_versions`).
- `count_documents` asks for one row with `include_selection_data=true` and no filter: the selection data is about
  all matches, not about the page (`test_what_the_counts_ask_upstream`). Not `POST /api/documents/selection_data/`: with
  the ids it is given, it leaves no version out.
- **A kind that is missing in the answer, or is no list, is an error, not a list of zeros**: every item would look
  unused. A single entry that cannot be read is left out (`test_counts_from_a_server_that_does_not_send_them`, `test_mappers.py`).
- The route is declared before `/{document_id}`, which would take its name for an id.

### The version of the server

**Paperless-ngx 3.5 is the oldest that works** (`MIN_SERVER_VERSION`, in `ui_settings()` because sign-in and
bootstrap both go through it). An older one is refused with `paperless_too_old`: half of the app would work there,
and changes of nested tags would be lost without an error. A version that cannot be read is let through
(`test_other_servers_are_accepted_also_unreadable_ones`). Write nothing for servers before 3.5. Differences between
later versions belong into `mappers.py` and `upstream_errors.py`.

### Storage paths

- **Never send `full_perms`**, not even `false`. Servers of the 2.16 line take any value for true and then
  answer with `permissions` in place of `user_can_change`, and everything looks editable (`test_list` in
  `backend/tests/api/test_storage_paths.py`).
- **A document may carry the id of a storage path the user cannot see.** The list leaves it out, the
  document still names it. Pass the id on as it is: turned into `null`, it would look like "not filed".
  The fake hides one from `reader` for this
  (`test_a_storage_path_the_reader_may_not_see_stays_on_the_document`).
- **Return the template the server returned**, not the one sent: it rewrites the old `{title}` style.
- **Do not check templates here, and do not match on the text of the refusal**, which is translated. The
  error's place, `fields.path`, is the contract.
- Only `name` and `path` are sent. Matching rules and the owner belong to Paperless-ngx's own interface;
  sending a default would reset them (`test_update_sends_only_what_was_sent`).

### Nested tags

- **The list is flat and stays so.** Paperless-ngx has every tag at the top level and embeds each one again in
  the `children` of its parent. The mapper leaves `children` out; reading both would double them
  (`test_every_tag_is_listed_once_with_its_parent`).
- **Pass `parent` on as it is**, also when the list has no tag with this id: it is one the user may not see
  (`test_a_parent_the_user_may_not_see_is_still_named`).
- **`null` detaches, a missing field does not** (`test_a_new_parent_and_none`). `parent` is the one field of
  `TagPatch` where `null` is allowed.
- **Do not check depth or cycles here.** The gateway cannot see every tag, and the server refuses at
  `fields.parent`.
- The server changes more tags than it was told to (table in `dev/ARCHITECTURE.md`). Never compute the result
  here; return what the server answered.
- **A document leaves the inbox through `remove_inbox_tags`, not through a tag list without the inbox tag.** The
  server removes the tags from what the document has at that moment; a list from the client may be stale and
  would undo what somebody else changed (`test_the_inbox_flag_goes_upstream_as_sent`).
- The fake's rules are in `backend/fake_paperless/tag_tree.py` and follow 3.6.3. Paperless-ngx is under the
  GPL: write its rules anew, never copy its code.

### Saved views

The translation between filters and rules is `backend/app/services/view_rules.py`, pure and tested in both
directions; the table is in `dev/ARCHITECTURE.md`. What a change must not break:

- **A `PATCH` with `filter_rules` replaces every rule of the view.** Rules without a counterpart here are read
  first and sent back unchanged; otherwise saving a view here would destroy what somebody built in the web
  interface (`test_new_filters_keep_the_rules_that_cannot_be_shown`). Never drop or guess a rule that cannot
  be read: count it in `unsupported`.
- **Send both `show_on_dashboard` and `show_in_sidebar` on `POST`.** Servers of the 2.x line answer 400 without
  them. Never send them on `PATCH`: they are the user's settings of the other interface
  (`test_create_sends_exactly_what_is_needed`, `test_rename_sends_the_name_only`).
- **Never write rule 5 ("is in inbox").** The web interface of Paperless-ngx sends it in a form its own server
  ignores, and the view would show every document there. The inbox is written as its tags
  (`test_the_inbox_is_written_as_its_tags`).
- **Never store a view without an order** (`sort_field: null`). Paperless-ngx accepts it, but when a request for
  such a view fails, its web interface trips over the missing field and shows no error
  (`test_create_without_an_order`).
- **Never send `owner`.** `null` makes the view everybody's. Never `full_perms` either, as for storage paths.
- **The value of a rule is a string of at most 255 characters or `null`**, never a boolean or a number. A longer
  search is refused before anything is sent (`test_filters_a_view_cannot_hold`).
- Carried rules go first in the list. Of a type with one value the last rule counts, and that has to be the
  one the user has just chosen (`test_a_new_filter_wins_over_a_carried_rule_of_its_type`).
- One view the gateway cannot fully read must not break the list. Whatever is wrong with a rule's value, the
  rule is carried (`test_a_value_that_cannot_be_read_is_carried`).
- A new filter of the document list needs its field in `ViewFilters` and its rule in `view_rules.py`, or views
  saved here lose it.

### How a saved view looks

A view has no field for a grouping, so `display` is kept in the user's settings, under `simple_paperless`
(`backend/app/services/view_displays.py`, pure; the shape is in `dev/ARCHITECTURE.md`). **`POST /api/ui_settings/`
replaces everything the user has set in Paperless-ngx**, without a merge, so a mistake here erases the theme, the
dashboard and the sidebar of somebody who only saved a view:

- **Never post settings that were not read immediately before, in the same call.** If the `GET` fails or `settings` is no
  object, raise and post nothing; never go on with `{}` (`test_nothing_is_written_when_the_settings_cannot_be_read`).
  `_settings_if_readable` does fall back to `{}`: it is for the list alone.
- **One key is ours, everything else goes back as it came**, also what the server adds itself, as from its own web
  interface (`test_storing_a_look_changes_nothing_else_in_the_settings`). A part of ours that has another shape is replaced
  (`test_a_part_of_ours_that_is_no_object_is_replaced`).
- **Only `store_view_display` writes**, for an id that is in the list of views, which also shows which entries are of
  views that are gone (`test_a_look_for_a_view_that_is_not_there`). No route takes a key or a value of the settings.
- What is stored is built from the validated `ViewDisplay`, never from the request itself. The gateway bounds the form of
  the names and does not know them, so that a new column needs no change here (`test_a_look_that_is_refused`).
- **Reading is lenient, and the list never fails for it**: a part that is not valid is left out
  (`test_the_list_does_not_need_the_settings`, `test_view_displays.py`).
- **Entries above the highest id that was listed stay.** The views are listed before the settings are read, and another
  device may save a view and its look in between; ids only grow. Do not swap the two: a view deleted
  in between would keep its entry, and the id has to be checked before anything else
  (`test_a_look_that_another_device_stores_meanwhile_stays`, `test_which_other_looks_stay`).
- A 403 is passed on as it is. The server wants `add_uisettings`, also for a change (`perms_map["POST"]` in its
  `documents/permissions.py`); do not check that name here. The sentence about viewing UI settings is for the sign-in
  (`test_an_account_that_may_not_store_settings`).
- **Two writes at the same time lose one of them**, since there is no lock upstream. The client sends one after the other;
  two devices, or a tab of Paperless-ngx that writes back what it loaded earlier, can still meet.
- Never log the settings (`test_a_refused_look_is_not_repeated_nor_logged`).

### Bulk edits

Up to 3.4 Paperless-ngx has made the change when it answers. **From 3.5 on it queues every bulk edit** and
adds a `task_id`, which the gateway passes on; without one it answers `null`. Do not wait for the task in the
gateway: it would hold the request for as long as the queue is, and the client can poll `/tasks/{id}`.
A 2xx whose body cannot be read is `null` as well, never an error: the change is made
(`test_bulk_edit_that_succeeded_is_never_an_error`). Only a `task_id` that is no UUID is a 502.
`test_a_queued_bulk_edit_is_done_when_its_task_is` covers it with the fake's switch.

### Rotating

- **The task of `POST /documents/{id}/rotate` says nothing about the turned file.** In Paperless-ngx 3.5 it only queues a second
  task, whose id nobody is told, and that one stores the file as a new version of the document. A route that waited, or
  that called this "done", would be wrong. What tells is `file_version` (`test_rotate_is_done_when_the_document_has_a_new_version`).
- **It is passed on without a check of the type.** Paperless-ngx skips whatever is not a PDF without a word, so the client
  offers it for PDFs only.
- **`file_version` is read leniently** (`_file_version` in the mappers): a server that does not list the versions gives `null`,
  not an error (`test_the_file_is_that_of_the_newest_version`).

### Ordering

- Without a search the gateway appends `,-id`. Many documents share a date, and without a unique
  last key a document can appear on two pages or on none.
- With `query`, the order is passed on exactly as asked, because the search index takes a single
  sort key. With `query` and no `ordering`, nothing is sent and Paperless-ngx answers by relevance.

Both are in `test_ordering`.

### Pagination

`next` in an upstream answer is read as "there is more" and never followed. It is an absolute URL
built from what Paperless-ngx believes its address to be, which behind a proxy is often wrong, and
following it would let the answer choose where the token goes. Pages are requested by number. The
fake returns an unreachable `next` on purpose (`test_the_whole_list_is_collected_page_by_page`).

### API version

`API_VERSION = 9` goes out in every `Accept` header. A server that does not know it answers 406,
which becomes a `paperless_error` that names the reason. To move to another version:

1. Read the Paperless-ngx API changelog for everything between the two versions.
2. Change `API_VERSION`, and the version the fake accepts in `backend/fake_paperless/app.py`.
3. Go through `backend/app/services/mappers.py`: task states and the shape of the task list
   (a bare list in 9, a page in 10) are handled for both, other differences are not.
4. Go through the shapes in `backend/app/services/upstream_errors.py`.
5. Try it against a real server of that version, and update the requirement in `README.md`.

## Errors

- **Upstream errors are mapped in one place**, `backend/app/services/upstream_errors.py`.
  Paperless-ngx reports the same mistake in several shapes: field lists, `non_field_errors`,
  `detail`, `error`, plain strings. They are normalised to `fields: {name: [messages]}`. A taken
  name arrives in at least three shapes and always leaves as
  `name: ["This name is already in use."]`
  (`test_a_taken_name_gives_the_same_error_every_time`).
- Messages from upstream are cut to 300 characters and passed on for a 400 only. The body of an
  upstream 500 is never shown or logged; it can hold a stack trace.
- A validation error of the gateway's own names the field and the reason, never the input: the
  input may be a password.
- An unhandled exception becomes 500 `internal_error` with a fixed sentence.

## Files

`backend/app/services/file_proxy.py`:

- **Inline is an allow-list**: PDF, PNG, JPEG, WebP, GIF, TIFF, BMP. Everything else becomes
  `application/octet-stream` and `attachment`, whatever was asked for. SVG and HTML can carry
  scripts and would run on this origin (`test_any_other_type_is_a_download`).
- Responses carry `Content-Security-Policy: sandbox` and `nosniff` as a second line of defence.
- Only `Range`, `If-Range` and `If-None-Match` go upstream, and only `Content-Range`,
  `Accept-Ranges` and `ETag` come back (`test_only_listed_request_headers_go_upstream`). Range
  support is what lets the preview load a long PDF in parts.
- `Accept-Encoding: identity` is sent, because lengths and ranges have to refer to the file itself.
- Files are cached `private` with `Vary: Cookie`, thumbnails for 24 hours, previews and downloads
  for 5 minutes, so that one browser shared by two users does not serve one the other's files.
- **A new file needs a new address, or the browser shows the old one for up to a day.** The client puts `file_version` into it
  as `v`. The three routes declare it, refuse anything but an id, and leave it out upstream
  (`test_the_version_in_the_address_is_for_the_browser_alone`). It is not `modified`: that changes with every edit, and an
  open preview would load its file again each time.
- File names are cleaned of control and bidirectional characters, and sent in both the plain and
  the RFC 5987 form.
- **The upstream response is closed on every path**, also when the browser goes away in the middle.
  Otherwise each abandoned preview keeps a connection of the shared pool
  (`test_upstream_is_closed_when_the_browser_goes_away`).
- **At most 60 files are open at once, and 16 per user** (`backend/app/services/file_slots.py`). A file keeps
  its upstream connection until the browser has the last byte, and all users share 100 connections
  (`MAX_CONNECTIONS`): without a limit, one user whose downloads do not move stops every call of everybody. The
  limit has to stay below the pool, so that JSON calls always find a connection
  (`test_files_leave_connections_for_everything_else`).
- **Above a limit a request waits**, because a list asks for many thumbnails at once. After
  `PAPERLESS_TIMEOUT_SECONDS` it is a 429 `rate_limited` (`test_too_many_files_at_once`). A user at their own
  limit holds up nobody else (`test_limit_per_user`).
- **A slot is taken before `open_file` and given back where the upstream response is closed**, in the `finally` of
  `ProxiedFileResponse` (`test_the_slot_is_given_back_after_the_response`). If no response comes about, the route
  gives it back (`test_a_refused_file_gives_its_slot_back`). A new route that streams from upstream needs the same.
- **A browser that takes nothing for 60 seconds is dropped** (`STALL_SECONDS`); the server itself waits for it
  without a limit (`test_a_browser_that_stops_reading_is_dropped`). Returning or raising is not enough: uvicorn
  closes a connection only after all of it has been sent, which never happens here. `drop_connection` in
  `backend/app/core/connection.py` therefore aborts uvicorn's transport, which is no public interface; a test with
  a real uvicorn notices when an update changes it (`test_the_connection_of_a_stalled_download_is_cut`).
- The same module keeps the kernel from taking in megabytes of a file ahead. Otherwise a browser that reads slowly
  but steadily looks like one that does not read (`test_the_kernel_holds_little_of_a_file`).

## Uploads

- `backend/app/api/v1/uploads.py` reads the form by hand instead of declaring `File(...)`. FastAPI
  would parse and store the whole body *before* the session and CSRF dependencies run.
- Parts over 1 MB go to a temporary file. In the container `/tmp` is a `tmpfs`, so uploads in
  progress use memory.
- An unknown form field is a 422, like an unknown JSON field.
- The answer is a task id. Paperless-ngx may not know the task yet, so `GET /tasks/{id}` can be 404
  for a moment; the client keeps polling.

## Rate limit

Only sign-in is limited, by client address, in the memory of one process. All attempts count, not
only failures. Run one worker: a second one has counters of its own. Behind a proxy that is not in
`FORWARDED_ALLOW_IPS`, everybody shares one bucket.

**An IPv6 address counts as its /64 network** (`client_key` in `backend/app/core/rate_limit.py`). A client usually
has a whole one, and would get a fresh allowance with every address
(`test_login_is_rate_limited_per_ipv6_network`). An IPv4 address in IPv6 form (`::ffff:…`) counts as the IPv4
address, or all of them would share one count (`test_client_key`).

## Fake Paperless-ngx

`backend/fake_paperless/` is an in-memory server with a deterministic archive. It is the upstream of
the test suite, of local development and of the demo (`scripts/demo.sh`, also behind the
button "Try the demo" in `README.md`). It is not in the image.

- **It copies the awkward parts on purpose**: varying error shapes, an unreachable `next`, 406 for
  another API version, tasks that take time. Do not simplify them away; each stands for something
  the gateway has to survive.
- When the gateway starts to use another endpoint or parameter, add it to
  `backend/fake_paperless/app.py` with the names and shapes of the real API. Check them against the
  documentation or source of Paperless-ngx, not against what the gateway expects: a fake that
  agrees with a wrong gateway proves nothing.
- **It never gives an id twice**, like a database (`Store.next_id`). The browser tests share one fake and
  create and delete side by side: with a reused id, one test's clean-up deletes another's tag
  (`test_an_id_is_never_given_twice`).
- Seed data (`backend/fake_paperless/seed.py`) is generated from a fixed seed and a fixed "today",
  2026-12-15. Everything in it is invented. Append new tags and storage paths at the end of their
  lists: the ids follow the order, and saved views and tests refer to them.
- To see how the app behaves when things go wrong, start the fake with `FAKE_TROUBLE` or switch it
  while it runs:

  ```bash
  curl -X POST http://localhost:8010/__fake__/trouble/slow
  curl -X POST http://localhost:8010/__fake__/trouble/none
  ```

  `/__fake__/bulk/async` (or `FAKE_BULK_ASYNC=1`) queues bulk edits as Paperless-ngx 3.5 does.

  `/__fake__/documents/{id}/versions` gives a document another version, and so does `rotate`, whose two tasks take their time
  as on the real server. Versions are kept apart from the documents
  (`Store.versions`): `document_count` of the lists includes them, and nothing else does
  (`test_old_versions_are_counted_by_the_lists_and_shown_nowhere`).

  `FAKE_VERSION=3.4.2` makes it report a version that is too old.

  The modes and the special file names are listed in `dev/ARCHITECTURE.md`.
- Passing against the fake is not the same as working with a real server. Say so in the pull
  request when the real one was not tried.

## Image

- Runs as an unprivileged user on a read-only file system; only `/tmp` is writable. CI starts it
  that way (`scripts/ci/check-image.sh`). Anything that wants to write elsewhere fails there.
- No access log: its lines would hold searches and document ids.
- **The image installs `backend/requirements.txt`, CI and `make install` `backend/requirements-dev.txt`**, both
  with `--require-hashes`. `make lock` writes them from `backend/pyproject.toml`, where a dependency and its
  range are declared; never edit them by hand. Without exact versions Dependabot cannot warn about a package,
  and a rebuild keeps the old layer. `backend/tests/test_lockfile.py` fails when they do not fit
  `pyproject.toml` or each other.
- **Nothing installs the backend itself as a package**: the app, the fake and the tests run from `backend/`.
  `pip install -e` would fetch a build tool that no lock pins.

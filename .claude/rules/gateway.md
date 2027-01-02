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

**This gateway has a second implementation in Swift**, `apple/Gateway`, which the app for iPhone, iPad and Mac carries inside. This one
is the reference. `make contract` records the tests in `backend/tests/api/` as cases, and the job *Apple gateway* replays them there. So
port a change of behaviour in the same pull request. What the other one lacks on purpose, and the lists that leave tests out, are in
`.claude/rules/apple.md`; never add to one of them to get the job green.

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

## Single sign-on

The flow, its results and the settings are in `dev/ARCHITECTURE.md`; the routes are in `backend/app/api/v1/sso.py`. Without
another file named, the tests are in `backend/tests/api/test_sso.py`.

- **The gateway is an OpenID Connect client with Paperless-ngx's own client id.** The session of a sign-on in Paperless-ngx is a
  cookie on its origin. The only thing it hands to another origin is its token exchange (`exchange_id_token`, the headless API of
  django-allauth), and that takes an ID token issued to its own client. The result is the user's own API token, the one under
  *My Profile*, which is not renewed for this; from there on `open_session` in `auth.py` does what it does after a password
  (`test_signing_in`, `test_it_gives_the_same_session_as_a_password`).
- **Only `backend/app/services/oidc.py` talks to the identity provider**, with an `httpx.AsyncClient` of its own, so that nothing
  set for Paperless-ngx can go to another server. As there: no proxy variables, no cookies, and no redirects, which would
  take the client secret to an address nobody configured. Answers above 256 KiB are refused, counted on the wire,
  and so are compressed ones, which could become far more (`test_discovery_that_cannot_be_used`,
  `test_a_token_answer_that_cannot_be_used`, `test_a_compressed_answer_is_not_unpacked` in `test_oidc.py`).
- **It trusts the public CAs and `PAPERLESS_CA_BUNDLE`** (`Settings.idp_tls_verify()`); the client for Paperless-ngx trusts the bundle
  alone. The bundle is made for that one server, while the identity provider may be behind the same private CA or be a
  public service (`test_the_ca_bundle_is_all_for_paperless_and_one_more_for_the_identity_provider`,
  `test_each_client_gets_its_own_trust` in `test_config.py`).
- **The provider's address comes from Paperless-ngx**, and the endpoints from the discovery document it names. Never from a request,
  or a browser could send the gateway anywhere. Each has to be a plain http(s) address (`test_no_endpoint` in `test_oidc.py`),
  and https if the document was read over https: a provider that does not know of its proxy names http ones, and the client
  secret would go out in clear (`test_discovery_that_cannot_be_used`, `test_a_provider_without_https`).
- **The client secret goes to the token endpoint and nowhere else**: not into the state cookie, an address or a log line. Without
  a secret, the client id alone (`test_a_public_client_sends_no_secret`, `test_nothing_secret_gets_anywhere_else`).
- **At the token endpoint the gateway does what django-allauth does, not what the specifications say**
  (`choose_client_auth`, `redeem`). It uses the client of Paperless-ngx, and a provider may accept only one way from a client: what works
  there has to work here. HTTP Basic only if discovery offers `client_secret_basic` and not `client_secret_post`, otherwise the
  body; Basic credentials are not form-encoded, against RFC 6749, 2.3.1. `SSO_TOKEN_AUTH_METHOD` is for the operator who has set
  `token_auth_method` in Paperless-ngx, which the gateway cannot see. Before a change, read `oauth2/client.py` and
  `openid_connect/views.py` of allauth (`test_how_the_client_authenticates`, `test_the_token_request` in `test_oidc.py`,
  `test_how_the_secret_reaches_the_token_endpoint`).
- **What the way back has to fit is in the state cookie** (`backend/app/core/sso_state.py`), encrypted with a purpose of its own. It
  binds the attempt to the browser that began it (`test_the_way_back_needs_the_browser_that_began`). The ten minutes are
  checked on the server (`test_expires_after_ten_minutes` in `test_sso_state.py`), and the callback deletes it once
  the attempt has come back, whatever comes of it (`test_the_way_back_works_once`).
- **A return whose `state` does not match leaves the cookie.** Any page can send a browser to the callback, and an older tab can come
  back late; deleting it then would end the sign-in that is under way. Nor does such a return count as an attempt
  (`test_a_way_back_that_is_not_this_ones_leaves_it_alone`, `test_a_tab_from_before_does_not_end_the_newer_attempt`,
  `test_the_way_back_counts_as_an_attempt_to_sign_in`). A cookie that cannot be read, or is too old, is deleted.
- **It is `SameSite=Lax`, not `Strict` as the session is.** The way back is a navigation that another site starts, and a browser
  leaves `Strict` cookies out of that. Take its name from `sso_cookie_name()`: like the session's, it follows `Secure`
  (`test_the_state_cookie`, `frontend/e2e/sso.spec.ts`).
- **The redirect URI is made from the `Origin` that `csrf_protect` has accepted** (`browser_origin`), never from `Host` or a
  forwarded header, which anything in between can get wrong: the browser alone knows the address it uses. Without an
  `Origin` it is a 422 (`test_the_way_back_is_the_address_the_browser_uses`,
  `test_a_forwarded_host_is_not_where_the_way_back_leads`, `test_start_refuses_what_does_not_come_from_the_app`).
- **The callback always redirects to `/login?sso=…` and never answers JSON**, because a person is looking at that address. So it
  reads its parameters by hand, since FastAPI answers a declared one that does not fit with a 422, and it catches every exception
  (`test_answers_of_the_identity_provider_that_are_no_good`, `test_an_error_nobody_thought_of`).
- **`next` is passed on, never redirected to.** `safe_return_path` (`backend/app/core/return_path.py`) checks it at the start, and
  `safeReturnPath` of the client once more before it goes there. The gateway is the stricter one: 1024 characters
  against 2048, and nothing under `/login/`. A new rule belongs in both. One that is no good is left out,
  not refused (`test_another_page_to_return_to_is_dropped`, `test_return_path.py`).
- **The nonce is the gateway's to check, the signature is Paperless-ngx's.** The ID token comes straight from the token endpoint, and
  the verdict that counts is that of Paperless-ngx, which checks signature, issuer and audience before it hands out a token.
  The nonce it does not check, and without it an ID token of another sign-in would do
  (`test_an_id_token_of_another_sign_in`).
- **Never send an ID token twice.** Paperless-ngx accepts each one once, so a retry of the exchange can only fail
  (`test_a_token_is_accepted_once` in `test_fake_sso.py`).
- **The exchange opens a session in Paperless-ngx, which is ended again**, also when a step is left open. Best effort: a failure
  stops nobody (`test_the_exchange`, `test_a_session_that_cannot_be_ended_does_not_matter`).
- **An account with a one-time code in Paperless-ngx is refused** (`code_needed`), whatever the identity provider has checked:
  `PAPERLESS_SOCIAL_ACCOUNT_MFA_TRUSTED_AMR` has no effect on the exchange. That is the maintainer's decision; such an account
  uses its password and code, or an API token (`test_a_step_that_is_still_open`).
- **Different groups in userinfo and in the ID token are refused** (`misconfigured`, `_would_sync_other_groups`). In the exchange
  Paperless-ngx sees the ID token only, in a sign-in of its own userinfo first. With `PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, or
  superuser and staff by group, the user would lose the groups that are missing in the ID token and get those that only it
  names. Whether that is on cannot be seen from here, so people are refused also where it is off. The check has to come before
  the exchange, which syncs (`test_groups_in_userinfo_only`, `test_other_groups_in_userinfo`).
- **That check fails open**: with no groups in userinfo, or a userinfo that cannot be read, the sign-in goes on. It is a
  courtesy for a mistake that can be seen, not a control. It knows the claim `groups` only
  (`test_userinfo_that_cannot_be_read_stops_nobody`, `test_no_groups_anywhere`).
- **It cannot notice a scope that was never asked for.** If Paperless-ngx asks for `groups` and `SSO_SCOPE` does not, neither the ID
  token nor userinfo names groups, the sign-in goes on, and Paperless-ngx with group sync takes all groups from the user. That
  is a precondition the operator has to meet: the scopes that Paperless-ngx asks for, and the groups claim in the ID token. Keep
  the warning beside `SSO_SCOPE` in `.env.example` and in `docs/configuration/single-sign-on.md`.
- **What Paperless-ngx says about the provider is kept in memory** (`backend/app/services/sso_lookup.py`): 5 minutes, and 30 seconds for
  "none" and for an error, so that a server that comes back is noticed soon. The sign-in page asks without a session, and
  anybody could otherwise make the gateway send request after request. Those who ask at the same time share one
  (`test_the_answer_is_kept_for_a_while`, `test_many_who_ask_at_once_are_one_request`).
- **`GET /auth/sso` is never an error for what is wrong upstream**: no provider, no button (`test_a_server_that_is_in_trouble`).
- **Never log a code, a state, a nonce, a token, a claim or the identity provider's error text**, not even the value of `error`:
  anybody can write that parameter. Log a sentence of our own, an HTTP status or the type of an exception
  (`test_nothing_secret_gets_anywhere_else`, `test_groups_in_userinfo_only`).
- **The results are a fixed list**, `SsoResult`, which the sign-in page translates by value. A new one needs its text there and
  its row in `dev/ARCHITECTURE.md`; until then the page shows it as `failed`.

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

- **Only `backend/app/services/paperless_client.py` does**, the token exchange of a single sign-on included. The one other server the
  gateway asks is the identity provider, in `oidc.py` (see "Single sign-on"). Paths are written out there; callers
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

A view has no field for a grouping, so `display` is kept in the user's settings, under `simple_paperless`, and so is
`default_view`, the id of the view that opens when the app starts
(`backend/app/services/view_displays.py`, pure; the shape is in `dev/ARCHITECTURE.md`). **`POST /api/ui_settings/`
replaces everything the user has set in Paperless-ngx**, without a merge, so a mistake here erases the theme, the
dashboard and the sidebar of somebody who only saved a view:

- **Never post settings that were not read immediately before, in the same call.** If the `GET` fails or `settings` is no
  object, raise and post nothing; never go on with `{}` (`test_nothing_is_written_when_the_settings_cannot_be_read`,
  `test_no_default_is_written_when_the_settings_cannot_be_read`).
  `_settings_if_readable` does fall back to `{}`: it is for the list alone.
- **One key is ours, everything else goes back as it came**, also what the server adds itself, as from its own web
  interface (`test_storing_a_look_changes_nothing_else_in_the_settings`,
  `test_storing_a_default_changes_nothing_else_in_the_settings`). A part of ours that has another shape is replaced
  (`test_a_part_of_ours_that_is_no_object_is_replaced`).
- **Only `store_view_display` and `store_default_view` write**, for an id that is in the list of views
  (`test_a_look_for_a_view_that_is_not_there`, `test_a_default_that_is_not_there`), or `None`, which clears the default.
  No route takes a key or a value of the settings.
- **Only a look takes out what is of views that are gone**, the default included, because its list of views shows which
  those are (`test_a_look_drops_a_default_that_is_gone`). `with_default` changes `default_view` and nothing else.
- **The default may be of a view that is gone**: the bootstrap passes it on unchecked, since a check would be one more
  request at every start, and the client has to cope (`test_the_default_view_of_the_user`). In the list, `is_default` is
  `true` or absent, never `false` (`test_only_the_default_is_marked`, `test_a_default_that_marks_nothing`).
- What is stored is built from the validated `ViewDisplay`, never from the request itself. The gateway bounds the form of
  the names and does not know them, so that a new column needs no change here (`test_a_look_that_is_refused`).
- **Reading is lenient, and the list never fails for it**: a part that is not valid is left out
  (`test_the_list_does_not_need_the_settings`, `test_view_displays.py`). The same holds for
  the sign-in and the bootstrap (`test_settings_of_another_shape_are_no_reason_not_to_start`).
- **Entries above the highest id that was listed stay.** The views are listed before the settings are read, and another
  device may save a view and its look in between; ids only grow. Do not swap the two: a view deleted
  in between would keep its entry, and the id has to be checked before anything else
  (`test_a_look_that_another_device_stores_meanwhile_stays`, `test_which_other_looks_stay`).
- A 403 is passed on as it is. The server wants `add_uisettings`, also for a change (`perms_map["POST"]` in its
  `documents/permissions.py`); do not check that name here. The sentence about viewing UI settings is for the sign-in
  (`test_an_account_that_may_not_store_settings`, `test_an_account_that_may_not_store_a_default`).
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
5. Try it against a real server of that version, and update the requirement in `docs/getting-started/requirements.md`
   and `README.md`.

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
only failures, and all ways to sign in share one count (`count_sign_in`). Run one worker: a second one has counters of its own. Behind a proxy that is not in
`FORWARDED_ALLOW_IPS`, everybody shares one bucket.

**A request that fails the CSRF check does not count**, because that check is a dependency of the whole router and runs first.
Otherwise a page of another site could keep its visitors from signing in (`test_a_forged_request_uses_up_no_attempt`).

**An IPv6 address counts as its /64 network** (`client_key` in `backend/app/core/rate_limit.py`). A client usually
has a whole one, and would get a fresh allowance with every address
(`test_login_is_rate_limited_per_ipv6_network`). An IPv4 address in IPv6 form (`::ffff:…`) counts as the IPv4
address, or all of them would share one count (`test_client_key`).

**A single sign-on counts twice**, when it begins and when it comes back, since both make the gateway ask other servers. The way
back counts only after its state has matched: any page can send a browser to that address, and could otherwise use up the
attempts of whoever looks at it (`test_start_counts_as_an_attempt_to_sign_in`,
`test_the_way_back_counts_as_an_attempt_to_sign_in`). `GET /auth/sso` does not count, since its answer is kept.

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
- **Its single sign-on follows django-allauth 65.21.1**, which Paperless-ngx pins, and was written from the source, not from what
  the gateway expects (`backend/fake_paperless/sso.py`, `test_fake_sso.py`). It is its own identity provider under
  `/__fake__/idp/`. The accounts and the switch for the groups are in `dev/ARCHITECTURE.md`.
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

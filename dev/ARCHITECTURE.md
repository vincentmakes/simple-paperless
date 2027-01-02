# Simple Paperless — architecture and gateway API

Simple Paperless is a web client for an existing [Paperless-ngx](https://docs.paperless-ngx.com/)
server. It never stores documents or metadata of its own. This file is the reference for its
configuration and API; the rules for changing it are in `CLAUDE.md` and `.claude/rules/gateway.md`.
The same client also runs inside an [app for iPhone, iPad and Mac](#the-app-for-iphone-ipad-and-mac), which has a gateway of its
own; that section says what differs there.

```text
Browser  (React 19, MUI 6, AG Grid Community, React Router, i18next, pdf.js, PWA)
   │  /api/v1/*   same origin, httpOnly session cookie
FastAPI gateway  (Python 3.12, httpx, no database)  — also serves the built SPA
   │  Authorization: Token <the signed-in user's own token>
Paperless-ngx  (PAPERLESS_URL, fixed in server configuration; REST API version 9)
```

## Deliberately not here

- *No database.* The session is in a cookie, view preferences in the browser, everything else in
  Paperless-ngx, the grouping and columns of a saved view and the choice of the one
  to start with included (in the user's settings there).
- *No service account.* Every upstream call is made with the token of the signed-in user, so
  Paperless-ngx decides what they may see and do.
- *No generic proxy.* Each endpoint below is a typed route; unknown parameters go nowhere.
- *No offline copy of documents.* The service worker stores the app shell only and never touches
  `/api/`.
- *No editing of matching rules.* `match`, `matching_algorithm`, `is_insensitive` and `owner` of tags,
  correspondents, document types and storage paths are neither shown nor sent, so an edit here leaves
  them as they are.
- *No preview of storage path templates.* Paperless-ngx can render a template for a document
  (`/api/storage_paths/test/`); the gateway does not offer it. A wrong template is refused on saving.
- *No other settings of saved views.* Showing a view on the dashboard or in the sidebar of Paperless-ngx,
  its icon, its columns, display mode and page size, its owner and with whom it is shared are neither
  returned nor changed.

## Configuration (environment variables)

An empty value means the default. A wrong one stops the gateway at start with a message that names it.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PAPERLESS_URL` | — (required) | Base URL the gateway uses to reach Paperless-ngx. A path prefix is kept. Never taken from a request. |
| `PAPERLESS_PUBLIC_URL` | `PAPERLESS_URL` | Base URL the *browser* uses for "Open in Paperless" links (differs when the gateway reaches Paperless over an internal network name). |
| `SECRET_KEY` | — (required, ≥ 32 chars) | Derives the key that encrypts the session cookie. Random, not a phrase, since a captured cookie can be attacked offline: `openssl rand -base64 48`. Changing it signs everybody out. |
| `ENVIRONMENT` | `production` | `development` serves API docs at `/api/docs` and implies `SESSION_COOKIE_SECURE=false`. For work on the app only. |
| `SESSION_COOKIE_SECURE` | `true` | `false` drops the cookie's `Secure` flag, HSTS and `Cross-Origin-Opener-Policy`, so that the app works at a plain `http://` address. Only for a network you trust: anyone who can observe the traffic can read the password at sign-in and take over the session. |
| `SESSION_MAX_AGE_DAYS` | `30` | Lifetime of a session cookie, 1–3650. |
| `MAX_UPLOAD_MB` | `100` | Largest file the gateway forwards. A reverse proxy in front needs the same limit. |
| `MAX_DOCUMENTS` | `10000` | Up to this many documents, the list is loaded whole and sorted and grouped in the browser. A longer list loads while scrolling and is sorted by Paperless-ngx; grouped, it covers the first this-many. |
| `ALLOWED_ORIGINS` | empty | Extra origins accepted by the CSRF origin check (comma-separated). The request's own host is always accepted, so this is needed only when a proxy changes `Host` without sending `X-Forwarded-Host`. |
| `LOGIN_RATE_LIMIT` | `10/minute` | Per-client limit on sign-in attempts. A single sign-on counts twice: when it begins and when it comes back. |
| `PAPERLESS_TIMEOUT_SECONDS` | `30` | Upstream request timeout, for the identity provider too. |
| `PAPERLESS_CA_BUNDLE` | empty | Path to a CA bundle for a Paperless-ngx server with a private certificate. For this server it replaces the public CAs; for the identity provider it is added to them. |
| `RESCAN_TAG` | empty | Name of the tag that the button *Analyse again* gives to a document, for an AI tool that reacts to it. At most 128 characters. Empty: no such button. The gateway only hands the name out, it does not check it and never talks to the AI tool. |
| `SSO_PROVIDER_ID` | empty | Id of the OpenID Connect provider, as Paperless-ngx has it; letters, digits, `.`, `_`, `-`, at most 64. Empty: no single sign-on. See [Single sign-on](#single-sign-on). |
| `SSO_CLIENT_SECRET` | empty | Secret of the client that Paperless-ngx has at the identity provider. Empty for a public client. Refused without `SSO_PROVIDER_ID`. |
| `SSO_TOKEN_AUTH_METHOD` | empty | `client_secret_basic` or `client_secret_post`: how the secret goes to the token endpoint. Empty: by the rule of Paperless-ngx, see [Single sign-on](#single-sign-on). For a provider with `token_auth_method` in `PAPERLESS_SOCIALACCOUNT_PROVIDERS`, the same value. Refused without `SSO_PROVIDER_ID`, without effect when there is no secret. |
| `SSO_SCOPE` | `openid profile email` | Scopes asked of the identity provider, separated by spaces, at most 256 characters. Needs `openid`. If Paperless-ngx syncs groups, it has to be the scopes that Paperless-ngx asks for. |
| `STATIC_DIR` | `/app/static` | Where the built SPA lives; when the directory is absent the gateway serves the API only. |

Three more variables are read by the tools around the gateway, not by its own settings:

| Variable | Default | Read by | Meaning |
| --- | --- | --- | --- |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1` | uvicorn | Addresses or networks of the reverse proxy whose `X-Forwarded-For` is believed. It decides which address the sign-in rate limit counts. Never an address from which the port can also be reached directly, and so never `*` unless the proxy is the only way in. |
| `PORT` | `8989` | Docker Compose | Port on the host. In the container it is always 8000. |
| `BIND_ADDRESS` | empty | Docker Compose | Address of the host on which `PORT` is open. Empty means every interface, IPv6 included. `127.0.0.1` keeps clients from going past a reverse proxy or sign-on on the same host. |

Requests to Paperless-ngx and to the identity provider ignore proxy variables such as `HTTPS_PROXY`, follow no redirects, and
neither store nor send cookies: one connection pool serves all users.

## Session

- `POST /auth/login` exchanges credentials for the user's Paperless API token. The token, the
  username and an issued-at stamp are Fernet-encrypted into the cookie **`__Host-sp_session`**
  (`HttpOnly; Secure; SameSite=Strict; Path=/`). Scripts in the browser never see the token. Browsers
  accept the `__Host-` prefix only from this very host over https, so that another subdomain cannot
  plant a session. With `SESSION_COOKIE_SECURE=false` there is no `Secure`, which the prefix needs, and
  the cookie is called `sp_session`.
- A browser drops a `Secure` cookie that arrives over plain http without a word, and the gateway
  cannot tell plain http from a TLS proxy that does not announce itself. So the client asks for
  `GET /bootstrap` after each sign-in and shows the app only if that works; if there is no session, it
  explains why.
- A cookie older than `SESSION_MAX_AGE_DAYS`, or one that does not decrypt, is no session (401).
- Any `not_authenticated` answer to a request with the cookie deletes it. Wherever the cookie is
  deleted, `Clear-Site-Data: "cache"` also empties the browser's HTTP cache of thumbnails and files.
  Browsers obey it on https and localhost only.
- Sign-out deletes the cookie. The Paperless token itself is not revoked, because the user's other
  clients share it.
- **CSRF**: every `POST` / `PATCH` / `PUT` / `DELETE` must carry `X-Requested-With: SimplePaperless`
  and, when the browser sends an `Origin`, it must be the app's own or in `ALLOWED_ORIGINS`.
  Otherwise 403 `csrf_failed`. The app's own origin is `X-Forwarded-Host` or `Host`, with the scheme
  from `X-Forwarded-Proto` or the request. These headers are believed from any peer for this check
  only, since a page of another site cannot set them. An `https` origin is always accepted for the own
  host, since a TLS proxy may not announce itself. Such a proxy makes the request look like `http`, and
  then `http://` of the same host is accepted too; only a request known to be `https` refuses it. That is
  safe because the custom header is a barrier of its own: no page of another origin can send it without
  a CORS preflight, which the gateway never answers.
- **Rate limit**: `LOGIN_RATE_LIMIT` counts every sign-in attempt per client address, in the memory of
  the one process. An IPv6 address counts as its /64 network, since a client usually has all of its addresses.
  Behind a proxy that is not in `FORWARDED_ALLOW_IPS`, all users share one count.

## Single sign-on

With `SSO_PROVIDER_ID`, people sign in through the identity provider (IdP) that Paperless-ngx uses. The session of
Paperless-ngx is a cookie on its own origin and cannot be shared, so the gateway runs the OpenID Connect code flow
itself, **with the same client**, and swaps the ID token at Paperless-ngx for the user's own API token (headless API
of django-allauth). From then on it is the session described above. The redirect URI to register at the IdP is
`https://<this app>/api/v1/auth/sso/callback`.

```text
POST /auth/sso/start      Paperless-ngx: which client, which discovery document   → IdP: discovery
                          → { url }, and state, nonce and PKCE verifier in the state cookie
browser → IdP →           GET /auth/sso/callback?code&state
                          IdP: code → ID token; userinfo, for its groups only
                          Paperless-ngx: ID token → API token; ends the session it opened for that
                          → 303 /login?sso=done, and the session cookie
```

- **State cookie** `__Host-sp_sso` (`sp_sso` without `Secure`): encrypted with a key of its own, `HttpOnly`,
  `Path=/`, 10 minutes, checked on the server. `SameSite=Lax`, because the way back is a navigation from another site,
  which a `Strict` cookie does not go along with. One browser has one attempt at a time. When it comes back, the callback deletes
  the cookie whatever comes of it, and also one that is too old or not readable. A return with another `state` or none
  leaves the cookie, since the attempt it belongs to may still come back.
- **The redirect URI** is made from the `Origin` of the start request, which the CSRF check has accepted. No forwarded
  header is read for it. An origin in `ALLOWED_ORIGINS` gets a redirect URI of its own.
- **The IdP's answers** are refused above 256 KiB, when they are compressed, and when a discovery document read over https
  names an endpoint without it. Such a provider usually does not know of the proxy in front of it.
- **The client secret** goes to the token endpoint only, in the way in which Paperless-ngx (django-allauth) sends it, since
  a provider may accept only one from a client: by HTTP Basic if discovery offers `client_secret_basic` and not
  `client_secret_post`, otherwise in the body. `SSO_TOKEN_AUTH_METHOD` overrides that. Basic credentials are not form-encoded.
- **The ID token** is verified by Paperless-ngx (signature, issuer, audience, one use). The gateway compares the nonce,
  which Paperless-ngx does not.
- **Groups**: here Paperless-ngx sees the ID token only, while in a sign-in of its own it takes the groups from userinfo
  first. With `PAPERLESS_SOCIAL_ACCOUNT_SYNC_GROUPS`, other groups in the ID token would be taken from or given to the
  user. So the gateway asks userinfo, and refuses if there are `groups` and they are not the same as in the ID token.
  The order does not matter. If userinfo names none or cannot be read, the sign-in goes on.
  **It cannot notice a scope that `SSO_SCOPE` lacks**: then neither of the two names groups, and Paperless-ngx takes all of them
  from the user.
- **A new account**, with `PAPERLESS_SOCIAL_AUTO_SIGNUP`, is made from the claims of the ID token alone, while a sign-in of
  Paperless-ngx's own prefers userinfo. Without `preferred_username` and `email` in the ID token it gets a made-up user name
  and no e-mail address.
- **The provider** that Paperless-ngx names is kept in memory for 5 minutes, "none" and an error for 30 seconds.

| `sso` | When |
| --- | --- |
| `done` | Signed in. |
| `cancelled` | The IdP reports `access_denied`. |
| `expired` | The state cookie is missing, older than 10 minutes or not readable, or belongs to another attempt. |
| `no_account` | Paperless-ngx has no account for this person and would have them sign up, or does not allow that. |
| `code_needed` | Paperless-ngx wants its own one-time code. It does for every account that has one, whatever the IdP has checked. |
| `misconfigured` | The IdP names different groups in userinfo and in the ID token. The log says what to do. |
| `failed` | Anything else. The log has the reason, never a code, a token or the IdP's text. |

## Content Security Policy

Sent with every response except files (which get `sandbox`) and the API docs in development:

| Directive | Value | Why more than nothing |
| --- | --- | --- |
| `default-src`, `script-src`, `connect-src`, `font-src`, `worker-src`, `base-uri`, `form-action` | `'self'` | The app and its files, pdf.js's worker included |
| `style-src` | `'self' 'unsafe-inline'` | MUI and AG Grid inject styles |
| `img-src` | `'self' data:` | Icons in AG Grid's styles; a check pdf.js makes with a tiny SVG |
| `object-src`, `frame-ancestors` | `'none'` | — |

Every end-to-end test fails when the browser reports a violation.

Two more headers keep pages of other origins away, a sibling subdomain included. They are on every response, files too,
except as noted:

- `Cross-Origin-Resource-Policy: same-origin`: no other page can embed a response. A sibling subdomain is the same
  site, so `SameSite=Strict` does send the cookie from there, and an `<img>` with a thumbnail would tell whether a
  document exists.
- `Cross-Origin-Opener-Policy: same-origin`: a page that opened the app has no handle on its window. Not sent
  with `SESSION_COOKIE_SECURE=false`: over plain http browsers ignore it and report an error on every page.

## Errors

Every error body is

```json
{ "detail": { "code": "machine_readable_code", "message": "English sentence", "fields": { "name": ["…"] } } }
```

`fields` appears only on `validation_error`, and `params` only on `paperless_too_old`: the values that the
translated sentence has room for. The frontend translates by `code` and falls back to `message`.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `validation_error` | Paperless-ngx refused the input (its field errors are in `fields`). |
| 401 | `not_authenticated` | No session, expired session, or Paperless-ngx no longer accepts the token. |
| 401 | `invalid_credentials` | Wrong username / password / token at sign-in. |
| 401 | `mfa_required` | The account needs a one-time code and none (or a wrong one) was sent. |
| 403 | `csrf_failed` | Missing custom header or foreign origin on an unsafe method. |
| 403 | `permission_denied` | Paperless-ngx refused the action for this user. |
| 404 | `not_found` | The object does not exist (or the user may not see it). |
| 405 | `method_not_allowed` | The path exists, but not with this method. |
| 413 | `file_too_large` | Upload above `MAX_UPLOAD_MB`, or a JSON body above 1 MiB. |
| 422 | `invalid_request` | The request does not match the gateway's own schema. |
| 429 | `rate_limited` | Too many sign-in attempts, or too many files at once (see [Documents](#documents)). |
| 500 | `internal_error` | An error in the gateway itself. |
| 502 | `paperless_unreachable` | The Paperless-ngx server did not answer. |
| 502 | `paperless_error` | The Paperless-ngx server answered with an unexpected error, a redirect, or does not support the API version. |
| 502 | `paperless_too_old` | The Paperless-ngx server says that it is older than 3.5. `params` has `required` and `version`. |
| 502 | `sso_unavailable` | Single sign-on is switched on, but Paperless-ngx does not list the provider, or the identity provider could not be asked. |

The web client adds codes of its own, for answers that are not the gateway's (`frontend/src/api/client.ts`):

| `code` | When |
| --- | --- |
| `network_error` | No answer. |
| `sign_on_required` | A sign-on in front of the app answered: with a redirect, or with an HTML page in place of JSON. Not recognised for uploads, which use `XMLHttpRequest`. |
| `http_error` | Any other answer without the error body above. |

## Gateway API — `/api/v1`

All ids are integers. Dates are `YYYY-MM-DD`; timestamps are ISO 8601 in UTC and end in
`Z`. Everything except `/auth/login`, `/auth/logout`, `/auth/sso`, `/auth/sso/…` and `GET /health` needs a session. An
unknown field in a request body is refused with 422.

### Auth and bootstrap

`POST /auth/login` — body is **either** `{ "username", "password", "code"? }` **or** `{ "token" }`.
200 → the `Bootstrap` object below, and sets the cookie.

`POST /auth/logout` → 204, clears the cookie and the browser's HTTP cache.

`GET /auth/sso` → 200 `{ "provider": { "name": "…" } | null }`. `null` when single sign-on is off, Paperless-ngx does not
offer the provider, or it does not answer. Never an error for one of these.

`POST /auth/sso/start` with `{ "next"?: "/documents/41" }` → 200 `{ "url": "https://idp.example.com/…" }`, where the browser
has to go, and sets the state cookie. `next` is a path of the app to return to; one that is not, or that has more than 1024
characters, is left out. 404 `not_found` when single sign-on is off, 422 without an `Origin`. 502 `sso_unavailable` when
Paperless-ngx does not offer the provider or the IdP cannot be asked, `paperless_unreachable` or `paperless_error` when
Paperless-ngx itself fails.

`GET /auth/sso/callback` → always 303 to `/login?sso=<result>`, with `&next=<path>` if there is one, never JSON. For the
browser on its way back from the IdP, not for the client. The results are in [Single sign-on](#single-sign-on).

`GET /bootstrap` → 200

```json
{
  "version": "0.1.0",
  "user": { "id": 3, "username": "alex", "display_name": "Alex Doe", "is_superuser": false },
  "permissions": ["view_document", "add_document", "change_document", "delete_document",
                  "view_tag", "add_tag", "change_tag", "delete_tag",
                  "view_correspondent", "add_correspondent", "change_correspondent", "delete_correspondent",
                  "view_documenttype", "add_documenttype", "change_documenttype", "delete_documenttype",
                  "view_storagepath", "add_storagepath", "change_storagepath", "delete_storagepath",
                  "view_savedview", "add_savedview", "change_savedview", "delete_savedview"],
  "paperless": { "url": "https://paperless.example.com", "host": "paperless.example.com", "version": "3.6.3" },
  "limits": { "max_upload_mb": 100, "max_documents": 10000 },
  "rescan_tag": "ai-process",
  "default_view": 3
}
```

`rescan_tag` is `RESCAN_TAG`, empty when it is not set. The client looks for a tag of this name, first as it is written and
then in any case, and offers nothing if this user sees none.

`default_view` is the id of the saved view that this user opens the app with, `null` when there is none. It is not
checked against the views, which would take one more request: it may be of a view that is gone, and the client then
shows all documents. See [Saved views](#saved-views).

`permissions` is filtered to the four actions on `document`, `tag`, `correspondent`, `documenttype`,
`storagepath` and `savedview`; a superuser gets all twenty-four. `paperless.version` is `null` when unknown.

**The server has to be Paperless-ngx 3.5 or later** (`MIN_SERVER_VERSION` in `paperless_client.py`). Sign-in and
`/bootstrap` read the version it reports, in its UI settings or else in the header `X-Version`, and answer an
older one with `paperless_too_old`. No session is made then; one from before stays, and the client offers to sign
out. A version that is missing or cannot be read is let through, because a proxy may hide it.

`GET /health` → `{ "status": "ok", "version": "0.1.0" }` (no session, does not call Paperless-ngx).

### Documents

`GET /documents`

| Query parameter | Type | Meaning |
| --- | --- | --- |
| `page` | int ≥ 1, default 1 | |
| `page_size` | int 1–500, default 250 | |
| `ordering` | one of `created`, `added`, `modified`, `title`, `archive_serial_number`, `correspondent__name`, `document_type__name`, `page_count`, each optionally prefixed `-` | See below. |
| `query` | string ≤ 500 | Full-text search. |
| `tags_all`, `tags_any`, `tags_none` | comma-separated ids | Has every / at least one / none of these tags. |
| `untagged` | bool | Only documents without any tag. |
| `correspondents`, `document_types`, `storage_paths` | comma-separated ids | Is one of. |
| `storage_paths_none` | comma-separated ids | Is none of. Documents without a storage path are included. |
| `no_correspondent`, `no_document_type`, `no_storage_path` | bool | Only documents where it is not set. |
| `created_from`, `created_to`, `added_from`, `added_to` | date | Inclusive range. |
| `inbox` | bool | Only documents carrying an inbox tag. |

**Order.** Without `query` the default is `-created`, and the gateway appends `,-id`, so that documents
with the same date keep their place from page to page. With `query` the order is passed on as asked;
without `ordering` the result comes by relevance. Paperless-ngx cannot sort by storage path.
The client sends `ordering` for a list that is not grouped, which matters when it is longer than `MAX_DOCUMENTS`.

200 →

```json
{
  "count": 312, "page": 1, "page_size": 250, "has_next": true,
  "results": [
    {
      "id": 41, "title": "Electricity bill March",
      "correspondent": 7, "document_type": 2, "storage_path": 4, "tags": [1, 5],
      "created": "2026-03-04", "added": "2026-03-06T09:12:44Z", "modified": "2026-03-06T09:13:02Z",
      "archive_serial_number": null, "original_file_name": "scan_0041.pdf",
      "archived_file_name": "2026-03-04 Electricity bill March.pdf",
      "page_count": 2, "mime_type": "application/pdf",
      "file_version": 41, "owner": 3, "user_can_change": true
    }
  ]
}
```

`page_count` and `mime_type` are `null` when the server does not report them. `mime_type` is that of the
original; when `archived_file_name` is set, the preview is the archived PDF whatever the original is.

`file_version` is the id of the newest version of the document, whose file is the one that is served. It is the
document's own id until there is another version, changes with the file and not with an edit, and is `null` when the server
does not report versions. `owner` is the id of a user, or `null` for a document that belongs to nobody.

`storage_path` is `null` or an id. **It can be the id of a storage path that `GET /storage-paths` does not
list**: Paperless-ngx names it on the document even if the user may not see the storage path itself.

`GET /documents/counts` → 200, how many documents of the whole archive have each tag, correspondent, document
type and storage path. No parameters; any that are sent go nowhere.

```json
{ "tags": { "1": 0, "5": 42 }, "correspondents": { "7": 18 },
  "document_types": { "2": 77 }, "storage_paths": { "4": 60 } }
```

The keys are ids, as strings because JSON has no other keys. Every item of the server is there, 0 included, also one
the user may not see; only documents that the user may see are counted. **These numbers can be lower than `document_count`
in the lists of these items**: Paperless-ngx counts old versions of documents there, which `GET /documents` never
shows. They come from the `selection_data` of its documents list (3.5 and later), and an answer without that is a
502 `paperless_error`. The client shows them in place of `document_count`.

`GET /documents/{id}` → the row above plus
`{ "content": "extracted text…",
"notes": [ { "id": 1, "note": "…", "created": "…", "user": "alex" | null } ] }`.

`PATCH /documents/{id}` — any subset of
`{ "title", "correspondent": int | null, "document_type": int | null, "storage_path": int | null,
"tags": int[], "created": date, "archive_serial_number": int | null, "remove_inbox_tags": bool }` → the
detail object. `"remove_inbox_tags": true` makes Paperless-ngx take off every inbox tag, with the tags below it,
from `tags` if they are sent too and otherwise from those the document has. An inbox tag that the same request
adds stays, and so does one above a tag that it adds. Only `true` and `false` are accepted; `false` changes nothing.

`DELETE /documents/{id}` → 204 (Paperless-ngx moves it to its trash).

`POST /documents/bulk-edit` → 200 `{ "task_id": "uuid" | null }`

```json
{ "documents": [41, 42], "action": "modify_tags", "add_tags": [5], "remove_tags": [1] }
{ "documents": [41, 42], "action": "set_correspondent", "correspondent": 7 }
{ "documents": [41, 42], "action": "set_document_type", "document_type": null }
{ "documents": [41, 42], "action": "set_storage_path", "storage_path": 4 }
{ "documents": [41, 42], "action": "delete" }
```

`documents` holds 1–1000 ids. `null` clears the correspondent / type / storage path.

With `"task_id": null` the change is done. Paperless-ngx from 3.5 on queues every bulk edit instead, and
`task_id` is then the task to follow with `GET /tasks/{task_id}`: until it is finished, the documents still
show their old values. Wrong input and missing permissions are reported at once in both cases.

`POST /documents/{id}/rotate` with `{ "degrees": 90 | 180 | 270 }` → 200 `{ "task_id": "uuid" | null }`. Turns all pages
clockwise, on top of how they stand, and for everybody: Paperless-ngx makes a new version of the document and keeps the
old file.

- **When the task has succeeded, the file is not turned yet.** This task only queues another one, of which nothing is said.
  The turned file is there once `file_version` of the document has changed.
- Only a PDF is turned (`mime_type`). For any other type, also one with an archived PDF, the task succeeds and nothing changes.
- Paperless-ngx allows it to the owner of the document and to superusers, or to anyone who may change it if it has no owner; 403
  `permission_denied` otherwise, also with `user_can_change`.
- An unknown document is a 400 `validation_error` here, as in a bulk edit.

`GET /documents/{id}/thumb` → the thumbnail image.
`GET /documents/{id}/preview` → the archived PDF (or the original when there is none), `inline`.
`GET /documents/{id}/download?original=false` → `attachment` with the file name.

All three take `v`, the `file_version` of the document. It is there for the browser's cache alone, which then keeps each
version under an address of its own. It has to be an id, chooses no version and does not go upstream.

File responses are streamed and carry `X-Content-Type-Options: nosniff` and
`Content-Security-Policy: sandbox`. Anything that is not a PDF or a raster image is sent as
`application/octet-stream` and `attachment`. `Range`, `If-Range` and `If-None-Match` are supported.

At most 60 files are sent at once, and 16 per user, out of 100 connections to Paperless-ngx for all users. A request
above that waits for up to `PAPERLESS_TIMEOUT_SECONDS` and is then a 429 `rate_limited`. A browser that takes nothing
of a file for 60 seconds is disconnected. These numbers are not configurable.

| Response | `Cache-Control` |
| --- | --- |
| Thumbnail | `private`, 24 hours; `Vary: Cookie` |
| Preview, download | `private`, 5 minutes; `Vary: Cookie` |
| Everything else under `/api` | `no-store` |
| `index.html`, `manifest.webmanifest` | `no-cache` |
| `sw.js` | `no-store` |
| `/assets/*` | 1 year, `immutable` (names carry a hash or version) |
| Other static files | 1 hour |

### Upload

`POST /documents/upload` — `multipart/form-data`: `file` (required), `title`, `created` (date),
`correspondent`, `document_type`, `storage_path`, `tags` (repeatable). 202 → `{ "task_id": "uuid" }`.

`GET /tasks/{task_id}` → 200

```json
{ "task_id": "uuid", "status": "pending" | "started" | "success" | "failure",
  "message": "…" | null, "document_id": 57 | null, "file_name": "scan.pdf" | null }
```

404 `not_found` while Paperless-ngx does not know the task yet (the client keeps polling). For the task of
a bulk edit, `document_id` and `file_name` are `null`. Reading tasks needs a permission of its own in
Paperless-ngx (`view_paperlesstask`); without it the answer is 403 although the work goes on.

### Tags, correspondents, document types, storage paths

`GET /tags`, `GET /correspondents`, `GET /document-types`, `GET /storage-paths` → `{ "results": [ … ] }` — the **whole**
list (the gateway follows the upstream pagination), sorted by name.

```json
Tag           { "id": 1, "name": "Invoice", "color": "#a6cee3", "text_color": "#000000",
                "is_inbox_tag": false, "parent": 15 | null, "document_count": 42, "user_can_change": true }
Correspondent { "id": 7, "name": "City Power", "document_count": 18,
                "last_correspondence": "2026-03-04" | null, "user_can_change": true }
DocumentType  { "id": 2, "name": "Bill", "document_count": 77, "user_can_change": true }
StoragePath   { "id": 4, "name": "Home/Utilities", "path": "home/{{ created_year }}/{{ title }}",
                "document_count": 60, "user_can_change": true }
```

`color` and `text_color` are always hex colours; anything else from Paperless-ngx becomes the default.

`POST` (201) and `PATCH /{id}` (200) take `{ "name" }` — plus `"color"` (`#rrggbb`) and
`"is_inbox_tag"` and `"parent"` (an id or `null`) for a tag — and return the object. `DELETE /{id}` → 204.

`document_count` is the number of Paperless-ngx, which includes old versions of documents; see `GET /documents/counts`.

`last_correspondence` is the date of the newest document of that correspondent.

**Nested tags.** A tag can have a `parent`, up to five levels deep. The list stays
flat: every tag is in it once, whatever its level.

- In a `PATCH`, `"parent": null` takes the tag out of its parent; without the field, the parent stays.
- **`parent` can be the id of a tag that `GET /tags` does not list**, when the user may not see that one.
- A refused parent is a 400 `validation_error` with `fields.parent`: the tag itself, a tag below it, more than
  five levels (what is below the tag counts), or one that does not exist. The text comes from the server.
- **Paperless-ngx keeps the documents in step**, so the answer to a change can hold other tags than were sent:

  | Change | What the server does |
  | --- | --- |
  | A tag is added to a document, one by one, in bulk or by upload | Adds all tags above it |
  | A tag is taken from a document | Takes all tags below it as well |
  | `PATCH /documents/{id}` replaces a parent with a tag below it | The document gets both |
  | One bulk edit removes and adds | Removes first, then adds |
  | A tag gets a parent | All its documents get the tags above it |
  | A tag loses its parent, or changes it | The documents keep the tags of the old one |

  The client shows the first two at once, before the answer is there (`change` in `frontend/src/lib/tagTree.ts`).
- `document_count` counts the documents that carry the tag, and so covers those of the tags below it.
- **`DELETE` also deletes every tag below.** That needs the permission for each of them, otherwise it is
  a 403 `permission_denied` and nothing is deleted.

**Storage paths.** Creating one takes `{ "name", "path" }`, both required; changing one takes either or
both. `path` is a template of Paperless-ngx, 1–4000 characters here, and only Paperless-ngx knows whether it
is valid: a refused one is a 400 `validation_error` with `fields.path`, whose text is in the server's
language. The answer holds the template as it was stored, which can differ from the one sent (`{title}`
becomes `{{ title }}`). The list is flat on the server; folders are the client's reading of a `/` in the
name. Deleting a storage path leaves its documents without one, and Paperless-ngx moves their files in the
background, as it does when the template changes.

### Saved views

Views are kept in Paperless-ngx and are the same ones its own web interface shows.

| Route | Body | Answer |
| --- | --- | --- |
| `GET /saved-views` | | 200 `{ "results": SavedView[] }`, all of them, in the order of the server (by name) |
| `POST /saved-views` | `{ "name", "filters", "ordering"? }` | 201 `SavedView`; private to the user |
| `PATCH /saved-views/{id}` | any of `name`, `filters`, `ordering` | 200 `SavedView` |
| `PUT /saved-views/{id}/display` | `ViewDisplay` | 200 `ViewDisplay` |
| `PUT /saved-views/default` | `{ "view": 3 }`, or `null` for none | 200, the same |
| `DELETE /saved-views/{id}` | | 204 |

```json
SavedView { "id": 2, "name": "Invoices this year",
            "filters": { "document_types": [1], "created_from": "2026-01-01" },
            "ordering": "-created" | null, "unsupported": 0, "owner": 1 | null, "user_can_change": true,
            "display": ViewDisplay, "is_default": true }
ViewDisplay { "group_by": "storage_path" | null, "storage_path_folders": true, "nested_tags": false,
              "column_order": ["file_type", "title"], "hidden_columns": ["added"] }
```

- `filters` has the filters of `GET /documents` under the same names and with the same limits, ids as JSON
  lists: `query`, `tags_all`, `tags_any`, `tags_none`, `untagged`, `correspondents`, `document_types`,
  `storage_paths`, `no_correspondent`, `no_document_type`, `no_storage_path`, `created_from`, `created_to`,
  `added_from`, `added_to`, `inbox`. Not `storage_paths_none`. An answer contains only what is set. In a
  request, `false`, an empty list and an empty text mean "not set"; `null` is refused.
- In a `PATCH`, `filters` replaces all filters at once: what is missing in it is removed.
- `ordering` takes the values of `GET /documents`. In an answer, `null` means the default order of the server,
  or one that is not offered here (relevance, a custom field, …). In a `POST`, `null` is stored as `-created`,
  in a `PATCH` it leaves the order as it is.
- `unsupported` is how many rules of the view have no filter here. With more than 0 the list shows more
  documents than the view does in Paperless-ngx. These rules survive every change made here.
- `owner` is a user id. A view of somebody else is one they shared; `null` is a view for everybody. Servers
  up to 2.20 list only the user's own views.

**The look of a view** (`display`) is how the list is grouped and which columns it has while the view is open. A saved
view of Paperless-ngx has no field for that, so it is kept in the settings of the signed-in user (`/api/ui_settings/`),
under a key of this app:

```json
"simple_paperless": { "views": { "2": { "group_by": "storage_path", "storage_path_folders": true, "…": "…" } },
                      "default_view": 3 }
```

- It belongs to the user, not to the view: a view that is shared looks different for each of them.
- Only `GET /saved-views` returns it. The field is **absent, never `null`**, when nothing is stored or nothing of it can
  be read, when the settings cannot be read (the list does not fail for that), and in the answers to `POST` and
  `PATCH`. A part that is not valid is left out, so any part can be missing here. `"group_by": null` means "not grouped".
- In a `PUT`, every field is required. A name matches `^[a-z][a-z0-9_]{0,31}$`, and a list has at most 40, each once.
  The gateway does not know the names of columns and groupings; the client checks what it gets.
- Paperless-ngx replaces all settings of a user at once. For a `PUT` the gateway lists the views (404 `not_found` for one
  that is not there), reads the settings, and posts them back whole with this one entry changed and those of views that
  are gone taken out. If the settings cannot be read, nothing is written: 502 `paperless_error`.
  An entry with an id above all listed ones stays: another device may just have saved that view.
- An account without the permission `add_uisettings` in Paperless-ngx gets a 403 `permission_denied`.

**The default view** (`default_view` above) is the one that opens when the app starts. There is at most one, and it
belongs to the user as well: each user of a shared view chooses for themselves, and it is the same on every device.

- Only `GET /saved-views` and the bootstrap return it. In the list the view has `"is_default": true`; for every other
  view, and in the answers to `POST` and `PATCH`, the field is **absent, never `false` or `null`**.
- Only `PUT /saved-views/default` sets it, in the same way and with the same errors as a look: 404 `not_found` for a view
  that is not in the list, and nothing is written if the settings cannot be read. `view` is required; `null` takes the
  entry out, without asking for the views.
- One that is no valid id counts as none. One whose view is gone marks nothing in the list. The next `PUT` of a look
  takes either out, and the next default replaces it.

A taken name is a 400 `validation_error` with `fields.name`, on servers from 3.0 on; before, two views can
have the same name. Two errors come from the gateway itself, before anything is saved:
`fields.query` when the search has more than 255 characters, which is all a rule can hold (above 500 it is
a 422, as in the document list), and `fields.inbox` as described below.

**Rules.** Paperless-ngx stores a view's filters as rules, `{ "rule_type": 6, "value": "3" }`. The translation
is in `backend/app/services/view_rules.py`:

| Filter | Written as | Also read from |
| --- | --- | --- |
| `tags_all`, `tags_any`, `tags_none` | 6, 22, 17, one rule per id | several ids in one value, with commas |
| `correspondents`, `document_types`, `storage_paths` | 26, 28, 30, one rule per id | the same; 3, 4, 25 with an id |
| `no_correspondent`, `no_document_type`, `no_storage_path` | 3, 4, 25 with `null` | the same with an empty value |
| `untagged` | 7 with `"false"` | 7 with `"0"` |
| `created_from`, `created_to` | 44, 43 | 9, 8: exclusive, so one day later or earlier |
| `added_from`, `added_to` | 46, 45 | 14, 13: the same |
| `query` | 20 | |
| `inbox` | 22, one rule per inbox tag | 5 with `"true"` |

- All of these are exact except **`inbox`**. It is saved as "any of the inbox tags" that exist at that moment,
  comes back as `tags_any`, and does not follow when the inbox tags change. It cannot be saved together with
  `tags_any`, which uses the same rule, nor when there is no inbox tag.
- **Everything else is carried**: other rule types, unknown ones, values that cannot be read, "is set, whatever
  it is" (3, 4, 25 with `"-1"`), and 3, 4 or 25 with an id next to a list of the same kind, where both have to
  hold. Such a rule counts in `unsupported` and is written back unchanged.
- **Of a type that takes one value, only the last rule counts**, as in the web interface of Paperless-ngx.
  Earlier ones have no effect; they are not counted and disappear when the filters are next saved.

## Web client

### Addresses

| Path | Page |
| --- | --- |
| `/documents` | Document list |
| `/documents/{id}` | A document, over the list; keeps the list's query string |
| `/manage/tags`, `/manage/correspondents`, `/manage/document-types`, `/manage/storage-paths` | Manage |
| `/settings` | Settings |
| `/login?next=…` | Sign-in; `next` accepts a path inside the app only. `sso=…` says how a [single sign-on](#single-sign-on) ended |
| `/sign-on?to=…` | Way back from a sign-on in front of the app; goes on to `to`, a path inside the app only |

The installed app answers `/` and these addresses from its store (`frontend/src/pwa/appAddresses.ts`), except
`/sign-on`. That one and every address not listed here go to the network, where a sign-on in front of the app can see
them.

The document list keeps its search and filters in the query string, under the names of the gateway's
parameters: `query`, `tags_all`, `tags_any`, `tags_none`, `untagged`, `correspondents`,
`document_types`, `storage_paths`, `no_correspondent`, `no_document_type`, `no_storage_path`,
`created_from`, `created_to`, `added_from`, `added_to`, `inbox`. A value that is not valid is ignored. The
gateway's `storage_paths_none` has no control in the client, so the address does not take it. Grouping,
sorting and columns are not in the address; they are preferences, stored in the browser under
`simplepaperless.documents`, as are the tab of the sidebar and whether the details in the preview are folded.
`simplepaperless.update` holds the version that was running when *Reload* was last pressed in the message about a new one.

`added_days` is the one filter that is no parameter of the gateway: `1`, `7` or `30`, for "added in the last so many
days". It never goes to the gateway. With every request for a page the client puts `added_from` in its place, that many
days before today by the browser's date, so the address means the same tomorrow. Beside it, `added_from` and
`added_to` are ignored. A saved view cannot hold it, and saving one is refused by the client while it is set.

`view` holds the id of the open saved view, after the filters: `?tags_any=2&view=3`. It never goes to the gateway.
The filters beside it are what the list shows; the view is what they are compared with. An id that is not in the list
of views is taken out of the address, and the filters stay.

### Saved views

The document list has a sidebar with the tabs Filters, Columns and Views; on a phone, the filter sheet has Filters and
Views. The parts are in `frontend/src/features/documents/views/`.

| What | Where it is kept |
| --- | --- |
| Name, search, filters, order | Paperless-ngx, through `/saved-views` |
| Grouping, folders, nested tags, visible columns and their order | The user's settings in Paperless-ngx, through `/saved-views/{id}/display`; also this browser, `simplepaperless.documentViews.<user id>`, by the id of the view |
| Which view is open | The address |
| Which view opens when the app starts | The user's settings in Paperless-ngx, through `/saved-views/default` |
| An order chosen while a view is open | Nowhere; it ends with the view, or is saved by Update |

The default view opens once per session of the page: the first time the document list is shown, at `/documents` without
filters, view or document. Only a user with a `default_view` in the bootstrap waits for `GET /saved-views` before the first
request for documents. If the view is not in that list, or the list cannot be loaded, all documents are shown.

- Saving and updating a view writes its entry in the browser and then sends it. When that fails, or takes longer than
  15 seconds, a message says so. An account that may not store its settings sees one only for a view with an older look on
  the server, and nothing more is sent as long as the documents page stays open.
- Opening a view takes the look from the server, else the one in the browser. A view without either leaves grouping and
  columns as they are. Entries of views the server does not list any more are dropped.
- Nothing is sent by itself: a look from before stays in its browser until the view is updated there.
- Relevance and the orders by tags, storage path and file name cannot be saved, since the gateway has no `ordering` for them. A new view
  gets `-created` then, and an update leaves the order of the view; the client says so.

### Storage paths as folders

The preference `storagePathFolders` (on by default) shows storage paths as a tree, in the grouping and in the
filter. The tree is made in the client from the names, split at `/` (`frontend/src/lib/storagePathTree.ts`).
It does not exist in the API: a folder ticked in the filter is the ids of all storage paths below it (during
a search, of those the search shows), in the same `storage_paths=` list, and an address with such a list means the same with the preference on or off.

### Nested tags in the client

`frontend/src/lib/tagTree.ts` makes a tree of the flat list. A tag whose `parent` is not in the list is at the top. While
no tag has a parent, nothing of this is to be seen.

- The preference `nestedTags` (on by default) shows tags inside their parents, in the grouping and in the filter. A saved
  view remembers it as it does `storagePathFolders`.
- Grouped, a document is only under the deepest tags it has. Off, it is under each of its tags.
- A ticked tag is one id in the address, whatever is below it, and means the same with the preference on or off.
- Every list of tags that is sent has the tags above each of them, and for a bulk removal those below. The server would add
  them by itself; the client does it so that the user sees the result before it is saved.
- After a tag got a parent, or was deleted, the document list is loaded again: the server has changed the documents.

### Assets of pdf.js

Character maps, standard fonts and JavaScript image decoders are served from
`/assets/pdfjs/<version>/`. A plugin in `frontend/vite.config.ts` copies them out of the package. The
Content Security Policy allows no other origin and no WebAssembly.

## The app for iPhone, iPad and Mac

`apple/` is an app that shows the built web client, unchanged, in one web view and answers its requests itself. No Simple Paperless is
hosted for it. The rules for changing it are in `.claude/rules/apple.md`, how to build it is in `docs/development/apple-app.md`.

```text
App   ┌ WKWebView  the built client, at app://simple-paperless/ ─── "simplePaperless" ──→ Bridge → scanner
      │    │  every request
      │ SchemeHandler → ShellRouter ─┬─ /api/*            gateway in Swift (apple/Gateway)
      │                              ├─ /shell/inbox/<id>  a scanned file, once
      │                              ├─ /shell/outbox      bodies of uploads, in pieces
      │                              └─ everything else    files of the client, from the bundle
      └ native screens: the server's address, downloads
Share extension → Gateway.upload(fileAt:named:)
           │
           │  Authorization: Token <the signed-in user's own token>
Paperless-ngx  (the address typed on the native screen; REST API version 9)
```

### What differs from the container

| | Container | App |
| --- | --- | --- |
| Gateway | Python, `backend/app` | Swift, `apple/Gateway`, a port of it, in the process of the app |
| Address of Paperless-ngx | `PAPERLESS_URL` | Typed on a native screen and checked before it is stored. http only for an IP address, a `.local` name or a name without a dot |
| Session | Encrypted cookie with an age | Keychain, until signing out, another server, or a token that is no longer accepted |
| CSRF | `X-Requested-With` and `Origin` | `X-Requested-With` |
| Sign-in | Password, API token, single sign-on | Password or API token; `GET /auth/sso` answers `{ "provider": null }` |
| Rate limit of the sign-in | `LOGIN_RATE_LIMIT` | None |
| Files at once | 60, and 16 per user; above that 429 after a wait | 6; above that 502 `paperless_unreachable` after a wait |
| Security headers | See [Content Security Policy](#content-security-policy) | The same, without `Strict-Transport-Security` and `Cross-Origin-Opener-Policy` |
| Signing out | `Clear-Site-Data: "cache"` | The app removes the cache of the web view |
| `Vary` of files | `Cookie` | None |
| Proxy settings | `HTTPS_PROXY` and the like are ignored | Those of the system apply |
| Certificates | Public CAs, or `PAPERLESS_CA_BUNDLE` | Those that the device trusts |
| Service worker, manifest, install offer | Yes | No; a new client comes with a new version of the app |
| Downloads | By the browser | Fetched by the app, then the share sheet or, on a Mac, a save panel |
| Long PDF | pdf.js loads the parts that are looked at | pdf.js loads the whole file, since it asks for ranges at http and https only |
| Progress of an upload | In percent | Not shown |

### Addresses in the web view

The origin is `app://simple-paperless`. Any other `app:` address is a 403 `permission_denied`.

| Address | Answer |
| --- | --- |
| `/api/v1/*` | The gateway API above. While no server is set: 401 `not_authenticated` |
| `/shell/inbox/<id>` | `GET`: a file that the app hands to the page, with `no-store`, `sandbox` and `attachment`. Once, and for ten minutes at most; 404 after that. Any other method is a 405 |
| `/shell/outbox` | `POST`: `{ "id" }` for a body that the page hands over in pieces, because WebKit drops files from a request to the app. Four at once, above that 429 `rate_limited` |
| `/shell/outbox/<id>` | `POST`: adds the bytes of the request, and answers `{ "size" }`, that of the whole so far. 404 `not_found` for an unknown id; 413 `file_too_large` above `MAX_UPLOAD_MB` and 1 MiB for the form, and the body is dropped. `DELETE`: 204. Gone ten minutes after the last piece |
| `/api/v1/documents/upload` with `X-Shell-Body: <id>` | `POST`: the gateway gets the collected body in place of that of the request. Once; the body is deleted with the answer. 422 `invalid_request` for an unknown or used id, and for the header on any other request |
| `/shell/*` | 404 |
| A file of the client | The file, with the type and the `Cache-Control` as in the table under [Documents](#documents) |
| `/assets/*` without a file | 404 |
| `/sw.js`, `/registerSW.js`, `/manifest.webmanifest` | 404, and not in the bundle |
| Anything else | `index.html` |

Like the unsafe methods of the gateway, the requests to `/shell/outbox` need `X-Requested-With: SimplePaperless` (403 `csrf_failed`). Any
other method is a 405, and while no server is set they are a 401 `not_authenticated`.

Where a link leads: a page of the client stays in the web view, `/api/v1/documents/{id}/download` becomes a download, and `http`, `https`
and `mailto` open in the system's browser or mail program. Any other scheme is refused.

### Messages of the page to the app

Through the message handler `window.webkit.messageHandlers.simplePaperless`, whose `postMessage` returns a promise. Only the main frame of
the app's own origin is answered.

| Message | Answer |
| --- | --- |
| `{ "type": "capabilities" }` | `{ "scan": boolean }`: whether the device has a document camera. Never on a Mac |
| `{ "type": "scan" }` | Opens the scanner. `{ "file": { "id", "name", "type", "size" } }`, to be fetched from `/shell/inbox/<id>`, or `{ "file": null }` when the user has cancelled |

Anything else is rejected, with one of the texts of `ShellRefusal`, which are for developers: `unknown message`, `not allowed`,
`scanning is not available`, `the scanner is open already`, `the scan failed`.

### What is stored where

| What | Where |
| --- | --- |
| Address of the server | Keychain, `me.verdet.simplepaperless.server` |
| Token and user name | Keychain, `me.verdet.simplepaperless.session`, under the address of the server that issued it |
| Preferences of the page | `localStorage` of the web view, under the same names as in a browser. Removed when the server is changed |
| Thumbnails and files the page has shown | Cache of the web view, for as long as `Cache-Control` says. Removed at sign-out |
| Uploads, downloads and scans in progress | `shell` in the temporary folder of the app. Each is deleted when it has served, and the folder at every start |
| Files that are being shared | A folder `share-…` in the temporary folder of the extension, deleted at the end of the share. One that was left behind goes with the first share after a day |

Both keychain items are for this device only, are not synchronised, and can be read from the first unlock after a restart on. App and share
extension have them in common through a keychain group, which needs a signature with a team.

### Settings

There is none to set but the address of the server. The others have the defaults of the container:

| Setting | In the app |
| --- | --- |
| `PAPERLESS_PUBLIC_URL` | The address of the server |
| `MAX_UPLOAD_MB` | 100 |
| `MAX_DOCUMENTS` | 10000 |
| `PAPERLESS_TIMEOUT_SECONDS` | 30 |
| `RESCAN_TAG` | Empty |

### Build

`make apple` builds the client, writes `apple/Version.xcconfig` from `VERSION` and the number of commits (or `BUILD_NUMBER`), and makes
`apple/SimplePaperless.xcodeproj` from `apple/project.yml` with XcodeGen. None of the three results is committed. A build phase,
`apple/scripts/copy-client.sh`, copies `frontend/dist` into the app. The app needs iOS 17 or macOS 14.

The two gateways are held together by recorded cases: `make contract` writes each test of `backend/tests/api/` into
`apple/contract/cases/`, and the tests of `apple/Gateway` replay them. The format is in `apple/contract/README.md`.

## Local development

`backend/fake_paperless/` is an in-memory stand-in for Paperless-ngx with a seeded demo archive.
It backs the gateway's test suite (mounted in-process) and local UI work:

```bash
make dev-fake      # fake Paperless-ngx on :8010   (users: demo/demo, reader/reader, mfa/mfa + code 123456)
make dev-backend   # gateway on :8000, PAPERLESS_URL=http://localhost:8010
make dev-frontend  # Vite on :5173, proxies /api to :8000
make demo          # built client (npm run build:demo) + gateway on :8989 and the fake on :8010, configured as in production
make contract      # records the API tests as cases for the gateway in Swift, in apple/contract/cases/ (not committed)
```

| User | Password | May |
| --- | --- | --- |
| `demo` | `demo` | Everything on documents, tags, correspondents, document types, storage paths and saved views |
| `reader` | `reader` | Only look, and not at the storage path "Health" |
| `mfa` | `mfa`, code `123456` | Everything (superuser) |

Each start begins with the same archive of 375 documents. Its "today" is 2026-12-15.

Its 24 storage paths have names that nest at `/`, up to four levels (`Finance/Taxes/2025/Receipts`). Eight,
such as `Home` and `Finance/Taxes`, are both a folder and a storage path. 47 documents have none. The 27 documents in `Health` are visible to
`reader`, so that user sees documents with a storage path missing from the list. Two of the five photos have
an archived PDF.

Its 36 tags have four branches, up to four levels deep (Paperless-ngx allows five), and as on a real server
each document has the parents of its tags. `Inbox`, `Invoice`, `Receipt`, `Contract`, `Warranty`, `Health` and
`To do` stand alone.

```text
Money ─┬─ Bank ─┬─ Statements                     Home ─┬─ Utilities ─┬─ Power
       │        └─ Cards                                │             ├─ Water
       ├─ Insurance ─┬─ Household                       │             └─ Internet
       │             └─ Motor                           └─ Devices ─┬─ Kitchen
       └─ Taxes ─┬─ Tax 2024                                        └─ Laundry
                 └─ Tax 2025 ─┬─ Deductions
                              └─ Prepayments      Car ─┬─ Service
                                                       └─ Parking
Work ─── Clients ─┬─ Brightside Studio ─── Website relaunch
                  ├─ Orchard & Finch
                  └─ Meridian Publishing
```

`Home`, `Work` and `Car` also have documents that are in no tag below them; `Money` has none.

`demo` has five saved views: "Inbox", "Invoices this year", "Finance", "Bank statements, oldest first", and
"Contracts with a notice period (made in Paperless-ngx)", which has a rule on a custom field that this app
cannot show. "Finance" is shared with `reader`, read-only.

### Demo and dev container

`scripts/demo.sh` is the one definition of the demo: `run` in the foreground (`make demo`), `start` and
`stop` in the background, with the log in `.demo/demo.log`. `.devcontainer/devcontainer.json` installs and
builds the client once (`npm run build:demo`), and calls `start` at every start of the container. In a codespace the fake is therefore
running already: `make dev-backend` and `make dev-frontend` are enough.

- `npm run build:demo` builds with the Vite mode `demo`: `frontend/.env.demo` sets `VITE_DEMO_ACCOUNTS`, with
  which the sign-in page has `demo` filled in and names the other accounts. It is a matter of the build, not a
  setting of the gateway, so no server can be configured to show it. An ordinary build leaves the page's part
  out, and `.dockerignore` keeps the file out of the image. The demo runs with an ordinary build too, without
  the hint.
- The gateway runs in production mode, with a new random `SECRET_KEY` at each start. The script sets
  every setting that matters itself, so that a `PAPERLESS_URL` in the environment cannot point the demo at a
  real server.
- The port forwarder of Codespaces speaks https to the browser and http to the gateway. It has been
  reported to rewrite `Origin` to `localhost`, which the gateway would refuse as `http://localhost:8989`
  next to `X-Forwarded-Proto: https`. So `ALLOWED_ORIGINS` names the public address, from `CODESPACE_NAME`
  and `GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN`, and both forms of localhost.
- `LOGIN_RATE_LIMIT` is `60/minute`, since the forwarder can make everybody look like one address. That suits
  a demo for one person with invented data, and nothing else.
- The cookie stays `Secure`. That works at the https address and, in Chromium and Firefox, at
  `http://localhost:8989`, which VS Code on the desktop opens. Safari needs the https address there; for
  `make demo` on one's own computer, `SESSION_COOKIE_SECURE=false make demo`.
- The editor's embedded preview cannot show the app (`frame-ancestors 'none'`, `SameSite=Strict`).

`scripts/check-demo.sh` signs in with each header shape the forwarder may send; CI runs it against a demo
built and started by the dev container's own commands. It also checks that the sign-in page names the accounts.

### Trouble on request

Start the fake with `FAKE_TROUBLE=<mode>`, or switch it while it runs with
`curl -X POST http://localhost:8010/__fake__/trouble/<mode>`:

| Mode | Paperless-ngx … |
| --- | --- |
| `down` | breaks the connection |
| `slow` | takes 3 seconds for every answer |
| `error` | answers 500 with an HTML page |
| `revoked` | no longer accepts any token |
| `none` | is well again |

**Queued bulk edits**, as from Paperless-ngx 3.5 on: start the fake with `FAKE_BULK_ASYNC=1`, or switch with
`curl -X POST http://localhost:8010/__fake__/bulk/async` (`sync` to go back, which is the default). The
change is made only when the task is read as finished, 1.5 seconds later or after that. A client that does
not wait for the task keeps getting the old values.

**An old version of a document**, which the lists of tags and the like count and nothing shows but `file_version`:
`curl -X POST http://localhost:8010/__fake__/documents/41/versions`. It has the tags, correspondent, document type
and storage path of the document, or those in a JSON body, such as `{"tags": [1]}`, and goes when the document
is deleted.

**Rotating** always takes two tasks of 1.5 seconds each, as on the real server: the first is finished when it is read, and
queues the second, after which the document has a new version with the turned file.

**Single sign-on**: the fake answers the part of the headless API of django-allauth that Paperless-ngx has at
`/api/auth/headless/`, and is its own OpenID Connect identity provider. Provider `fake-sso` ("Fake SSO"), client
`simple-paperless-fake`, client secret `fake-sso-secret`; any http(s) address may be the redirect URI.

| Address | Answers |
| --- | --- |
| `GET /api/auth/headless/app/v1/config` | The one provider, with its client id and the address of its discovery document |
| `POST /api/auth/headless/app/v1/auth/provider/token` | The user's API token and a session token, for an ID token |
| `DELETE /api/auth/headless/app/v1/auth/session` | 401 once the session of `X-Session-Token` is ended, 410 when it is unknown |
| `GET /__fake__/idp/.well-known/openid-configuration` | Discovery; the issuer is `/__fake__/idp` on the host that was asked |
| `GET /__fake__/idp/authorize` | A page with a link for each account and "Cancel"; `login_hint=<account>` skips it. PKCE (S256) is required |
| `POST /__fake__/idp/token` | An ID token (RS256, 5 minutes) for a code, which works once and for a minute |
| `GET /__fake__/idp/userinfo` | The account and its groups, for the access token (`fake-idp-access-…`) as `Bearer`; 401 without one |
| `GET /__fake__/idp/jwks` | The key, another one after each start |

| Account | At Paperless-ngx |
| --- | --- |
| `demo`, `reader` | Is signed in |
| `mfa` | 401: the one-time code is still to be entered (`mfa_authenticate`) |
| `stranger` | 401: has no account and would have to sign up (`provider_signup`) |

Where the groups of an account are named: `curl -X POST http://localhost:8010/__fake__/sso-groups/<mode>`, with `both` (ID token
and userinfo, the default), `userinfo` or `none`.

**A server that is too old**: start the fake with `FAKE_VERSION=3.4.2`. It says so and is otherwise the same.

**File names with a meaning** when uploading: one that ends in `.exe` or `.zip` is refused at once, one
that contains `fail` fails during processing. Any other becomes a document after 1.5 seconds and gets
the inbox tag.

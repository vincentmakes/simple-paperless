# Simple Paperless — architecture and gateway API

Simple Paperless is a web client for an existing [Paperless-ngx](https://docs.paperless-ngx.com/)
server. It never stores documents or metadata of its own.

```
Browser  (React 19, MUI 6, AG Grid Community, React Router, i18next, pdf.js, PWA)
   │  /api/v1/*   same origin, httpOnly session cookie
FastAPI gateway  (Python 3.12, httpx, no database)  — also serves the built SPA
   │  Authorization: Token <the signed-in user's own token>
Paperless-ngx  (PAPERLESS_URL, fixed in server configuration)
```

## Configuration (environment variables)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PAPERLESS_URL` | — (required) | Base URL the gateway uses to reach Paperless-ngx. Never taken from a request. |
| `PAPERLESS_PUBLIC_URL` | `PAPERLESS_URL` | Base URL the *browser* uses for "Open in Paperless" links (differs when the gateway reaches Paperless over an internal network name). |
| `SECRET_KEY` | — (required, ≥ 32 chars) | Derives the key that encrypts the session cookie. |
| `ENVIRONMENT` | `production` | `development` drops the cookie's `Secure` flag and enables API docs. |
| `SESSION_MAX_AGE_DAYS` | `30` | Lifetime of a session cookie. |
| `MAX_UPLOAD_MB` | `100` | Largest file the gateway forwards. |
| `MAX_DOCUMENTS` | `10000` | How many documents the grid loads before it shows the "narrow your filters" notice. |
| `ALLOWED_ORIGINS` | empty | Extra origins accepted by the CSRF origin check (comma-separated). The request's own host is always accepted. |
| `LOGIN_RATE_LIMIT` | `10/minute` | Per-client limit on `POST /auth/login`. |
| `PAPERLESS_TIMEOUT_SECONDS` | `30` | Upstream request timeout. |
| `PAPERLESS_CA_BUNDLE` | empty | Path to a CA bundle for a Paperless-ngx server with a private certificate. |
| `STATIC_DIR` | `/app/static` | Where the built SPA lives; when the directory is absent the gateway serves the API only. |

## Session

- `POST /auth/login` exchanges credentials for the user's Paperless API token. The token, the
  username and an issued-at stamp are Fernet-encrypted into the cookie **`sp_session`**
  (`HttpOnly; Secure; SameSite=Strict; Path=/`). The browser never sees the token.
- A cookie older than `SESSION_MAX_AGE_DAYS`, or one that does not decrypt, is no session (401).
- Sign-out deletes the cookie. The Paperless token itself is not revoked.
- **CSRF**: every `POST` / `PATCH` / `PUT` / `DELETE` must carry `X-Requested-With: SimplePaperless`
  and, when the browser sends an `Origin`, it must match the request host or `ALLOWED_ORIGINS`.
  Otherwise 403 `csrf_failed`.

## Errors

Every error body is

```json
{ "detail": { "code": "machine_readable_code", "message": "English sentence", "fields": { "name": ["…"] } } }
```

`fields` appears only on `validation_error`. The frontend translates by `code` and falls back to
`message`.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `validation_error` | Paperless-ngx refused the input (its field errors are in `fields`). |
| 401 | `not_authenticated` | No session, expired session, or Paperless-ngx no longer accepts the token. |
| 401 | `invalid_credentials` | Wrong username / password / token at sign-in. |
| 401 | `mfa_required` | The account needs a one-time code and none (or a wrong one) was sent. |
| 403 | `csrf_failed` | Missing custom header or foreign origin on an unsafe method. |
| 403 | `permission_denied` | Paperless-ngx refused the action for this user. |
| 404 | `not_found` | The object does not exist (or the user may not see it). |
| 413 | `file_too_large` | Upload above `MAX_UPLOAD_MB`. |
| 422 | `invalid_request` | The request does not match the gateway's own schema. |
| 429 | `rate_limited` | Too many sign-in attempts. |
| 502 | `paperless_unreachable` | The Paperless-ngx server did not answer. |
| 502 | `paperless_error` | The Paperless-ngx server answered with an unexpected error. |

## Gateway API — `/api/v1`

All ids are integers. Dates are `YYYY-MM-DD`; timestamps are ISO 8601 with offset. Everything
except `POST /auth/login` and `GET /health` needs a session.

### Auth and bootstrap

`POST /auth/login` — body is **either** `{ "username", "password", "code"? }` **or** `{ "token" }`.
200 → the `Bootstrap` object below, and sets the cookie.

`POST /auth/logout` → 204, clears the cookie.

`GET /bootstrap` → 200

```json
{
  "version": "0.1.0",
  "user": { "id": 3, "username": "alex", "display_name": "Alex Doe", "is_superuser": false },
  "permissions": ["view_document", "add_document", "change_document", "delete_document",
                  "view_tag", "add_tag", "change_tag", "delete_tag",
                  "view_correspondent", "add_correspondent", "change_correspondent", "delete_correspondent",
                  "view_documenttype", "add_documenttype", "change_documenttype", "delete_documenttype"],
  "paperless": { "url": "https://paperless.example.com", "host": "paperless.example.com", "version": "2.20.0" },
  "limits": { "max_upload_mb": 100, "max_documents": 10000 }
}
```

`permissions` is filtered to the four actions on `document`, `tag`, `correspondent` and
`documenttype`; a superuser gets all sixteen. `paperless.version` is `null` when unknown.

`GET /health` → `{ "status": "ok", "version": "0.1.0" }` (no session, does not call Paperless-ngx).

### Documents

`GET /documents`

| Query parameter | Type | Meaning |
| --- | --- | --- |
| `page` | int ≥ 1, default 1 | |
| `page_size` | int 1–500, default 250 | |
| `ordering` | one of `created`, `added`, `modified`, `title`, `archive_serial_number`, `correspondent__name`, `document_type__name`, `page_count`, each optionally prefixed `-`; default `-created` | Ignored by Paperless-ngx relevance ranking only when the caller omits it together with `query`. |
| `query` | string ≤ 500 | Full-text search. |
| `tags_all`, `tags_any`, `tags_none` | comma-separated ids | Has every / at least one / none of these tags. |
| `untagged` | bool | Only documents without any tag. |
| `correspondents`, `document_types` | comma-separated ids | Is one of. |
| `no_correspondent`, `no_document_type` | bool | Only documents where it is not set. |
| `created_from`, `created_to`, `added_from`, `added_to` | date | Inclusive range. |
| `inbox` | bool | Only documents carrying an inbox tag. |

200 →

```json
{
  "count": 312, "page": 1, "page_size": 250, "has_next": true,
  "results": [
    {
      "id": 41, "title": "Electricity bill March",
      "correspondent": 7, "document_type": 2, "tags": [1, 5],
      "created": "2026-03-04", "added": "2026-03-06T09:12:44+00:00", "modified": "2026-03-06T09:13:02+00:00",
      "archive_serial_number": null, "original_file_name": "scan_0041.pdf",
      "page_count": 2, "mime_type": "application/pdf", "user_can_change": true
    }
  ]
}
```

`page_count` and `mime_type` are `null` when the server does not report them.

`GET /documents/{id}` → the row above plus
`{ "content": "extracted text…", "archived_file_name": "…" | null, "owner": 3 | null,
"notes": [ { "id": 1, "note": "…", "created": "…", "user": "alex" | null } ] }`.

`PATCH /documents/{id}` — any subset of
`{ "title", "correspondent": int | null, "document_type": int | null, "tags": int[], "created": date,
"archive_serial_number": int | null }` → the detail object.

`DELETE /documents/{id}` → 204 (Paperless-ngx moves it to its trash).

`POST /documents/bulk-edit` → 204

```json
{ "documents": [41, 42], "action": "modify_tags", "add_tags": [5], "remove_tags": [1] }
{ "documents": [41, 42], "action": "set_correspondent", "correspondent": 7 }
{ "documents": [41, 42], "action": "set_document_type", "document_type": null }
{ "documents": [41, 42], "action": "delete" }
```

`documents` holds 1–1000 ids. `null` clears the correspondent / type.

`GET /documents/{id}/thumb` → the thumbnail image.
`GET /documents/{id}/preview` → the archived PDF (or the original when there is none), `inline`.
`GET /documents/{id}/download?original=false` → `attachment` with the file name.

File responses are streamed, carry `X-Content-Type-Options: nosniff` and
`Content-Security-Policy: sandbox`, are `Cache-Control: private`, and anything whose type is not a
PDF or a raster image is sent as `attachment`.

### Upload

`POST /documents/upload` — `multipart/form-data`: `file` (required), `title`, `created` (date),
`correspondent`, `document_type`, `tags` (repeatable). 202 → `{ "task_id": "uuid" }`.

`GET /tasks/{task_id}` → 200

```json
{ "task_id": "uuid", "status": "pending" | "started" | "success" | "failure",
  "message": "…" | null, "document_id": 57 | null, "file_name": "scan.pdf" | null }
```

404 `not_found` while Paperless-ngx does not know the task yet (the client keeps polling).

### Tags, correspondents, document types

`GET /tags`, `GET /correspondents`, `GET /document-types` → `{ "results": [ … ] }` — the **whole**
list (the gateway follows the upstream pagination), sorted by name.

```json
Tag           { "id": 1, "name": "Invoice", "color": "#a6cee3", "text_color": "#000000",
                "is_inbox_tag": false, "document_count": 42, "user_can_change": true }
Correspondent { "id": 7, "name": "City Power", "document_count": 18,
                "last_correspondence": "2026-03-04" | null, "user_can_change": true }
DocumentType  { "id": 2, "name": "Bill", "document_count": 77, "user_can_change": true }
```

`POST` (201) and `PATCH /{id}` (200) take `{ "name" }` — plus `"color"` (`#rrggbb`) and
`"is_inbox_tag"` for a tag — and return the object. `DELETE /{id}` → 204.

## Local development

`backend/fake_paperless/` is an in-memory stand-in for Paperless-ngx with a seeded demo archive.
It backs the gateway's test suite (mounted in-process) and local UI work:

```bash
make dev-fake      # fake Paperless-ngx on :8010   (users: demo/demo, reader/reader, mfa/mfa + code 123456)
make dev-backend   # gateway on :8000, PAPERLESS_URL=http://localhost:8010
make dev-frontend  # Vite on :5173, proxies /api to :8000
```

# The contract between the two gateways

The gateway exists twice: in Python (`backend/app`) and, for the Apple app, in Swift. What the Python
one does in its API tests is the contract. `make contract` runs `backend/tests/api/` and records every
test as a *case*: what the browser sent and got, and what the gateway asked Paperless-ngx meanwhile.
The Swift tests replay each case against the Swift gateway, with a stub that gives the recorded
upstream answers.

The cases are generated, not committed. Run this before `swift test`:

```bash
make contract      # empties apple/contract/cases/ of *.json and writes it anew
```

In CI the jobs *Apple gateway* and *Apple app* record them anew each time.

The recorder is `backend/tests/contract.py`. Its table `EXCLUDED` lists the tests that leave no case,
each with the reason. A test that fails or is skipped leaves none either.

## Files

One file per test: `cases/<module>__<test name with parameters>.json`. Every character outside of
`[A-Za-z0-9_.-]` is a `_`; a test in a class is `Class.test`. A name that is too long, or that
differs from another one in upper and lower case only, ends in `-` and eight hex digits. Take the name of a case from
`name`, not from the file.

UTF-8, indented by one space, keys always in the order below. Two runs write the same bytes.

```json
{
 "name": "tests/api/test_documents.py::test_x[param]",
 "paperless_url": "http://paperless.internal:8000",
 "gateways": [{"settings": {"max_upload_mb": 1}}],
 "flags": [],
 "steps": [
  {
   "gateway": 0,
   "client": 0,
   "request": {
    "method": "POST",
    "url": "/api/v1/auth/login",
    "headers": [["content-type", "application/json"]],
    "body": {"json": {"username": "demo", "password": "demo"}}
   },
   "upstream": [
    {
     "request": {"method": "POST", "url": "/api/token/", "headers": [], "body": {"json": {}}},
     "response": {"status": 200, "headers": [], "body": {"json": {"token": "…"}}}
    },
    {
     "request": {"method": "GET", "url": "/api/ui_settings/", "headers": [], "body": null},
     "error": "ConnectError"
    }
   ],
   "response": {"status": 502, "headers": [], "body": {"json": {}}}
  }
 ]
}
```

## Fields

- **`name`**: the pytest id of the test.
- **`paperless_url`**: `PAPERLESS_URL` of every gateway whose `settings` name no `paperless_url`. Empty if the test
  started no gateway.
- **`gateways`**: the gateways the test started, in this order. `settings` holds only what the test set, under the names of
  `Settings` in `backend/app/config.py`; paths are strings. What the tests set for all gateways is not
  repeated in the cases: a `secret_key`, `login_rate_limit` `1000/minute` and no `static_dir`.
- **`steps`**: the requests of the browsers, in the order in which they **started**, the sign-in of a fixture included.
  - **`gateway`**: index into `gateways`.
  - **`client`**: number of the browser. Each one has a cookie jar of its own, so each needs its own session.
  - **`request`**, **`response`**: what the browser sent and got. `response` is `null` if the gateway raised instead of
    answering (flag `partial`).
  - **`upstream`**: the requests that the gateway made for this step, in the order in which they started.
    Each has a `request` and either a `response` or an `error`. Only when a connection broke in the
    middle of a body are there both: `response` then holds the bytes before the break.

### `url`

Path and query string, percent-encoded as sent. Of the browser's requests it is relative to the origin of the gateway;
whether that was `http` or `https` is not recorded. Of the upstream requests it is relative to the **origin** of
`paperless_url`: for `http://host/paperless` it starts with `/paperless/`. A request to any other origin
has the absolute URL.

### `headers`

`[name, value]` pairs in the order sent, names in lower case. A name can occur more than once. Nothing is filtered, `host`,
`user-agent` and `content-length` included, with two exceptions: the browser's request has no `cookie`, and the
response to it no `set-cookie`. The session belongs to the `client`.

### `body`

| Value | When |
| --- | --- |
| `null` | No body, or an empty one |
| `{"json": …}` | The type is `application/json` or ends in `+json`, and the body can be parsed. `{"json": null}` is the body `null` |
| `{"text": "…"}` | The type is `text/*` or `application/x-www-form-urlencoded`, and the body is UTF-8 |
| `{"base64": "…"}` | Everything else: files, forms with files, a missing type, and JSON or text that cannot be read |

- `content-length` is that of the original bytes. JSON written anew may have another length, so compute it.
- A body is the raw one, before a `content-encoding` is undone.
- Of an upstream answer, the body is what the gateway **read**. One that it dropped early is shorter here.
- What is random or depends on the time is replaced by something of the same length: the boundary that httpx draws for a
  form (`contract-boundary-00000000000000`), the time in the head of a gzip file (zero), and `state`, `nonce`
  and `code_challenge` of a single sign-on (zeros). A boundary written by the test stays.

### `error`

The class of the `httpx` exception in place of an upstream answer, such as `ConnectError`, `ReadTimeout` or
`RemoteProtocolError`.

### `flags`

Sorted. Empty for a case that can be replayed from start to end.

| Flag | Meaning |
| --- | --- |
| `concurrent` | A request of a browser began while another one was under way |
| `manual_cookies` | A request did not carry exactly the cookies that the gateway had set for this `client`: the test removed one or made one up |
| `partial` | The case does not say everything; see below |
| `unattributed_upstream` | The gateway sent something upstream outside of any request of a browser. It is **not** in the case |

`partial` is set when the test changed the code or the state of the running gateway, when it started
one without the helpers in `conftest.py`, when a streamed request was refused before all of it was read (the body is
what was read), when a request ended in an exception that is no failure of the network, and when nothing was recorded at all.

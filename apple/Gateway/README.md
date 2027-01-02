# The gateway in Swift

What the gateway in `backend/app` does, as a Swift package: the Apple app shows the unchanged web client
and answers its requests to `/api/v1/*` with this, in its own process. Foundation only, no dependencies.

**The Python gateway is the reference.** What it does in its API tests is recorded as the contract
(`apple/contract/README.md`), and the tests here replay it: the same requests have to lead to the same
requests to Paperless-ngx and to the same answers. So a change of behaviour begins in Python, with its
test. If a case fails here, this package is wrong, not the case.

## Build and test

```bash
make contract                   # at the root of the repository: records the cases
cd apple/Gateway
swift build
swift test                      # fails if there are no cases
swift test --filter ContractTests
swift format -i -r Sources Tests   # the style, set in .swift-format
```

`LivePaperlessTests` goes the whole way over real connections, against the fake Paperless-ngx. Without the variable
it is skipped. In two terminals, the first one at the root of the repository:

```bash
cd backend && .venv/bin/python -m fake_paperless --port 8020
FAKE_PAPERLESS_URL=http://127.0.0.1:8020 swift test --filter LivePaperlessTests
```

`CONTRACT_DIR` names another directory with cases. It builds on Linux with Swift 6.1, and has to build for
iOS 17 and macOS 14 with Xcode 16 (Swift 6.0) as well, so use nothing newer than these. What Linux has in
`FoundationNetworking` needs `#if canImport(FoundationNetworking)`. In CI, *Apple gateway* runs all of these tests on Linux and
*Apple app* on a Mac, both with the fake.

## Where things are

| Path | Contents |
| --- | --- |
| `Sources/Gateway/Core/` | What no resource owns: `Gateway`, router, errors, JSON, validation, dates, text, forms, security headers |
| `Sources/Gateway/Paperless/` | The client for Paperless-ngx, one extension per resource; its errors, the mappers, the rules of saved views, the files |
| `Sources/Gateway/Routes/` | One file per resource, with the bodies it takes |
| `Sources/Gateway/Transport/` | The way to Paperless-ngx on `URLSession` |
| `Tests/GatewayTests/Harness/` | The replay of the contract |
| `Tests/GatewayTests/Transport/` | `URLSessionTransport` against a server in the tests, and against the fake |
| `Tests/GatewayTests/Unit/` | Tests of the harness itself, and of what no case reaches |

What several files need, and where it is: reading an answer of Paperless-ngx in `FieldReader+Answers.swift`, lists and
single items of a kind in `PaperlessClient+Collections.swift`, ids of tasks in `PaperlessClient+Tasks.swift`, what
documents are sorted by in `DocumentOrdering.swift`, limits and rules in `ValidationRules.swift` and `Dates.swift`.

The app uses `Gateway.handle(_:)`, and its share extension `Gateway.upload(fileAt:named:)`: the same upload without a
form around the file.

## What is different on purpose

- The session is what the `SessionStore` holds: no cookie, no encryption, no age. An answer
  `not_authenticated` of Paperless-ngx clears it.
- The header `X-Requested-With` is needed as there; the `Origin` is not looked at.
- No rate limit, forwarded headers, static files or single sign-on.
- No `Strict-Transport-Security`, no `Cross-Origin-Opener-Policy`, no `Vary: Cookie` and no `Clear-Site-Data`.
- Files have six connections of their own instead of slots. Above that a request waits as there, but after the timeout
  it is a 502 `paperless_unreachable` and not a 429 `rate_limited`. A reader that stops reading is not dropped after a
  minute: the only one is the app's own web view.

Tests of these things are excluded where they are recorded, in `EXCLUDED` of
`backend/tests/contract.py`. Nothing else may be excluded there to get a case green.

## Small differences that are known

No case of the contract shows them.

- The sentences of the validation are our own. Status, code and the place in front of the sentence are the same.
- `NaN`, infinite numbers, half of a surrogate pair and more than 128 levels are not read as JSON.
- A date in an answer is read as `YYYY-MM-DD…`; Python also takes `20260304` and `2026-W10-3`. A time in an answer is
  read as text only, not as seconds since 1970.
- If the message of a task is no text, it is passed on as JSON and not in Python's notation.
- Upper and lower case of rare letters follow the Unicode version of the system, for the order of a list.
- The proxy settings of the system apply (`URLSession`), while Python ignores those of its environment.
- An answer whose only headers are `Max-Age` and perhaps `Date` counts as no answer on Apple's systems. `URLSession` takes
  anything that is not HTTP for HTTP/0.9, with the status 200, and makes up these two. A real server that sends nothing else
  would be refused; none is known, since `Max-Age` is a part of `Cache-Control` and no header.
- A 401 whose `WWW-Authenticate` Apple's `URLSession` takes for a question for a password has no body there, and no
  `Content-Length`: the system keeps the body to itself unless it may send the request again. That was seen with `Basic`, `Digest`,
  `NTLM` and `Negotiate`. Paperless-ngx sends `Token` with its 401 since 2.20.12, and `Basic` before that or to a request that came
  with Basic itself. `aQuestionForAPasswordIsTheAnswer` prints whether the body arrives with `Token`. The gateway maps a 401 by its
  status alone, and whoever else uses the transport must not rely on the body either, whatever the header says.
- Apple's `URLSession` holds the headers of an answer back until the first byte of its body. Up to there the timeout counts from
  the request, not from the headers.

## `URLSession` on Linux

It is another program than Apple's, and the tests there do not show everything. It does not hold up a server whose
answer is read slowly, and does not keep to the number of connections. The checks of these in
`URLSessionTransportTests` run on Apple's systems only, and so does `theDelegateIsCalled`, which finds a method of the
delegate that `URLSession` would silently not call.

## The lists in `Contract`

`Tests/GatewayTests/Harness/Contract.swift` decides what is replayed. Every list gives its reasons, and the summary at
the start of the tests prints what is left out.

| List | Contents |
| --- | --- |
| `flagsNotReplayed` | Flags of cases that do not say everything |
| `notReplayable` | Single tests whose recording depends on how it was recorded, each with the test here that takes its place. An entry that fits no case fails |
| `ignoredSettings` | Settings of the Python gateway without a meaning in the app. An unknown setting fails its case |

## Adding a route

1. **The client method** goes into an extension of `PaperlessClient` in a file of its resource,
   `Paperless/PaperlessClient+Tags.swift`. It writes out the path, `"/api/tags/\(id)/"`, in which only
   numbers and constants can be put. `request` sends and checks; read its JSON inside of `mapped`, so that
   an answer of another shape is a `paperless_error`. A kind of thing that Paperless-ngx lists like tags needs no
   method, only a `Collection`.

   ```swift
   extension PaperlessClient {
       func updateTag(_ id: Int, _ changes: JSONObject) async throws -> JSONValue {
           let answer = try await request(.patch, "/api/tags/\(id)/", json: .object(changes))
           return try mapped(answer.json()) { try MetadataMappers.tag($0).json }
       }
   }
   ```

2. **The body** is a `RequestModel`. It reads its fields in the order in which Python declares them; any other
   field is refused by itself. `optional` tells "not sent" from `null`, `optionalOrNull` does not.

   ```swift
   struct TagPatch: RequestModel {
       let name: String?
       let parent: Int??

       init(reading fields: inout FieldReader) throws {
           name = try fields.optional("name", .name)
           parent = try fields.optional("parent", .nullable(.id))
       }
   }
   ```

3. **The route** goes into the list of its resource, `Routes/TagRoutes.swift`, and the list into
   `Router.routes`. `.signedIn` hands over the client of the user; there is no other way to get one, so
   `.open` is only for what works without a session. Read the path first, then the query, then the body: the
   first mistake is the one that is reported.

   ```swift
   enum TagRoutes {
       static let all: [Route] = [
           .signedIn(.patch, "/tags/{item_id}", body: .json) { call, paperless in
               let id = try call.path("item_id", .id)
               return .json(try await paperless.updateTag(id, call.body(as: TagPatch.self).changes))
           }
       ]
   }
   ```

   A query parameter is `try call.query.value("page", .int(1...1_000_000), default: 1)`. One that no
   route asks for has no effect.

4. **Record and replay**: `make contract`, then `swift test`. There is no list of routes that are missing; a case of a
   route that is not here fails.

If the body of the answer goes on to the web client, open it with `send(…, kind: .file)`: it then takes none of the
connections of the calls.

A field that has no value is `null` in an answer, not missing. Write it out: `JSONValue(optional)`, or `.null`. A
`nil` is never the JSON value: to assign it to a key takes the key away.

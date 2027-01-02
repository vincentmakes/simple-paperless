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
`FoundationNetworking` needs `#if canImport(FoundationNetworking)`.

## Where things are

| Path | Contents |
| --- | --- |
| `Sources/Gateway/Core/` | Types, router, errors, JSON, validation, security headers |
| `Sources/Gateway/Paperless/` | The client for Paperless-ngx, its errors, the mappers |
| `Sources/Gateway/Routes/` | One file per resource |
| `Sources/Gateway/Transport/` | The way to Paperless-ngx on `URLSession` |
| `Tests/GatewayTests/Harness/` | The replay of the contract |
| `Tests/GatewayTests/Transport/` | `URLSessionTransport` against a server in the tests, and against the fake |
| `Tests/GatewayTests/Unit/` | Tests of the harness itself, and of what no case reaches |

## What is different on purpose

- The session is what the `SessionStore` holds: no cookie, no encryption, no age. An answer
  `not_authenticated` of Paperless-ngx clears it.
- The header `X-Requested-With` is needed as there; the `Origin` is not looked at.
- No rate limit, forwarded headers, static files or single sign-on, and no slots for files.
- No `Strict-Transport-Security` and no `Cross-Origin-Opener-Policy`.

Tests of these things are excluded where they are recorded, in `EXCLUDED` of
`backend/tests/contract.py`. Nothing else may be excluded there to get a case green.

## `URLSession` on Linux

It is another program than Apple's, and the tests there do not show everything. It does not hold up a server whose
answer is read slowly, and does not keep to the number of connections. The two checks of these in
`URLSessionTransportTests` run on Apple's systems only.

## Adding a route

1. **The client method** goes into an extension of `PaperlessClient` in a file of its resource,
   `Paperless/PaperlessClient+Tags.swift`. It writes out the path, `"/api/tags/\(id)/"`, in which only
   numbers and constants can be put. `request` sends and checks; read its JSON inside of `mapped`, so that
   an answer of another shape is a `paperless_error`.

   ```swift
   extension PaperlessClient {
       func updateTag(_ id: Int, _ changes: JSONObject) async throws -> JSONValue {
           let answer = try await request(.patch, "/api/tags/\(id)/", json: .object(changes))
           return try mapped(answer.json(), TagMapper.tag)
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

4. **Take the module off `pendingModules`** in `Tests/GatewayTests/Harness/Contract.swift` and make its
   cases pass.

A field that has no value is `null` in an answer, not missing. Write it out: `JSONValue(optional)`.

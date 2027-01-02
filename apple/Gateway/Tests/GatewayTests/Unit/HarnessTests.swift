import Foundation
import Testing

@testable import Gateway

/// A harness that compares wrongly proves nothing. Each test here changes one thing in a recording that is
/// right, and the harness has to notice exactly that.
@Suite struct HarnessTests {
    private static let userAgent: JSONValue = ["user-agent", "simple-paperless"]

    /// Somebody opens the app and has no session, signs in with a token, and asks again.
    private static func signIn() -> JSONValue {
        let asked: JSONValue = [
            "request": [
                "method": "GET", "url": "/docs/api/ui_settings/",
                "headers": [
                    ["host", "nas"], ["connection", "keep-alive"], ["accept-encoding", "gzip, deflate"],
                    userAgent,
                    ["authorization", "Token abc"], ["accept", "application/json; version=9"],
                ],
                "body": .null,
            ],
            "response": [
                "status": 200, "headers": [["content-type", "application/json"], ["x-version", "3.6.3"]],
                "body": [
                    "json": ["user": ["id": 1, "username": "demo"], "settings": .null, "permissions": []]
                ],
            ],
        ]
        let bootstrap = try! Bootstrap(
            UISettings(
                user: ["id": 1, "username": "demo"], permissions: [], version: "3.6.3", defaultView: nil),
            Contract.configuration(for: [:], paperlessURL: "http://nas/docs")
        ).json
        return [
            "name": "tests/api/test_x.py::test_y[1]", "paperless_url": "http://nas/docs",
            "gateways": [["settings": [:]]],
            "flags": [],
            "steps": [
                step(
                    "GET", "/api/v1/bootstrap", nil, [], 401,
                    ["detail": ["code": "not_authenticated", "message": "Please sign in."]]),
                step("POST", "/api/v1/auth/login", ["token": "abc"], [asked], 200, bootstrap),
                step("GET", "/api/v1/bootstrap", nil, [asked], 200, bootstrap),
                step(
                    "POST", "/api/v1/auth/login", ["token": ""], [], 422,
                    [
                        "detail": [
                            "code": "invalid_request", "message": "PasswordLogin.username: Words of Pydantic",
                        ]
                    ]),
            ],
        ]
    }

    private static func step(
        _ method: String, _ url: String, _ body: JSONValue?, _ upstream: [JSONValue], _ status: Int,
        _ answer: JSONValue
    ) -> JSONValue {
        var headers: [JSONValue] = [
            ["content-type", "application/json"], ["content-length", "1"], ["cache-control", "no-store"],
            ["strict-transport-security", "max-age=31536000"],
        ]
        headers += SecurityHeaders.all.fields.map { [.string($0.name.lowercased()), .string($0.value)] }
        return [
            "gateway": 0, "client": 0,
            "request": [
                "method": .string(method), "url": .string(url),
                "headers": [["x-requested-with", "SimplePaperless"], ["content-type", "application/json"]],
                "body": body.map { ["json": $0] } ?? .null,
            ],
            "upstream": .array(upstream),
            "response": ["status": .int(status), "headers": .array(headers), "body": ["json": answer]],
        ]
    }

    private func replay(_ json: JSONValue, _ replay: Replay = Replay()) async throws -> [String] {
        await replay.run(try Case(json))
    }

    @Test func aRecordingThatIsRight() async throws {
        #expect(try await replay(Self.signIn()) == [])
        #expect(try Case(Self.signIn()).name == "test_x.py::test_y[1]")
        #expect(try Case(Self.signIn()).test == "test_x.py::test_y")
    }

    private static let asked: [JSONValue.Step] = ["steps", 1, "upstream", 0]
    private static let answered: [JSONValue.Step] = ["steps", 1, "response"]

    @Test(
        arguments: [
            // What goes upstream.
            (
                asked + ["request", "headers", 4, 1], "Token other",
                "header authorization: recorded \"Token other\", sent \"Token abc\""
            ),
            (asked + ["request", "headers", 5, 1], "*/*", "header accept: recorded \"*/*\""),
            (
                asked + ["request", "headers", 5], ["range", "bytes=0-1"],
                "header range: recorded \"bytes=0-1\", sent nothing"
            ),
            (asked + ["request", "headers", 5], ["if-range", "x"], "header accept: recorded nothing, sent"),
            (
                asked + ["request", "headers", 0], ["x-new", "1"],
                "header x-new was recorded, and nothing here says how"
            ),
            (asked + ["request", "body"], ["json": [1]], "body: recorded JSON, got nothing"),
            (asked + ["request", "method"], "PUT", "the gateway did not ask for PUT /docs/api/ui_settings/"),
            (
                asked + ["request", "url"], "/api/ui_settings/",
                "the gateway asked for GET /docs/api/ui_settings/, which is not recorded"
            ),
            (
                asked + ["request", "url"], "/docs/api/ui_settings/?a=1",
                "Recorded and not used: GET /docs/api/ui_settings/?a=1"
            ),
            (["steps", 1, "upstream"], [], "which is not recorded. Recorded and not used: nothing"),
            (
                ["steps", 0, "upstream"],
                [
                    [
                        "request": ["method": "GET", "url": "/x", "headers": [], "body": .null],
                        "error": "ReadTimeout",
                    ]
                ],
                "the gateway did not ask for GET /x"
            ),
            // What comes back.
            (answered + ["status"], 201, "status: recorded 201, got 200"),
            (answered + ["body", "json", "user", "id"], 2, "body.user.id: recorded 2, got 1"),
            (answered + ["body", "json", "user", "id"], true, "body.user.id: recorded true, got 1"),
            (answered + ["body", "json", "user", "more"], .null, "body.user.more is missing"),
            (
                answered + ["body", "json", "limits"], [:],
                "body.limits.max_upload_mb is there, which the recording does not have"
            ),
            (
                answered + ["body", "json", "permissions"], ["view_tag"],
                "body.permissions: recorded 1 entries, got 0"
            ),
            (
                answered + ["headers", 2, 1], "private",
                "header cache-control: recorded \"private\", got \"no-store\""
            ),
            (answered + ["headers", 2], ["etag", "x"], "header etag: recorded \"x\", got nothing"),
            (
                answered + ["headers", 2], ["vary", "Cookie"],
                "header cache-control is there, which the recording does not have"
            ),
            (
                answered + ["headers", 0, 1], "application/json; charset=latin1",
                "header content-type: recorded"
            ),
            // Errors.
            (
                ["steps", 0, "response", "body", "json", "detail", "message"], "Sign in.",
                "body.detail.message: recorded \"Sign in.\""
            ),
            (
                ["steps", 0, "response", "body", "json", "detail", "code"], "x",
                "body.detail.code: recorded \"x\""
            ),
            (
                ["steps", 0, "response", "body", "json", "detail", "params"], ["a": "b"],
                "body.detail.params is missing"
            ),
            (
                ["steps", 3, "response", "body", "json", "detail", "message"], "token: Words of Pydantic",
                "which has to begin with \"token: \""
            ),
            // The rest of a case.
            (["gateways", 0, "settings", "new_setting"], 1, "unknown setting new_setting"),
            (["steps", 1, "gateway"], 1, "there is no gateway 1"),
            // Another browser has another session.
            (["steps", 2, "client"], 1, "the gateway did not ask for GET /docs/api/ui_settings/"),
        ] as [([JSONValue.Step], JSONValue, String)])
    func oneThingThatIsWrong(path: [JSONValue.Step], value: JSONValue, expected: String) async throws {
        var json = Self.signIn()
        json.set(path[...], to: value)
        let problems = try await replay(json)
        #expect(problems.contains { $0.contains(expected) }, "\(problems)")
    }

    @Test func whatMayDiffer() async throws {
        for (path, value) in [
            (
                ["steps", 3, "response", "body", "json", "detail", "message"],
                "PasswordLogin.username: Other words"
            ),
            (["steps", 3, "response", "body", "json", "detail", "message"], "Words without a place"),
            (["steps", 1, "response", "headers", 3], ["vary", "Cookie"]),
            (["gateways", 0, "settings", "login_rate_limit"], "2/minute"),
        ] as [([JSONValue.Step], JSONValue)] {
            var json = Self.signIn()
            json.set(path[...], to: value)
            #expect(try await replay(json) == [])
        }
    }

    @Test func aFailureOfTheNetwork() async throws {
        let answer: JSONValue = [
            "detail": [
                "code": "paperless_unreachable", "message": "The Paperless-ngx server did not answer.",
            ]
        ]
        for (error, hasResponse) in [("ConnectError", false), ("ReadTimeout", false), ("ReadError", true)] {
            var json = Self.signIn()
            json.set(["steps", 2, "upstream", 0, "error"], to: .string(error))
            if !hasResponse { json.set(["steps", 2, "upstream", 0, "response"], to: .null, removing: true) }
            json.set(["steps", 2, "response", "status"], to: 502)
            json.set(["steps", 2, "response", "body", "json"], to: answer)
            #expect(try await replay(json) == [], "\(error)")
        }
        var json = Self.signIn()
        json.set(["steps", 2, "upstream", 0, "error"], to: "TooManyRedirects")
        #expect(try await replay(json).contains { $0.contains("httpx.TooManyRedirects") })
    }

    // ── With another gateway ─────────────────────────────────────────────────

    /// One step of a made-up route.
    private func replayOne(
        sends: JSONValue, type: String,
        route: @escaping @Sendable (PaperlessClient) async throws -> GatewayResponse
    ) async throws -> [String] {
        var step = Self.step(
            "GET", "/api/v1/made-up", nil,
            [
                [
                    "request": [
                        "method": "POST", "url": "/docs/api/x/?a=1&b=%20&a=2",
                        "headers": [
                            ["accept-encoding", "gzip, deflate"], Self.userAgent,
                            ["authorization", "Token abc"],
                            ["content-type", .string(type)],
                        ],
                        "body": sends,
                    ],
                    "response": ["status": 200, "headers": [], "body": ["text": "hello"]],
                ]
            ], 200, 1)
        step.set(["response", "headers", 0, 1], to: "application/json")
        let json: JSONValue = [
            "name": "x", "paperless_url": "http://nas/docs", "gateways": [["settings": [:]]], "flags": [],
            "steps": [step],
        ]
        return try await replay(
            json,
            Replay { configuration, transport, _ in
                Gateway(
                    configuration: configuration, transport: transport,
                    sessions: MemorySessionStore(Session(token: "abc", username: "x")), logger: nil,
                    router: Router([.signedIn(.get, "/made-up") { _, client in try await route(client) }]))
            })
    }

    private func sending(
        _ body: String, _ type: String, headers: HeaderList = [:], reading: Bool = true
    ) -> @Sendable (PaperlessClient) async throws -> GatewayResponse {
        { client in
            var all: HeaderList = ["Content-Type": type]
            all.fill(from: headers)
            let answer = try await client.send(
                .post, "/api/x/", query: [("b", " "), ("a", "2"), ("a", "1")], headers: all,
                body: .data(Data(body.utf8)))
            if reading { _ = try await answer.body.collect() } else { Leak.kept.keep(answer.body) }
            return .json(1)
        }
    }

    /// Something that forgets to let go of an answer. `@unchecked`: `streams` is private and touched only
    /// inside of `lock`.
    private final class Leak: @unchecked Sendable {
        static let kept = Leak()
        private let lock = NSLock()
        private var streams: [BodyStream] = []
        func keep(_ stream: BodyStream) { lock.withLock { streams.append(stream) } }
    }

    @Test func formsAndBytes() async throws {
        let form = "application/x-www-form-urlencoded"
        #expect(
            try await replayOne(sends: ["text": "a=b+c&d="], type: form, route: sending("a=b%20c&d", form))
                == [])
        #expect(
            try await replayOne(sends: ["text": "a=b"], type: form, route: sending("a=c", form))
                .contains { $0.contains("body: recorded [a=b], got [a=c]") })
        #expect(
            try await replayOne(sends: ["base64": "YWI="], type: "x/y", route: sending("ac", "x/y"))
                .contains { $0.contains(#"body: recorded 2 bytes "ab", got 2 bytes "ac""#) })
    }

    @Test func aHeaderThatNobodyRecorded() async throws {
        let problems = try await replayOne(
            sends: ["base64": "YWI="], type: "x/y", route: sending("ab", "x/y", headers: ["Cookie": "a=b"]))
        #expect(
            problems.contains { $0.contains("header cookie was sent, which the recording does not have") })
    }

    @Test func anAnswerThatIsLeftOpen() async throws {
        let problems = try await replayOne(
            sends: ["base64": "YWI="], type: "x/y", route: sending("ab", "x/y", reading: false))
        #expect(problems.contains { $0.contains("the gateway left 1 answers of Paperless-ngx open") })
    }

    private func form(
        _ boundary: String, name: String = "document", file: String = "a.pdf",
        type: String = "application/octet-stream", data: String = "%PDF\r\n--x"
    ) -> String {
        "--\(boundary)\r\nContent-Disposition: form-data; name=\"tags\"\r\n\r\n3\r\n--\(boundary)\r\n"
            + "content-disposition: form-data; name=\"\(name)\"; filename=\"\(file)\"\r\n"
            + "Content-Type: \(type)\r\n\r\n\(data)\r\n--\(boundary)--\r\n"
    }

    @Test func formsWithFiles() async throws {
        let typeWith = { (boundary: String) in "multipart/form-data; boundary=\(boundary)" }
        let recorded: JSONValue = ["base64": .string(Data(form("one").utf8).base64EncodedString())]
        #expect(
            try await replayOne(
                sends: recorded, type: typeWith("one"), route: sending(form("two"), typeWith("two"))) == [])
        for other in [
            form("two", name: "file"), form("two", file: "b.pdf"), form("two", type: "application/pdf"),
            form("two", data: "%PDF"), String(form("two").dropLast(4)), "",
        ] {
            let problems = try await replayOne(
                sends: recorded, type: typeWith("one"), route: sending(other, typeWith("two")))
            #expect(problems.contains { $0.contains(": body") }, "\(problems)")
        }
    }

    @Test func thePartsOfAForm() {
        let type = "multipart/form-data; boundary=\"b\""
        #expect(
            Comparison.parts(of: Data(form("b").utf8), type: type) == [
                .init(name: "tags", data: Data("3".utf8)),
                .init(
                    name: "document", fileName: "a.pdf", type: "application/octet-stream",
                    data: Data("%PDF\r\n--x".utf8)),
            ])
        #expect(Comparison.parts(of: Data("--b--\r\n".utf8), type: type) == [])
        #expect(
            Comparison.parts(
                of: Data("--b\r\nContent-Disposition: form-data; name=\"e\"\r\n\r\n\r\n--b--".utf8),
                type: type)?.first?.data == Data())
        #expect(Comparison.parts(of: Data("x".utf8), type: type) == nil)
        #expect(Comparison.parts(of: Data(form("b").utf8), type: "multipart/form-data") == nil)
    }

    // ── Pieces ───────────────────────────────────────────────────────────────

    @Test func addresses() {
        #expect(Comparison.sameURL("/a?x=1&y=a+b&x=2", "/a?x=2&x=1&y=a%20b"))
        for other in ["/a?x=1", "/a?x=1&x=1&x=2", "/b?x=1&x=2", "/a", "/a?x=1&X=2"] {
            #expect(!Comparison.sameURL("/a?x=1&x=2", other))
        }
        #expect(Replay.origin(of: "http://h:1/p?x") == "http://h:1")
    }

    @Test func textsAreComparedByCodePoint() {
        #expect(Comparison.difference("\u{e9}", "e\u{301}", at: "body") != nil)
        #expect(Comparison.difference(1, .double(1), at: "body") != nil)
        #expect(Comparison.difference(["a": 1, "b": 2], ["b": 2, "a": 1], at: "body") == nil)
    }

    /// The gateway sends an upload from a file, which is gone once it has been sent.
    @Test func aFormInAFile() throws {
        let form = { (text: String) in
            Data("--b\r\nContent-Disposition: form-data; name=\"a\"\r\n\r\n\(text)\r\n--b--\r\n".utf8)
        }
        let headers: HeaderList = ["content-type": "multipart/form-data; boundary=b"]
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try form("1").write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let sent = UpstreamRequest(
            method: "POST", url: URL(string: "http://nas/")!, headers: headers, body: .file(file), timeout: 1)
        for (text, isSame) in [("1", true), ("2", false)] {
            let recorded = Case.Message(headers: headers, body: .bytes(form(text)))
            #expect(try Comparison.request(sent: sent, recorded: recorded).isEmpty == isSame)
        }
    }

    @Test func thePackedAnswerOfAServerIsUnpackedAsByATransport() async throws {
        // Two blocks by Python's `zlib`, one with fixed codes and one with codes of its own.
        for (packed, text) in Self.packed {
            let packed = Data(base64Encoded: packed)!
            let stub = StubTransport(
                [
                    Case.Exchange(
                        request: Case.Message(method: "GET", url: "/x", headers: [:], body: .none),
                        response: Case.Message(
                            status: 200,
                            headers: ["content-encoding": "gzip", "content-length": "9", "etag": "1"],
                            body: .bytes(packed)), error: nil)
                ], origin: "http://nas")
            let response = try await stub.send(
                UpstreamRequest(
                    method: "GET", url: URL(string: "http://nas/x")!, headers: [:], body: .none, timeout: 1))
            #expect(response.headers == ["etag": "1"])
            #expect(String(decoding: try await response.body.collect(), as: UTF8.self) == text)
            #expect(await stub.problems().isEmpty)
            #expect(throws: (any Error).self) { try Gunzip.unpack(packed.dropLast(12)) }
        }
    }

    private static let packed: [(String, String)] = [
        ("H4sIAAAAAAAC/0tMSk5EQgCjjCfTDwAAAA==", "abcabcabcabcabc"),
        (
            "H4sIAAAAAAAC/02WTa50NwhE51lFlmAbMHhBGUT6lP0PQ+t1Hd7oqmmbn4Iq/Off//75e/315/PZPx//+byv8f58T/"
                + "x87fvbv//f7/H63t5L3o4s7nIln09O5fWELPU9Y8cVUHnJs7ss9T0T53sr8uvnyvOVJXUmdavk58nzu1Sh8Hspo72V"
                + "5CbvfVTKNqpzCg4wuMByQSqF3S4HGeF7FthsenDW99yx9b17fG1hqBjnYkvOFXef/BkxbCtu464OmPIzV85GHZaqzU"
                + "r12hMGvoSLg5Wb8HMXpn6Fsyd9ph2x1KHYtNrotau1QbcjsT2du0t3O9jW1CrGDcW9qVxuKb9cwfgoRppqy1C9mcIg"
                + "n3ApqFBH+JXDlyucq4T9ox/tRDZX395VL1+tYRuDtc5YfTG+V/d7kuV0byLtfQyrM4f7Mpy7mNjzi93GbJ9g4E/Cgv"
                + "OGGsMX8xjCwCx70M33Hd0gWsOGtQp6bfV4h6nxe6ZhR2G9c/YaHu74vYzdzskhncxy8s1HFTW1NYuxDg5vgc4bzN4I"
                + "wgPfbqBQP4tenJWIwv6lCoYsbHp8PuEkFszD+SUNh9k5tjlrPsqS+PWJ5kYOzuS2VJBvMOOt5UQL2HCafDp74c1pTO"
                + "V3GHYy2AcJF09DjZjB2l4YRHvw+7xQj3sO1fnWu0T6mBJbD+tGXRpdebCDDrU6IoAHxTLbbCtD28xKVdioYBPgYUUv"
                + "LQwRjVHWC99ai0eDC2HOUeu8SHiNrveOw8oGaLqtkew1+5UNu3yspbO+2T8fliLwRGuu8Dw47DS3o3z7b1XRS3z2OX"
                + "uyh144eLBRPZJ1cmef3MtCSba0Z8xKYZ/3S4Foxd73d9Rjf7wPYm2WyExJ7IV1z3uj2csbhHdJ/80KM94vYaXMwnnn"
                + "9BZTFRHU1vP/WG68m6LlSh6S91W/eYhWS/hGD5/OtibIwwt1qC/xRlqhbn4mTntzx2JxLs3DHS25Nlabsz4efPzGRI"
                + "vJ4ZLZp5nykFRxp7aeHFX8IYDOPtBpxFjMa7b1At+GjL2+6UUeOpTTtzS62ftePU6n8xnMQ87GaUnAeufFmcxZJtOX"
                + "M5NZTGqvFmVWi6muxazXvD5rw4s6sKUOHCqDWTV860cI75GAmxUwtuFVhyrpW+80dbMKJahCH+p9VON/bR4/W1IMAA"
                + "A=", (0..<300).map { "line \($0 * $0)\n" }.joined()
        ),
    ]

    @Test func places() {
        #expect(Comparison.location(in: "filters.tags.0: Words") == "filters.tags.0")
        #expect(Comparison.location(in: "Input tag: words") == nil)
        #expect(Comparison.location(in: "Field required") == nil)
    }

    @Test func aDirectoryWithoutCasesSaysWhatToDo() throws {
        let empty = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        #expect(throws: Contract.Unavailable.self) { try Contract.load(from: empty).get() }
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: empty) }
        guard case .failure(let problem) = Contract.load(from: empty) else {
            Issue.record("an empty directory has cases")
            return
        }
        #expect(problem.reason.contains("make contract"))
    }
}

extension JSONValue {
    enum Step: Sendable, ExpressibleByStringLiteral, ExpressibleByIntegerLiteral {
        case key(String)
        case index(Int)
        init(stringLiteral value: String) { self = .key(value) }
        init(integerLiteral value: Int) { self = .index(value) }
    }

    /// Changes one value in the depth of another one.
    mutating func set(_ path: ArraySlice<Step>, to value: JSONValue, removing: Bool = false) {
        switch (path.first, self) {
        case (nil, _): self = value
        case (.key(let key)?, .object(var object)):
            if removing, path.count == 1 {
                object[key] = nil
            } else {
                var inner = object[key] ?? .null
                inner.set(path.dropFirst(), to: value, removing: removing)
                object[key] = .some(inner)
            }
            self = .object(object)
        case (.index(let index)?, .array(var array)):
            array[index].set(path.dropFirst(), to: value, removing: removing)
            self = .array(array)
        default: fatalError("the path does not fit the value")
        }
    }
}

import Foundation
import Testing

@testable import Gateway

/// What the recorded cases do not reach: `test_security.py` is not recorded, and the session is another one.
@Suite struct GatewayUnitTests {
    private let store = MemorySessionStore(Session(token: "secret-token", username: "x"))
    private let log = LogBook()

    private func gateway(
        _ paperless: FakePaperless, url: String = "http://paperless.internal:8000",
        sessions: (any SessionStore)? = nil, routes: [Route] = Router.routes
    ) -> Gateway {
        Gateway(
            configuration: configuration(url, maxUploadMB: 1), transport: paperless,
            sessions: sessions ?? store, logger: log, router: Router(routes))
    }

    private let login = "/api/v1/auth/login"

    // ── Routing and the order of the checks ──────────────────────────────────

    @Test(arguments: [
        ("GET", "/api/v1/health", "200 -"), ("GET", "/api/v1/%68ealth?x=1", "200 -"),
        ("POST", "/api/v1/health", "405 method_not_allowed"),
        ("HEAD", "/api/v1/health", "405 method_not_allowed"),
        ("GET", "/api/v1/auth/login", "405 method_not_allowed"), ("GET", "/api/v1/nope", "404 not_found"),
        ("GET", "/api/v1/health/", "404 not_found"), ("GET", "/api/v1//health", "404 not_found"),
        ("GET", "/api/v1", "404 not_found"), ("GET", "/api", "404 not_found"), ("GET", "/", "404 not_found"),
        ("GET", "", "404 not_found"), ("GET", "/index.html", "404 not_found"),
        ("GET", "http://elsewhere/api/v1/health", "404 not_found"),
    ])
    func routing(method: String, target: String, expected: String) async {
        let paperless = FakePaperless(.json(200, user))
        let response = await gateway(paperless).handle(GatewayRequest(method: method, target: target))
        #expect(response.outcome == expected)
        #expect(await paperless.requests.isEmpty)
    }

    @Test func everyRouteThatNeedsASessionOrTheCustomHeaderRefusesWithout() async {
        let paperless = FakePaperless(.json(200, user))
        let gateway = gateway(paperless, sessions: MemorySessionStore())
        let open = Set([
            "/health", "/auth/login", "/auth/logout", "/auth/sso", "/auth/sso/start", "/auth/sso/callback",
        ])
        for route in Router.routes {
            var request = GatewayRequest(
                method: route.method.rawValue,
                path: "/api/v1"
                    + route.path.replacingOccurrences(of: #"\{\w+\}"#, with: "1", options: .regularExpression),
                headers: app, body: .data(Data("{}".utf8)))
            if !open.contains(route.path) {
                #expect(await gateway.handle(request).outcome == "401 not_authenticated", "\(route.path)")
            }
            if route.method.isUnsafe {
                for value in [nil, "", "x"] {
                    request.headers["X-Requested-With"] = value
                    #expect(await gateway.handle(request).outcome == "403 csrf_failed", "\(route.path)")
                }
            }
        }
        #expect(await paperless.requests.isEmpty)
    }

    /// As the Python gateway answers the same bodies.
    @Test(arguments: [
        ("{", "1: JSON decode error"), ("", "Field required"),
        ("\u{FEFF}{}", "PasswordLogin.username: Field required"),
        ("null", "PasswordLogin: Input should be a valid dictionary or object to extract fields from"),
        (#"{"username":"a\ud800"}"#, "There was an error parsing the body"),
    ])
    func unparsableBodies(body: String, message: String) async {
        let response = await gateway(FakePaperless(.json(200, user))).handle(post(login, body))
        #expect(response.outcome == "422 invalid_request" && response.message == message)
    }

    @Test func aBodyCountsAsJSONOnlyIfItSaysSo() async {
        let gateway = gateway(FakePaperless(.json(200, user)))
        let body = #"{"token":"abc"}"#
        var headers = app
        for (type, outcome) in [
            ("application/json; charset=utf-8", "200 -"), ("application/x+json", "200 -"),
            ("text/plain", "422 invalid_request"), (nil, "422 invalid_request"),
        ] {
            headers["Content-Type"] = type
            #expect(await gateway.handle(post(login, body, headers)).outcome == outcome)
        }
        // A syntax error is noticed even before the missing header.
        #expect(await gateway.handle(post(login, "{", ["Content-Type": "application/json"])).status == 422)
    }

    @Test func oversizedBodies() async throws {
        let gateway = gateway(FakePaperless(.json(200, user)))
        let large = String(repeating: " ", count: 1024 * 1024 + 1)
        #expect(await gateway.handle(post(login, large)).outcome == "413 file_too_large")
        #expect(await gateway.handle(post("/api/v1/auth/logout", large)).outcome == "413 file_too_large")
        var declared = post(login, "{}")
        declared.headers["Content-Length"] = "1048577"
        #expect(await gateway.handle(declared).message == "The request body is too large.")

        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data(large.utf8).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        var spooled = declared
        spooled.headers["Content-Length"] = nil
        spooled.body = .file(file)
        #expect(await gateway.handle(spooled).outcome == "413 file_too_large")
        try Data(#"{"token":"abc"}"#.utf8).write(to: file)
        #expect(await gateway.handle(spooled).status == 200)
    }

    @Test func uploadsHaveALimitOfTheirOwn() async {
        let route = Route.signedIn(.post, "/up", body: .upload) { call, _ in
            .json(.int(try call.request.body.size()))
        }
        let gateway = gateway(FakePaperless(.json(200, user)), routes: [route])
        let body = { String(repeating: "x", count: $0) }
        #expect(await gateway.handle(post("/api/v1/up", body(2 * 1024 * 1024))).status == 200)
        let refused = await gateway.handle(post("/api/v1/up", body(2 * 1024 * 1024 + 1)))
        #expect(refused.outcome == "413 file_too_large" && refused.message == "The file is larger than 1 MB.")
    }

    @Test func pathParametersAndTheOrderOfFailures() async {
        let routes: [Route] = [
            .open(.get, "/d/counts") { _ in .json("counts") },
            .open(.get, "/d/{id}") { call in .json(.int(try call.path("id", .id))) },
            .open(.patch, "/d/{id}", body: .json) { call in
                let id = try call.path("id", .id)
                let page = try call.query.value("page", .int(1...5), default: 1)
                _ = try call.body(as: TokenLogin.self)
                return .json([.int(id), .int(page)])
            },
        ]
        let gateway = gateway(FakePaperless(.json(200, user)), routes: routes)
        #expect(await gateway.handle(get("/api/v1/d/counts")).json == "counts")
        #expect(await gateway.handle(get("/api/v1/d/7")).json == 7)
        for id in ["0", "x", "2147483648", "%D9%A3"] {
            let response = await gateway.handle(get("/api/v1/d/\(id)"))
            #expect(response.outcome == "422 invalid_request" && response.message.hasPrefix("id: "))
        }
        #expect(await gateway.handle(get("/api/v1/d/1%2F2")).status == 404)
        for (target, body, place) in [
            ("x?page=9", "{}", "id: "), ("1?page=9", "{}", "page: "), ("1?page=2", "{}", "token: "),
        ] {
            var request = post("/api/v1/d/\(target)", body)
            request.method = "PATCH"
            #expect(await gateway.handle(request).message.hasPrefix(place))
        }
    }

    // ── Single sign-on is off ────────────────────────────────────────────────

    @Test func singleSignOnIsSwitchedOff() async {
        let gateway = gateway(FakePaperless(.json(200, user)))
        #expect(await gateway.handle(get("/api/v1/auth/sso")).json == ["provider": nil])
        let start = await gateway.handle(post("/api/v1/auth/sso/start", #"{"next":"/a"}"#))
        #expect(start.outcome == "404 not_found" && start.message == "Single sign-on is not switched on.")
        for (body, place) in [(#"{"next":3}"#, "next"), (#"{"x":3}"#, "x")] {
            let refused = await gateway.handle(post("/api/v1/auth/sso/start", body))
            #expect(refused.status == 422 && refused.message.hasPrefix("\(place): "))
        }
        let callback = await gateway.handle(get("/api/v1/auth/sso/callback?state=x&code=3"))
        #expect(callback.status == 303 && callback.headers["location"] == "/login?sso=expired")
        #expect(callback.data.isEmpty && callback.headers["content-type"] == nil)
    }

    // ── The session ──────────────────────────────────────────────────────────

    @Test func aRevokedTokenEndsTheSession() async {
        let paperless = FakePaperless(.text(401, "no"))
        let gateway = gateway(paperless)
        #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "401 not_authenticated")
        #expect(store.load() == nil)
        #expect(await gateway.handle(get("/api/v1/bootstrap")).message == "Please sign in.")
        #expect(await paperless.requests.count == 1)
    }

    @Test func aLateAnswerDoesNotEndANewerSession() async {
        let newer = Session(token: "newer", username: "y")
        let store = store
        let route = Route.signedIn(.get, "/late") { _, _ in
            store.save(newer)
            throw ApiError.notAuthenticated()
        }
        let response = await gateway(FakePaperless(.json(200, user)), routes: [route]).handle(
            get("/api/v1/late"))
        #expect(response.status == 401 && store.load() == newer)
    }

    @Test func aFailedSignInLeavesTheSessionAlone() async {
        let gateway = gateway(FakePaperless(.text(401, "no")))
        let response = await gateway.handle(post(login, #"{"token":"abc"}"#))
        #expect(response.outcome == "401 invalid_credentials")
        #expect(store.load()?.token == "secret-token")
    }

    @Test func aStoreThatFailsIsAnErrorAndNobodyIsSignedOut() async {
        struct Locked: Error {}
        struct Broken: SessionStore {
            func load() throws -> Session? { throw Locked() }
            func save(_ session: Session) throws { throw Locked() }
            func clear() throws { throw Locked() }
        }
        let gateway = gateway(FakePaperless(.json(200, user)), sessions: Broken())
        #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "500 internal_error")
        #expect(await gateway.handle(post(login, #"{"token":"abc"}"#)).outcome == "500 internal_error")
        #expect(await gateway.handle(post("/api/v1/auth/logout", "")).outcome == "500 internal_error")
        #expect(log.events.count == 3)
    }

    @Test(arguments: ["", "a\r\nX-Injected: 1", "a b"])
    func aTokenThatFitsIntoNoHeaderIsNone(token: String) async {
        let paperless = FakePaperless(.json(200, ["token": .string(token)]))
        let response = await gateway(paperless).handle(post(login, #"{"username":"a","password":"b"}"#))
        #expect(response.outcome == "502 paperless_error")
        #expect(response.message == "Paperless-ngx did not return a token.")
        #expect(await paperless.requests.count == 1)
    }

    // ── Paperless-ngx ────────────────────────────────────────────────────────

    @Test func aPathInTheAddressStays() async {
        let paperless = FakePaperless(.json(200, user))
        #expect(
            await gateway(paperless, url: "https://nas.local/docs/").handle(get("/api/v1/bootstrap")).status
                == 200)
        let request = await paperless.requests.first
        #expect(request?.url.absoluteString == "https://nas.local/docs/api/ui_settings/")
        #expect(request?.headers["authorization"] == "Token secret-token")
        #expect(request?.timeout == 30)
    }

    @Test func theAddressOfARequest() async throws {
        let paperless = FakePaperless(.json(200, [:]))
        let upstream = Upstream(configuration: configuration("http://h/p"), transport: paperless, logger: nil)
        let client = PaperlessClient(upstream, token: "t")
        _ = try await client.request(
            .get, "/api/documents/\(7)/",
            query: [("query", "a b&c=d+é#"), ("ordering", "-created,-id"), ("x", "")])
        #expect(
            await paperless.requests.last?.url.absoluteString
                == "http://h/p/api/documents/7/?query=a%20b%26c%3Dd%2B%C3%A9%23&ordering=-created%2C-id&x=")
        // What the caller gives cannot take the place of the user's token.
        _ = try await client.send(
            .get, "/x", headers: ["Authorization": "other", "Accept-Encoding": "identity"])
        let headers = await paperless.requests.last?.headers
        #expect(
            headers == [
                "User-Agent": "simple-paperless", "Authorization": "Token t", "Accept-Encoding": "identity",
            ])
    }

    @Test(arguments: [UpstreamFailure.unreachable, .timeout, .interrupted])
    func noAnswer(failure: UpstreamFailure) async {
        let broken = BodyStream(next: { throw failure })
        for answer in [FakePaperless.Answer.failure(failure), .body(broken)] {
            let response = await gateway(FakePaperless(answer)).handle(get("/api/v1/bootstrap"))
            #expect(response.outcome == "502 paperless_unreachable")
            #expect(response.message == "The Paperless-ngx server did not answer.")
        }
        #expect(
            log.events.last
                == .paperlessDidNotAnswer(
                    method: "GET", path: "/api/ui_settings/", errorType: failure.rawValue))
    }

    @Test func redirectsAreAnError() async {
        let paperless = FakePaperless(.json(302, nil, ["Location": "http://elsewhere/"]))
        let response = await gateway(paperless).handle(get("/api/v1/bootstrap"))
        #expect(response.outcome == "502 paperless_error" && response.message.contains("redirect"))
        #expect(await paperless.requests.count == 1)
    }

    @Test func whatTheMappersCannotReadIsTheServersError() async throws {
        let upstream = Upstream(
            configuration: configuration(), transport: FakePaperless(.json(200, 1)), logger: log)
        let client = PaperlessClient(upstream, token: "t")
        #expect(throws: ApiError.paperless("Paperless-ngx sent an answer the gateway cannot read.")) {
            try client.mapped(["id": "x"]) { json in
                var fields = FieldReader(json.object ?? [:])
                return try fields.required("id", .int)
            }
        }
        #expect(log.events == [.unreadableAnswer(errorType: "ValidationFailure")])
    }

    /// An id is the one thing nobody can do without. Python ends in a 500 here as well.
    @Test func aUserWithoutAnId() async {
        let paperless = FakePaperless(.json(200, ["user": ["username": "x"]]))
        #expect(await gateway(paperless).handle(get("/api/v1/bootstrap")).outcome == "500 internal_error")
    }

    // ── Answers ──────────────────────────────────────────────────────────────

    @Test func securityHeadersOnEveryKindOfResponse() async {
        let routes: [Route] =
            Router.routes + [
                .open(.get, "/file") { _ in
                    GatewayResponse(
                        status: 200,
                        headers: [
                            "Content-Security-Policy": "sandbox", "Cache-Control": "private, max-age=300",
                        ],
                        body: .stream(BodyStream([Data("x".utf8)])))
                },
                .open(.get, "/broken") { _ in throw FakeError(text: "secret detail") },
            ]
        let gateway = gateway(FakePaperless(.failure(FakeError(text: "secret"))), routes: routes)
        for target in ["health", "unknown", "bootstrap", "broken", "file"] {
            let response = await gateway.handle(get("/api/v1/\(target)"))
            for field in SecurityHeaders.all.fields
            where target != "file" || field.name != "Content-Security-Policy" {
                #expect(response.headers[field.name] == field.value, "\(target)")
            }
            #expect(
                response.headers["Cache-Control"] == (target == "file" ? "private, max-age=300" : "no-store"))
            #expect(!String(decoding: response.data, as: UTF8.self).contains("secret"))
        }
        #expect(await gateway.handle(get("/")).headers["Cache-Control"] == nil)
        #expect(await gateway.handle(get("/api/v1/broken")).message == "Something went wrong.")
        #expect(
            log.events.contains(.internalError(method: "GET", path: "/api/v1/broken", errorType: "FakeError"))
        )
    }

    struct FakeError: Error { let text: String }

    @Test func nothingSecretIsLogged() async {
        let paperless = FakePaperless(.text(500, "body-secret"))
        let gateway = gateway(paperless)
        _ = await gateway.handle(get("/api/v1/bootstrap?query=query-secret"))
        _ = await gateway.handle(post(login, #"{"username":"u","password":"password-secret"}"#))
        await paperless.respond(.failure(FakeError(text: "error-secret")))
        _ = await gateway.handle(get("/api/v1/bootstrap?query=query-secret"))
        let text = log.events.map { "\($0)" }.joined(separator: "\n")
        #expect(log.events.count == 3 && text.contains("500") && !text.contains("secret"))
        #expect(
            !"\(store.load()!)".contains("secret-token")
                && !String(reflecting: store.load()!).contains("secret-token"))
    }

    @Test(.timeLimit(.minutes(1))) func aCancelledRequestEndsAndIsNoErrorInTheLog() async {
        let waiting = Counter()
        let stream = BodyStream(next: {
            waiting.increase()
            try await Task.sleep(for: .seconds(3600))
            return nil
        })
        let gateway = gateway(FakePaperless(.body(stream)))
        let request = Task { await gateway.handle(get("/api/v1/bootstrap")) }
        while waiting.value == 0 { await Task.yield() }
        request.cancel()
        #expect(await request.value.status == 500)
        #expect(log.events.isEmpty && store.load() != nil)
    }
}

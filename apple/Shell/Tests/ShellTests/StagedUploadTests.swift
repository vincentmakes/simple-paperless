import Foundation
import Gateway
import Testing

@testable import Shell

/// Not in the suite, whose own condition cannot refer to it.
private let fakePaperlessURL = ProcessInfo.processInfo.environment["FAKE_PAPERLESS_URL"] ?? ""

/// How a form with a file gets to the gateway: in pieces first, and then by a request that only names it. The side
/// of the page is `stageBody` in `frontend/src/lib/nativeShell.ts`.
@Suite struct StagedUploadTests {
    private static let uploadPath = "/api/v1/documents/upload"
    /// The form of the web client: `encodeMultipart` in `frontend/src/lib/multipart.ts`, whose test makes the same bytes.
    private static let clientForm = repository.appendingPathComponent(
        "apple/Shell/Tests/Fixtures/client-form.multipart")
    private static let clientFormType =
        "multipart/form-data; boundary=----SimplePaperless" + String(repeating: "0", count: 32)
    private static let clientFile = Data("%PDF-1.7\n\0\r\n--âã\r\n%%EOF\n".utf8)

    private let folder = Folder()
    private let router: ShellRouter
    /// The bodies that went to Paperless-ngx.
    private let sent = Box<[Data]>([])

    init() {
        folder.write("<html>app</html>", to: "web/index.html")
        router = ShellRouter(
            files: StaticFiles(root: folder.url.appendingPathComponent("web")),
            inbox: Inbox(directory: folder.url.appendingPathComponent("inbox")),
            outbox: Outbox(directory: folder.url.appendingPathComponent("outbox")))
    }

    /// Takes every upload, or answers with `failure`.
    private func useGateway(
        signedIn: Bool = true, maxUploadMB: Int = 1, failure: UpstreamResponse? = nil
    ) async throws {
        let sent = sent
        let sessions = MemorySessionStore()
        router.use(
            Gateway(
                configuration: try Configuration(
                    paperlessURL: "http://nas:8000", maxUploadMB: maxUploadMB, appVersion: "1.2.3"),
                transport: StubTransport { request in
                    guard request.method == "POST" else {
                        return .json(
                            #"{"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}"#)
                    }
                    if case .file(let url) = request.body {
                        let body = try Data(contentsOf: url)
                        sent.update { $0.append(body) }
                    }
                    return failure ?? .json(#""5f1d3c1e-0000-4000-8000-000000000001""#)
                }, sessions: sessions, temporaryDirectory: folder.url))
        if signedIn {
            let token = String(repeating: "a", count: 40)
            let response = await send(
                "POST", "/api/v1/auth/login", ["Content-Type": "application/json"],
                Data(#"{"token": "\#(token)"}"#.utf8))
            try #require(response.status == 200)
        }
    }

    private func send(
        _ method: String, _ path: String, _ headers: HeaderList = [:], _ body: Data? = nil
    ) async -> ShellResponse {
        var headers = headers
        headers.fill(from: ["X-Requested-With": "SimplePaperless"])
        return await router.respond(
            to: ShellRequest(
                method: method, url: appURL(path), headers: headers, body: body.map { .data($0) } ?? .none))
    }

    private func object(_ response: ShellResponse) async throws -> [String: Any] {
        let text = try await response.text()
        return try #require(
            try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], "\(text)")
    }

    private func code(_ response: ShellResponse) async throws -> String {
        #expect(response.headers["Content-Type"] == "application/json")
        #expect(response.headers["X-Content-Type-Options"] == "nosniff")
        let detail = try #require(try await object(response)["detail"] as? [String: String])
        #expect(detail["message"]?.isEmpty == false)
        return "\(response.status) \(detail["code"] ?? "")"
    }

    private func begin() async throws -> String {
        let response = await send("POST", "/shell/outbox")
        #expect(response.status == 200)
        #expect(response.headers["X-Content-Type-Options"] == "nosniff")
        #expect(response.headers["Cache-Control"] == "no-store")
        return try #require(try await object(response)["id"] as? String)
    }

    /// As the page does it, in three pieces.
    private func stage(_ body: Data) async throws -> String {
        let id = try await begin()
        let length = body.count / 3 + 1
        for start in stride(from: 0, to: body.count, by: length) {
            let end = min(start + length, body.count)
            let response = await send(
                "POST", "/shell/outbox/\(id)", [:], body.subdata(in: start..<end))
            #expect(response.status == 200)
            #expect(try await object(response)["size"] as? Int == end)
        }
        return id
    }

    private func upload(
        _ id: String, type: String = clientFormType, _ headers: HeaderList = [:]
    ) async -> ShellResponse {
        var headers = headers
        headers.fill(from: ["Content-Type": type, "X-Shell-Body": id])
        return await send("POST", Self.uploadPath, headers)
    }

    /// What is still on the disk besides the client.
    private var leftovers: [String] { folder.contents.filter { !$0.hasPrefix("web") && $0 != "outbox" } }

    @Test func aFormOfTheClientArrivesWhole() async throws {
        try await useGateway()
        let form = try Data(contentsOf: Self.clientForm)
        let id = try await stage(form)
        #expect(leftovers == ["outbox/\(id)"])
        let response = await upload(id)
        #expect(response.status == 202)
        #expect(try await object(response)["task_id"] is String)

        let body = try #require(sent.value.first)
        #expect(sent.value.count == 1)
        for part in [
            "name=\"title\"\r\n\r\nRechnung für März\r\n", "name=\"created\"\r\n\r\n2027-01-02\r\n",
            "filename=\"Büro %22März%22 🧾.pdf\"\r\n",
        ] {
            #expect(body.range(of: Data(part.utf8)) != nil, "\(part)")
        }
        #expect(body.range(of: Data("\r\n\r\n".utf8) + Self.clientFile + Data("\r\n--".utf8)) != nil)
        #expect(leftovers == [])
    }

    @Test func theFileIsGoneWhateverTheGatewaySays() async throws {
        let form = try Data(contentsOf: Self.clientForm)
        try await useGateway(signedIn: false)
        #expect(try await code(await upload(try await stage(form))) == "401 not_authenticated")
        #expect(leftovers == [])

        try await useGateway(failure: .json("{}", status: 500))
        #expect(try await code(await upload(try await stage(form))) == "502 paperless_error")
        #expect(leftovers == [])

        #expect(
            try await code(await upload(try await stage(form), type: "text/plain")) == "422 invalid_request")
        #expect(leftovers == [])

        // The check of the gateway holds for this request as for any other.
        let id = try await stage(form)
        #expect(try await code(await upload(id, ["X-Requested-With": "other"])) == "403 csrf_failed")
        #expect(leftovers == [])
    }

    @Test func aBodyIsUsedOnce() async throws {
        try await useGateway()
        let id = try await stage(try Data(contentsOf: Self.clientForm))
        #expect(await upload(id).status == 202)
        #expect(try await code(await upload(id)) == "422 invalid_request")
        #expect(try await code(await upload("unknown")) == "422 invalid_request")
        // Never a request without a body.
        #expect(sent.value.count == 1)
    }

    @Test(arguments: [
        ("GET", uploadPath), ("PUT", uploadPath), ("POST", "/api/v1/documents/1/rotate"),
        ("POST", "/api/v1/auth/login"), ("POST", uploadPath + "/"), ("GET", "/"), ("POST", "/shell/outbox"),
    ])
    func noOtherRequestTakesAStagedBody(method: String, path: String) async throws {
        try await useGateway()
        let id = try await stage(Data("x".utf8))
        let response = await send(method, path, ["X-Shell-Body": id])
        #expect(try await code(response) == "422 invalid_request")
        // It is still there for the request it is meant for.
        #expect(leftovers == ["outbox/\(id)"])
    }

    @Test func stagingNeedsTheCustomHeader() async throws {
        try await useGateway()
        let id = try await begin()
        for (method, path) in [
            ("POST", "/shell/outbox"), ("POST", "/shell/outbox/\(id)"), ("DELETE", "/shell/outbox/\(id)"),
        ] {
            let response = await router.respond(to: ShellRequest(method: method, url: appURL(path)))
            #expect(try await code(response) == "403 csrf_failed", "\(method) \(path)")
        }
        #expect(leftovers == ["outbox/\(id)"])
    }

    @Test func otherMethodsAreRefused() async throws {
        try await useGateway()
        for (method, path) in [
            ("GET", "/shell/outbox"), ("DELETE", "/shell/outbox"), ("GET", "/shell/outbox/x"),
            ("PUT", "/shell/outbox/x"),
        ] {
            #expect(try await code(await send(method, path)) == "405 method_not_allowed", "\(method) \(path)")
        }
    }

    @Test func aBodyCanBeDropped() async throws {
        try await useGateway()
        let id = try await stage(Data("half a form".utf8))
        for _ in 1...2 { #expect(await send("DELETE", "/shell/outbox/\(id)").status == 204) }
        #expect(leftovers == [])
        #expect(
            try await code(await send("POST", "/shell/outbox/\(id)", [:], Data("x".utf8))) == "404 not_found")
    }

    /// The limit is the one of the gateway: 1 MB for the file here, and 1 MB for the form around it.
    @Test func whatTheGatewayWouldNotTakeIsNotCollected() async throws {
        try await useGateway(maxUploadMB: 1)
        let id = try await begin()
        let path = "/shell/outbox/\(id)"
        #expect(await send("POST", path, [:], Data(count: 2 * 1024 * 1024)).status == 200)
        #expect(try await code(await send("POST", path, [:], Data(count: 1))) == "413 file_too_large")
        #expect(leftovers == [])
    }

    @Test func tooManyBodiesAreRefused() async throws {
        try await useGateway()
        for _ in 0..<Outbox.maxBodies { _ = try await begin() }
        #expect(try await code(await send("POST", "/shell/outbox")) == "429 rate_limited")
    }

    @Test func withoutAServerNothingIsCollected() async throws {
        #expect(try await code(await send("POST", "/shell/outbox")) == "401 not_authenticated")
        #expect(leftovers == [])
    }

    /// Everything but WebKit. `FAKE_PAPERLESS_URL` as in the `README.md` of the gateway.
    @Test(.enabled(if: !fakePaperlessURL.isEmpty, "FAKE_PAPERLESS_URL is not set"), .timeLimit(.minutes(2)))
    func aFormOfTheClientBecomesADocument() async throws {
        router.use(
            Gateway(
                configuration: try Configuration(paperlessURL: fakePaperlessURL, appVersion: "1.2.3"),
                transport: URLSessionTransport(), sessions: MemorySessionStore(),
                temporaryDirectory: folder.url))
        let signedIn = await send(
            "POST", "/api/v1/auth/login", ["Content-Type": "application/json"],
            Data(#"{"username": "demo", "password": "demo"}"#.utf8))
        try #require(signedIn.status == 200)

        let accepted = await upload(try await stage(try Data(contentsOf: Self.clientForm)))
        #expect(accepted.status == 202)
        let id = try #require(try await object(accepted)["task_id"] as? String)
        var task: [String: Any] = [:]
        for _ in 0..<300 {
            task = try await object(await send("GET", "/api/v1/tasks/\(id)"))
            if ["success", "failure"].contains(task["status"] as? String) { break }
            try await Task.sleep(for: .milliseconds(200))
        }
        #expect(task["status"] as? String == "success")
        #expect(task["file_name"] as? String == "Büro %22März%22 🧾.pdf")
        let document = try #require(task["document_id"] as? Int)
        let details = try await object(await send("GET", "/api/v1/documents/\(document)"))
        #expect(details["title"] as? String == "Rechnung für März")
        #expect((details["created"] as? String)?.hasPrefix("2027-01-02") == true)
        let original = await send("GET", "/api/v1/documents/\(document)/download?original=true")
        #expect(try await original.chunks().collect() == Self.clientFile)
        #expect(leftovers == [])
    }
}

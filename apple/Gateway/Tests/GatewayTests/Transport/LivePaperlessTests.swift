import Foundation
import Testing

@testable import Gateway

/// Not in the suite, whose own condition cannot refer to it.
private let fakePaperlessURL = ProcessInfo.processInfo.environment["FAKE_PAPERLESS_URL"] ?? ""

/// The whole way over a real connection: the gateway with `URLSessionTransport`, against the fake Paperless-ngx of
/// the repository. How to start it is in the `README.md` of this package.
///
/// One after the other, because the switches for trouble are for the whole server.
@Suite(
    "Against the fake Paperless-ngx", .serialized,
    .enabled(if: !fakePaperlessURL.isEmpty, "FAKE_PAPERLESS_URL is not set"), .timeLimit(.minutes(2)))
struct LivePaperlessTests {
    private let store = MemorySessionStore()
    private let transport = URLSessionTransport()

    private func gateway(timeout: Double = 30, url: String? = nil) throws -> Gateway {
        Gateway(
            configuration: try Configuration(
                paperlessURL: url ?? fakePaperlessURL, timeoutSeconds: timeout, appVersion: "1.2.3"),
            transport: transport, sessions: store)
    }

    private func signIn(_ gateway: Gateway) async {
        let response = await gateway.handle(
            post("/api/v1/auth/login", #"{"username": "demo", "password": "demo"}"#))
        #expect(response.status == 200 && response.json["user"]?["username"] == "demo")
    }

    private func read(_ response: GatewayResponse) async throws -> Data {
        switch response.body {
        case .data(let data): data
        case .stream(let stream): try await stream.collect()
        }
    }

    private func trouble(_ mode: String) async throws {
        let url = try #require(URL(string: "\(fakePaperlessURL)/__fake__/trouble/\(mode)"))
        let response = try await transport.send(
            UpstreamRequest(
                method: "POST", url: url,
                headers: [:], body: .none, timeout: 10))
        #expect(response.status == 200)
        response.body.release()
    }

    @Test func signingIn() async throws {
        let gateway = try gateway()
        #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "401 not_authenticated")
        let wrong = await gateway.handle(
            post("/api/v1/auth/login", #"{"username": "demo", "password": "wrong"}"#))
        #expect(wrong.outcome == "401 invalid_credentials")
        await signIn(gateway)
        let bootstrap = await gateway.handle(get("/api/v1/bootstrap"))
        #expect(bootstrap.status == 200 && bootstrap.json["user"]?["username"] == "demo")
    }

    @Test func aThumbnailAndAPartOfAFile() async throws {
        let gateway = try gateway()
        await signIn(gateway)
        let thumb = await gateway.handle(get("/api/v1/documents/1/thumb?v=1"))
        guard case .stream = thumb.body else {
            Issue.record("a file has to be streamed")
            return
        }
        #expect(thumb.status == 200 && thumb.headers["Content-Type"] == "image/webp")
        let image = try await read(thumb)
        #expect(image.dropFirst(8).prefix(4) == Data("WEBP".utf8))
        #expect(thumb.headers["Content-Length"] == String(image.count))

        let whole = try await read(await gateway.handle(get("/api/v1/documents/1/preview")))
        #expect(whole.starts(with: Data("%PDF-".utf8)))
        var request = get("/api/v1/documents/1/preview")
        request.headers["Range"] = "bytes=5-14"
        let part = await gateway.handle(request)
        #expect(part.status == 206 && part.headers["Content-Length"] == "10")
        #expect(part.headers["Content-Range"] == "bytes 5-14/\(whole.count)")
        #expect(try await read(part) == whole[5..<15])

        request = get("/api/v1/documents/1/thumb")
        request.headers["If-None-Match"] = thumb.headers["ETag"]
        #expect(await gateway.handle(request).status == 304)
    }

    @Test func aLargeUploadAndItsTask() async throws {
        let gateway = try gateway()
        await signIn(gateway)
        var content = Data("%PDF-1.4 ".utf8)
        // Another one each time: Paperless-ngx refuses a file that it has already.
        content += Data(UUID().uuidString.utf8)
        content += Data((0..<20 * 1024 * 1024).map { UInt8(truncatingIfNeeded: $0 / 251) })
        let source = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try
            (Data(
                ("--b\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\nLarge\r\n"
                    + "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"März.pdf\"\r\n\r\n")
                    .utf8)
            + content + Data("\r\n--b--\r\n".utf8)).write(to: source)
        defer { try? FileManager.default.removeItem(at: source) }
        let accepted = await gateway.handle(
            GatewayRequest(
                method: "POST", target: "/api/v1/documents/upload",
                headers: [
                    "X-Requested-With": "SimplePaperless", "Content-Type": "multipart/form-data; boundary=b",
                ], body: .file(source)))
        #expect(accepted.status == 202)
        let id = try #require(accepted.json["task_id"]?.string)

        var task = JSONValue.null
        for _ in 0..<300 {
            task = await gateway.handle(get("/api/v1/tasks/\(id)")).json
            if ["success", "failure"].contains(task["status"]?.string) { break }
            try await Task.sleep(for: .milliseconds(200))
        }
        #expect(task["status"] == "success" && task["file_name"] == "März.pdf")
        let document = try #require(task["document_id"]?.int)
        let stored = await gateway.handle(get("/api/v1/documents/\(document)/download?original=true"))
        #expect(try await read(stored) == content)
    }

    @Test func aServerInTrouble() async throws {
        let gateway = try gateway(timeout: 1)
        await signIn(gateway)
        // Whatever happens in between, the next test needs a server that is well.
        do {
            // 3 seconds for every answer.
            try await trouble("slow")
            let start = ContinuousClock.now
            #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "502 paperless_unreachable")
            #expect(.now - start < .seconds(2.5))
            try await trouble("down")
            #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "502 paperless_unreachable")
            try await trouble("error")
            #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "502 paperless_error")
            try await trouble("revoked")
            #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "401 not_authenticated")
            #expect(store.load() == nil)
        } catch {
            try await trouble("none")
            throw error
        }
        try await trouble("none")
    }

    @Test func aServerThatIsNotThere() async throws {
        let port = try LoopbackServer { _, _ in }.port
        let response = try await gateway(url: "http://127.0.0.1:\(port)").handle(
            post("/api/v1/auth/login", #"{"token": "abc"}"#))
        #expect(response.outcome == "502 paperless_unreachable")
    }
}

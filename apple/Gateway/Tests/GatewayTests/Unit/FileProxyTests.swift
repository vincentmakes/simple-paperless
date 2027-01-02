import Foundation
import Testing

@testable import Gateway

/// The cases of `backend/tests/services/test_file_proxy.py`, without file slots and stalled readers, which the app
/// has not.
@Suite struct FileProxyTests {
    @Test(arguments: [
        ("Rechnung März.pdf", "Rechnung März.pdf"),
        ("a\"b\r\nSet-Cookie: x=1.pdf", "a_bSet-Cookie_ x=1.pdf"),
        ("../../etc/passwd", "_.._etc_passwd"),
        (#"C:\temp\x.pdf"#, "C__temp_x.pdf"),
        ("invoice\u{202E}fdp.exe", "invoicefdp.exe"),
        ("...", "fallback"),
        ("", "fallback"),
    ])
    func sanitizeFileName(raw: String, clean: String) {
        #expect(FileProxy.sanitizeFileName(raw, fallback: "fallback") == clean)
    }

    @Test func aLongNameKeepsItsExtension() {
        let long = String(repeating: "x", count: 400)
        let name = FileProxy.sanitizeFileName(long + ".pdf", fallback: "")
        #expect(name.count == 150 && name.hasSuffix("x.pdf"))
        // What is longer than ten characters is no extension.
        #expect(FileProxy.sanitizeFileName(long + ".elevenchars", fallback: "") == String(long.prefix(150)))
        #expect(FileProxy.sanitizeFileName("a." + long, fallback: "").count == 150)
    }

    @Test func contentDispositionHasAnASCIIAndAnEncodedName() {
        let header = FileProxy.contentDisposition(.attachment, "Rechnung März 日本.pdf")
        #expect(
            header == "attachment; filename=\"Rechnung Marz .pdf\"; "
                + "filename*=UTF-8''Rechnung%20M%C3%A4rz%20%E6%97%A5%E6%9C%AC.pdf")
        #expect(
            FileProxy.contentDisposition(.inline, "日本") == "inline; filename=\"document\"; "
                + "filename*=UTF-8''%E6%97%A5%E6%9C%AC")
    }

    @Test(arguments: [
        (#"inline; filename="a.pdf"; filename*=utf-8''M%C3%A4rz.pdf"#, "März.pdf"),
        (#"attachment; filename="a \"b\".pdf""#, #"a "b".pdf"#),
        ("attachment; filename=plain.pdf; size=3", "plain.pdf"),
        ("attachment; FILENAME = plain.pdf", "plain.pdf"),
        ("attachment", ""),
        ("", ""),
    ])
    func upstreamFileName(header: String, name: String) {
        #expect(FileProxy.upstreamFileName(header) == name)
    }

    // ── Its connection ───────────────────────────────────────────────────────

    @Test func onlyAFileIsMarkedAsOne() async {
        let paperless = FakePaperless(.text(200, "[]"))
        let gateway = Gateway(
            configuration: configuration(), transport: paperless,
            sessions: MemorySessionStore(Session(token: "t", username: "x")))
        for target in ["thumb", "preview", "download"] {
            _ = await gateway.handle(get("/api/v1/documents/1/\(target)"))
        }
        #expect(await paperless.requests.map(\.kind) == [.file, .file, .file])
        let form =
            "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a\"\r\n\r\nx\r\n--b--\r\n"
        _ = await gateway.handle(
            post(
                "/api/v1/documents/upload", form,
                ["X-Requested-With": "SimplePaperless", "Content-Type": "multipart/form-data; boundary=b"]))
        _ = await gateway.handle(get("/api/v1/documents/1"))
        #expect(await paperless.requests.dropFirst(3).map(\.kind) == [.call, .call])
    }

    // ── The stream ───────────────────────────────────────────────────────────

    private func gateway(
        _ released: Counter, status: Int = 200, headers: HeaderList = ["Content-Type": "application/pdf"],
        next: @escaping @Sendable () async throws -> Data? = { Data("x".utf8) }
    ) -> Gateway {
        struct Transport: UpstreamTransport {
            let response: @Sendable () -> UpstreamResponse
            func send(_ request: UpstreamRequest) async throws -> UpstreamResponse { response() }
        }
        return Gateway(
            configuration: configuration(),
            transport: Transport {
                UpstreamResponse(
                    status: status, headers: headers,
                    body: BodyStream(next: next, release: { released.increase() }))
            }, sessions: MemorySessionStore(Session(token: "t", username: "x")))
    }

    private let preview = get("/api/v1/documents/1/preview")

    @Test func upstreamIsReleasedWhenTheReaderGoesAway() async throws {
        let released = Counter()
        do {
            let response = await gateway(released).handle(preview)
            guard case .stream(let body) = response.body else {
                Issue.record("a file has to be streamed")
                return
            }
            #expect(released.value == 0)
            for try await _ in body { break }
        }
        #expect(released.value == 1)
        // Nor does anybody have to begin.
        do { _ = await gateway(released).handle(preview) }
        #expect(released.value == 2)
    }

    @Test func upstreamIsReleasedWhenItBreaks() async {
        let released = Counter()
        let response = await gateway(released, next: { throw UpstreamFailure.interrupted }).handle(preview)
        guard case .stream(let body) = response.body else {
            Issue.record("a file has to be streamed")
            return
        }
        await #expect(throws: UpstreamFailure.interrupted) { try await body.collect() }
        #expect(released.value == 1)
    }

    @Test(arguments: [304, 416, 204]) func anAnswerWithoutAFileIsReleasedAtOnce(status: Int) async {
        let released = Counter()
        let response = await gateway(
            released, status: status,
            headers: ["ETag": "\"1\"", "Content-Type": "text/html", "Content-Length": "9"]
        ).handle(preview)
        #expect(response.status == status && response.data.isEmpty && released.value == 1)
        #expect(response.headers["ETag"] == "\"1\"")
        #expect(response.headers["Content-Type"] == nil && response.headers["Content-Length"] == nil)
        #expect(response.headers["Cache-Control"] == "private, max-age=300")
    }

    @Test(arguments: [
        (403, "403 permission_denied"), (302, "502 paperless_error"), (500, "502 paperless_error"),
    ])
    func aRefusalIsReadAndReleased(status: Int, outcome: String) async {
        let released = Counter()
        let response = await gateway(released, status: status, next: { nil }).handle(preview)
        #expect(response.outcome == outcome && released.value == 1)
        #expect(response.headers["Cache-Control"] == "no-store")
    }
}

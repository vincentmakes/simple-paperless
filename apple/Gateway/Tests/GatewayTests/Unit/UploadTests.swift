import Foundation
import Testing

@testable import Gateway

@Suite struct UploadTests {
    private static let taskID: JSONValue = "395A384E-fbff-5f99-a7b5-79b37d71c1ee"

    /// Keeps what it was sent, which is gone afterwards, and then does what the test says.
    private actor Transport: UpstreamTransport {
        private(set) var forms: [(url: URL, type: String, data: Data)] = []
        private let answer: @Sendable () async throws -> UpstreamResponse

        init(_ answer: @escaping @Sendable () async throws -> UpstreamResponse) { self.answer = answer }

        func send(_ request: UpstreamRequest) async throws -> UpstreamResponse {
            guard case .file(let url) = request.body else {
                Issue.record("an upload has to be sent from a file")
                throw UpstreamFailure.interrupted
            }
            forms.append((url, request.headers["Content-Type"] ?? "", try Data(contentsOf: url)))
            return try await answer()
        }
    }

    /// A directory of its own for each test, so that what is left in it is seen.
    private func withDirectory(_ body: (URL) async throws -> Void) async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        try await body(directory)
    }

    private func gateway(_ transport: any UpstreamTransport, _ directory: URL) -> Gateway {
        Gateway(
            configuration: configuration(maxUploadMB: 2), transport: transport,
            sessions: MemorySessionStore(Session(token: "t", username: "x")), logger: nil,
            router: Router(),
            temporaryDirectory: directory)
    }

    private func form(_ content: Data, _ more: String = "") -> Data {
        Data("--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a:b.pdf\"\r\n\r\n".utf8)
            + content + Data("\r\n\(more)--b--\r\n".utf8)
    }

    private func upload(_ body: RequestBody) -> GatewayRequest {
        GatewayRequest(
            method: "POST", target: "/api/v1/documents/upload",
            headers: [
                "X-Requested-With": "SimplePaperless", "Content-Type": "multipart/form-data; boundary=b",
            ], body: body)
    }

    private func left(in directory: URL) -> [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? ["cannot be read"]
    }

    @Test func aFileOnDiskArrivesWholeAndNothingIsLeft() async throws {
        try await withDirectory { directory in
            let content = Data((0..<1_500_000).map { UInt8(truncatingIfNeeded: $0 &* 7 / 3) })
            let source = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            let tag = "--b\r\nContent-Disposition: form-data; name=\"tags\"\r\n\r\n 7\r\n"
            try form(content, tag).write(to: source)
            defer { try? FileManager.default.removeItem(at: source) }
            let transport = Transport {
                UpstreamResponse(status: 200, headers: [:], body: BodyStream([Self.taskID.encoded()]))
            }
            let response = await gateway(transport, directory).handle(upload(.file(source)))
            #expect(response.status == 202)
            #expect(response.json == ["task_id": "395a384e-fbff-5f99-a7b5-79b37d71c1ee"])
            let sent = try #require(await transport.forms.first)
            #expect(sent.url.deletingLastPathComponent().path == directory.path)
            let parts = try #require(Comparison.parts(of: sent.data, type: sent.type))
            #expect(
                parts == [
                    .init(name: "tags", data: Data("7".utf8)),
                    .init(
                        name: "document", fileName: "a_b.pdf", type: "application/octet-stream", data: content
                    ),
                ])
            #expect(left(in: directory).isEmpty)
            #expect(FileManager.default.fileExists(atPath: source.path))
        }
    }

    @Test(arguments: [
        (400, "{\"document\": [\"Bad type.\"]}", "400 validation_error"), (500, "", "502 paperless_error"),
        (200, "\"OK\"", "502 paperless_error"), (200, "null", "502 paperless_error"),
    ])
    func nothingIsLeftAfterARefusal(status: Int, answer: String, outcome: String) async throws {
        try await withDirectory { directory in
            let transport = Transport {
                UpstreamResponse(status: status, headers: [:], body: BodyStream([Data(answer.utf8)]))
            }
            let response = await gateway(transport, directory).handle(upload(.data(form(Data("x".utf8)))))
            #expect(response.outcome == outcome)
            #expect(await transport.forms.count == 1)
            #expect(left(in: directory).isEmpty)
        }
    }

    @Test(arguments: [true, false]) func nothingIsLeftAfterAFailure(whileReading: Bool) async throws {
        try await withDirectory { directory in
            let transport = Transport {
                if !whileReading { throw UpstreamFailure.timeout }
                return UpstreamResponse(
                    status: 200, headers: [:], body: BodyStream(next: { throw UpstreamFailure.interrupted }))
            }
            let response = await gateway(transport, directory).handle(upload(.data(form(Data("x".utf8)))))
            #expect(response.outcome == "502 paperless_unreachable")
            #expect(left(in: directory).isEmpty)
        }
    }

    @Test(.timeLimit(.minutes(1))) func nothingIsLeftAfterACancellation() async throws {
        try await withDirectory { directory in
            let waiting = Counter()
            let transport = Transport {
                waiting.increase()
                try await Task.sleep(for: .seconds(3600))
                throw UpstreamFailure.timeout
            }
            let gateway = gateway(transport, directory)
            let request = upload(.data(form(Data("x".utf8))))
            let uploading = Task { await gateway.handle(request) }
            while waiting.value == 0 { await Task.yield() }
            #expect(left(in: directory).count == 1)
            uploading.cancel()
            _ = await uploading.value
            #expect(left(in: directory).isEmpty)
        }
    }

    @Test func aDirectoryThatCannotBeWrittenIsAnError() async {
        let transport = Transport { throw UpstreamFailure.timeout }
        let nowhere = URL(fileURLWithPath: "/nowhere/\(UUID().uuidString)")
        let response = await gateway(transport, nowhere).handle(upload(.data(form(Data("x".utf8)))))
        #expect(response.outcome == "500 internal_error")
        #expect(await transport.forms.isEmpty)
    }

    // ── Without a form ───────────────────────────────────────────────────────

    /// A file as the share extension has it, in a directory that is not looked at.
    private func withFile(_ content: Data, _ body: (URL) async throws -> Void) async throws {
        try await withDirectory { directory in
            let file = directory.appendingPathComponent("shared")
            try content.write(to: file)
            try await body(file)
            #expect(try Data(contentsOf: file) == content)
        }
    }

    @Test func aFileWithoutAForm() async throws {
        try await withDirectory { directory in
            // Exactly as large as it may be.
            let content = Data((0..<2 * 1024 * 1024).map { UInt8(truncatingIfNeeded: $0 / 3) })
            try await withFile(content) { file in
                let transport = Transport {
                    UpstreamResponse(status: 200, headers: [:], body: BodyStream([Self.taskID.encoded()]))
                }
                let response = await gateway(transport, directory).upload(
                    fileAt: file, named: "../März\r\n.pdf")
                #expect(response.status == 202)
                #expect(response.json == ["task_id": "395a384e-fbff-5f99-a7b5-79b37d71c1ee"])
                #expect(response.headers["Cache-Control"] == "no-store")
                let sent = try #require(await transport.forms.first)
                #expect(
                    Comparison.parts(of: sent.data, type: sent.type) == [
                        .init(
                            name: "document", fileName: "_März.pdf", type: "application/octet-stream",
                            data: content)
                    ])
            }
            #expect(left(in: directory).isEmpty)
        }
    }

    @Test func aFileWithoutAFormThatIsRefused() async throws {
        try await withDirectory { directory in
            let transport = Transport {
                UpstreamResponse(
                    status: 400, headers: [:], body: BodyStream([Data(#"{"document": ["Bad type."]}"#.utf8)]))
            }
            let gateway = gateway(transport, directory)
            try await withFile(Data("x".utf8)) { file in
                let refused = await gateway.upload(fileAt: file, named: "a.pdf")
                #expect(refused.outcome == "400 validation_error")
                #expect(refused.json["detail"]?["fields"] == ["file": ["Bad type."]])
            }
            #expect(await transport.forms.count == 1)
            try await withFile(Data(count: 2 * 1024 * 1024 + 1)) { file in
                let link = file.deletingLastPathComponent().appendingPathComponent("link")
                try FileManager.default.createSymbolicLink(at: link, withDestinationURL: file)
                for source in [file, link] {
                    let tooLarge = await gateway.upload(fileAt: source, named: "a.pdf")
                    #expect(tooLarge.outcome == "413 file_too_large")
                    #expect(tooLarge.message == "The file is larger than 2 MB.")
                }
            }
            let missing = await gateway.upload(fileAt: directory.appendingPathComponent("x"), named: "a.pdf")
            #expect(missing.outcome == "500 internal_error")
            #expect(await transport.forms.count == 1)
            #expect(left(in: directory).isEmpty)
        }
    }

    @Test func aFileWithoutAFormNeedsASession() async throws {
        try await withDirectory { directory in
            try await withFile(Data("x".utf8)) { file in
                let transport = Transport {
                    UpstreamResponse(status: 401, headers: [:], body: BodyStream([]))
                }
                let sessions = MemorySessionStore()
                let gateway = Gateway(
                    configuration: configuration(), transport: transport, sessions: sessions, logger: nil,
                    router: Router(), temporaryDirectory: directory)
                let nobody = await gateway.upload(fileAt: file, named: "a.pdf")
                #expect(nobody.outcome == "401 not_authenticated" && nobody.message == "Please sign in.")
                #expect(await transport.forms.isEmpty)

                // A token that is no longer accepted ends the session here as well.
                sessions.save(Session(token: "old", username: "x"))
                let revoked = await gateway.upload(fileAt: file, named: "a.pdf")
                #expect(revoked.outcome == "401 not_authenticated" && sessions.load() == nil)
            }
            #expect(left(in: directory).isEmpty)
        }
    }

    /// Several mistakes at once: the one that Python reports comes first.
    @Test func theOrderOfTheChecks() async throws {
        try await withDirectory { directory in
            let gateway = gateway(Transport { throw UpstreamFailure.timeout }, directory)
            let large = Data(count: 2 * 1024 * 1024 + 1)
            let owner = "--b\r\nContent-Disposition: form-data; name=\"owner\"\r\n\r\n1\r\n"
            let text = "--b\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\n1\r\n"
            for (body, outcome, message) in [
                (form(large, owner), "413 file_too_large", "The file is larger than 2 MB."),
                (form(large, text), "422 invalid_request", "file: Field required"),
                (form(Data(), owner), "422 invalid_request", "owner: Extra inputs are not permitted"),
            ] {
                let response = await gateway.handle(upload(.data(body)))
                #expect(response.outcome == outcome && response.message == message)
            }
            #expect(left(in: directory).isEmpty)
        }
    }

    // ── Tasks ────────────────────────────────────────────────────────────────

    @Test(
        arguments: [
            (
                [
                    "task_id": "a", "status": "SUCCESS", "result": "Done", "related_document": "7",
                    "task_file_name": "f",
                ],
                ["task_id": "a", "status": "success", "message": "Done", "document_id": 7, "file_name": "f"]
            ),
            (
                [
                    "task_id": "a", "status": "failure",
                    "result_data": ["reason": "", "error_message": "Bad"],
                    "related_document_ids": [], "input_data": ["filename": "f"],
                ],
                [
                    "task_id": "a", "status": "failure", "message": "Bad", "document_id": .null,
                    "file_name": "f",
                ]
            ),
            (
                ["task_id": "a", "status": "revoked", "related_document_ids": [3, 4]],
                ["task_id": "a", "status": "failure", "message": .null, "document_id": 3, "file_name": .null]
            ),
            (
                [
                    "task_id": "a", "status": "NEW", "result_data": ["document_id": 5],
                    "related_document": .null,
                ],
                ["task_id": "a", "status": "pending", "message": .null, "document_id": 5, "file_name": .null]
            ),
        ] as [(JSONValue, JSONValue)])
    func tasksOfBothGenerations(raw: JSONValue, task: JSONValue) async throws {
        #expect(try TaskMapper.task(raw) == task)
        for answer: JSONValue in [[raw], ["count": 1, "results": [raw]]] {
            #expect(await ask(answer).json == task)
        }
    }

    @Test(
        arguments: [
            ([], "404 not_found"), (["results": []], "404 not_found"), ([:], "404 not_found"),
            (.null, "502 paperless_error"), ("x", "502 paperless_error"), ([1], "502 paperless_error"),
            ([["status": "SUCCESS"]], "502 paperless_error"),
        ] as [(JSONValue, String)])
    func answersWithoutATask(answer: JSONValue, outcome: String) async {
        #expect(await ask(answer).outcome == outcome)
    }

    private func ask(_ answer: JSONValue) async -> GatewayResponse {
        await gateway(FakePaperless(.json(200, answer)), FileManager.default.temporaryDirectory).handle(
            get("/api/v1/tasks/395a384e-fbff-5f99-a7b5-79b37d71c1ee"))
    }

    @Test func aVersionThatIsOnlyInTheHeader() async {
        for version: JSONValue in ["", .null] {
            let answer: JSONValue = ["user": ["id": 1, "username": "x"], "settings": ["version": version]]
            let gateway = Gateway(
                configuration: configuration(),
                transport: FakePaperless(.json(200, answer, ["X-Version": "3.4.0"])),
                sessions: MemorySessionStore(Session(token: "t", username: "x")))
            #expect(await gateway.handle(get("/api/v1/bootstrap")).outcome == "502 paperless_too_old")
        }
    }
}

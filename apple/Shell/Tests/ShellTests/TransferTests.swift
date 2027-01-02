import Foundation
import Gateway
import Testing

@testable import Shell

#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

@Suite struct RequestBodyFileTests {
    private let folder = Folder()
    private var files: TemporaryFiles { TemporaryFiles(root: folder.url.appendingPathComponent("tmp")) }

    private func request(_ stream: InputStream? = nil, _ data: Data? = nil) -> URLRequest {
        var request = URLRequest(url: appURL("/api/v1/documents/upload"))
        request.httpMethod = "POST"
        if let stream { request.httpBodyStream = stream }
        if let data { request.httpBody = data }
        return request
    }

    @Test func aStreamGoesThroughAFile() async throws {
        let data = Data((0..<3_000_000).map { UInt8(truncatingIfNeeded: $0 &* 31) })
        let body = try await RequestBodyFile(
            of: request(InputStream(data: data)), in: files, limit: 10_000_000)
        guard case .file(let url) = body.body else { return #expect(Bool(false)) }
        #expect(try Data(contentsOf: url) == data)
        body.remove()
        #expect(folder.contents == ["tmp"])
    }

    @Test func aSmallBodyStaysInMemory() async throws {
        let body = try await RequestBodyFile(of: request(nil, Data("{}".utf8)), in: files, limit: 10)
        #expect(body.body == .data(Data("{}".utf8)))
        #expect(try await RequestBodyFile(of: request(), in: files, limit: 10).body == .none)
        #expect(folder.contents == [])
    }

    /// The gateway has to see that it is too long.
    @Test func anEndlessStreamIsCutOffAboveTheLimit() async throws {
        let body = try await RequestBodyFile(
            of: request(InputStream(data: Data(count: 2_000_000))), in: files, limit: 1_000_000)
        defer { body.remove() }
        guard case .file(let url) = body.body else { return #expect(Bool(false)) }
        let size = try Data(contentsOf: url).count
        #expect(size > 1_000_000 && size < 1_500_000)
    }

    @Test func aStreamThatFailsLeavesNothing() async {
        let missing = InputStream(url: folder.url.appendingPathComponent("missing"))!
        await #expect(throws: (any Error).self) {
            try await RequestBodyFile(of: request(missing), in: files, limit: 10)
        }
        #expect(folder.contents == ["tmp"])
    }

    @Test func aCancelledRequestLeavesNothing() async {
        let (files, folder) = (files, folder)
        let task = Task {
            withUnsafeCurrentTask { $0?.cancel() }
            var request = URLRequest(url: appURL("/"))
            request.httpBodyStream = InputStream(data: Data(count: 1000))
            _ = try await RequestBodyFile(of: request, in: files, limit: 10_000)
        }
        await #expect(throws: CancellationError.self) { try await task.value }
        #expect(folder.contents == ["tmp"])
    }
}

@Suite struct DownloadedFileTests {
    private let folder = Folder()
    private var files: TemporaryFiles { TemporaryFiles(root: folder.url.appendingPathComponent("tmp")) }

    @Test func itHasItsRealNameAndBytes() async throws {
        let response = ShellResponse(
            status: 200,
            headers: ["Content-Disposition": "attachment; filename*=UTF-8''B%C3%BCro.pdf"],
            body: .stream(BodyStream([Data("%P".utf8), Data("DF".utf8)])))
        let file = try await DownloadedFile(saving: response, in: files)
        #expect(file.url.lastPathComponent == "Büro.pdf")
        #expect(try Data(contentsOf: file.url) == Data("%PDF".utf8))
        file.remove()
        #expect(folder.contents == ["tmp"])
    }

    @Test func anErrorIsNoFile() async {
        let released = Box(0)
        let response = ShellResponse(
            status: 401, body: .stream(BodyStream([], release: { released.update { $0 += 1 } })))
        await #expect(throws: DownloadedFile.Refused(status: 401)) {
            try await DownloadedFile(saving: response, in: files)
        }
        #expect(released.value == 1)
        #expect(folder.contents == [])
    }

    @Test func aDownloadThatBreaksOffLeavesNothing() async {
        let response = ShellResponse(
            status: 200, body: .stream(BodyStream(next: { throw UpstreamFailure.interrupted })))
        await #expect(throws: UpstreamFailure.interrupted) {
            try await DownloadedFile(saving: response, in: files)
        }
        #expect(folder.contents == ["tmp"])
    }

    @Test func theStartOfTheAppClearsUp() throws {
        folder.write("left", to: "tmp/x/Letter.pdf")
        files.removeAll()
        #expect(folder.contents == [])
        #expect(try files.newFile() != files.newFile())
    }
}

@Suite struct TemporaryFilesTests {
    private let folder = Folder()

    /// The gateway leaves the form of an upload behind when the process ends in the middle of it.
    @Test func theFormsOfUploadsGoWithTheRest() {
        let files = TemporaryFiles(root: folder.url.appendingPathComponent("tmp"))
        let uploads = files.uploads()
        #expect(uploads.deletingLastPathComponent().path == files.root.path)
        #expect(folder.contents == ["tmp", "tmp/uploads"])

        folder.write("somebody's letter", to: "tmp/uploads/upload-1")
        // Asking again, as for another server, leaves an upload that is under way alone.
        #expect(files.uploads() == uploads)
        #expect(folder.contents == ["tmp", "tmp/uploads", "tmp/uploads/upload-1"])

        files.removeAll()
        #expect(folder.contents == [])
        #expect(files.uploads() == uploads)
        #expect(folder.contents == ["tmp", "tmp/uploads"])
    }
}

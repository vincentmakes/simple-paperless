import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct ShareQueueTests {
    private let root = Folder()
    private let log = Box<[String]>([])
    private let list = Box(ShareList(names: []))

    private func run(
        _ count: Int, fetch: @escaping ShareQueue.Fetch, send: @escaping ShareQueue.Send
    ) async throws {
        list.update { $0 = ShareList(names: (0..<count).map(String.init)) }
        let queue = ShareQueue(folder: try ShareFolder(in: root.url), fetch: fetch, send: send)
        await queue.run(count: count) { change in list.update { $0.apply(change) } }
    }

    private func write(_ position: Int, _ place: URL) throws -> SharedFile {
        log.update { $0.append("fetch \(position)") }
        return try SharedFile(writing: Data("\(position)".utf8), into: place, name: "\(position).pdf")
    }

    @Test func oneAfterTheOther() async throws {
        let (log, list, root) = (log, list, root)
        try await run(3, fetch: write) { file in
            log.update { $0.append("send \(file.name)") }
            #expect(list.value.entries.filter { $0.state == .sending }.map(\.name) == [file.name])
            await Task.yield()
            // One copy at a time, and the folder of the share around it.
            #expect(root.contents.filter { $0.hasSuffix("/file") }.count == 1)
            log.update { $0.append("sent \(file.name)") }
            return .sent
        }
        #expect(
            log.value == (0..<3).flatMap { ["fetch \($0)", "send \($0).pdf", "sent \($0).pdf"] })
        #expect(list.value.isAllSent && list.value.isFinished)
        #expect(root.contents.isEmpty)
    }

    @Test func aFailureDoesNotStopTheNextOnes() async throws {
        let log = log
        try await run(4) { position, place in
            if position == 1 { throw SharedFile.NotAFile() }
            return try write(position, place)
        } send: { file in
            log.update { $0.append(file.name) }
            return file.name == "0.pdf" ? .failed(.tooLarge) : .sent
        }
        #expect(list.value.entries.map(\.state) == [.failed(.tooLarge), .failed(.unreadable), .sent, .sent])
        #expect(list.value.isFinished && !list.value.isAllSent)
        #expect(root.contents.isEmpty)
    }

    @Test func cancellingWhileAFileIsSent() async throws {
        let isSending = Arrival<Void>()
        let task = Task {
            try await run(3, fetch: write) { file in
                if file.name == "0.pdf" { return .sent }
                isSending.resolve(.success(()))
                try? await Task.sleep(for: .seconds(60))
                return .failed(.other)
            }
        }
        try await isSending.value()
        task.cancel()
        try await task.value
        #expect(list.value.entries.map(\.state) == [.sent, .cancelled, .cancelled])
        #expect(log.value == ["fetch 0", "fetch 1"])
        #expect(root.contents.isEmpty)
    }

    /// The system may never call back, or only after minutes.
    @Test func cancellingWhileAFileIsFetched() async throws {
        let (isFetching, never) = (Arrival<URL>(), Arrival<SharedFile>())
        let task = Task {
            try await run(2) { _, place in
                isFetching.resolve(.success(place))
                return try await never.value()
            } send: { _ in
                .sent
            }
        }
        let place = try await isFetching.value()
        task.cancel()
        try await task.value
        #expect(list.value.entries.map(\.state) == [.cancelled, .cancelled])
        // What arrives too late has nowhere to go.
        #expect(throws: (any Error).self) {
            try SharedFile(writing: Data(), into: place, name: "late.pdf")
        }
        #expect(root.contents.isEmpty)
    }

    @Test func aFileThatArrivedStaysSentWhenTheShareIsCancelled() async throws {
        let isSending = Arrival<Void>()
        let task = Task {
            try await run(2, fetch: write) { _ in
                isSending.resolve(.success(()))
                try? await Task.sleep(for: .seconds(60))
                return .sent
            }
        }
        try await isSending.value()
        task.cancel()
        try await task.value
        #expect(list.value.entries.map(\.state) == [.sent, .cancelled])
    }
}

@Suite struct ArrivalTests {
    @Test func theFirstOneCounts() async throws {
        let early = Arrival<Int>()
        early.resolve(.success(1))
        early.resolve(.success(2))
        #expect(try await early.value() == 1)

        let late = Arrival<Int>()
        Task {
            try await Task.sleep(for: .milliseconds(20))
            late.resolve(.success(3))
            late.resolve(.failure(SharedFile.NotAFile()))
        }
        #expect(try await late.value() == 3)
    }
}

@Suite struct ShareFolderTests {
    private let root = Folder()

    @Test func whatIsOldIsClearedAway() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let old = try ShareFolder(in: root.url, at: now.addingTimeInterval(-25 * 60 * 60))
        // Another share, which may still be under way.
        let other = try ShareFolder(in: root.url, at: now.addingTimeInterval(-60 * 60))
        root.write("x", to: "not-ours")
        root.write("x", to: "share-unknown/file")
        let new = try ShareFolder(in: root.url, at: now)
        #expect(!FileManager.default.fileExists(atPath: old.url.path))
        for folder in [other, new] { #expect(FileManager.default.fileExists(atPath: folder.url.path)) }
        #expect(root.contents.contains("not-ours") && root.contents.contains("share-unknown/file"))
        new.remove()
        #expect(!FileManager.default.fileExists(atPath: new.url.path))
    }
}

@Suite struct SharedFileTests {
    private let root = Folder()

    @Test func itIsACopyOfTheFileItself() throws {
        let source = root.write("text", to: "theirs/a.txt")
        let link = root.url.appendingPathComponent("link")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: source)
        for (position, place) in [source, link].enumerated() {
            let folder = root.url.appendingPathComponent("\(position)")
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = try SharedFile(copying: place, into: folder, name: "a.txt")
            try Data("changed".utf8).write(to: source)
            #expect(try String(contentsOf: file.url, encoding: .utf8) == "text")
            try Data("text".utf8).write(to: source)
        }
    }

    @Test func aFolderIsRefused() throws {
        root.write("x", to: "a.pages/content")
        #expect(throws: SharedFile.NotAFile.self) {
            try SharedFile(
                copying: root.url.appendingPathComponent("a.pages"), into: root.url, name: "a.pages")
        }
    }
}

@Suite struct SharedTypeTests {
    @Test func theTypeThatIsAskedFor() {
        let cases: [([String], SharedType.Source?)] = [
            (["com.adobe.pdf"], .file("com.adobe.pdf")),
            (["public.heic", "public.jpeg"], .file("public.jpeg")),
            (["public.heic"], .file("public.heic")),
            (["com.apple.iwork.pages.sffpages", "com.adobe.pdf"], .file("com.adobe.pdf")),
            (["public.file-url", "public.plain-text"], .file("public.plain-text")),
            (["public.file-url", "public.url"], .object("public.file-url")),
            (["com.apple.live-photo-bundle", "public.heic"], .file("public.heic")),
            (["public.image"], .object("public.image")),
            (["public.image", "public.png"], .file("public.png")),
            (["public.url"], nil),
            ([], nil),
        ]
        for (types, source) in cases { #expect(SharedType.source(among: types) == source, "\(types)") }
    }

    @Test func theName() throws {
        let date = Date(timeIntervalSince1970: 1_773_065_100)
        let utc = try #require(TimeZone(identifier: "UTC"))
        func name(
            _ suggested: String?, _ original: String?, _ type: String, usual: String? = nil
        ) -> String {
            SharedName.make(
                suggested: suggested, original: original, type: type, usualEnding: usual, at: date, in: utc)
        }
        let (pdf, jpeg, data) = ("com.adobe.pdf", "public.jpeg", "public.data")
        #expect(name("Invoice", "Invoice.pdf", pdf) == "Invoice.pdf")
        #expect(name("Invoice.pdf", "Invoice.pdf", pdf) == "Invoice.pdf")
        #expect(name("Invoice.PDF", nil, pdf) == "Invoice.PDF")
        #expect(name("Invoice 2026.03", nil, pdf) == "Invoice 2026.03.pdf")
        #expect(name("a.b", nil, pdf) == "a.b.pdf")
        #expect(name(nil, "Letter.pdf", pdf) == "Letter.pdf")
        #expect(name("IMG_1.jpeg", "IMG_1.jpeg", jpeg) == "IMG_1.jpeg")
        #expect(name("IMG_1.JPG", "x.jpeg", jpeg) == "IMG_1.JPG")
        #expect(name("IMG_1.HEIC", nil, jpeg) == "IMG_1.jpg")
        #expect(name("report.docx", "report.docx", data) == "report.docx")
        #expect(name("report.pdf", "made-up.bin", data) == "report.pdf")
        #expect(name("report", nil, "com.example.text", usual: "txt") == "report.txt")
        #expect(name("report", nil, data) == "report")
        #expect(name(".hidden", nil, pdf) == ".hidden.pdf")
        // Nobody has a name for it.
        let uuid = "6C2F1A0E-3E0B-4C55-9D5C-0C7D0A4B1F11"
        #expect(name(nil, "\(uuid).jpeg", jpeg) == "Picture 2026-03-09 14.05.jpeg")
        #expect(name("  ", nil, "public.image") == "Picture 2026-03-09 14.05")
        #expect(name(nil, nil, pdf) == "Document 2026-03-09 14.05.pdf")
    }
}

@Suite struct ShareSenderTests {
    private let root = Folder()
    private let session = Session(token: "secret", username: "demo")

    private func sender(
        _ sessions: any SessionStore, address: String? = "https://paperless.example.com",
        answer: @escaping @Sendable (UpstreamRequest) async throws -> UpstreamResponse = { _ in .json("{}") }
    ) throws -> ShareSender? {
        try ShareSender(
            address: address, sessions: { _ in sessions }, transport: StubTransport(answer: answer),
            appVersion: "1.0.0", temporaryDirectory: root.url, logger: nil)
    }

    private func file() -> SharedFile {
        SharedFile(url: root.write("%PDF", to: "place/file"), name: "Invoice.pdf")
    }

    @Test func itSendsAsTheUserOfTheApp() async throws {
        let root = root
        let (requests, forms) = (Box<[UpstreamRequest]>([]), Box<[String]>([]))
        let sender = try #require(
            try sender(MemorySessionStore(session)) { request in
                requests.update { $0.append(request) }
                if case .file(let form) = request.body {
                    // Where the extension clears away what it has left behind.
                    #expect(form.path.hasPrefix(root.url.path))
                    forms.update { $0.append((try? String(contentsOf: form, encoding: .utf8)) ?? "") }
                }
                return .json(#""8a4f0a51-3a35-4f9e-a2f8-6d3a0d2f8f11""#)
            })
        #expect(await sender.send(file()) == .sent)
        let request = try #require(requests.value.first)
        #expect(requests.value.count == 1 && request.url.host == "paperless.example.com")
        #expect(request.headers["Authorization"] == "Token secret")
        #expect(forms.value.first?.contains(#"filename="Invoice.pdf""#) == true)
        #expect(root.contents == ["place", "place/file"])
    }

    @Test func nobodyIsSignedIn() throws {
        #expect(try sender(MemorySessionStore()) == nil)
        #expect(try sender(MemorySessionStore(session), address: nil) == nil)
        #expect(try sender(MemorySessionStore(session), address: "http://example.com") == nil)
        #expect(throws: Locked.self) { try sender(Locked()) }
    }

    @Test func aRevokedTokenLeavesTheSessionToTheApp() async throws {
        let store = MemorySessionStore(session)
        let sender = try #require(try sender(store) { _ in .json("{}", status: 401) })
        #expect(await sender.send(file()) == .failed(.signedOut))
        #expect(store.load() == session)
        let readOnly = ReadOnlySessions(store: store)
        #expect(throws: ReadOnlySessions.NotHere.self) {
            try readOnly.save(Session(token: "x", username: "x"))
        }
        #expect(store.load() == session)
    }

    /// What Paperless-ngx says, all the way to the sentence that is shown.
    @Test func whatPaperlessAnswers() async throws {
        for (status, body, failure) in [
            (403, "{}", ShareFailure.notAllowed), (413, "", .tooLarge),
            (
                400, #"{"document": ["File type text/csv not supported"]}"#,
                .refused("File type text/csv not supported")
            ),
            (500, "", .other), (302, "", .other),
        ] {
            let sender = try #require(
                try sender(MemorySessionStore(session)) { _ in .json(body, status: status) })
            #expect(await sender.send(file()) == .failed(failure), "\(status)")
        }
        for failure in [UpstreamFailure.unreachable, .timeout, .interrupted] {
            let sender = try #require(try sender(MemorySessionStore(session)) { _ in throw failure })
            #expect(await sender.send(file()) == .failed(.unreachable))
        }
    }

    @Test func anAnswerInAnotherShape() {
        #expect(ShareOutcome(status: 202, body: Data()) == .sent)
        #expect(ShareOutcome(status: 200, body: Data("<html>".utf8)) == .failed(.other))
        #expect(ShareOutcome(status: 403, body: Data("<html>".utf8)) == .failed(.other))
        let empty = Data(#"{"detail": {"code": "validation_error", "message": ""}}"#.utf8)
        #expect(ShareOutcome(status: 400, body: empty) == .failed(.other))
    }

    private struct Locked: SessionStore, Error {
        func load() throws -> Session? { throw self }
        func save(_ session: Session) throws { throw self }
        func clear() throws { throw self }
    }
}

@Suite struct KeychainGroupTests {
    @Test func onlyAGroupWithATeam() {
        let group = "ABCDE12345.me.verdet.simplepaperless"
        #expect(KeychainGroup.name(in: group) == group)
        for none in [
            nil, "", "me.verdet.simplepaperless", "ABCDE12345.", "ABCDE12345",
            "$(AppIdentifierPrefix)me.verdet.simplepaperless",
        ] {
            #expect(KeychainGroup.name(in: none) == nil)
        }
    }
}

import Foundation
import Gateway

/// Bodies of requests that the page hands over in pieces, before the request itself, which then only names one
/// (``header``).
///
/// WebKit drops the bytes of a `Blob` or `File` from a request to a scheme of an app, so a form with a file would
/// arrive without it. Plain bytes do arrive, and these are what the pieces are made of. The side of the page is
/// `stageBody` in `frontend/src/lib/nativeShell.ts`.
///
/// An actor for the same reasons as ``Inbox``. Nothing in it waits in the middle, so that two pieces of one body
/// cannot be mixed.
public actor Outbox {
    /// Names the body of a request that has none of its own.
    public static let header = "X-Shell-Body"
    /// Where the page asks for an id. The pieces go to this, a slash and the id.
    public static let path = "/shell/outbox"

    public static let lifetime: TimeInterval = 10 * 60
    /// The page sends one file after the other. The others are for what it has left behind, for example by loading
    /// itself anew.
    public static let maxBodies = 4

    enum Refusal: Error, Equatable {
        case tooMany
        case unknown
        case tooLarge
    }

    private struct Entry {
        let url: URL
        var size = 0
        var touched: Date
    }

    private let directory: URL
    private let now: @Sendable () -> Date
    private var entries: [String: Entry] = [:]
    private var isPrepared = false

    /// - Parameter directory: Belongs to the outbox alone. What an earlier run of the app has left there is
    ///   deleted with the first body.
    public init(directory: URL, now: @escaping @Sendable () -> Date = { Date() }) {
        self.directory = directory
        self.now = now
    }

    /// Makes place for a body and gives its id. An older one never has to go for it: it may be half of a document
    /// that is on its way.
    func begin() throws -> String {
        try prepareDirectory()
        removeExpired()
        guard entries.count < Self.maxBodies else { throw Refusal.tooMany }
        let id = OneTimeID.make()
        let url = directory.appendingPathComponent(id)
        // For nobody else on the computer: a document lies in it for a moment.
        guard
            FileManager.default.createFile(
                atPath: url.path, contents: nil, attributes: [.posixPermissions: 0o600])
        else { throw CocoaError(.fileWriteUnknown) }
        entries[id] = Entry(url: url, touched: now())
        // Nobody may ever ask again, so this cannot wait for the next call alone.
        Task { [weak self] in
            while let rest = await self?.timeLeft(for: id) {
                try? await Task.sleep(for: .seconds(rest + 1))
            }
        }
        return id
    }

    /// Adds the next piece and gives the size of the whole so far, which the page compares with what it has sent.
    /// If a piece cannot be added, the body is dropped: with a gap in it, it is of no use.
    ///
    /// - Parameter limit: What the gateway takes at most.
    func append(_ id: String, _ piece: RequestBody, limit: Int) throws -> Int {
        removeExpired()
        guard let entry = entries[id] else { throw Refusal.unknown }
        do {
            let size = entry.size + (try piece.size())
            guard size <= limit else { throw Refusal.tooLarge }
            try Self.write(piece, to: entry.url)
            entries[id] = Entry(url: entry.url, size: size, touched: now())
            return size
        } catch {
            drop(id)
            throw error
        }
    }

    /// The file with the body, the first time; `nil` ever after. Whoever takes it deletes it.
    func take(_ id: String) -> (file: URL, size: Int)? {
        removeExpired()
        return entries.removeValue(forKey: id).map { ($0.url, $0.size) }
    }

    /// Deletes a body that nobody needs any more. Nothing happens if there is none.
    func drop(_ id: String) {
        guard let entry = entries.removeValue(forKey: id) else { return }
        try? FileManager.default.removeItem(at: entry.url)
    }

    /// Forgets everything, for example because another person signs in.
    public func removeAll() {
        for id in entries.keys { drop(id) }
    }

    private func removeExpired() {
        let limit = now().addingTimeInterval(-Self.lifetime)
        for (id, entry) in entries where entry.touched <= limit { drop(id) }
    }

    /// In seconds; `nil` if the body is gone, or goes now.
    private func timeLeft(for id: String) -> TimeInterval? {
        removeExpired()
        return entries[id].map { Self.lifetime - now().timeIntervalSince($0.touched) }
    }

    private static func write(_ piece: RequestBody, to url: URL) throws {
        let target = try FileHandle(forWritingTo: url)
        defer { try? target.close() }
        try target.seekToEnd()
        switch piece {
        case .none: break
        case .data(let data): try target.write(contentsOf: data)
        case .file(let file):
            let source = try FileHandle(forReadingFrom: file)
            defer { try? source.close() }
            while let chunk = try source.read(upToCount: FileChunks.size), !chunk.isEmpty {
                try target.write(contentsOf: chunk)
            }
        }
    }

    private func prepareDirectory() throws {
        guard !isPrepared else { return }
        try? FileManager.default.removeItem(at: directory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        isPrepared = true
    }
}

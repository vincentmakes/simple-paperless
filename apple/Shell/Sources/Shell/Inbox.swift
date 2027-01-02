import Foundation
import Gateway

/// A file that is waiting for the page: what the page is told about it.
public struct InboxFile: Sendable, Equatable {
    public let id: String
    public let name: String
    public let type: String
    public let size: Int
}

/// Files that the app hands to the page, such as a scan. Each can be fetched once, at
/// `/shell/inbox/<id>`, and is deleted from the disk afterwards, or after ten minutes if nobody comes.
///
/// An actor and not a lock: it moves and deletes files, which should neither block the thread of the
/// user interface nor be done twice at the same time.
public actor Inbox {
    public static let lifetime: TimeInterval = 10 * 60

    private struct Entry {
        let file: InboxFile
        let url: URL
        let since: Date
    }

    private let directory: URL
    private let now: @Sendable () -> Date
    private var entries: [String: Entry] = [:]

    /// - Parameter directory: Belongs to the inbox alone. What an earlier run of the app has left there is
    ///   deleted with the first file.
    public init(directory: URL, now: @escaping @Sendable () -> Date = { Date() }) {
        self.directory = directory
        self.now = now
    }

    /// Takes the file over: it is moved, and the inbox deletes it.
    public func add(fileAt url: URL, name: String, type: String) throws -> InboxFile {
        try prepareDirectory()
        removeExpired()
        let id = Self.newID()
        let place = directory.appendingPathComponent(id)
        try FileManager.default.moveItem(at: url, to: place)
        let size = try FileManager.default.attributesOfItem(atPath: place.path)[.size] as? NSNumber
        let file = InboxFile(id: id, name: name, type: type, size: size?.intValue ?? 0)
        entries[id] = Entry(file: file, url: place, since: now())
        // Nobody may ever ask again, so this cannot wait for the next call alone.
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(Self.lifetime + 1))
            await self?.removeExpired()
        }
        return file
    }

    /// The file and its bytes, the first time; `nil` ever after. It is deleted when the bytes have been read,
    /// or when nobody holds the stream any more.
    public func take(_ id: String) -> (file: InboxFile, body: BodyStream)? {
        removeExpired()
        guard let entry = entries.removeValue(forKey: id) else { return nil }
        let url = entry.url
        let body = FileChunks.stream(of: url) { try? FileManager.default.removeItem(at: url) }
        return (entry.file, body)
    }

    /// Forgets everything, for example because another person signs in.
    public func removeAll() {
        for entry in entries.values { try? FileManager.default.removeItem(at: entry.url) }
        entries = [:]
    }

    func removeExpired() {
        let limit = now().addingTimeInterval(-Self.lifetime)
        for (id, entry) in entries where entry.since <= limit {
            try? FileManager.default.removeItem(at: entry.url)
            entries[id] = nil
        }
    }

    private var isPrepared = false

    private func prepareDirectory() throws {
        guard !isPrepared else { return }
        try? FileManager.default.removeItem(at: directory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        isPrepared = true
    }

    /// 192 bits from the system's generator, so that no script could guess it. URL-safe Base64, which fits the
    /// pattern that the page checks: `^[A-Za-z0-9_-]{1,64}$`.
    private static func newID() -> String {
        var generator = SystemRandomNumberGenerator()
        let bytes = (0..<24).map { _ in UInt8.random(in: .min ... .max, using: &generator) }
        return Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    }
}

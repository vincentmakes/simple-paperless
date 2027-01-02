import Foundation

/// The folder of one share, for the copies of the files and the forms made of them. Everything in it is somebody's
/// document, so it goes away with the share.
///
/// The system may end an extension at any time, and there can be two at once. So what was left behind is cleared
/// away by a later one, but only if it is so old that nobody can be using it. Its age is in the name, because
/// reading the dates of files is something that an app has to declare to Apple.
public struct ShareFolder: Sendable {
    static let prefix = "share-"
    static let maxAge: TimeInterval = 24 * 60 * 60

    public let url: URL

    public init(in root: URL = FileManager.default.temporaryDirectory, at now: Date = Date()) throws {
        Self.removeLeftovers(in: root, at: now)
        let name = "\(Self.prefix)\(Int(now.timeIntervalSince1970))-\(UUID().uuidString)"
        url = root.appendingPathComponent(name)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    }

    public func remove() {
        try? FileManager.default.removeItem(at: url)
    }

    private static func removeLeftovers(in root: URL, at now: Date) {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
        for name in names where name.hasPrefix(prefix) {
            let digits = name.dropFirst(prefix.count).prefix { $0 != "-" }
            guard let since = TimeInterval(digits), now.timeIntervalSince1970 - since > maxAge else {
                continue
            }
            try? FileManager.default.removeItem(at: root.appendingPathComponent(name))
        }
    }
}

import Foundation

/// The one folder for what the app keeps on disk for a moment: uploads, downloads, scans. They are somebody's
/// documents, so whatever a crash has left is deleted at the next start.
public struct TemporaryFiles: Sendable {
    public let root: URL

    public init(root: URL = FileManager.default.temporaryDirectory.appendingPathComponent("shell")) {
        self.root = root
    }

    public var inbox: URL { root.appendingPathComponent("inbox") }
    public var outbox: URL { root.appendingPathComponent("outbox") }

    /// The folder for the forms of uploads, which the gateway expects to be there: ask for it again after
    /// `removeAll()`. If it cannot be made, only uploads fail, and the app still shows documents.
    public func uploads() -> URL {
        let folder = root.appendingPathComponent("uploads", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    /// For the start of the app, before anything else uses the folder.
    public func removeAll() {
        try? FileManager.default.removeItem(at: root)
    }

    /// An address for a new file. The folder is there; the file is not yet.
    public func newFile() throws -> URL {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        return root.appendingPathComponent(UUID().uuidString)
    }

    /// An empty folder of its own, for a file whose name matters.
    public func newFolder() throws -> URL {
        let folder = root.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }
}

import Foundation

/// A file that was shared: a copy of our own, and the name that it gets in Paperless-ngx.
public struct SharedFile: Sendable, Equatable {
    public struct NotAFile: Error {
        public init() {}
    }

    public let url: URL
    public let name: String

    public init(url: URL, name: String) {
        self.url = url
        self.name = name
    }

    /// Copies what another app has handed over, which may be gone or changed a moment later. It is never read into
    /// memory, of which an extension has little.
    public init(copying source: URL, into folder: URL, name: String) throws {
        // A copy of a link would still lead to the other app's file.
        let source = source.resolvingSymlinksInPath()
        var isFolder: ObjCBool = false
        // A folder, or a document that is one, such as those of Pages.
        if FileManager.default.fileExists(atPath: source.path, isDirectory: &isFolder), isFolder.boolValue {
            throw NotAFile()
        }
        url = folder.appendingPathComponent("file")
        self.name = name
        try FileManager.default.copyItem(at: source, to: url)
    }

    /// For what an app hands over as bytes and not as a file, such as a screenshot that was never saved.
    public init(writing data: Data, into folder: URL, name: String) throws {
        url = folder.appendingPathComponent("file")
        self.name = name
        try data.write(to: url)
    }
}

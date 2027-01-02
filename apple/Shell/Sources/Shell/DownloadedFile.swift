import Foundation
import Gateway

/// A document that was downloaded, in a folder of its own, so that it can have its real name.
public struct DownloadedFile: Sendable, Equatable {
    /// The gateway has refused it, or the server did not answer.
    public struct Refused: Error, Equatable {
        public let status: Int
    }

    public let url: URL

    /// Writes an answer to disk, piece by piece.
    public init(saving response: ShellResponse, in files: TemporaryFiles) async throws {
        guard response.status == 200 else {
            response.chunks().release()
            throw Refused(status: response.status)
        }
        let name = ContentDisposition.fileName(in: response.headers["Content-Disposition"] ?? "")
        let folder = try files.newFolder()
        url = folder.appendingPathComponent(name ?? "document")
        do {
            try Data().write(to: url)
            let handle = try FileHandle(forWritingTo: url)
            defer { try? handle.close() }
            for try await chunk in response.chunks() { try handle.write(contentsOf: chunk) }
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
    }

    public func remove() {
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
    }
}

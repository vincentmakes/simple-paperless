import Foundation
import Gateway

/// A file as a stream.
enum FileChunks {
    static let size = 256 * 1024

    static func stream(
        of url: URL, release: @escaping @Sendable () -> Void = {}
    ) -> BodyStream {
        let reader = Reader(url)
        return BodyStream(next: { try await reader.next() }, release: release)
    }

    private actor Reader {
        private let url: URL
        private var handle: FileHandle?

        init(_ url: URL) { self.url = url }

        func next() throws -> Data? {
            let handle = try self.handle ?? FileHandle(forReadingFrom: url)
            self.handle = handle
            guard let chunk = try handle.read(upToCount: FileChunks.size), !chunk.isEmpty else {
                try handle.close()
                return nil
            }
            return chunk
        }
        // A reader that stops early closes the file as well: `FileHandle` does that when it goes.
    }
}

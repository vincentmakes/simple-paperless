import Foundation
import Gateway

#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

/// The body of a request of the web view. WebKit hands it over as data or as a stream, and nothing says which. A
/// stream may be of any length, so it goes through a file and never through memory. No body of the client is longer
/// than a piece of an upload (see ``Outbox``).
public struct RequestBodyFile: Sendable {
    public let body: RequestBody
    private let file: URL?

    /// - Parameter limit: Copying stops a little above it, because an endless body must not fill the disk. What
    ///   is cut off is still longer than the gateway takes, so it is refused and never sent on.
    public init(of request: URLRequest, in files: TemporaryFiles, limit: Int) async throws {
        if let data = request.httpBody {
            body = data.isEmpty ? .none : .data(data)
            file = nil
        } else if request.httpBodyStream != nil {
            let file = try files.newFile()
            do {
                try await Self.copy(bodyOf: request, to: file, limit: limit)
            } catch {
                try? FileManager.default.removeItem(at: file)
                throw error
            }
            body = .file(file)
            self.file = file
        } else {
            body = .none
            file = nil
        }
    }

    /// Deletes the file. To be called when the request is over, however it has ended.
    public func remove() {
        if let file { try? FileManager.default.removeItem(at: file) }
    }

    struct Unreadable: Error {}

    /// Reading the stream blocks until the web view has the next bytes, so it has a thread that is not one
    /// of the few that Swift's tasks share.
    private static let queue = DispatchQueue(label: "request-bodies", attributes: .concurrent)

    private static func copy(bodyOf request: URLRequest, to file: URL, limit: Int) async throws {
        let isCancelled = Flag()
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation {
                (continuation: CheckedContinuation<Void, any Error>) in
                queue.async {
                    continuation.resume(
                        with: Result {
                            guard let stream = request.httpBodyStream else { throw Unreadable() }
                            try copy(stream, to: file, limit: limit, isCancelled: isCancelled)
                        })
                }
            }
        } onCancel: {
            isCancelled.set()
        }
    }

    private static func copy(
        _ stream: InputStream, to file: URL, limit: Int, isCancelled: Flag
    ) throws {
        try Data().write(to: file)
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }
        stream.open()
        defer { stream.close() }
        var buffer = [UInt8](repeating: 0, count: 256 * 1024)
        var total = 0
        while total <= limit {
            if isCancelled.isSet { throw CancellationError() }
            let count = stream.read(&buffer, maxLength: buffer.count)
            guard count >= 0 else { throw Unreadable() }
            if count == 0 { return }
            try handle.write(contentsOf: Data(buffer[..<count]))
            total += count
        }
    }

    /// `@unchecked`: `value` is private and touched only inside of `lock`.
    private final class Flag: @unchecked Sendable {
        private let lock = NSLock()
        private var value = false

        var isSet: Bool { lock.withLock { value } }
        func set() { lock.withLock { value = true } }
    }
}

import Foundation

/// A body that arrives in chunks. It can be read once.
///
/// It is pulled: the next chunk is asked for when the reader wants it, so that a slow reader of a
/// large file does not make the whole file pile up in memory.
///
/// Whatever is behind it (a connection to Paperless-ngx) is released exactly once: when the body has
/// ended or failed, when the reading task is cancelled, when the reader stops early and lets go of its
/// iterator, when ``release()`` is called, and at the latest when nobody holds the stream any more. This
/// is what `ProxiedFileResponse` does in the Python gateway, also for a body of which nothing was read.
public struct BodyStream: AsyncSequence, Sendable {
    public typealias Element = Data

    private let source: Source

    /// - Parameters:
    ///   - next: The next chunk, or `nil` at the end. Never called again after an end or an error, and
    ///     never twice at the same time as long as there is one reader.
    ///   - release: Lets go of what is behind the body. Called exactly once, possibly while `next` is
    ///     waiting, which then has to come back soon.
    public init(
        next: @escaping @Sendable () async throws -> Data?,
        release: @escaping @Sendable () -> Void = {}
    ) {
        source = Source(next: next, release: release)
    }

    /// A body whose chunks are all there.
    public init(_ chunks: [Data], release: @escaping @Sendable () -> Void = {}) {
        let supply = Supply(chunks)
        self.init(next: { await supply.next() }, release: release)
    }

    /// Ends the body early. Reading on is an error, so that a part is never taken for the whole.
    public func release() {
        source.release()
    }

    /// The whole body. Only for answers known to be small enough to be held in memory.
    public func collect() async throws -> Data {
        var data = Data()
        for try await chunk in self { data.append(chunk) }
        return data
    }

    public func makeAsyncIterator() -> Iterator {
        Iterator(lease: Lease(source: source))
    }

    public struct Iterator: AsyncIteratorProtocol {
        fileprivate let lease: Lease

        public mutating func next() async throws -> Data? {
            try await lease.source.next()
        }
    }

    /// Ends the stream together with its reader. A `break` out of `for await` does nothing else that
    /// could be noticed.
    fileprivate final class Lease: Sendable {
        let source: Source

        init(source: Source) { self.source = source }

        deinit { source.release() }
    }

    /// `@unchecked`: `state` is the only thing that changes, and it is private and touched only
    /// inside of `lock`. (`Mutex` would say that to the compiler, but needs iOS 18.)
    fileprivate final class Source: @unchecked Sendable {
        private enum State { case open, ended, released }

        private let lock = NSLock()
        private var state = State.open
        private let produce: @Sendable () async throws -> Data?
        private let onRelease: @Sendable () -> Void

        init(
            next: @escaping @Sendable () async throws -> Data?,
            release: @escaping @Sendable () -> Void
        ) {
            produce = next
            onRelease = release
        }

        deinit { release() }

        func next() async throws -> Data? {
            switch lock.withLock({ state }) {
            case .ended: return nil
            case .released: throw CancellationError()
            case .open: break
            }
            do {
                let chunk = try await withTaskCancellationHandler {
                    try await produce()
                } onCancel: {
                    release()
                }
                if chunk == nil { finish(.ended) }
                return chunk
            } catch {
                release()
                throw error
            }
        }

        func release() { finish(.released) }

        private func finish(_ end: State) {
            let isFirst = lock.withLock {
                guard state == .open else { return false }
                state = end
                return true
            }
            if isFirst { onRelease() }
        }
    }

    private actor Supply {
        private var chunks: ArraySlice<Data>

        init(_ chunks: [Data]) { self.chunks = chunks[...] }

        func next() -> Data? { chunks.popFirst() }
    }
}

import Foundation

/// Keeps the address of the server. One that cannot be read has to throw; `nil` means that there is none yet.
protocol ServerStore: Sendable {
    func load() throws -> String?
    func save(_ address: String) throws
}

#if DEBUG
    /// `@unchecked`: `address` is private and touched only inside of `lock`.
    final class MemoryServerStore: ServerStore, @unchecked Sendable {
        private let lock = NSLock()
        private var address: String?

        init(_ address: String?) { self.address = address }

        func load() -> String? { lock.withLock { address } }
        func save(_ address: String) { lock.withLock { self.address = address } }
    }
#endif

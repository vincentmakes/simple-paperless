import Foundation
import Gateway

/// The session store of one gateway, and so of one server.
///
/// It says when the session appears or goes. And it can be retired: a sign-in that is still under way when
/// the user changes the server would otherwise store its token after the old session has been cleared, and the
/// next request would take it to the new server.
///
/// `@unchecked`: `isRetired` is the only thing that changes, and it is private and touched only inside of `lock`.
public final class ServerSessions: SessionStore, @unchecked Sendable {
    public struct Retired: Error {}

    private let store: any SessionStore
    private let onChange: @Sendable () -> Void
    private let lock = NSLock()
    private var isRetired = false

    /// - Parameter onChange: Called on any thread, after the store has changed. It says nothing about how:
    ///   two calls may arrive in another order, so whoever hears it reads the store.
    public init(_ store: any SessionStore, onChange: @escaping @Sendable () -> Void) {
        self.store = store
        self.onChange = onChange
    }

    public func load() throws -> Session? {
        try lock.withLock { isRetired ? nil : try store.load() }
    }

    public func save(_ session: Session) throws {
        try lock.withLock {
            guard !isRetired else { throw Retired() }
            try store.save(session)
        }
        onChange()
    }

    public func clear() throws {
        try lock.withLock {
            guard !isRetired else { return }
            try store.clear()
        }
        onChange()
    }

    /// Ends the session and every further use of this store. If the session cannot be deleted nothing
    /// changes, and the error is the caller's.
    public func retire() throws {
        try lock.withLock {
            try store.clear()
            isRetired = true
        }
    }
}

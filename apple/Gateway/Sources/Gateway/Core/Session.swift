import Foundation

/// Who is signed in. The token is the user's own API token of Paperless-ngx, which has one per user and
/// shares it between all clients.
public struct Session: Sendable, Equatable, CustomStringConvertible, CustomDebugStringConvertible {
    public let token: String
    public let username: String

    public init(token: String, username: String) {
        self.token = token
        self.username = username
    }

    // Or an interpolation somewhere could write the token into a log.
    public var description: String { "Session(token: hidden)" }
    public var debugDescription: String { description }
}

/// Keeps the one session of the app. It takes the place of the encrypted cookie of the Python gateway,
/// and has no age: what is stored is the session.
///
/// A store that cannot be read has to throw. `nil` means that nobody is signed in, and the user would
/// have to sign in again because of, say, a locked keychain.
public protocol SessionStore: Sendable {
    func load() throws -> Session?
    func save(_ session: Session) throws
    func clear() throws
}

/// A session that ends with the process, for tests and previews.
///
/// `@unchecked`: `session` is the only thing that changes, and it is private and touched only inside of
/// `lock`.
public final class MemorySessionStore: SessionStore, @unchecked Sendable {
    private let lock = NSLock()
    private var session: Session?

    public init(_ session: Session? = nil) {
        self.session = session
    }

    public func load() -> Session? { lock.withLock { session } }

    public func save(_ session: Session) { lock.withLock { self.session = session } }

    public func clear() { lock.withLock { session = nil } }
}

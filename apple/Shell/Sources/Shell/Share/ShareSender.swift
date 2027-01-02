import Foundation
import Gateway

/// Sends files as the person who is signed in to the app, through the same gateway.
public struct ShareSender: Sendable {
    private let gateway: Gateway

    /// `nil` if there is no server yet or nobody is signed in. Throws if that cannot be read.
    ///
    /// - Parameters:
    ///   - address: The server that the app has stored.
    ///   - sessions: The session at a server. It is only read.
    ///   - temporaryDirectory: For the forms that are sent.
    public init?(
        address: String?, sessions: (ServerAddress) -> any SessionStore, transport: any UpstreamTransport,
        appVersion: String, temporaryDirectory: URL, logger: (any GatewayLogger)?
    ) throws {
        guard let address, let server = try? ServerAddress(typed: address) else { return nil }
        let store = ReadOnlySessions(store: sessions(server))
        guard try store.load() != nil else { return nil }
        gateway = Gateway(
            configuration: try Configuration(paperlessURL: server.text, appVersion: appVersion),
            transport: transport, sessions: store, logger: logger, temporaryDirectory: temporaryDirectory)
    }

    public func send(_ file: SharedFile) async -> ShareOutcome {
        let answer = ShellResponse(await gateway.upload(fileAt: file.url, named: file.name))
        let body = (try? await answer.chunks().collect()) ?? Data()
        return ShareOutcome(status: answer.status, body: body)
    }
}

/// The session belongs to the app. If the token is no longer accepted the gateway would end it here, behind the back
/// of an app that may be running; the app notices with its own next request.
struct ReadOnlySessions: SessionStore {
    struct NotHere: Error {}

    let store: any SessionStore

    func load() throws -> Session? { try store.load() }
    func save(_ session: Session) throws { throw NotHere() }
    func clear() {}
}

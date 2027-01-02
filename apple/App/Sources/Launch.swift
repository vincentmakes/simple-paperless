import Foundation
import Gateway
import Shell
import WebKit

/// What the app is built on. The tests pass in something else.
struct Dependencies {
    var servers: any ServerStore
    var sessions: @Sendable (ServerAddress) -> any SessionStore
    var transport: any UpstreamTransport
    /// The built web client.
    var client: URL
    var files: TemporaryFiles
    var websiteData: WKWebsiteDataStore
}

@MainActor
enum Launch {
    static let version =
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"

    /// `web` in the bundle, which a build phase copies from `frontend/dist`.
    static var client: URL {
        (Bundle.main.resourceURL ?? Bundle.main.bundleURL).appendingPathComponent("web")
    }

    static func dependencies() -> Dependencies {
        #if DEBUG
            if let dependencies = forTests() { return dependencies }
        #endif
        let keychain = KeychainStore()
        return Dependencies(
            servers: keychain, sessions: { KeychainSessions(keychain, server: $0) },
            transport: makeTransport(), client: client, files: TemporaryFiles(), websiteData: .default())
    }

    #if DEBUG
        /// The address of the fake server, for the test that starts the whole app.
        static let testServerVariable = "SIMPLE_PAPERLESS_TEST_SERVER"

        /// Nothing of a test touches the keychain: an app that is signed ad hoc, as on a runner, may not use
        /// it, and on a desk it holds somebody's real session. Not in a release, where nothing but the
        /// server screen can set the address.
        private static func forTests() -> Dependencies? {
            let environment = ProcessInfo.processInfo.environment
            let server = environment[testServerVariable]
            guard server != nil || environment["XCTestConfigurationFilePath"] != nil else { return nil }
            return forTests(server: server, websiteData: .nonPersistent())
        }

        static func forTests(server: String?, websiteData: WKWebsiteDataStore) -> Dependencies {
            let sessions = MemorySessionStore()
            return Dependencies(
                servers: MemoryServerStore(server), sessions: { _ in sessions }, transport: makeTransport(),
                client: client,
                files: TemporaryFiles(
                    root: FileManager.default.temporaryDirectory
                        .appendingPathComponent("shell-test-\(UUID().uuidString)")),
                websiteData: websiteData)
        }
    #endif
}

import Foundation
import Gateway
import Observation
import Shell
import WebKit

/// The state of the app: which server, whether somebody is signed in, and what belongs to them.
@MainActor
@Observable
final class AppModel {
    private(set) var server: ServerAddress?
    private(set) var hasSession = false
    /// False while the keychain is locked, as after a restart of the device. Not the same as "no server": that
    /// would ask for the address again and lose the session.
    private(set) var isStoreReadable = true
    /// Whether the page has been shown once. Until then there is only the colour of its background.
    private(set) var hasPage = false
    /// Whether the sheet for another server is open.
    var isChoosingServer = false

    let web: WebController
    let downloads: Downloads
    let probe: ServerProbe

    @ObservationIgnored private let dependencies: Dependencies
    @ObservationIgnored private let router: ShellRouter
    @ObservationIgnored private let inbox: Inbox
    @ObservationIgnored private let outbox: Outbox
    @ObservationIgnored private var sessions: ServerSessions?

    init(_ dependencies: Dependencies) {
        self.dependencies = dependencies
        // Somebody's documents, left behind by a crash.
        dependencies.files.removeAll()
        let inbox = Inbox(directory: dependencies.files.inbox)
        let outbox = Outbox(directory: dependencies.files.outbox)
        let router = ShellRouter(
            files: StaticFiles(root: dependencies.client), inbox: inbox, outbox: outbox)
        self.inbox = inbox
        self.outbox = outbox
        self.router = router
        probe = ServerProbe(through: dependencies.transport)
        web = WebController(
            schemeHandler: SchemeHandler(files: dependencies.files) { await router.respond(to: $0) },
            bridge: Bridge(inbox: inbox, scanner: makeScanner(files: dependencies.files)),
            websiteData: dependencies.websiteData)
        downloads = Downloads(router: router, files: dependencies.files)

        web.onPage = { [weak self] in self?.hasPage = true }
        web.onDownload = { [weak self] target in
            guard let self else { return }
            self.downloads.start(target, from: self.web.webView)
        }
        open()
        web.loadStartPage()
    }

    /// Reads what is stored. Once more when the app comes to the front, if it could not be read before.
    func open() {
        do {
            let stored = try dependencies.servers.load()
            isStoreReadable = true
            if let stored, let address = try? ServerAddress(typed: stored) { try connect(to: address) }
        } catch {
            SystemLog.report(error, while: "Reading the server")
            isStoreReadable = false
        }
    }

    func openAgainIfNeeded() {
        guard !isStoreReadable else { return }
        open()
        if isStoreReadable { web.loadStartPage() }
    }

    /// Changes the server, and forgets everything of the one before: the session, and the preferences that the page
    /// has stored, which belong to a user of that server. If this throws, the server is still the one before.
    func use(_ address: ServerAddress) async throws {
        guard address != server else { return }
        let before = server
        try sessions?.retire()
        do {
            try dependencies.servers.save(address.text)
            try connect(to: address)
        } catch {
            // The old gateway can keep no session any more, so it needs a new one.
            if let before { try? connect(to: before) }
            throw error
        }
        await inbox.removeAll()
        await outbox.removeAll()
        await web.startOver()
    }

    private func connect(to address: ServerAddress) throws {
        let configuration = try Configuration(paperlessURL: address.text, appVersion: Launch.version)
        // Called from any thread, and possibly in another order than the changes: so it reads the store.
        let sessions = ServerSessions(dependencies.sessions(address)) { [weak self] in
            Task { @MainActor in self?.sessionChanged() }
        }
        self.sessions = sessions
        router.use(
            Gateway(
                configuration: configuration, transport: dependencies.transport, sessions: sessions,
                logger: SystemLog(), temporaryDirectory: dependencies.files.uploads()))
        server = address
        sessionChanged()
    }

    private func sessionChanged() {
        let hadSession = hasSession
        hasSession = (try? sessions?.load()) != nil
        guard hadSession, !hasSession else { return }
        // As `Clear-Site-Data` does in a browser when somebody signs out.
        let (inbox, outbox, web) = (inbox, outbox, web)
        Task {
            await inbox.removeAll()
            await outbox.removeAll()
            await web.forgetCachedFiles()
        }
    }
}

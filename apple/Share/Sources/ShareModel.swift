import Foundation
import Gateway
import Observation
import Shell

/// One share, from the moment when the sheet opens until it closes.
@MainActor
@Observable
final class ShareModel {
    private(set) var list: ShareList
    /// There is no server yet, nobody is signed in, or the keychain cannot say so.
    private(set) var needsSignIn = false
    private(set) var isCancelling = false

    @ObservationIgnored private let items: SharedItems
    @ObservationIgnored private let onEnd: @MainActor (_ isCancelled: Bool) -> Void
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var hasEnded = false

    var isSending: Bool { !needsSignIn && !list.isFinished }

    /// - Parameter onEnd: Closes the sheet. Called once.
    init(_ items: SharedItems, onEnd: @escaping @MainActor (_ isCancelled: Bool) -> Void) {
        self.items = items
        self.onEnd = onEnd
        list = ShareList(names: items.names)
    }

    func start() {
        let folder: ShareFolder
        do {
            folder = try ShareFolder()
        } catch {
            SystemLog.report(error, while: "Making a folder")
            list.fail(.other)
            return
        }
        guard let sender = makeSender(in: folder) else {
            folder.remove()
            needsSignIn = true
            return
        }
        let items = items
        let queue = ShareQueue(
            folder: folder,
            fetch: { position, place in
                do {
                    return try await items.file(at: position, in: place)
                } catch {
                    SystemLog.report(error, while: "Reading a shared file")
                    throw error
                }
            },
            send: { await sender.send($0) })
        let count = list.entries.count
        task = Task {
            await queue.run(count: count) { await self.apply($0) }
            self.finish()
        }
    }

    /// Gives up what is under way. The sheet closes as soon as the copies are deleted.
    func cancel() {
        isCancelling = true
        task?.cancel()
    }

    func close() { end(isCancelled: false) }

    private func makeSender(in folder: ShareFolder) -> ShareSender? {
        let keychain = KeychainStore()
        do {
            return try ShareSender(
                address: try keychain.load(), sessions: { KeychainSessions(keychain, server: $0) },
                transport: URLSessionTransport(),
                appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
                    ?? "0",
                temporaryDirectory: folder.url, logger: SystemLog())
        } catch {
            SystemLog.report(error, while: "Reading the session")
            return nil
        }
    }

    private func apply(_ change: ShareList.Change) { list.apply(change) }

    private func finish() {
        task = nil
        if isCancelling { return end(isCancelled: true) }
        announce(list.isAllSent ? Texts.everythingSent : Texts.notEverythingSent)
        // A failure stays until somebody has read it.
        guard list.isAllSent else { return }
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            self.end(isCancelled: false)
        }
    }

    private func end(isCancelled: Bool) {
        guard !hasEnded else { return }
        hasEnded = true
        onEnd(isCancelled)
    }
}

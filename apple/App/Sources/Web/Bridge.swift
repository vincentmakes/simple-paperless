import Foundation
import Shell
import WebKit

/// The only way from the page to the app. What it can ask for is in `ShellMessage`.
@MainActor
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    private let inbox: Inbox
    private let scanner: any PaperScanner

    init(inbox: Inbox, scanner: any PaperScanner) {
        self.inbox = inbox
        self.scanner = scanner
    }

    func userContentController(
        _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,
            AppOrigin.isOwn(scheme: origin.protocol, host: origin.host, port: origin.port)
        else { return replyHandler(nil, ShellRefusal.notAllowed.rawValue) }
        guard let question = ShellMessage(message.body) else {
            return replyHandler(nil, ShellRefusal.unknownMessage.rawValue)
        }
        Task {
            do {
                replyHandler(try await answer(question).value, nil)
            } catch {
                replyHandler(nil, (error as? ShellRefusal ?? .failed).rawValue)
            }
        }
    }

    private func answer(_ question: ShellMessage) async throws -> ShellReply {
        switch question {
        case .capabilities:
            return .capabilities(scan: scanner.isAvailable)
        case .scan:
            guard let file = try await scanner.scan() else { return .scanned(nil) }
            return .scanned(
                try await inbox.add(
                    fileAt: file, name: ScanName.make(at: Date()), type: "application/pdf"))
        }
    }
}

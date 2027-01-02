import Foundation

#if os(iOS)
    import UIKit
#else
    import AppKit
#endif

/// Hands an address to the browser or the mail program.
@MainActor
func openOutside(_ url: URL) {
    #if os(iOS)
        UIApplication.shared.open(url)
    #else
        NSWorkspace.shared.open(url)
    #endif
}

/// Messages that do not belong to one of the app's own screens.
@MainActor
enum Dialogs {
    /// `done` is called in any case: WebKit ends an app that forgets to answer its panel.
    static func tell(_ message: String, done: @escaping @MainActor () -> Void = {}) {
        #if os(iOS)
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: Texts.ok, style: .default) { _ in done() })
            guard let presenter = topViewController() else { return done() }
            presenter.present(alert, animated: true)
        #else
            let alert = NSAlert()
            alert.messageText = message
            alert.addButton(withTitle: Texts.ok)
            alert.runModal()
            done()
        #endif
    }

    static func ask(_ message: String, answer: @escaping @MainActor (Bool) -> Void) {
        #if os(iOS)
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: Texts.cancel, style: .cancel) { _ in answer(false) })
            alert.addAction(UIAlertAction(title: Texts.ok, style: .default) { _ in answer(true) })
            guard let presenter = topViewController() else { return answer(false) }
            presenter.present(alert, animated: true)
        #else
            let alert = NSAlert()
            alert.messageText = message
            alert.addButton(withTitle: Texts.ok)
            alert.addButton(withTitle: Texts.cancel)
            answer(alert.runModal() == .alertFirstButtonReturn)
        #endif
    }

    #if os(iOS)
        /// The controller that can present something now: the last one of those that are shown.
        static func topViewController() -> UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            var top = scenes.compactMap { $0.keyWindow }.first?.rootViewController
            while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
            return top
        }
    #endif
}

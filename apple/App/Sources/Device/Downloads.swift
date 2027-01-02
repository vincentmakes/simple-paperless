import Foundation
import Observation
import Shell

#if os(iOS)
    import UIKit
#else
    import AppKit
#endif

/// Downloads a document and hands it to the share sheet, or to a save panel on a Mac.
@MainActor
@Observable
final class Downloads {
    private(set) var isRunning = false

    @ObservationIgnored private let router: ShellRouter
    @ObservationIgnored private let files: TemporaryFiles

    init(router: ShellRouter, files: TemporaryFiles) {
        self.router = router
        self.files = files
    }

    /// - Parameter target: Path and query, from `NavigationPolicy`. It is asked for like a request of the page
    ///   and not through the page, which has nowhere to put a file.
    func start(_ target: String, from view: PlatformView) {
        // A second tap while the first one is still loading.
        guard !isRunning, let url = URL(string: target, relativeTo: AppOrigin.root)?.absoluteURL
        else { return }
        isRunning = true
        let (router, files) = (router, files)
        Task {
            defer { isRunning = false }
            do {
                let response = await router.respond(to: ShellRequest(url: url))
                hand(try await DownloadedFile(saving: response, in: files), from: view)
            } catch {
                SystemLog.report(error, while: "Downloading")
                Dialogs.tell(Texts.downloadFailed)
            }
        }
    }

    private func hand(_ file: DownloadedFile, from view: PlatformView) {
        #if os(iOS)
            guard let presenter = Dialogs.topViewController() else { return file.remove() }
            let sheet = UIActivityViewController(activityItems: [file.url], applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, _, _, _ in file.remove() }
            // An iPad shows it as a popover, which has to point somewhere or the app ends.
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(
                x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            presenter.present(sheet, animated: true)
        #else
            defer { file.remove() }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = file.url.lastPathComponent
            panel.canCreateDirectories = true
            guard panel.runModal() == .OK, let target = panel.url else { return }
            do {
                // The panel has asked already whether to replace it.
                if FileManager.default.fileExists(atPath: target.path) {
                    try FileManager.default.removeItem(at: target)
                }
                try FileManager.default.copyItem(at: file.url, to: target)
            } catch {
                SystemLog.report(error, while: "Saving")
                Dialogs.tell(Texts.saveFailed)
            }
        #endif
    }
}

#if os(iOS)
    typealias PlatformView = UIView
#else
    typealias PlatformView = NSView
#endif

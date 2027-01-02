import SwiftUI

// The system makes one of these for every share: `NSExtensionPrincipalClass` in the Info.plist names it.

#if os(iOS)
    import UIKit

    final class ShareViewController: UIViewController {
        override func viewDidLoad() {
            super.viewDidLoad()
            // Swiping it away would end the extension in the middle of an upload, without a word. There is always a
            // button that closes it.
            isModalInPresentation = true
            let model = makeModel()
            let host = UIHostingController(rootView: ShareView(model: model))
            addChild(host)
            host.view.frame = view.bounds
            host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(host.view)
            host.didMove(toParent: self)
            model.start()
        }
    }
#else
    import AppKit

    final class ShareViewController: NSViewController {
        /// Without `super`, which would look for a nib.
        override func loadView() {
            let model = makeModel()
            view = NSHostingView(rootView: ShareView(model: model))
            model.start()
        }
    }
#endif

extension ShareViewController {
    fileprivate func makeModel() -> ShareModel {
        ShareModel(SharedItems(extensionContext)) { [weak self] isCancelled in
            if isCancelled {
                self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
            } else {
                self?.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
            }
        }
    }
}

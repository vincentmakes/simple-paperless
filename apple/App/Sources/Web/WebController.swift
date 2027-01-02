import Foundation
import Shell
import WebKit

/// The one web view of the app. It lives as long as the app does, so that the page survives every change around
/// it.
@MainActor
final class WebController: NSObject {
    let webView: WKWebView
    /// The page is there.
    var onPage: (() -> Void)?
    /// A document is to be downloaded: path and query.
    var onDownload: ((String) -> Void)?
    /// A link to somewhere else. Only a test sets another one.
    var onExternal: (URL) -> Void = { openOutside($0) }

    init(schemeHandler: SchemeHandler, bridge: Bridge, websiteData: WKWebsiteDataStore) {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = websiteData
        configuration.applicationNameForUserAgent = "SimplePaperlessApp/\(Launch.version)"
        configuration.setURLSchemeHandler(schemeHandler, forURLScheme: AppOrigin.scheme)
        configuration.userContentController.addScriptMessageHandler(
            bridge, contentWorld: .page, name: ShellMessage.handlerName)

        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        #if DEBUG
            webView.isInspectable = true
        #endif
        #if os(iOS)
            // The page leaves room for the notch itself (`viewport-fit=cover`).
            webView.scrollView.contentInsetAdjustmentBehavior = .never
            // No white flash before the page has painted.
            webView.isOpaque = false
            webView.backgroundColor = .clear
            webView.scrollView.backgroundColor = .clear
        #endif
    }

    func loadStartPage() {
        webView.load(URLRequest(url: AppOrigin.root))
    }

    /// For another server: without anything that the page has stored.
    func startOver() async {
        // The page holds its storage open, so it is emptied from the inside as well.
        _ = try? await webView.callAsyncJavaScript(
            "localStorage.clear(); sessionStorage.clear();", contentWorld: .page)
        await remove(WKWebsiteDataStore.allWebsiteDataTypes())
        loadStartPage()
    }

    func forgetCachedFiles() async {
        await remove([WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeDiskCache])
    }

    private func remove(_ types: Set<String>) async {
        await webView.configuration.websiteDataStore.removeData(
            ofTypes: types, modifiedSince: .distantPast)
    }
}

extension WebController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
        // Without a target frame it is a link for a new window, which `createWebViewWith` would get.
        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        switch NavigationPolicy(for: url, isMainFrame: isMainFrame) {
        case .inApp:
            decisionHandler(.allow)
        case .download(let target):
            decisionHandler(.cancel)
            onDownload?(target)
        case .external(let url):
            decisionHandler(.cancel)
            onExternal(url)
        case .refuse:
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        onPage?()
    }

    func webView(
        _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: any Error
    ) {
        // A navigation that was cancelled above, for example. The page before it is still there.
        onPage?()
    }

    /// The system ends the process of a page that is in the background, when it needs the memory. The web view
    /// would stay white.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

extension WebController: WKUIDelegate {
    /// `target="_blank"` to a page of the client. Everything else has been dealt with before.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url, AppOrigin.contains(url) {
            webView.load(URLRequest(url: url))
        }
        return nil
    }

    // The client has dialogs of its own. Without these two a forgotten `confirm()` would say no by itself.

    func webView(
        _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void
    ) {
        Dialogs.tell(message) { completionHandler() }
    }

    func webView(
        _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor @Sendable (Bool) -> Void
    ) {
        Dialogs.ask(message) { completionHandler($0) }
    }

    #if os(macOS)
        /// Without this, `<input type="file">` does nothing on a Mac.
        func webView(
            _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void
        ) {
            let panel = NSOpenPanel()
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            panel.canChooseDirectories = parameters.allowsDirectories
            panel.canChooseFiles = true
            completionHandler(panel.runModal() == .OK ? panel.urls : nil)
        }
    #endif
}

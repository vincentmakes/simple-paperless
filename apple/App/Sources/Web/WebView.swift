import SwiftUI
import WebKit

// Shows the web view of the `WebController`. It makes none itself: SwiftUI may build and drop this as it likes.

#if os(iOS)
    struct WebView: UIViewRepresentable {
        let controller: WebController

        func makeUIView(context: Context) -> WKWebView { controller.webView }
        func updateUIView(_ webView: WKWebView, context: Context) {}
    }
#else
    struct WebView: NSViewRepresentable {
        let controller: WebController

        func makeNSView(context: Context) -> WKWebView { controller.webView }
        func updateNSView(_ webView: WKWebView, context: Context) {}
    }
#endif

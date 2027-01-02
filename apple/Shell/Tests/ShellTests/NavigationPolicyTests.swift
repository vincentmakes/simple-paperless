import Foundation
import Testing

@testable import Shell

@Suite struct NavigationPolicyTests {
    @Test(arguments: [
        "app://simple-paperless/", "app://simple-paperless/documents/4?x=1", "APP://Simple-Paperless/login",
        "app://simple-paperless/api/v1/documents/4/preview",
        "app://simple-paperless/api/v1/documents/x/download",
        "app://simple-paperless/api/v1/documents//download",
        "app://simple-paperless/api/v1/documents/4/download/x",
        "app://simple-paperless/x/api/v1/documents/4/download",
    ])
    func pagesOfTheClient(url: String) {
        #expect(NavigationPolicy(for: URL(string: url)!) == .inApp)
    }

    @Test(arguments: [
        "/api/v1/documents/4/download", "/api/v1/documents/41/download?original=true&v=7",
    ])
    func downloads(path: String) {
        #expect(NavigationPolicy(for: appURL(path)) == .download(path))
    }

    @Test(arguments: ["https://example.com/a?b#c", "http://nas:8000/", "mailto:a@example.com", "HTTPS://x.y"])
    func elsewhere(url: String) {
        let url = URL(string: url)!
        #expect(NavigationPolicy(for: url) == .external(url))
        #expect(NavigationPolicy(for: url, isMainFrame: false) == .refuse)
    }

    @Test(arguments: [
        "javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "about:blank",
        "blob:app://simple-paperless/1-2", "tel:117", "app://other/", "app://simple-paperless:1/",
        "app://a@simple-paperless/", "itms-apps://x", "/relative",
    ])
    func everythingElseIsRefused(url: String) {
        #expect(NavigationPolicy(for: URL(string: url)!) == .refuse)
    }

    @Test func theFrameOfAMessage() {
        #expect(AppOrigin.isOwn(scheme: "app", host: "simple-paperless", port: 0))
        #expect(!AppOrigin.isOwn(scheme: "https", host: "simple-paperless", port: 0))
        #expect(!AppOrigin.isOwn(scheme: "app", host: "evil", port: 0))
        #expect(!AppOrigin.isOwn(scheme: "app", host: "simple-paperless", port: 80))
        #expect(!AppOrigin.isOwn(scheme: "", host: "", port: 0))
    }
}

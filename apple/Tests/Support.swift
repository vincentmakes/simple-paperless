import Foundation
import Gateway
import Shell
import WebKit
import XCTest

@testable import SimplePaperless

/// The fake Paperless-ngx: `make dev-fake`. Another address in TEST_RUNNER_FAKE_PAPERLESS_URL for xcodebuild, which
/// hands it on without the prefix.
let fakePaperless = ProcessInfo.processInfo.environment["FAKE_PAPERLESS_URL"] ?? "http://127.0.0.1:8010"

/// Something that did not happen in time.
struct TimedOut: Error, CustomStringConvertible {
    let description: String
}

/// Asks again until the condition holds. Never a fixed pause: a runner is slow, and a desk is not.
@MainActor
func eventually(
    _ what: String, seconds: Double = 30, condition: @MainActor () async throws -> Bool
) async throws {
    let end = Date().addingTimeInterval(seconds)
    while try await !condition() {
        guard Date() < end else { throw TimedOut(description: "Did not happen within \(seconds) s: \(what)") }
        try await Task.sleep(nanoseconds: 50_000_000)
    }
}

/// A web view in a window. Without one, WebKit treats the page as hidden and slows it down.
@MainActor
final class Page {
    let controller: WebController
    private let window: PlatformWindow

    var webView: WKWebView { controller.webView }

    init(_ controller: WebController) {
        self.controller = controller
        window = Self.window(around: controller.webView)
    }

    /// Runs the body of an asynchronous function in the page's own world.
    @discardableResult
    func run(_ script: String, _ arguments: [String: Any] = [:]) async throws -> Any? {
        try await webView.callAsyncJavaScript(script, arguments: arguments, contentWorld: .page)
    }

    func text(_ script: String, _ arguments: [String: Any] = [:]) async throws -> String? {
        try await run(script, arguments) as? String
    }
    func number(_ script: String) async throws -> Int? {
        (try await run(script) as? NSNumber)?.intValue
    }
    func isTrue(_ script: String) async throws -> Bool {
        (try await run(script) as? NSNumber)?.boolValue ?? false
    }

    /// Until the script gives true. While a page is being replaced there is nothing to ask, which is no error.
    func wait(for what: String, seconds: Double = 30, _ script: String) async throws {
        try await eventually(what, seconds: seconds) {
            (try? await self.isTrue(script)) ?? false
        }
    }

    func reload() async throws {
        try await replace { self.webView.reload() }
    }

    /// Does something that loads the page anew, and waits for the new one.
    func replace(by action: () async throws -> Void) async throws {
        try await run("window.isThePageBefore = true")
        try await action()
        try await wait(
            for: "the new page",
            "return document.readyState === 'complete' && !window.isThePageBefore")
    }

    func close() {
        #if os(iOS)
            window.isHidden = true
        #else
            window.close()
        #endif
    }

    #if os(iOS)
        private typealias PlatformWindow = UIWindow

        private static func window(around view: WKWebView) -> UIWindow {
            let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            let window = scene.map { UIWindow(windowScene: $0) } ?? UIWindow()
            let root = UIViewController()
            root.view = view
            window.rootViewController = root
            window.makeKeyAndVisible()
            return window
        }
    #else
        private typealias PlatformWindow = NSWindow

        private static func window(around view: WKWebView) -> NSWindow {
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: 1000, height: 700), styleMask: [.titled],
                backing: .buffered, defer: false)
            // It belongs to this object. Otherwise `close()` would release it a second time.
            window.isReleasedWhenClosed = false
            window.contentView = view
            window.orderFront(nil)
            return window
        }
    #endif
}

/// A page that is not the client but a few answers of the test, through the real scheme handler.
@MainActor
func makePage(
    files: TemporaryFiles, inbox: Inbox? = nil, scanner: any PaperScanner = NoScanner(),
    respond: @escaping SchemeHandler.Respond
) async throws -> Page {
    let controller = WebController(
        schemeHandler: SchemeHandler(files: files, respond: respond),
        bridge: Bridge(inbox: inbox ?? Inbox(directory: files.inbox), scanner: scanner),
        websiteData: .nonPersistent())
    let page = Page(controller)
    controller.loadStartPage()
    try await page.wait(
        for: "the page of the test",
        "return location.protocol === 'app:' && document.readyState === 'complete'")
    return page
}

func makeTestFiles() -> TemporaryFiles {
    TemporaryFiles(
        root: FileManager.default.temporaryDirectory
            .appendingPathComponent("shell-test-\(UUID().uuidString)"))
}

/// The files in a folder that are not in `inbox`, which has files of its own.
func leftovers(in files: TemporaryFiles) -> [String] {
    let names = (try? FileManager.default.contentsOfDirectory(atPath: files.root.path)) ?? []
    return names.filter { $0 != files.inbox.lastPathComponent }
}

let emptyPage = ShellResponse(
    status: 200, headers: ["Content-Type": "text/html; charset=utf-8"],
    body: .data(Data("<!doctype html><title>Test</title><p>Test</p>".utf8)))

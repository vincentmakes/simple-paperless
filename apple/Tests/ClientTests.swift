import CryptoKit
import Foundation
import Shell
import WebKit
import XCTest

@testable import SimplePaperless

/// The whole app but for its screens: the built client in the web view of the system, the gateway, and the fake
/// Paperless-ngx. What the gateway answers in detail is tested in its own package, without a browser.
@MainActor
final class ClientTests: XCTestCase {
    private var model: AppModel!
    private var page: Page!

    override func setUp() async throws {
        continueAfterFailure = false
        model = AppModel(Launch.forTests(server: fakePaperless, websiteData: .nonPersistent()))
        page = Page(model.web)
        try await page.wait(for: "the client", "return !!document.querySelector('input')")
    }

    override func tearDown() async throws {
        page?.close()
        page = nil
        model = nil
    }

    func testThePageLoadsFromTheSchemeOfTheApp() async throws {
        let origin = try await page.text("return location.origin")
        XCTAssertEqual(origin, "app://simple-paperless")
        // Without it there is no `crypto.subtle`, no clipboard and no camera.
        let isSecure = try await page.isTrue("return window.isSecureContext")
        XCTAssertTrue(isSecure)
        try await page.wait(
            for: "the button to sign in",
            "return [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Sign in')")
        // The client only uses one if there is one.
        let workers = try await page.number(
            "return navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0")
        XCTAssertEqual(workers, 0)
        let agent = try await page.text("return navigator.userAgent") ?? ""
        XCTAssertTrue(agent.contains("SimplePaperlessApp/"), agent)
    }

    func testTheStorageOfThePageOutlivesAReload() async throws {
        try await page.run("localStorage.setItem('test', 'kept')")
        try await page.reload()
        let kept = try await page.text("return localStorage.getItem('test')")
        XCTAssertEqual(kept, "kept")
    }

    func testSigningInNeverShowsTheTokenToThePage() async throws {
        let seen = try await signIn() + (try await page.text(answer(to: "/api/v1/bootstrap")) ?? "")
        XCTAssertTrue(seen.contains("\"demo\""), "The bootstrap does not name the user")
        // `User.token` in backend/fake_paperless/store.py.
        let digest = SHA256.hash(data: Data("fake:demo".utf8))
        let token = String(digest.map { String(format: "%02x", $0) }.joined().prefix(40))
        XCTAssertFalse(seen.contains(token))
        let stored = try await page.text(
            "return document.cookie + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })"
        )
        XCTAssertEqual(stored?.contains(token), false)
    }

    func testTheContentSecurityPolicyHolds() async throws {
        let blocked =
            try await page.text(
                """
                const blocked = [];
                document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.effectiveDirective));
                const script = document.createElement("script");
                script.textContent = "window.hasRun = true";
                document.head.append(script);
                await fetch("https://example.com/").then(() => blocked.push("FETCHED"), () => {});
                try { (0, eval)("window.hasRun = true"); } catch (error) { blocked.push(error.name); }
                await new Promise((resolve) => setTimeout(resolve, 0));
                if (window.hasRun) blocked.push("RUN");
                return blocked.join(" ");
                """) ?? ""
        XCTAssertTrue(blocked.contains("script-src"), blocked)
        XCTAssertTrue(blocked.contains("connect-src"), blocked)
        XCTAssertTrue(blocked.contains("EvalError"), blocked)
        XCTAssertFalse(blocked.contains("RUN"), blocked)
        XCTAssertFalse(blocked.contains("FETCHED"), blocked)
    }

    func testALinkToAnotherSiteLeavesThePageAlone() async throws {
        var opened: [URL] = []
        model.web.onExternal = { opened.append($0) }
        for target in ["_self", "_blank"] {
            opened = []
            try await page.run(
                """
                const link = document.createElement("a");
                link.href = "https://example.com/help";
                link.target = target;
                document.body.append(link);
                link.click();
                """, ["target": target])
            try await eventually("the link with \(target)") { !opened.isEmpty }
            XCTAssertEqual(opened, [URL(string: "https://example.com/help")!])
            XCTAssertEqual(page.webView.url?.host, "simple-paperless")
        }
    }

    func testAnotherServerStartsWithNothingOfTheOneBefore() async throws {
        _ = try await signIn()
        try await eventually("the session in the model") { self.model.hasSession }
        try await page.run("localStorage.setItem('test', 'of the server before')")
        // The same fake under another name, which is another server to the app.
        let other = try ServerAddress(
            typed: fakePaperless.replacingOccurrences(of: "127.0.0.1", with: "localhost"))
        try await page.replace { try await self.model.use(other) }
        XCTAssertEqual(model.server, other)
        XCTAssertFalse(model.hasSession)
        try await page.wait(for: "the page to sign in", "return !!document.querySelector('input')")
        let stored = try await page.text("return localStorage.getItem('test') ?? 'nothing'")
        XCTAssertEqual(stored, "nothing")
        let answer = try await page.text(answer(to: "/api/v1/bootstrap"))
        XCTAssertEqual(answer?.contains("not_authenticated"), true)
    }

    func testThumbnailsAndPartsOfFiles() async throws {
        _ = try await signIn()
        let answer = try await page.text(
            """
            const list = await (await fetch("/api/v1/documents?page_size=1")).json();
            const address = `/api/v1/documents/${list.results[0].id}`;
            const image = new Image();
            image.src = `${address}/thumb`;
            await image.decode();
            // How pdf.js reads a long document.
            const part = await fetch(`${address}/preview`, { headers: { Range: "bytes=0-99" } });
            return [image.naturalWidth > 0, part.status, (await part.arrayBuffer()).byteLength].join(" ");
            """)
        XCTAssertEqual(answer, "true 206 100")
    }

    func testALargeUploadArrivesWhole() async throws {
        _ = try await signIn()
        let size = 30 * 1024 * 1024
        let answer = try await page.text(
            """
            const form = new FormData();
            form.append("file", new Blob([new Uint8Array(size)], { type: "application/pdf" }), "large.pdf");
            const upload = await new Promise((resolve) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/api/v1/documents/upload");
              xhr.setRequestHeader("X-Requested-With", "SimplePaperless");
              xhr.onloadend = () => resolve(xhr);
              xhr.send(form);
            });
            if (upload.status !== 202) return `${upload.status} ${upload.responseText}`;
            const { task_id } = JSON.parse(upload.responseText);
            for (;;) {
              const task = await (await fetch(`/api/v1/tasks/${task_id}`)).json();
              if (task.status === "failure") return task.message;
              if (task.status === "success") {
                const file = await fetch(`/api/v1/documents/${task.document_id}/download?original=true`);
                return String((await file.arrayBuffer()).byteLength);
              }
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            """, ["size": size])
        XCTAssertEqual(answer, String(size))
    }

    // MARK: -

    /// A script that gives the headers and the body of an answer.
    private func answer(to path: String, _ options: String = "{}") -> String {
        """
        const answer = await fetch("\(path)", \(options));
        return JSON.stringify([...answer.headers]) + await answer.text();
        """
    }

    private func signIn() async throws -> String {
        let text =
            try await page.text(
                answer(
                    to: "/api/v1/auth/login",
                    """
                    { method: "POST", body: JSON.stringify({ username: "demo", password: "demo" }),
                      headers: { "Content-Type": "application/json", "X-Requested-With": "SimplePaperless" } }
                    """)) ?? ""
        XCTAssertFalse(text.contains("\"code\""), "Signing in was refused: \(text). Is the fake running?")
        return text
    }
}

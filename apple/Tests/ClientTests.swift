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
            // One that the fake begins with. The newest may be a tiny one that a test before has uploaded.
            const address = "/api/v1/documents/1";
            const image = new Image();
            image.src = `${address}/thumb`;
            await image.decode();
            // How pdf.js reads a long document.
            const part = await fetch(`${address}/preview`, { headers: { Range: "bytes=0-99" } });
            return [image.naturalWidth > 0, part.status, (await part.arrayBuffer()).byteLength].join(" ");
            """)
        XCTAssertEqual(answer, "true 206 100")
    }

    /// The steps of `stageBody` in `frontend/src/lib/nativeShell.ts`, written out, with a file that the dialog would
    /// take long for.
    func testALargeUploadArrivesWhole() async throws {
        _ = try await signIn()
        let size = 30 * 1024 * 1024
        // A raw string, in which the line breaks of the form stay escaped.
        let answer = try await page.text(
            #"""
            const headers = { "X-Requested-With": "SimplePaperless" };
            const content = new Uint8Array(size);
            for (let i = 0; i < size; i++) content[i] = i ^ (i >>> 16);
            const form = new Blob([
              '--boundary\r\nContent-Disposition: form-data; name="file"; filename="large.pdf"\r\n',
              "Content-Type: application/pdf\r\n\r\n",
              content,
              "\r\n--boundary--\r\n",
            ]);
            const { id } = await (await fetch("/shell/outbox", { method: "POST", headers })).json();
            const step = 4 * 1024 * 1024;
            for (let start = 0; start < form.size; start += step) {
              const piece = await form.slice(start, start + step).arrayBuffer();
              const staged = await fetch(`/shell/outbox/${id}`, { method: "POST", headers, body: piece });
              const text = await staged.text();
              if (JSON.parse(text).size !== start + piece.byteLength) return `${start}: ${staged.status} ${text}`;
            }
            const upload = await new Promise((resolve) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/api/v1/documents/upload");
              xhr.setRequestHeader("X-Requested-With", "SimplePaperless");
              xhr.setRequestHeader("Content-Type", "multipart/form-data; boundary=boundary");
              xhr.setRequestHeader("X-Shell-Body", id);
              xhr.onloadend = () => resolve(xhr);
              xhr.send(null);
            });
            if (upload.status !== 202) return `${upload.status} ${upload.responseText}`;
            const { task_id } = JSON.parse(upload.responseText);
            for (;;) {
              const task = await (await fetch(`/api/v1/tasks/${task_id}`)).json();
              if (task.status === "failure") return task.message;
              if (task.status === "success") {
                const file = await fetch(`/api/v1/documents/${task.document_id}/download?original=true`);
                const received = new Uint8Array(await file.arrayBuffer());
                return `${received.length} ${received.every((byte, i) => byte === content[i])}`;
              }
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            """#, ["size": size])
        XCTAssertEqual(answer, "\(size) true")
    }

    /// The one test of everything together: the dialog, `client.ts`, `nativeShell.ts`, the outbox, the gateway and
    /// the server.
    func testTheUploadDialogAddsADocument() async throws {
        _ = try await signIn()
        // The client has not noticed yet: it was not its own sign-in page.
        try await page.reload()
        // In the bar at the top, or on a phone the round button below the list.
        try await press("Upload", "Upload documents")
        let input = "document.querySelector('[role=dialog] input[type=file][aria-label=\"Choose files\"]')"
        try await page.wait(for: "the upload dialog", "return !!\(input)")

        // No document of another run has this name. Three pieces.
        let name = "Büro \(UUID().uuidString)"
        let size = 9 * 1024 * 1024
        try await page.run(
            """
            const content = new Uint8Array(size);
            for (let i = 0; i < size; i++) content[i] = i ^ (i >>> 16);
            const transfer = new DataTransfer();
            transfer.items.add(new File([content], `${name}.pdf`, { type: "application/pdf" }));
            const input = \(input);
            input.files = transfer.files;
            input.dispatchEvent(new Event("change", { bubbles: true }));
            """, ["name": name, "size": size])
        try await press("Upload 1 file")

        // One of the two ends, so that a failure says what the user would read.
        let item = "(document.querySelector('[role=dialog] ul[aria-label=Uploads] li')?.textContent ?? '')"
        try await page.wait(
            for: "the end of the upload", seconds: 120,
            "return /Added to your documents|Try again/.test(\(item))")
        let outcome = try await page.text("return \(item)") ?? ""
        XCTAssertTrue(outcome.contains("Added to your documents"), outcome)

        let stored = try await page.text(
            """
            const list = await (await fetch(`/api/v1/documents?query=${encodeURIComponent(name)}`)).json();
            const document = list.results.find(({ title }) => title === name);
            if (!document) return `no document: ${JSON.stringify(list.results.map(({ title }) => title))}`;
            const file = await fetch(`/api/v1/documents/${document.id}/download?original=true`);
            const received = new Uint8Array(await file.arrayBuffer());
            return `${received.length} ${received.every((byte, i) => byte === ((i ^ (i >>> 16)) & 255))}`;
            """, ["name": name])
        XCTAssertEqual(stored, "\(size) true")
    }

    // MARK: -

    /// A script that gives the headers and the body of an answer.
    private func answer(to path: String, _ options: String = "{}") -> String {
        """
        const answer = await fetch("\(path)", \(options));
        return JSON.stringify([...answer.headers]) + await answer.text();
        """
    }

    /// Clicks the first button with one of these names, once there is one.
    private func press(_ names: String...) async throws {
        let list = names.map { "'\($0)'" }.joined(separator: ", ")
        try await page.wait(
            for: "the button \(list)",
            """
            const nameOf = (button) => button.getAttribute("aria-label") ?? button.textContent.trim();
            const button = [...document.querySelectorAll("button")].find((each) => [\(list)].includes(nameOf(each)));
            button?.click();
            return !!button;
            """)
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

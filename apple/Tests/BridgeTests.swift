import Foundation
import Shell
import XCTest

@testable import SimplePaperless

@MainActor
final class BridgeTests: XCTestCase {
    private let files = makeTestFiles()

    override func tearDown() async throws { files.removeAll() }

    func testItSaysWhatTheDeviceCanDo() async throws {
        let model = AppModel(Launch.forTests(server: nil, websiteData: .nonPersistent()))
        let page = Page(model.web)
        defer { page.close() }
        try await page.wait(for: "the client", "return !!document.querySelector('#root, body > div')")
        let kind = try await page.text("return typeof (\(ask("{ type: 'capabilities' }"))).scan")
        XCTAssertEqual(kind, "boolean")
        #if os(macOS)
            let canScan = try await page.isTrue("return (\(ask("{ type: 'capabilities' }"))).scan")
            XCTAssertFalse(canScan)
        #endif
    }

    func testItRefusesWhatItDoesNotKnow() async throws {
        let page = try await makePage(files: files) { _ in emptyPage }
        defer { page.close() }
        for message in [
            "{ type: 'token' }", "{ type: 'server', url: 'https://example.com' }", "'scan'", "{}",
        ] {
            let isRefused = try await page.isTrue(
                "try { \(ask(message)); return false; } catch { return true; }")
            XCTAssertTrue(isRefused, message)
        }
    }

    func testAScanCanBeFetchedOnce() async throws {
        let inbox = Inbox(directory: files.inbox)
        let router = ShellRouter(
            files: StaticFiles(root: Launch.client), inbox: inbox, outbox: Outbox(directory: files.outbox))
        let page = try await makePage(files: files, inbox: inbox, scanner: StubScanner(files: files)) {
            await router.respond(to: $0)
        }
        defer { page.close() }
        let answer = try await page.text(
            """
            const { file } = \(ask("{ type: 'scan' }"));
            const first = await fetch(`/shell/inbox/${file.id}`);
            const text = await first.text();
            const second = await fetch(`/shell/inbox/${file.id}`);
            return [file.type, file.size, first.status, text, second.status].join(" ");
            """)
        XCTAssertEqual(answer, "application/pdf 8 200 %PDF-1.7 404")
    }

    private func ask(_ message: String) -> String {
        "await window.webkit.messageHandlers.simplePaperless.postMessage(\(message))"
    }
}

private struct StubScanner: PaperScanner {
    let files: TemporaryFiles
    let isAvailable = true

    func scan() async throws -> URL? {
        let file = try files.newFile()
        try Data("%PDF-1.7".utf8).write(to: file)
        return file
    }
}

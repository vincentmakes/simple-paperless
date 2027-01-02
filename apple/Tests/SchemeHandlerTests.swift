import Foundation
import Gateway
import Shell
import WebKit
import XCTest

@testable import SimplePaperless

/// What only WebKit can show of the scheme handler: how bodies arrive, and that a request which ends early does not
/// end the app.
@MainActor
final class SchemeHandlerTests: XCTestCase {
    private let files = makeTestFiles()

    override func tearDown() async throws { files.removeAll() }

    /// A page whose every POST is refused, with the size of its body as the text.
    private func makeCountingPage() async throws -> Page {
        try await makePage(files: files) { request in
            guard request.method == "POST" else { return emptyPage }
            let length = (try? request.body.size()) ?? -1
            return ShellResponse(
                status: 413, headers: ["Content-Type": "text/plain"], body: .data(Data("\(length)".utf8)))
        }
    }

    /// Posts what the script makes of `bytes`. Gives the status, and how much of the body has arrived.
    private func post(
        _ body: String, size: Int, from page: Page
    ) async throws -> (status: Int?, received: Int) {
        let result = try await page.run(
            """
            const bytes = new Uint8Array(size);
            const body = \(body);
            return await new Promise((resolve) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/upload");
              xhr.onloadend = () => resolve({ status: xhr.status, text: xhr.responseText });
              xhr.send(body);
            });
            """, ["size": size])
        let answer = try XCTUnwrap(result as? [String: Any])
        let received = try XCTUnwrap((answer["text"] as? String).flatMap { Int($0) })
        return (answer["status"] as? Int, received)
    }

    /// Twice as much as a piece of an upload has (`PIECE_BYTES` in `nativeShell.ts`). Whether WebKit hands it over as
    /// data or as a stream is its own affair.
    func testPlainBytesArriveWholeAndLeaveNoFile() async throws {
        let size = 8 * 1024 * 1024
        let page = try await makeCountingPage()
        defer { page.close() }
        let answer = try await post("bytes.buffer", size: size, from: page)
        // The real status: for a failed request it would be 0, and the client would speak of the connection.
        XCTAssertEqual(answer.status, 413)
        XCTAssertEqual(answer.received, size)
        try await eventually("the file of the body to be deleted") { leftovers(in: self.files).isEmpty }
    }

    /// The reason for the outbox, and a limit of WebKit and not of this app. **If this fails, that is good news**: WebKit
    /// delivers files by now. Once every system that the app supports does so, `Outbox` with its addresses,
    /// `X-Shell-Body`, `stageBody` in `nativeShell.ts` and `multipart.ts` can go, and the client uploads here as in
    /// a browser.
    func testWebKitDropsTheFileOfAForm() async throws {
        let size = 1024 * 1024
        let page = try await makeCountingPage()
        defer { page.close() }
        let answer = try await post(
            "(() => { const form = new FormData(); form.append('file', new Blob([bytes]), 'a.pdf'); return form; })()",
            size: size, from: page)
        XCTAssertEqual(answer.status, 413)
        XCTAssertLessThan(answer.received, size)
    }

    func testEndingARequestEarlyIsHarmless() async throws {
        let released = Counter()
        let page = try await makePage(files: files) { request in
            guard request.url.path == "/endless" else { return emptyPage }
            return ShellResponse(
                status: 200, headers: ["Content-Type": "application/octet-stream"],
                body: .stream(
                    BodyStream(
                        next: {
                            try await Task.sleep(nanoseconds: 1_000_000)
                            return Data(count: 64 * 1024)
                        }, release: { released.add() })))
        }
        defer { page.close() }
        for round in 1...20 {
            try await page.run(
                """
                const answers = [1, 2, 3].map(() => fetch("/endless").catch(() => null));
                window.answers = await Promise.all(answers);
                """)
            // By leaving the page, and by the page itself. Both reach `webView(_:stop:)`.
            if round.isMultiple(of: 2) {
                try await page.reload()
            } else {
                try await page.run(
                    "await Promise.all(window.answers.map((answer) => answer?.body?.cancel()))")
            }
        }
        try await page.reload()
        // An exception of WebKit would have ended this process long before.
        try await eventually("the end of every stream") { released.value == 60 }
    }
}

/// `@unchecked`: `count` is private and touched only inside of `lock`.
private final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0

    var value: Int { lock.withLock { count } }
    func add() { lock.withLock { count += 1 } }
}

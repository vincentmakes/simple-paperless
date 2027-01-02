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

    func testALargeFormArrivesWholeAndLeavesNoFile() async throws {
        let size = 30 * 1024 * 1024
        let page = try await makePage(files: files) { request in
            guard request.method == "POST" else { return emptyPage }
            var length = -1
            if case .file(let url) = request.body {
                let attributes = try? FileManager.default.attributesOfItem(atPath: url.path)
                length = (attributes?[.size] as? NSNumber)?.intValue ?? -1
            }
            return ShellResponse(
                status: 413, headers: ["Content-Type": "text/plain"], body: .data(Data("\(length)".utf8)))
        }
        defer { page.close() }
        let result = try await page.run(
            """
            const form = new FormData();
            form.append("file", new Blob([new Uint8Array(size)]), "large.pdf");
            return await new Promise((resolve) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/upload");
              xhr.onloadend = () => resolve({ status: xhr.status, text: xhr.responseText });
              xhr.send(form);
            });
            """, ["size": size])
        let answer = try XCTUnwrap(result as? [String: Any])
        // The real status: for a failed request it would be 0, and the client would speak of the connection.
        XCTAssertEqual(answer["status"] as? Int, 413)
        let received = try XCTUnwrap((answer["text"] as? String).flatMap { Int($0) })
        XCTAssertGreaterThan(received, size)
        XCTAssertLessThan(received, size + 1024)
        try await eventually("the file of the body to be deleted") { leftovers(in: self.files).isEmpty }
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

import Foundation
import Gateway
import Testing

@testable import Shell

/// A folder that goes away with the test.
final class Folder: Sendable {
    let url: URL

    init() {
        url = FileManager.default.temporaryDirectory.appendingPathComponent("ShellTests-\(UUID())")
        try! FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    }

    deinit { try? FileManager.default.removeItem(at: url) }

    @discardableResult
    func write(_ text: String, to path: String) -> URL {
        let file = url.appendingPathComponent(path)
        try! FileManager.default.createDirectory(
            at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try! Data(text.utf8).write(to: file)
        return file
    }

    /// Every file below, by its path.
    var contents: [String] {
        (FileManager.default.enumerator(atPath: url.path)?.allObjects as? [String] ?? []).sorted()
    }
}

/// `@unchecked`: everything is touched inside of `lock`.
final class Box<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Value

    init(_ value: Value) { stored = value }

    var value: Value { lock.withLock { stored } }
    func update(_ change: (inout Value) -> Void) { lock.withLock { change(&stored) } }
}

/// Answers in place of Paperless-ngx.
struct StubTransport: UpstreamTransport {
    let answer: @Sendable (UpstreamRequest) async throws -> UpstreamResponse

    func send(_ request: UpstreamRequest) async throws -> UpstreamResponse { try await answer(request) }
}

extension UpstreamResponse {
    static func json(_ text: String, status: Int = 200, headers: HeaderList = [:]) -> UpstreamResponse {
        var headers = headers
        headers.fill(from: ["Content-Type": "application/json"])
        return UpstreamResponse(status: status, headers: headers, body: BodyStream([Data(text.utf8)]))
    }
}

extension ShellResponse {
    func text() async throws -> String {
        String(decoding: try await chunks().collect(), as: UTF8.self)
    }
}

func appURL(_ path: String) -> URL { URL(string: "app://simple-paperless\(path)")! }

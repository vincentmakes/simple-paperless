import Foundation

@testable import Gateway

func configuration(
    _ paperlessURL: String = "http://paperless.internal:8000", maxUploadMB: Int = 100
) -> Configuration {
    try! Configuration(paperlessURL: paperlessURL, maxUploadMB: maxUploadMB, appVersion: "1.2.3")
}

/// Answers every request the same way, and remembers what was asked.
actor FakePaperless: UpstreamTransport {
    enum Answer: Sendable {
        case json(Int, JSONValue, HeaderList = [:])
        case text(Int, String)
        case body(BodyStream)
        case failure(any Error)
    }

    private(set) var requests: [UpstreamRequest] = []
    private var answer: Answer

    init(_ answer: Answer) { self.answer = answer }

    func respond(_ answer: Answer) { self.answer = answer }

    func send(_ request: UpstreamRequest) async throws -> UpstreamResponse {
        requests.append(request)
        switch answer {
        case .json(let status, let value, let headers):
            return UpstreamResponse(
                status: status, headers: headers, body: BodyStream([value.encoded()]))
        case .text(let status, let text):
            return UpstreamResponse(status: status, headers: [:], body: BodyStream([Data(text.utf8)]))
        case .body(let stream): return UpstreamResponse(status: 200, headers: [:], body: stream)
        case .failure(let error): throw error
        }
    }
}

/// Keeps what was logged. `@unchecked`: everything is touched inside of `lock`.
final class LogBook: GatewayLogger, @unchecked Sendable {
    private let lock = NSLock()
    private var entries: [GatewayLogEvent] = []

    func log(_ event: GatewayLogEvent) { lock.withLock { entries.append(event) } }
    var events: [GatewayLogEvent] { lock.withLock { entries } }
}

/// Counts, for what is called from anywhere. `@unchecked`: as above.
final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    private var most = 0

    func increase() {
        lock.withLock {
            count += 1
            most = max(most, count)
        }
    }
    func decrease() { lock.withLock { count -= 1 } }
    var value: Int { lock.withLock { count } }
    /// The highest value it ever had.
    var highest: Int { lock.withLock { most } }
}

let user: JSONValue = [
    "user": ["id": 1, "username": "x"], "settings": ["version": "3.6.3"], "permissions": [],
]
let app: HeaderList = ["X-Requested-With": "SimplePaperless", "Content-Type": "application/json"]

func post(_ target: String, _ body: String, _ headers: HeaderList = app) -> GatewayRequest {
    GatewayRequest(method: "POST", target: target, headers: headers, body: .data(Data(body.utf8)))
}

func get(_ target: String) -> GatewayRequest { GatewayRequest(method: "GET", target: target) }

extension GatewayResponse {
    var data: Data {
        if case .data(let data) = body { data } else { Data() }
    }
    var json: JSONValue { (try? JSONValue(parsing: data)) ?? .null }
    /// `403 csrf_failed`
    var outcome: String { "\(status) \(json["detail"]?["code"]?.string ?? "-")" }
    var message: String { json["detail"]?["message"]?.string ?? "" }
}

import Foundation

@testable import Gateway

/// One recorded test of the Python gateway. The format is described in `apple/contract/README.md`.
struct Case: Sendable {
    struct Step: Sendable {
        let gateway: Int
        let client: Int
        let request: Message
        let upstream: [Exchange]
        let response: Message
    }

    struct Exchange: Sendable {
        let request: Message
        /// Together with an `error` only when the connection broke in the middle of the body.
        let response: Message?
        let error: String?
    }

    /// A request or a response; what does not belong to the kind is empty.
    struct Message: Sendable {
        var method = ""
        var url = ""
        var status = 0
        var headers: HeaderList
        var body: Body
    }

    enum Body: Sendable, Equatable {
        case none
        case json(JSONValue)
        case bytes(Data)

        var data: Data {
            switch self {
            case .none: Data()
            case .json(let value): value.encoded()
            case .bytes(let data): data
            }
        }
    }

    struct Malformed: Error { let reason: String }

    /// `tests/api/test_auth.py::test_mfa` without the directories.
    let name: String
    let paperlessURL: String
    let gateways: [JSONObject]
    let flags: [String]
    let steps: [Step]

    /// The name without the parameters.
    var test: String { String(name.prefix { $0 != "[" }) }

    init(_ json: JSONValue) throws {
        let fullName = try Self.need(json["name"]?.string, "name")
        name = fullName.hasPrefix("tests/api/") ? String(fullName.dropFirst(10)) : fullName
        paperlessURL = try Self.need(json["paperless_url"]?.string, "paperless_url")
        gateways = try Self.need(json["gateways"]?.array, "gateways").map {
            try Self.need($0["settings"]?.object, "settings")
        }
        flags = try Self.need(json["flags"]?.array, "flags").map { try Self.need($0.string, "flag") }
        // A case with a flag may have steps without an answer. Nobody reads them.
        steps = flags.isEmpty ? try Self.need(json["steps"]?.array, "steps").map(Self.step) : []
    }

    private static func step(_ json: JSONValue) throws -> Step {
        Step(
            gateway: try need(json["gateway"]?.int, "gateway"),
            client: try need(json["client"]?.int, "client"),
            request: try message(need(json["request"], "request")),
            upstream: try need(json["upstream"]?.array, "upstream").map { exchange in
                let result = Exchange(
                    request: try message(need(exchange["request"], "request")),
                    response: try exchange["response"].map(message),
                    error: exchange["error"]?.string)
                guard result.response != nil || result.error != nil else {
                    throw Malformed(reason: "an upstream request has neither a response nor an error")
                }
                return result
            },
            response: try message(need(json["response"], "response")))
    }

    private static func message(_ json: JSONValue) throws -> Message {
        var message = Message(
            method: json["method"]?.string ?? "", url: json["url"]?.string ?? "",
            status: json["status"]?.int ?? 0, headers: [:],
            body: try body(need(json["body"], "body")))
        for header in try need(json["headers"]?.array, "headers") {
            guard let pair = header.array, pair.count == 2, let name = pair[0].string,
                var value = pair[1].string
            else { throw Malformed(reason: "a header is no pair of texts") }
            // JSON is written anew here, and then has another length.
            if name == "content-length", case .json = message.body {
                value = String(message.body.data.count)
            }
            message.headers.append(name, value)
        }
        return message
    }

    private static func body(_ json: JSONValue) throws -> Body {
        if json == .null { return .none }
        if let value = json["json"] { return .json(value) }
        if let text = json["text"]?.string { return .bytes(Data(text.utf8)) }
        if let data = json["base64"]?.string.flatMap({ Data(base64Encoded: $0) }) {
            return .bytes(data)
        }
        throw Malformed(reason: "a body of an unknown kind")
    }

    private static func need<Value>(_ value: Value?, _ name: String) throws -> Value {
        guard let value else { throw Malformed(reason: "\(name) is missing or has another type") }
        return value
    }
}

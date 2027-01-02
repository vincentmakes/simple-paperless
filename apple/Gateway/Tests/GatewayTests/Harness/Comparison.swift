import Foundation

@testable import Gateway

/// What differs between what was recorded and what the Swift gateway did, each as one sentence. Nothing in
/// here decides what a test is; it only compares.
enum Comparison {
    // ── Requests to Paperless-ngx ────────────────────────────────────────────

    /// Compared whenever either side has them.
    static let comparedRequestHeaders = [
        "authorization", "accept", "content-type", "range", "if-range", "if-none-match",
        "accept-encoding", "user-agent", "x-session-token",
    ]
    /// Made by what carries the request, `httpx` there and `URLSession` here.
    static let transportHeaders = ["host", "connection", "content-length"]

    static func request(sent: UpstreamRequest, recorded: Case.Message) throws -> [String] {
        var problems: [String] = []
        for name in comparedRequestHeaders {
            let values = [recorded.headers, sent.headers].map { headers in
                all(name, in: headers).map { name == "content-type" ? mediaType($0) : $0 }
            }
            if values[0] != values[1] {
                problems.append("header \(name): recorded \(show(values[0])), sent \(show(values[1]))")
            }
        }
        let known = comparedRequestHeaders + transportHeaders
        for name in names(sent.headers) where !known.contains(name) {
            problems.append("header \(name) was sent, which the recording does not have")
        }
        for name in names(recorded.headers) where !known.contains(name) {
            problems.append("header \(name) was recorded, and nothing here says how to compare it")
        }
        let type = recorded.headers["content-type"] ?? ""
        if let difference = body(
            recorded: recorded.body, type: type, got: try sent.body.read(),
            gotType: sent.headers["content-type"] ?? type)
        {
            problems.append(difference)
        }
        return problems
    }

    /// Whether these are the same address, as path and decoded parameters. The order of these does not matter.
    static func sameURL(_ one: String, _ other: String) -> Bool {
        let parts = [one, other].map {
            $0.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        }
        let queries = parts.map { formPairs($0.count > 1 ? $0[1] : "").sorted() }
        return parts[0][0] == parts[1][0] && queries[0] == queries[1]
    }

    // ── Answers to the web client ────────────────────────────────────────────

    /// Headers of the Python gateway that the app leaves out on purpose, each with the reason.
    static let ignoredResponseHeaders = [
        "strict-transport-security": "the app's scheme has no TLS of its own",
        "cross-origin-opener-policy": "nothing else opens the window of the app",
        "clear-site-data": "belongs to deleting the cookie, which the app has not",
        "vary": "says Cookie, which the app has not",
        "server": "of the web server around the Python gateway",
        "date": "of the web server around the Python gateway",
    ]

    static func response(
        status: Int, headers: HeaderList, body: Data, recorded: Case.Message
    ) -> [String] {
        var problems: [String] = []
        if status != recorded.status {
            problems.append("status: recorded \(recorded.status), got \(status)")
        }
        var isJSON = false
        if case .json = recorded.body { isJSON = true }
        for name in names(recorded.headers) where ignoredResponseHeaders[name] == nil {
            // JSON is written anew, and may have another length. It has to be the right one all the same.
            if name == "content-length", isJSON { continue }
            let values = [recorded.headers, headers].map { headers in
                all(name, in: headers).map { name == "content-type" ? mediaType($0) : $0 }
            }
            if values[0] != values[1] {
                problems.append("header \(name): recorded \(show(values[0])), got \(show(values[1]))")
            }
        }
        for name in names(headers) where recorded.headers[name] == nil {
            problems.append("header \(name) is there, which the recording does not have")
        }
        if let length = headers["content-length"], length != String(body.count) {
            problems.append("header content-length says \(length), but the body has \(body.count) bytes")
        }
        if case .json(let value) = recorded.body, let detail = value["detail"], detail["code"] != nil {
            problems += error(recorded: detail, got: body)
        } else if let difference = self.body(
            recorded: recorded.body, type: recorded.headers["content-type"] ?? "", got: body,
            gotType: headers["content-type"] ?? "")
        {
            problems.append(difference)
        }
        return problems
    }

    /// The sentences of the validation are Pydantic's there and ours here, and nobody reads them: the client
    /// has one of its own for `invalid_request`. They only have to name the same place.
    private static func error(recorded: JSONValue, got body: Data) -> [String] {
        guard let value = try? JSONValue(parsing: body), let object = value.object,
            object.count == 1, let detail = value["detail"]?.object
        else { return ["body: no error of the one shape: \(show(body))"] }
        var expected = recorded.object ?? [:]
        var actual = detail
        if recorded["code"]?.string == "invalid_request" {
            let message = actual["message"]?.string ?? ""
            let sentence = expected["message"]?.string ?? ""
            expected["message"] = nil
            actual["message"] = nil
            if message.isEmpty { return ["body.detail.message is missing or empty"] }
            if let location = location(in: sentence), location != self.location(in: message) {
                return [
                    "body.detail.message: recorded \(show(sentence)), got \(show(message)), "
                        + "which has to begin with \(show(location + ": "))"
                ]
            }
        }
        return difference(.object(expected), .object(actual), at: "body.detail").map { [$0] } ?? []
    }

    /// `filters.tags_all.0` of `filters.tags_all.0: Input should be …`. A sentence without a place can have a
    /// colon as well, but not in its first word.
    static func location(in message: String) -> String? {
        guard let end = message.range(of: ": ") else { return nil }
        let location = message[..<end.lowerBound]
        return location.isEmpty || location.contains(" ") ? nil : String(location)
    }

    // ── Bodies ───────────────────────────────────────────────────────────────

    static func body(
        recorded: Case.Body, type: String, got data: Data, gotType: String
    ) -> String? {
        if case .json(let value) = recorded {
            guard let got = try? JSONValue(parsing: data) else {
                return "body: recorded JSON, got \(show(data))"
            }
            return difference(value, got, at: "body")
        }
        let expected = recorded.data
        switch mediaType(type).prefix(while: { $0 != ";" }) {
        case "application/x-www-form-urlencoded":
            let pairs = [expected, data].map { formPairs(String(decoding: $0, as: UTF8.self)) }
            return pairs[0] == pairs[1] ? nil : "body: recorded \(pairs[0]), got \(pairs[1])"
        case "multipart/form-data":
            return multipart(expected, type, data, gotType)
        default:
            return expected == data
                ? nil : "body: recorded \(show(expected)), got \(show(data))"
        }
    }

    /// The first place where two values differ. Stricter than `==`: texts are compared by code point, so that
    /// an `é` in two of them is another one than in one.
    static func difference(_ recorded: JSONValue, _ got: JSONValue, at path: String) -> String? {
        switch (recorded, got) {
        case (.object(let one), .object(let other)):
            for (key, value) in one {
                guard let there = other[key] else { return "\(path).\(key) is missing" }
                if let found = difference(value, there, at: "\(path).\(key)") { return found }
            }
            for (key, _) in other where one[key] == nil {
                return "\(path).\(key) is there, which the recording does not have"
            }
            return nil
        case (.array(let one), .array(let other)):
            for (index, (value, there)) in zip(one, other).enumerated() {
                if let found = difference(value, there, at: "\(path)[\(index)]") { return found }
            }
            return one.count == other.count
                ? nil : "\(path): recorded \(one.count) entries, got \(other.count)"
        case (.string(let one), .string(let other)) where !one.utf8.elementsEqual(other.utf8):
            return "\(path): recorded \(show(one)), got \(show(other))"
        default:
            return recorded == got ? nil : "\(path): recorded \(show(recorded)), got \(show(got))"
        }
    }

    struct Part: Equatable {
        var name: String?
        var fileName: String?
        var type: String?
        var data: Data
    }

    private static func multipart(
        _ expected: Data, _ expectedType: String, _ data: Data, _ type: String
    ) -> String? {
        guard let recorded = parts(of: expected, type: expectedType) else {
            return "body: the recorded form cannot be read"
        }
        guard let got = parts(of: data, type: type) else {
            return "body: recorded a form, got something that is none"
        }
        for (index, (one, other)) in zip(recorded, got).enumerated() where one != other {
            return "body, part \(index): recorded \(show(one)), got \(show(other))"
        }
        return recorded.count == got.count
            ? nil : "body: recorded \(recorded.count) parts, got \(got.count)"
    }

    /// The parts of a form, or `nil` if it is not a complete one.
    static func parts(of data: Data, type: String) -> [Part]? {
        guard let boundary = parameter("boundary", of: type), !boundary.isEmpty else { return nil }
        // With a line break in front, every boundary looks the same, the first one included.
        var rest = Data("\r\n".utf8) + data
        let delimiter = Data("\r\n--\(boundary)".utf8)
        var parts: [Part] = []
        guard let first = rest.range(of: delimiter), first.lowerBound == rest.startIndex else {
            return nil
        }
        rest = rest[first.upperBound...]
        while !rest.starts(with: Data("--".utf8)) {
            guard rest.starts(with: Data("\r\n".utf8)),
                let headEnd = rest.range(of: Data("\r\n\r\n".utf8)),
                let end = rest.range(of: delimiter, in: headEnd.lowerBound + 2..<rest.endIndex)
            else { return nil }
            var part = Part(data: Data(rest[headEnd.upperBound..<max(headEnd.upperBound, end.lowerBound)]))
            for line in String(decoding: rest[..<headEnd.lowerBound], as: UTF8.self)
                .components(separatedBy: "\r\n") where !line.isEmpty
            {
                let pieces = line.split(separator: ":", maxSplits: 1).map {
                    String($0).trimmingWhitespace()
                }
                guard pieces.count == 2 else { return nil }
                switch pieces[0].lowercased() {
                case "content-disposition":
                    part.name = parameter("name", of: pieces[1])
                    part.fileName = parameter("filename", of: pieces[1])
                case "content-type": part.type = mediaType(pieces[1])
                default: return nil
                }
            }
            parts.append(part)
            rest = rest[end.upperBound...]
        }
        return parts
    }

    // ── Pieces ───────────────────────────────────────────────────────────────

    struct Pair: Comparable, CustomStringConvertible {
        let name: String
        let value: String
        var description: String { "\(name)=\(value)" }

        static func < (one: Pair, other: Pair) -> Bool {
            (one.name, one.value) < (other.name, other.value)
        }
    }

    static func formPairs(_ text: String) -> [Pair] {
        text.split(separator: "&").map { pair in
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
                .map { String($0).percentDecoded(plusIsSpace: true) }
            return Pair(name: parts[0], value: parts.count > 1 ? parts[1] : "")
        }
    }

    /// The type and its parameters in one spelling, without the boundary of a form, which is random.
    static func mediaType(_ value: String) -> String {
        let pieces = value.split(separator: ";").map { String($0).trimmingWhitespace().lowercased() }
        return (pieces.prefix(1) + pieces.dropFirst().filter { !$0.hasPrefix("boundary=") }.sorted())
            .joined(separator: ";")
    }

    private static func parameter(_ name: String, of value: String) -> String? {
        // Quoted or not. No test has a semicolon or a quotation mark inside of one.
        for piece in value.split(separator: ";").dropFirst() {
            let pair = piece.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
                .map { String($0).trimmingWhitespace() }
            guard pair.count == 2, pair[0].lowercased() == name else { continue }
            return pair[1].hasPrefix("\"") && pair[1].hasSuffix("\"") && pair[1].count >= 2
                ? String(pair[1].dropFirst().dropLast()) : pair[1]
        }
        return nil
    }

    private static func all(_ name: String, in headers: HeaderList) -> [String] {
        headers.fields.filter { $0.name.lowercased() == name }.map(\.value)
    }

    /// Every name once, in lower case.
    private static func names(_ headers: HeaderList) -> [String] {
        Set(headers.fields.map { $0.name.lowercased() }).sorted()
    }

    static func show(_ values: [String]) -> String {
        values.isEmpty ? "nothing" : values.map(show).joined(separator: " and ")
    }

    static func show(_ text: String) -> String { text.debugDescription }

    static func show(_ value: JSONValue) -> String { cut(String(decoding: value.encoded(), as: UTF8.self)) }

    static func show(_ data: Data) -> String {
        guard !data.isEmpty else { return "nothing" }
        guard let text = String(data: data.prefix(200), encoding: .utf8) else {
            return "\(data.count) bytes \(data.prefix(16).map { String($0, radix: 16) })"
        }
        return "\(data.count) bytes \(show(cut(text)))"
    }

    private static func show(_ part: Part) -> String {
        "\(part.name ?? "no name"), file \(part.fileName ?? "none"), type \(part.type ?? "none"), "
            + show(part.data)
    }

    private static func cut(_ text: String) -> String {
        text.count > 200 ? "\(text.prefix(200))…" : text
    }
}

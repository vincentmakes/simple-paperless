import Foundation
import Gateway

/// What the shell answers to a request.
public struct ShellResponse: Sendable {
    public enum Body: Sendable {
        case data(Data)
        /// A file of the bundle. It stays where it is.
        case file(URL)
        case stream(BodyStream)
    }

    public var status: Int
    public var headers: HeaderList
    public var body: Body

    public init(status: Int, headers: HeaderList = [:], body: Body = .data(Data())) {
        self.status = status
        self.headers = headers
        self.body = body
    }

    /// The body in pieces, whatever it is, so that there is one way to send it. Files are read away from
    /// the thread of the caller.
    public func chunks() -> BodyStream {
        switch body {
        case .data(let data): BodyStream(data.isEmpty ? [] : [data])
        case .file(let url): FileChunks.stream(of: url)
        case .stream(let stream): stream
        }
    }

    /// For `HTTPURLResponse`, which takes every name once. Values of the same name are joined, as HTTP
    /// allows.
    public var headerFields: [String: String] {
        var fields: [String: String] = [:]
        var names: [String: String] = [:]
        for field in headers.fields {
            let name = names[field.name.lowercased()] ?? field.name
            names[field.name.lowercased()] = name
            fields[name] = fields[name].map { "\($0), \(field.value)" } ?? field.value
        }
        return fields
    }
}

extension ShellResponse {
    init(_ response: GatewayResponse) {
        let body: Body =
            switch response.body {
            case .data(let data): .data(data)
            case .stream(let stream): .stream(stream)
            }
        self.init(status: response.status, headers: response.headers, body: body)
    }

    /// An error of the shell itself, in the shape of the gateway's, because the client reads no other one.
    /// The codes are those of `dev/ARCHITECTURE.md`.
    public static func error(_ status: Int, _ code: String, _ message: String) -> ShellResponse {
        json(["detail": ["code": code, "message": message]], status: status)
    }

    /// An answer of the shell itself.
    static func json(_ value: some Encodable, status: Int = 200) -> ShellResponse {
        let data = (try? JSONEncoder().encode(value)) ?? Data()
        var headers: HeaderList = [
            "Content-Type": "application/json", "Content-Length": String(data.count),
            "Cache-Control": "no-store",
        ]
        headers.fill(from: SecurityHeaders.all)
        return ShellResponse(status: status, headers: headers, body: .data(data))
    }

    static let notFound = error(404, "not_found", "Not found.")
    static let methodNotAllowed = error(405, "method_not_allowed", "Method not allowed.")
}

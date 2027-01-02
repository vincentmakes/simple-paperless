import Foundation

/// The body of a request, towards the gateway and towards Paperless-ngx.
///
/// An upload can have 100 MB and is never held in memory whole, hence the file. Whoever puts a file here
/// keeps it until the answer is there, and removes it afterwards.
public enum RequestBody: Sendable, Equatable {
    case none
    case data(Data)
    case file(URL)

    /// Its length in bytes, without reading it.
    public func size() throws -> Int {
        switch self {
        case .none: return 0
        case .data(let data): return data.count
        case .file(let url):
            // Of a link, these would be about the link.
            let path = url.resolvingSymlinksInPath().path
            let attributes = try FileManager.default.attributesOfItem(atPath: path)
            return (attributes[.size] as? NSNumber)?.intValue ?? 0
        }
    }

    /// The bytes. Only after its size has been checked.
    func read() throws -> Data {
        switch self {
        case .none: return Data()
        case .data(let data): return data
        case .file(let url): return try Data(contentsOf: url)
        }
    }
}

/// What the web client asks the gateway.
public struct GatewayRequest: Sendable {
    public var method: String
    /// The path as sent, still percent-encoded.
    public var path: String
    /// What follows the `?` as sent, still percent-encoded; empty if there is nothing.
    public var query: String
    public var headers: HeaderList
    public var body: RequestBody

    public init(
        method: String, path: String, query: String = "", headers: HeaderList = [:],
        body: RequestBody = .none
    ) {
        self.method = method
        self.path = path
        self.query = query
        self.headers = headers
        self.body = body
    }

    /// `target` is path and query in one, as in the first line of an HTTP request.
    public init(
        method: String, target: String, headers: HeaderList = [:], body: RequestBody = .none
    ) {
        let parts = target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
        self.init(
            method: method, path: String(parts[0]), query: parts.count > 1 ? String(parts[1]) : "",
            headers: headers, body: body)
    }
}

/// What the web client gets.
///
/// Whoever does not read a streamed body to its end has to let go of it, or call its `release()`: the
/// connection to Paperless-ngx stays open until then.
public struct GatewayResponse: Sendable {
    public enum Body: Sendable {
        case data(Data)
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
}

extension GatewayResponse {
    static func json(_ value: JSONValue, status: Int = 200) -> GatewayResponse {
        let data = value.encoded()
        return GatewayResponse(
            status: status,
            headers: ["Content-Type": "application/json", "Content-Length": String(data.count)],
            body: .data(data))
    }

    /// A 204. The Python gateway names a type there as well, although there is no body.
    static func noContent() -> GatewayResponse {
        GatewayResponse(status: 204, headers: ["Content-Type": "application/json"])
    }

    static func error(_ error: ApiError) -> GatewayResponse {
        .json(["detail": error.detail], status: error.status)
    }
}

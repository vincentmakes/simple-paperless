import Foundation

/// Carries one request to Paperless-ngx and brings the answer back. The app has one on `URLSession`; the
/// tests have a stub.
///
/// What an implementation has to keep to, because the gateway cannot check it:
///
/// - **It follows no redirect.** One would take the token to an address that nobody configured. The 3xx
///   comes back as the answer, and the gateway makes an error of it (`test_redirects_are_not_followed`).
///   With `URLSession`, answer `willPerformHTTPRedirection` with `nil`.
/// - **It keeps and sends no cookies**, credentials or cached answers: the token in the request is the only
///   thing that says who asks (`test_users_do_not_share_upstream_cookies`). With `URLSession`: an ephemeral
///   configuration without cookie storage, credential storage and cache.
/// - **It sends the headers as they are** and adds only what the protocol needs, such as `Host` and
///   `Content-Length`. In particular it leaves `Authorization` and `Accept-Encoding` alone.
/// - **Headers and body of the answer fit together.** If it undoes a `Content-Encoding`, it takes that
///   header and `Content-Length` away. The answer to a request that accepts `gzip, deflate` has to be
///   decoded, by the transport.
/// - **It returns as soon as the headers are there.** The body is pulled from the stream, and releasing the
///   stream ends the connection.
/// - **It keeps to `timeout`**: so long may it take to connect, and to wait for the next bytes. It is not
///   the time for the whole answer, which for a large file may be long.
/// - **It throws `UpstreamFailure`** when there is no answer, and the stream does when it breaks off.
///   Anything else counts as a mistake in the program. When the task is cancelled, it throws
///   `CancellationError`.
/// - **It logs nothing** of the request but method, path and status.
public protocol UpstreamTransport: Sendable {
    func send(_ request: UpstreamRequest) async throws -> UpstreamResponse
}

public struct UpstreamRequest: Sendable {
    public let method: String
    /// Always at the address of the configuration.
    public let url: URL
    public let headers: HeaderList
    public let body: RequestBody
    /// In seconds.
    public let timeout: Double
}

public struct UpstreamResponse: Sendable {
    public let status: Int
    public let headers: HeaderList
    public let body: BodyStream

    public init(status: Int, headers: HeaderList, body: BodyStream) {
        self.status = status
        self.headers = headers
        self.body = body
    }
}

/// Why there is no answer, or no complete one. For the web client it is all the same,
/// `paperless_unreachable`, as in the Python gateway; the log tells them apart.
public enum UpstreamFailure: String, Error, Sendable {
    /// No connection: a wrong name, nobody listening, a certificate that is not trusted.
    /// `httpx.ConnectError`.
    case unreachable
    /// `httpx.ConnectTimeout`, `ReadTimeout` and the like.
    case timeout
    /// The connection broke, or what came was no HTTP. `httpx.ReadError`, `RemoteProtocolError`.
    case interrupted
}

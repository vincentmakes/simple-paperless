import Foundation

/// The way to Paperless-ngx. It is the same for everybody and knows nothing about a user: whose request it
/// is says `PaperlessClient`, in every single one.
struct Upstream: Sendable {
    let configuration: Configuration
    let transport: any UpstreamTransport
    let logger: (any GatewayLogger)?
}

/// Paperless-ngx as one user sees it. A port of `backend/app/services/paperless_client.py`.
///
/// It is the only type that makes a request to Paperless-ngx. Every path is written out in one of its
/// methods, relative to the address in the configuration; callers pass typed ids and validated values, never a
/// path or a URL.
///
/// This file has what all methods share. The methods themselves are extensions, one file per resource:
/// `PaperlessClient+Session.swift` and so on.
struct PaperlessClient: Sendable {
    static let apiVersion = 9
    static let acceptJSON = "application/json; version=\(apiVersion)"

    private let upstream: Upstream
    /// `nil` only while somebody is signing in with a password.
    private let token: String?

    init(_ upstream: Upstream, token: String) {
        self.upstream = upstream
        self.token = token
    }

    private init(anonymous upstream: Upstream) {
        self.upstream = upstream
        token = nil
    }

    // ── Requests ─────────────────────────────────────────────────────────────

    /// Asks for JSON, and reads the whole answer. Anything but a 2xx is thrown as the gateway's error.
    func request(
        _ method: HTTPMethod, _ path: UpstreamPath, query: [(String, String)] = [],
        json: JSONValue? = nil
    ) async throws -> Answer {
        try checked(await exchange(method, path, query: query, json: json), method, path)
    }

    /// Sends a request and returns as soon as the answer begins, whatever its status is. For files, and for
    /// forms; for JSON there is `request`.
    ///
    /// The caller has to read the body to its end or release it. If the status is none of those it can deal with,
    /// `failure(of:_:_:)` reads it and makes the error.
    ///
    /// - Parameters:
    ///   - kind: `.file` if the body is handed on instead of read here.
    ///   - headers: `Authorization` and `User-Agent` are added. `Accept-Encoding` is `gzip, deflate` unless it is
    ///     given; a file needs `identity`, because ranges and lengths must be about the bytes that the web client
    ///     gets.
    func send(
        _ method: HTTPMethod, _ path: UpstreamPath, kind: UpstreamRequest.Kind = .call,
        query: [(String, String)] = [],
        headers: HeaderList, body: RequestBody = .none
    ) async throws -> UpstreamResponse {
        var sent: HeaderList = ["User-Agent": "simple-paperless"]
        if let token { sent["Authorization"] = "Token \(token)" }
        sent.fill(from: headers)
        sent.fill(from: ["Accept-Encoding": "gzip, deflate"])
        let request = UpstreamRequest(
            kind: kind, method: method.rawValue, url: try url(path, query), headers: sent, body: body,
            timeout: upstream.configuration.timeoutSeconds)
        do {
            return try await upstream.transport.send(request)
        } catch let failure as UpstreamFailure {
            throw unreachable(failure, method, path)
        }
    }

    /// The error for an answer that was opened with `send` and is no success.
    func failure(
        of response: UpstreamResponse, _ method: HTTPMethod, _ path: UpstreamPath
    ) async throws -> ApiError {
        error(for: try await read(response, method, path), method, path)
    }

    private func exchange(
        _ method: HTTPMethod, _ path: UpstreamPath, query: [(String, String)] = [],
        json: JSONValue? = nil
    ) async throws -> Answer {
        var headers: HeaderList = ["Accept": Self.acceptJSON]
        var body = RequestBody.none
        if let json {
            headers["Content-Type"] = "application/json"
            body = .data(json.encoded())
        }
        let response = try await send(method, path, query: query, headers: headers, body: body)
        return try await read(response, method, path)
    }

    private func url(_ path: UpstreamPath, _ query: [(String, String)]) throws -> URL {
        // Put together as text. `URL(string:relativeTo:)` would drop a path in the configured address.
        var text = upstream.configuration.paperlessURL + path.text
        if !query.isEmpty {
            text +=
                "?"
                + query.map { "\($0.percentEncoded())=\($1.percentEncoded())" }
                .joined(separator: "&")
        }
        guard let url = URL(string: text) else { throw URLError(.badURL) }
        return url
    }

    // ── Answers ──────────────────────────────────────────────────────────────

    /// An answer that has been read.
    struct Answer: Sendable {
        let status: Int
        let headers: HeaderList
        let body: Data

        /// `nil` when it is no JSON.
        var jsonIfReadable: JSONValue? { try? JSONValue(parsing: body) }

        func json() throws -> JSONValue {
            // `null` is no answer either, as in Python.
            guard let value = jsonIfReadable, value != .null else {
                throw ApiError.paperless(
                    "Paperless-ngx did not answer with JSON. Check PAPERLESS_URL.")
            }
            return value
        }
    }

    /// Reads something out of an answer, with the rules of the validation or by hand. An answer of another
    /// shape is the server's error, not one of ours.
    ///
    /// Everything that reads an answer belongs in here: outside, a `ValidationFailure` is an
    /// `internal_error`.
    func mapped<Value>(
        _ json: JSONValue, _ read: (JSONValue) throws -> Value
    ) throws -> Value {
        do {
            return try read(json)
        } catch let failure as ValidationFailure {
            upstream.logger?.log(.unreadableAnswer(errorType: typeName(failure)))
            throw ApiError.paperless("Paperless-ngx sent an answer the gateway cannot read.")
        }
    }

    /// The whole answer, whatever its status is.
    func read(
        _ response: UpstreamResponse, _ method: HTTPMethod, _ path: UpstreamPath
    ) async throws -> Answer {
        do {
            return Answer(
                status: response.status, headers: response.headers,
                body: try await response.body.collect())
        } catch let failure as UpstreamFailure {
            throw unreachable(failure, method, path)
        }
    }

    /// Throws the gateway's error for anything but a 2xx.
    func checked(
        _ answer: Answer, _ method: HTTPMethod, _ path: UpstreamPath
    ) throws -> Answer {
        guard (200..<300).contains(answer.status) else { throw error(for: answer, method, path) }
        return answer
    }

    private func error(
        for answer: Answer, _ method: HTTPMethod, _ path: UpstreamPath
    ) -> ApiError {
        if answer.status >= 500 {
            upstream.logger?.log(
                .paperlessFailed(method: method.rawValue, path: path.text, status: answer.status))
        }
        return UpstreamErrors.error(status: answer.status, body: answer.body)
    }

    private func unreachable(
        _ failure: UpstreamFailure, _ method: HTTPMethod, _ path: UpstreamPath
    ) -> ApiError {
        upstream.logger?.log(
            .paperlessDidNotAnswer(
                method: method.rawValue, path: path.text, errorType: failure.rawValue))
        return ApiError(502, "paperless_unreachable", "The Paperless-ngx server did not answer.")
    }

    // ── Signing in ───────────────────────────────────────────────────────────

    /// Exchanges credentials for the user's API token. In this file, because it is the one request without
    /// a user.
    static func obtainToken(
        from upstream: Upstream, username: String, password: String, code: String?
    ) async throws -> String {
        let client = PaperlessClient(anonymous: upstream)
        var body: JSONObject = ["username": .string(username), "password": .string(password)]
        if let code, !code.isEmpty { body["code"] = .string(code) }
        let answer = try await client.exchange(.post, "/api/token/", json: .object(body))

        switch answer.status {
        case 400:
            // The reason is only in the text, somewhere in an object whose shape has changed before.
            let reasons = answer.jsonIfReadable.map { String(decoding: $0.encoded(), as: UTF8.self) }
            if reasons?.lowercased().contains("mfa code") == true {
                throw ApiError(401, "mfa_required", "A valid one-time code is required.")
            }
            throw wrongCredentials
        case 401, 403:
            throw wrongCredentials
        case 404:
            throw noServer
        default:
            break
        }
        let token = try client.checked(answer, .post, "/api/token/").json()["token"]?.string
        // One that does not fit into a header would only fail in the next request.
        guard let token, Pattern.apiToken.matches(token) else {
            throw ApiError.paperless("Paperless-ngx did not return a token.")
        }
        return token
    }

    private static let wrongCredentials = ApiError(
        401, "invalid_credentials", "Wrong username or password.")

    /// For the addresses that every server has: there, a 404 is not about anything the user asked for
    /// (`test_wrong_paperless_url_is_not_reported_as_wrong_credentials`).
    static let noServer = ApiError.paperless("No Paperless-ngx server answers at PAPERLESS_URL.")
}

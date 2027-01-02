import Foundation

/// The gateway: answers the web client's requests to `/api/v1`, with what Paperless-ngx says to the person
/// who is signed in.
///
/// A port of `backend/app`, which is the reference. What is not here on purpose is in the `README.md`
/// of this package.
public final class Gateway: Sendable {
    static let maxJSONBodyBytes = 1024 * 1024
    /// The framing of the form and the fields that travel with an uploaded file.
    private static let uploadOverheadBytes = 1024 * 1024

    private let context: GatewayContext
    private let router: Router
    private let logger: (any GatewayLogger)?

    public convenience init(
        configuration: Configuration,
        transport: any UpstreamTransport,
        sessions: any SessionStore,
        logger: (any GatewayLogger)? = nil
    ) {
        self.init(
            configuration: configuration, transport: transport, sessions: sessions, logger: logger,
            router: Router())
    }

    init(
        configuration: Configuration, transport: any UpstreamTransport, sessions: any SessionStore,
        logger: (any GatewayLogger)?, router: Router
    ) {
        context = GatewayContext(
            configuration: configuration, sessions: sessions,
            upstream: Upstream(configuration: configuration, transport: transport, logger: logger))
        self.router = router
        self.logger = logger
    }

    /// Answers a request. Whatever goes wrong is an answer as well.
    ///
    /// When the task is cancelled, the request to Paperless-ngx is given up, and the answer is of no use to
    /// anybody.
    public func handle(_ request: GatewayRequest) async -> GatewayResponse {
        var response: GatewayResponse
        do {
            response = try await answer(request)
        } catch let error as ApiError {
            response = .error(error)
        } catch {
            if !(error is CancellationError) { report(error, in: request) }
            response = .error(.internalError)
        }
        SecurityHeaders.complete(&response, path: request.path)
        return response
    }

    /// The order of the checks is that of the Python gateway: size, route, syntax, header, session, and only
    /// then what the route says itself.
    private func answer(_ request: GatewayRequest) async throws -> GatewayResponse {
        let found = Result { try router.find(method: request.method, path: request.path) }
        try checkSize(of: request, for: try? found.get().route.body)
        let (route, parameters) = try found.get()
        let call = Call(
            context: context, request: request, parameters: parameters,
            json: route.body == .json ? try Call.JSONBody(of: request) : .empty)
        try checkCustomHeader(of: request, for: route)

        switch route.handler {
        case .open(let handler):
            return try await handler(call)
        case .signedIn(let handler):
            guard let session = try context.sessions.load() else { throw ApiError.notAuthenticated() }
            do {
                return try await handler(
                    call, PaperlessClient(context.upstream, token: session.token))
            } catch let error as ApiError where error.code == "not_authenticated" {
                forget(session, in: request)
                throw error
            }
        }
    }

    /// A token that is no longer accepted ends at the sign-in page and not in a loop
    /// (`test_a_revoked_token_ends_the_session`).
    private func forget(_ session: Session, in request: GatewayRequest) {
        do {
            // A late answer about an old token must not end a session that has begun since.
            if try context.sessions.load() == session { try context.sessions.clear() }
        } catch {
            report(error, in: request)
        }
    }

    private func checkSize(of request: GatewayRequest, for body: Route.Body?) throws {
        let configuration = context.configuration
        let isUpload = body == .upload
        let limit =
            isUpload
            ? configuration.maxUploadBytes + Self.uploadOverheadBytes : Self.maxJSONBodyBytes
        // What is declared as well: the shell may pass on a body that it has cut off.
        let declared = request.headers["Content-Length"].flatMap { Int($0) } ?? 0
        if max(declared, try request.body.size()) > limit {
            throw isUpload
                ? ApiError.fileTooLarge(maxUploadMB: configuration.maxUploadMB)
                : ApiError(413, "file_too_large", "The request body is too large.")
        }
    }

    /// No page of another origin is ever in this web view, so this is a second line. It is the same
    /// check as in the Python gateway, without the one of the `Origin`.
    private func checkCustomHeader(of request: GatewayRequest, for route: Route) throws {
        guard !route.method.isUnsafe || request.headers["X-Requested-With"] == "SimplePaperless" else {
            throw ApiError(403, "csrf_failed", "The X-Requested-With header is missing.")
        }
    }

    private func report(_ error: any Error, in request: GatewayRequest) {
        logger?.log(
            .internalError(method: request.method, path: request.path, errorType: typeName(error)))
    }
}

extension Configuration {
    var maxUploadBytes: Int { maxUploadMB * 1024 * 1024 }
}

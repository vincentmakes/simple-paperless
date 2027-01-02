import Foundation

enum HTTPMethod: String, Sendable {
    case get = "GET"
    case post = "POST"
    case put = "PUT"
    case patch = "PATCH"
    case delete = "DELETE"

    /// Whether it changes something, and so needs the custom header.
    var isUnsafe: Bool { self != .get }
}

/// One route: what it answers to, and what it needs.
///
/// Each resource has a file of its own in `Routes/` with a list of these, which `Router.routes` puts
/// together.
struct Route: Sendable {
    enum Body: Sendable {
        /// The route does not look at a body.
        case none
        /// `call.body(…)` has it. What is no JSON is refused before anything else is checked.
        case json
        /// A form with a file, which may be as large as `maxUploadMB` and a little more.
        case upload
    }

    enum Handler: Sendable {
        case open(@Sendable (Call) async throws -> GatewayResponse)
        case signedIn(@Sendable (Call, PaperlessClient) async throws -> GatewayResponse)
    }

    let method: HTTPMethod
    let path: String
    let body: Body
    let handler: Handler

    /// A route that works without a session. There are few: signing in and out, and the health check.
    static func open(
        _ method: HTTPMethod, _ path: String, body: Body = .none,
        _ handler: @escaping @Sendable (Call) async throws -> GatewayResponse
    ) -> Route {
        Route(method: method, path: path, body: body, handler: .open(handler))
    }

    /// A route for somebody who is signed in. Its client acts with their token; there is no other way to
    /// get one, so a route that needs Paperless-ngx cannot forget the session.
    static func signedIn(
        _ method: HTTPMethod, _ path: String, body: Body = .none,
        _ handler: @escaping @Sendable (Call, PaperlessClient) async throws -> GatewayResponse
    ) -> Route {
        Route(method: method, path: path, body: body, handler: .signedIn(handler))
    }

    /// The parameters in the path, or `nil` if it is another one.
    func parameters(in segments: [String]) -> [String: String]? {
        let pattern = path.split(separator: "/", omittingEmptySubsequences: false)
        guard pattern.count == segments.count else { return nil }
        var parameters: [String: String] = [:]
        for (part, segment) in zip(pattern, segments) {
            if part.hasPrefix("{"), part.hasSuffix("}") {
                guard !segment.isEmpty else { return nil }
                parameters[String(part.dropFirst().dropLast())] = segment
            } else if part != segment {
                return nil
            }
        }
        return parameters
    }
}

struct Router: Sendable {
    /// All routes of API version 1. The first one that fits is taken, so `/documents/counts` has to come
    /// before `/documents/{document_id}`, which would take its name for an id.
    static let routes: [Route] =
        HealthRoutes.all + AuthRoutes.all + SSORoutes.all + BootstrapRoutes.all
        + MetadataRoutes.all
        + DocumentRoutes.all
        + SavedViewRoutes.all
        + FileRoutes.all + UploadRoutes.all

    static let prefix = "/api/v1"

    let routes: [Route]

    init(_ routes: [Route] = Router.routes) { self.routes = routes }

    /// - Parameter path: As sent. It is decoded before it is taken apart, as the Python gateway's server
    ///   does, so that an escaped slash is a slash.
    func find(method: String, path: String) throws -> (route: Route, parameters: [String: String]) {
        let path = path.percentDecoded()
        guard path.hasPrefix(Self.prefix + "/") else {
            throw path == "/api" || path.hasPrefix("/api/") ? Self.noSuchRoute : ApiError.notFound()
        }
        let segments = path.dropFirst(Self.prefix.count)
            .split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        for route in routes where route.method.rawValue == method {
            if let parameters = route.parameters(in: segments) { return (route, parameters) }
        }
        // Also for a path that another method has: the route for unknown paths of the Python gateway takes
        // every method, so there is no 405.
        throw Self.noSuchRoute
    }

    private static let noSuchRoute = ApiError.notFound("There is no such API route.")
}

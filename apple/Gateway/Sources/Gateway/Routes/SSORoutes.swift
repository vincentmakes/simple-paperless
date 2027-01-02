/// The app has no single sign-on. These are the answers of the Python gateway when none is configured
/// (`backend/app/api/v1/sso.py`), so that the web client offers no button for it.
enum SSORoutes {
    static let all: [Route] = [
        .open(.get, "/auth/sso") { _ in .json(["provider": .null]) },
        .open(.post, "/auth/sso/start", body: .json) { call in
            _ = try call.body(as: SSOStart.self)
            throw ApiError.notFound("Single sign-on is not switched on.")
        },
        // For a browser on its way back from an identity provider: always to the sign-in page, never JSON.
        // No attempt has been made here, so every one has expired.
        .open(.get, "/auth/sso/callback") { _ in
            GatewayResponse(
                status: 303, headers: ["Location": "/login?sso=expired", "Content-Length": "0"])
        },
    ]
}

private struct SSOStart: RequestModel {
    init(reading fields: inout FieldReader) throws {
        _ = try fields.optionalOrNull("next", .string())
    }
}

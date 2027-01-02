enum AuthRoutes {
    static let all: [Route] = [
        // Sign in with a password (and a one-time code), or with an existing API token.
        .open(.post, "/auth/login", body: .json) { call in
            let token: String
            switch try call.body(.login) {
            case .token(let login):
                token = login.token
            case .password(let login):
                token = try await PaperlessClient.obtainToken(
                    from: call.context.upstream, username: login.username, password: login.password,
                    code: login.code)
            }
            return .json(try await openSession(call.context, token: token).json)
        },
        // Forget the session in this app. The Paperless-ngx token stays valid: other clients of the same
        // user share it.
        .open(.post, "/auth/logout") { call in
            try call.context.sessions.clear()
            return .noContent()
        },
    ]

    /// The last step of signing in: ask Paperless-ngx whose token it is, and keep the session. A session from
    /// before stays when this fails.
    private static func openSession(
        _ context: GatewayContext, token: String
    ) async throws -> Bootstrap {
        do {
            let ui = try await PaperlessClient(context.upstream, token: token).uiSettings()
            let bootstrap = try Bootstrap(ui, context.configuration)
            try context.sessions.save(Session(token: token, username: bootstrap.username))
            return bootstrap
        } catch let error as ApiError where error.code == "not_authenticated" {
            throw ApiError(
                401, "invalid_credentials", "Paperless-ngx does not accept this token.")
        }
    }
}

/// The bodies of `backend/app/schemas/auth.py`.
enum Login {
    case password(PasswordLogin)
    case token(TokenLogin)
}

struct PasswordLogin: RequestModel {
    let username: String
    let password: String
    let code: String?

    init(reading fields: inout FieldReader) throws {
        username = try fields.required("username", .string(min: 1, max: 150))
        password = try fields.required("password", .string(min: 1, max: 4096))
        code = try fields.optionalOrNull("code", .string(max: 32))
    }
}

struct TokenLogin: RequestModel {
    let token: String

    init(reading fields: inout FieldReader) throws {
        token = try fields.required(
            "token", .string(trimmed: true, max: Limits.maxTokenLength, pattern: .apiToken))
    }
}

extension Rule where Value == Login {
    static var login: Rule<Login> {
        .first(of: [
            ("PasswordLogin", Rule<PasswordLogin>.model.map(Login.password)),
            ("TokenLogin", Rule<TokenLogin>.model.map(Login.token)),
        ])
    }
}

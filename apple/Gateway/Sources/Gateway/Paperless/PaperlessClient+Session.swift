/// Who the token belongs to, and what the server says about itself.
struct UISettings: Sendable {
    let user: JSONObject
    let permissions: [String]
    /// `nil` when the server does not say, or in a way that cannot be read.
    let version: String?
    /// The saved view that this user opens the app with. It may be gone.
    let defaultView: Int?
}

extension PaperlessClient {
    /// The oldest Paperless-ngx this app works with.
    private static let minServerVersion = (major: 3, minor: 5)

    /// Sign-in and bootstrap both go through here, so the version is checked here.
    func uiSettings() async throws -> UISettings {
        let answer: Answer
        do {
            answer = try await requestUISettings(.get)
        } catch let error as ApiError where error.code == "permission_denied" {
            // Paperless-ngx's own web client cannot start without this permission either.
            throw ApiError(
                403, "permission_denied",
                "Your Paperless-ngx account needs the permission to view UI settings.")
        }
        let body = try answer.json()
        guard let user = body["user"]?.object else {
            throw ApiError.paperless("Paperless-ngx did not say who is signed in.")
        }
        // Settings of another shape are no reason not to start
        // (`test_settings_of_another_shape_are_no_reason_not_to_start`).
        let stored = body["settings"]?.object ?? [:]
        // `Optional`, because a bare `nil` beside a JSON value is the value `null`.
        let reported = stored["version"].flatMap { $0.isTruthy ? Optional($0) : nil }
        let version = reported.map(\.string) ?? answer.headers["X-Version"]
        try Self.checkVersion(version)
        return UISettings(
            user: user,
            permissions: body["permissions"]?.array?.compactMap(\.string) ?? [],
            version: version,
            defaultView: ViewDisplays.readDefault(stored))
    }

    /// The one place that names this address. Every server has it, so a 404 means another server.
    func requestUISettings(_ method: HTTPMethod, json: JSONValue? = nil) async throws -> Answer {
        do {
            return try await request(method, "/api/ui_settings/", json: json)
        } catch let error as ApiError where error.code == "not_found" {
            throw Self.noServer
        }
    }

    /// Refuses a server that says it is too old.
    ///
    /// One that does not say, or not in a way that can be read, is let through: a proxy may hide it, and nobody
    /// is to be locked out for that (`test_other_servers_are_accepted_also_unreadable_ones`).
    private static func checkVersion(_ version: String?) throws {
        // `v?(\d+)\.(\d+)[\d.]*`, from the start; what follows is ignored.
        guard let version else { return }
        let number = (version.hasPrefix("v") ? version.dropFirst() : version[...]).utf8
            .prefix { $0.isASCIIDigit || $0 == UInt8(ascii: ".") }
        let parts = number.split(separator: UInt8(ascii: "."), omittingEmptySubsequences: false)
            .map { Int(String(decoding: $0, as: UTF8.self)) }
        guard parts.count >= 2, let major = parts[0], let minor = parts[1] else { return }
        if (major, minor) >= minServerVersion { return }

        let required = "\(minServerVersion.major).\(minServerVersion.minor)"
        var actual = String(decoding: number, as: UTF8.self)
        while actual.hasSuffix(".") { actual.removeLast() }
        throw ApiError(
            502, "paperless_too_old",
            "This app needs Paperless-ngx \(required) or later. This server has version \(actual).",
            params: ["required": required, "version": actual])
    }
}

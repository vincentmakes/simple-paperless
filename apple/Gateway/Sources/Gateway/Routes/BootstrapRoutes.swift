enum BootstrapRoutes {
    static let all: [Route] = [
        // Everything the client needs to start: who is signed in, what they may do, the limits.
        .signedIn(.get, "/bootstrap") { call, paperless in
            .json(
                try Bootstrap(await paperless.uiSettings(), call.context.configuration).json)
        }
    ]
}

/// `build_bootstrap` in `backend/app/api/v1/bootstrap.py`.
struct Bootstrap {
    let username: String
    let json: JSONValue

    private static let permissions = [
        "document", "tag", "correspondent", "documenttype", "storagepath", "savedview",
    ].flatMap { model in ["view", "add", "change", "delete"].map { "\($0)_\(model)" } }

    /// Throws what is no `ApiError` when the user has no id. That is an `internal_error`, as in Python.
    init(_ ui: UISettings, _ configuration: Configuration) throws {
        var user = FieldReader(ui.user)
        let id = try user.required("id", .int)
        username = try user.text("username")
        let fullName = try "\(user.text("first_name")) \(user.text("last_name"))".trimmingWhitespace()
        let isSuperuser = ui.user["is_superuser"]?.isTruthy ?? false
        let granted = Set(ui.permissions)
        json = [
            "version": .string(configuration.appVersion),
            "user": [
                "id": .int(id),
                "username": .string(username),
                "display_name": .string(fullName.isEmpty ? username : fullName),
                "is_superuser": .bool(isSuperuser),
            ],
            // A superuser's rights do not depend on the list (`test_a_superuser_has_every_permission`).
            "permissions": .array(
                Self.permissions.filter { isSuperuser || granted.contains($0) }.map(JSONValue.string)
            ),
            "paperless": [
                "url": .string(configuration.publicURL),
                "host": .string(configuration.publicHost),
                "version": JSONValue(ui.version),
            ],
            "limits": [
                "max_upload_mb": .int(configuration.maxUploadMB),
                "max_documents": .int(configuration.maxDocuments),
            ],
            "rescan_tag": .string(configuration.rescanTag),
            // Not checked against the views, which would take one more request at every start.
            "default_view": JSONValue(ui.defaultView),
        ]
    }
}

extension FieldReader {
    /// Empty when the field is missing or `null`.
    fileprivate mutating func text(_ name: String) throws -> String {
        try optionalOrNull(name, .string()) ?? ""
    }
}

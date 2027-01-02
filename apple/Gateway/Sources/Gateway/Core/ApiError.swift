/// An error with a machine-readable code, which the web client translates. The one error shape is
/// `{"detail": {"code", "message", "fields"?, "params"?}}`.
///
/// The codes, statuses and sentences are those of `backend/app/core/errors.py`, and the table of them is
/// in `dev/ARCHITECTURE.md`. A new one begins there, not here.
struct ApiError: Error, Equatable {
    let status: Int
    let code: String
    let message: String
    /// What is wrong with which field of the input. Only on `validation_error`.
    var fields: [String: [String]] = [:]
    /// The values that the client puts into its own sentence for the code.
    var params: [String: String] = [:]

    init(
        _ status: Int, _ code: String, _ message: String,
        fields: [String: [String]] = [:], params: [String: String] = [:]
    ) {
        self.status = status
        self.code = code
        self.message = message
        self.fields = fields
        self.params = params
    }

    var detail: JSONValue {
        var detail: JSONObject = ["code": .string(code), "message": .string(message)]
        // Sorted, because a dictionary has another order in every run.
        if !fields.isEmpty {
            detail["fields"] = .object(
                JSONObject(
                    fields.sorted { $0.key < $1.key }.map { ($0.key, .array($0.value.map(JSONValue.string))) }
                ))
        }
        if !params.isEmpty {
            detail["params"] = .object(
                JSONObject(params.sorted { $0.key < $1.key }.map { ($0.key, .string($0.value)) }))
        }
        return .object(detail)
    }
}

extension ApiError {
    static func notAuthenticated(_ message: String = "Please sign in.") -> ApiError {
        ApiError(401, "not_authenticated", message)
    }

    static func notFound(_ message: String = "Not found.") -> ApiError {
        ApiError(404, "not_found", message)
    }

    static func fileTooLarge(maxUploadMB: Int) -> ApiError {
        ApiError(413, "file_too_large", "The file is larger than \(maxUploadMB) MB.")
    }

    static func paperless(_ message: String) -> ApiError {
        ApiError(502, "paperless_error", message)
    }

    static func invalidRequest(_ message: String) -> ApiError {
        ApiError(422, "invalid_request", message)
    }

    static let internalError = ApiError(500, "internal_error", "Something went wrong.")
}

import Foundation

/// The gateway's error for an answer of Paperless-ngx without success. A port of
/// `backend/app/services/upstream_errors.py`, and the only place that reads the body of an error, which is
/// JSON of several shapes, plain text, or a reverse proxy's HTML page.
enum UpstreamErrors {
    private static let maxMessageLength = 300
    /// Keys that Paperless-ngx uses for errors that belong to no particular field.
    private static let generalKeys: Set = ["non_field_errors", "error", "detail", "__all__"]
    /// Fields that have another name in the gateway's API.
    private static let fieldNames = [
        "document": "file", "filter_rules": "filters", "sort_field": "ordering",
    ]

    static func error(status: Int, body: Data) -> ApiError {
        switch status {
        case 400:
            return validationError(try? JSONValue(parsing: body))
        case 401:
            return .notAuthenticated("Paperless-ngx no longer accepts this session.")
        case 403:
            return ApiError(403, "permission_denied", "You do not have permission to do this.")
        case 404:
            return .notFound()
        case 406:
            return .paperless("This Paperless-ngx version is not supported.")
        case 413:
            return ApiError(
                413, "file_too_large", "Paperless-ngx refused the file: it is too large.")
        case 429:
            return ApiError(
                429, "rate_limited", "Paperless-ngx is limiting requests. Try again later.")
        case 300..<400:
            return .paperless("Paperless-ngx answered with a redirect. Check PAPERLESS_URL.")
        default:
            return .paperless("Paperless-ngx answered with an unexpected error (HTTP \(status)).")
        }
    }

    /// Normalises a 400. A name that is taken arrives in at least three shapes, depending on whether the
    /// serializer or the database constraint noticed it first.
    private static func validationError(_ body: JSONValue?) -> ApiError {
        var fields: [(name: String, messages: [String])] = []
        var general: [String] = []
        for (key, value) in body?.object ?? ["error": body ?? .null] {
            let found = messages(in: value)
            if found.isEmpty { continue }
            let name: String
            let messages: [String]
            if found.contains(where: isDuplicateName) {
                (name, messages) = ("name", ["This name is already in use."])
            } else if generalKeys.contains(key) {
                general += found
                continue
            } else {
                (name, messages) = (fieldNames[key] ?? key, found)
            }
            if let position = fields.firstIndex(where: { $0.name == name }) {
                fields[position].messages = messages
            } else {
                fields.append((name, messages))
            }
        }
        return ApiError(
            400, "validation_error",
            general.first ?? fields.first?.messages.first ?? "Paperless-ngx refused the input.",
            fields: Dictionary(uniqueKeysWithValues: fields.map { ($0.name, $0.messages) }))
    }

    /// Every text in an error, however deep it is.
    private static func messages(in value: JSONValue) -> [String] {
        switch value {
        case .string(let text): [String(text.unicodeScalars.prefix(maxMessageLength))]
        case .array(let values): values.flatMap(messages)
        case .object(let object): object.flatMap { messages(in: $0.value) }
        default: []
        }
    }

    private static func isDuplicateName(_ message: String) -> Bool {
        let text = message.lowercased()
        return text.contains("unique") && text.contains("name")
    }
}

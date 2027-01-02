import Foundation

/// `task` in `backend/app/services/mappers.py`.
enum TaskMapper {
    /// A task, from either generation of the API. Version 9 has flat fields (`result`, `related_document`,
    /// `task_file_name`) and states in upper case; version 10 nests them in `result_data` and `input_data`, with states
    /// in lower case.
    static func task(_ raw: JSONValue) throws -> JSONValue {
        guard let task = raw.object else { throw ValidationFailure("No task") }
        let result = try object(task["result_data"])
        let related = task["related_document_ids"]?.array?.first
        var documentID = task["related_document"]?.ifTruthy ?? result["document_id"] ?? .null
        if documentID == .null, let related { documentID = related }
        let message =
            task["result"]?.ifTruthy ?? result["reason"]?.ifTruthy ?? result["error_message"]?.ifTruthy
        let fileName =
            try task["task_file_name"]?.ifTruthy ?? object(task["input_data"])["filename"] ?? .null

        guard let id = task["task_id"] else { throw ValidationFailure("Field required", at: ["task_id"]) }
        return [
            "task_id": .string(text(id)),
            "status": .string(status(task["status"])),
            "message": JSONValue(message.map(text)),
            "document_id": JSONValue(try Rule<Int?>.nullable(.int).read(documentID)),
            "file_name": JSONValue(try Rule<String?>.nullable(.string()).read(fileName)),
        ]
    }

    /// A state that this version does not know counts as still running, so that the client keeps polling.
    private static func status(_ value: JSONValue?) -> String {
        switch value?.string?.lowercased() {
        case "started": "started"
        case "success": "success"
        case "failure", "revoked": "failure"
        default: "pending"
        }
    }

    private static func object(_ value: JSONValue?) throws -> JSONObject {
        guard let value = value?.ifTruthy else { return [:] }
        guard let object = value.object else { throw ValidationFailure("Not an object") }
        return object
    }

    private static func text(_ value: JSONValue) -> String {
        value.string ?? String(decoding: value.encoded(), as: UTF8.self)
    }
}

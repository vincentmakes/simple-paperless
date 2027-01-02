import Foundation

/// Paperless-ngx queues an uploaded file and most changes of several documents, and answers with the id of a task.
extension PaperlessClient {
    /// How far Paperless-ngx is with a task.
    func task(_ id: UUID) async throws -> JSONValue {
        let answer = try await request(.get, "/api/tasks/", query: [("task_id", id.text)])
        let body = try answer.json()
        // A bare list up to API version 9, a page object from 10 on.
        let tasks = body.object == nil ? body : body["results"] ?? .null
        guard tasks.isTruthy else {
            throw ApiError.notFound("Paperless-ngx does not know this task (yet).")
        }
        return try mapped(tasks) { tasks in
            guard let first = tasks.array?.first else { throw ValidationFailure("No list of tasks") }
            return try TaskMapper.task(first)
        }
    }

    /// The task of a change that was accepted.
    ///
    /// A success without a readable task id is still a success: calling it a failure would invite a second
    /// attempt at a change that is made (`test_bulk_edit_that_succeeded_is_never_an_error`).
    func queuedTask(_ answer: Answer) throws -> UUID? {
        guard let id = answer.jsonIfReadable?["task_id"], id != .null else { return nil }
        return try taskID(id)
    }

    /// The id of a task in an answer. Read as Python's `UUID()` does, which cares about the digits and
    /// hardly about what is between them; the rule `.uuid` is for what comes from the client.
    func taskID(_ value: JSONValue) throws -> UUID {
        let digits = value.string.map { text in
            text.replacingOccurrences(of: "urn:", with: "").replacingOccurrences(of: "uuid:", with: "")
                .trimmingCharacters(in: CharacterSet(charactersIn: "{}"))
                .replacingOccurrences(of: "-", with: "")
        }
        // Without hyphens the rule wants exactly 32 hex digits.
        guard let digits, digits.utf8.count == 32, let id = try? Rule<UUID>.uuid.read(.string(digits))
        else { throw ApiError.paperless("Paperless-ngx did not return a task id.") }
        return id
    }
}

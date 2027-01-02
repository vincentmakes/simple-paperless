import Foundation

extension PaperlessClient {
    /// What a row needs, and never `content`, the extracted text, which is larger than everything else
    /// together (`test_list_asks_upstream_for_the_row_fields_only`).
    private static let rowFields =
        "id,title,correspondent,document_type,storage_path,tags,created,added,modified,"
        + "archive_serial_number,original_file_name,archived_file_name,page_count,mime_type,"
        + "versions,owner,user_can_change"

    /// One page of documents. Pages are asked for by number.
    ///
    /// - Parameter filters: With the names of Paperless-ngx, built from validated input.
    func listDocuments(
        _ filters: [(String, String)], page: Int, pageSize: Int
    ) async throws -> JSONValue {
        let query =
            filters + [
                ("page", String(page)), ("page_size", String(pageSize)), ("fields", Self.rowFields),
            ]
        let answer = try await request(.get, "/api/documents/", query: query)
        return try mapped(answer.json()) {
            try DocumentMappers.page($0, page: page, pageSize: pageSize)
        }
    }

    /// Documents per tag, correspondent, document type and storage path, over all of them.
    ///
    /// Not from `document_count` of those lists: it counts every row, old versions of a document included,
    /// which the documents list never shows (`test_counts_leave_out_old_versions`). Nor from
    /// `POST /api/documents/selection_data/`, which leaves no version out of the ids it is given. The selection
    /// data beside the list is about all matches, so the page may be as small as it gets
    /// (`test_what_the_counts_ask_upstream`).
    func countDocuments() async throws -> JSONValue {
        let query = [("page_size", "1"), ("fields", "id"), ("include_selection_data", "true")]
        let answer = try await request(.get, "/api/documents/", query: query)
        return try mapped(answer.json()) { try DocumentMappers.counts($0["selection_data"] ?? .null) }
    }

    func document(_ id: Int) async throws -> JSONValue {
        let answer = try await request(.get, "/api/documents/\(id)/")
        return try mapped(answer.json(), DocumentMappers.detail)
    }

    func updateDocument(_ id: Int, _ changes: JSONObject) async throws -> JSONValue {
        let answer = try await request(.patch, "/api/documents/\(id)/", json: .object(changes))
        return try mapped(answer.json(), DocumentMappers.detail)
    }

    func deleteDocument(_ id: Int) async throws {
        _ = try await request(.delete, "/api/documents/\(id)/")
    }

    /// Changes many documents at once. Paperless-ngx queues it and answers with the id of the task, which
    /// is passed on and not waited for: that would hold the request for as long as the queue is
    /// (`test_a_queued_bulk_edit_is_done_when_its_task_is`).
    func bulkEdit(
        _ documents: [Int], method: String, parameters: JSONObject
    ) async throws -> UUID? {
        let body: JSONValue = [
            "documents": .array(documents.map(JSONValue.int)), "method": .string(method),
            "parameters": .object(parameters),
        ]
        return try queuedTask(await request(.post, "/api/documents/bulk_edit/", json: body))
    }

    /// Turns all pages of a PDF clockwise.
    ///
    /// The task that is returned only starts the work: it queues another one, whose id nobody is told, and
    /// which stores the turned file as a new version of the document
    /// (`test_rotate_is_done_when_the_document_has_a_new_version`). Of anything but a PDF, Paperless-ngx
    /// makes no new version and says nothing.
    func rotateDocument(_ id: Int, degrees: Int) async throws -> UUID? {
        let body: JSONValue = ["documents": [.int(id)], "degrees": .int(degrees)]
        return try queuedTask(await request(.post, "/api/documents/rotate/", json: body))
    }

    /// The task of a change that was accepted.
    ///
    /// A success without a readable task id is still a success: calling it a failure would invite a second
    /// attempt at a change that is made (`test_bulk_edit_that_succeeded_is_never_an_error`).
    private func queuedTask(_ answer: Answer) throws -> UUID? {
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

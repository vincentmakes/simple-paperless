import Foundation

extension PaperlessClient {
    /// Hands a file to the consumer. Returns the id of the task that processes it.
    ///
    /// The form for Paperless-ngx is written into a file in `directory`, from which the transport sends it, and which
    /// is gone when this returns or throws: an upload can have 100 MB, too much for the memory of a phone.
    ///
    /// - Parameters:
    ///   - fileName: Has to be sanitised.
    ///   - content: The file, best as a part of a mapped one.
    func uploadDocument(
        fileName: String, content: Data, fields: [(name: StaticString, value: String)],
        directory: URL
    ) async throws -> UUID {
        let boundary = UUID().uuidString
        let file = directory.appendingPathComponent("upload-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: file) }
        try Self.writeForm(to: file, boundary, fields, fileName, content)

        let path: UpstreamPath = "/api/documents/post_document/"
        let response = try await send(
            .post, path,
            headers: [
                "Accept": Self.acceptJSON, "Content-Type": "multipart/form-data; boundary=\(boundary)",
            ],
            body: .file(file))
        let answer = try checked(await read(response, .post, path), .post, path)
        do {
            return try Rule<UUID>.uuid.read(answer.json())
        } catch is ValidationFailure {
            throw ApiError.paperless("Paperless-ngx did not return a task id.")
        }
    }

    /// The fields come first, as `httpx` sends them.
    private static func writeForm(
        to file: URL, _ boundary: String, _ fields: [(name: StaticString, value: String)],
        _ fileName: String, _ content: Data
    ) throws {
        // For nobody else on the computer: a document lies in it for a moment.
        guard
            FileManager.default.createFile(
                atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600])
        else { throw CocoaError(.fileWriteUnknown) }
        let handle = try FileHandle(forWritingTo: file)
        defer { try? handle.close() }

        var head = ""
        for (name, value) in fields {
            head += "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n"
        }
        // Paperless-ngx looks at the content itself; the guess of the browser is not passed on.
        head +=
            "--\(boundary)\r\nContent-Disposition: form-data; name=\"document\"; filename=\"\(fileName)\"\r\n"
            + "Content-Type: application/octet-stream\r\n\r\n"
        try handle.write(contentsOf: Data(head.utf8))
        var start = content.startIndex
        while start < content.endIndex {
            try Task.checkCancellation()
            let end = min(start + 1024 * 1024, content.endIndex)
            try handle.write(contentsOf: content[start..<end])
            start = end
        }
        try handle.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
    }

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
}

/// `task` in `backend/app/services/mappers.py`.
enum TaskMapper {
    /// A task, from either generation of the API. Version 9 has flat fields (`result`, `related_document`,
    /// `task_file_name`) and states in upper case; version 10 nests them in `result_data` and `input_data`, with states
    /// in lower case.
    static func task(_ raw: JSONValue) throws -> JSONValue {
        guard let task = raw.object else { throw ValidationFailure("No task") }
        let result = try object(task["result_data"])
        let related = task["related_document_ids"]?.array?.first
        var documentID = truthy(task["related_document"]) ?? result["document_id"] ?? .null
        if documentID == .null, let related { documentID = related }
        let message = truthy(task["result"]) ?? truthy(result["reason"]) ?? truthy(result["error_message"])
        let fileName =
            try truthy(task["task_file_name"]) ?? object(task["input_data"])["filename"] ?? .null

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

    private static func truthy(_ value: JSONValue?) -> JSONValue? {
        // Not `? value : nil` in a closure, where `nil` is the JSON value `null`.
        guard let value, value.isTruthy else { return nil }
        return value
    }

    private static func object(_ value: JSONValue?) throws -> JSONObject {
        guard let value = truthy(value) else { return [:] }
        guard let object = value.object else { throw ValidationFailure("Not an object") }
        return object
    }

    private static func text(_ value: JSONValue) -> String {
        value.string ?? String(decoding: value.encoded(), as: UTF8.self)
    }
}

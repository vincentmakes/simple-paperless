import Foundation

/// `backend/app/api/v1/uploads.py`.
enum UploadRoutes {
    static let all: [Route] = [
        // Pass a file to Paperless-ngx for consumption.
        .signedIn(.post, "/documents/upload", body: .upload) { call, paperless in
            try await Upload(call).send(call.context, paperless)
        },
        // How far Paperless-ngx is with an uploaded file or a queued bulk edit. It may not know the task yet, so
        // this can be a 404 for a moment; the client keeps asking.
        .signedIn(.get, "/tasks/{task_id}") { call, paperless in
            .json(try await paperless.task(call.path("task_id", .uuid)))
        },
    ]

    /// The same for a file without a form around it; see `Gateway.upload(fileAt:named:)`.
    static func upload(
        fileAt file: URL, named name: String, _ context: GatewayContext, _ paperless: PaperlessClient
    ) async throws -> GatewayResponse {
        try await Upload(.file(file), named: name, context.configuration).send(context, paperless)
    }
}

/// One file, and what is said about it.
private struct Upload {
    let fileName: String
    let content: Data
    var fields: [(name: StaticString, value: String)] = []

    /// - Parameter name: As it came.
    init(_ content: RequestBody, named name: String, _ configuration: Configuration) throws {
        // Before it is mapped: nobody knows how large it is, unlike that of a request.
        guard try content.size() <= configuration.maxUploadBytes else {
            throw ApiError.fileTooLarge(maxUploadMB: configuration.maxUploadMB)
        }
        self.content = try content.mapped()
        fileName = FileProxy.sanitizeFileName(name, fallback: "document")
    }

    /// Out of the form of the web client. The checks are in the order of the Python gateway.
    init(_ call: Call) throws {
        let type = call.request.headers["Content-Type"] ?? ""
        guard type.lowercased().hasPrefix("multipart/form-data") else {
            throw ApiError.invalidRequest("The body must be multipart/form-data.")
        }
        let parts: [MultipartForm.Part]
        do {
            parts = try MultipartForm(call.request.body.mapped(), contentType: type, maxFiles: 1).parts
        } catch let error as MultipartForm.Malformed {
            throw ApiError.invalidRequest(error.reason)
        }
        // The last one counts if a text has the name of the file.
        guard let file = parts.last(where: { $0.name == "file" }), let name = file.fileName else {
            throw ApiError.invalidRequest("file: Field required")
        }
        try self.init(.data(file.content), named: name, call.context.configuration)
        do {
            fields = try Rule<UploadMetadata>.model.read(.object(Self.texts(in: parts))).fields
        } catch let failure as ValidationFailure {
            throw failure.apiError
        }
    }

    func send(_ context: GatewayContext, _ paperless: PaperlessClient) async throws -> GatewayResponse {
        let id = try await paperless.uploadDocument(
            fileName: fileName, content: content, fields: fields, directory: context.temporaryDirectory)
        return .json(["task_id": .string(id.text)], status: 202)
    }

    /// The text fields of the form. An empty one means "not set", as in any HTML form
    /// (`test_file_alone_is_enough_and_empty_fields_count_as_absent`).
    private static func texts(in parts: [MultipartForm.Part]) -> JSONObject {
        var values: JSONObject = [:]
        for part in parts where part.name != "file" && !part.content.isEmpty {
            let text = JSONValue.string(MultipartForm.text(Array(part.content)))
            if part.name == "tags" {
                values["tags"] = .array((values["tags"]?.array ?? []) + [text])
            } else {
                values[part.name] = text
            }
        }
        return values
    }
}

/// The form fields that travel with an uploaded file. Any other one is refused.
private struct UploadMetadata: RequestModel {
    let title: String?
    let created: Day?
    let correspondent: Int?
    let documentType: Int?
    let storagePath: Int?
    let tags: [Int]

    init(reading fields: inout FieldReader) throws {
        title = try fields.optionalOrNull("title", .name)
        created = try fields.optionalOrNull("created", .date)
        correspondent = try fields.optionalOrNull("correspondent", .id)
        documentType = try fields.optionalOrNull("document_type", .id)
        storagePath = try fields.optionalOrNull("storage_path", .id)
        tags = try fields.optional("tags", .list(of: .id, max: 500)) ?? []
    }

    /// What goes to Paperless-ngx, where these have the same names.
    var fields: [(name: StaticString, value: String)] {
        var fields: [(name: StaticString, value: String)] = []
        if let title { fields.append(("title", title)) }
        if let created { fields.append(("created", created.description)) }
        if let correspondent { fields.append(("correspondent", String(correspondent))) }
        if let documentType { fields.append(("document_type", String(documentType))) }
        if let storagePath { fields.append(("storage_path", String(storagePath))) }
        return fields + tags.map { ("tags", String($0)) }
    }
}

extension RequestBody {
    /// The bytes, without a file being read into memory: the system fetches the pages that are looked at, and can
    /// drop them again.
    ///
    /// Not with `.mappedIfSafe`, which is free to read all of it, and on Linux does. What is unsafe is a file that
    /// shrinks or goes away with its disk meanwhile; this one is the app's own, and on the disk of the system.
    fileprivate func mapped() throws -> Data {
        if case .file(let url) = self {
            try Data(contentsOf: url, options: .alwaysMapped)
        } else {
            try read()
        }
    }
}

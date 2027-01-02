import Foundation

/// `backend/app/api/v1/uploads.py`.
enum UploadRoutes {
    static let all = routes(temporaryDirectory: FileManager.default.temporaryDirectory)

    /// - Parameter temporaryDirectory: Where the form for Paperless-ngx lies while it is sent.
    static func routes(temporaryDirectory: URL) -> [Route] {
        [
            // Pass a file to Paperless-ngx for consumption.
            .signedIn(.post, "/documents/upload", body: .upload) { call, paperless in
                let upload = try Upload(call)
                let id = try await paperless.uploadDocument(
                    fileName: upload.fileName, content: upload.content, fields: upload.metadata.fields,
                    directory: temporaryDirectory)
                return .json(["task_id": .string(id.text)], status: 202)
            },
            // How far Paperless-ngx is with an uploaded file or a queued bulk edit. It may not know the task yet, so
            // this can be a 404 for a moment; the client keeps asking.
            .signedIn(.get, "/tasks/{task_id}") { call, paperless in
                .json(try await paperless.task(call.path("task_id", .uuid)))
            },
        ]
    }
}

/// What the web client sent: one file, and what it says about it.
private struct Upload {
    let fileName: String
    let content: Data
    let metadata: UploadMetadata

    /// The checks are in the order of the Python gateway.
    init(_ call: Call) throws {
        let configuration = call.context.configuration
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
        guard file.content.count <= configuration.maxUploadBytes else {
            throw ApiError.fileTooLarge(maxUploadMB: configuration.maxUploadMB)
        }
        do {
            metadata = try Rule<UploadMetadata>.model.read(.object(Self.texts(in: parts)))
        } catch let failure as ValidationFailure {
            throw failure.apiError
        }
        fileName = FileProxy.sanitizeFileName(name, fallback: "document")
        content = file.content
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

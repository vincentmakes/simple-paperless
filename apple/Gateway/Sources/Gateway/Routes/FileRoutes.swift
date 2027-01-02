/// The files of a document, `backend/app/api/v1/files.py`.
enum FileRoutes {
    // A new file has an address of its own (`v`). What is left is a file that Paperless-ngx processes again,
    // which replaces the archived PDF of the same version: hence the short time for a preview.
    private static let thumbMaxAge = 24 * 60 * 60
    private static let fileMaxAge = 5 * 60

    static let all: [Route] = [
        .signedIn(.get, "/documents/{document_id}/thumb") { call, paperless in
            let id = try call.path("document_id", .id)
            try checkFileVersion(call)
            let file = try await paperless.openFile(
                id, .thumb, headers: FileProxy.conditionalHeaders(of: call.request.headers))
            return FileProxy.response(
                file, .inline, fallbackName: "thumbnail-\(id)", maxAge: thumbMaxAge)
        },
        .signedIn(.get, "/documents/{document_id}/preview") { call, paperless in
            let id = try call.path("document_id", .id)
            try checkFileVersion(call)
            let file = try await paperless.openFile(
                id, .preview, headers: FileProxy.conditionalHeaders(of: call.request.headers))
            return FileProxy.response(
                file, .inline, fallbackName: "document-\(id)", maxAge: fileMaxAge)
        },
        .signedIn(.get, "/documents/{document_id}/download") { call, paperless in
            let id = try call.path("document_id", .id)
            let original = try call.query.value("original", .bool, default: false)
            try checkFileVersion(call)
            let file = try await paperless.openFile(
                id, .download, original: original,
                headers: FileProxy.conditionalHeaders(of: call.request.headers))
            return FileProxy.response(
                file, .attachment, fallbackName: "document-\(id)", maxAge: fileMaxAge)
        },
    ]

    /// `v` is the `file_version` of the document, for the cache of the web view alone: with a new file the
    /// address is another one, so that the stored file is not shown again. Which file comes does not depend on
    /// it, and it does not go upstream. Anything but an id is refused
    /// (`test_the_version_in_the_address_is_for_the_browser_alone`).
    private static func checkFileVersion(_ call: Call) throws {
        _ = try call.query.value("v", .id)
    }
}

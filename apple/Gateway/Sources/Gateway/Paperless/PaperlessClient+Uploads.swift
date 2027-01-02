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
        return try taskID(answer.json())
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
}

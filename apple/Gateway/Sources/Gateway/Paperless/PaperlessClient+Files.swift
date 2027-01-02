enum FileVariant: Sendable {
    case thumb, preview, download

    fileprivate var segment: StaticString {
        switch self {
        case .thumb: "thumb"
        case .preview: "preview"
        case .download: "download"
        }
    }
}

extension PaperlessClient {
    /// Opens a file. The caller has to read the body to its end or release it.
    ///
    /// Success also means 304 (not modified) and 416 (range not satisfiable): both are answers to a header that
    /// the web client sent, not failures.
    ///
    /// - Parameter headers: What `FileProxy.conditionalHeaders(of:)` lets through.
    func openFile(
        _ id: Int, _ variant: FileVariant, original: Bool = false, headers: HeaderList = [:]
    ) async throws -> UpstreamResponse {
        let path: UpstreamPath = "/api/documents/\(id)/\(variant.segment)/"
        var sent: HeaderList = [
            "Accept": "*/*",
            // Ranges and lengths must refer to the bytes that the web client gets (`test_preview_of_a_pdf`).
            "Accept-Encoding": "identity",
        ]
        sent.fill(from: headers)
        let response = try await send(
            .get, path, kind: .file, query: original ? [("original", "true")] : [], headers: sent)
        guard (200..<300).contains(response.status) || [304, 416].contains(response.status) else {
            throw try await failure(of: response, .get, path)
        }
        return response
    }
}

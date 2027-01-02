import Foundation

/// Passes document files on to the web client. A port of `backend/app/services/file_proxy.py`.
///
/// A document is whatever somebody once uploaded, and it is shown on the origin that holds the session. So only
/// types that cannot run script may be displayed, and everything else is a download, whatever Paperless-ngx says
/// about it.
enum FileProxy {
    enum Disposition: String {
        case inline, attachment
    }

    /// An allow-list (`test_any_other_type_is_a_download`). `image/svg+xml` is missing on purpose: an SVG is a
    /// document that can contain script.
    private static let inlineExtensions = [
        "application/pdf": ".pdf",
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "image/tiff": ".tiff",
        "image/bmp": ".bmp",
    ]
    private static let requestHeaders = ["Range", "If-Range", "If-None-Match"]
    private static let responseHeaders = ["Content-Range", "Accept-Ranges", "ETag"]
    private static let maxFileNameLength = 150

    /// The request headers that Paperless-ngx may see: ranges and cache validation, nothing else
    /// (`test_only_listed_request_headers_go_upstream`).
    static func conditionalHeaders(of headers: HeaderList) -> HeaderList {
        HeaderList(requestHeaders.compactMap { name in headers[name].map { .init(name, $0) } })
    }

    /// The answer with an open file. The stream of Paperless-ngx becomes the body, so that it is released when
    /// the web client has all of it or goes away
    /// (`test_upstream_is_closed_when_the_browser_goes_away`).
    static func response(
        _ upstream: UpstreamResponse, _ disposition: Disposition, fallbackName: String, maxAge: Int
    ) -> GatewayResponse {
        let type = (upstream.headers["Content-Type"] ?? "").prefix { $0 != ";" }
            .lowercased().trimmingWhitespace()
        let fileExtension = inlineExtensions[type]

        // No `Vary: Cookie` as in Python: the app has no cookie that could tell two users apart. What the web
        // view has stored has to go when somebody signs out.
        var headers: HeaderList = [
            "Cache-Control": "private, max-age=\(maxAge)",
            "Content-Security-Policy": "sandbox",
            "X-Content-Type-Options": "nosniff",
        ]
        for name in responseHeaders { headers[name] = upstream.headers[name] }

        guard upstream.status == 200 || upstream.status == 206 else {
            // Nobody reads the body of a 304 or a 416, so nobody else would end it.
            upstream.body.release()
            return GatewayResponse(status: upstream.status, headers: headers)
        }
        let name = sanitizeFileName(
            upstreamFileName(upstream.headers["Content-Disposition"] ?? ""),
            fallback: fallbackName + (fileExtension ?? ""))
        headers["Content-Type"] = fileExtension == nil ? "application/octet-stream" : type
        headers["Content-Disposition"] = contentDisposition(
            fileExtension == nil ? .attachment : disposition, name)
        // The transport takes both headers away when it decodes a body. One that is still encoded has a length
        // that says nothing about the file.
        if upstream.headers["Content-Encoding"] == nil {
            headers["Content-Length"] = upstream.headers["Content-Length"]
        }
        return GatewayResponse(
            status: upstream.status, headers: headers, body: .stream(upstream.body))
    }

    // ── File names ───────────────────────────────────────────────────────────

    /// A name that is safe in a header, in a form and on any file system.
    static func sanitizeFileName(_ name: String, fallback: String) -> String {
        var scalars: [Unicode.Scalar] = []
        for scalar in name.unicodeScalars {
            switch scalar.properties.generalCategory {
            // Control characters, and the bidi marks that can disguise "exe.pdf": category "C".
            case .control, .format, .surrogate, .privateUse, .unassigned: continue
            default: scalars.append(#"/\:*?"<>|"#.unicodeScalars.contains(scalar) ? "_" : scalar)
            }
        }
        scalars = trimmed(scalars)
        if scalars.count > maxFileNameLength {
            // An extension of at most ten characters stays.
            if let dot = scalars.lastIndex(of: "."), scalars.count - dot - 1 <= 10 {
                let end = Array(scalars[dot...])
                scalars = scalars.prefix(min(dot, maxFileNameLength - end.count)) + end
            } else {
                scalars = Array(scalars.prefix(maxFileNameLength))
            }
        }
        return scalars.isEmpty ? fallback : text(scalars)
    }

    /// RFC 6266: a plain ASCII name for old clients, the real one in RFC 5987 encoding.
    static func contentDisposition(_ disposition: Disposition, _ fileName: String) -> String {
        let ascii = fileName.decomposedStringWithCompatibilityMapping.unicodeScalars
            .filter(\.isASCII)
            .map { #""\%;"#.unicodeScalars.contains($0) ? "_" : $0 }
        let name = trimmed(ascii)
        return "\(disposition.rawValue); filename=\"\(name.isEmpty ? "document" : text(name))\"; "
            + "filename*=UTF-8''\(fileName.percentEncoded())"
    }

    /// The file name in the `Content-Disposition` of Paperless-ngx, as it is there, or empty.
    static func upstreamFileName(_ header: String) -> String {
        if let name = firstGroup(#"filename\*\s*=\s*[\w-]+'[^']*'([^;\s]+)"#, in: header) {
            return name.percentDecoded()
        }
        if let name = firstGroup(#"filename\s*=\s*"((?:[^"\\]|\\.)*)""#, in: header) {
            return name.replacingOccurrences(of: #"\\(.)"#, with: "$1", options: .regularExpression)
        }
        return firstGroup(#"filename\s*=\s*([^;\s]+)"#, in: header) ?? ""
    }

    private static func firstGroup(_ pattern: String, in text: String) -> String? {
        let whole = NSRange(text.startIndex..., in: text)
        return (try? NSRegularExpression(pattern: pattern, options: .caseInsensitive))?
            .firstMatch(in: text, range: whole)
            .flatMap { Range($0.range(at: 1), in: text) }
            .map { String(text[$0]) }
    }

    private static func trimmed(_ scalars: [Unicode.Scalar]) -> [Unicode.Scalar] {
        let isEdge = { (scalar: Unicode.Scalar) in scalar == " " || scalar == "." }
        guard let first = scalars.firstIndex(where: { !isEdge($0) }),
            let last = scalars.lastIndex(where: { !isEdge($0) })
        else { return [] }
        return Array(scalars[first...last])
    }

    private static func text(_ scalars: [Unicode.Scalar]) -> String {
        var text = String.UnicodeScalarView()
        text.append(contentsOf: scalars)
        return String(text)
    }
}

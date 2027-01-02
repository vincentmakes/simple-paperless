import Foundation

/// The name of a file that is downloaded.
public enum ContentDisposition {
    private static let maxLength = 150
    /// APFS takes 255.
    private static let maxBytes = 240

    /// The name in the header, safe for a file system, or `nil` if there is none. Of the two forms that the
    /// gateway sends it is the one of RFC 5987: the plain one has lost everything that is not ASCII.
    public static func fileName(in header: String) -> String? {
        let name =
            firstMatch(#"filename\*\s*=\s*UTF-8'[^']*'([^;\s]+)"#, in: header)?.removingPercentEncoding
            ?? firstMatch(#"filename\s*=\s*"((?:[^"\\]|\\.)*)""#, in: header)?
            .replacingOccurrences(of: #"\\(.)"#, with: "$1", options: .regularExpression)
            ?? firstMatch(#"filename\s*=\s*([^;\s"]+)"#, in: header)
        return name.flatMap(sanitized)
    }

    /// As `sanitize_file_name` in `backend/app/services/file_proxy.py`. The gateway has done it already; the
    /// name becomes a path here, so it is not taken on trust.
    static func sanitized(_ name: String) -> String? {
        // Control characters, and the marks of direction that can disguise "exe.pdf".
        let visible = String(
            String.UnicodeScalarView(
                name.unicodeScalars.filter {
                    switch $0.properties.generalCategory {
                    case .control, .format, .surrogate, .privateUse, .unassigned: false
                    default: true
                    }
                }))
        let clean = visible.replacingOccurrences(
            of: #"[/\\:*?"<>|]"#, with: "_", options: .regularExpression
        ).trimmingCharacters(in: CharacterSet(charactersIn: " ."))
        let dot = clean.lastIndex(of: ".") ?? clean.endIndex
        let hasEnding = clean[dot...].utf8.count <= 11
        let ending = hasEnding ? clean[dot...] : ""
        var stem = hasEnding ? clean[..<dot] : clean[...]
        // A file system counts bytes, of which a character can have several.
        while stem.count + ending.count > maxLength || stem.utf8.count + ending.utf8.count > maxBytes {
            stem.removeLast()
        }
        let name = stem + ending
        return name.isEmpty ? nil : String(name)
    }

    private static func firstMatch(_ pattern: String, in text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
            let match = regex.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
            let range = Range(match.range(at: 1), in: text)
        else { return nil }
        return String(text[range])
    }
}

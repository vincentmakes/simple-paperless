import Foundation

/// The types of Apple's systems ("uniform type identifiers"), as far as sharing has to know them.
public enum SharedType {
    /// How to get at the file of something that is shared.
    public enum Source: Sendable, Equatable {
        /// The system writes a file of this type.
        case file(String)
        /// There is only an object: the address of a file, or a picture in memory.
        case object(String)
    }

    public static let fileAddress = "public.file-url"
    public static let jpeg = "public.jpeg"
    /// Any picture. What is offered as this and nothing more exact is a picture in memory.
    public static let picture = "public.image"

    /// What Paperless-ngx reads in every version, best first. Apps often offer the same thing in several types: a
    /// photo as HEIC and JPEG, a text document as its own format and PDF.
    private static let preferred = ["com.adobe.pdf", jpeg, "public.png", "public.tiff"]
    /// What says something about the file but is not its content.
    private static let notTheContent: Set = [
        fileAddress, picture, "public.url", "public.url-name", "com.apple.live-photo",
        "com.apple.live-photo-bundle",
    ]

    /// - Parameter types: The types in which an app offers one thing, in its order. `nil` if there is no file in it.
    public static func source(among types: [String]) -> Source? {
        if let type = preferred.first(where: types.contains) { return .file(type) }
        if let type = types.first(where: { !notTheContent.contains($0) }) { return .file(type) }
        return [fileAddress, picture].first(where: types.contains).map { .object($0) }
    }

    /// The endings of the names of files of a type, the usual one first.
    static let endings: [String: [String]] = [
        "com.adobe.pdf": ["pdf"],
        jpeg: ["jpg", "jpeg"],
        "public.png": ["png"],
        "public.tiff": ["tiff", "tif"],
        "public.heic": ["heic"],
        "public.heif": ["heif"],
        "com.compuserve.gif": ["gif"],
        "com.microsoft.bmp": ["bmp"],
        "org.webmproject.webp": ["webp"],
    ]

    static func isPicture(_ type: String) -> Bool {
        type == picture || type != "com.adobe.pdf" && endings[type] != nil
    }
}

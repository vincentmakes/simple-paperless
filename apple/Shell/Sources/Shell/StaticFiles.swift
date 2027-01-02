import Foundation
import Gateway

/// Serves the built web client from the bundle, by the rules of `backend/app/static.py`: real files as they
/// are, every other path as `index.html`, because the client does its routing by path.
public struct StaticFiles: Sendable {
    /// What belongs to an installed web app. There is no service worker at the scheme of an app, and this
    /// one is installed already.
    private static let notInTheApp: Set<String> = ["sw.js", "registersw.js", "manifest.webmanifest"]

    private let root: URL

    public init(root: URL) {
        self.root = root.standardizedFileURL.resolvingSymlinksInPath()
    }

    /// Whether there is a client at all. Without one the app can only say so.
    public var isComplete: Bool { file(at: ["index.html"]) != nil }

    /// - Parameter path: As sent, still percent-encoded.
    func respond(method: String, path: String) -> ShellResponse {
        guard method == "GET" || method == "HEAD" else { return .methodNotAllowed }
        let segments = Self.segments(of: path)
        if let segments, segments.count == 1, Self.notInTheApp.contains(segments[0].lowercased()) {
            return .notFound
        }
        if let segments, let file = file(at: segments) {
            return answer(with: file, at: segments, method: method)
        }
        // A missing asset is a mistake in the build. With the HTML page the browser would parse that as a
        // script instead of reporting the missing file.
        let isAsset = Self.decoded(path).drop { $0 == "/" }.lowercased().hasPrefix("assets/")
        guard !isAsset, let index = file(at: ["index.html"]) else { return .notFound }
        return answer(with: index, at: ["index.html"], method: method)
    }

    private func answer(with file: URL, at segments: [String], method: String) -> ShellResponse {
        guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize else {
            return .notFound
        }
        var headers: HeaderList = [
            "Content-Type": ContentTypes.type(of: segments.last ?? ""),
            "Content-Length": String(size),
            "Cache-Control": Self.cacheControl(of: segments),
        ]
        headers.fill(from: SecurityHeaders.all)
        return ShellResponse(
            status: 200, headers: headers, body: method == "HEAD" ? .data(Data()) : .file(file))
    }

    /// The table in `dev/ARCHITECTURE.md`. A name under `assets/` carries a hash or a version.
    private static func cacheControl(of segments: [String]) -> String {
        if segments.first == "assets" { return "public, max-age=31536000, immutable" }
        return segments == ["index.html"] ? "no-cache" : "public, max-age=3600"
    }

    // MARK: Finding a file

    /// Undoes percent-encoding once. What is no UTF-8 afterwards names no file.
    private static func decoded(_ path: String) -> String {
        path.removingPercentEncoding ?? ""
    }

    /// The names on the way to a file, or `nil` if the path can be none. Split after decoding, so that an
    /// escaped slash is a slash and an escaped `..` is one as well.
    private static func segments(of path: String) -> [String]? {
        let decoded = decoded(path)
        guard !decoded.isEmpty, !decoded.contains("\0"), !decoded.contains("\\") else { return nil }
        let segments = decoded.split(separator: "/").map(String.init)
        // A name with a dot in front is `..`, or a file that the system has put there.
        guard !segments.isEmpty, !segments.contains(where: { $0.hasPrefix(".") }) else { return nil }
        return segments
    }

    /// The file below the root; never one outside of it, symbolic links included.
    private func file(at segments: [String]) -> URL? {
        let file = segments.reduce(root) { $0.appendingPathComponent($1) }
            .resolvingSymlinksInPath()
        guard file.pathComponents.starts(with: root.pathComponents),
            (try? file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true
        else { return nil }
        return file
    }
}

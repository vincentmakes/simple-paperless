import Foundation

/// What to do with an address that the web view is about to open.
public enum NavigationPolicy: Sendable, Equatable {
    /// A page of the client.
    case inApp
    /// The file of a document, by path and query. The web view has nowhere to put a file.
    case download(String)
    /// For the browser or the mail program.
    case external(URL)
    /// Nothing: what would run as a script, show a local file, or open another app.
    case refuse

    /// - Parameter isMainFrame: False in a frame inside of the page. The client has none, and one must not
    ///   open the browser.
    public init(for url: URL, isMainFrame: Bool = true) {
        if AppOrigin.contains(url) {
            self = Self.downloadTarget(of: url).map(Self.download) ?? .inApp
        } else if isMainFrame, ["http", "https", "mailto"].contains(url.scheme?.lowercased()) {
            self = .external(url)
        } else {
            self = .refuse
        }
    }

    private static func downloadTarget(of url: URL) -> String? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: true) else { return nil }
        let path = parts.percentEncodedPath
        let segments = path.split(separator: "/", omittingEmptySubsequences: false)
        guard segments.count == 6, segments[0].isEmpty, segments[1...3] == ["api", "v1", "documents"],
            !segments[4].isEmpty, segments[4].utf8.allSatisfy({ (48...57).contains($0) }),
            segments[5] == "download"
        else { return nil }
        return path + (parts.percentEncodedQuery.map { "?\($0)" } ?? "")
    }
}

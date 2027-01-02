import Foundation

/// The settings of the app, as `Settings` in `backend/app/config.py`. What is missing here belongs to a
/// server: cookies, origins, the rate limit, single sign-on.
///
/// The address of the server comes from here and from nowhere else, never from a request.
public struct Configuration: Sendable, Equatable {
    public enum Invalid: Error, Equatable {
        case notAnHTTPAddress
        /// Credentials, a query string or a fragment.
        case notABaseAddress
        case outOfRange(String)
    }

    /// Without a slash at the end. A path in it stays in front of every request.
    public let paperlessURL: String
    /// Where the user opens Paperless-ngx itself. The same as `paperlessURL` if nothing else is set.
    public let publicURL: String
    public let maxUploadMB: Int
    public let maxDocuments: Int
    public let rescanTag: String
    public let timeoutSeconds: Double
    public let appVersion: String

    public init(
        paperlessURL: String,
        publicURL: String? = nil,
        maxUploadMB: Int = 100,
        maxDocuments: Int = 10_000,
        rescanTag: String = "",
        timeoutSeconds: Double = 30,
        appVersion: String
    ) throws {
        guard maxUploadMB >= 1 else { throw Invalid.outOfRange("maxUploadMB") }
        guard maxDocuments >= 1 else { throw Invalid.outOfRange("maxDocuments") }
        guard timeoutSeconds > 0, timeoutSeconds.isFinite else {
            throw Invalid.outOfRange("timeoutSeconds")
        }
        // Before the length is checked. Paperless-ngx trims the names of tags as well.
        let rescanTag = rescanTag.trimmingWhitespace()
        guard rescanTag.unicodeScalars.count <= 128 else { throw Invalid.outOfRange("rescanTag") }

        self.paperlessURL = try Self.baseAddress(paperlessURL)
        // The web client renders this as a link, so it must never be e.g. `javascript:`.
        let publicURL = publicURL?.trimmingWhitespace() ?? ""
        self.publicURL = publicURL.isEmpty ? self.paperlessURL : try Self.baseAddress(publicURL)
        self.maxUploadMB = maxUploadMB
        self.maxDocuments = maxDocuments
        self.rescanTag = rescanTag
        self.timeoutSeconds = timeoutSeconds
        self.appVersion = appVersion
    }

    var maxUploadBytes: Int { maxUploadMB * 1024 * 1024 }

    /// Host and port of the public address.
    var publicHost: String {
        let rest = publicURL.drop { $0 != ":" }.dropFirst("://".count)
        return String(rest.prefix { $0 != "/" })
    }

    private static func baseAddress(_ text: String) throws -> String {
        var text = text.trimmingWhitespace()
        while text.hasSuffix("/") { text.removeLast() }
        // `URL` escapes a space in some versions of Foundation and refuses it in others.
        guard !text.unicodeScalars.contains(where: { $0.properties.isWhitespace || $0.value < 32 }),
            let parts = URLComponents(string: text), URL(string: text) != nil,
            ["http", "https"].contains(parts.scheme?.lowercased()),
            let host = parts.host, !host.isEmpty,
            (0...65535).contains(parts.port ?? 0)
        else { throw Invalid.notAnHTTPAddress }
        guard parts.user == nil, parts.password == nil, !text.contains("?"), !text.contains("#")
        else { throw Invalid.notABaseAddress }
        return text
    }
}

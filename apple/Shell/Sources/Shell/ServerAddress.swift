import Foundation

/// The address of a Paperless-ngx server as somebody typed it, made regular.
///
/// It comes from a native screen and from nowhere else: an address that the page could choose would turn
/// the gateway into a way into the network that the device is in.
public struct ServerAddress: Sendable, Equatable, Hashable {
    /// Each case has a sentence of its own on the screen.
    public enum Invalid: Error, Equatable, CaseIterable {
        case empty
        case tooLong
        /// Another scheme than http and https.
        case unsupportedScheme
        /// `user:password@` in front of the host.
        case containsCredentials
        /// A `?` or a `#`: an address copied from somewhere inside of Paperless-ngx.
        case containsQueryOrFragment
        /// http to somewhere on the internet.
        case needsHTTPS
        case malformed
    }

    public static let maxLength = 2000

    /// Scheme, host in ASCII, a port that is not the usual one, and a path without a slash at the end.
    public let text: String
    /// In ASCII. `xn--…` is shown as it is, so that one name cannot pass for another one.
    public let host: String
    public let port: Int?
    public let isEncrypted: Bool

    /// What a person recognises the server by: host and port, without the path.
    public var label: String {
        let host = host.contains(":") ? "[\(host)]" : host
        return port.map { "\(host):\($0)" } ?? host
    }

    /// Whether the server is in the same network, as far as the address says.
    public var isLocal: Bool { Self.isLocal(host) }

    public init(typed: String) throws(Invalid) {
        let typed = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !typed.isEmpty else { throw .empty }
        guard typed.unicodeScalars.count <= Self.maxLength else { throw .tooLong }
        guard !typed.unicodeScalars.contains(where: Self.isNeverInAnAddress) else { throw .malformed }

        let (scheme, rest) = try Self.splitScheme(typed)
        guard !rest.contains("?"), !rest.contains("#") else { throw .containsQueryOrFragment }
        let authority = rest.prefix { $0 != "/" }
        guard !authority.contains("@") else { throw .containsCredentials }

        guard !authority.isEmpty, let parts = URLComponents(string: "\(scheme)://\(rest)"),
            let host = Self.asciiHost(of: parts)
        else { throw .malformed }
        let defaultPort = scheme == "https" ? 443 : 80
        if let port = parts.port, !(1...65535).contains(port) { throw .malformed }
        // `URLComponents` leaves out a port that is no number instead of refusing it.
        let portIsWritten = authority.drop { $0 != "]" }.contains(":") || Self.hasPort(authority)
        guard !portIsWritten || parts.port != nil else { throw .malformed }
        guard let path = Self.path(of: parts) else { throw .malformed }

        isEncrypted = scheme == "https"
        self.host = host
        port = parts.port == defaultPort ? nil : parts.port
        guard isEncrypted || Self.isLocal(host) else { throw .needsHTTPS }

        let written = host.contains(":") ? "[\(host)]" : host
        text = "\(scheme)://\(written)" + (port.map { ":\($0)" } ?? "") + path
        // The check of whoever gets it. What does not pass there must not be stored here.
        guard URL(string: text) != nil else { throw .malformed }
    }

    // MARK: Parts

    private static func isNeverInAnAddress(_ scalar: Unicode.Scalar) -> Bool {
        scalar.properties.isWhitespace || scalar.value < 32 || scalar.value == 127
            || scalar == "\\" || scalar.properties.generalCategory == .format
    }

    /// Without a scheme it is https. Plain http has to be typed by whoever wants it.
    private static func splitScheme(_ typed: String) throws(Invalid) -> (String, Substring) {
        guard let separator = typed.range(of: "://") else {
            // `https:/host` and `mailto:somebody`, but not `nas:8000`.
            let lowered = typed.lowercased()
            if ["http:", "https:"].contains(where: lowered.hasPrefix) { throw .malformed }
            return ("https", typed[...])
        }
        let scheme = typed[..<separator.lowerBound].lowercased()
        guard scheme == "http" || scheme == "https" else { throw .unsupportedScheme }
        return (scheme, typed[separator.upperBound...])
    }

    private static func hasPort(_ authority: Substring) -> Bool {
        !authority.hasPrefix("[") && authority.contains(":")
    }

    /// The host as it goes over the wire, in lower case.
    private static func asciiHost(of parts: URLComponents) -> String? {
        guard var host = parts.encodedHost?.lowercased(), !host.isEmpty else { return nil }
        if host.hasPrefix("["), host.hasSuffix("]") {
            host = String(host.dropFirst().dropLast())
            return isIPv6(host) ? host : nil
        }
        let allowed = { (byte: UInt8) in
            (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte)
                || (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(byte) || "-_.".utf8.contains(byte)
        }
        guard host.utf8.allSatisfy(allowed), host.utf8.count <= 253,
            !host.hasPrefix("."), !host.contains("..")
        else { return nil }
        return host
    }

    private static func path(of parts: URLComponents) -> String? {
        var path = parts.percentEncodedPath
        while path.hasSuffix("/") { path.removeLast() }
        // Every request is put behind this path, and `..` would make another one of it.
        let segments = (path.removingPercentEncoding ?? "..").split(separator: "/")
        return segments.contains { $0 == ".." || $0 == "." } ? nil : path
    }

    // MARK: The local network

    /// Where plain http is allowed: an IP address, a `.local` name, or a name without a dot. App Transport
    /// Security has the same rule (`NSAllowsLocalNetworking`), but would only make the request fail.
    static func isLocal(_ host: String) -> Bool {
        isIPv6(host) || isIPv4(host) || host.hasSuffix(".local") || !host.contains(".")
    }

    private static func isIPv4(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        return parts.count == 4
            && parts.allSatisfy { part in
                (1...3).contains(part.utf8.count) && part.utf8.allSatisfy { (48...57).contains($0) }
                    && (part == "0" || !part.hasPrefix("0")) && Int(part).map { $0 <= 255 } == true
            }
    }

    private static func isIPv6(_ host: String) -> Bool {
        guard host.contains(":") else { return false }
        var address = in6_addr()
        return inet_pton(AF_INET6, host, &address) == 1
    }
}

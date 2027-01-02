import Foundation
import Gateway

/// Asks an address whether something like Paperless-ngx answers there, so that a slip of the keyboard shows
/// before anybody types a password.
public struct ServerProbe: Sendable {
    public enum Answer: Sendable, Equatable {
        case ok
        /// The server sends everybody elsewhere. The address is there only if it can be offered instead: the
        /// same server by another scheme or name. A sign-in page in front of the server is none.
        case redirects(to: ServerAddress?)
        /// Something answers, but it is not the API of Paperless-ngx.
        case notPaperless
        case unreachable
        case timeout
    }

    /// Sends a `GET` without following a redirect. The app passes its `UpstreamTransport` in here.
    public typealias Fetch =
        @Sendable (_ url: URL, _ headers: HeaderList, _ timeout: Double) async throws -> UpstreamResponse

    /// Not `/api/` itself: current versions of Paperless-ngx redirect that to the page of their API browser.
    /// This is the address that signing in reads as well, and without a token it is a 401 in JSON.
    static let path = "/api/ui_settings/"
    private static let maxBytes = 256 * 1024

    private let timeout: Double
    private let fetch: Fetch

    public init(timeout: Double = 15, fetch: @escaping Fetch) {
        self.timeout = timeout
        self.fetch = fetch
    }

    public func ask(_ address: ServerAddress) async -> Answer {
        guard let url = URL(string: address.text + Self.path) else { return .notPaperless }
        do {
            // No token: whoever answers has not been trusted yet.
            let response = try await fetch(url, ["Accept": "application/json; version=9"], timeout)
            defer { response.body.release() }
            switch response.status {
            case 200..<300, 401, 403:
                return try await isPaperless(response) ? .ok : .notPaperless
            case 300..<400:
                return .redirects(to: target(of: response, from: address, url: url))
            default:
                return .notPaperless
            }
        } catch UpstreamFailure.timeout {
            return .timeout
        } catch {
            return .unreachable
        }
    }

    private func isPaperless(_ response: UpstreamResponse) async throws -> Bool {
        let type = response.headers["Content-Type"]?.lowercased() ?? ""
        guard type.hasPrefix("application/json") || type.contains("+json") else { return false }
        var data = Data()
        for try await chunk in response.body {
            data.append(chunk)
            guard data.count <= Self.maxBytes else { return false }
        }
        // On Apple's systems, `URLSessionTransport` loses the body of a 401 whose `WWW-Authenticate` the system takes
        // for a question for a password (`Exchange.end`). Then the headers have to do. What the header asks for is
        // not looked at: Paperless-ngx has changed it before (`Basic realm="api"`, since 2.20.12 `Token`), and its
        // version is in no answer to somebody who is not signed in.
        if data.isEmpty, response.status == 401, response.headers["WWW-Authenticate"] != nil { return true }
        return (try? JSONSerialization.jsonObject(with: data)) is [String: Any]
    }

    private func target(
        of response: UpstreamResponse, from address: ServerAddress, url: URL
    ) -> ServerAddress? {
        guard let location = response.headers["Location"],
            let target = URL(string: location), target.scheme != nil,
            var parts = URLComponents(url: target, resolvingAgainstBaseURL: false)
        else { return nil }
        // Behind another path at another name is another program, for example the sign-on of a proxy.
        let isSamePath = parts.percentEncodedPath.hasSuffix(Self.path)
        guard isSamePath || parts.host?.lowercased() == address.host else { return nil }
        parts.percentEncodedPath =
            isSamePath ? String(parts.percentEncodedPath.dropLast(Self.path.count)) : ""
        parts.query = nil
        parts.fragment = nil
        guard let text = parts.string, let offered = try? ServerAddress(typed: text), offered != address
        else { return nil }
        return offered
    }
}

import Foundation
import Gateway

/// A request of the web view.
public struct ShellRequest: Sendable {
    public var method: String
    public var url: URL
    public var headers: HeaderList
    public var body: RequestBody

    public init(method: String = "GET", url: URL, headers: HeaderList = [:], body: RequestBody = .none) {
        self.method = method
        self.url = url
        self.headers = headers
        self.body = body
    }
}

/// Answers every request of the web view: the API from the gateway, a scan from the inbox, everything else
/// from the files of the client.
///
/// `@unchecked`: `gateway` is the only thing that changes, and it is private and touched only inside of `lock`.
public final class ShellRouter: @unchecked Sendable {
    private let files: StaticFiles
    private let inbox: Inbox
    private let lock = NSLock()
    private var gateway: Gateway?

    public init(files: StaticFiles, inbox: Inbox, gateway: Gateway? = nil) {
        self.files = files
        self.inbox = inbox
        self.gateway = gateway
    }

    /// Takes another gateway, for another server, or none. A request that is under way ends with the one it
    /// has begun with.
    public func use(_ gateway: Gateway?) {
        lock.withLock { self.gateway = gateway }
    }

    /// Whatever goes wrong is an answer with a status as well.
    public func respond(to request: ShellRequest) async -> ShellResponse {
        guard AppOrigin.contains(request.url),
            let parts = URLComponents(url: request.url, resolvingAgainstBaseURL: true)
        else { return .error(403, "permission_denied", "This address does not belong to the app.") }
        let path = parts.percentEncodedPath.isEmpty ? "/" : parts.percentEncodedPath
        // Decoded, as the gateway's router does it, so that `/%61pi/…` is not taken for a page.
        let decoded = path.removingPercentEncoding ?? path

        if decoded == "/api" || decoded.hasPrefix("/api/") {
            return await api(request, path: path, query: parts.percentEncodedQuery ?? "")
        }
        if decoded == "/shell" || decoded.hasPrefix("/shell/") {
            return await shell(method: request.method, path: path)
        }
        return files.respond(method: request.method, path: path)
    }

    private func api(_ request: ShellRequest, path: String, query: String) async -> ShellResponse {
        guard let gateway = lock.withLock({ gateway }) else {
            // The client shows its sign-in page then, under the native screen that asks for the server.
            return path.hasPrefix("/api/v1/")
                ? .error(401, "not_authenticated", "Please sign in.") : .notFound
        }
        return ShellResponse(
            await gateway.handle(
                GatewayRequest(
                    method: request.method, path: path, query: query, headers: request.headers,
                    body: request.body)))
    }

    private func shell(method: String, path: String) async -> ShellResponse {
        let prefix = "/shell/inbox/"
        guard path.hasPrefix(prefix) else { return .notFound }
        guard method == "GET" else { return .methodNotAllowed }
        guard let (file, body) = await inbox.take(String(path.dropFirst(prefix.count))) else {
            return .notFound
        }
        var headers: HeaderList = [
            "Content-Type": file.type,
            "Content-Length": String(file.size),
            "Cache-Control": "no-store",
            // As for every file of a user: it must never run on this origin.
            "Content-Security-Policy": "sandbox",
            "Content-Disposition": "attachment",
        ]
        headers.fill(from: SecurityHeaders.all)
        return ShellResponse(status: 200, headers: headers, body: .stream(body))
    }
}

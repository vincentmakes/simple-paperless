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
/// from the files of the client. It also collects the bodies that WebKit would not deliver with their request.
///
/// `@unchecked`: `gateway` is the only thing that changes, and it is private and touched only inside of `lock`.
public final class ShellRouter: @unchecked Sendable {
    private let files: StaticFiles
    private let inbox: Inbox
    private let outbox: Outbox
    private let lock = NSLock()
    private var gateway: Gateway?

    public init(files: StaticFiles, inbox: Inbox, outbox: Outbox, gateway: Gateway? = nil) {
        self.files = files
        self.inbox = inbox
        self.outbox = outbox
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

        if let id = request.headers[Outbox.header] {
            // The one request of the client with a file. Anywhere else, the header is a mistake or an attempt at
            // something.
            guard request.method == "POST", decoded == "/api/v1/documents/upload" else {
                return .error(422, "invalid_request", "This request cannot have a staged body.")
            }
            return await api(
                request, path: path, query: parts.percentEncodedQuery ?? "", stagedBody: id)
        }
        if decoded == "/api" || decoded.hasPrefix("/api/") {
            return await api(request, path: path, query: parts.percentEncodedQuery ?? "")
        }
        if decoded == "/shell" || decoded.hasPrefix("/shell/") {
            return await shell(request, path: path)
        }
        return files.respond(method: request.method, path: path)
    }

    /// The same with the body that the page has handed over before. To the gateway it is a request like any other.
    private func api(
        _ request: ShellRequest, path: String, query: String, stagedBody id: String
    ) async -> ShellResponse {
        guard let (file, size) = await outbox.take(id) else {
            return .error(422, "invalid_request", "There is no body with this id, or not any more.")
        }
        // Whatever the gateway says. It has read the file when it answers.
        defer { try? FileManager.default.removeItem(at: file) }
        var request = request
        request.headers[Outbox.header] = nil
        request.headers["Content-Length"] = String(size)
        request.body = .file(file)
        return await api(request, path: path, query: query)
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

    private func shell(_ request: ShellRequest, path: String) async -> ShellResponse {
        let inboxPrefix = "/shell/inbox/"
        let outboxPrefix = Outbox.path + "/"
        if path.hasPrefix(inboxPrefix) {
            return await scan(String(path.dropFirst(inboxPrefix.count)), method: request.method)
        }
        if path == Outbox.path {
            return await stage(request, id: nil)
        }
        if path.hasPrefix(outboxPrefix) {
            return await stage(request, id: String(path.dropFirst(outboxPrefix.count)))
        }
        return .notFound
    }

    /// - Parameter id: `nil` for a body that is to begin.
    private func stage(_ request: ShellRequest, id: String?) async -> ShellResponse {
        guard request.method == "POST" || (request.method == "DELETE" && id != nil) else {
            return .methodNotAllowed
        }
        // The same second line as for the unsafe methods of the gateway.
        guard request.headers["X-Requested-With"] == "SimplePaperless" else {
            return .error(403, "csrf_failed", "The X-Requested-With header is missing.")
        }
        // Without a server there is nothing to upload to, and nobody to say how much would be too much.
        guard let gateway = lock.withLock({ gateway }) else {
            return .error(401, "not_authenticated", "Please sign in.")
        }
        do {
            guard let id else { return .json(["id": try await outbox.begin()]) }
            if request.method == "DELETE" {
                await outbox.drop(id)
                return ShellResponse(status: 204, headers: SecurityHeaders.all)
            }
            return .json(
                ["size": try await outbox.append(id, request.body, limit: gateway.maxBodyBytes)])
        } catch Outbox.Refusal.unknown {
            return .notFound
        } catch Outbox.Refusal.tooLarge {
            return .error(413, "file_too_large", "The file is too large.")
        } catch Outbox.Refusal.tooMany {
            return .error(429, "rate_limited", "Too many files at once.")
        } catch {
            // Such as a full disk.
            return .error(500, "internal_error", "The app could not keep the file.")
        }
    }

    private func scan(_ id: String, method: String) async -> ShellResponse {
        guard method == "GET" else { return .methodNotAllowed }
        guard let (file, body) = await inbox.take(id) else { return .notFound }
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

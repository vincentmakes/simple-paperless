import Foundation
import Gateway
import Shell
import WebKit

/// Answers the requests of the web view to `app://simple-paperless/`.
///
/// What crashes an app here, and how it is avoided:
///
/// - **A call on a task after WebKit has stopped it raises an exception of Objective-C**, which Swift cannot
///   catch. So nobody holds a task but its `Delivery`, which lets go of it in `webView(_:stop:)`. Whoever comes
///   later finds none. An identifier alone would not do: the memory of a stopped task is used again, and a late
///   answer would go to another request.
/// - **The methods of a task belong on the main thread.** Everything that touches one is on the main actor. The
///   work itself (the gateway, reading files and bodies) is not.
/// - **A failure is an answer with a status.** To `XMLHttpRequest` a failed request has the status 0, and the
///   client would take a refusal for a dead connection.
@MainActor
final class SchemeHandler: NSObject, WKURLSchemeHandler {
    typealias Respond = @Sendable (ShellRequest) async -> ShellResponse

    /// More than the gateway takes (`Configuration.maxUploadMB` and a little for the form), so that the gateway
    /// refuses a body that is too large. This only keeps one from filling the disk.
    private static let maxBodyBytes = 102 * 1024 * 1024

    @MainActor
    private final class Delivery {
        /// `nil` once it is over. Ask for it again after every `await`.
        var task: (any WKURLSchemeTask)?
        var work: Task<Void, Never>?

        init(_ task: any WKURLSchemeTask) { self.task = task }
    }

    private var deliveries: [ObjectIdentifier: Delivery] = [:]
    private let files: TemporaryFiles
    private let respond: Respond

    init(files: TemporaryFiles, respond: @escaping Respond) {
        self.files = files
        self.respond = respond
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: any WKURLSchemeTask) {
        let key = ObjectIdentifier(urlSchemeTask)
        let request = urlSchemeTask.request
        let delivery = Delivery(urlSchemeTask)
        deliveries[key] = delivery
        delivery.work = Task {
            await answer(request, through: delivery)
            // Not if it was stopped: another task may have this identifier by now.
            if deliveries[key] === delivery { deliveries[key] = nil }
            delivery.task = nil
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: any WKURLSchemeTask) {
        let delivery = deliveries.removeValue(forKey: ObjectIdentifier(urlSchemeTask))
        delivery?.task = nil
        // Ends the request to Paperless-ngx as well.
        delivery?.work?.cancel()
    }

    private func answer(_ request: URLRequest, through delivery: Delivery) async {
        guard let url = request.url else {
            delivery.task?.didFailWithError(URLError(.badURL))
            return
        }
        let body: RequestBodyFile
        do {
            // An upload arrives as a stream. It is copied to a file, away from the main thread.
            body = try await RequestBodyFile(of: request, in: files, limit: Self.maxBodyBytes)
        } catch {
            let refusal = ShellResponse.error(
                500, "internal_error", "The app could not read the request.")
            await send(refusal, for: url, through: delivery)
            return
        }
        // However this ends, by an answer, an error or a stop.
        defer { body.remove() }
        let headers = (request.allHTTPHeaderFields ?? [:]).map { HeaderList.Field($0.key, $0.value) }
        let response = await respond(
            ShellRequest(
                method: request.httpMethod ?? "GET", url: url, headers: HeaderList(headers),
                body: body.body))
        await send(response, for: url, through: delivery)
    }

    private func send(_ response: ShellResponse, for url: URL, through delivery: Delivery) async {
        let chunks = response.chunks()
        // Ends the connection to Paperless-ngx if nobody reads the body to its end.
        defer { chunks.release() }
        guard
            let head = HTTPURLResponse(
                url: url, statusCode: response.status, httpVersion: "HTTP/1.1",
                headerFields: response.headerFields)
        else {
            delivery.task?.didFailWithError(URLError(.badServerResponse))
            return
        }
        delivery.task?.didReceive(head)
        do {
            for try await chunk in chunks {
                guard let task = delivery.task else { return }
                task.didReceive(chunk)
            }
            delivery.task?.didFinish()
        } catch {
            // The status has been sent already. Half a file must not pass for a whole one.
            delivery.task?.didFailWithError(URLError(.networkConnectionLost))
        }
    }
}

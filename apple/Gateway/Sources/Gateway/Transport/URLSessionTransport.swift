import Foundation

#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

/// The way to Paperless-ngx on `URLSession`. What it has to keep to, and why, is said at `UpstreamTransport`.
///
/// One of these serves the whole app. It remembers nothing between two requests but open connections.
///
/// Files and calls have a `URLSession` each, and so connections of their own. A file keeps its connection until the
/// web client has the last byte: with one session for everything, a few downloads that do not move would stop every
/// call (`test_files_leave_connections_for_everything_else`).
public final class URLSessionTransport: UpstreamTransport {
    private let calls = Pool()
    private let files = Pool()

    public init() {}

    func pool(for kind: UpstreamRequest.Kind) -> Pool {
        switch kind {
        case .call: calls
        case .file: files
        }
    }

    public func send(_ request: UpstreamRequest) async throws -> UpstreamResponse {
        try await pool(for: request.kind).send(request)
    }
}

/// One `URLSession` and its delegate. Not one delegate for both sessions: it knows a task by its number, which only
/// its own session gives to no other.
final class Pool: Sendable {
    /// So that a grid of thumbnails does not open a hundred connections. A request above it waits for one, and the
    /// waiting counts for its timeout.
    static let maxConnections = 6
    /// Longer than any request. `Exchange` watches the time, and `URLSession` must not come first.
    private static let never = 24.0 * 60 * 60

    let session: URLSession
    private let delegate = SessionDelegate()

    init() {
        session = URLSession(
            configuration: Self.configuration(), delegate: delegate, delegateQueue: nil)
    }

    private static func configuration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        // Ephemeral keeps all of these in memory, which is too long: one user's cookies would go out with the
        // request of the next one (`test_users_do_not_share_upstream_cookies`).
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCredentialStorage = nil
        // No cache at all. A cache policy in the requests would do it as well, but may add headers to them.
        configuration.urlCache = nil
        configuration.httpMaximumConnectionsPerHost = maxConnections
        // In the requests as well: which of the two counts is not the same everywhere.
        configuration.timeoutIntervalForRequest = never
        return configuration
    }

    deinit {
        // The session holds its delegate until then. What is under way may end.
        session.finishTasksAndInvalidate()
    }

    func send(_ request: UpstreamRequest) async throws -> UpstreamResponse {
        try Task.checkCancellation()
        var urlRequest = URLRequest(url: request.url)
        urlRequest.httpMethod = request.method
        urlRequest.httpShouldHandleCookies = false
        urlRequest.timeoutInterval = max(Self.never, request.timeout * 2)
        for field in request.headers.fields {
            urlRequest.addValue(field.value, forHTTPHeaderField: field.name)
        }
        // `URLSession` adds the languages of the device by itself, and Paperless-ngx would translate its errors, of which
        // the gateway has to understand some. "Any language" means the same as no such header.
        if request.headers["Accept-Language"] == nil {
            urlRequest.setValue("*", forHTTPHeaderField: "Accept-Language")
        }

        let task: URLSessionTask
        switch request.body {
        case .none:
            task = session.dataTask(with: urlRequest)
        case .data(let data):
            urlRequest.httpBody = data
            task = session.dataTask(with: urlRequest)
        case .file(let file):
            // Read while it is sent.
            task = session.uploadTask(with: urlRequest, fromFile: file)
        }
        let exchange = Exchange(task, timeout: request.timeout)
        delegate.add(exchange)
        return try await exchange.response()
    }
}

/// The function types that `URLSession` hands to its delegate. Apple's SDK says that they are `@Sendable`, the one
/// of Linux does not.
#if canImport(FoundationNetworking)
    private typealias Reply<Value> = (Value) -> Void
    private typealias ChallengeReply = (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
#else
    private typealias Reply<Value> = @Sendable (Value) -> Void
    private typealias ChallengeReply =
        @Sendable (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
#endif

/// Passes what happens to a task on to its `Exchange`.
///
/// `@unchecked`: `exchanges` is the only thing that changes, and it is private and touched only inside of
/// `lock`.
private final class SessionDelegate: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var exchanges: [Int: Exchange] = [:]

    func add(_ exchange: Exchange) {
        lock.withLock { exchanges[exchange.task.taskIdentifier] = exchange }
    }

    private func exchange(of task: URLSessionTask) -> Exchange? {
        lock.withLock { exchanges[task.taskIdentifier] }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping Reply<URLRequest?>
    ) {
        // It would take the token to an address that nobody configured (`test_redirects_are_not_followed`).
        completionHandler(nil)
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping ChallengeReply
    ) {
        // The certificate is for the system to judge. Any other question is one for a password, and the token in
        // the request is the only thing that says who asks: the 401 is the answer, to a request that went out once.
        //
        // There is no method for the challenges of the whole session: without one, they come here as well.
        #if canImport(FoundationNetworking)
            // Here this comes after the whole answer, and every reply but a password makes an error of it.
            exchange(of: task)?.complete(nil)
            completionHandler(.rejectProtectionSpace, nil)
        #else
            let isAboutTheServer =
                challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust
            // No password, and go on. Each of the others is wrong:
            // - `.rejectProtectionSpace` sends the request a second time, which for a POST is a second change.
            // - `.performDefaultHandling` may answer `Negotiate` with the Kerberos ticket of whoever uses the Mac.
            // - `.cancelAuthenticationChallenge` makes an error of the 401.
            completionHandler(isAboutTheServer ? .performDefaultHandling : .useCredential, nil)
        #endif
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64, totalBytesExpectedToSend: Int64
    ) {
        exchange(of: task)?.isAlive()
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping Reply<URLSession.ResponseDisposition>
    ) {
        exchange(of: dataTask)?.receive(response)
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        exchange(of: dataTask)?.receive(data)
    }

    #if !canImport(FoundationNetworking)
        /// Comes before `didCompleteWithError`.
        func urlSession(
            _ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics
        ) {
            // See `Exchange.receive(_:)`. The protocol is known only now, at the end of the body: late for a file,
            // but in time to call it broken, and in time for a call, whose answer is read to its end.
            if metrics.transactionMetrics.last?.networkProtocolName?.lowercased() == "http/0.9" {
                exchange(of: task)?.complete(UpstreamFailure.interrupted)
            }
        }
    #endif

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?
    ) {
        let exchange = lock.withLock { exchanges.removeValue(forKey: task.taskIdentifier) }
        exchange?.complete(error)
    }
}

/// One request and its answer: takes in what the delegate reports, and hands it out to the one who reads.
///
/// `@unchecked`: everything that changes is in `state`, which is private and touched only inside of `lock`. The
/// rest is constant. Nobody is woken up inside of `lock`, since a continuation may run anything.
private final class Exchange: @unchecked Sendable {
    /// Above it the task is suspended, so that the connection fills up and the server has to wait
    /// (back-pressure), and below the other one it goes on. So a large file never piles up here.
    ///
    /// Not on Linux, where nothing can hold up a task: `suspend()` takes it off its connection, and `resume()` begins the
    /// transfer anew. There a file that is read slowly does pile up, but nobody uses the app there.
    #if canImport(FoundationNetworking)
        private static let highWater = Int.max
    #else
        private static let highWater = 1024 * 1024
    #endif
    private static let lowWater = 256 * 1024

    private struct State {
        var responseReader: CheckedContinuation<UpstreamResponse, any Error>?
        var bodyReader: CheckedContinuation<Data?, any Error>?
        var chunks: [Data] = []
        var byteCount = 0
        var isSuspended = false
        /// Set once: how it ended.
        var end: Result<Void, any Error>?
        /// When something last came or went, or the reader began to wait again.
        var lastActivity = ContinuousClock.now
        var watchdog: Task<Void, Never>?
    }

    let task: URLSessionTask
    private let timeout: Duration
    private let lock = NSLock()
    private var state = State()

    init(_ task: URLSessionTask, timeout: Double) {
        self.task = task
        self.timeout = .seconds(timeout)
    }

    // ── For the reader ───────────────────────────────────────────────────────

    /// Starts the request and waits until the answer begins.
    ///
    /// Apple's `URLSession` reports an answer with a body only when the first byte of the body is there, and has no
    /// way to ask for the headers alone. Until then the reader waits here, and the timeout goes on counting.
    func response() async throws -> UpstreamResponse {
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                let error: (any Error)? = lock.withLock {
                    if case .failure(let error) = state.end { return error }
                    state.responseReader = continuation
                    state.lastActivity = .now
                    state.watchdog = Task { await self.watch() }
                    task.resume()
                    return nil
                }
                if let error { continuation.resume(throwing: error) }
            }
        } onCancel: {
            cancel()
        }
    }

    private func nextChunk() async throws -> Data? {
        try await withCheckedThrowingContinuation { continuation in
            let result: Result<Data?, any Error>? = lock.withLock {
                if !state.chunks.isEmpty {
                    let chunk = state.chunks.removeFirst()
                    state.byteCount -= chunk.count
                    if state.isSuspended, state.byteCount <= Self.lowWater, state.end == nil {
                        state.isSuspended = false
                        state.lastActivity = .now
                        // Inside of `lock`, as `suspend()`: in the wrong order, the task would stay suspended.
                        task.resume()
                    }
                    return .success(chunk)
                }
                if let end = state.end { return end.map { nil } }
                state.bodyReader = continuation
                return nil
            }
            if let result { continuation.resume(with: result) }
        }
    }

    /// Lets go of the connection. What has arrived is dropped.
    private func cancel() {
        finish(.failure(CancellationError()), dropping: true)
        task.cancel()
    }

    // ── For the delegate ─────────────────────────────────────────────────────

    func isAlive() {
        lock.withLock { state.lastActivity = .now }
    }

    func receive(_ response: URLResponse) {
        guard let response = response as? HTTPURLResponse else {
            finish(.failure(UpstreamFailure.interrupted))
            return
        }
        #if !canImport(FoundationNetworking)
            // Apple's `URLSession` takes anything that is not HTTP for an answer of HTTP/0.9: all of it is the body, and
            // the status is 200. A DELETE would seem to have worked. Such an answer has no headers, and every real one
            // of Paperless-ngx has some. In case the system makes one up, the protocol is looked at in the end.
            if response.allHeaderFields.isEmpty {
                finish(.failure(UpstreamFailure.interrupted))
                task.cancel()
                return
            }
        #endif
        let answer = UpstreamResponse(
            status: response.statusCode, headers: Self.headers(of: response),
            body: BodyStream(next: { try await self.nextChunk() }, release: { self.cancel() }))
        let reader = lock.withLock {
            state.lastActivity = .now
            defer { state.responseReader = nil }
            return state.responseReader
        }
        // Without a reader, `answer` goes away here and releases the task.
        reader?.resume(returning: answer)
    }

    func receive(_ data: Data) {
        guard !data.isEmpty else { return }
        let reader: CheckedContinuation<Data?, any Error>? = lock.withLock {
            guard state.end == nil else { return nil }
            state.lastActivity = .now
            if let reader = state.bodyReader {
                state.bodyReader = nil
                return reader
            }
            state.chunks.append(data)
            state.byteCount += data.count
            if !state.isSuspended, state.byteCount >= Self.highWater {
                state.isSuspended = true
                task.suspend()
            }
            return nil
        }
        reader?.resume(returning: data)
    }

    func complete(_ error: (any Error)?) {
        finish(error.map { .failure(Self.failure(of: $0)) } ?? .success(()))
    }

    private func finish(_ end: Result<Void, any Error>, dropping: Bool = false) {
        let (responseReader, bodyReader, watchdog) = lock.withLock {
            if dropping, !state.chunks.isEmpty {
                state.chunks = []
                state.byteCount = 0
                // Also if everything had arrived: a reader that is just asking must not take a part for the whole.
                if state.end != nil { state.end = end }
            }
            guard state.end == nil else {
                return (State().responseReader, State().bodyReader, State().watchdog)
            }
            state.end = end
            defer { (state.responseReader, state.bodyReader, state.watchdog) = (nil, nil, nil) }
            return (state.responseReader, state.bodyReader, state.watchdog)
        }
        watchdog?.cancel()
        bodyReader?.resume(with: end.map { nil })
        switch end {
        case .success: responseReader?.resume(throwing: UpstreamFailure.interrupted)
        case .failure(let error): responseReader?.resume(throwing: error)
        }
    }

    // ── The time ─────────────────────────────────────────────────────────────

    /// Ends the request when nothing has come or gone for too long. Not with `timeoutInterval`, which means
    /// something slightly different on each system, and may go on counting while the task is suspended because the
    /// web client reads slowly.
    private func watch() async {
        while true {
            let deadline: ContinuousClock.Instant? = lock.withLock {
                guard state.end == nil else { return nil }
                return (state.isSuspended ? .now : state.lastActivity) + timeout
            }
            guard let deadline else { return }
            if deadline <= .now {
                finish(.failure(UpstreamFailure.timeout))
                task.cancel()
                return
            }
            do { try await Task.sleep(until: deadline, clock: .continuous) } catch { return }
        }
    }

    // ── Translations ─────────────────────────────────────────────────────────

    /// Decoded by `URLSession`, which leaves the headers as they came.
    private static let decoded: Set = ["gzip", "x-gzip", "deflate", "br"]

    private static func headers(of response: HTTPURLResponse) -> HeaderList {
        var headers = HeaderList(
            response.allHeaderFields.compactMap { name, value in
                guard let name = name as? String, let value = value as? String else { return nil }
                return .init(name, value)
            })
        // A file is asked for with `identity`, and then there is nothing to undo and the length is right.
        if let encoding = headers["Content-Encoding"],
            decoded.contains(encoding.trimmingWhitespace().lowercased())
        {
            headers["Content-Encoding"] = nil
            headers["Content-Length"] = nil
        }
        return headers
    }

    private static func failure(of error: any Error) -> UpstreamFailure {
        if let failure = error as? UpstreamFailure { return failure }
        return switch (error as? URLError)?.code {
        case .timedOut: .timeout
        case .cannotFindHost, .dnsLookupFailed, .cannotConnectToHost, .notConnectedToInternet,
            .internationalRoamingOff, .callIsActive, .dataNotAllowed, .secureConnectionFailed,
            .serverCertificateHasBadDate, .serverCertificateUntrusted, .serverCertificateHasUnknownRoot,
            .serverCertificateNotYetValid, .clientCertificateRejected, .clientCertificateRequired,
            .appTransportSecurityRequiresSecureConnection:
            .unreachable
        default: .interrupted
        }
    }
}

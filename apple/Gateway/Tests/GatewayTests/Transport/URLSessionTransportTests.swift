import Foundation
import Testing

@testable import Gateway

#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

/// What `UpstreamTransport` demands, against a server on this computer.
@Suite(.timeLimit(.minutes(1))) struct URLSessionTransportTests {
    private let transport = URLSessionTransport()

    private func request(
        _ server: LoopbackServer, _ target: String = "/", method: String = "GET",
        kind: UpstreamRequest.Kind = .call, headers: HeaderList = [:], body: RequestBody = .none,
        timeout: Double = 20
    ) -> UpstreamRequest {
        UpstreamRequest(
            kind: kind, method: method, url: URL(string: server.url + target)!, headers: headers, body: body,
            timeout: timeout)
    }

    /// Waits for what happens on another thread.
    private func eventually(_ condition: () -> Bool) async -> Bool {
        for _ in 0..<500 {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(10))
        }
        return condition()
    }

    @Test func headersGoOutAsTheyAre() async throws {
        let server = try LoopbackServer { request, connection in
            let text = request.head
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Length: \(text.utf8.count)\r\nConnection: close\r\n\r\n\(text)")
        }
        let response = try await transport.send(
            request(
                server, "/api/x/?a=b%20c%2Fd",
                headers: [
                    "User-Agent": "simple-paperless", "Authorization": "Token abc", "Accept": "x/y",
                    "Accept-Encoding": "identity", "If-None-Match": "\"1\"", "Range": "bytes=5-14",
                ]))
        let head = String(decoding: try await response.body.collect(), as: UTF8.self)
        let lines = head.components(separatedBy: "\r\n")
        #expect(lines[0] == "GET /api/x/?a=b%20c%2Fd HTTP/1.1")
        let allowed = Set([
            "host: 127.0.0.1:\(server.port)", "user-agent: simple-paperless", "authorization: token abc",
            "accept: x/y", "accept-encoding: identity", "if-none-match: \"1\"", "range: bytes=5-14",
        ])
        let sent = Set(lines.dropFirst().map { $0.lowercased() })
        #expect(allowed.isSubset(of: sent))
        #expect(sent.subtracting(allowed).isSubset(of: ["connection: keep-alive", "accept-language: *"]))
    }

    @Test(arguments: [301, 302, 303, 307, 308]) func aRedirectIsTheAnswer(status: Int) async throws {
        let asked = Counter()
        let server = try LoopbackServer { _, connection in
            asked.increase()
            connection.send(
                "HTTP/1.1 \(status) Moved\r\nLocation: /elsewhere\r\nContent-Length: 2\r\n"
                    + "Connection: close\r\n\r\nhi")
        }
        let response = try await transport.send(request(server))
        #expect(response.status == status && response.headers["Location"] == "/elsewhere")
        _ = try await response.body.collect()
        #expect(asked.value == 1)
    }

    @Test func nothingIsRememberedFromOneRequestToTheNext() async throws {
        let server = try LoopbackServer { request, connection in
            let isClean =
                request.header("Cookie") == nil && request.header("If-None-Match") == nil
                && request.header("If-Modified-Since") == nil
            connection.send(
                "HTTP/1.1 200 OK\r\nSet-Cookie: sessionid=1; Path=/\r\nCache-Control: max-age=3600\r\n"
                    + "ETag: \"1\"\r\nLast-Modified: Tue, 01 Dec 2026 00:00:00 GMT\r\n"
                    + "Content-Length: 5\r\nConnection: close\r\n\r\n\(isClean ? "clean" : "dirty")")
        }
        for _ in 0..<3 {
            let response = try await transport.send(request(server))
            #expect(try await response.body.collect() == Data("clean".utf8))
        }
    }

    /// Paperless-ngx sends such a header when it does not like the token: `Token` since 2.20.12, `Basic` before. The
    /// request goes out once, whatever it is, and nothing but the token says who asks.
    @Test(
        arguments: ["Basic realm=\"api\"", "Token", "Digest realm=\"x\", nonce=\"y\"", "Negotiate", "NTLM"],
        ["GET", "POST"])
    func aQuestionForAPasswordIsTheAnswer(challenge: String, method: String) async throws {
        let asked = Heads()
        let server = try LoopbackServer { request, connection in
            asked.add(request.head)
            connection.send(
                "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: \(challenge)\r\nContent-Length: 2\r\n"
                    + "Connection: close\r\n\r\nno")
        }
        let response = try await transport.send(
            request(
                server, method: method, headers: ["Authorization": "Token abc"],
                body: method == "POST" ? .data(Data("{}".utf8)) : .none))
        #expect(response.status == 401)
        #expect(response.headers["WWW-Authenticate"] == challenge)
        let body = try await response.body.collect()
        #if canImport(FoundationNetworking)
            #expect(body == Data("no".utf8))
        #else
            // Lost where the system takes the header for a question for a password. Nobody may depend on it, so both
            // are right.
            #expect(body.isEmpty || body == Data("no".utf8))
            // The answer is there before the system has been told to send nothing more. A second request came
            // at once when there was one.
            try await Task.sleep(for: .milliseconds(500))
        #endif
        if challenge == "Token" {
            // What current servers send. Only the log of a Mac can tell what the system makes of it.
            print("A 401 with \"Token\" to a \(method): the body \(body.isEmpty ? "was lost" : "arrived")")
        }
        #expect(asked.all.count == 1, "asked: \(asked.all)")
        #expect(asked.all.allSatisfy { $0.lowercased().contains("authorization: token abc") })
    }

    /// Nor does it take one that the rest of the process has stored.
    @Test func noStoredPasswordIsSent() async throws {
        let withPassword = Counter()
        let server = try LoopbackServer { request, connection in
            if request.header("Authorization")?.hasPrefix("Basic") == true { withPassword.increase() }
            connection.send(
                "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"api\"\r\n"
                    + "Content-Length: 2\r\nConnection: close\r\n\r\nno")
        }
        let space = URLProtectionSpace(
            host: "127.0.0.1", port: Int(server.port), protocol: "http", realm: "api",
            authenticationMethod: NSURLAuthenticationMethodHTTPBasic)
        let credential = URLCredential(user: "x", password: "y", persistence: .forSession)
        URLCredentialStorage.shared.setDefaultCredential(credential, for: space)
        defer { URLCredentialStorage.shared.remove(credential, for: space) }
        for _ in 0..<2 {
            let response = try await transport.send(request(server))
            #expect(response.status == 401)
            _ = try await response.body.collect()
        }
        #expect(withPassword.value == 0)
    }

    private static let packed = Data(base64Encoded: "H4sIAAAAAAAC/6uoGAWjYBQMdwAA5slBO+gDAAA=")!

    @Test func aCompressedAnswerIsDecodedAndItsHeadersFit() async throws {
        // gzip of 1000 times "x".
        let packed = Self.packed
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\nContent-Length: \(packed.count)\r\n"
                    + "Content-Type: application/json\r\nConnection: close\r\n\r\n")
            _ = connection.send(packed)
        }
        let response = try await transport.send(
            request(server, headers: ["Accept-Encoding": "gzip, deflate"]))
        #expect(
            response.headers["Content-Encoding"] == nil && response.headers["Content-Length"] == nil)
        #expect(response.headers["Content-Type"] == "application/json")
        #expect(try await response.body.collect() == Data(repeating: UInt8(ascii: "x"), count: 1000))
    }

    @Test func aPlainAnswerKeepsItsLength() async throws {
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 0-2/9\r\nContent-Length: 3\r\n"
                    + "Connection: close\r\n\r\nabc")
        }
        let response = try await transport.send(
            request(server, headers: ["Accept-Encoding": "identity"]))
        #expect(response.status == 206 && response.headers["Content-Length"] == "3")
        #expect(response.headers["Content-Range"] == "bytes 0-2/9")
    }

    /// A document that is a gzip file itself is not an encoded one.
    @Test func aFileThatIsPackedStaysPacked() async throws {
        let packed = Self.packed
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/gzip\r\nContent-Length: \(packed.count)\r\n"
                    + "Connection: close\r\n\r\n")
            _ = connection.send(packed)
        }
        let response = try await transport.send(
            request(server, kind: .file, headers: ["Accept-Encoding": "identity"]))
        #expect(response.headers["Content-Length"] == String(packed.count))
        #expect(try await response.body.collect() == packed)
    }

    @Test(arguments: [204, 304]) func anAnswerWithoutABody(status: Int) async throws {
        let server = try LoopbackServer { _, connection in
            connection.send("HTTP/1.1 \(status) X\r\nETag: \"1\"\r\nConnection: close\r\n\r\n")
        }
        let response = try await transport.send(request(server))
        #expect(response.status == status && response.headers["ETag"] == "\"1\"")
        #expect(try await response.body.collect().isEmpty)
    }

    /// The answer is there before its body is, and letting go of it ends the connection.
    @Test func theBodyIsStreamedAndReleased() async throws {
        let ended = Counter()
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1000000\r\n\r\nfirst")
            connection.waitForTheEnd()
            ended.increase()
        }
        let response = try await transport.send(request(server))
        #expect(response.status == 200)
        for try await chunk in response.body {
            #expect(chunk == Data("first".utf8))
            break
        }
        #expect(await eventually { ended.value == 1 })
    }

    @Test func anAnswerThatNobodyReadsIsReleased() async throws {
        let ended = Counter()
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1000000\r\n\r\nfirst")
            connection.waitForTheEnd()
            ended.increase()
        }
        do { _ = try await transport.send(request(server)) }
        #expect(await eventually { ended.value == 1 })
    }

    @Test func aCancelledRequestEnds() async throws {
        let asked = Counter()
        let ended = Counter()
        let server = try LoopbackServer { _, connection in
            asked.increase()
            connection.waitForTheEnd()
            ended.increase()
        }
        let request = request(server)
        let transport = transport
        let sending = Task { _ = try await transport.send(request) }
        #expect(await eventually { asked.value == 1 })
        sending.cancel()
        await #expect(throws: CancellationError.self) { try await sending.value }
        #expect(await eventually { ended.value == 1 })
    }

    /// Without a first piece, the reader waits for the body on Linux, and on Apple's systems still for the answer.
    @Test(arguments: ["", "first"]) func aReaderThatIsCancelledWhileItWaits(piece: String) async throws {
        let answered = Counter()
        let received = Counter()
        let ended = Counter()
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1000000\r\n\r\n"
                    + piece)
            answered.increase()
            connection.waitForTheEnd()
            ended.increase()
        }
        let request = request(server)
        let transport = transport
        let reading = Task {
            for try await _ in try await transport.send(request).body { received.increase() }
        }
        #expect(await eventually { answered.value == 1 && (piece.isEmpty || received.value == 1) })
        // So that it has begun to wait. If it has not, the result has to be the same.
        try await Task.sleep(for: .milliseconds(100))
        let start = ContinuousClock.now
        reading.cancel()
        await #expect(throws: CancellationError.self) { try await reading.value }
        #expect(.now - start < .seconds(10), "it ended with the timeout")
        #expect(await eventually { ended.value == 1 })
    }

    #if !canImport(FoundationNetworking)
        /// Letting go also ends a task that is suspended because its reader is slow. On Linux none ever is.
        @Test func anAnswerThatIsHeldUpIsReleased() async throws {
            let sent = Counter()
            let ended = Counter()
            let server = try LoopbackServer { _, connection in
                connection.send(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: \(1 << 40)\r\n\r\n")
                while connection.send(Data(count: 1 << 20)) { sent.increase() }
                ended.increase()
            }
            let body = try await transport.send(request(server)).body
            #expect(await eventually { sent.value >= 2 })
            try await Task.sleep(for: .milliseconds(300))
            #expect(ended.value == 0)
            body.release()
            #expect(await eventually { ended.value == 1 })
        }
    #endif

    /// 64 MB do not pile up because the reader takes its time.
    @Test func aSlowReaderHoldsUpTheServer() async throws {
        let sent = Counter()
        let size = 64
        let server = try LoopbackServer { _, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Length: \(size * 1024 * 1024)\r\nConnection: close\r\n\r\n")
            for number in 0..<size {
                guard connection.send(Data(repeating: UInt8(number), count: 1024 * 1024)) else { return }
                sent.increase()
            }
        }
        // A pause that is longer than the timeout: the reader's time is not the server's.
        let body = try await transport.send(request(server, timeout: 1)).body
        var reader = body.makeAsyncIterator()
        var received = try await reader.next()?.count ?? 0
        try await Task.sleep(for: .seconds(1.5))
        #if !canImport(FoundationNetworking)
            // On Linux a task cannot be held up; see `Exchange.highWater`.
            #expect(sent.value < 20, "the server could send \(sent.value) MB")
        #endif
        var isRight = true
        while let chunk = try await reader.next() {
            isRight = isRight && chunk.first == UInt8(received / (1024 * 1024))
            received += chunk.count
        }
        #expect(isRight && received == size * 1024 * 1024)
    }

    @Test func aBodyAndAFileAreSentWhole() async throws {
        let server = try LoopbackServer { request, connection in
            var sum = 0
            for byte in request.body { sum = (sum &* 31 &+ Int(byte)) & 0xFFFF_FFFF }
            let text =
                "\(request.head.prefix { $0 != " " }) \(request.body.count) \(sum) "
                + "\(request.header("Content-Type") ?? "-") \(request.header("Transfer-Encoding") ?? "-")"
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Length: \(text.utf8.count)\r\nConnection: close\r\n\r\n\(text)")
        }
        let data = Data((0..<3_000_000).map { UInt8(truncatingIfNeeded: $0 / 7) })
        var sum = 0
        for byte in data { sum = (sum &* 31 &+ Int(byte)) & 0xFFFF_FFFF }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try data.write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        for (method, body) in [("POST", RequestBody.file(file)), ("PATCH", .data(data))] {
            let response = try await transport.send(
                request(server, method: method, headers: ["Content-Type": "x/y"], body: body))
            let text = String(decoding: try await response.body.collect(), as: UTF8.self)
            #expect(text == "\(method) 3000000 \(sum) x/y -")
        }
    }

    /// The time counts from the last piece that was sent, not from the beginning.
    @Test func anUploadMayTakeLongerThanTheTimeout() async throws {
        let server = try LoopbackServer(pause: 0.1) { request, connection in
            let text = String(request.body.count)
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Length: \(text.utf8.count)\r\nConnection: close\r\n\r\n\(text)")
        }
        let size = 40 * 1024 * 1024
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try Data(count: size).write(to: file)
        defer { try? FileManager.default.removeItem(at: file) }
        let start = ContinuousClock.now
        let response = try await transport.send(
            request(server, method: "POST", body: .file(file), timeout: 2))
        #expect(try await response.body.collect() == Data(String(size).utf8))
        #expect(.now - start > .seconds(2), "too fast to show anything")
    }

    // ── Two pools ────────────────────────────────────────────────────────────

    /// On Linux, which does not keep to the number of connections, only the first half can fail.
    @Test func filesThatNobodyReadsLeaveConnectionsForCalls() async throws {
        #expect(transport.pool(for: .file).session !== transport.pool(for: .call).session)
        for kind in UpstreamRequest.Kind.allCases {
            let configuration = transport.pool(for: kind).session.configuration
            #expect(configuration.httpMaximumConnectionsPerHost == Pool.maxConnections)
            #expect(configuration.httpCookieStorage == nil && configuration.urlCache == nil)
            #expect(configuration.urlCredentialStorage == nil)
        }

        let filesAsked = Counter()
        let server = try LoopbackServer { request, connection in
            guard request.target == "/file" else {
                connection.send("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
                return
            }
            filesAsked.increase()
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1000000\r\n\r\nfirst")
            connection.waitForTheEnd()
        }
        var open: [UpstreamResponse] = []
        for _ in 0..<Pool.maxConnections {
            open.append(try await transport.send(request(server, "/file", kind: .file)))
        }
        let transport = transport
        let oneMore = request(server, "/file", kind: .file)
        let waiting = Task { try await transport.send(oneMore) }
        for _ in 0..<3 {
            let call = try await transport.send(request(server, "/call", timeout: 5))
            #expect(try await call.body.collect() == Data("ok".utf8))
        }
        #if !canImport(FoundationNetworking)
            #expect(filesAsked.value == Pool.maxConnections, "the pool of the files is not full")
        #endif
        // The one that waits comes as soon as another has gone.
        open.removeFirst().body.release()
        #expect(try await waiting.value.status == 200)
        #expect(filesAsked.value == Pool.maxConnections + 1)
        for response in open { response.body.release() }
    }

    #if canImport(ObjectiveC)
        /// A method of the delegate whose signature is not exactly that of the protocol compiles, perhaps with a
        /// warning, and is never called. Most of them would be missed by another test here, but not each.
        @Test(arguments: [
            "URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:",
            "URLSession:task:didReceiveChallenge:completionHandler:",
            "URLSession:task:didSendBodyData:totalBytesSent:totalBytesExpectedToSend:",
            "URLSession:dataTask:didReceiveResponse:completionHandler:",
            "URLSession:dataTask:didReceiveData:",
            "URLSession:task:didFinishCollectingMetrics:",
            "URLSession:task:didCompleteWithError:",
        ])
        func theDelegateIsCalled(selector: String) throws {
            for kind in UpstreamRequest.Kind.allCases {
                let delegate = try #require(transport.pool(for: kind).session.delegate)
                #expect(delegate.responds(to: NSSelectorFromString(selector)))
            }
        }
    #endif

    // ── What goes wrong ──────────────────────────────────────────────────────

    @Test func nobodyListens() async throws {
        let port: UInt16
        do { port = try LoopbackServer { _, _ in }.port }
        for address in ["http://127.0.0.1:\(port)/", "http://nobody.invalid/"] {
            await #expect(throws: UpstreamFailure.unreachable) {
                _ = try await transport.send(
                    UpstreamRequest(
                        method: "GET", url: URL(string: address)!, headers: [:], body: .none, timeout: 10))
            }
        }
    }

    @Test func aServerThatSaysNothing() async throws {
        let server = try LoopbackServer { _, connection in connection.waitForTheEnd() }
        await #expect(throws: UpstreamFailure.timeout) {
            _ = try await transport.send(request(server, timeout: 0.3))
        }
    }

    /// The timeout is for the next bytes, not for the whole answer.
    @Test func aServerThatIsSlowAndOneThatStops() async throws {
        let server = try LoopbackServer { request, connection in
            connection.send(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 12\r\n"
                    + "Connection: close\r\n\r\n")
            for _ in 0..<(request.target == "/slow" ? 12 : 4) {
                Thread.sleep(forTimeInterval: 0.2)
                connection.send("x")
            }
            connection.waitForTheEnd()
        }
        let slow = try await transport.send(request(server, "/slow", timeout: 1.5))
        #expect(try await slow.body.collect().count == 12)
        let stops = try await transport.send(request(server, "/stops", timeout: 1.5))
        await #expect(throws: UpstreamFailure.timeout) { try await stops.body.collect() }
    }

    @Test(arguments: ["", "HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nhalf", "nonsense\r\n\r\n"])
    func aConnectionThatBreaks(answer: String) async throws {
        let server = try LoopbackServer { _, connection in connection.send(answer) }
        await #expect(throws: UpstreamFailure.interrupted) {
            let response = try await transport.send(request(server))
            let body = try await response.body.collect()
            // Only seen if it fails.
            let text = String(decoding: body, as: UTF8.self)
            Issue.record("\(response.status) \(response.headers.fields) \(text)")
        }
    }

    /// The headers that Apple's `URLSession` makes up, as they were seen, and real ones that come close.
    @Test func whatIsMadeUp() {
        #expect(URLSessionTransport.isMadeUp(["Max-Age": "0", "Date": "02 Jan 2027 15:12:06 +0000"]))
        #expect(URLSessionTransport.isMadeUp(["max-age": "0"]))
        #expect(!URLSessionTransport.isMadeUp([:]))
        #expect(!URLSessionTransport.isMadeUp(["Date": "Sat, 02 Jan 2027 15:12:06 GMT"]))
        #expect(!URLSessionTransport.isMadeUp(["Max-Age": "0", "Date": "x", "Content-Length": "0"]))
    }

    #if !canImport(FoundationNetworking)
        /// What `isMadeUp` relies on, asked of the system without the transport. If this fails, the system makes up
        /// something else now. The protocol is printed in any case: it would be the better sign, if it says something.
        @Test func whatTheSystemMakesOfNoHTTP() async throws {
            let server = try LoopbackServer { _, connection in connection.send("nonsense\r\n\r\n") }
            let session = URLSession(configuration: .ephemeral)
            defer { session.invalidateAndCancel() }
            let metrics = Metrics()
            let (_, response) = try await session.data(
                from: try #require(URL(string: server.url)), delegate: metrics)
            _ = await eventually { metrics.protocols != nil }
            let answer = try #require(response as? HTTPURLResponse)
            let seen =
                "\(answer.statusCode) \(answer.allHeaderFields), protocols: \(metrics.protocols ?? ["no metrics"])"
            print("An answer that is no HTTP: \(seen)")
            let headers = HeaderList(
                answer.allHeaderFields.map { name, value in
                    .init(String(describing: name), String(describing: value))
                })
            #expect(URLSessionTransport.isMadeUp(headers), "\(seen)")
        }
    #endif

    /// Whatever the transport makes of it, nobody is told that something worked.
    @Test(arguments: [HTTPMethod.get, .delete])
    func anAnswerThatIsNoHTTPIsNoSuccess(method: HTTPMethod) async throws {
        let server = try LoopbackServer { _, connection in connection.send("nonsense\r\n\r\n") }
        let paperless = PaperlessClient(
            Upstream(configuration: configuration(server.url), transport: transport, logger: nil),
            token: "abc")
        let error = await #expect(throws: ApiError.self) {
            let answer = try await paperless.request(method, "/api/tags/")
            // As every route does that gives an answer of Paperless-ngx to the web client.
            if method == .get { _ = try answer.json() }
        }
        #expect(error?.status == 502)
    }

    @Test func aCrowdGetsThroughFewConnections() async throws {
        let open = Counter()
        let server = try LoopbackServer { _, connection in
            open.increase()
            Thread.sleep(forTimeInterval: 0.02)
            open.decrease()
            connection.send("HTTP/1.1 200 OK\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx")
        }
        let transport = transport
        let request = request(server)
        let count = try await withThrowingTaskGroup(of: Int.self) { group in
            for _ in 0..<60 {
                group.addTask { try await transport.send(request).body.collect().count }
            }
            return try await group.reduce(0, +)
        }
        #expect(count == 60)
        #if !canImport(FoundationNetworking)
            // The `URLSession` of Linux does not keep to `httpMaximumConnectionsPerHost`.
            #expect(open.highest <= Pool.maxConnections, "\(open.highest) at once")
        #endif
    }
}

#if !canImport(FoundationNetworking)
    /// The names of the protocols that a task has used. `@unchecked`: everything is touched inside of `lock`.
    private final class Metrics: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
        private let lock = NSLock()
        private var names: [String]?

        /// `nil` until the system has reported them.
        var protocols: [String]? { lock.withLock { names } }

        func urlSession(
            _ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics
        ) {
            lock.withLock { names = metrics.transactionMetrics.map { $0.networkProtocolName ?? "nil" } }
        }
    }
#endif

/// The heads of the requests that a server got. `@unchecked`: everything is touched inside of `lock`.
private final class Heads: @unchecked Sendable {
    private let lock = NSLock()
    private var heads: [String] = []

    func add(_ head: String) { lock.withLock { heads.append(head) } }
    var all: [String] { lock.withLock { heads } }
}

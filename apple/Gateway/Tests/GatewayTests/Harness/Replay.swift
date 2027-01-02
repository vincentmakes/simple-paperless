import Foundation

@testable import Gateway

/// Sends the requests of a case to the Swift gateway and says what it does differently.
struct Replay {
    /// Another gateway than the real one, for the tests of this harness.
    var makeGateway: @Sendable (Configuration, any UpstreamTransport, any SessionStore) -> Gateway = {
        Gateway(configuration: $0, transport: $1, sessions: $2)
    }

    /// One sentence for each difference. Stops after the first step that has any, since what follows
    /// depends on it.
    func run(_ recorded: Case) async -> [String] {
        let configurations: [Configuration]
        do {
            configurations = try recorded.gateways.map {
                try Contract.configuration(for: $0, paperlessURL: recorded.paperlessURL)
            }
        } catch {
            return ["\(error)"]
        }
        // A browser keeps its cookies, whichever gateway it talks to.
        var sessions: [Int: MemorySessionStore] = [:]
        for (number, step) in recorded.steps.enumerated() {
            guard configurations.indices.contains(step.gateway) else {
                return ["step \(number): there is no gateway \(step.gateway)"]
            }
            let store = sessions[step.client] ?? MemorySessionStore()
            sessions[step.client] = store
            let configuration = configurations[step.gateway]
            let stub = StubTransport(step.upstream, origin: Self.origin(of: configuration.paperlessURL))
            let problems = await run(step, makeGateway(configuration, stub, store), stub)
            if !problems.isEmpty {
                return problems.map { "step \(number), \(step.request.method) \(step.request.url): \($0)" }
            }
        }
        return []
    }

    private func run(_ step: Case.Step, _ gateway: Gateway, _ stub: StubTransport) async -> [String] {
        let data = step.request.body.data
        let request = GatewayRequest(
            method: step.request.method, target: step.request.url, headers: step.request.headers,
            body: data.isEmpty ? .none : .data(data))
        var problems: [String] = []
        do {
            let (status, headers, body) = try await Self.read(gateway.handle(request))
            problems = Comparison.response(
                status: status, headers: headers, body: body, recorded: step.response)
        } catch {
            problems = ["the body of the answer broke off: \(error)"]
        }
        // First what went upstream: a wrong answer is usually the consequence of it.
        return await stub.problems() + problems
    }

    /// In a function of its own, so that nothing holds the answer afterwards.
    private static func read(_ response: GatewayResponse) async throws -> (Int, HeaderList, Data) {
        switch response.body {
        case .data(let data): (response.status, response.headers, data)
        case .stream(let stream): (response.status, response.headers, try await stream.collect())
        }
    }

    /// `http://host:8000` of `http://host:8000/paperless`.
    static func origin(of url: String) -> String {
        let scheme = url.prefix { $0 != ":" }
        let host = url.dropFirst(scheme.count + 3).prefix { $0 != "/" && $0 != "?" }
        return "\(scheme)://\(host)"
    }
}

/// Paperless-ngx for one step: it knows the recorded requests and their answers, and nothing else.
actor StubTransport: UpstreamTransport {
    struct UnexpectedRequest: Error {}

    private let origin: String
    private var unused: [Case.Exchange]
    private var found: [String] = []
    private var open = 0

    init(_ exchanges: [Case.Exchange], origin: String) {
        unused = exchanges
        self.origin = origin
    }

    func send(_ request: UpstreamRequest) async throws -> UpstreamResponse {
        let address = request.url.absoluteString
        // Another origin stays written out, as it is in the recording.
        let url =
            address.hasPrefix(origin + "/") ? String(address.dropFirst(origin.count)) : address
        guard
            let index = unused.firstIndex(where: {
                $0.request.method == request.method && Comparison.sameURL($0.request.url, url)
            })
        else {
            let rest = unused.map { "\($0.request.method) \($0.request.url)" }
            found.append(
                "the gateway asked for \(request.method) \(url), which is not recorded. "
                    + "Recorded and not used: \(rest.isEmpty ? "nothing" : rest.joined(separator: ", "))")
            throw UnexpectedRequest()
        }
        let exchange = unused.remove(at: index)
        found += try Comparison.request(sent: request, recorded: exchange.request)
            .map { "upstream \(request.method) \(url): \($0)" }

        let failure = try exchange.error.map(failure)
        guard let response = exchange.response else { throw failure! }
        var headers = response.headers
        var data = response.body.data
        // The recording has the bytes as they were on the wire. To undo the encoding, and to take away the two headers
        // that are wrong afterwards, is what `UpstreamTransport` demands of every transport.
        if headers["content-encoding"] == "gzip" {
            data = try Gunzip.unpack(data)
            headers["content-encoding"] = nil
            headers["content-length"] = nil
        }
        return UpstreamResponse(
            status: response.status, headers: headers, body: stream(data, endingIn: failure))
    }

    /// What was wrong, and what is missing. To be asked once the gateway has answered.
    func problems() async -> [String] {
        // The release comes from another thread and is counted in a task.
        for _ in 0..<1000 where open > 0 { try? await Task.sleep(for: .milliseconds(1)) }
        return found
            + unused.map { "the gateway did not ask for \($0.request.method) \($0.request.url)" }
            + (open > 0 ? ["the gateway left \(open) answers of Paperless-ngx open"] : [])
    }

    /// In two chunks, so that nobody takes the first one for all of it.
    private func stream(_ data: Data, endingIn failure: UpstreamFailure?) -> BodyStream {
        open += 1
        let middle = data.startIndex + data.count / 2
        let chunks = Chunks([data[..<middle], data[middle...]].filter { !$0.isEmpty }, failure)
        return BodyStream(
            next: { try await chunks.next() }, release: { Task { await self.closed() } })
    }

    private func closed() { open -= 1 }

    private func failure(_ name: String) throws -> UpstreamFailure {
        switch name {
        case "ConnectError": return .unreachable
        case "ConnectTimeout", "ReadTimeout", "WriteTimeout", "PoolTimeout": return .timeout
        case "ReadError", "WriteError", "CloseError", "RemoteProtocolError": return .interrupted
        default:
            found.append("nothing here says which UpstreamFailure an httpx.\(name) is")
            throw UnexpectedRequest()
        }
    }

    private actor Chunks {
        private var chunks: ArraySlice<Data>
        private let failure: UpstreamFailure?

        init(_ chunks: [Data], _ failure: UpstreamFailure?) {
            self.chunks = chunks[...]
            self.failure = failure
        }

        func next() throws -> Data? {
            if let chunk = chunks.popFirst() { return chunk }
            if let failure { throw failure }
            return nil
        }
    }
}

import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct ServerProbeTests {
    private func ask(
        _ response: UpstreamResponse, at typed: String = "https://example.com/p"
    ) async throws -> ServerProbe.Answer {
        await ServerProbe { _, _, _ in response }.ask(try ServerAddress(typed: typed))
    }

    @Test func asksOnceAndWithoutAToken() async throws {
        let asked = Box<[(URL, HeaderList, Double)]>([])
        let probe = ServerProbe(timeout: 7) { url, headers, timeout in
            asked.update { $0.append((url, headers, timeout)) }
            return .json(#"{"detail": "Authentication credentials were not provided."}"#, status: 401)
        }
        #expect(await probe.ask(try ServerAddress(typed: "https://example.com/p/")) == .ok)
        let (url, headers, timeout) = try #require(asked.value.first)
        #expect(asked.value.count == 1)
        #expect(url.absoluteString == "https://example.com/p/api/ui_settings/")
        #expect(headers == ["Accept": "application/json; version=9"])
        #expect(timeout == 7)
    }

    @Test(arguments: [200, 204, 401, 403])
    func jsonIsPaperless(status: Int) async throws {
        #expect(try await ask(.json("{}", status: status)) == .ok)
    }

    @Test(arguments: [400, 404, 406, 500, 502])
    func otherStatusesAreNot(status: Int) async throws {
        #expect(try await ask(.json("{}", status: status)) == .notPaperless)
    }

    @Test(arguments: [
        ("text/html", "<html>"), ("text/html", "{}"), ("application/json", "<html>"),
        ("application/json", ""), ("application/json", "[]"),
    ])
    func otherBodiesAreNot(type: String, text: String) async throws {
        let response = UpstreamResponse.json(text, status: 200, headers: ["Content-Type": type])
        #expect(try await ask(response) == .notPaperless)
    }

    /// As the transport hands it over where Apple's `URLSession` takes the header for a question for a password.
    @Test(arguments: ["Basic realm=\"api\"", "Token"])
    func aQuestionForAPasswordNeedsNoBody(challenge: String) async throws {
        let headers: HeaderList = ["WWW-Authenticate": challenge]
        #expect(try await ask(.json("", status: 401, headers: headers)) == .ok)
    }

    @Test(arguments: [
        // Without the question, nothing has taken the body away.
        (401, "application/json", nil, ""),
        // The sign-in of a proxy or a router.
        (401, "text/html", "Basic realm=\"router\"", ""), (401, "", "Basic realm=\"router\"", ""),
        // A body that is there has to be the right one.
        (401, "application/json", "Token", "[]"), (401, "application/json", "Token", "<html>"),
        // Only a 401 loses its body.
        (200, "application/json", "Token", ""), (403, "application/json", "Token", ""),
    ] as [(Int, String, String?, String)])
    func otherQuestionsForAPasswordAreNot(
        status: Int, type: String, challenge: String?, text: String
    ) async throws {
        var headers: HeaderList = ["Content-Type": type]
        headers["WWW-Authenticate"] = challenge
        #expect(try await ask(.json(text, status: status, headers: headers)) == .notPaperless)
    }

    @Test func anEndlessBodyIsNotReadToItsEnd() async throws {
        let released = Box(0)
        let endless = BodyStream(
            next: { Data(count: 64 * 1024) }, release: { released.update { $0 += 1 } })
        let response = UpstreamResponse(
            status: 200, headers: ["Content-Type": "application/json"], body: endless)
        #expect(try await ask(response) == .notPaperless)
        #expect(released.value == 1)
    }

    @Test(arguments: [
        // http to https, with the prefix.
        ("http://nas", "https://nas/api/ui_settings/", "https://nas"),
        ("http://nas/p", "https://nas/p/api/ui_settings/", "https://nas/p"),
        // To the real name of the server.
        ("https://example.com", "https://www.example.com/api/ui_settings/", "https://www.example.com"),
        // To the start page of the same server.
        ("http://nas", "https://nas/", "https://nas"),
    ])
    func anotherAddressOfTheServerIsOffered(typed: String, location: String, offer: String) async throws {
        let response = UpstreamResponse.json("", status: 301, headers: ["Location": location])
        #expect(
            try await ask(response, at: typed) == .redirects(to: try ServerAddress(typed: offer)))
    }

    @Test(arguments: [
        nil, "", "/login", "https://auth.example.org/?rd=https://example.com/", "mailto:a@b",
        // Back to where it came from, and to an address that would be refused if it was typed.
        "https://example.com/p/api/ui_settings/", "http://www.example.com/api/ui_settings/",
        "https://user:secret@example.com/api/ui_settings/",
    ])
    func anAddressThatIsNoServerIsNotOffered(location: String?) async throws {
        let headers = location.map { HeaderList([.init("Location", $0)]) } ?? [:]
        #expect(
            try await ask(.json("", status: 302, headers: headers)) == .redirects(to: nil))
    }

    @Test(arguments: [
        (UpstreamFailure.timeout, ServerProbe.Answer.timeout),
        (.unreachable, .unreachable), (.interrupted, .unreachable),
    ])
    func noAnswer(failure: UpstreamFailure, expected: ServerProbe.Answer) async throws {
        let probe = ServerProbe { _, _, _ in throw failure }
        #expect(await probe.ask(try ServerAddress(typed: "nas")) == expected)
    }

    @Test func anAnswerThatBreaksOff() async throws {
        let body = BodyStream(next: { throw UpstreamFailure.interrupted })
        let response = UpstreamResponse(
            status: 200, headers: ["Content-Type": "application/json"], body: body)
        #expect(try await ask(response) == .unreachable)
    }
}

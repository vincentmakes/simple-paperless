import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct ShellRouterTests {
    private let folder = Folder()
    private let inbox: Inbox
    private let outbox: Outbox
    private let router: ShellRouter

    init() {
        folder.write("<html>app</html>", to: "web/index.html")
        inbox = Inbox(directory: folder.url.appendingPathComponent("inbox"))
        outbox = Outbox(directory: folder.url.appendingPathComponent("outbox"))
        router = ShellRouter(
            files: StaticFiles(root: folder.url.appendingPathComponent("web")), inbox: inbox,
            outbox: outbox)
    }

    private func gateway(
        _ sessions: any SessionStore = MemorySessionStore(),
        _ answer: @escaping @Sendable (UpstreamRequest) async throws -> UpstreamResponse = { _ in
            .json(#"{"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}"#)
        }
    ) throws -> Gateway {
        Gateway(
            configuration: try Configuration(paperlessURL: "http://nas:8000", appVersion: "1.2.3"),
            transport: StubTransport(answer: answer), sessions: sessions)
    }

    private func get(_ path: String, method: String = "GET") async -> ShellResponse {
        await router.respond(to: ShellRequest(method: method, url: appURL(path)))
    }

    @Test(arguments: [
        "https://simple-paperless/", "app://other/", "app://simple-paperless:80/",
        "app://user@simple-paperless/", "file:///etc/passwd", "app:simple-paperless",
    ])
    func anotherOriginIsRefused(url: String) async {
        let response = await router.respond(to: ShellRequest(url: URL(string: url)!))
        #expect(response.status == 403)
    }

    @Test(arguments: ["", "/", "/documents/41?x=1", "/apiary", "/shelly", "/login#x"])
    func pagesComeFromTheFiles(path: String) async throws {
        #expect(try await get(path).text() == "<html>app</html>")
    }

    /// The shape that `frontend/src/api/client.ts` reads. Without it the client would show a broken server and not
    /// its sign-in page.
    @Test func withoutAServerNobodyIsSignedIn() async throws {
        for path in ["/api/v1/bootstrap", "/api/v1/auth/sso", "/api/v1/documents?page=1"] {
            let response = await get(path)
            #expect(response.status == 401)
            #expect(response.headers["Content-Type"] == "application/json")
            #expect(response.headers["Cache-Control"] == "no-store")
            let body = try JSONSerialization.jsonObject(with: Data(try await response.text().utf8))
            let detail = try #require((body as? [String: Any])?["detail"] as? [String: String])
            #expect(detail["code"] == "not_authenticated" && detail["message"]?.isEmpty == false)
        }
        #expect(await get("/api/unknown").status == 404)
        #expect(await get("/api").status == 404)
    }

    @Test func theApiComesFromTheGateway() async throws {
        router.use(try gateway())
        let health = await get("/api/v1/health")
        #expect(try await health.text().contains("1.2.3"))
        #expect(await get("/%61pi/v1/health").status == 200)
        #expect(await get("/api/v1/bootstrap").status == 401)
        #expect(await get("/api/v1/nothing").status == 404)
        router.use(nil)
        #expect(await get("/api/v1/health").status == 401)
    }

    @Test func everythingOfARequestReachesTheGateway() async throws {
        let sessions = MemorySessionStore()
        let tokens = Box<[String?]>([])
        router.use(
            try gateway(sessions) { request in
                tokens.update { $0.append(request.headers["Authorization"]) }
                return .json(#"{"user": {"id": 1, "username": "x"}, "settings": {}, "permissions": []}"#)
            })
        let token = String(repeating: "a", count: 40)
        let body = RequestBody.data(Data(#"{"token": "\#(token)"}"#.utf8))
        var request = ShellRequest(
            method: "POST", url: appURL("/api/v1/auth/login"),
            headers: ["Content-Type": "application/json"], body: body)
        #expect(await router.respond(to: request).status == 403)
        request.headers["X-Requested-With"] = "SimplePaperless"
        #expect(await router.respond(to: request).status == 200)
        #expect(sessions.load()?.token == token)
        #expect(tokens.value == ["Token \(token)"])
    }

    @Test func aScanIsServedOnce() async throws {
        let file = try await inbox.add(
            fileAt: folder.write("%PDF", to: "scan"), name: "Scan.pdf", type: "application/pdf")
        let path = "/shell/inbox/\(file.id)"
        #expect(await get(path, method: "POST").status == 405)
        let response = await get(path)
        #expect(response.status == 200)
        #expect(response.headers["Content-Type"] == "application/pdf")
        #expect(response.headers["Content-Length"] == "4")
        #expect(response.headers["Content-Security-Policy"] == "sandbox")
        #expect(response.headers["X-Content-Type-Options"] == "nosniff")
        #expect(try await response.text() == "%PDF")
        #expect(await get(path).status == 404)
    }

    @Test(arguments: ["/shell", "/shell/", "/shell/inbox", "/shell/inbox/", "/shell/other", "/%73hell/x"])
    func theRestOfTheShellIsNotThere(path: String) async {
        #expect(await get(path).status == 404)
    }

    @Test func headersForWebKitHaveEveryNameOnce() {
        let response = ShellResponse(
            status: 200,
            headers: HeaderList([.init("Vary", "Cookie"), .init("A", "1"), .init("vary", "Accept")]))
        #expect(response.headerFields == ["Vary": "Cookie, Accept", "A": "1"])
    }
}

import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct ServerSessionsTests {
    private let store = MemorySessionStore()
    private let changes = Box(0)

    private func sessions(_ store: (any SessionStore)? = nil) -> ServerSessions {
        let changes = changes
        return ServerSessions(store ?? self.store) { changes.update { $0 += 1 } }
    }

    private let session = Session(token: "t", username: "demo")

    @Test func everyChangeIsReported() throws {
        let sessions = sessions()
        try sessions.save(session)
        #expect(try sessions.load() == session)
        #expect(changes.value == 1)
        try sessions.clear()
        #expect(store.load() == nil)
        #expect(changes.value == 2)
    }

    /// A sign-in at the old server that ends after the change must not leave its token for the new one.
    @Test func aRetiredStoreTakesNothingAnyMore() throws {
        store.save(session)
        let old = sessions()
        try old.retire()
        #expect(store.load() == nil)
        #expect(throws: ServerSessions.Retired.self) { try old.save(session) }
        #expect(store.load() == nil)

        let new = Session(token: "new", username: "demo")
        store.save(new)
        #expect(try old.load() == nil)
        try old.clear()
        #expect(store.load() == new)
    }

    private struct Locked: SessionStore {
        struct Failure: Error {}
        func load() throws -> Session? { throw Failure() }
        func save(_ session: Session) throws { throw Failure() }
        func clear() throws { throw Failure() }
    }

    @Test func aStoreThatFailsIsNotAnEmptyOne() {
        let sessions = sessions(Locked())
        #expect(throws: Locked.Failure.self) { try sessions.load() }
        #expect(throws: Locked.Failure.self) { try sessions.retire() }
        #expect(throws: Locked.Failure.self) { try sessions.load() }
        #expect(changes.value == 0)
    }
}

@Suite struct ScanNameTests {
    @Test func aFixedFormat() throws {
        let zone = try #require(TimeZone(secondsFromGMT: 3600))
        #expect(
            ScanName.make(at: Date(timeIntervalSince1970: 1_773_061_500), in: zone)
                == "Scan 2026-03-09 14.05.pdf")
    }
}

@Suite struct LogLineTests {
    @Test func itSaysWhatTheEventHas() {
        #expect(
            GatewayLogEvent.paperlessFailed(method: "GET", path: "/api/tags/", status: 500).line
                == "GET /api/tags/: 500")
        #expect(
            GatewayLogEvent.paperlessDidNotAnswer(method: "GET", path: "/p", errorType: "T").line
                == "GET /p: no answer (T)")
        #expect(
            GatewayLogEvent.internalError(method: "GET", path: "/p", errorType: "T").line
                == "GET /p: internal error (T)")
        #expect(GatewayLogEvent.unreadableAnswer(errorType: "T").line.hasSuffix("(T)"))
    }
}

import Foundation
import Testing

@testable import Shell

@Suite struct ShellMessagesTests {
    /// As WebKit does it: through Foundation's own types.
    private func message(_ json: String) throws -> ShellMessage? {
        ShellMessage(
            try JSONSerialization.jsonObject(with: Data(json.utf8), options: .fragmentsAllowed))
    }

    @Test func theTwoMessages() throws {
        #expect(try message(#"{"type": "capabilities"}"#) == .capabilities)
        #expect(try message(#"{"type": "scan"}"#) == .scan)
    }

    @Test(arguments: [
        "null", "7", #""scan""#, "[]", "{}", #"["scan"]"#, #"{"type": 7}"#, #"{"type": null}"#,
        #"{"type": "Scan"}"#, #"{"type": "server"}"#, #"{"type": "scan", "server": "https://x"}"#,
        #"{"kind": "scan"}"#,
    ])
    func everythingElseIsNone(json: String) throws {
        #expect(try message(json) == nil)
    }

    private func json(_ reply: ShellReply) throws -> String {
        String(
            decoding: try JSONSerialization.data(withJSONObject: reply.value, options: .sortedKeys),
            as: UTF8.self)
    }

    /// What `readScan` and `learnCapabilities` in `frontend/src/lib/nativeShell.ts` accept.
    @Test func theReplies() throws {
        #expect(try json(.capabilities(scan: true)) == #"{"scan":true}"#)
        #expect(try json(.capabilities(scan: false)) == #"{"scan":false}"#)
        #expect(try json(.scanned(nil)) == #"{"file":null}"#)
        let file = InboxFile(id: "a-1_", name: "Scan.pdf", type: "application/pdf", size: 4)
        #expect(
            try json(.scanned(file))
                == #"{"file":{"id":"a-1_","name":"Scan.pdf","size":4,"type":"application\/pdf"}}"#)
    }

    @Test func theNameIsTheOneOfThePage() throws {
        let source = try String(
            contentsOf: repository.appendingPathComponent("frontend/src/lib/nativeShell.ts"), encoding: .utf8)
        #expect(source.contains("messageHandlers?.\(ShellMessage.handlerName);"))
        #expect(source.contains("fetch(`/shell/inbox/${scan.id}`"))
        #expect(source.contains("STAGED_BODY_HEADER = \"\(Outbox.header)\";"))
        #expect(source.contains("OUTBOX = \"\(Outbox.path)\";"))
    }
}

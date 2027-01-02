import Foundation
import Testing

@testable import Gateway

/// What the recorded cases cannot show of the saved views: they compare objects whatever the order of their
/// keys is, and the settings of somebody else go back as they came.
@Suite struct SavedViewTests {
    private let log = LogBook()

    private func gateway(_ paperless: FakePaperless) -> Gateway {
        Gateway(
            configuration: configuration(), transport: paperless,
            sessions: MemorySessionStore(Session(token: "secret-token", username: "x")), logger: log)
    }

    private func put(_ target: String, _ body: String) -> GatewayRequest {
        var request = post(target, body)
        request.method = "PUT"
        return request
    }

    /// The list of views and the settings in one answer, since the fake has the same for every request.
    private func answer(settings: String) -> String {
        #"{"results":[{"id":3,"name":"a","filter_rules":[]}],"next":null,"settings":\#(settings)}"#
    }

    /// Order, kinds of numbers and kinds of é. The key that is ours is in the middle and stays there.
    private let before =
        #"{"z":1,"a":1.0,"big":123456789012345678901234567890,"n":null,"e\#u{301}":"\#u{e9}","#
    private let after = #","\#u{e9}":"e\#u{301}","list":[1,1.5,"x",{"b":[],"a":{}}],"zero":0,"no":false}"#

    private func stored(_ paperless: FakePaperless) async throws -> String {
        let last = try #require(await paperless.requests.last)
        #expect(last.method == "POST" && last.url.path.hasSuffix("/api/ui_settings"))
        return String(decoding: try last.body.read(), as: UTF8.self)
    }

    @Test func theSettingsGoBackByteByByte() async throws {
        let ours =
            #""simple_paperless":{"views":{"9":{"x":1.0},"1":{}},"other":{"z":1,"a":2},"default_view":3}"#
        let paperless = FakePaperless(.text(200, answer(settings: before + ours + after)))
        let look =
            #"{"group_by":null,"storage_path_folders":true,"nested_tags":false,"#
            + #""column_order":["title"],"hidden_columns":[]}"#

        let response = await gateway(paperless).handle(put("/api/v1/saved-views/3/display", look))
        #expect(response.status == 200 && response.data == Data(look.utf8))
        #expect(
            try await stored(paperless) == #"{"settings":"# + before
                + #""simple_paperless":{"views":{"9":{"x":1.0},"3":\#(look)},"#
                + #""other":{"z":1,"a":2},"default_view":3}"# + after + "}")

        let cleared = await gateway(paperless).handle(
            put("/api/v1/saved-views/default", #"{"view":null}"#))
        #expect(cleared.status == 200 && cleared.json == ["view": .null])
        #expect(
            try await stored(paperless) == #"{"settings":"# + before
                + #""simple_paperless":{"views":{"9":{"x":1.0},"1":{}},"other":{"z":1,"a":2}}"# + after
                + "}")
    }

    @Test func settingsThatCannotBeKeptAreNotWritten() async {
        // Half a surrogate pair and a number without an end: to replace them would change somebody's settings.
        for value in [#""\ud800""#, "1e999"] {
            let paperless = FakePaperless(.text(200, answer(settings: #"{"x":\#(value)}"#)))
            let response = await gateway(paperless).handle(
                put("/api/v1/saved-views/default", #"{"view":null}"#))
            #expect(response.outcome == "502 paperless_error")
            #expect(await paperless.requests.map(\.method) == ["GET"])
        }
    }

    /// `test_the_list_may_be_refused`, whose recording depends on when Python begins the second request.
    @Test func aRefusedListIsAnError() async {
        let paperless = FakePaperless(.text(403, "Insufficient permissions"))
        let response = await gateway(paperless).handle(get("/api/v1/saved-views"))
        #expect(response.outcome == "403 permission_denied")
        #expect(
            response.message == "You do not have permission to do this.")
        #expect(await paperless.requests.allSatisfy { $0.method == "GET" })
    }

    @Test func defaultIsNoID() async {
        let paperless = FakePaperless(.text(200, "{}"))
        for method in ["PATCH", "DELETE"] {
            var request = post("/api/v1/saved-views/default", #"{"name":"x"}"#)
            request.method = method
            let response = await gateway(paperless).handle(request)
            #expect(response.outcome == "422 invalid_request" && response.message.hasPrefix("item_id: "))
        }
        #expect(await paperless.requests.isEmpty)
    }

    /// `test_a_refused_look_is_not_repeated_nor_logged`
    @Test func theSettingsAreNeverLogged() async {
        let paperless = FakePaperless(.text(200, answer(settings: #"["secret-theme"]"#)))
        let response = await gateway(paperless).handle(
            put("/api/v1/saved-views/default", #"{"view":3}"#))
        #expect(response.outcome == "502 paperless_error")
        #expect(!String(decoding: response.data, as: UTF8.self).contains("secret"))
        #expect(!"\(log.events)".contains("secret"))
    }
}

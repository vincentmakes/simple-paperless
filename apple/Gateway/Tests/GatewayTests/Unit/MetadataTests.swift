import Foundation
import Testing

@testable import Gateway

/// The cases of `backend/tests/services/test_mappers.py` about tags, correspondents, document types and storage
/// paths, and what the recorded cases do not reach.
@Suite struct MetadataTests {
    // ── Mappers ──────────────────────────────────────────────────────────────

    private func item(_ extra: JSONObject) -> JSONValue {
        var raw: JSONObject = ["id": 1, "name": "x"]
        for (key, value) in extra { raw[key] = value }
        return .object(raw)
    }

    @Test func correspondentDateFromATimestamp() throws {
        let result = try MetadataMappers.correspondent(
            item(["last_correspondence": "2026-03-04T00:00:00Z"]))
        #expect(result.lastCorrespondence == Day(year: 2026, month: 3, day: 4))
        #expect(result.documentCount == 0)
    }

    @Test func aDateThatIsNone() throws {
        for nothing: JSONValue in [.null, "", 5] {
            let result = try MetadataMappers.correspondent(item(["last_correspondence": nothing]))
            #expect(result.json["last_correspondence"] == .null)
        }
        for bad: JSONValue in ["garbage", "2026-13-01"] {
            #expect(throws: ValidationFailure.self) {
                try MetadataMappers.correspondent(item(["last_correspondence": bad]))
            }
        }
    }

    @Test(
        arguments: [
            ("#1F3a5f", true), ("#abc", true), ("red", false), ("#12345", false), ("", false), (.null, false),
            (7, false), ("#1f3a5f\n", false), ("url(https://evil.example/x)", false),
        ] as [(JSONValue, Bool)])
    func onlyHexColoursPass(sent: JSONValue, passes: Bool) throws {
        let tag = try MetadataMappers.tag(item(["color": sent, "text_color": sent]))
        #expect(tag.json["color"] == (passes ? sent : "#a6cee3"))
        #expect(tag.json["text_color"] == (passes ? sent : "#000000"))
    }

    @Test func storagePathDropsWhatTheContractDoesNotName() throws {
        let raw: JSONValue = [
            "id": 1, "slug": "bank", "name": "Bank", "path": "bank/{{ title }}", "match": "x",
            "matching_algorithm": 6, "is_insensitive": true, "document_count": 4, "owner": 1,
            "user_can_change": false, "something_new": [:],
        ]
        #expect(
            try MetadataMappers.storagePath(raw).json == [
                "id": 1, "name": "Bank", "path": "bank/{{ title }}", "document_count": 4,
                "user_can_change": false,
            ])
    }

    @Test(arguments: [[:], ["path": .null, "document_count": .null]] as [JSONObject])
    func storagePathWithMissingOrNullFields(extra: JSONObject) throws {
        let path = try MetadataMappers.storagePath(item(extra))
        #expect(path.path == "" && path.documentCount == 0 && path.userCanChange)
    }

    @Test(
        arguments: [
            ([:], .null), (["parent": .null, "children": []], .null),
            (["parent": 7, "children": [["id": 3, "name": "z", "parent": 1, "children": []]]], 7),
        ] as [(JSONObject, JSONValue)])
    func tagParent(extra: JSONObject, parent: JSONValue) throws {
        let tag = try MetadataMappers.tag(item(extra)).json
        #expect(tag["parent"] == parent)
        #expect(tag["children"] == nil)
    }

    /// As Python reads the same objects.
    @Test func whatCannotBeReadIsAnError() throws {
        for extra: JSONObject in [
            ["name": .null], ["id": "x"], ["user_can_change": .null], ["document_count": "many"], ["path": 5],
        ] {
            #expect(throws: ValidationFailure.self) { try MetadataMappers.storagePath(item(extra)) }
        }
        #expect(throws: ValidationFailure.self) { try MetadataMappers.documentType(["id": 1]) }
        #expect(throws: ValidationFailure.self) { try MetadataMappers.documentType("x") }
        #expect(try MetadataMappers.documentType(item(["document_count": "3"])).documentCount == 3)
    }

    // ── The order of a list ──────────────────────────────────────────────────

    /// The results are those of `casefold`.
    @Test(arguments: [
        ("Straße", "strasse"), ("STRAẞE", "strasse"), ("ΣΊΣΥΦΟΣ", "σίσυφοσ"), ("ς", "σ"),
        ("ı", "ı"), ("ﬁ", "fi"), ("\u{AB70}", "\u{13A0}"), ("É 1", "é 1"),
    ])
    func caseFolding(text: String, folded: String) {
        #expect(text.caseFolded().unicodeScalars.elementsEqual(folded.unicodeScalars))
    }

    private func names(of collection: Collection<DocumentType>, _ sent: [JSONValue]) async throws -> [Int] {
        let paperless = FakePaperless(.json(200, ["next": .null, "results": .array(sent)]))
        let upstream = Upstream(configuration: configuration(), transport: paperless, logger: nil)
        return try await PaperlessClient(upstream, token: "t").listItems(collection).map(\.id)
    }

    @Test func aListIsSortedByNameAndThenById() async throws {
        let sent: [JSONValue] = [
            ["id": 1, "name": "zebra"], ["id": 2, "name": "Étude"], ["id": 4, "name": "apple"],
            ["id": 3, "name": "Apple"], ["id": 5, "name": "E\u{301}tude"], ["id": 6, "name": "Banana"],
        ]
        // By code points: the decomposed É is an `e`, the composed one comes after `z`.
        #expect(try await names(of: .documentTypes, sent) == [3, 4, 6, 5, 1, 2])

        var unsorted = Collection.documentTypes
        unsorted.sortByName = false
        #expect(try await names(of: unsorted, sent) == [1, 2, 4, 3, 5, 6])
    }

    // ── Bodies ───────────────────────────────────────────────────────────────

    @Test func whatGoesUpstreamIsWhatWasSent() throws {
        func values<Body: ItemValues>(_: Body.Type, _ sent: JSONValue) throws -> JSONObject {
            try Rule<Body>.model.read(sent).values
        }
        #expect(try values(TagPatch.self, [:]).isEmpty)
        #expect(try values(NamePatch.self, [:]).isEmpty)
        #expect(try values(StoragePathPatch.self, [:]).isEmpty)
        #expect(try values(TagPatch.self, ["parent": .null]) == ["parent": .null])
        #expect(
            try values(TagCreate.self, ["name": " a ", "parent": .null]) == ["name": "a", "parent": .null])
        #expect(
            try values(TagCreate.self, ["parent": "3", "is_inbox_tag": "yes", "name": "a"])
                == ["name": "a", "is_inbox_tag": true, "parent": 3])
        #expect(throws: ValidationFailure.self) { try values(TagPatch.self, ["is_inbox_tag": .null]) }
    }

    @Test func anIdThatIsNoneStopsARequest() async {
        let paperless = FakePaperless(.json(200, [:]))
        let gateway = Gateway(
            configuration: configuration(), transport: paperless,
            sessions: MemorySessionStore(Session(token: "t", username: "x")))
        for path in ["tags", "correspondents", "document-types", "storage-paths"] {
            for id in ["0", "x", "2147483648", "1%2F2"] {
                for method in ["PATCH", "DELETE"] {
                    let request = GatewayRequest(
                        method: method, target: "/api/v1/\(path)/\(id)", headers: app,
                        body: .data(Data("{}".utf8)))
                    let expected = id == "1%2F2" ? "404 not_found" : "422 invalid_request"
                    #expect(await gateway.handle(request).outcome == expected, "\(method) \(path) \(id)")
                }
            }
        }
        #expect(await paperless.requests.isEmpty)
    }
}

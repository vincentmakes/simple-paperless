import Foundation
import Testing

@testable import Gateway

/// The cases of `backend/tests/services/test_mappers.py` about documents, and what no recorded case reaches.
@Suite struct DocumentTests {
    private let document: JSONObject = [
        "id": 5, "title": "Bill", "correspondent": .null, "document_type": 2, "tags": [1],
        "created": "2026-03-04", "added": "2026-03-06T09:12:44+00:00",
        "modified": "2026-03-06T09:13:02+00:00", "archive_serial_number": .null,
        "original_file_name": "scan.pdf", "page_count": 2, "mime_type": "application/pdf",
        "user_can_change": false, "__search_hit__": ["score": 1],
    ]

    private func with(_ changes: JSONObject) -> JSONValue {
        var result = document
        for (key, value) in changes { result[key] = value }
        return .object(result)
    }

    private func row(_ changes: JSONObject = [:]) throws -> JSONValue {
        try DocumentMappers.row(with(changes))
    }

    // ── Rows ─────────────────────────────────────────────────────────────────

    @Test func aRowDropsWhatTheContractDoesNotName() throws {
        #expect(
            try row() == [
                "id": 5, "title": "Bill", "correspondent": .null, "document_type": 2, "storage_path": .null,
                "tags": [1], "created": "2026-03-04", "added": "2026-03-06T09:12:44Z",
                "modified": "2026-03-06T09:13:02Z", "archive_serial_number": .null,
                "original_file_name": "scan.pdf", "archived_file_name": .null, "page_count": 2,
                "mime_type": "application/pdf", "file_version": .null, "owner": .null,
                "user_can_change": false,
            ])
    }

    @Test func storagePathAndArchivedFileOfARow() throws {
        let row = try row(["storage_path": 9, "archived_file_name": "a.pdf"])
        #expect(row["storage_path"] == 9 && row["archived_file_name"] == "a.pdf")
    }

    @Test(arguments: ["2026-03-04", "2026-03-04T00:00:00+01:00", "2026-03-04T23:59:59Z"])
    func createdIsCutToTheDate(created: String) throws {
        #expect(try row(["created": .string(created)])["created"] == "2026-03-04")
    }

    @Test func fieldsAnOlderServerDoesNotSend() throws {
        var old = document
        for name in ["page_count", "mime_type", "user_can_change"] { old[name] = nil }
        let row = try DocumentMappers.row(.object(old))
        #expect(row["page_count"] == .null && row["mime_type"] == .null)
        #expect(row["user_can_change"] == true)
    }

    @Test func emptyOrMissing() throws {
        let row = try row(["title": .null, "tags": .null, "created": "", "added": .null])
        #expect(row["title"] == "" && row["tags"] == [] && row["created"] == .null && row["added"] == .null)
    }

    @Test func aRowThatCannotBeRead() {
        let bad: [JSONObject] = [
            ["id": .null], ["id": "x"], ["title": 3], ["tags": ["x"]], ["tags": 3], ["created": "4.3.2026"],
            ["added": "yesterday"], ["user_can_change": .null], ["owner": "demo"], ["mime_type": 1],
        ]
        for changes in bad {
            #expect(throws: ValidationFailure.self, "\(changes)") { try row(changes) }
        }
        #expect(throws: ValidationFailure.self) { try DocumentMappers.row([]) }
    }

    @Test func theFileIsThatOfTheNewestVersion() throws {
        let cases: [(JSONValue, JSONValue)] = [
            ([["id": 9, "is_root": false], ["id": 7], ["id": 5, "is_root": true]], 9),
            ([["id": 5, "is_root": true]], 5),
            (.null, .null), ([], .null), ([:], .null), (["9"], .null), ([[:]], .null), ([["id": "9"]], .null),
            ([["id": true]], .null),
        ]
        for (versions, expected) in cases {
            #expect(try row(["versions": versions])["file_version"] == expected, "\(versions)")
        }
    }

    @Test func aNotesAuthorIsANameOrNothing() throws {
        let users: [JSONValue] = [
            ["id": 3, "username": "alex", "first_name": "", "last_name": ""], .null, 3,
        ]
        let notes = users.map { user -> JSONValue in
            ["id": 1, "note": "Hi", "created": "2026-03-04T10:00:00Z", "user": user]
        }
        let detail = try DocumentMappers.detail(with(["notes": .array(notes)]))
        #expect(detail["notes"]?.array?.map { $0["user"] } == ["alex", .null, .null])
        #expect(detail["content"] == "")
    }

    // ── Counts ───────────────────────────────────────────────────────────────

    @Test func countsLeaveOutWhatCannotBeRead() throws {
        let raw: JSONValue = [
            "selected_tags": [
                ["id": 1, "document_count": 3, "new": "field"], ["id": 2, "document_count": 0], ["id": 3],
                ["id": 4, "document_count": .null], ["id": "5", "document_count": 1],
                ["id": 6, "document_count": true], ["id": 7, "document_count": -1], ["document_count": 1],
                .null, 8,
            ],
            "selected_correspondents": [],
            "selected_document_types": [["id": 9, "document_count": 1]],
            "selected_storage_paths": [],
            "selected_custom_fields": [["id": 1, "document_count": 1]],
        ]
        #expect(
            try DocumentMappers.counts(raw) == [
                "tags": ["1": 3, "2": 0], "correspondents": [:], "document_types": ["9": 1],
                "storage_paths": [:],
            ])
    }

    @Test func countsThatAreNoListAreAnError() throws {
        var raw: JSONObject = [
            "selected_tags": [], "selected_correspondents": [], "selected_document_types": [],
            "selected_storage_paths": [],
        ]
        #expect(try DocumentMappers.counts(.object(raw))["tags"] == [:])
        for entries: JSONValue? in [nil, .null, 3, "abc", ["1": 3], [:]] {
            raw["selected_tags"] = entries
            #expect(throws: ValidationFailure.self) { try DocumentMappers.counts(.object(raw)) }
        }
    }

    // ── Rules ────────────────────────────────────────────────────────────────

    /// The table is what Pydantic 2.14 makes of the same texts.
    @Test func timestamps() {
        let good = [
            "": "", "Z": "Z", "z": "Z", "+00:00": "Z", "-00:00": "Z", "+01:00": "+01:00", "-0530": "-05:30",
            "\u{2212}01:00": "-01:00", "+23:59": "+23:59", ".1": ".100000", ".100Z": ".100000Z",
            ".1234567Z": ".123456Z", ".000000Z": "Z", ",5": ".500000", ".12345678901+02:00": ".123456+02:00",
        ]
        for (end, expected) in good {
            #expect(Timestamp("2026-03-06T09:12:44" + end)?.description == "2026-03-06T09:12:44" + expected)
        }
        #expect(Timestamp("2026-03-06 09:12")?.description == "2026-03-06T09:12:00")
        #expect(Timestamp("2026-03-06t09:12z")?.description == "2026-03-06T09:12:00Z")
        #expect(Timestamp("2026-03-06")?.description == "2026-03-06T00:00:00")
        let bad = [
            "", "x", "2026-3-6", "2026-03-06T09", "2026-03-06T0912", " 2026-03-06T09:12:44",
            "2026-03-06T09:12:44 ", "2026-03-06T09:12:44+01", "2026-03-06T09:12:44.",
            "2026-03-06T09:12:44+24:00", "2026-03-06T09:12:44+01:60", "2026-03-06T09:12:44 Z",
            "2026-03-06T09:12:44Zx", "2026-03-06T09:12:44+01:00:00", "2026-03-06T24:00:00",
            "2026-03-06T23:60:00", "2026-03-06T23:59:60", "2026-02-30T00:00:00", "0000-01-01T00:00:00",
        ]
        for text in bad { #expect(Timestamp(text) == nil, "\(text)") }
    }

    // ── Routes ───────────────────────────────────────────────────────────────

    private func answer(
        _ request: GatewayRequest, _ paperless: FakePaperless
    ) async -> GatewayResponse {
        await Gateway(
            configuration: configuration(), transport: paperless,
            sessions: MemorySessionStore(Session(token: "secret-token", username: "x")), logger: LogBook(),
            router: Router(Router.routes)
        ).handle(request)
    }

    @Test(arguments: [
        ("ordering=&page=1", "422 invalid_request"), ("tags_all=", "422 invalid_request"),
        ("query=%1C%1F", "200 -"), ("page=x&page=1", "200 -"),
    ])
    func emptyAndRepeatedParameters(query: String, expected: String) async {
        let paperless = FakePaperless(.json(200, ["count": 0, "next": .null, "results": []]))
        let response = await answer(get("/api/v1/documents?\(query)"), paperless)
        #expect(response.outcome == expected)
        let sent = await paperless.requests.first?.url.absoluteString ?? ""
        #expect(!sent.contains("query="))
    }

    @Test func theFirstMistakeIsReported() async {
        let paperless = FakePaperless(.json(200, [:]))
        let response = await answer(get("/api/v1/documents?inbox=x&page=0"), paperless)
        #expect(response.message == "page: Input should be greater than or equal to 1")
        #expect(await paperless.requests.isEmpty)
    }

    /// As Python's `UUID()` reads them; see `_task_id`.
    @Test(arguments: [
        ("0F8FAD5B-D9CB-469F-A165-70867728950E", "200 -"), ("0f8fad5bd9cb469fa16570867728950e", "200 -"),
        ("{urn:uuid:0f8fad5b-d9cb-469f-a165-70867728950e}", "200 -"), ("0f8fad5b", "502 paperless_error"),
        ("xf8fad5b-d9cb-469f-a165-70867728950e", "502 paperless_error"),
    ])
    func idsOfTasks(id: String, expected: String) async {
        let paperless = FakePaperless(.json(200, ["task_id": .string(id)]))
        let body = #"{"documents":[1],"action":"delete"}"#
        let response = await answer(post("/api/v1/documents/bulk-edit", body), paperless)
        #expect(response.outcome == expected)
        if response.status == 200 {
            #expect(response.json["task_id"] == "0f8fad5b-d9cb-469f-a165-70867728950e")
        }
    }
}

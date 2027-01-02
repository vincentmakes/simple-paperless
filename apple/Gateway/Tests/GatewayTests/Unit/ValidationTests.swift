import Foundation
import Testing

@testable import Gateway

/// The tables are what Pydantic 2.14 does with the same values.
@Suite struct ValidationTests {
    private func read<Value>(_ rule: Rule<Value>, _ json: JSONValue) -> Value? { try? rule.read(json) }

    private func failure<Value>(_ rule: Rule<Value>, _ json: JSONValue) -> ValidationFailure? {
        do { _ = try rule.read(json) } catch { return error as? ValidationFailure }
        return nil
    }

    @Test func integers() {
        let good: [(JSONValue, Int)] = [
            (1, 1), (true, 1), (.double(1), 1), ("1", 1), (" 1 ", 1), ("+1", 1), ("-1", -1), ("1.0", 1),
            ("1_0", 10), ("00012", 12), ("-0", 0), ("1\n", 1), ("1\u{a0}", 1), ("1.00000", 1), ("1_0.0", 10),
            ("0_1", 1),
        ]
        for (json, value) in good { #expect(read(.int, json) == value, "\(json)") }
        let bad: [JSONValue] = [
            .double(1.5), .double(1e20), .bigInt("1180591620717411303424"), "1.5", "1.", ".0", "1__0", "_1",
            "1_", "1e2", "0x1", "", "  ", "٣", "１", "+", "- 1", "1 2", "--1", "+-1", "1.0_0",
            "9999999999999999999999", .null, [], [:],
        ]
        for json in bad { #expect(failure(.int, json) != nil, "\(json)") }
    }

    @Test func idsAreBounded() {
        for json: JSONValue in [0, -1, 2_147_483_648] { #expect(failure(.id, json) != nil) }
        #expect(read(.id, 2_147_483_647) == 2_147_483_647)
        #expect(failure(.id, 0)?.reason == "Input should be greater than or equal to 1")
    }

    @Test func booleans() {
        for json: JSONValue in [true, 1, .double(1), "true", "TRUE", "tRuE", "1", "on", "t", "y", "yes"] {
            #expect(read(.bool, json) == true, "\(json)")
        }
        for json: JSONValue in [false, 0, .double(0), "false", "0", "off", "f", "n", "no", "NO"] {
            #expect(read(.bool, json) == false, "\(json)")
        }
        for json: JSONValue in [2, .double(0.5), " true", "", "2", "1.0", .null, []] {
            #expect(failure(.bool, json) != nil, "\(json)")
        }
        #expect(read(.strictBool, true) == true)
        for json: JSONValue in [1, "true", .null] { #expect(failure(.strictBool, json) != nil) }
    }

    @Test func dates() {
        let good: [(JSONValue, String)] = [
            ("2024-02-29", "2024-02-29"), ("2024-02-29T00:00:00", "2024-02-29"),
            ("2024-02-29T00:00:00Z", "2024-02-29"), ("2024-02-29 00:00", "2024-02-29"),
            ("2024-02-29T00:00:00+02:00", "2024-02-29"), ("2024-02-29t00:00:00z", "2024-02-29"),
            ("2024-02-29_00:00:00", "2024-02-29"), ("2024-02-29T00:00:00.000", "2024-02-29"),
            ("2024-02-29T00:00:00-0000", "2024-02-29"), ("2024-02-29T00:00:00\u{2212}01:00", "2024-02-29"),
            ("2024-02-29T00:00:00.0000001", "2024-02-29"), ("0001-01-01", "0001-01-01"),
            ("9999-12-31", "9999-12-31"), ("1699920000", "2023-11-14"), (1_699_920_000, "2023-11-14"),
            (1_699_920_000_000, "2023-11-14"), ("86400000000000", "4707-11-29"), ("0", "1970-01-01"),
            (.double(86400), "1970-01-02"), ("-86400", "1969-12-31"), ("+86400", "1970-01-02"),
            ("86400.0", "1970-01-02"),
        ]
        for (json, text) in good { #expect(read(.date, json)?.description == text, "\(json)") }
        let bad: [JSONValue] = [
            "2023-02-29", "2024-2-9", "2024-02-29T01:00:00", "", "x", "20240229", "1700000000",
            1_700_000_000, .double(1.5), true, .null, " 2024-02-29", "2024-02-29 ", "0000-01-01",
            "10000-01-01", "2024/02/29", "2024-02-29T00:00:00.1", "2024-13-01", "2024-00-01",
            "2024-01-00", "2024-01-32", "2024-04-31", "1900-02-29", "12", "2024-02-29T00", "2024-02-29T0000",
            "2024-02-29T00:00:00+24:00", "2024-02-29T24:00:00", "inf", "1e5", "٢٠٢٤-01-01",
        ]
        for json in bad { #expect(failure(.date, json) != nil, "\(json)") }
    }

    @Test func taskIds() {
        let id = "7b0c2f0e-6a59-4d21-9a3e-0a3f9b1c2d4e"
        for text in [
            id, id.uppercased(), "{\(id)}", "urn:uuid:\(id)", id.replacingOccurrences(of: "-", with: ""),
        ] {
            #expect(read(.uuid, .string(text))?.text == id, "\(text)")
        }
        for text in ["x", "", "(\(id))", "\(id) ", "7b0c2f0e-6a594d21-9a3e-0a3f9b1c2d4e"] {
            #expect(failure(.uuid, .string(text)) != nil, "\(text)")
        }
        #expect(failure(.uuid, 3) != nil)
    }

    @Test func textIsTrimmedAndCountedInCodePoints() {
        #expect(read(.name, "\n a\u{3000}\u{a0}") == "a")
        #expect(read(.name, "\u{200b}a") == "\u{200b}a")
        #expect(failure(.name, " \n\t ") != nil)
        // 128 code points each way: for Swift this would be 64 characters, or 26.
        let accent = String(repeating: "e\u{301}", count: 64)
        #expect(read(.name, .string(accent)) != nil)
        #expect(failure(.name, .string(accent + "x")) != nil)
        let family = String(repeating: "👨‍👩‍👧", count: 25)
        #expect(read(.name, .string(family + "abc")) != nil)
        #expect(failure(.name, .string(family + "abcd")) != nil)
        #expect(failure(.name, 3)?.reason == "Input should be a valid string")
    }

    @Test func idLists() {
        for text in ["1", "1,2", "1234567890,0"] { #expect(read(.idList, .string(text)) == text) }
        for text in ["", "1,", ",1", "1,,2", "1 OR 1", "1\n", "١", "12345678901"] {
            #expect(failure(.idList, .string(text)) != nil, "\(text)")
        }
        #expect(failure(.idList, .string(String(repeating: "1,", count: 2000) + "1")) != nil)
    }

    @Test func tokensFitIntoAHeader() {
        #expect(Pattern.apiToken.matches("aZ09._~+/=-"))
        // The Kelvin sign and an accent: letters for Swift, not for a header.
        for text in ["", "a b", "a\r\nX: 1", "\u{212a}", "a\u{301}", "é"] {
            #expect(!Pattern.apiToken.matches(text))
        }
    }

    @Test func oneOfAFew() {
        #expect(read(.one(of: [90, 180]), .double(90)) == 90)
        for json: JSONValue in ["90", true, 91] { #expect(failure(.one(of: [90, 1]), json) != nil) }
        enum Status: String, CaseIterable { case open, done }
        #expect(read(Rule<Status>.oneCase, "done") == .done)
        #expect(failure(Rule<Status>.oneCase, "x") != nil)
    }

    // ── Models ───────────────────────────────────────────────────────────────

    private struct Filters: RequestModel {
        let tags: [Int]?
        init(reading fields: inout FieldReader) throws {
            tags = try fields.optional(
                "tags", .list(of: .id, max: 2).check("twice") { Set($0).count == $0.count })
        }
    }

    private struct Patch: RequestModel {
        let name: String?
        let parent: Int??
        let filters: Filters?
        init(reading fields: inout FieldReader) throws {
            name = try fields.optional("name", .name)
            parent = try fields.optional("parent", .nullable(.id))
            filters = try fields.optional("filters", .model)
        }
    }

    @Test func nullIsNotTheSameAsNotSent() throws {
        let rule = Rule<Patch>.model
        #expect(try rule.read([:]).parent == .none)
        #expect(try rule.read(["parent": .null]).parent == .some(.none))
        #expect(try rule.read(["parent": 3]).parent == .some(.some(3)))
        #expect(failure(rule, ["name": .null])?.location == ["name"])
    }

    @Test func theFirstFailureSaysWhereItIs() {
        let rule = Rule<Patch>.model
        let cases: [(JSONValue, String)] = [
            (["filters": ["tags": [1, 0]]], "filters.tags.1: Input should be greater than or equal to 1"),
            (
                ["filters": ["tags": [1, 2, 3]]],
                "filters.tags: List should have at most 2 items after validation, not 3"
            ),
            (["filters": ["tags": [1, 1]]], "filters.tags: twice"),
            (["filters": ["x": 1]], "filters.x: Extra inputs are not permitted"),
            (["owner": 1], "owner: Extra inputs are not permitted"),
            // What is declared comes first, whatever was sent first.
            (["owner": 1, "parent": "x", "name": ""], "name: String should have at least 1 character"),
            ([1], "Input should be a valid dictionary or object to extract fields from"),
        ]
        for (json, message) in cases {
            #expect(failure(rule, json)?.apiError == .invalidRequest(message))
        }
    }

    private struct Delete: RequestModel {
        let documents: [Int]
        init(reading fields: inout FieldReader) throws {
            documents = try fields.required("documents", .list(of: .id, min: 1))
        }
    }

    @Test func aFieldCanSayWhatTheOthersAre() throws {
        let rule = Rule<[Int]>.tagged(by: "action", ["delete": Rule<Delete>.model.map(\.documents)])
        #expect(try rule.read(["documents": [1], "action": "delete"]) == [1])
        let cases: [(JSONValue, [String])] = [
            (["documents": [1]], []), (["action": "x"], []), (["action": 1], []), (3, []),
            (["action": "delete", "documents": ["x"]], ["delete", "documents", "0"]),
            (["action": "delete", "documents": []], ["delete", "documents"]),
            (["action": "delete", "documents": [1], "tag": 1], ["delete", "tag"]),
        ]
        for (json, location) in cases { #expect(failure(rule, json)?.location == location, "\(json)") }
    }

    @Test func ofSeveralModelsTheFirstOneReports() throws {
        guard case .token(let login) = try Rule<Login>.login.read(["token": " ab\n"]) else {
            Issue.record("no token")
            return
        }
        #expect(login.token == "ab")
        #expect(failure(.login, ["token": ""])?.location == ["PasswordLogin", "username"])
        let secret = failure(.login, ["username": "a", "password": "sesame", "token": "b"])
        #expect(secret?.apiError.message == "PasswordLogin.token: Extra inputs are not permitted")
    }

    // ── Query strings ────────────────────────────────────────────────────────

    @Test func queryStrings() throws {
        let query = Query("a=1&a=2&&b&c=+%2B%C3%A9%&d=x;y=z&%65=5&f=%FF")
        #expect(try query.value("a", .int) == 2)
        #expect(try query.value("b", .string()) == "")
        #expect(try query.value("c", .string()) == " +é%")
        #expect(try query.value("d", .string()) == "x;y=z")
        #expect(try query.value("e", .int, default: 1) == 5)
        #expect(try query.value("f", .string()) == "\u{fffd}")
        #expect(try query.value("g", .int) == nil)
        #expect(try query.value("g", .int, default: 7) == 7)
        #expect(
            throws: ApiError.invalidRequest(
                "b: Input should be a valid integer, unable to parse string as an integer")
        ) {
            try query.value("b", .int)
        }
    }

    @Test func encodingAndDecodingAreInverse() {
        let text = "a b&c=d+é/?#%\"\u{0}~"
        #expect(text.percentEncoded() == "a%20b%26c%3Dd%2B%C3%A9%2F%3F%23%25%22%00~")
        #expect(text.percentEncoded().percentDecoded(plusIsSpace: true) == text)
    }
}

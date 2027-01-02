import Testing

@testable import Gateway

/// The translation between filters and the rules of a saved view, in both directions. A port of
/// `backend/tests/services/test_view_rules.py`; `oddRules` and what follows it is from a run of the Python.
@Suite struct ViewRulesTests {
    typealias Pair = (type: JSONValue, value: JSONValue)

    private func rules(_ pairs: [Pair]) -> JSONValue {
        .array(pairs.map { ["rule_type": $0.type, "value": $0.value] })
    }

    private func read(_ pairs: [Pair]) throws -> (filters: JSONObject, carried: JSONValue) {
        let result = try ViewRules.read(rules(pairs))
        return (result.filters.json, .array(result.carried.map(\.json)))
    }

    private func filters(_ json: JSONValue) throws -> ViewFilters {
        try Rule<ViewFilters>.model.read(json)
    }

    private func write(
        _ json: JSONValue, carried: [ViewRules.FilterRule] = [], inboxTags: [Int] = []
    ) throws -> JSONValue {
        .array(try ViewRules.write(filters(json), carried: carried, inboxTags: inboxTags).map(\.json))
    }

    /// What was thrown. `#expect(throws:)` returns it only from Swift 6.1 on.
    private func failure<Failure: Error, Value>(
        _: Failure.Type, _ body: () throws -> Value
    ) -> Failure? {
        do { _ = try body() } catch { return error as? Failure }
        return nil
    }

    /// Every filter but `inbox`, with the rules it is written as.
    private static let exact: [(filters: JSONObject, pairs: [Pair])] = [
        (["tags_all": [3, 5]], [(6, "3"), (6, "5")]),
        (["tags_any": [3, 5]], [(22, "3"), (22, "5")]),
        (["tags_none": [3, 5]], [(17, "3"), (17, "5")]),
        (["untagged": true], [(7, "false")]),
        (["correspondents": [7, 2]], [(26, "7"), (26, "2")]),
        (["document_types": [7]], [(28, "7")]),
        (["storage_paths": [7]], [(30, "7")]),
        (["no_correspondent": true], [(3, .null)]),
        (["no_document_type": true], [(4, .null)]),
        (["no_storage_path": true], [(25, .null)]),
        (["created_from": "2026-01-01"], [(44, "2026-01-01")]),
        (["created_to": "2026-01-31"], [(43, "2026-01-31")]),
        (["added_from": "2026-01-01"], [(46, "2026-01-01")]),
        (["added_to": "2026-01-31"], [(45, "2026-01-31")]),
        (["query": "rent created:[-1 week to now]"], [(20, "rent created:[-1 week to now]")]),
    ]

    @Test func eachFilterInBothDirections() throws {
        for (filters, pairs) in Self.exact {
            #expect(try write(.object(filters)) == rules(pairs))
            let result = try read(pairs)
            #expect(result.filters == filters && result.carried == [], "\(filters)")
        }
    }

    @Test func theListAboveHasEveryFilter() {
        let names = Mirror(reflecting: ViewFilters()).children.count
        #expect(Set(Self.exact.flatMap { $0.filters.map(\.key) }).count == names - 1)
    }

    @Test func allFiltersTogetherSurviveARoundTrip() throws {
        let everything = JSONObject(Self.exact.flatMap { $0.filters.map { ($0.key, $0.value) } })
        let written = try write(.object(everything))
        #expect(written.array?.count == Self.exact.map(\.pairs.count).reduce(0, +))
        let result = try ViewRules.read(written)
        #expect(result.filters.json == everything && result.carried.isEmpty)
        #expect(.array(try ViewRules.write(result.filters).map(\.json)) == written)
    }

    @Test func whatIsNotSetGivesNoRule() throws {
        for json: JSONValue in [
            [:], ["tags_all": []], ["untagged": false, "inbox": false], ["query": "  "],
        ] {
            #expect(try write(json) == [], "\(json)")
        }
    }

    @Test func otherWaysToSayTheSame() throws {
        let table: [(pairs: [Pair], filters: JSONObject)] = [
            ([], [:]),
            ([(6, "3,5"), (6, "9")], ["tags_all": [3, 5, 9]]),
            ([(22, "3,3"), (22, "3")], ["tags_any": [3]]),
            ([(3, "7")], ["correspondents": [7]]),
            ([(4, "7")], ["document_types": [7]]),
            ([(25, "7")], ["storage_paths": [7]]),
            ([(3, "")], ["no_correspondent": true]),
            ([(4, "")], ["no_document_type": true]),
            ([(25, "")], ["no_storage_path": true]),
            ([(3, .null), (3, "7")], ["correspondents": [7], "no_correspondent": true]),
            ([(7, "0")], ["untagged": true]),
            ([(5, "true")], ["inbox": true]),
            ([(20, " rent ")], ["query": "rent"]),
            // The old rules exclude the day itself.
            ([(8, "2026-03-01")], ["created_to": "2026-02-28"]),
            ([(9, "2024-02-28")], ["created_from": "2024-02-29"]),
            ([(13, "2026-01-01")], ["added_to": "2025-12-31"]),
            ([(14, "2025-12-31")], ["added_from": "2026-01-01"]),
            // Both kinds apply, so the narrower limit counts, in any order.
            ([(44, "2026-01-05"), (9, "2026-01-01")], ["created_from": "2026-01-05"]),
            ([(9, "2026-01-05"), (44, "2026-01-01")], ["created_from": "2026-01-06"]),
            ([(43, "2026-01-05"), (8, "2026-01-05")], ["created_to": "2026-01-04"]),
            ([(13, "2026-02-01"), (45, "2026-01-05")], ["added_to": "2026-01-05"]),
        ]
        for (pairs, filters) in table {
            let result = try read(pairs)
            #expect(result.filters == filters && result.carried == [], "\(pairs)")
        }
    }

    @Test func aRuleWithoutCounterpartIsCarried() throws {
        let known: Set = [3, 4, 5, 6, 7, 8, 9, 13, 14, 17, 20, 22, 25, 26, 28, 30, 43, 44, 45, 46]
        for number in Set(0...51).subtracting(known).sorted() + [999] {
            let kind = JSONValue.int(number)
            let result = try read([(kind, "1"), (6, "3"), (kind, .null)])
            #expect(result.filters == ["tags_all": [3]], "\(kind)")
            #expect(result.carried == rules([(kind, "1"), (kind, .null)]), "\(kind)")
        }
    }

    @Test func aValueThatCannotBeReadIsCarried() throws {
        let long = JSONValue.string(String(repeating: "x", count: 501))
        let table: [(kinds: [Int], values: [JSONValue])] = [
            ([3, 4, 25], ["-1", "x", "0", "1,2", "4294967296"]),
            (
                [6, 17, 22, 26, 28, 30],
                [.null, "", "x", "3,x", "3,", "-1", "0", " 3", "٣", "2147483648"]
            ),
            ([7], ["true", "1", .null, ""]),
            ([5], ["false", "1", .null, ""]),
            (
                [8, 9, 13, 14, 43, 44, 45, 46],
                [.null, "", "x", "2026-02-30", "20260101", "2026-01-01T00:00:00Z"]
            ),
            ([8], ["0001-01-01"]),
            ([9], ["9999-12-31"]),
            ([20], [.null, "", "  ", long]),
        ]
        for (kinds, values) in table {
            for kind in kinds {
                for value in values {
                    let result = try read([(.int(kind), value)])
                    #expect(result.filters.isEmpty, "\(kind) \(value)")
                    #expect(result.carried == rules([(.int(kind), value)]), "\(kind) \(value)")
                }
            }
        }
    }

    @Test func aListTooLongForTheDocumentListIsCarried() throws {
        let pairs: [Pair] = (0..<400).map { (26, .string(String(2_000_000_000 + $0))) }
        for pairs in [pairs, pairs + [(3, "7")]] {
            let result = try read(pairs)
            #expect(result.filters.isEmpty && result.carried == rules(pairs))
        }
    }

    /// Both have to hold. Merged into the list, the view would show more than before.
    @Test func aSingleValueNextToAListIsCarried() throws {
        let readable = try read([(3, "5"), (26, "7")])
        #expect(readable.filters == ["correspondents": [7]] && readable.carried == rules([(3, "5")]))
        let unreadable = try read([(4, "5"), (28, "x")])
        #expect(unreadable.filters.isEmpty && unreadable.carried == rules([(4, "5"), (28, "x")]))
    }

    /// The others have no effect, and must not come back when the filter is removed.
    @Test func ofATypeWithOneValueTheLastRuleWins() throws {
        let table: [(pairs: [Pair], filters: JSONObject, carried: [Pair])] = [
            ([(20, "a"), (20, "b")], ["query": "b"], []),
            ([(44, "2025-01-01"), (44, "2024-01-01")], ["created_from": "2024-01-01"], []),
            ([(3, "5"), (3, "6")], ["correspondents": [6]], []),
            ([(7, "true"), (7, "false")], ["untagged": true], []),
            ([(3, "-1"), (3, .null)], ["no_correspondent": true], []),
            ([(44, "x"), (44, "2024-01-01")], ["created_from": "2024-01-01"], []),
            // The last one also wins when it is the one that cannot be shown.
            ([(3, .null), (3, "-1")], [:], [(3, "-1")]),
            ([(5, "true"), (5, "false")], [:], [(5, "false")]),
        ]
        for (pairs, filters, carried) in table {
            let result = try read(pairs)
            #expect(result.filters == filters && result.carried == rules(carried), "\(pairs)")
        }
    }

    @Test func carriedRulesAreWrittenBackUntouched() throws {
        let kept: [Pair] = [
            (0, "Rent"), (42, #"["AND", [[1, "exists", true]]]"#), (3, "-1"), (18, .null), (36, ""),
            (999, " odd "), (17, "3,x"),
        ]
        var before = kept
        before.insert((6, "3"), at: 2)
        let result = try ViewRules.read(rules(before))
        #expect(.array(result.carried.map(\.json)) == rules(kept))
        #expect(
            .array(try ViewRules.write(result.filters, carried: result.carried).map(\.json))
                == rules(kept + [(6, "3")]))
        #expect(try write([:], carried: result.carried) == rules(kept))
    }

    @Test func aNewFilterWinsOverACarriedRuleOfItsType() throws {
        let carried = try ViewRules.read(rules([(3, "-1")])).carried
        let written = try write(["no_correspondent": true], carried: carried)
        #expect(written == rules([(3, "-1"), (3, .null)]))
        #expect(try ViewRules.read(written).filters.noCorrespondent == true)
    }

    @Test func theInboxIsWrittenAsItsTags() throws {
        let written = try write(["inbox": true, "tags_all": [3]], inboxTags: [1, 9])
        #expect(written == rules([(6, "3"), (22, "1"), (22, "9")]))
        #expect(try ViewRules.read(written).filters.tagsAny == [1, 9])
    }

    @Test func filtersNoRulesCanExpress() throws {
        let long = JSONValue.string(String(repeating: "x", count: 256))
        let table: [(filters: JSONValue, tags: [Int], field: String)] = [
            (["inbox": true, "tags_any": [3]], [1], "inbox"), (["inbox": true], [], "inbox"),
            (["query": long], [], "query"),
        ]
        for (filters, tags, field) in table {
            let error = failure(ApiError.self) { try write(filters, inboxTags: tags) }
            #expect(error?.status == 400 && error?.code == "validation_error")
            #expect(error?.fields == [field: [error?.message ?? ""]])
        }
    }

    @Test func theLongestQuery() throws {
        // Counted in code points: this family is one character for Swift and five for the column.
        for text in [String(repeating: "x", count: 255), String(repeating: "👨‍👩‍👧", count: 51)] {
            #expect(try write(["query": .string(" \(text) ")]) == rules([(20, .string(text))]))
            #expect(throws: ApiError.self) { try write(["query": .string(text + "x")]) }
        }
    }

    @Test func idsAreDistinctAndLimited() throws {
        #expect(try filters(["tags_all": [5, 3, 5]]).tagsAll == [5, 3])
        #expect(
            try filters(["tags_all": .array(Array(repeating: 1, count: 5000))]).tagsAll == [1])
        let error = failure(ValidationFailure.self) {
            try filters(["tags_all": .array((1..<1100).map(JSONValue.int))])
        }
        #expect(error?.location == ["tags_all"])
    }

    @Test func theLongestListOfIDs() {
        // 400 × 10 - 1 and 401 × 10 - 1 characters with the commas.
        #expect(Array(repeating: 123_456_789, count: 400).fitsIntoAnIDList)
        #expect(!Array(repeating: 123_456_789, count: 401).fitsIntoAnIDList)
        #expect([Int]().fitsIntoAnIDList)
    }

    @Test(arguments: DocumentOrdering.fields)
    func orderingInBothDirections(field: String) {
        for (ordering, reverse) in [(field, false), ("-\(field)", true)] {
            #expect(
                ViewOrdering.write(ordering)
                    == ["sort_field": .string(field), "sort_reverse": .bool(reverse)])
            #expect(ViewOrdering.read(field: .string(field), reverse: reverse) == ordering)
        }
    }

    @Test func anOrderNotOfferedHere() {
        for field: JSONValue? in [
            .none, .some(.null), "", "score", "custom_field_3", "num_notes", "-created", 7, [],
        ] {
            #expect(ViewOrdering.read(field: field, reverse: true) == nil)
        }
        for text: JSONValue in ["score", "--created", "created,title", "created\n", "", "-", 7] {
            #expect(throws: ValidationFailure.self) { try Rule.documentOrdering.read(text) }
        }
    }

    // ── What the server may send that no test of the Python has ──────────────

    @Test func oddRules() throws {
        let table: [(pair: Pair, filters: JSONObject)] = [
            ((.double(6), "3"), ["tags_all": [3]]), ((20, "\u{1c}rent\u{1f}"), ["query": "rent"]),
            ((9, "2026-12-31"), ["created_from": "2027-01-01"]),
            ((8, "2026-01-01"), ["created_to": "2025-12-31"]),
            ((8, "2024-03-01"), ["created_to": "2024-02-29"]),
        ]
        for (pair, filters) in table { #expect(try read([pair]).filters == filters, "\(pair)") }
        let carried: [Pair] = [
            ("6", "3"), (.null, "3"), (20, "\u{1c}"), (3, 7), (3, false), (6, ["3"]), (true, "x"),
            (.bigInt("99999999999999999999"), "3"), (6, ["a": 1]),
        ]
        for pair in carried {
            let result = try read([pair])
            #expect(result.filters.isEmpty && result.carried == rules([pair]), "\(pair)")
        }
    }

    @Test func whatIsNoListOfRules() throws {
        for json: JSONValue in [[:], "", []] { #expect(try ViewRules.read(json).carried.isEmpty) }
        for json: JSONValue in [
            .null, 5, "x", ["a": 1], ["x"], [["rule_type": 6]], [["value": "3"]],
            [["rule_type": [6], "value": .null]],
        ] {
            #expect(throws: ValidationFailure.self, "\(json)") { try ViewRules.read(json) }
        }
    }
}

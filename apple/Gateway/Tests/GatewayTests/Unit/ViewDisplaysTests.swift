import Testing

@testable import Gateway

/// The look of a view and the default view inside the user's settings: read leniently, written without a side
/// effect. A port of `backend/tests/services/test_view_displays.py`.
@Suite struct ViewDisplaysTests {
    private static let look: JSONObject = [
        "group_by": "tags", "storage_path_folders": false, "nested_tags": true,
        "column_order": ["title"], "hidden_columns": [],
    ]
    private let look = ViewDisplaysTests.look

    private func display() throws -> ViewDisplay { try Rule<ViewDisplay>.model.read(.object(look)) }

    private func with(_ changes: JSONObject) -> JSONValue {
        var result = look
        for (key, value) in changes { result[key] = value }
        return .object(result)
    }

    private func stored(_ ours: JSONValue) -> JSONObject { ["simple_paperless": ours] }

    @Test func whatWasWrittenCanBeRead() throws {
        let settings = ViewDisplays.settings([:], with: try display(), for: 7, existing: [7])
        #expect(ViewDisplays.read(settings, view: 7) == look)
        #expect(ViewDisplays.read(settings, view: 8) == nil)
    }

    @Test func aPartThatIsNotValidIsLeftOut() {
        let columns = { (count: Int) in JSONValue.array((0..<count).map { .string("c\($0)") }) }
        let table: [(entry: JSONValue, expected: JSONObject?)] = [
            (.object(look), look),
            (with(["later": 1]), look),
            // Not grouped is something that was chosen, nothing said about it is not.
            (["group_by": .null], ["group_by": .null]),
            (["group_by": 3, "nested_tags": true], ["nested_tags": true]),
            (["group_by": "Tags"], nil),
            (["storage_path_folders": 1, "nested_tags": .null], nil),
            (["column_order": ["b", 1, "a", "b", .null, "x-y"]], ["column_order": ["b", "a"]]),
            (["column_order": columns(50)], ["column_order": columns(40)]),
            (["hidden_columns": []], ["hidden_columns": []]),
            // Everything visible is not what this meant.
            (["hidden_columns": [1]], nil),
            (["hidden_columns": "added"], nil),
            ([:], nil), (.null, nil), ("x", nil), ([.object(look)], nil),
        ]
        for (entry, expected) in table {
            #expect(
                ViewDisplays.read(stored(["views": ["7": entry]]), view: 7) == expected, "\(entry)")
        }
    }

    @Test func settingsWithoutLooks() {
        for settings in [[:], stored(1), stored([:])] {
            #expect(ViewDisplays.read(settings, view: 7) == nil)
        }
    }

    @Test func nothingElseIsChanged() throws {
        // That what was read is not changed needs no test here: these are values.
        let settings: JSONObject = [
            "theme": ["a": [1]], "simple_paperless": ["views": ["3": ["x": 1], "4": [:]]],
        ]
        let result = ViewDisplays.settings(settings, with: try display(), for: 7, existing: [3, 7])
        #expect(
            result == [
                "theme": ["a": [1]],
                "simple_paperless": ["views": ["3": ["x": 1], "7": .object(look)]],
            ])
    }

    @Test func whichOtherLooksStay() throws {
        let keys = ["2", "3", "8", "12", "x", "-9", "09", "9.5", "", "٩", "99999999999"]
        let views = JSONObject(keys.map { ($0, [:]) })
        // Below the newest view an unknown id is one that is gone, above it one that is newer.
        let table: [(existing: [Int], kept: Set<String>)] = [
            ([3, 7], ["3", "7", "8", "12"]), ([7, 12], ["7", "12"]), ([], ["2", "3", "7", "8", "12"]),
        ]
        for (existing, kept) in table {
            let result = ViewDisplays.settings(
                stored(["views": .object(views)]), with: try display(), for: 7, existing: existing)
            let names = result["simple_paperless"]?["views"]?.object?.map(\.key) ?? []
            #expect(Set(names) == kept && names.count == kept.count)
        }
    }

    @Test func aDefaultThatIsNotValidIsNone() {
        let table: [(value: JSONValue, expected: Int?)] = [
            (7, 7), (1, 1), (2_147_483_647, 2_147_483_647), (true, nil), (false, nil), (.null, nil),
            ("7", nil), (.double(7), nil), ([7], nil), (["id": 7], nil), (0, nil), (-7, nil),
            (2_147_483_648, nil),
        ]
        for (value, expected) in table {
            #expect(ViewDisplays.readDefault(stored(["default_view": value])) == expected, "\(value)")
        }
    }

    @Test func settingsWithoutADefault() {
        for settings: JSONObject in [
            [:], ["default_view": 7], stored([:]), stored(.null), stored(7), stored("x"), stored([7]),
        ] {
            #expect(ViewDisplays.readDefault(settings) == nil)
        }
    }

    @Test func aDefaultChangesNothingElse() {
        // Not even what cannot be read, or is of a view that is gone: that is for a look.
        let others: JSONObject = ["views": ["3": ["x": 1], "x": 2], "other": [1]]
        for before: JSONValue? in [nil, 3, "x"] {
            for id: Int? in [7, nil] {
                var ours = others
                ours["default_view"] = before
                let settings: JSONObject = [
                    "default_view": "theirs", "simple_paperless": .object(ours), "last": .null,
                ]
                var expected = others
                expected["default_view"] = id.map(JSONValue.int)
                let result = ViewDisplays.settings(settings, withDefault: id)
                #expect(
                    result == [
                        "default_view": "theirs", "simple_paperless": .object(expected), "last": .null,
                    ])
                #expect(result.map(\.key) == settings.map(\.key))
            }
        }
    }

    @Test func aDefaultReplacesWhatIsNoObject() {
        for ours: JSONValue in [.null, 7, "x", [7]] {
            let result = ViewDisplays.settings(
                ["theme": 1, "simple_paperless": ours], withDefault: 7)
            #expect(result == ["theme": 1, "simple_paperless": ["default_view": 7]])
        }
    }

    @Test func aLookDropsADefaultThatIsGone() throws {
        let table: [(value: JSONValue, existing: [Int], stays: Bool)] = [
            (3, [3, 7], true), (7, [3, 7], true), (5, [3, 7], false),
            // Newer than the list of views.
            (8, [3, 7], true), (5, [], true),
            ("x", [3, 7], false), (true, [1, 7], false),
        ]
        for (value, existing, stays) in table {
            let result = ViewDisplays.settings(
                stored(["default_view": value, "other": 1]), with: try display(), for: 7,
                existing: existing)
            var expected: JSONObject = ["other": 1, "views": ["7": .object(look)]]
            if stays { expected["default_view"] = value }
            #expect(result == stored(.object(expected)), "\(value) \(existing)")
        }
    }
}

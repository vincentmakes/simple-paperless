/// How the list looks with a saved view, and which view opens when the app starts, inside the user's
/// settings in Paperless-ngx. A port of `backend/app/services/view_displays.py`, whose comments say how the
/// settings are laid out.
///
/// Pure functions. Reading is lenient: what is not valid is left out. For writing, everything else in the
/// settings belongs to somebody else, and comes out exactly as it went in.
enum ViewDisplays {
    static let settingsKey = "simple_paperless"
    private static let viewsKey = "views"
    private static let defaultKey = "default_view"

    /// What is stored for this view, or `nil` when nothing of it can be used.
    static func read(_ settings: JSONObject, view id: Int) -> JSONObject? {
        guard let raw = settings[settingsKey]?[viewsKey]?[String(id)]?.object else { return nil }
        var valid = JSONObject()
        // `null` is a choice, not to group; a missing name is none.
        if let name = raw["group_by"], name == .null || isIdentifier(name) { valid["group_by"] = name }
        for key in ["storage_path_folders", "nested_tags"] {
            if let flag = raw[key], flag.bool != nil { valid[key] = flag }
        }
        for key in ["column_order", "hidden_columns"] {
            guard let entries = raw[key]?.array else { continue }
            let names = entries.filter(isIdentifier).compactMap(\.string).withoutRepetition()
            // An empty list says something only if it was stored as one.
            if !names.isEmpty || entries.isEmpty {
                valid[key] = .array(names.prefix(ViewDisplay.maxIdentifiers).map(JSONValue.string))
            }
        }
        return valid.isEmpty ? nil : valid
    }

    /// The view that opens when the app starts. It may be one that is gone.
    static func readDefault(_ settings: JSONObject) -> Int? {
        settings[settingsKey]?[defaultKey]?.int.flatMap {
            (1...Limits.maxID).contains($0) ? $0 : nil
        }
    }

    /// The complete settings with this view as the default, or with none. Nothing else changes, not even what is
    /// said of views that are gone (`test_a_default_changes_nothing_else`).
    static func settings(_ settings: JSONObject, withDefault id: Int?) -> JSONObject {
        var ours = settings[settingsKey]?.object ?? [:]
        // First out, then in: as in Python, it is the last entry then.
        ours[defaultKey] = nil
        ours[defaultKey] = id.map(JSONValue.int)
        var result = settings
        result[settingsKey] = .object(ours)
        return result
    }

    /// The complete settings with this display in them, and without what is said of views that are gone: their
    /// displays, and the default if it is one of them (`test_a_look_drops_a_default_that_is_gone`).
    ///
    /// `existing` was read before the settings, so an id above all of these may be a view that another device has
    /// saved in between: ids only grow. What is said of it stays (`test_which_other_looks_stay`). Without any
    /// view to compare with, that is everything with a valid id.
    static func settings(
        _ settings: JSONObject, with display: ViewDisplay, for id: Int, existing: [Int]
    ) -> JSONObject {
        let ids = Set(existing)
        let newest = ids.max() ?? 0
        let mayExist = { (number: Int) in ids.contains(number) || number > newest }

        var ours = settings[settingsKey]?.object ?? [:]
        var views = JSONObject()
        for (key, entry) in ours[viewsKey]?.object ?? [:] {
            if let number = viewID(key), mayExist(number) { views[key] = entry }
        }
        views[String(id)] = display.json
        if !(readDefault(settings).map(mayExist) ?? false) { ours[defaultKey] = nil }
        ours[viewsKey] = .object(views)
        var result = settings
        result[settingsKey] = .object(ours)
        return result
    }

    /// `[1-9][0-9]{0,9}`
    private static func viewID(_ key: String) -> Int? {
        guard (1...10).contains(key.utf8.count), key.utf8.allSatisfy(\.isASCIIDigit),
            key.utf8.first != UInt8(ascii: "0")
        else { return nil }
        return Int(key)
    }

    private static func isIdentifier(_ value: JSONValue) -> Bool {
        value.string.map(Pattern.viewIdentifier.matches) ?? false
    }
}

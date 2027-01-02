/// How the list looks with a saved view, and which view opens when the app starts, inside the user's
/// settings in Paperless-ngx. A port of `backend/app/services/view_displays.py`, whose comments say how the
/// settings are laid out.
///
/// Reading is lenient: what is not valid is left out.
enum ViewDisplays {
    static let settingsKey = "simple_paperless"

    /// The view that opens when the app starts. It may be one that is gone.
    static func readDefault(_ settings: JSONObject) -> Int? {
        settings[settingsKey]?["default_view"]?.int.flatMap {
            (1...Limits.maxID).contains($0) ? $0 : nil
        }
    }
}

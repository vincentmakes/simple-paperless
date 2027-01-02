extension PaperlessClient {
    /// The views, each with the look this user gave it, and the default marked. Without either if the settings
    /// cannot be read: they are no reason to have no views (`test_the_list_does_not_need_the_settings`).
    func listSavedViews() async throws -> [SavedView] {
        // Side by side. If the views fail, leaving this function cancels the other request.
        async let reading = settingsIfReadable()
        var views = try await savedViews()
        let stored = try await reading
        let first = ViewDisplays.readDefault(stored)
        for index in views.indices {
            views[index].isDefault = views[index].id == first
            views[index].display = ViewDisplays.read(stored, view: views[index].id)
        }
        return views
    }

    /// Keeps how a view looks in the user's settings.
    ///
    /// Paperless-ngx has no way to change one setting: it replaces them all with what is sent. So they are read
    /// immediately before, and go back with nothing changed but our own key
    /// (`test_storing_a_look_changes_nothing_else_in_the_settings`). If they cannot be read, nothing is written
    /// (`test_nothing_is_written_when_the_settings_cannot_be_read`).
    ///
    /// The views are listed first, and this order matters: see `ViewDisplays.settings(_:with:for:existing:)`
    /// and `test_a_look_that_another_device_stores_meanwhile_stays`.
    func storeDisplay(_ display: ViewDisplay, ofView id: Int) async throws {
        let ids = try await savedViews().map(\.id)
        guard ids.contains(id) else { throw ApiError.notFound() }
        let settings = ViewDisplays.settings(
            try await storedSettings(), with: display, for: id, existing: ids)
        try await replaceSettings(settings)
    }

    /// Keeps in the user's settings which view opens when the app starts; `nil` is none.
    ///
    /// Written like a look: read immediately before, and nothing changed but our own entry
    /// (`test_storing_a_default_changes_nothing_else_in_the_settings`). To clear it, no view has to be there.
    func storeDefaultView(_ id: Int?) async throws {
        if let id {
            guard try await savedViews().contains(where: { $0.id == id }) else {
                throw ApiError.notFound()
            }
        }
        try await replaceSettings(ViewDisplays.settings(try await storedSettings(), withDefault: id))
    }

    /// A private view of the user. No `owner`: sent as `null`, it makes a view for everybody
    /// (`test_create_sends_exactly_what_is_needed`).
    func createSavedView(
        name: String, filters: ViewFilters, ordering: String?
    ) async throws -> SavedView {
        try ViewRules.check(filters)
        var values: JSONObject = [
            "name": .string(name),
            // Required by servers of the 2.x line. Both belong to Paperless-ngx's own interface.
            "show_on_dashboard": false,
            "show_in_sidebar": false,
        ]
        // Always an order: without one, the web interface of Paperless-ngx trips over its own error handling
        // when a request of the view fails, and shows no message (`test_create_without_an_order`).
        for (key, value) in ViewOrdering.write(ordering ?? ViewOrdering.standard) { values[key] = value }
        let rules = try ViewRules.write(filters, inboxTags: await inboxTags(for: filters))
        values["filter_rules"] = .array(rules.map(\.json))
        let answer = try await request(.post, "/api/saved_views/", json: .object(values))
        return try mapped(answer.json(), SavedViewMapper.savedView)
    }

    /// Changes what is not `nil`.
    ///
    /// Paperless-ngx replaces all rules of a view at once. Those that have no counterpart here are therefore read
    /// first and sent back with the new ones (`test_new_filters_keep_the_rules_that_cannot_be_shown`). The two
    /// `show_*` are settings of the other interface, and never sent (`test_rename_sends_the_name_only`).
    func updateSavedView(
        _ id: Int, name: String?, filters: ViewFilters?, ordering: String?
    ) async throws -> SavedView {
        var values = JSONObject()
        values["name"] = name.map(JSONValue.string)
        if let ordering {
            for (key, value) in ViewOrdering.write(ordering) { values[key] = value }
        }
        if let filters {
            try ViewRules.check(filters)
            let answer = try await request(.get, "/api/saved_views/\(id)/")
            let current = try mapped(answer.json(), SavedViewMapper.filterRules)
            let rules = try ViewRules.write(
                filters, carried: current.carried, inboxTags: await inboxTags(for: filters))
            values["filter_rules"] = .array(rules.map(\.json))
        }
        let answer = try await request(.patch, "/api/saved_views/\(id)/", json: .object(values))
        return try mapped(answer.json(), SavedViewMapper.savedView)
    }

    func deleteSavedView(_ id: Int) async throws {
        _ = try await request(.delete, "/api/saved_views/\(id)/")
    }

    // ── The settings of the user ─────────────────────────────────────────────

    /// The user's own settings, of all clients. Throws unless they were read as an object: what is built from
    /// this is written back, and in place of an error it would erase them.
    private func storedSettings() async throws -> JSONObject {
        guard let stored = try await requestUISettings(.get).json()["settings"]?.object else {
            throw ApiError.paperless("Paperless-ngx sent settings the gateway cannot read.")
        }
        return stored
    }

    /// For reading only. Never write what is built from this: see `storedSettings`.
    private func settingsIfReadable() async throws -> JSONObject {
        do { return try await storedSettings() } catch is ApiError { return [:] }
    }

    /// Replaces everything the user has set in Paperless-ngx, so only with what `storedSettings` has just read.
    ///
    /// A 403 is passed on as it is; the sentence about viewing the settings is for the sign-in
    /// (`test_an_account_that_may_not_store_settings`).
    private func replaceSettings(_ settings: JSONObject) async throws {
        _ = try await requestUISettings(.post, json: ["settings": .object(settings)])
    }

    // ── Lists ────────────────────────────────────────────────────────────────

    /// In the order of the server.
    private func savedViews() async throws -> [SavedView] {
        try await temporaryListing("saved_views", SavedViewMapper.savedView)
    }

    /// The inbox tags, when the filters need them.
    private func inboxTags(for filters: ViewFilters) async throws -> [Int] {
        guard filters.inbox == true else { return [] }
        // MERGE: replace by Collection/listItems of the metadata port. This reads three fields of a tag, and
        // sorts with `lowercased()` in place of Python's `casefold()`.
        let tags = try await temporaryListing("tags") { raw in
            var fields = FieldReader(raw.object ?? [:])
            return (
                id: try fields.required("id", .int),
                name: try fields.required("name", .string()).lowercased(),
                isInbox: raw["is_inbox_tag"]?.isTruthy ?? false
            )
        }
        return tags.filter(\.isInbox).sorted { one, other in
            one.name.utf8.elementsEqual(other.name.utf8)
                ? one.id < other.id : one.name.utf8.lexicographicallyPrecedes(other.name.utf8)
        }.map(\.id)
    }

    // MERGE: replace by Collection/listItems of the metadata port.
    /// A whole collection, page by page. Never with `full_perms`: older servers then leave out
    /// `user_can_change` (`test_list`).
    ///
    /// `next` only tells whether there is another page and is never followed: the server builds it from a host
    /// name that need not be the configured one (`test_the_whole_list_in_the_order_of_the_server`).
    private func temporaryListing<Item>(
        _ collection: StaticString, _ mapper: (JSONValue) throws -> Item
    ) async throws -> [Item] {
        var items: [Item] = []
        for page in 1...1000 {
            let answer = try await request(
                .get, "/api/\(collection)/", query: [("page", String(page)), ("page_size", "1000")])
            let hasNext = try mapped(answer.json()) { raw in
                guard let results = raw["results"]?.array else {
                    throw ValidationFailure("Field required", at: ["results"])
                }
                items += try results.map(mapper)
                return raw["next"]?.isTruthy ?? false
            }
            if !hasNext { break }
        }
        return items
    }
}

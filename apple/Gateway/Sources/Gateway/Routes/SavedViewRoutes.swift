/// Saved views of the document list. They are kept in Paperless-ngx and shared with its own web interface, so
/// a view can contain more than this app can show; see `ViewRules`.
enum SavedViewRoutes {
    static let all: [Route] = [
        // The user's own views and, on servers that share views, those shared with the user.
        .signedIn(.get, "/saved-views") { _, paperless in
            .json(["results": .array(try await paperless.listSavedViews().map(\.json))])
        },
        .signedIn(.post, "/saved-views", body: .json) { call, paperless in
            let body = try call.body(as: SavedViewCreate.self)
            let view = try await paperless.createSavedView(
                name: body.name, filters: body.filters, ordering: body.ordering)
            return .json(view.json, status: 201)
        },
        // Which view opens when the app starts, for this user on every device. Before the routes with an id,
        // which "default" is not.
        .signedIn(.put, "/saved-views/default", body: .json) { call, paperless in
            let view = try call.body(as: DefaultView.self).view
            try await paperless.storeDefaultView(view)
            return .json(["view": JSONValue(view)])
        },
        // New filters replace all that this app can show and leave the other rules in place.
        .signedIn(.patch, "/saved-views/{item_id}", body: .json) { call, paperless in
            let id = try call.path("item_id", .id)
            let body = try call.body(as: SavedViewPatch.self)
            let view = try await paperless.updateSavedView(
                id, name: body.name, filters: body.filters, ordering: body.ordering)
            return .json(view.json)
        },
        // How the list looks with this view, for this user on every device. A view shared with others has a
        // look of its own for each of them.
        .signedIn(.put, "/saved-views/{item_id}/display", body: .json) { call, paperless in
            let id = try call.path("item_id", .id)
            let display = try call.body(as: ViewDisplay.self)
            try await paperless.storeDisplay(display, ofView: id)
            return .json(display.json)
        },
        .signedIn(.delete, "/saved-views/{item_id}") { call, paperless in
            try await paperless.deleteItem(.savedViews, call.path("item_id", .id))
            return .noContent()
        },
    ]
}

struct SavedViewCreate: RequestModel {
    let name: String
    let filters: ViewFilters
    let ordering: String?

    init(reading fields: inout FieldReader) throws {
        name = try fields.required("name", .name)
        filters = try fields.required("filters", .model)
        ordering = try fields.optionalOrNull("ordering", .documentOrdering)
    }
}

/// What is not sent stays. `"ordering": null` counts as not sent (`test_order`).
struct SavedViewPatch: RequestModel {
    let name: String?
    let filters: ViewFilters?
    let ordering: String?

    init(reading fields: inout FieldReader) throws {
        name = try fields.optional("name", .name)
        filters = try fields.optional("filters", .model)
        ordering = try fields.optionalOrNull("ordering", .documentOrdering)
    }
}

/// The view that opens when the app starts, for one user.
struct DefaultView: RequestModel {
    /// `nil`: none, the app opens with all documents.
    let view: Int?

    init(reading fields: inout FieldReader) throws {
        view = try fields.required("view", .nullable(.id))
    }
}

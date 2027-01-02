/// What the lists of Paperless-ngx have in common: tags, correspondents, document types, storage paths and
/// saved views.
protocol CollectionItem: Sendable {
    var id: Int { get }
    var name: String { get }
    /// As the web client gets it.
    var json: JSONValue { get }
}

/// One kind of metadata. Paperless-ngx exposes all of them in the same way.
///
/// Each kind is a `static var` in an extension, in the file of its resource, such as `Collection<Tag>.tags`.
struct Collection<Item: CollectionItem>: Sendable {
    /// The part between `/api/` and the next slash. A constant, so nothing from a request gets into it.
    let path: StaticString
    let mapper: @Sendable (JSONValue) throws -> Item
    var listParameters: [(String, String)] = []
    /// Otherwise the list keeps the order of the server.
    var sortByName = true
}

private let listPageSize = 1000
private let maxListPages = 1000

extension PaperlessClient {
    /// The whole collection, page by page.
    ///
    /// `next` only tells whether there is another page. Its URL is never fetched: the server builds it from a
    /// host name that need not be the configured one, and it would decide where the token goes
    /// (`test_the_whole_list_is_collected_page_by_page`).
    func listItems<Item>(_ collection: Collection<Item>) async throws -> [Item] {
        var items: [Item] = []
        for page in 1...maxListPages {
            let answer = try await request(
                .get, "/api/\(collection.path)/",
                query: collection.listParameters + [
                    ("page", String(page)), ("page_size", String(listPageSize)),
                ])
            let hasNext = try mapped(answer.json()) { json in
                guard let results = json["results"]?.array else {
                    throw ValidationFailure("Input should be a valid list", at: ["results"])
                }
                items += try results.map(collection.mapper)
                return json["next"]?.isTruthy ?? false
            }
            if !hasNext { break }
        }
        guard collection.sortByName else { return items }
        return items.map { (name: $0.name.caseFolded(), item: $0) }
            .sorted { one, other in
                if one.name.precedesByCodePoints(other.name) { return true }
                if other.name.precedesByCodePoints(one.name) { return false }
                return one.item.id < other.item.id
            }
            .map(\.item)
    }

    /// Returns what the server answered, never what was sent: it rewrites the template of a storage path
    /// (`test_the_template_comes_back_as_the_server_stored_it`), and changes more than it was told to when a
    /// tag gets a parent.
    func createItem<Item>(_ collection: Collection<Item>, _ values: JSONObject) async throws -> Item {
        let answer = try await request(.post, "/api/\(collection.path)/", json: .object(values))
        return try mapped(answer.json(), collection.mapper)
    }

    /// - Parameter values: Only what the user changed. A default in place of a field that was not sent would
    ///   reset it (`test_update_sends_only_what_was_sent`).
    func updateItem<Item>(
        _ collection: Collection<Item>, _ id: Int, _ values: JSONObject
    ) async throws -> Item {
        let answer = try await request(.patch, "/api/\(collection.path)/\(id)/", json: .object(values))
        return try mapped(answer.json(), collection.mapper)
    }

    func deleteItem<Item>(_ collection: Collection<Item>, _ id: Int) async throws {
        _ = try await request(.delete, "/api/\(collection.path)/\(id)/")
    }
}

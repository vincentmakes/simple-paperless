/// Tags, correspondents, document types and storage paths. They behave alike, so there is one definition
/// of the routes, `tags.py`, `correspondents.py`, `document_types.py` and `storage_paths.py` in Python.
enum MetadataRoutes {
    static let all: [Route] =
        routes("/tags", .tags, create: TagCreate.self, patch: TagPatch.self)
        + routes("/correspondents", .correspondents, create: NameCreate.self, patch: NamePatch.self)
        + routes("/document-types", .documentTypes, create: NameCreate.self, patch: NamePatch.self)
        + routes(
            "/storage-paths", .storagePaths, create: StoragePathCreate.self, patch: StoragePathPatch.self)

    private static func routes<Item, Create: ItemValues, Patch: ItemValues>(
        _ path: String, _ collection: Collection<Item>, create: Create.Type, patch: Patch.Type
    ) -> [Route] {
        [
            .signedIn(.get, path) { _, paperless in
                let items = try await paperless.listItems(collection)
                return .json(["results": .array(items.map(\.json))])
            },
            .signedIn(.post, path, body: .json) { call, paperless in
                let values = try call.body(as: Create.self).values
                return .json(try await paperless.createItem(collection, values).json, status: 201)
            },
            .signedIn(.patch, path + "/{item_id}", body: .json) { call, paperless in
                let id = try call.path("item_id", .id)
                let values = try call.body(as: Patch.self).values
                return .json(try await paperless.updateItem(collection, id, values).json)
            },
            .signedIn(.delete, path + "/{item_id}") { call, paperless in
                try await paperless.deleteItem(collection, call.path("item_id", .id))
                return .noContent()
            },
        ]
    }
}

// The bodies of `backend/app/schemas/metadata.py`. Matching rules and the owner are no fields here: they
// belong to Paperless-ngx's own interface.

/// A body whose fields go upstream under their own names: those that were sent, and no others.
protocol ItemValues: RequestModel {
    var values: JSONObject { get }
}

struct TagCreate: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        let name = try fields.required("name", .name)
        values = try tagValues(name: name, &fields)
    }
}

struct TagPatch: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        let name = try fields.optional("name", .name)
        values = try tagValues(name: name, &fields)
    }
}

private func tagValues(name: String?, _ fields: inout FieldReader) throws -> JSONObject {
    var values = JSONObject()
    values["name"] = name.map(JSONValue.string)
    values["color"] = try fields.optional("color", .color).map(JSONValue.string)
    values["is_inbox_tag"] = try fields.optional("is_inbox_tag", .bool).map(JSONValue.bool)
    // The one field where `null` is a value: it makes this a tag without a parent, while a field that was not
    // sent changes nothing (`test_a_new_parent_and_none`). Depth and cycles are not checked here: the gateway
    // cannot see every tag, and the server refuses them (`test_a_parent_the_server_refuses`).
    values["parent"] = try fields.optional("parent", .nullable(.id)).map { JSONValue($0) }
    return values
}

struct NameCreate: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        values = ["name": .string(try fields.required("name", .name))]
    }
}

struct NamePatch: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        var values = JSONObject()
        values["name"] = try fields.optional("name", .name).map(JSONValue.string)
        self.values = values
    }
}

struct StoragePathCreate: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        values = [
            "name": .string(try fields.required("name", .name)),
            "path": .string(try fields.required("path", .pathTemplate)),
        ]
    }
}

struct StoragePathPatch: ItemValues {
    let values: JSONObject

    init(reading fields: inout FieldReader) throws {
        var values = JSONObject()
        values["name"] = try fields.optional("name", .name).map(JSONValue.string)
        values["path"] = try fields.optional("path", .pathTemplate).map(JSONValue.string)
        self.values = values
    }
}

extension Rule where Value == String {
    fileprivate static var color: Rule<String> {
        .string(pattern: Pattern("^#[0-9a-fA-F]{6}$") { Pattern.isHexColor($0, digits: [6]) })
    }

    /// Paperless-ngx alone knows whether a template is valid, and says so at `fields.path`; it has no limit
    /// there (`test_a_template_the_server_refuses`).
    fileprivate static var pathTemplate: Rule<String> {
        .string(
            trimmed: true, min: 1, max: 4000,
            pattern: Pattern(#"^[^\x00]*$"#) { !$0.utf8.contains(0) })
    }
}

// Tags, correspondents, document types and storage paths: what the gateway answers, and how it is read from
// Paperless-ngx. A port of the models in `backend/app/schemas/metadata.py` and of their mappers in
// `backend/app/services/mappers.py`.

struct Tag: CollectionItem {
    let id: Int
    let name: String
    let color: String
    let textColor: String
    let isInboxTag: Bool
    /// May be the id of a tag that the list does not contain, when the user may not see it. It is passed on as
    /// it is (`test_a_parent_the_user_may_not_see_is_still_named`).
    let parent: Int?
    let documentCount: Int
    let userCanChange: Bool

    var json: JSONValue {
        [
            "id": .int(id), "name": .string(name), "color": .string(color),
            "text_color": .string(textColor), "is_inbox_tag": .bool(isInboxTag),
            "parent": JSONValue(parent), "document_count": .int(documentCount),
            "user_can_change": .bool(userCanChange),
        ]
    }
}

struct Correspondent: CollectionItem {
    let id: Int
    let name: String
    let documentCount: Int
    let lastCorrespondence: Day?
    let userCanChange: Bool

    var json: JSONValue {
        [
            "id": .int(id), "name": .string(name), "document_count": .int(documentCount),
            "last_correspondence": JSONValue(lastCorrespondence?.description),
            "user_can_change": .bool(userCanChange),
        ]
    }
}

struct DocumentType: CollectionItem {
    let id: Int
    let name: String
    let documentCount: Int
    let userCanChange: Bool

    var json: JSONValue {
        [
            "id": .int(id), "name": .string(name), "document_count": .int(documentCount),
            "user_can_change": .bool(userCanChange),
        ]
    }
}

struct StoragePath: CollectionItem {
    let id: Int
    let name: String
    let path: String
    let documentCount: Int
    let userCanChange: Bool

    var json: JSONValue {
        [
            "id": .int(id), "name": .string(name), "path": .string(path),
            "document_count": .int(documentCount), "user_can_change": .bool(userCanChange),
        ]
    }
}

extension Collection where Item == Tag {
    static var tags: Self { .init(path: "tags", mapper: MetadataMappers.tag) }
}

extension Collection where Item == Correspondent {
    /// The last correspondence is computed only on request (`test_last_correspondence_is_asked_for`).
    static var correspondents: Self {
        .init(
            path: "correspondents", mapper: MetadataMappers.correspondent,
            listParameters: [("last_correspondence", "true")])
    }
}

extension Collection where Item == DocumentType {
    static var documentTypes: Self {
        .init(path: "document_types", mapper: MetadataMappers.documentType)
    }
}

extension Collection where Item == StoragePath {
    /// Never with `full_perms`, not even `false`: servers of the 2.16 line take any value for true and then
    /// leave out `user_can_change`, and everything looks editable (`test_list` in `test_storage_paths.py`).
    static var storagePaths: Self { .init(path: "storage_paths", mapper: MetadataMappers.storagePath) }
}

enum MetadataMappers {
    /// `children` is left out: the list has every child as an entry of its own, so reading both would double
    /// them (`test_every_tag_is_listed_once_with_its_parent`).
    static func tag(_ raw: JSONValue) throws -> Tag {
        var fields = try fields(of: raw)
        return Tag(
            id: try fields.required("id", .int),
            name: try fields.required("name", .string()),
            color: color(raw["color"], default: "#a6cee3"),
            textColor: color(raw["text_color"], default: "#000000"),
            isInboxTag: raw["is_inbox_tag"]?.isTruthy ?? false,
            parent: try fields.optionalOrNull("parent", .int),
            documentCount: try fields.documentCount(),
            userCanChange: try fields.userCanChange())
    }

    static func correspondent(_ raw: JSONValue) throws -> Correspondent {
        var fields = try fields(of: raw)
        return Correspondent(
            id: try fields.required("id", .int),
            name: try fields.required("name", .string()),
            documentCount: try fields.documentCount(),
            lastCorrespondence: try day(raw["last_correspondence"]),
            userCanChange: try fields.userCanChange())
    }

    static func documentType(_ raw: JSONValue) throws -> DocumentType {
        var fields = try fields(of: raw)
        return DocumentType(
            id: try fields.required("id", .int),
            name: try fields.required("name", .string()),
            documentCount: try fields.documentCount(),
            userCanChange: try fields.userCanChange())
    }

    static func storagePath(_ raw: JSONValue) throws -> StoragePath {
        var fields = try fields(of: raw)
        return StoragePath(
            id: try fields.required("id", .int),
            name: try fields.required("name", .string()),
            path: try fields.optional("path", .emptyIfFalsy("", .string())) ?? "",
            documentCount: try fields.documentCount(),
            userCanChange: try fields.userCanChange())
    }

    private static func fields(of raw: JSONValue) throws -> FieldReader {
        guard let object = raw.object else { throw ValidationFailure("Input should be an object") }
        return FieldReader(object)
    }

    /// A hex colour. The client puts it into a style sheet, so nothing else may pass
    /// (`test_only_hex_colours_pass`).
    private static func color(_ value: JSONValue?, default: String) -> String {
        guard let text = value?.string, Pattern.isHexColor(text, digits: [3, 6]) else { return `default` }
        return text
    }

    /// From `YYYY-MM-DD` or from an ISO timestamp, of which only the date counts.
    private static func day(_ value: JSONValue?) throws -> Day? {
        guard let text = value?.string, !text.isEmpty else { return nil }
        guard let day = Day(String(text.unicodeScalars.prefix(10))) else {
            throw ValidationFailure("Input should be a valid date", at: ["last_correspondence"])
        }
        return day
    }
}

extension FieldReader {
    fileprivate mutating func documentCount() throws -> Int {
        try optional("document_count", .emptyIfFalsy(0, .int)) ?? 0
    }

    /// Absent on servers that do not compute it; Paperless-ngx still decides on every write.
    fileprivate mutating func userCanChange() throws -> Bool {
        try optional("user_can_change", .bool) ?? true
    }
}

extension Rule where Value: Sendable {
    /// `raw.get(…) or empty` in Python.
    fileprivate static func emptyIfFalsy(_ empty: Value, _ rule: Rule<Value>) -> Rule<Value> {
        Rule { $0.isTruthy ? try rule.read($0) : empty }
    }
}

extension Pattern {
    static func isHexColor(_ text: String, digits: [Int]) -> Bool {
        let bytes = text.utf8
        return bytes.first == UInt8(ascii: "#") && digits.contains(bytes.count - 1)
            && bytes.dropFirst().allSatisfy { $0.hexValue != nil }
    }
}

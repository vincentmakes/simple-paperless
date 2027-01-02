/// The filters of `GET /documents`, under the same names, for requests and answers. A port of `ViewFilters` in
/// `backend/app/schemas/saved_views.py`.
///
/// `nil` is "not set". An empty list, an empty text and `false` mean the same, and an explicit `null` is
/// refused. An answer contains only what is set.
struct ViewFilters: Sendable, Equatable {
    var query: String?
    var tagsAll: [Int]?
    var tagsAny: [Int]?
    var tagsNone: [Int]?
    var untagged: Bool?
    var correspondents: [Int]?
    var documentTypes: [Int]?
    var storagePaths: [Int]?
    var noCorrespondent: Bool?
    var noDocumentType: Bool?
    var noStoragePath: Bool?
    var createdFrom: Day?
    var createdTo: Day?
    var addedFrom: Day?
    var addedTo: Day?
    var inbox: Bool?

    init() {}

    /// Every filter with its name. A filter that is missing here would be missing in the answers.
    var json: JSONObject {
        let ids = { (ids: [Int]?) in ids.map { JSONValue.array($0.map(JSONValue.int)) } }
        let day = { (day: Day?) in day.map { JSONValue.string($0.description) } }
        var object = JSONObject()
        object["query"] = query.map(JSONValue.string)
        object["tags_all"] = ids(tagsAll)
        object["tags_any"] = ids(tagsAny)
        object["tags_none"] = ids(tagsNone)
        object["untagged"] = untagged.map(JSONValue.bool)
        object["correspondents"] = ids(correspondents)
        object["document_types"] = ids(documentTypes)
        object["storage_paths"] = ids(storagePaths)
        object["no_correspondent"] = noCorrespondent.map(JSONValue.bool)
        object["no_document_type"] = noDocumentType.map(JSONValue.bool)
        object["no_storage_path"] = noStoragePath.map(JSONValue.bool)
        object["created_from"] = day(createdFrom)
        object["created_to"] = day(createdTo)
        object["added_from"] = day(addedFrom)
        object["added_to"] = day(addedTo)
        object["inbox"] = inbox.map(JSONValue.bool)
        return object
    }
}

extension ViewFilters: RequestModel {
    init(reading fields: inout FieldReader) throws {
        query = try fields.optional("query", .string(trimmed: true, max: Limits.maxQueryLength))
        tagsAll = try fields.optional("tags_all", .distinctIDs)
        tagsAny = try fields.optional("tags_any", .distinctIDs)
        tagsNone = try fields.optional("tags_none", .distinctIDs)
        untagged = try fields.optional("untagged", .bool)
        correspondents = try fields.optional("correspondents", .distinctIDs)
        documentTypes = try fields.optional("document_types", .distinctIDs)
        storagePaths = try fields.optional("storage_paths", .distinctIDs)
        noCorrespondent = try fields.optional("no_correspondent", .bool)
        noDocumentType = try fields.optional("no_document_type", .bool)
        noStoragePath = try fields.optional("no_storage_path", .bool)
        createdFrom = try fields.optional("created_from", .date)
        createdTo = try fields.optional("created_to", .date)
        addedFrom = try fields.optional("added_from", .date)
        addedTo = try fields.optional("added_to", .date)
        inbox = try fields.optional("inbox", .bool)
    }
}

extension Rule where Value == [Int] {
    /// Without repetitions, and no longer than `GET /documents` accepts as a parameter.
    fileprivate static var distinctIDs: Rule<[Int]> {
        Rule<[Int]>.list(of: .id).map { $0.withoutRepetition() }
            .check("Value error, too many ids") { $0.fitsIntoAnIDList }
    }
}

extension [Int] {
    /// Whether they fit into one parameter of the document list, joined by commas.
    var fitsIntoAnIDList: Bool {
        reduce(-1) { $0 + 1 + String($1).utf8.count } <= Limits.maxIDListLength
    }
}

extension Sequence where Element: Hashable {
    /// The first of each, in the same order, `list(dict.fromkeys(…))` in Python.
    func withoutRepetition() -> [Element] {
        var seen: Set<Element> = []
        return filter { seen.insert($0).inserted }
    }
}

// ── How a view looks ─────────────────────────────────────────────────────────

extension Pattern {
    /// The name of a column or a grouping. The gateway bounds its form and does not know it: the client checks
    /// what it reads, and a new column needs no change here (`test_a_look_that_is_refused`).
    static let viewIdentifier = Pattern("^[a-z][a-z0-9_]{0,31}$") { text in
        let isLetter = { (byte: UInt8) in (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(byte) }
        return (1...32).contains(text.utf8.count) && isLetter(text.utf8.first!)
            && text.utf8.allSatisfy { isLetter($0) || $0.isASCIIDigit || $0 == UInt8(ascii: "_") }
    }
}

/// How the list looks while a view is open, for one user. Everything has to be said.
struct ViewDisplay: RequestModel, Equatable {
    static let maxIdentifiers = 40

    /// `nil`: not grouped.
    let groupBy: String?
    let storagePathFolders: Bool
    let nestedTags: Bool
    let columnOrder: [String]
    let hiddenColumns: [String]

    init(reading fields: inout FieldReader) throws {
        let identifier = Rule.string(pattern: .viewIdentifier)
        let identifiers = Rule.list(of: identifier, max: Self.maxIdentifiers)
            .check("Value error, an entry is there twice") { Set($0).count == $0.count }
        groupBy = try fields.required("group_by", .nullable(identifier))
        storagePathFolders = try fields.required("storage_path_folders", .strictBool)
        nestedTags = try fields.required("nested_tags", .strictBool)
        columnOrder = try fields.required("column_order", identifiers)
        hiddenColumns = try fields.required("hidden_columns", identifiers)
    }

    /// For the answer and for the settings: what is stored is built from what was validated, never from the
    /// request itself.
    var json: JSONValue {
        [
            "group_by": JSONValue(groupBy),
            "storage_path_folders": .bool(storagePathFolders),
            "nested_tags": .bool(nestedTags),
            "column_order": .array(columnOrder.map(JSONValue.string)),
            "hidden_columns": .array(hiddenColumns.map(JSONValue.string)),
        ]
    }
}

// ── Answers ──────────────────────────────────────────────────────────────────

/// A view as the web client sees it.
struct SavedView: Sendable {
    let id: Int
    let name: String
    let filters: ViewFilters
    /// `nil` when the view sorts in a way not offered here.
    let ordering: String?
    /// How many rules of the view have no counterpart here.
    let unsupported: Int
    let owner: Int?
    let userCanChange: Bool
    /// What can be read of the stored look. Only the list has it.
    var display: JSONObject?
    /// Whether this user opens the app with it. Only the list knows.
    var isDefault = false

    var json: JSONValue {
        var object: JSONObject = [
            "id": .int(id),
            "name": .string(name),
            "filters": .object(filters.json),
            "ordering": JSONValue(ordering),
            "unsupported": .int(unsupported),
            "owner": JSONValue(owner),
            "user_can_change": .bool(userCanChange),
        ]
        // These two are missing when there is nothing to say, never `null` or `false`
        // (`test_only_the_default_is_marked`, `test_a_default_that_marks_nothing`).
        object["display"] = display.map(JSONValue.object)
        if isDefault { object["is_default"] = true }
        return .object(object)
    }
}

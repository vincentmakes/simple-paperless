/// From the documents of Paperless-ngx to those of the gateway's API. A port of the part about documents
/// of `backend/app/services/mappers.py`, whose response models (`backend/app/schemas/documents.py`) are
/// checked here as well.
///
/// Whatever differs between versions of Paperless-ngx is dealt with here. To be called inside of
/// `PaperlessClient.mapped`.
enum DocumentMappers {
    /// One page of the list. `next` only says whether there is more; it is never followed, because it is an
    /// address made by the server, and would choose where the token goes
    /// (`test_the_whole_list_is_collected_page_by_page`).
    static func page(_ raw: JSONValue, page: Int, pageSize: Int) throws -> JSONValue {
        var fields = try reader(raw)
        return [
            "count": .int(try fields.required("count", .int)),
            "page": .int(page),
            "page_size": .int(pageSize),
            "has_next": .bool(try fields.required("next", .any).isTruthy),
            "results": .array(try fields.required("results", .list(of: Rule(row)))),
        ]
    }

    static func row(_ raw: JSONValue) throws -> JSONValue { .object(try rowFields(raw)) }

    static func detail(_ raw: JSONValue) throws -> JSONValue {
        var fields = try reader(raw)
        var detail = try rowFields(raw)
        detail["content"] = .string(try fields.valueOr("", "content", .string()))
        detail["notes"] = .array(try fields.valueOr([], "notes", .list(of: Rule(note))))
        return .object(detail)
    }

    private static func rowFields(_ raw: JSONValue) throws -> JSONObject {
        var fields = try reader(raw)
        var row: JSONObject = [:]
        row["id"] = .int(try fields.required("id", .int))
        row["title"] = .string(try fields.valueOr("", "title", .string()))
        row["correspondent"] = JSONValue(try fields.optionalOrNull("correspondent", .int))
        row["document_type"] = JSONValue(try fields.optionalOrNull("document_type", .int))
        // May be one that the user cannot see. Turned into null, it would look like "not filed"
        // (`test_a_storage_path_the_reader_may_not_see_stays_on_the_document`).
        row["storage_path"] = JSONValue(try fields.optionalOrNull("storage_path", .int))
        row["tags"] = .array(try fields.valueOr([], "tags", .list(of: .int)).map(JSONValue.int))
        row["created"] = JSONValue(try date(raw["created"])?.description)
        row["added"] = JSONValue(try fields.optionalOrNull("added", .timestamp)?.description)
        row["modified"] = JSONValue(try fields.optionalOrNull("modified", .timestamp)?.description)
        row["archive_serial_number"] = JSONValue(
            try fields.optionalOrNull("archive_serial_number", .int))
        row["original_file_name"] = JSONValue(
            try fields.optionalOrNull("original_file_name", .string()))
        row["archived_file_name"] = JSONValue(
            try fields.optionalOrNull("archived_file_name", .string()))
        row["page_count"] = JSONValue(try fields.optionalOrNull("page_count", .int))
        row["mime_type"] = JSONValue(try fields.optionalOrNull("mime_type", .string()))
        row["file_version"] = JSONValue(fileVersion(raw["versions"]))
        row["owner"] = JSONValue(try fields.optionalOrNull("owner", .int))
        // Absent on servers that do not compute it; Paperless-ngx still decides on every write.
        row["user_can_change"] = .bool(try fields.optional("user_can_change", .bool) ?? true)
        return row
    }

    /// A day from `YYYY-MM-DD` or from a time stamp, as older servers send.
    private static func date(_ value: JSONValue?) throws -> Day? {
        guard let text = value?.string, !text.isEmpty else { return nil }
        guard let day = Day(String(text.unicodeScalars.prefix(10))) else {
            throw ValidationFailure("Input should be a valid date")
        }
        return day
    }

    /// The newest version, whose file the server sends. They come newest first, and the document itself is one
    /// of them. Not worth an error when it cannot be read: the file is shown anyway
    /// (`test_the_file_is_that_of_the_newest_version`).
    private static func fileVersion(_ versions: JSONValue?) -> Int? {
        versions?.array?.first?["id"]?.int
    }

    private static func note(_ raw: JSONValue) throws -> JSONValue {
        var fields = try reader(raw)
        var user: String?
        // Older servers send the bare user id, which means nothing to a reader.
        if let author = raw["user"]?.object {
            var fields = FieldReader(author)
            user = try fields.optionalOrNull("username", .string())
        }
        return [
            "id": .int(try fields.required("id", .int)),
            "note": .string(try fields.valueOr("", "note", .string())),
            "created": JSONValue(try fields.optionalOrNull("created", .timestamp)?.description),
            "user": JSONValue(user),
        ]
    }

    /// How many documents each item has, from the selection data of the documents list.
    ///
    /// A kind that is missing or is no list is an error on purpose: without its counts, every item of it would
    /// look unused (`test_counts_from_a_server_that_does_not_send_them`).
    static func counts(_ raw: JSONValue) throws -> JSONValue {
        var fields = try reader(raw)
        var counts: JSONObject = [:]
        for kind in ["tags", "correspondents", "document_types", "storage_paths"] {
            let entries = try fields.required("selected_\(kind)", .list(of: .any))
            var ofKind: JSONObject = [:]
            for entry in entries {
                // A single entry that cannot be read is left out.
                guard let id = entry["id"]?.int, let count = entry["document_count"]?.int, count >= 0
                else { continue }
                ofKind[String(id)] = .int(count)
            }
            counts[kind] = .object(ofKind)
        }
        return .object(counts)
    }

    private static func reader(_ raw: JSONValue) throws -> FieldReader {
        guard let object = raw.object else { throw ValidationFailure("Input should be an object") }
        return FieldReader(object)
    }
}

extension Rule where Value == JSONValue {
    fileprivate static var any: Rule<JSONValue> { Rule { $0 } }
}

extension FieldReader {
    /// `raw.get(name) or default` in Python: anything empty counts as missing, not only `null`.
    fileprivate mutating func valueOr<Value: Sendable>(
        _ default: Value, _ name: String, _ rule: Rule<Value>
    ) throws -> Value {
        try optional(name, Rule<Value> { $0.isTruthy ? try rule.read($0) : `default` }) ?? `default`
    }
}

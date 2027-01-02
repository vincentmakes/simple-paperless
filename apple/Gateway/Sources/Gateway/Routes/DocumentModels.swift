// The bodies of the document routes, as in `backend/app/schemas/documents.py`.

private let maxTags = 500

/// Only what was sent goes upstream. `null` takes a correspondent, a type, a path or a number away; where
/// Python refuses it, it is refused here as well.
struct DocumentPatch: RequestModel {
    let changes: JSONObject

    init(reading fields: inout FieldReader) throws {
        var changes: JSONObject = [:]
        changes["title"] = try fields.optional("title", .name).map(JSONValue.string)
        for name in ["correspondent", "document_type", "storage_path"] {
            changes[name] = try fields.optional(name, .nullable(.id)).map { JSONValue($0) }
        }
        changes["tags"] = try fields.optional("tags", .list(of: .id, max: maxTags)).map(JSONValue.init(ids:))
        changes["created"] = try fields.optional("created", .date).map { .string($0.description) }
        changes["archive_serial_number"] = try fields.optional(
            "archive_serial_number", .nullable(.int(0...0xFFFF_FFFF))
        ).map { JSONValue($0) }
        // Strict, because it takes tags away: a "yes" or a 1 is a client's mistake, not a wish. It goes
        // upstream as sent, `false` included: the server takes the inbox tags from what the document has at
        // that moment, while a list from the client may be stale (`test_the_inbox_flag_goes_upstream_as_sent`).
        changes["remove_inbox_tags"] = try fields.optional("remove_inbox_tags", .strictBool)
            .map(JSONValue.bool)
        self.changes = changes
    }
}

/// One change to many documents, in the words of Paperless-ngx: its names of the methods are also the
/// values of `action`.
struct BulkEdit: Sendable {
    let documents: [Int]
    let method: String
    let parameters: JSONObject

    static let rule = Rule<BulkEdit>.tagged(
        by: "action",
        [
            "modify_tags": Rule<ModifyTags>.model.map {
                BulkEdit(
                    documents: $0.documents, method: "modify_tags",
                    parameters: [
                        "add_tags": JSONValue(ids: $0.addTags), "remove_tags": JSONValue(ids: $0.removeTags),
                    ])
            },
            "set_correspondent": Rule<SetCorrespondent>.model.map {
                BulkEdit(
                    documents: $0.documents, method: "set_correspondent",
                    parameters: ["correspondent": JSONValue($0.correspondent)])
            },
            "set_document_type": Rule<SetDocumentType>.model.map {
                BulkEdit(
                    documents: $0.documents, method: "set_document_type",
                    parameters: ["document_type": JSONValue($0.documentType)])
            },
            "set_storage_path": Rule<SetStoragePath>.model.map {
                BulkEdit(
                    documents: $0.documents, method: "set_storage_path",
                    parameters: ["storage_path": JSONValue($0.storagePath)])
            },
            "delete": Rule<DeleteDocuments>.model.map {
                BulkEdit(documents: $0.documents, method: "delete", parameters: [:])
            },
        ])
}

private struct ModifyTags: RequestModel {
    let documents: [Int]
    let addTags: [Int]
    let removeTags: [Int]

    init(reading fields: inout FieldReader) throws {
        documents = try fields.documents()
        addTags = try fields.optional("add_tags", .list(of: .id, max: maxTags)) ?? []
        removeTags = try fields.optional("remove_tags", .list(of: .id, max: maxTags)) ?? []
    }
}

private struct SetCorrespondent: RequestModel {
    let documents: [Int]
    let correspondent: Int?

    init(reading fields: inout FieldReader) throws {
        documents = try fields.documents()
        correspondent = try fields.required("correspondent", .nullable(.id))
    }
}

private struct SetDocumentType: RequestModel {
    let documents: [Int]
    let documentType: Int?

    init(reading fields: inout FieldReader) throws {
        documents = try fields.documents()
        documentType = try fields.required("document_type", .nullable(.id))
    }
}

private struct SetStoragePath: RequestModel {
    let documents: [Int]
    let storagePath: Int?

    init(reading fields: inout FieldReader) throws {
        documents = try fields.documents()
        storagePath = try fields.required("storage_path", .nullable(.id))
    }
}

private struct DeleteDocuments: RequestModel {
    let documents: [Int]

    init(reading fields: inout FieldReader) throws { documents = try fields.documents() }
}

struct RotateDocument: RequestModel {
    /// Clockwise, on top of how the pages stand now.
    let degrees: Int

    init(reading fields: inout FieldReader) throws {
        degrees = try fields.required("degrees", .one(of: [90, 180, 270]))
    }
}

extension FieldReader {
    fileprivate mutating func documents() throws -> [Int] {
        try required("documents", .list(of: .id, min: 1, max: 1000))
    }
}

extension JSONValue {
    fileprivate init(ids: [Int]) { self = .array(ids.map(JSONValue.int)) }
}

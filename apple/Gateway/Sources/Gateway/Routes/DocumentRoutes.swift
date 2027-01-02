import Foundation

/// A port of `backend/app/api/v1/documents.py`.
enum DocumentRoutes {
    static let all: [Route] = [
        .signedIn(.get, "/documents") { call, paperless in
            let list = try DocumentList(call.query)
            return .json(
                try await paperless.listDocuments(list.filters, page: list.page, pageSize: list.pageSize))
        },
        // Before `/documents/{document_id}`, which would take "counts" for an id.
        .signedIn(.get, "/documents/counts") { _, paperless in
            .json(try await paperless.countDocuments())
        },
        .signedIn(.post, "/documents/bulk-edit", body: .json) { call, paperless in
            let edit = try call.body(BulkEdit.rule)
            return accepted(
                try await paperless.bulkEdit(
                    edit.documents, method: edit.method, parameters: edit.parameters))
        },
        .signedIn(.get, "/documents/{document_id}") { call, paperless in
            .json(try await paperless.document(call.path("document_id", .id)))
        },
        .signedIn(.patch, "/documents/{document_id}", body: .json) { call, paperless in
            let id = try call.path("document_id", .id)
            return .json(try await paperless.updateDocument(id, call.body(as: DocumentPatch.self).changes))
        },
        // Passed on without a look at the type: Paperless-ngx skips whatever is no PDF without a word, so
        // the client offers it for PDFs only. What tells that it is done is `file_version`.
        .signedIn(.post, "/documents/{document_id}/rotate", body: .json) { call, paperless in
            let id = try call.path("document_id", .id)
            let degrees = try call.body(as: RotateDocument.self).degrees
            return accepted(try await paperless.rotateDocument(id, degrees: degrees))
        },
        // Paperless-ngx moves the document to its trash.
        .signedIn(.delete, "/documents/{document_id}") { call, paperless in
            try await paperless.deleteDocument(call.path("document_id", .id))
            return .noContent()
        },
    ]

    /// With a task id, Paperless-ngx has only queued the change: until that task is finished, the documents still
    /// show their old values. `null` when it is already done.
    private static func accepted(_ task: UUID?) -> GatewayResponse {
        .json(["task_id": JSONValue(task?.text)])
    }
}

/// The whole translation from the gateway's parameters of the list to those of Paperless-ngx. Anything else
/// in the query string goes nowhere, and is no error either
/// (`test_every_parameter_is_translated_and_nothing_else_is_forwarded`).
private struct DocumentList {
    let page: Int
    let pageSize: Int
    let filters: [(String, String)]

    /// Reads in the order in which Python declares the parameters, for the first mistake.
    init(_ query: Query) throws {
        page = try query.value("page", .int(1...1_000_000), default: 1)
        pageSize = try query.value("page_size", .int(1...500), default: 250)
        let ordering = try query.value("ordering", .documentOrdering)
        // Its length counts as sent, before the white space is taken off.
        let search = try query.value("query", .string(max: Limits.maxQueryLength))?.strippedAsInPython() ?? ""
        let tagsAll = try query.value("tags_all", .idList)
        let tagsAny = try query.value("tags_any", .idList)
        let tagsNone = try query.value("tags_none", .idList)
        let untagged = try query.value("untagged", .bool, default: false)
        let correspondents = try query.value("correspondents", .idList)
        let documentTypes = try query.value("document_types", .idList)
        let storagePaths = try query.value("storage_paths", .idList)
        let storagePathsNone = try query.value("storage_paths_none", .idList)
        let noCorrespondent = try query.value("no_correspondent", .bool, default: false)
        let noDocumentType = try query.value("no_document_type", .bool, default: false)
        let noStoragePath = try query.value("no_storage_path", .bool, default: false)
        let createdFrom = try query.value("created_from", .date)
        let createdTo = try query.value("created_to", .date)
        let addedFrom = try query.value("added_from", .date)
        let addedTo = try query.value("added_to", .date)
        let inbox = try query.value("inbox", .bool, default: false)

        let all: [(String, String?)] = [
            ("ordering", Self.upstreamOrdering(ordering, hasSearch: !search.isEmpty)),
            ("query", search.isEmpty ? nil : search),
            ("tags__id__all", tagsAll),
            ("tags__id__in", tagsAny),
            ("tags__id__none", tagsNone),
            ("is_tagged", untagged ? "false" : nil),
            ("correspondent__id__in", correspondents),
            ("correspondent__isnull", noCorrespondent ? "true" : nil),
            ("document_type__id__in", documentTypes),
            ("document_type__isnull", noDocumentType ? "true" : nil),
            ("storage_path__id__in", storagePaths),
            ("storage_path__id__none", storagePathsNone),
            ("storage_path__isnull", noStoragePath ? "true" : nil),
            ("created__date__gte", createdFrom?.description),
            ("created__date__lte", createdTo?.description),
            ("added__date__gte", addedFrom?.description),
            ("added__date__lte", addedTo?.description),
            ("is_in_inbox", inbox ? "true" : nil),
        ]
        filters = all.compactMap { name, value in value.map { (name, $0) } }
    }

    /// Without a search the id breaks ties. Many documents share a date, and rows that compare equal may come
    /// back in a different order for every page, so a client that loads all pages would see some documents
    /// twice and others never.
    ///
    /// The search index understands a single sort key only, so a search gets exactly what was asked for, and
    /// without an order the results stay ranked by relevance (`test_ordering`).
    private static func upstreamOrdering(_ ordering: String?, hasSearch: Bool) -> String? {
        hasSearch ? ordering : "\(ordering ?? DocumentOrdering.standard),-id"
    }
}

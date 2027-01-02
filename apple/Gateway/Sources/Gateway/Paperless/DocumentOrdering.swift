/// What the document list can be sorted by, in the list itself and in a saved view. `SORT_FIELDS` and `Ordering` in
/// `backend/app/schemas/common.py`.
enum DocumentOrdering {
    static let fields = [
        "created", "added", "modified", "title", "archive_serial_number", "correspondent__name",
        "document_type__name", "page_count",
    ]
    /// What the web interface of Paperless-ngx starts with, and what its server does without an order.
    static let standard = "-created"
}

extension Rule where Value == String {
    /// One of the fields; a leading `-` means descending. One key only.
    static var documentOrdering: Rule<String> {
        let fields = DocumentOrdering.fields
        return .string(
            pattern: Pattern("^-?(\(fields.joined(separator: "|")))$") { text in
                fields.contains(text.hasPrefix("-") ? String(text.dropFirst()) : text)
            })
    }
}

/// A port of `saved_view` in `backend/app/services/mappers.py`.
enum SavedViewMapper {
    static func savedView(_ raw: JSONValue) throws -> SavedView {
        guard let object = raw.object else { throw ValidationFailure("Input should be an object") }
        var fields = FieldReader(object)
        // Without the key this fails on purpose: a view that looks empty would be saved as empty
        // (`test_a_view_without_rules_in_the_answer_is_never_overwritten`).
        let rules = try filterRules(raw)
        return SavedView(
            id: try fields.required("id", .int),
            name: try fields.required("name", .string()),
            filters: rules.filters,
            ordering: ViewOrdering.read(
                field: object["sort_field"], reverse: object["sort_reverse"]?.isTruthy ?? false),
            unsupported: rules.carried.count,
            // Older servers say neither who owns a view nor whether it can be changed
            // (`test_the_whole_list_in_the_order_of_the_server`).
            owner: try fields.optionalOrNull("owner", .int),
            userCanChange: try fields.optional("user_can_change", .bool) ?? true)
    }

    /// The rules of a view alone, for a change that has to keep some of them.
    static func filterRules(_ raw: JSONValue) throws -> ViewRules.ReadResult {
        guard let rules = raw["filter_rules"] else {
            throw ValidationFailure("Field required", at: ["filter_rules"])
        }
        return try ViewRules.read(rules)
    }
}

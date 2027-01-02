/// Between the filters of this app and the filter rules of a Paperless-ngx saved view. A port of
/// `backend/app/services/view_rules.py`.
///
/// Pure functions. A client turns the rules into the parameters of a document list: rules of different types
/// all apply, several rules of a tag type or an "is one of" type form one list, and of any other type the last
/// rule wins.
///
/// A rule without an exact counterpart is *carried*: it is counted, and written back untouched with every
/// change of the filters, because Paperless-ngx replaces all rules at once. A rule that a later one of its type
/// overrides has no effect. It is left out, and so gone after the next change of the filters: kept, it would
/// come to life as soon as somebody removes the filter that overrides it.
enum ViewRules {
    /// The length of the column in Paperless-ngx.
    static let maxValueLength = 255

    /// The rule types of Paperless-ngx that have a counterpart here. It has about fifty.
    enum Kind: Int {
        case correspondent = 3
        case documentType = 4
        case inInbox = 5
        case tagsAll = 6
        case isTagged = 7
        case createdBefore = 8
        case createdAfter = 9
        case addedBefore = 13
        case addedAfter = 14
        case tagsNone = 17
        case query = 20
        case tagsAny = 22
        case storagePath = 25
        case correspondents = 26
        case documentTypes = 28
        case storagePaths = 30
        case createdTo = 43
        case createdFrom = 44
        case addedTo = 45
        case addedFrom = 46
    }

    /// One rule as it came. Type and value may be anything, since a carried rule goes back as it is.
    struct FilterRule: Sendable, Equatable {
        let type: JSONValue
        let value: JSONValue

        init(type: JSONValue, value: JSONValue) {
            self.type = type
            self.value = value
        }

        /// A value is a string or `null`, never a number or a boolean.
        init(_ kind: Kind, _ value: String?) {
            self.init(type: .int(kind.rawValue), value: JSONValue(value))
        }

        var json: JSONValue { ["rule_type": type, "value": value] }

        fileprivate var kind: Kind? {
            switch type {
            case .int(let number): Kind(rawValue: number)
            case .double(let number): Int(exactly: number).flatMap(Kind.init)
            default: nil
            }
        }
    }

    struct ReadResult: Sendable {
        let filters: ViewFilters
        let carried: [FilterRule]
    }

    // ── Which rule is which filter ───────────────────────────────────────────

    // In the order of Python's tables, in which the rules are written. Computed and not stored: a key path in
    // a global would have to be `Sendable`.

    private typealias Field<Value> = WritableKeyPath<ViewFilters, Value?>

    private static var lists: [(kind: Kind, field: Field<[Int]>)] {
        [
            (.tagsAll, \.tagsAll), (.tagsAny, \.tagsAny), (.tagsNone, \.tagsNone),
            (.correspondents, \.correspondents), (.documentTypes, \.documentTypes),
            (.storagePaths, \.storagePaths),
        ]
    }

    /// "Is this one", or without a value "is not set": the list filter and the flag.
    private static var singles: [(kind: Kind, list: Field<[Int]>, flag: Field<Bool>)] {
        [
            (.correspondent, \.correspondents, \.noCorrespondent),
            (.documentType, \.documentTypes, \.noDocumentType),
            (.storagePath, \.storagePaths, \.noStoragePath),
        ]
    }

    /// The filter, and how its inclusive limit is found from the value of the rule. The old rules, "before" and
    /// "after", exclude the day itself. They are read and never written.
    private static var dates: [(kind: Kind, field: Field<Day>, side: Side, isExclusive: Bool)] {
        [
            (.createdFrom, \.createdFrom, .from, false), (.createdAfter, \.createdFrom, .from, true),
            (.createdTo, \.createdTo, .to, false), (.createdBefore, \.createdTo, .to, true),
            (.addedFrom, \.addedFrom, .from, false), (.addedAfter, \.addedFrom, .from, true),
            (.addedTo, \.addedTo, .to, false), (.addedBefore, \.addedTo, .to, true),
        ]
    }

    private enum Side { case from, to }

    private static var flags: [(kind: Kind, field: Field<Bool>, spellings: [JSONValue])] {
        [
            (.isTagged, \.untagged, ["false", "0"]),
            // Paperless-ngx understands only this spelling here; any other leaves the list unfiltered.
            (.inInbox, \.inbox, ["true"]),
        ]
    }

    private static let isEmpty: [JSONValue] = [nil, ""]
    /// "Is set, whatever it is."
    private static let anyValue: JSONValue = "-1"

    // ── Reading ──────────────────────────────────────────────────────────────

    /// The filters these rules stand for, and the rules that no filter here stands for.
    ///
    /// Whatever is wrong with the value of a rule, the rule is carried: one view that cannot be read must not
    /// break the list (`test_a_value_that_cannot_be_read_is_carried`). Only what is no list of rules at all
    /// throws.
    static func read(_ raw: JSONValue) throws -> ReadResult {
        let rules = try parseRules(raw)
        var last: [Slot: Int] = [:]
        for (index, rule) in rules.enumerated() {
            if let slot = Slot(rule) { last[slot] = index }
        }
        var filters = ViewFilters()
        var carried: Set<Int> = []
        var listed: Set<Field<[Int]>> = []

        for (kind, field) in lists {
            let found = rules.enumerated().filter { $0.element.kind == kind }
                .map { (index: $0.offset, ids: parseIDs($0.element.value)) }
            if !found.isEmpty { listed.insert(field) }
            let ids = found.flatMap { $0.ids ?? [] }.withoutRepetition()
            guard ids.fitsIntoAnIDList else {
                carried.formUnion(found.map(\.index))
                continue
            }
            carried.formUnion(found.filter { $0.ids == nil }.map(\.index))
            if !ids.isEmpty { filters[keyPath: field] = ids }
        }

        let listKinds = Set(lists.map(\.kind))
        for (index, rule) in rules.enumerated() {
            if let kind = rule.kind, listKinds.contains(kind) { continue }
            // Not the last of its type: without effect, and not carried either
            // (`test_of_a_type_with_one_value_the_last_rule_wins`).
            if let slot = Slot(rule), last[slot] != index { continue }
            if !readSingle(rule, into: &filters, listed: listed) { carried.insert(index) }
        }
        return ReadResult(filters: filters, carried: carried.sorted().map { rules[$0] })
    }

    private static func parseRules(_ raw: JSONValue) throws -> [FilterRule] {
        let list: [JSONValue]
        switch raw {
        case .array(let values): list = values
        // Python goes through whatever can be gone through, and in these two there is nothing.
        case .object([:]), .string(""): list = []
        default: throw ValidationFailure("Input should be a valid list", at: ["filter_rules"])
        }
        return try list.map { entry in
            guard let type = entry["rule_type"], let value = entry["value"] else {
                throw ValidationFailure("Field required", at: ["filter_rules"])
            }
            guard type.array == nil, type.object == nil else {
                throw ValidationFailure("Input should be a valid integer", at: ["filter_rules"])
            }
            return FilterRule(type: type, value: value)
        }
    }

    /// What the last rule wins. There is none for a type where this is not decided here.
    private struct Slot: Hashable {
        let kind: Kind
        /// "Is this one" and "is (not) set" are two parameters, and both apply.
        let isState: Bool

        init?(_ rule: FilterRule) {
            guard let kind = rule.kind else { return nil }
            self.kind = kind
            switch kind {
            case .correspondent, .documentType, .storagePath:
                isState = (isEmpty + [anyValue]).contains(rule.value)
            case .tagsAll, .tagsAny, .tagsNone, .correspondents, .documentTypes, .storagePaths:
                return nil
            default:
                isState = false
            }
        }
    }

    /// Adds the filter of one rule; false when there is none.
    ///
    /// - Parameter listed: The filters for which the view has list rules, readable or not.
    private static func readSingle(
        _ rule: FilterRule, into filters: inout ViewFilters, listed: Set<Field<[Int]>>
    ) -> Bool {
        guard let kind = rule.kind else { return false }
        if let (_, list, flag) = singles.first(where: { $0.kind == kind }) {
            if isEmpty.contains(rule.value) {
                filters[keyPath: flag] = true
                return true
            }
            // Next to an "is one of" list both would have to hold, which one list cannot say
            // (`test_a_single_value_next_to_a_list_is_carried`).
            guard let ids = parseIDs(rule.value), ids.count == 1, !listed.contains(list) else { return false }
            filters[keyPath: list] = ids
            return true
        }
        if let (_, field, spellings) = flags.first(where: { $0.kind == kind }) {
            guard spellings.contains(rule.value) else { return false }
            filters[keyPath: field] = true
            return true
        }
        if let (_, field, side, isExclusive) = dates.first(where: { $0.kind == kind }) {
            guard var day = rule.value.string.flatMap({ Day($0) }) else { return false }
            if isExclusive {
                guard let neighbour = side == .from ? day.next : day.previous else { return false }
                day = neighbour
            }
            // The old exclusive and the new inclusive rule can both be there: the narrower one counts.
            if let other = filters[keyPath: field] {
                day = side == .from ? max(day, other) : min(day, other)
            }
            filters[keyPath: field] = day
            return true
        }
        if kind == .query, let query = rule.value.string?.strippedAsPythonDoes(), !query.isEmpty,
            query.unicodeScalars.count <= Limits.maxQueryLength
        {
            filters.query = query
            return true
        }
        return false
    }

    /// The ids in a value, which can hold several; `nil` unless every one is a valid id.
    private static func parseIDs(_ value: JSONValue) -> [Int]? {
        guard let text = value.string, Pattern.idList.matches(text) else { return nil }
        let ids = text.utf8.split(separator: UInt8(ascii: ",")).compactMap {
            Int(String(decoding: $0, as: UTF8.self))
        }
        return ids.allSatisfy { (1...Limits.maxID).contains($0) } ? ids : nil
    }

    // ── Writing ──────────────────────────────────────────────────────────────

    /// Refuses what no rules can express, before anything is asked of Paperless-ngx
    /// (`test_filters_a_view_cannot_hold`).
    static func check(_ filters: ViewFilters) throws {
        if (filters.query ?? "").unicodeScalars.count > maxValueLength {
            throw refused("query", "A saved search can have at most \(maxValueLength) characters.")
        }
        if filters.inbox == true, filters.tagsAny?.isEmpty == false {
            throw refused("inbox", "The inbox filter cannot be saved together with 'any of' tags.")
        }
    }

    /// The complete rules of a view.
    ///
    /// The inbox is written as "any of the inbox tags", never as rule 5. That is Paperless-ngx's own rule for
    /// it, but its web interface sends that in a form its server ignores, and would show every document
    /// (`test_the_inbox_is_written_as_its_tags`).
    ///
    /// - Parameter inboxTags: Needed when the filter `inbox` is set.
    static func write(
        _ filters: ViewFilters, carried: [FilterRule] = [], inboxTags: [Int] = []
    ) throws -> [FilterRule] {
        try check(filters)
        var rules: [FilterRule] = []
        if let query = filters.query, !query.isEmpty { rules.append(FilterRule(.query, query)) }
        for (kind, field) in lists {
            rules += (filters[keyPath: field] ?? []).map { FilterRule(kind, String($0)) }
        }
        if filters.inbox == true {
            guard !inboxTags.isEmpty else {
                throw refused("inbox", "There is no inbox tag, so this filter cannot be saved.")
            }
            rules += inboxTags.map { FilterRule(.tagsAny, String($0)) }
        }
        if filters.untagged == true { rules.append(FilterRule(.isTagged, "false")) }
        for (kind, _, flag) in singles where filters[keyPath: flag] == true {
            rules.append(FilterRule(kind, nil))
        }
        for (kind, field, _, isExclusive) in dates where !isExclusive {
            if let day = filters[keyPath: field] { rules.append(FilterRule(kind, day.description)) }
        }
        // The carried ones first: where a type has two rules, the last wins, and that is the new one
        // (`test_a_new_filter_wins_over_a_carried_rule_of_its_type`).
        return carried + rules
    }

    private static func refused(_ field: String, _ message: String) -> ApiError {
        ApiError(400, "validation_error", message, fields: [field: [message]])
    }
}

/// The order of a view, which is two fields in Paperless-ngx and one text here.
enum ViewOrdering {
    /// What the document list can be sorted by; a leading "-" means descending.
    // MERGE: replace by the sort fields of the document list, if its port defines them.
    static let sortFields = [
        "created", "added", "modified", "title", "archive_serial_number", "correspondent__name",
        "document_type__name", "page_count",
    ]
    /// What the web interface of Paperless-ngx starts with, and what its server does without an order.
    static let standard = "-created"

    // MERGE: replace by the rule of the document list, if its port defines one.
    static let rule = Rule.string(
        pattern: Pattern("^-?(\(sortFields.joined(separator: "|")))$") { text in
            sortFields.contains(text.hasPrefix("-") ? String(text.dropFirst()) : text)
        })

    /// `nil` for the server's default order and for one that is not offered here.
    static func read(field: JSONValue?, reverse: Bool) -> String? {
        guard let field = field?.string, sortFields.contains(field) else { return nil }
        return reverse ? "-\(field)" : field
    }

    static func write(_ ordering: String) -> JSONObject {
        let isReverse = ordering.hasPrefix("-")
        return [
            "sort_field": .string(isReverse ? String(ordering.dropFirst()) : ordering),
            "sort_reverse": .bool(isReverse),
        ]
    }
}

extension Day: Comparable {
    static func < (one: Day, other: Day) -> Bool {
        (one.year, one.month, one.day) < (other.year, other.month, other.day)
    }

    /// `nil` after the last day there is, 9999-12-31.
    fileprivate var next: Day? {
        Day(year: year, month: month, day: day + 1) ?? Day(year: year, month: month + 1, day: 1)
            ?? Day(year: year + 1, month: 1, day: 1)
    }

    /// `nil` before the first day there is, 0001-01-01.
    fileprivate var previous: Day? {
        if day > 1 { return Day(year: year, month: month, day: day - 1) }
        if month == 1 { return Day(year: year - 1, month: 12, day: 31) }
        return (28...31).reversed().lazy.compactMap { Day(year: year, month: month - 1, day: $0) }.first
    }
}

extension String {
    /// Python's `str.strip()`, which takes four separators (U+001C to U+001F) for white space that Pydantic's
    /// `strip_whitespace` does not.
    fileprivate func strippedAsPythonDoes() -> String {
        let isSpace = { (scalar: Unicode.Scalar) in
            scalar.properties.isWhitespace || (0x1C...0x1F).contains(scalar.value)
        }
        let rest = unicodeScalars.drop(while: isSpace)
        return rest.lastIndex { !isSpace($0) }.map { String(rest[...$0]) } ?? ""
    }
}

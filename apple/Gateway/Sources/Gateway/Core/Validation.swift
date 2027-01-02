/// Why a value of a request is refused, and where it is.
struct ValidationFailure: Error, Equatable {
    /// From the outside in: `["filters", "tags_all", "0"]`.
    var location: [String] = []
    /// Ours or Pydantic's words. Never the value itself: at sign-in that is a password.
    let reason: String

    init(_ reason: String, at location: [String] = []) {
        self.reason = reason
        self.location = location
    }

    func inside(_ part: String) -> ValidationFailure {
        ValidationFailure(reason, at: [part] + location)
    }

    /// As `first_validation_message` in `backend/app/core/errors.py` says it.
    var apiError: ApiError {
        .invalidRequest(location.isEmpty ? reason : "\(location.joined(separator: ".")): \(reason)")
    }
}

/// How one value is read, and what it may be. Rules are put together from smaller ones:
/// `.list(of: .id, max: 500)`, `.nullable(.id)`.
///
/// The same rules read JSON bodies, query parameters, path parameters and form fields; the last three hand
/// over a `.string`. They are as lenient as Pydantic's: `"3"` and `3.0` are an `.int`. That is no favour
/// to anybody, but what a query parameter needs, and what the recorded answers rely on.
///
/// The first failure is thrown. So read the values in the order in which Python declares them, because its
/// gateway reports the first one as well.
struct Rule<Value>: Sendable {
    let read: @Sendable (JSONValue) throws -> Value

    init(_ read: @escaping @Sendable (JSONValue) throws -> Value) {
        self.read = read
    }

    func map<Other>(_ change: @escaping @Sendable (Value) throws -> Other) -> Rule<Other> {
        Rule<Other> { try change(read($0)) }
    }

    /// One more condition on a value that has been read.
    func check(_ reason: String, _ isGood: @escaping @Sendable (Value) -> Bool) -> Rule<Value> {
        map { value in
            guard isGood(value) else { throw ValidationFailure(reason) }
            return value
        }
    }

    /// `null` is a value of its own, such as "without a correspondent". It is not the same as a field that
    /// was not sent; see `FieldReader.optional`.
    static func nullable<Wrapped>(_ rule: Rule<Wrapped>) -> Rule<Wrapped?>
    where Value == Wrapped? {
        Rule { $0 == .null ? nil : try rule.read($0) }
    }
}

/// A body with a fixed set of fields, as `RequestModel` in `backend/app/schemas/common.py`.
protocol RequestModel {
    /// Reads every field it knows, in the order in which Python declares them. Any other field that was
    /// sent is refused afterwards.
    init(reading fields: inout FieldReader) throws
}

/// The fields of one object. What was asked for is known; the rest is refused.
struct FieldReader {
    private let object: JSONObject
    private var known: Set<String> = []

    init(_ object: JSONObject) { self.object = object }

    /// A field that has to be there.
    mutating func required<Value>(_ name: String, _ rule: Rule<Value>) throws -> Value {
        guard let value = try optional(name, rule) else {
            throw ValidationFailure("Field required", at: [name])
        }
        return value
    }

    /// `nil` when the field was not sent. An explicit `null` is refused, unless the rule is `.nullable(…)`:
    /// then the result has two levels, `nil` for "not sent" and `.some(nil)` for `null`. A `PATCH` needs
    /// that difference, since only what was sent goes upstream.
    mutating func optional<Value>(_ name: String, _ rule: Rule<Value>) throws -> Value? {
        known.insert(name)
        guard let value = object[name] else { return nil }
        do {
            return .some(try rule.read(value))
        } catch let failure as ValidationFailure {
            throw failure.inside(name)
        }
    }

    /// For a field where `null` and "not sent" are the same, `x: … | None = None` in Python.
    mutating func optionalOrNull<Value>(_ name: String, _ rule: Rule<Value>) throws -> Value? {
        try optional(name, .nullable(rule)) ?? nil
    }

    fileprivate func refuseTheRest() throws {
        if let stranger = object.entries.first(where: { !known.contains($0.key) }) {
            throw ValidationFailure("Extra inputs are not permitted", at: [stranger.key])
        }
    }
}

extension Rule where Value: RequestModel {
    /// An object with exactly the fields of a model.
    static var model: Rule<Value> {
        Rule { json in
            guard case .object(let object) = json else {
                throw ValidationFailure(
                    "Input should be a valid dictionary or object to extract fields from")
            }
            var fields = FieldReader(object)
            let model = try Value(reading: &fields)
            try fields.refuseTheRest()
            return model
        }
    }
}

extension Rule {
    /// The first of several rules that fits, `A | B` in Python. If none does, the failure is that of the
    /// first one, with its name in front, since Pydantic lists them in this order.
    static func first(of rules: [(name: String, rule: Rule<Value>)]) -> Rule<Value> {
        Rule { json in
            var first: ValidationFailure?
            for (name, rule) in rules {
                do {
                    return try rule.read(json)
                } catch let failure as ValidationFailure {
                    if first == nil { first = failure.inside(name) }
                }
            }
            throw first ?? ValidationFailure("Input is not valid")
        }
    }

    /// Objects of which one field says what the others are, `Field(discriminator=…)` in Python. The model
    /// does not get to see that field.
    static func tagged(
        by field: String, _ rules: KeyValuePairs<String, Rule<Value>>
    ) -> Rule<Value> {
        // `KeyValuePairs` for the order of the names in the message.
        let known = rules.map { "'\($0.key)'" }.joined(separator: ", ")
        let byTag = Dictionary(uniqueKeysWithValues: rules.map { ($0.key, $0.value) })
        return Rule { json in
            guard case .object(var object) = json else {
                throw ValidationFailure(
                    "Input should be a valid dictionary or object to extract fields from")
            }
            guard let value = object[field] else {
                throw ValidationFailure("Unable to extract tag using discriminator '\(field)'")
            }
            guard let tag = value.string, let rule = byTag[tag] else {
                throw ValidationFailure(
                    "Input tag found using '\(field)' does not match any of the expected tags: \(known)")
            }
            object[field] = nil
            do {
                return try rule.read(.object(object))
            } catch let failure as ValidationFailure {
                throw failure.inside(tag)
            }
        }
    }
}

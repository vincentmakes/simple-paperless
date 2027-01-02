/// How the mappers read the objects of Paperless-ngx, which are less exact than the bodies of the web client.
extension FieldReader {
    /// The fields of one object in an answer.
    init(of raw: JSONValue) throws {
        guard let object = raw.object else { throw ValidationFailure("Input should be an object") }
        self.init(object)
    }

    /// `raw.get(name) or default` in Python: anything empty counts as missing, not only `null`.
    mutating func valueOr<Value: Sendable>(
        _ default: Value, _ name: String, _ rule: Rule<Value>
    ) throws -> Value {
        try optional(name, Rule<Value> { $0.isTruthy ? try rule.read($0) : `default` }) ?? `default`
    }

    /// From `YYYY-MM-DD` or from a time stamp, as older servers send, of which only the day counts.
    mutating func day(_ name: String) throws -> Day? {
        try optional(
            name,
            Rule<Day?> { raw in
                guard let text = raw.string, !text.isEmpty else { return nil }
                guard let day = Day(String(text.unicodeScalars.prefix(10))) else {
                    throw ValidationFailure("Input should be a valid date")
                }
                return day
            }) ?? nil
    }

    /// Absent on servers that do not compute it; Paperless-ngx still decides on every write.
    mutating func userCanChange() throws -> Bool { try optional("user_can_change", .bool) ?? true }
}

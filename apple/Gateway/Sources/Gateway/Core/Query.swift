/// The query string of a request, decoded.
///
/// A parameter that no route asks for has no effect and goes nowhere, as in the Python gateway
/// (`test_every_parameter_is_translated_and_nothing_else_is_forwarded`). So there is deliberately no way to
/// get all of them.
struct Query: Sendable {
    private let pairs: [(name: String, value: String)]

    init(_ text: String) {
        pairs = text.split(separator: "&").map { pair in
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            return (
                String(parts[0]).percentDecoded(plusIsSpace: true),
                parts.count > 1 ? String(parts[1]).percentDecoded(plusIsSpace: true) : ""
            )
        }
    }

    /// `nil` when the parameter is not there. One without a value is there, and empty. The last one counts
    /// if there are several.
    func value<Value>(_ name: String, _ rule: Rule<Value>) throws -> Value? {
        guard let text = pairs.last(where: { $0.name == name })?.value else { return nil }
        do {
            return try rule.read(.string(text))
        } catch let failure as ValidationFailure {
            throw failure.inside(name).apiError
        }
    }

    func value<Value>(_ name: String, _ rule: Rule<Value>, default: Value) throws -> Value {
        try value(name, rule) ?? `default`
    }
}

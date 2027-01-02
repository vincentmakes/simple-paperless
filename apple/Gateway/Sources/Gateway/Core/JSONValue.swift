import Foundation

/// A JSON value as it was sent.
///
/// Not `JSONSerialization`: it loses the order of the keys, out of which the first message of an error is
/// taken, and on Apple's systems a `true` cannot be told from a 1 reliably. And not `Codable`: its
/// encoder leaves out what is `nil`, while the web client expects `null`. Above all, the settings of a user
/// go back to Paperless-ngx as they came, so nothing in them may be lost on the way.
enum JSONValue: Sendable, Equatable {
    case null
    case bool(Bool)
    case int(Int)
    /// A whole number that does not fit into an `Int`, as it was written.
    case bigInt(String)
    /// Always finite when it was parsed.
    case double(Double)
    case string(String)
    case array([JSONValue])
    case object(JSONObject)
}

/// Not `ExpressibleByNilLiteral`: then `condition ? value : nil` could be the JSON value `null` where an empty
/// optional is meant, and nobody would notice. Write `.null`.
extension JSONValue: ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral, ExpressibleByStringLiteral,
    ExpressibleByArrayLiteral, ExpressibleByDictionaryLiteral
{
    init(booleanLiteral value: Bool) { self = .bool(value) }
    init(integerLiteral value: Int) { self = .int(value) }
    init(stringLiteral value: String) { self = .string(value) }
    init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    init(dictionaryLiteral elements: (String, JSONValue)...) { self = .object(JSONObject(elements)) }

    /// `null` for a missing value: a field of an answer that has nothing in it is there all the same.
    init(_ value: Int?) { self = value.map(JSONValue.int) ?? .null }
    init(_ value: String?) { self = value.map(JSONValue.string) ?? .null }
    init(_ values: [Int]) { self = .array(values.map(JSONValue.int)) }
    init(_ values: [String]) { self = .array(values.map(JSONValue.string)) }
}

// Reading without an error: each is `nil` when the value has another type. A `true` is no number here,
// unlike in Python, where it has to be excluded by hand.
extension JSONValue {
    subscript(key: String) -> JSONValue? { object?[key] }

    var object: JSONObject? { if case .object(let value) = self { value } else { nil } }
    var array: [JSONValue]? { if case .array(let value) = self { value } else { nil } }
    var string: String? { if case .string(let value) = self { value } else { nil } }
    var int: Int? { if case .int(let value) = self { value } else { nil } }
    var bool: Bool? { if case .bool(let value) = self { value } else { nil } }

    /// What `if value:` means in Python, for the places where the mappers say `value or something`.
    var isTruthy: Bool {
        switch self {
        case .null: false
        case .bool(let value): value
        case .int(let value): value != 0
        case .bigInt: true
        case .double(let value): value != 0
        case .string(let value): !value.isEmpty
        case .array(let value): !value.isEmpty
        case .object(let value): !value.isEmpty
        }
    }

    /// For `value or something` itself: `value?.ifTruthy ?? something`.
    var ifTruthy: JSONValue? { isTruthy ? self : nil }
}

/// An object that keeps the order of its keys. Setting a key that is there leaves it in its place.
///
/// Two objects are equal when they have the same entries, in whatever order.
struct JSONObject: Sendable, Equatable, ExpressibleByDictionaryLiteral, Sequence {
    /// Compared by bytes. For Swift, `é` in one code point and in two are the same text, and one of two
    /// such keys in the settings of a user would be lost.
    private struct ExactText: Hashable {
        let text: String

        static func == (one: ExactText, other: ExactText) -> Bool {
            one.text.utf8.elementsEqual(other.text.utf8)
        }

        func hash(into hasher: inout Hasher) {
            for byte in text.utf8 { hasher.combine(byte) }
        }
    }

    private(set) var entries: [(key: String, value: JSONValue)] = []
    private var positions: [ExactText: Int] = [:]

    init() {}

    /// As in Python, the last one counts if a key is there twice.
    init(_ pairs: some Sequence<(String, JSONValue)>) {
        for (key, value) in pairs { self[key] = value }
    }

    init(dictionaryLiteral elements: (String, JSONValue)...) { self.init(elements) }

    var isEmpty: Bool { entries.isEmpty }
    var count: Int { entries.count }

    subscript(key: String) -> JSONValue? {
        get { positions[ExactText(text: key)].map { entries[$0].value } }
        set {
            let position = positions[ExactText(text: key)]
            switch (position, newValue) {
            case (let position?, let value?):
                entries[position].value = value
            case (nil, let value?):
                positions[ExactText(text: key)] = entries.count
                entries.append((key, value))
            case (let position?, nil):
                entries.remove(at: position)
                positions = [:]
                for (index, entry) in entries.enumerated() { positions[ExactText(text: entry.key)] = index }
            case (nil, nil):
                break
            }
        }
    }

    func makeIterator() -> IndexingIterator<[(key: String, value: JSONValue)]> {
        entries.makeIterator()
    }

    static func == (one: JSONObject, other: JSONObject) -> Bool {
        one.count == other.count && one.entries.allSatisfy { other[$0.key] == $0.value }
    }
}

extension JSONValue {
    func encoded() -> Data {
        var bytes: [UInt8] = []
        write(to: &bytes)
        return Data(bytes)
    }

    private func write(to bytes: inout [UInt8]) {
        switch self {
        case .null: bytes += "null".utf8
        case .bool(let value): bytes += (value ? "true" : "false").utf8
        case .int(let value): bytes += String(value).utf8
        case .bigInt(let digits): bytes += digits.utf8
        case .double(let value): bytes += (value.isFinite ? String(value) : "null").utf8
        case .string(let value): Self.write(value, to: &bytes)
        case .array(let values):
            bytes.append(UInt8(ascii: "["))
            for (index, value) in values.enumerated() {
                if index > 0 { bytes.append(UInt8(ascii: ",")) }
                value.write(to: &bytes)
            }
            bytes.append(UInt8(ascii: "]"))
        case .object(let object):
            bytes.append(UInt8(ascii: "{"))
            for (index, entry) in object.entries.enumerated() {
                if index > 0 { bytes.append(UInt8(ascii: ",")) }
                Self.write(entry.key, to: &bytes)
                bytes.append(UInt8(ascii: ":"))
                entry.value.write(to: &bytes)
            }
            bytes.append(UInt8(ascii: "}"))
        }
    }

    private static func write(_ text: String, to bytes: inout [UInt8]) {
        bytes.append(UInt8(ascii: "\""))
        for byte in text.utf8 {
            switch byte {
            case UInt8(ascii: "\""): bytes += #"\""#.utf8
            case UInt8(ascii: "\\"): bytes += #"\\"#.utf8
            case UInt8(ascii: "\n"): bytes += #"\n"#.utf8
            case UInt8(ascii: "\r"): bytes += #"\r"#.utf8
            case UInt8(ascii: "\t"): bytes += #"\t"#.utf8
            case 0..<32:
                bytes += (byte < 16 ? #"\u000"# : #"\u00"#).utf8
                bytes += String(byte, radix: 16).utf8
            default: bytes.append(byte)
            }
        }
        bytes.append(UInt8(ascii: "\""))
    }
}

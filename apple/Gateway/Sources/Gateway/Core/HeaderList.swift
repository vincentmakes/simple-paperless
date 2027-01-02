/// HTTP headers in the order in which they are sent. Names are compared without regard to case.
public struct HeaderList: Sendable, Equatable, ExpressibleByDictionaryLiteral {
    public struct Field: Sendable, Equatable {
        public let name: String
        public let value: String

        public init(_ name: String, _ value: String) {
            self.name = name
            self.value = value
        }
    }

    public private(set) var fields: [Field]

    public init(_ fields: [Field] = []) {
        self.fields = fields
    }

    public init(dictionaryLiteral elements: (String, String)...) {
        fields = elements.map { Field($0, $1) }
    }

    /// The first value with this name. Setting it replaces every one.
    public subscript(name: String) -> String? {
        get { fields.first { Self.same($0.name, name) }?.value }
        set {
            let position = fields.firstIndex { Self.same($0.name, name) } ?? fields.endIndex
            fields.removeAll { Self.same($0.name, name) }
            if let newValue { fields.insert(Field(name, newValue), at: position) }
        }
    }

    /// Adds a field and keeps those that have the same name already.
    public mutating func append(_ name: String, _ value: String) {
        fields.append(Field(name, value))
    }

    /// Adds the fields whose names are not there yet.
    public mutating func fill(from others: HeaderList) {
        for field in others.fields where self[field.name] == nil { fields.append(field) }
    }

    /// The type in `Content-Type`, without its parameters and in lower case; empty if there is none.
    var mediaType: String {
        (self["Content-Type"] ?? "").prefix { $0 != ";" }.lowercased().trimmingWhitespace()
    }

    private static func same(_ one: String, _ other: String) -> Bool {
        one.lowercased() == other.lowercased()
    }
}

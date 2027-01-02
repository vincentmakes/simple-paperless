// Rules that only the documents need so far.

/// `SORT_FIELDS` in `backend/app/schemas/common.py`.
private let sortFields = [
    "created", "added", "modified", "title", "archive_serial_number", "correspondent__name",
    "document_type__name", "page_count",
]

extension Rule where Value == String {
    /// What the document list can be sorted by; a leading `-` means descending. One key only.
    static var documentOrdering: Rule<String> {
        .string(
            pattern: Pattern("^-?(\(sortFields.joined(separator: "|")))$") { text in
                sortFields.contains(text.hasPrefix("-") ? String(text.dropFirst()) : text)
            })
    }
}

extension String {
    /// As `str.strip()`. It takes four control characters for white space that Pydantic does not.
    func strippedAsInPython() -> String {
        let isSpace = { (scalar: Unicode.Scalar) in
            scalar.properties.isWhitespace || (0x1C...0x1F).contains(scalar.value)
        }
        guard let first = unicodeScalars.firstIndex(where: { !isSpace($0) }),
            let last = unicodeScalars.lastIndex(where: { !isSpace($0) })
        else { return "" }
        return String(unicodeScalars[first...last])
    }
}

/// A point in time out of an answer of Paperless-ngx, in the form in which Pydantic writes it: the offset
/// zero is a `Z`, a fraction has six digits. The offset stays what it is, so no `Date`, which has none.
struct Timestamp: Sendable, Equatable, CustomStringConvertible {
    let description: String

    /// An ISO 8601 time as Pydantic reads it, or a day alone. Not a number of seconds since 1970, which
    /// Pydantic takes as well: Paperless-ngx has never sent one.
    init?(_ text: String) {
        let bytes = Array(text.utf8)
        guard bytes.count >= 10, let day = Day(String(decoding: bytes[..<10], as: UTF8.self)) else {
            return nil
        }
        guard bytes.count > 10 else {
            description = "\(day)T00:00:00"
            return
        }
        guard "Tt _".utf8.contains(bytes[10]) else { return nil }

        var rest = bytes[11...]
        guard let hour = Self.number(below: 24, from: &rest), Self.take(":", from: &rest),
            let minute = Self.number(below: 60, from: &rest)
        else { return nil }
        var second = "00"
        var fraction = ""
        if Self.take(":", from: &rest) {
            guard let sent = Self.number(below: 60, from: &rest) else { return nil }
            second = sent
            if Self.take(".", from: &rest) || Self.take(",", from: &rest) {
                let digits = rest.prefix(while: \.isASCIIDigit)
                guard !digits.isEmpty else { return nil }
                rest = rest.dropFirst(digits.count)
                // What comes after the microseconds is cut off.
                let micros = String(decoding: digits.prefix(6), as: UTF8.self)
                fraction = micros + String(repeating: "0", count: 6 - micros.count)
            }
        }
        guard let zone = Self.zone(rest) else { return nil }
        let end = fraction.allSatisfy { $0 == "0" } ? "" : ".\(fraction)"
        description = "\(day)T\(hour):\(minute):\(second)\(end)\(zone)"
    }

    /// Empty for a time without a zone, `nil` for what is none.
    private static func zone(_ text: ArraySlice<UInt8>) -> String? {
        var rest = text
        if rest.isEmpty { return "" }
        if take("Z", from: &rest) || take("z", from: &rest) { return rest.isEmpty ? "Z" : nil }
        let sign: String
        if take("+", from: &rest) {
            sign = "+"
        } else if take("-", from: &rest) || take("\u{2212}", from: &rest) {
            sign = "-"
        } else {
            return nil
        }
        guard let hours = number(below: 24, from: &rest) else { return nil }
        _ = take(":", from: &rest)
        guard let minutes = number(below: 60, from: &rest), rest.isEmpty else { return nil }
        return hours == "00" && minutes == "00" ? "Z" : "\(sign)\(hours):\(minutes)"
    }

    private static func take(_ text: String, from rest: inout ArraySlice<UInt8>) -> Bool {
        guard rest.starts(with: text.utf8) else { return false }
        rest = rest.dropFirst(text.utf8.count)
        return true
    }

    /// Exactly two digits.
    private static func number(below limit: Int, from rest: inout ArraySlice<UInt8>) -> String? {
        let digits = rest.prefix(2)
        guard digits.count == 2, digits.allSatisfy(\.isASCIIDigit) else { return nil }
        let text = String(decoding: digits, as: UTF8.self)
        guard let value = Int(text), value < limit else { return nil }
        rest = rest.dropFirst(2)
        return text
    }
}

extension Rule where Value == Timestamp {
    static var timestamp: Rule<Timestamp> {
        Rule { json in
            guard let time = json.string.flatMap(Timestamp.init) else {
                throw ValidationFailure("Input should be a valid datetime")
            }
            return time
        }
    }
}

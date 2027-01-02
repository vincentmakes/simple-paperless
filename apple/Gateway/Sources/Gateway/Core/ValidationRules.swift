import Foundation

/// The limits of `backend/app/schemas/common.py`.
enum Limits {
    /// Paperless-ngx keys are 32-bit; a larger number would be a database error upstream.
    static let maxID = 2_147_483_647
    /// The length of these columns in Paperless-ngx.
    static let maxNameLength = 128
    static let maxIDListLength = 4000
    static let maxQueryLength = 500
    static let maxTokenLength = 512
}

// ── Numbers ──────────────────────────────────────────────────────────────────

extension Rule where Value == Int {
    static var id: Rule<Int> { .int(1...Limits.maxID) }

    static func int(_ range: ClosedRange<Int>) -> Rule<Int> {
        Rule { json in
            guard let value = try wholeNumber(json) else {
                throw ValidationFailure("Input should be a valid integer of a smaller size")
            }
            if value < range.lowerBound {
                throw ValidationFailure(
                    "Input should be greater than or equal to \(range.lowerBound)")
            }
            if value > range.upperBound {
                throw ValidationFailure("Input should be less than or equal to \(range.upperBound)")
            }
            return value
        }
    }

    static var int: Rule<Int> { .int(Int.min...Int.max) }

    /// One of a few numbers, `Literal[90, 180, 270]` in Python. Here `"90"` is none of them, and nor is
    /// `true`.
    static func one(of numbers: [Int]) -> Rule<Int> {
        let known = numbers.map(String.init).joined(separator: ", ")
        return Rule { json in
            if let value = json.double ?? json.int.map(Double.init),
                let number = numbers.first(where: { Double($0) == value })
            {
                return number
            }
            throw ValidationFailure("Input should be one of \(known)")
        }
    }
}

extension JSONValue {
    fileprivate var double: Double? { if case .double(let value) = self { value } else { nil } }
}

/// `nil` when it is a whole number that is too large for an `Int`, and so for every limit.
private func wholeNumber(_ json: JSONValue) throws -> Int? {
    switch json {
    case .int(let value): return value
    // Python's booleans are numbers, and Pydantic lets them through.
    case .bool(let value): return value ? 1 : 0
    case .bigInt: return nil
    case .double(let value):
        guard value == value.rounded() else {
            throw ValidationFailure(
                "Input should be a valid integer, got a number with a fractional part")
        }
        return Int(exactly: value)
    case .string(let text):
        guard let digits = wholeNumberDigits(text.trimmingWhitespace()) else {
            throw ValidationFailure(
                "Input should be a valid integer, unable to parse string as an integer")
        }
        return Int(digits)
    default:
        throw ValidationFailure("Input should be a valid integer")
    }
}

/// `+1_000.0` is a whole number for Pydantic, `1.`, `_1` and `1__0` are none.
private func wholeNumberDigits(_ text: String) -> String? {
    var bytes = Array(text.utf8)[...]
    var result: [UInt8] = []
    if let sign = bytes.first, sign == UInt8(ascii: "-") || sign == UInt8(ascii: "+") {
        if sign == UInt8(ascii: "-") { result.append(sign) }
        bytes = bytes.dropFirst()
    }
    let parts = bytes.split(separator: UInt8(ascii: "."), maxSplits: 1, omittingEmptySubsequences: false)
    guard !parts.isEmpty else { return nil }
    if parts.count == 2 {
        guard !parts[1].isEmpty, parts[1].allSatisfy({ $0 == UInt8(ascii: "0") }) else { return nil }
    }
    for group in parts[0].split(separator: UInt8(ascii: "_"), omittingEmptySubsequences: false) {
        guard !group.isEmpty, group.allSatisfy(\.isASCIIDigit) else { return nil }
        result += group
    }
    return String(decoding: result, as: UTF8.self)
}

// ── Booleans ─────────────────────────────────────────────────────────────────

extension Rule where Value == Bool {
    /// Also `1`, `"yes"`, `"off"` and the like.
    static var bool: Rule<Bool> {
        Rule { json in
            switch json {
            case .bool(let value): return value
            case .int(0), .double(0): return false
            case .int(1), .double(1): return true
            case .string(let text):
                switch text.lowercased() {
                case "1", "true", "t", "yes", "y", "on": return true
                case "0", "false", "f", "no", "n", "off": return false
                default: break
                }
            case .int: break
            default: throw ValidationFailure("Input should be a valid boolean")
            }
            throw ValidationFailure("Input should be a valid boolean, unable to interpret input")
        }
    }

    /// `true` or `false` and nothing else, for what must not happen by a mistake.
    static var strictBool: Rule<Bool> {
        Rule { json in
            guard case .bool(let value) = json else {
                throw ValidationFailure("Input should be a valid boolean")
            }
            return value
        }
    }
}

// ── Text ─────────────────────────────────────────────────────────────────────

/// The form of a text. Written as a scan over bytes and not as a `Regex`, which compares characters the way
/// Swift does: for it, the Kelvin sign is a `K`.
struct Pattern: Sendable {
    /// As Python writes it, for the message.
    let source: String
    let matches: @Sendable (String) -> Bool

    init(_ source: String, _ matches: @escaping @Sendable (String) -> Bool) {
        self.source = source
        self.matches = matches
    }

    /// Comma-separated ids, passed on as they are once they match.
    static let idList = Pattern("^[0-9]{1,10}(,[0-9]{1,10})*$") { text in
        text.utf8.split(separator: UInt8(ascii: ","), omittingEmptySubsequences: false).allSatisfy {
            (1...10).contains($0.count) && $0.allSatisfy(\.isASCIIDigit)
        }
    }

    /// It keeps line breaks and other header syntax out of `Authorization`.
    static let apiToken = Pattern("^[A-Za-z0-9._~+/=-]+$") { text in
        !text.isEmpty
            && text.utf8.allSatisfy { $0.isASCIILetterOrDigit || "._~+/=-".utf8.contains($0) }
    }
}

extension Rule where Value == String {
    /// Lengths are counted in code points, as Python and the columns of Paperless-ngx do.
    static func string(
        trimmed: Bool = false, min: Int = 0, max: Int = .max, pattern: Pattern? = nil
    ) -> Rule<String> {
        Rule { json in
            guard case .string(var text) = json else {
                throw ValidationFailure("Input should be a valid string")
            }
            if trimmed { text = text.trimmingWhitespace() }
            let length = text.unicodeScalars.count
            if length < min {
                throw ValidationFailure(
                    "String should have at least \(min) character\(min == 1 ? "" : "s")")
            }
            if length > max {
                throw ValidationFailure("String should have at most \(max) characters")
            }
            if let pattern, !pattern.matches(text) {
                throw ValidationFailure("String should match pattern '\(pattern.source)'")
            }
            return text
        }
    }

    static var name: Rule<String> { .string(trimmed: true, min: 1, max: Limits.maxNameLength) }
    static var idList: Rule<String> { .string(max: Limits.maxIDListLength, pattern: .idList) }

    static func one(of texts: [String]) -> Rule<String> {
        let known = texts.map { "'\($0)'" }.joined(separator: ", ")
        return Rule { json in
            guard let text = json.string, texts.contains(text) else {
                throw ValidationFailure("Input should be one of \(known)")
            }
            return text
        }
    }
}

extension Rule where Value: RawRepresentable & CaseIterable & Sendable, Value.RawValue == String {
    /// A case of an enumeration, by its raw value.
    static var oneCase: Rule<Value> {
        Rule<String>.one(of: Value.allCases.map(\.rawValue)).map { Value(rawValue: $0)! }
    }
}

// ── Lists ────────────────────────────────────────────────────────────────────

extension Rule {
    static func list<Element>(
        of rule: Rule<Element>, min: Int = 0, max: Int = .max
    ) -> Rule<[Element]> where Value == [Element] {
        Rule { json in
            guard case .array(let values) = json else {
                throw ValidationFailure("Input should be a valid list")
            }
            let result = try values.enumerated().map { index, value in
                do {
                    return try rule.read(value)
                } catch let failure as ValidationFailure {
                    throw failure.inside(String(index))
                }
            }
            if result.count < min {
                throw ValidationFailure(
                    "List should have at least \(min) item\(min == 1 ? "" : "s") after validation, "
                        + "not \(result.count)")
            }
            if result.count > max {
                throw ValidationFailure(
                    "List should have at most \(max) items after validation, not \(result.count)")
            }
            return result
        }
    }
}

// ── Dates and task ids ───────────────────────────────────────────────────────

/// A day without a time and a time zone, which `Date` would bring in.
struct Day: Sendable, Equatable, CustomStringConvertible {
    let year: Int
    let month: Int
    let day: Int

    /// `nil` when there is no such day.
    init?(year: Int, month: Int, day: Int) {
        guard (1...9999).contains(year), (1...12).contains(month), day >= 1 else { return nil }
        let isLeap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
        let lengths = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        guard day <= lengths[month - 1] else { return nil }
        self.year = year
        self.month = month
        self.day = day
    }

    /// Exactly `YYYY-MM-DD`.
    init?(_ text: some StringProtocol) {
        let parts = text.utf8.split(separator: UInt8(ascii: "-"), omittingEmptySubsequences: false)
        guard parts.map(\.count) == [4, 2, 2], parts.allSatisfy({ $0.allSatisfy(\.isASCIIDigit) })
        else { return nil }
        let numbers = parts.compactMap { Int(String(decoding: $0, as: UTF8.self)) }
        self.init(year: numbers[0], month: numbers[1], day: numbers[2])
    }

    /// Counted from 1970-01-01.
    init?(daysSince1970 days: Int) {
        // Years begin in March here, so that the leap day is the last one. An era has 400 years.
        guard abs(days) < 10_000_000 else { return nil }
        let shifted = days + 719_468
        let era = (shifted >= 0 ? shifted : shifted - 146_096) / 146_097
        let dayOfEra = shifted - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36524 - dayOfEra / 146_096) / 365
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let shiftedMonth = (5 * dayOfYear + 2) / 153
        let month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9
        self.init(
            year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month: month,
            day: dayOfYear - (153 * shiftedMonth + 2) / 5 + 1)
    }

    var description: String {
        let digits = { (number: Int, length: Int) in
            String(repeating: "0", count: max(0, length - String(number).count)) + String(number)
        }
        return "\(digits(year, 4))-\(digits(month, 2))-\(digits(day, 2))"
    }
}

extension Rule where Value == Day {
    /// `YYYY-MM-DD`. Like Pydantic it also takes a time stamp at midnight, and a whole number of days as
    /// seconds or milliseconds since 1970.
    static var date: Rule<Day> {
        Rule { json in
            let day: Day? =
                switch json {
                case .string(let text): Day(text) ?? midnight(text) ?? Double(number: text).flatMap(day(of:))
                case .int(let value): day(of: Double(value))
                case .double(let value): day(of: value)
                default: nil
                }
            guard let day else { throw ValidationFailure("Input should be a valid date") }
            return day
        }
    }
}

/// The day of `2024-02-29T00:00:00.000+02:00` and the like.
private func midnight(_ text: String) -> Day? {
    let bytes = Array(text.utf8)
    guard bytes.count >= 16, "Tt _".utf8.contains(bytes[10]),
        let day = Day(String(decoding: bytes[..<10], as: UTF8.self)),
        bytes[11..<16].elementsEqual("00:00".utf8)
    else { return nil }
    var rest = bytes[16...]
    if rest.starts(with: ":00".utf8) {
        rest = rest.dropFirst(3)
        if let mark = rest.first, ".,".utf8.contains(mark) {
            let fraction = rest.dropFirst().prefix(while: \.isASCIIDigit)
            // What comes after the microseconds is cut off.
            guard !fraction.isEmpty, fraction.prefix(6).allSatisfy({ $0 == UInt8(ascii: "0") })
            else { return nil }
            rest = rest.dropFirst(1 + fraction.count)
        }
    }
    return isTimeZone(rest) ? day : nil
}

private func isTimeZone(_ zone: ArraySlice<UInt8>) -> Bool {
    guard let sign = zone.first else { return true }
    if sign == UInt8(ascii: "Z") || sign == UInt8(ascii: "z") { return zone.count == 1 }
    guard sign == UInt8(ascii: "+") || sign == UInt8(ascii: "-") else { return false }
    var digits = Array(zone.dropFirst())
    if digits.count == 5, digits[2] == UInt8(ascii: ":") { digits.remove(at: 2) }
    guard digits.count == 4, digits.allSatisfy(\.isASCIIDigit),
        let number = Int(String(decoding: digits, as: UTF8.self))
    else { return false }
    return number / 100 < 24 && number % 100 < 60
}

private func day(of time: Double) -> Day? {
    // The same border between seconds and milliseconds as Pydantic's.
    let seconds = abs(time) > 20_000_000_000 ? time / 1000 : time
    guard seconds.isFinite, seconds.truncatingRemainder(dividingBy: 86400) == 0,
        let days = Int(exactly: seconds / 86400)
    else { return nil }
    return Day(daysSince1970: days)
}

extension Double {
    /// Digits with a sign and a fraction; not `0x1`, `1e3` or `inf`, which `Double` reads as well.
    fileprivate init?(number text: String) {
        let unsigned =
            text.utf8.first.map { "+-".utf8.contains($0) } == true ? text.utf8.dropFirst() : text.utf8[...]
        let parts = unsigned.split(
            separator: UInt8(ascii: "."), maxSplits: 1, omittingEmptySubsequences: false)
        guard !parts.isEmpty, parts.allSatisfy({ !$0.isEmpty && $0.allSatisfy(\.isASCIIDigit) })
        else { return nil }
        self.init(text)
    }
}

extension Rule where Value == UUID {
    /// With hyphens or without, in braces or as a `urn:uuid:`.
    static var uuid: Rule<UUID> {
        Rule { json in
            guard case .string(var text) = json else {
                throw ValidationFailure("UUID input should be a string, bytes or UUID object")
            }
            if text.hasPrefix("{"), text.hasSuffix("}") {
                text = String(text.dropFirst().dropLast())
            } else if text.hasPrefix("urn:uuid:") {
                text = String(text.dropFirst("urn:uuid:".count))
            }
            if text.utf8.count == 32, text.utf8.allSatisfy({ $0.hexValue != nil }) {
                var digits = Array(text.utf8)
                for position in [20, 16, 12, 8] { digits.insert(UInt8(ascii: "-"), at: position) }
                text = String(decoding: digits, as: UTF8.self)
            }
            guard let id = UUID(uuidString: text) else {
                throw ValidationFailure("Input should be a valid UUID")
            }
            return id
        }
    }
}

extension UUID {
    /// In lower case, as Python and Paperless-ngx write it. `uuidString` is in upper case, and
    /// Paperless-ngx compares the id of a task as text.
    var text: String { uuidString.lowercased() }
}

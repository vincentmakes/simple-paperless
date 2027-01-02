// Days and points in time. Not `Date`, which would bring in a time zone and lose the one that was sent.

/// A day without a time and a time zone.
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

extension Day: Comparable {
    static func < (one: Day, other: Day) -> Bool {
        (one.year, one.month, one.day) < (other.year, other.month, other.day)
    }

    /// `nil` after the last day there is, 9999-12-31.
    var next: Day? {
        Day(year: year, month: month, day: day + 1) ?? Day(year: year, month: month + 1, day: 1)
            ?? Day(year: year + 1, month: 1, day: 1)
    }

    /// `nil` before the first day there is, 0001-01-01.
    var previous: Day? {
        if day > 1 { return Day(year: year, month: month, day: day - 1) }
        if month == 1 { return Day(year: year - 1, month: 12, day: 31) }
        return (28...31).reversed().lazy.compactMap { Day(year: year, month: month - 1, day: $0) }.first
    }
}

/// A point in time in the form in which Pydantic writes it: the offset zero is a `Z`, a fraction has six
/// digits. The offset stays what it is, so no `Date`, which has none.
struct Timestamp: Sendable, Equatable, CustomStringConvertible {
    let day: Day
    /// By its own clock, whatever the offset is.
    let isMidnight: Bool
    let description: String

    /// An ISO 8601 time as Pydantic reads it, or a day alone. Not a number of seconds since 1970, which
    /// Pydantic takes as well: Paperless-ngx has never sent one.
    init?(_ text: String) {
        let bytes = Array(text.utf8)
        guard bytes.count >= 10, let day = Day(String(decoding: bytes[..<10], as: UTF8.self)) else {
            return nil
        }
        guard bytes.count > 10 else {
            self.day = day
            isMidnight = true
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
        self.day = day
        isMidnight = [hour, minute, second].allSatisfy { $0 == "00" } && end.isEmpty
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

// ── Rules ────────────────────────────────────────────────────────────────────

extension Rule where Value == Day {
    /// `YYYY-MM-DD`. Like Pydantic it also takes a time stamp at midnight, and a whole number of days as
    /// seconds or milliseconds since 1970.
    static var date: Rule<Day> {
        Rule { json in
            let day: Day? =
                switch json {
                case .string(let text):
                    if let time = Timestamp(text) {
                        time.isMidnight ? time.day : nil
                    } else {
                        Double(number: text).flatMap(day(of:))
                    }
                case .int(let value): day(of: Double(value))
                case .double(let value): day(of: value)
                default: nil
                }
            guard let day else { throw ValidationFailure("Input should be a valid date") }
            return day
        }
    }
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

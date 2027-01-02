import Foundation

/// Why something is not read as JSON.
enum JSONError: Error, Equatable {
    /// At this position, counted in code points, as Python's `JSONDecodeError.pos`.
    case syntax(at: Int)
    /// It is no UTF-8 text, or nested too deeply, or holds a number or a text that JSON cannot say.
    case unreadable
}

extension JSONValue {
    /// Reads what Python's `json.loads` reads, with two exceptions that Python fails on a little later:
    /// `NaN` and infinite numbers, and half of a surrogate pair. A Swift `String` cannot hold the latter, and
    /// replacing it would change somebody's settings when they are written back.
    init(parsing data: Data) throws {
        var bytes = [UInt8](data)
        if bytes.starts(with: [0xEF, 0xBB, 0xBF]) { bytes.removeFirst(3) }
        guard String(bytes: bytes, encoding: .utf8) != nil else { throw JSONError.unreadable }
        var parser = JSONParser(bytes: bytes)
        self = try parser.document()
    }
}

private struct JSONParser {
    /// Beyond this a recursion could use up the stack, which ends the process and cannot be caught
    /// (`test_a_body_that_cannot_be_read_is_none`, with 100,000 brackets). Python stops somewhere beyond 1000.
    /// The threads of Swift's concurrency have half a megabyte; in a debug build, this depth takes about an
    /// eighth of one.
    static let maxDepth = 128

    let bytes: [UInt8]
    var index = 0

    init(bytes: [UInt8]) { self.bytes = bytes }

    mutating func document() throws -> JSONValue {
        skipSpace()
        let value = try value(depth: 0)
        skipSpace()
        guard index == bytes.count else { throw failure(at: index) }
        return value
    }

    private var next: UInt8? { index < bytes.count ? bytes[index] : nil }

    private func failure(at index: Int) -> JSONError {
        // Every byte of a code point but the first one begins with the bits 10.
        .syntax(at: bytes[..<index].reduce(0) { $1 & 0xC0 == 0x80 ? $0 : $0 + 1 })
    }

    private mutating func skipSpace() {
        while let next, [0x20, 0x09, 0x0A, 0x0D].contains(next) { index += 1 }
    }

    private mutating func take(_ character: Unicode.Scalar) -> Bool {
        guard next == UInt8(ascii: character) else { return false }
        index += 1
        return true
    }

    private mutating func value(depth: Int) throws -> JSONValue {
        guard depth < Self.maxDepth else { throw JSONError.unreadable }
        switch next {
        case UInt8(ascii: "\""): return .string(try string())
        case UInt8(ascii: "{"): return .object(try object(depth: depth))
        case UInt8(ascii: "["): return .array(try array(depth: depth))
        case UInt8(ascii: "t"): return try word("true", .bool(true))
        case UInt8(ascii: "f"): return try word("false", .bool(false))
        case UInt8(ascii: "n"): return try word("null", .null)
        default: return try number()
        }
    }

    private mutating func word(_ word: String, _ value: JSONValue) throws -> JSONValue {
        guard bytes[index...].starts(with: word.utf8) else { throw failure(at: index) }
        index += word.utf8.count
        return value
    }

    private mutating func object(depth: Int) throws -> JSONObject {
        var object = JSONObject()
        index += 1
        skipSpace()
        if take("}") { return object }
        while true {
            guard next == UInt8(ascii: "\"") else { throw failure(at: index) }
            let key = try string()
            skipSpace()
            guard take(":") else { throw failure(at: index) }
            skipSpace()
            object[key] = try value(depth: depth + 1)
            skipSpace()
            if take("}") { return object }
            guard take(",") else { throw failure(at: index) }
            try skipSpaceAfterComma(before: "}")
        }
    }

    private mutating func array(depth: Int) throws -> [JSONValue] {
        var values: [JSONValue] = []
        index += 1
        skipSpace()
        if take("]") { return values }
        while true {
            values.append(try value(depth: depth + 1))
            skipSpace()
            if take("]") { return values }
            guard take(",") else { throw failure(at: index) }
            try skipSpaceAfterComma(before: "]")
        }
    }

    /// Python points at a comma that is too many, not at what follows it.
    private mutating func skipSpaceAfterComma(before end: Unicode.Scalar) throws {
        let comma = index - 1
        skipSpace()
        if next == UInt8(ascii: end) { throw failure(at: comma) }
    }

    private mutating func number() throws -> JSONValue {
        let start = index
        _ = take("-")
        guard let first = next, first.isASCIIDigit else { throw failure(at: start) }
        // No digit may follow a zero in front.
        if first == UInt8(ascii: "0") { index += 1 } else { skipDigits() }
        let wholeEnd = index
        if take("."), !skipDigits() { index = wholeEnd }
        let fractionEnd = index
        if take("e") || take("E") {
            if !take("-") { _ = take("+") }
            if !skipDigits() { index = fractionEnd }
        }
        let text = String(decoding: bytes[start..<index], as: UTF8.self)
        if index == wholeEnd { return Int(text).map(JSONValue.int) ?? .bigInt(text) }
        guard let value = Double(text), value.isFinite else { throw JSONError.unreadable }
        return .double(value)
    }

    @discardableResult
    private mutating func skipDigits() -> Bool {
        let start = index
        while let next, next.isASCIIDigit { index += 1 }
        return index > start
    }

    private mutating func string() throws -> String {
        let start = index
        index += 1
        var text: [UInt8] = []
        while let byte = next {
            switch byte {
            case UInt8(ascii: "\""):
                index += 1
                return String(decoding: text, as: UTF8.self)
            case UInt8(ascii: "\\"):
                try escape(into: &text, stringStart: start)
            case 0..<32:
                throw failure(at: index)
            default:
                text.append(byte)
                index += 1
            }
        }
        throw failure(at: start)
    }

    private mutating func escape(into text: inout [UInt8], stringStart: Int) throws {
        let backslash = index
        index += 1
        guard let kind = next else { throw failure(at: stringStart) }
        index += 1
        switch kind {
        case UInt8(ascii: "\""), UInt8(ascii: "\\"), UInt8(ascii: "/"): text.append(kind)
        case UInt8(ascii: "b"): text.append(0x08)
        case UInt8(ascii: "f"): text.append(0x0C)
        case UInt8(ascii: "n"): text.append(0x0A)
        case UInt8(ascii: "r"): text.append(0x0D)
        case UInt8(ascii: "t"): text.append(0x09)
        case UInt8(ascii: "u"):
            var code = try codeUnit(at: backslash + 1)
            if (0xD800...0xDBFF).contains(code) {
                let second = index
                guard take("\\"), take("u") else { throw JSONError.unreadable }
                let low = try codeUnit(at: second + 1)
                guard (0xDC00...0xDFFF).contains(low) else { throw JSONError.unreadable }
                code = 0x10000 + (code - 0xD800) << 10 + (low - 0xDC00)
            }
            guard let scalar = Unicode.Scalar(code) else { throw JSONError.unreadable }
            text += UTF8.encode(scalar)!
        default: throw failure(at: backslash)
        }
    }

    private mutating func codeUnit(at letter: Int) throws -> UInt32 {
        guard index + 4 <= bytes.count else { throw failure(at: letter) }
        var code: UInt32 = 0
        for byte in bytes[index..<index + 4] {
            guard let digit = byte.hexValue else { throw failure(at: letter) }
            code = code << 4 | UInt32(digit)
        }
        index += 4
        return code
    }
}

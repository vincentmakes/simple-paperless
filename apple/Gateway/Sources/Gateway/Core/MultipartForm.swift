import Foundation

/// A `multipart/form-data` body, taken apart without copying what is in it: each part is a range of the data, which
/// for an upload is a mapped file of 100 MB.
///
/// It accepts what Starlette and `python-multipart` accept in the Python gateway, with their limits, and refuses
/// what they refuse. Odd but deliberate, because they are the same there:
///
/// - `filename*=…` is ignored. RFC 7578, 4.2, forbids it in forms, and two names for one file could be read
///   differently by two programs.
/// - A body that ends before the closing boundary is no error. The part that was not finished is left out, so
///   half a file is never taken for a whole one.
struct MultipartForm {
    struct Part {
        let name: String
        /// Only a file has one. It may be empty.
        let fileName: String?
        let content: Data
    }

    struct Malformed: Error, Equatable {
        let reason: String

        init(_ reason: String) { self.reason = reason }
    }

    let parts: [Part]

    private static let maxBoundaryLength = 256
    private static let maxFields = 1000
    private static let maxFieldBytes = 1024 * 1024

    init(_ data: Data, contentType: String, maxFiles: Int) throws {
        let (type, parameters) = Self.parameters(of: Array(contentType.utf8))
        guard type == "multipart/form-data" else {
            // Such as `multipart/form-data-x`. Python sees a form without anything in it.
            parts = []
            return
        }
        guard let boundary = parameters["boundary"] else {
            throw Malformed("Missing boundary in multipart.")
        }
        guard boundary.count <= Self.maxBoundaryLength, !boundary.contains(where: { $0 == .cr || $0 == .lf })
        else { throw Malformed("Invalid multipart data.") }

        var fields = 0
        var files = 0
        let found = try data.withUnsafeBytes { bytes in
            var scanner = Scanner(bytes, boundary: boundary)
            return try scanner.parts { disposition in
                guard let name = disposition["name"] else {
                    throw Malformed("The Content-Disposition header field \"name\" must be provided.")
                }
                let fileName = disposition["filename"]
                if fileName == nil { fields += 1 } else { files += 1 }
                if files > maxFiles {
                    throw Malformed("Too many files. Maximum number of files is \(maxFiles).")
                }
                if fields > Self.maxFields {
                    throw Malformed("Too many fields. Maximum number of fields is \(Self.maxFields).")
                }
                return Scanner.Head(
                    name: Self.text(name), fileName: fileName.map(Self.text),
                    maxBytes: fileName == nil ? Self.maxFieldBytes : .max)
            }
        }
        parts = found.map { head, range in
            // A slice shares the storage of the whole, so nothing is copied here.
            Part(
                name: head.name, fileName: head.fileName,
                content: data[data.startIndex + range.lowerBound..<data.startIndex + range.upperBound])
        }
    }

    /// UTF-8, or else Latin-1, in which anything can be read.
    static func text(_ bytes: [UInt8]) -> String {
        let text = String(decoding: bytes, as: UTF8.self)
        if text.utf8.elementsEqual(bytes) { return text }
        return String(String.UnicodeScalarView(bytes.map { Unicode.Scalar($0) }))
    }

    // ── Headers ──────────────────────────────────────────────────────────────

    /// `form-data; name="file"; filename="a \"b\".pdf"`, taken apart as `parse_options_header` of
    /// `python-multipart` does it. The last parameter counts if there are several of one name.
    static func parameters(of header: [UInt8]) -> (type: String, parameters: [String: [UInt8]]) {
        var segments: [ArraySlice<UInt8>] = []
        var start = 0
        var isQuoted = false
        var isEscaped = false
        for (index, byte) in header.enumerated() {
            if isEscaped {
                isEscaped = false
            } else if isQuoted, byte == UInt8(ascii: "\\") {
                isEscaped = true
            } else if byte == UInt8(ascii: "\"") {
                isQuoted.toggle()
            } else if byte == UInt8(ascii: ";"), !isQuoted {
                segments.append(header[start..<index])
                start = index + 1
            }
        }
        segments.append(header[start...])

        var parameters: [String: [UInt8]] = [:]
        for segment in segments.dropFirst() {
            let equals = segment.firstIndex(of: UInt8(ascii: "="))
            let name = String(decoding: trimmed(segment[..<(equals ?? segment.endIndex)]), as: UTF8.self)
                .lowercased()
            if name.contains("*") { continue }
            var value = Array(trimmed(segment[(equals.map { $0 + 1 } ?? segment.endIndex)...]))
            if value.count >= 2, value.first == UInt8(ascii: "\""), value.last == UInt8(ascii: "\"") {
                value = replacing(#"\\"#, with: UInt8(ascii: "\\"), in: Array(value.dropFirst().dropLast()))
                value = replacing(#"\""#, with: UInt8(ascii: "\""), in: value)
            }
            // Internet Explorer 6 sent the whole path.
            if name == "filename",
                value.dropFirst().starts(with: #":\"#.utf8) || value.starts(with: #"\\"#.utf8)
            {
                value = Array(value[(value.lastIndex(of: UInt8(ascii: "\\"))! + 1)...])
            }
            parameters[name] = value
        }
        return (String(decoding: trimmed(segments[0]), as: UTF8.self).lowercased(), parameters)
    }

    private static func trimmed(_ bytes: ArraySlice<UInt8>) -> ArraySlice<UInt8> {
        let isSpace = { (byte: UInt8) in byte == .space || byte == .tab }
        guard let first = bytes.firstIndex(where: { !isSpace($0) }),
            let last = bytes.lastIndex(where: { !isSpace($0) })
        else { return [] }
        return bytes[first...last]
    }

    private static func replacing(_ pair: String, with byte: UInt8, in bytes: [UInt8]) -> [UInt8] {
        var result: [UInt8] = []
        var rest = bytes[...]
        while let first = rest.first {
            if rest.starts(with: pair.utf8) {
                result.append(byte)
                rest = rest.dropFirst(2)
            } else {
                result.append(first)
                rest = rest.dropFirst()
            }
        }
        return result
    }
}

// ── The body ─────────────────────────────────────────────────────────────────

/// Walks through the bytes of a form once. Offsets count from its first byte.
private struct Scanner {
    struct Head {
        let name: String
        let fileName: String?
        let maxBytes: Int
    }

    private enum AfterDelimiter { case part, end, truncated, no }

    private static let maxHeaderCount = 8
    private static let maxHeaderBytes = 4096 + 128
    private static let invalid = MultipartForm.Malformed("Invalid multipart data.")

    private let bytes: UnsafeRawBufferPointer
    /// With the line break in front of it, without which it is none: `\r\n--boundary`.
    private let delimiter: [UInt8]
    private var position = 0

    init(_ bytes: UnsafeRawBufferPointer, boundary: [UInt8]) {
        self.bytes = bytes
        delimiter = Array("\r\n--".utf8) + boundary
    }

    /// The finished parts. `read` gets the parameters of each `Content-Disposition`, before the content is looked
    /// for.
    mutating func parts(
        _ read: ([String: [UInt8]]) throws -> Head
    ) throws -> [(Head, Range<Int>)] {
        var parts: [(Head, Range<Int>)] = []
        var next = try start()
        while next == .part {
            guard let disposition = try headers() else { break }
            let head = try read(MultipartForm.parameters(of: disposition).parameters)
            let start = position
            // The line break that ends the headers can also begin the next delimiter: an empty part.
            position -= 2
            let end: Int
            (end, next) = try delimiterInContent()
            if max(start, end) - start > head.maxBytes {
                throw MultipartForm.Malformed(
                    "Part exceeded maximum size of \(head.maxBytes / 1024)KB.")
            }
            if next != .truncated { parts.append((head, start..<max(start, end))) }
        }
        return parts
    }

    /// Goes behind the first boundary, at the very beginning or after a preamble.
    private mutating func start() throws -> AfterDelimiter {
        while let byte = self[position], byte == .cr || byte == .lf { position += 1 }
        guard let first = self[position] else { return .truncated }
        if first == .hyphen {
            let line = delimiter[2...]
            guard has(line, at: position) else {
                // The beginning of a boundary and nothing more is an empty form.
                if line.starts(with: bytes[position...]) { return .truncated }
                throw Self.invalid
            }
            position += line.count
            let next = afterDelimiter()
            if next == .no { throw Self.invalid }
            return next
        }
        while let found = find(delimiter, from: position) {
            position = found + delimiter.count
            switch afterDelimiter() {
            case .part: return .part
            case .end: return .end
            case .truncated, .no: position = found + delimiter.count
            }
        }
        throw Self.invalid
    }

    /// Where the content ends, and what follows then. Goes behind the delimiter.
    private mutating func delimiterInContent() throws -> (Int, AfterDelimiter) {
        while let found = find(delimiter, from: position) {
            position = found + delimiter.count
            let isPadded = self[position] == .space || self[position] == .tab
            let next = afterDelimiter()
            if next != .no { return (found, next) }
            // No line of a part may begin like that, so this is no content but a mistake.
            if isPadded { throw Self.invalid }
            // A longer word that only begins like the boundary.
            position = found + delimiter.count
        }
        return (bytes.count, .truncated)
    }

    /// Looks at what is behind a boundary: `--`, or a line break, before which there may be white space.
    private mutating func afterDelimiter() -> AfterDelimiter {
        if self[position] == .hyphen {
            guard let second = self[position + 1] else { return .truncated }
            return second == .hyphen ? .end : .no
        }
        while let byte = self[position], byte == .space || byte == .tab { position += 1 }
        guard let first = self[position] else { return .truncated }
        guard first == .cr else { return .no }
        guard let second = self[position + 1] else { return .truncated }
        guard second == .lf else { return .no }
        position += 2
        return .part
    }

    /// Goes to the content, and gives the `Content-Disposition` (empty if there is none). `nil` if the body ends
    /// before.
    private mutating func headers() throws -> [UInt8]? {
        var disposition: [UInt8] = []
        var count = 0
        while let first = self[position] {
            if first == .cr {
                guard let second = self[position + 1] else { return nil }
                guard second == .lf else { throw Self.invalid }
                position += 2
                return disposition
            }
            count += 1
            guard count <= Self.maxHeaderCount else { throw Self.invalid }

            let start = position
            while let byte = self[position], byte.isToken { try advance(since: start) }
            guard let colon = self[position] else { return nil }
            guard colon == UInt8(ascii: ":"), position > start else { throw Self.invalid }
            let name = String(decoding: bytes[start..<position], as: UTF8.self).lowercased()
            try advance(since: start)
            while self[position] == .space { try advance(since: start) }

            let valueStart = position
            while let byte = self[position], byte != .cr {
                // A line break without its first half could be read as one by somebody else.
                guard byte != .lf else { throw Self.invalid }
                try advance(since: start)
            }
            if name == "content-disposition" { disposition = Array(bytes[valueStart..<position]) }
            guard let end = self[position + 1] else { return nil }
            guard end == .lf else { throw Self.invalid }
            position += 2
        }
        return nil
    }

    private mutating func advance(since start: Int) throws {
        position += 1
        if position - start > Self.maxHeaderBytes { throw Self.invalid }
    }

    // ── Bytes ────────────────────────────────────────────────────────────────

    private subscript(offset: Int) -> UInt8? { offset < bytes.count ? bytes[offset] : nil }

    private func has(_ pattern: ArraySlice<UInt8>, at offset: Int) -> Bool {
        bytes.count - offset >= pattern.count
            && bytes[offset..<offset + pattern.count].elementsEqual(pattern)
    }

    /// With `memchr`, because `Data.range(of:)` takes its time over 100 MB.
    private func find(_ pattern: [UInt8], from start: Int) -> Int? {
        guard let base = bytes.baseAddress else { return nil }
        var offset = start
        while bytes.count - offset >= pattern.count {
            let candidates = bytes.count - offset - pattern.count + 1
            guard let found = memchr(base + offset, Int32(pattern[0]), candidates) else { return nil }
            offset = UnsafeRawPointer(found) - base
            if has(pattern[...], at: offset) { return offset }
            offset += 1
        }
        return nil
    }
}

extension UInt8 {
    fileprivate static let cr = UInt8(ascii: "\r")
    fileprivate static let lf = UInt8(ascii: "\n")
    fileprivate static let space = UInt8(ascii: " ")
    fileprivate static let tab = UInt8(ascii: "\t")
    fileprivate static let hyphen = UInt8(ascii: "-")

    /// RFC 7230, 3.2.6.
    fileprivate var isToken: Bool { isASCIILetterOrDigit || "!#$%&'*+-.^_`|~".utf8.contains(self) }
}

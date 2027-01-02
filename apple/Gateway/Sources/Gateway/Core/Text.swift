import Foundation

// Python counts and trims code points, Swift grapheme clusters: for Swift a family emoji is one character
// and "\r\n" as well. Lengths and trimming therefore go through the scalars, as everywhere in here.

extension BidirectionalCollection {
    /// Without the elements at both ends for which `isEdge` is true.
    func trimming(while isEdge: (Element) -> Bool) -> SubSequence {
        guard let first = firstIndex(where: { !isEdge($0) }), let last = lastIndex(where: { !isEdge($0) })
        else { return self[endIndex...] }
        return self[first...last]
    }
}

extension String {
    /// Without white space at both ends, as Pydantic's `strip_whitespace` does it. Zero-width characters are
    /// none.
    func trimmingWhitespace() -> String {
        String(unicodeScalars.trimming { $0.properties.isWhitespace })
    }

    /// As `str.strip()`, which takes four separators (U+001C to U+001F) for white space that Pydantic does not.
    func strippedAsInPython() -> String {
        String(
            unicodeScalars.trimming { $0.properties.isWhitespace || (0x1C...0x1F).contains($0.value) })
    }

    /// Undoes percent-encoding. What is no valid escape stays, and what is no UTF-8 becomes U+FFFD, as in
    /// Python.
    func percentDecoded(plusIsSpace: Bool = false) -> String {
        var bytes: [UInt8] = []
        var rest = Array(utf8)[...]
        while let byte = rest.popFirst() {
            if byte == UInt8(ascii: "%"), rest.count >= 2,
                let high = rest[rest.startIndex].hexValue,
                let low = rest[rest.startIndex + 1].hexValue
            {
                bytes.append(high << 4 | low)
                rest = rest.dropFirst(2)
            } else if plusIsSpace, byte == UInt8(ascii: "+") {
                bytes.append(UInt8(ascii: " "))
            } else {
                bytes.append(byte)
            }
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    /// For a name or a value in a query string: everything but the unreserved characters is escaped.
    func percentEncoded() -> String {
        var result = ""
        for byte in utf8 {
            if byte.isASCIILetterOrDigit || "-._~".utf8.contains(byte) {
                result.unicodeScalars.append(Unicode.Scalar(byte))
            } else {
                let hex = String(byte, radix: 16, uppercase: true)
                result += hex.count == 1 ? "%0\(hex)" : "%\(hex)"
            }
        }
        return result
    }
}

extension UInt8 {
    var isASCIIDigit: Bool { (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(self) }

    var isASCIILetterOrDigit: Bool {
        isASCIIDigit || (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(self)
            || (UInt8(ascii: "A")...UInt8(ascii: "Z")).contains(self)
    }

    var hexValue: UInt8? {
        switch self {
        case UInt8(ascii: "0")...UInt8(ascii: "9"): self - UInt8(ascii: "0")
        case UInt8(ascii: "a")...UInt8(ascii: "f"): self - UInt8(ascii: "a") + 10
        case UInt8(ascii: "A")...UInt8(ascii: "F"): self - UInt8(ascii: "A") + 10
        default: nil
        }
    }
}

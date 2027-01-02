import Foundation

/// Unpacks a gzip file (RFC 1951 and 1952). `URLSession` does it in the app; Foundation offers nothing for it that
/// Linux has as well. Written to be short, not fast, and the checksum is not looked at.
struct Gunzip {
    struct Malformed: Error {}

    private let bytes: [UInt8]
    private var bit: Int
    private var output: [UInt8] = []

    static func unpack(_ data: Data) throws -> Data {
        // Ten bytes of a head without optional fields, as Python's `gzip.compress` writes it.
        guard data.count >= 18, data.starts(with: [0x1F, 0x8B, 8, 0]) else { throw Malformed() }
        var unpacking = Gunzip(bytes: Array(data), bit: 80)
        return Data(try unpacking.run())
    }

    private init(bytes: [UInt8], bit: Int) {
        self.bytes = bytes
        self.bit = bit
    }

    private mutating func run() throws -> [UInt8] {
        var isLast = false
        while !isLast {
            isLast = try read(1) == 1
            switch try read(2) {
            case 0: try copyStored()
            case 1:
                let lengths = (0..<288).map { $0 < 144 ? 8 : $0 < 256 ? 9 : $0 < 280 ? 7 : 8 }
                try inflate(Code(lengths), Code(Array(repeating: 5, count: 30)))
            case 2:
                let (literals, distances) = try readCodes()
                try inflate(literals, distances)
            default: throw Malformed()
            }
        }
        return output
    }

    private mutating func read(_ count: Int) throws -> Int {
        var value = 0
        for position in 0..<count {
            guard bit / 8 < bytes.count else { throw Malformed() }
            value |= Int(bytes[bit / 8] >> (bit % 8) & 1) << position
            bit += 1
        }
        return value
    }

    private mutating func copyStored() throws {
        bit = (bit + 7) / 8 * 8
        let count = try read(16)
        _ = try read(16)
        for _ in 0..<count { output.append(UInt8(try read(8))) }
    }

    /// A Huffman code: the symbols by the length and the bits of their code.
    private struct Code {
        struct Key: Hashable { let length: Int, bits: Int }
        private(set) var symbols: [Key: Int] = [:]

        init(_ lengths: [Int]) {
            var next = 0
            for length in 1...15 {
                next <<= 1
                for (symbol, _) in lengths.enumerated().filter({ $0.element == length }) {
                    symbols[Key(length: length, bits: next)] = symbol
                    next += 1
                }
            }
        }
    }

    private mutating func symbol(_ code: Code) throws -> Int {
        var bits = 0
        for length in 1...15 {
            bits = bits << 1 | (try read(1))
            if let symbol = code.symbols[.init(length: length, bits: bits)] { return symbol }
        }
        throw Malformed()
    }

    private mutating func readCodes() throws -> (Code, Code) {
        let literalCount = try read(5) + 257
        let distanceCount = try read(5) + 1
        var codeLengths = Array(repeating: 0, count: 19)
        let order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
        for index in 0..<(try read(4) + 4) { codeLengths[order[index]] = try read(3) }
        let code = Code(codeLengths)
        var lengths: [Int] = []
        while lengths.count < literalCount + distanceCount {
            switch try symbol(code) {
            case 16:
                guard let last = lengths.last else { throw Malformed() }
                lengths += Array(repeating: last, count: try read(2) + 3)
            case 17: lengths += Array(repeating: 0, count: try read(3) + 3)
            case 18: lengths += Array(repeating: 0, count: try read(7) + 11)
            case let length: lengths.append(length)
            }
        }
        return (Code(Array(lengths[..<literalCount])), Code(Array(lengths[literalCount...])))
    }

    private mutating func inflate(_ literals: Code, _ distances: Code) throws {
        while true {
            let symbol = try symbol(literals)
            if symbol < 256 {
                output.append(UInt8(symbol))
                continue
            }
            if symbol == 256 { return }
            let length: Int
            switch symbol {
            case 257...264: length = symbol - 254
            case 265...284:
                let extra = (symbol - 261) / 4
                length = (4 + (symbol - 261) % 4) << extra + 3 + (try read(extra))
            case 285: length = 258
            default: throw Malformed()
            }
            let code = try self.symbol(distances)
            let extra = max(0, code / 2 - 1)
            let distance = code < 4 ? code + 1 : (2 + code % 2) << extra + 1 + (try read(extra))
            guard distance <= output.count else { throw Malformed() }
            for _ in 0..<length { output.append(output[output.count - distance]) }
        }
    }
}

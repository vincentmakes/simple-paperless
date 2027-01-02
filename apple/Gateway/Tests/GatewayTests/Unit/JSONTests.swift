import Foundation
import Testing

@testable import Gateway

@Suite struct JSONTests {
    private func parse(_ text: String) throws -> JSONValue { try JSONValue(parsing: Data(text.utf8)) }

    @Test func everyKindOfValue() throws {
        let text =
            #" {"a": [1, -0, 2.5, 1e2, true, false, null], "b": "\u00e9\ud83d\ude00\n\"\\\/", "c": {}} "#
        #expect(
            try parse(text) == [
                "a": [1, 0, .double(2.5), .double(100), true, false, .null], "b": "é😀\n\"\\/", "c": [:],
            ])
    }

    @Test func whatIsReadComesOutTheSame() throws {
        // The settings of a user go back like this: order, kinds of numbers and kinds of é included.
        let text =
            #"{"z":1,"a":1.0,"big":123456789012345678901234567890,"n":null,"e\#u{301}":"\#u{e9}","#
            + #""\#u{e9}":"e\#u{301}","c":"\u0001\u001f\t","t":true,"o":{"y":[],"x":[1]}}"#
        #expect(String(decoding: try parse(text).encoded(), as: UTF8.self) == text)
    }

    @Test func theLastOfTwoEqualKeysCounts() throws {
        #expect(try parse(#"{"a":1,"b":2,"a":3}"#).object?.entries.map(\.key) == ["a", "b"])
        #expect(try parse(#"{"a":1,"b":2,"a":3}"#)["a"] == 3)
    }

    @Test func aByteOrderMarkIsSkipped() throws { #expect(try parse("\u{FEFF}{}") == [:]) }

    /// The positions are those of Python's `json.loads`, which the message for the client begins with.
    @Test(arguments: [
        ("{", 1), (#"{"username": }"#, 13), (#"{"a":1}x"#, 7), (#"{"a" 1}"#, 5), ("{'a':1}", 1),
        (#""abc"#, 0), (#"{"a":"é", }"#, 8), ("nul", 0), (#"{"a":1,}"#, 6), ("[1,]", 2),
        ("{\"a\":\"\n\"}", 6), (#""\x""#, 1), (#""\u12""#, 2), ("01", 1), ("-", 0), ("1.", 1), ("  ", 2),
        ("[1 2]", 3), (#"{"a":1 "b":2}"#, 7),
    ])
    func syntaxErrors(text: String, position: Int) {
        #expect(throws: JSONError.syntax(at: position)) { try parse(text) }
    }

    @Test(arguments: [
        Data([0xFF, 0xFE]), Data(repeating: UInt8(ascii: "["), count: 100_000),
        Data(String(repeating: #"{"a":"#, count: 100_000).utf8), Data(#""\ud800""#.utf8),
        Data(#""\ud800\u0041""#.utf8), Data("1e999".utf8),
    ])
    func whatCannotBeRead(data: Data) {
        #expect(throws: JSONError.unreadable) { try JSONValue(parsing: data) }
    }

    @Test func nestingUpToTheLimit() throws {
        let deep = { String(repeating: "[", count: $0) + String(repeating: "]", count: $0) }
        #expect(try parse(deep(128)).array != nil)
        #expect(throws: JSONError.unreadable) { try parse(deep(129)) }
    }

    @Test func objectsKeepTheirOrder() {
        var object: JSONObject = ["a": 1, "b": 2, "c": 3]
        object["b"] = 4
        object["a"] = nil
        object["d"] = 5
        #expect(object.entries.map(\.key) == ["b", "c", "d"])
        #expect(object["b"] == 4 && object["c"] == 3 && object["a"] == nil)
        #expect(object == ["d": 5, "c": 3, "b": 4])
    }

    @Test func truthIsPythons() {
        for value: JSONValue in [.null, false, 0, .double(0), "", [], [:]] { #expect(!value.isTruthy) }
        for value: JSONValue in [true, -1, .double(0.1), "0", [.null], ["a": .null]] {
            #expect(value.isTruthy)
        }
    }
}

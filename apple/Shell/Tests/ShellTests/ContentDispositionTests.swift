import Foundation
import Testing

@testable import Shell

@Suite struct ContentDispositionTests {
    @Test(arguments: [
        (#"attachment; filename="Buro.pdf"; filename*=UTF-8''B%C3%BCro.pdf"#, "Büro.pdf"),
        (#"attachment; filename*=utf-8'en'a%20b.pdf; filename="x.pdf""#, "a b.pdf"),
        (#"attachment; filename="a \"b\".pdf""#, "a _b_.pdf"),
        ("attachment; filename=plain.pdf", "plain.pdf"),
        ("attachment; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd", "_.._etc_passwd"),
        ("attachment; filename*=UTF-8''fdp%E2%80%AE.exe", "fdp.exe"),
        ("attachment; filename*=UTF-8''a%00b%0A.pdf", "ab.pdf"),
        ("attachment; filename*=UTF-8''.hidden.pdf", "hidden.pdf"),
        // Not valid: the other form is there for that.
        (#"attachment; filename="x.pdf"; filename*=UTF-8''%FF"#, "x.pdf"),
    ])
    func theName(header: String, expected: String) {
        #expect(ContentDisposition.fileName(in: header) == expected)
    }

    @Test(arguments: ["", "attachment", #"attachment; filename="""#, #"attachment; filename="..""#])
    func none(header: String) {
        #expect(ContentDisposition.fileName(in: header) == nil)
    }

    @Test(arguments: ["a", "ü", "👨‍👩‍👧"])
    func aLongNameKeepsItsEnding(character: String) throws {
        let name = try #require(
            ContentDisposition.sanitized(String(repeating: character, count: 400) + ".pdf"))
        #expect(name.hasSuffix(".pdf"))
        #expect(name.count <= 150 && name.utf8.count <= 240)
    }
}

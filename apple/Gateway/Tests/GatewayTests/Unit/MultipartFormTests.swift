import Foundation
import Testing

@testable import Gateway

/// What `python-multipart` makes of the same bodies, which were tried there. With 60,000 random ones, both agreed
/// when this was written.
@Suite struct MultipartFormTests {
    private func parts(
        _ body: String, type: String = "multipart/form-data; boundary=b", maxFiles: Int = 1
    ) throws -> [String] {
        try MultipartForm(Data(body.utf8), contentType: type, maxFiles: maxFiles).parts.map { part in
            "\(part.name)|\(part.fileName ?? "-")|\(String(decoding: part.content, as: UTF8.self))"
        }
    }

    private func one(_ disposition: String, _ content: String = "x") -> String {
        "--b\r\nContent-Disposition: form-data; \(disposition)\r\n\r\n\(content)\r\n--b--\r\n"
    }

    @Test func filesAndFields() throws {
        let body =
            "--b\r\nContent-Disposition: form-data; name=\"title\"\r\n\r\nA bill\r\n"
            + "--b\r\ncontent-type: application/pdf\r\ncontent-disposition:form-data;name=file;filename=\"März.pdf\""
            + "\r\n\r\n%PDF\r\n\r\n--b\r\nContent-Disposition: form-data; name=\"tags\"\r\n\r\n\r\n--b--\r\n"
        #expect(try parts(body) == ["title|-|A bill", "file|März.pdf|%PDF\r\n", "tags|-|"])
        // The content may be part of something longer, whose indices do not begin at 0.
        let slice = Data("....\(body)".utf8).dropFirst(4)
        let form = try MultipartForm(slice, contentType: "multipart/form-data; boundary=b", maxFiles: 1)
        #expect(form.parts.map { String(decoding: $0.content, as: UTF8.self) } == ["A bill", "%PDF\r\n", ""])
    }

    @Test(arguments: [
        "\r\n--", "\r\n--bx", "\r\n--b-", "\r\n--b-x", "\r\n--b\r", "\r\n--b\rx", "--b--", "\n--b--\n",
        "\r--b",
        "\r\r\n--c", "\r\n\r\n-", "--bb\r\n",
    ])
    func whatLooksLikeABoundary(content: String) throws {
        #expect(try parts(one("name=\"file\"; filename=\"f\"", "a\(content)z")) == ["file|f|a\(content)z"])
    }

    /// The file is read in no chunks here, but a search that goes on behind a near miss can go wrong as well.
    @Test func aBoundaryAnywhere() throws {
        for length in 0..<70 {
            for filler in ["x", "\r", "\r\n", "\r\n-", "\r\n--"] {
                let content = String(repeating: filler, count: length) + "y"
                #expect(try parts(one("name=\"file\"; filename=\"f\"", content)) == ["file|f|\(content)"])
            }
        }
    }

    @Test(arguments: [
        ("name=a", "a|-|x"), ("NAME = \"a\"", "a|-|x"), ("name=\"a\"; name=\"c\"", "c|-|x"),
        (#"name="a"; filename="b;c \"d\".pdf""#, #"a|b;c "d".pdf|x"#),
        (#"name="a"; filename="""#, "a||x"), ("name=a; filename", "a||x"),
        (#"name="a"; filename="C:\dir\x.pdf""#, "a|x.pdf|x"),
        (#"name="a"; filename="\\server\x.pdf""#, #"a|\server\x.pdf|x"#),
        // RFC 5987 has no place in a form (RFC 7578, 4.2): only the plain name counts.
        ("name=\"a\"; filename=\"p\"; filename*=UTF-8''x.pdf", "a|p|x"),
        ("name=\"a\"; filename*=UTF-8''x.pdf", "a|-|x"),
    ])
    func names(disposition: String, expected: String) throws {
        #expect(try parts(one(disposition)) == [expected])
    }

    @Test func aNameThatIsNoUTF8() {
        #expect(MultipartForm.text([0x4D, 0xE4]) == "Mä")
        #expect(MultipartForm.text(Array("\u{FFFD}é".utf8)) == "\u{FFFD}é")
    }

    @Test(arguments: [
        // White space behind a boundary, line breaks and a preamble before the first one, an epilogue.
        ("--b \t\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b  \r\n", ["a|-|x"]),
        ("\n\r\n" + "--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b--", ["a|-|x"]),
        ("hello\r\n--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b--more", ["a|-|x"]),
        ("--b\r\nContent-Disposition: form-data; name=a\r\n\r\n--b--", ["a|-|"]),
        // A body that ends early: the unfinished part is not there.
        ("--b\r\nContent-Disposition: form-data; name=file; filename=f\r\n\r\nhalf", []),
        ("--b\r\nContent-Disposition: form-data; name=file; filename=f\r\n\r\nhalf\r\n--b", []),
        ("--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b\r\nContent-Di", ["a|-|x"]),
        ("", []), ("--b--", []), ("--", []), ("\r\n", []),
    ])
    func formsThatAreAccepted(body: String, expected: [String]) throws {
        #expect(try parts(body) == expected)
    }

    @Test(arguments: [
        "x", "--c\r\n", "--b\nContent-Disposition: form-data; name=a\n\nx\n--b--", "--bx\r\n",
        // Headers.
        "--b\r\n\r\nx\r\n--b--", "--b\r\nContent-Type: a/b\r\n\r\nx\r\n--b--",
        "--b\r\nContent-Disposition: form-data\r\n\r\nx\r\n--b--",
        "--b\r\nContent-Disposition: form-data; filename=f\r\n\r\nx\r\n--b--",
        "--b\r\nContent-Disposition: form-data; name=a\nX: y\r\n\r\nx\r\n--b--",
        "--b\r\nContent-Disposition: form-data; name=a\rX: y\r\n\r\nx\r\n--b--",
        "--b\r\nno colon\r\n\r\nx\r\n--b--", "--b\r\n: x\r\n\r\nx\r\n--b--",
        "--b\r\n" + String(repeating: "X: y\r\n", count: 9) + "\r\n",
        "--b\r\nX: \(String(repeating: "y", count: 4300))\r\n\r\n",
        // White space behind a boundary, and then no line break.
        "--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b y\r\n--b--",
    ])
    func formsThatAreRefused(body: String) {
        #expect(throws: MultipartForm.Malformed.self) { try parts(body) }
    }

    @Test func limits() throws {
        let file = { (name: String) in
            "--b\r\nContent-Disposition: form-data; name=\(name); filename=f\r\n\r\nx\r\n"
        }
        #expect(throws: MultipartForm.Malformed("Too many files. Maximum number of files is 1.")) {
            try parts(file("file") + file("other") + "--b--")
        }
        let field = "--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n"
        #expect(try parts(String(repeating: field, count: 1000)).count == 999)
        #expect(throws: MultipartForm.Malformed.self) { try parts(String(repeating: field, count: 1001)) }
        let megabyte = String(repeating: "x", count: 1024 * 1024)
        #expect(try parts(one("name=a", megabyte)).count == 1)
        #expect(throws: MultipartForm.Malformed.self) { try parts(one("name=a", megabyte + "x")) }
        #expect(try parts(one("name=a; filename=f", megabyte + "x")).count == 1)
    }

    @Test func theBoundary() throws {
        let body = "--b\r\nContent-Disposition: form-data; name=a\r\n\r\nx\r\n--b--"
        for type in [
            "multipart/form-data; boundary=\"b\"", "Multipart/Form-Data;charset=x; BOUNDARY=b",
        ] {
            #expect(try parts(body, type: type) == ["a|-|x"])
        }
        #expect(throws: MultipartForm.Malformed("Missing boundary in multipart.")) {
            try parts(body, type: "multipart/form-data")
        }
        #expect(throws: MultipartForm.Malformed.self) {
            try parts(body, type: "multipart/form-data; boundary=" + String(repeating: "b", count: 257))
        }
        #expect(try parts(body, type: "multipart/form-data-x; boundary=b").isEmpty)
    }
}

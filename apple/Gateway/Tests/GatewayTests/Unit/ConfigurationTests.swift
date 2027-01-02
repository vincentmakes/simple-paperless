import Testing

@testable import Gateway

@Suite struct ConfigurationTests {
    private func configuration(_ url: String, publicURL: String? = nil) throws -> Configuration {
        try Configuration(paperlessURL: url, publicURL: publicURL, appVersion: "1")
    }

    @Test(arguments: [
        ("http://h/", "http://h"), ("  https://h:8000/x//  ", "https://h:8000/x"),
        ("http://[::1]:80/a", "http://[::1]:80/a"), ("HTTP://H", "HTTP://H"),
    ])
    func addressesThatWork(text: String, expected: String) throws {
        #expect(try configuration(text).paperlessURL == expected)
    }

    @Test(arguments: [
        "", "h", "https://", "ftp://h", "file:///etc", "javascript:alert(1)", "http://h:99999", "http://h:x",
        "http://h h", "http://h/a b", "http://u@h", "http://u:p@h", "http://h?a", "http://h/?", "http://h#",
    ])
    func addressesThatDoNot(text: String) {
        #expect(throws: Configuration.Invalid.self) { try configuration(text) }
        if !text.isEmpty {
            #expect(throws: Configuration.Invalid.self) { try configuration("http://h", publicURL: text) }
        }
    }

    @Test func thePublicAddress() throws {
        #expect(try configuration("http://h:1/x").publicHost == "h:1")
        let other = try configuration("http://h", publicURL: "https://docs.example.com/p/")
        #expect(other.publicURL == "https://docs.example.com/p" && other.publicHost == "docs.example.com")
        #expect(try configuration("http://h", publicURL: " ").publicURL == "http://h")
    }

    @Test func limits() {
        #expect(throws: Configuration.Invalid.outOfRange("maxUploadMB")) {
            try Configuration(paperlessURL: "http://h", maxUploadMB: 0, appVersion: "1")
        }
        #expect(throws: Configuration.Invalid.outOfRange("rescanTag")) {
            try Configuration(
                paperlessURL: "http://h", rescanTag: String(repeating: "x", count: 129), appVersion: "1")
        }
        #expect(throws: Configuration.Invalid.outOfRange("timeoutSeconds")) {
            try Configuration(paperlessURL: "http://h", timeoutSeconds: 0, appVersion: "1")
        }
    }
}

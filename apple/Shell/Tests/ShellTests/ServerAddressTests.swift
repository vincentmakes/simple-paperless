import Gateway
import Testing

@testable import Shell

@Suite struct ServerAddressTests {
    @Test(arguments: [
        ("paperless.example.com", "https://paperless.example.com"),
        ("  paperless.example.com/ \n", "https://paperless.example.com"),
        ("paperless.example.com:8000", "https://paperless.example.com:8000"),
        ("HTTPS://Paperless.Example.COM", "https://paperless.example.com"),
        ("https://paperless.example.com:443/", "https://paperless.example.com"),
        ("https://example.com/Paperless//", "https://example.com/Paperless"),
        ("https://example.com/a/b/", "https://example.com/a/b"),
        ("https://example.com/büro", "https://example.com/b%C3%BCro"),
        ("https://bücher.example", "https://xn--bcher-kva.example"),
        ("bücher.example:8443/x", "https://xn--bcher-kva.example:8443/x"),
        ("http://192.168.1.20:8000", "http://192.168.1.20:8000"),
        ("http://192.168.1.20:80", "http://192.168.1.20"),
        ("http://nas", "http://nas"),
        ("nas:8000", "https://nas:8000"),
        ("http://localhost:8010", "http://localhost:8010"),
        ("http://NAS.local:8000/", "http://nas.local:8000"),
        ("http://[::1]:8000", "http://[::1]:8000"),
        ("http://[FE80::1]/p", "http://[fe80::1]/p"),
        ("[2001:db8::1]", "https://[2001:db8::1]"),
    ])
    func becomesRegular(typed: String, expected: String) throws {
        let address = try ServerAddress(typed: typed)
        #expect(address.text == expected)
        // What is stored is read again at the next start, and the gateway has a check of its own.
        #expect(try ServerAddress(typed: address.text) == address)
        #expect(try Configuration(paperlessURL: address.text, appVersion: "1").paperlessURL == expected)
    }

    @Test(arguments: [
        ("", ServerAddress.Invalid.empty),
        ("  \n", .empty),
        ("https://" + String(repeating: "a", count: 2000), .tooLong),
        ("ftp://example.com", .unsupportedScheme),
        ("javascript://example.com", .unsupportedScheme),
        ("://example.com", .unsupportedScheme),
        ("https://demo:secret@example.com", .containsCredentials),
        ("demo@example.com", .containsCredentials),
        ("https://example.com/?next=1", .containsQueryOrFragment),
        ("https://example.com/#top", .containsQueryOrFragment),
        ("http://example.com", .needsHTTPS),
        ("http://example.com:8000/paperless", .needsHTTPS),
        ("http://example.local.evil.com", .needsHTTPS),
        ("http://192.168.1.20.example.com", .needsHTTPS),
        ("http://127.1", .needsHTTPS),
        ("http://0127.0.0.1", .needsHTTPS),
        ("http://300.1.1.1", .needsHTTPS),
        ("https://", .malformed),
        ("https:///path", .malformed),
        ("https:/example.com", .malformed),
        ("http:example.com", .malformed),
        ("javascript:alert(1)", .malformed),
        ("https://exa mple.com", .malformed),
        ("https://example.com\\@evil.com", .malformed),
        ("https://exam\u{200B}ple.com", .malformed),
        ("https://example.com:0", .malformed),
        ("https://example.com:65536", .malformed),
        ("https://example.com:", .malformed),
        ("https://example.com:80a", .malformed),
        ("https://[::1", .malformed),
        ("https://[::g]", .malformed),
        ("https://[::1]:", .malformed),
        ("https://.example.com", .malformed),
        ("https://a..b", .malformed),
        ("https://example.com/a/../b", .malformed),
        ("https://example.com/%2e%2e/b", .malformed),
        ("https://%31%32%37.example.com%2F", .malformed),
    ])
    func isRefused(typed: String, reason: ServerAddress.Invalid) {
        #expect(throws: reason) { try ServerAddress(typed: typed) }
    }

    @Test func saysWhatAPersonKnowsTheServerBy() throws {
        #expect(try ServerAddress(typed: "https://example.com/paperless").label == "example.com")
        #expect(try ServerAddress(typed: "http://nas:8000").label == "nas:8000")
        #expect(try ServerAddress(typed: "http://[::1]:8000").label == "[::1]:8000")
        #expect(try ServerAddress(typed: "nas").isLocal)
        #expect(try !ServerAddress(typed: "example.com").isLocal)
        #expect(try ServerAddress(typed: "nas").isEncrypted)
        #expect(try !ServerAddress(typed: "http://nas").isEncrypted)
    }
}

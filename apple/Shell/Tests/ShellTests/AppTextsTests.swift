import Foundation
import Testing

/// Compares the code of the app, which only compiles on a Mac, with its catalogs of texts. A key without a text
/// would be shown to the user as it is.
@Suite struct AppTextsTests {
    private static let app = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().appendingPathComponent("App")

    private struct Catalog: Decodable {
        struct Entry: Decodable {
            struct Localization: Decodable {
                struct Unit: Decodable { let value: String }
                let stringUnit: Unit
            }
            let localizations: [String: Localization]
        }
        let sourceLanguage: String
        let strings: [String: Entry]

        func english(_ key: String) -> String? { strings[key]?.localizations["en"]?.stringUnit.value }
    }

    private func catalog(_ name: String) throws -> Catalog {
        let file = Self.app.appendingPathComponent("Resources/\(name).xcstrings")
        return try JSONDecoder().decode(Catalog.self, from: Data(contentsOf: file))
    }

    private func sources() throws -> [String: String] {
        let folder = Self.app.appendingPathComponent("Sources")
        let names = try #require(FileManager.default.enumerator(atPath: folder.path)).compactMap {
            $0 as? String
        }
        var sources: [String: String] = [:]
        for name in names where name.hasSuffix(".swift") {
            sources[name] = try String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8)
        }
        return sources
    }

    @Test func everyKeyHasAnEnglishTextAndEveryTextAKey() throws {
        let catalog = try catalog("Localizable")
        let code = try #require(try sources()["Texts.swift"])
        let keys = code.matches(of: /String\(\s*localized: "([^"]+)"/).map {
            // An interpolated text is looked up with a placeholder in its place.
            String($0.output.1).replacing(/\\\([a-z]+\)/, with: "%@")
        }
        #expect(keys.count > 20)
        #expect(Set(keys) == Set(catalog.strings.keys))
        #expect(catalog.sourceLanguage == "en")
        for key in catalog.strings.keys {
            let text = try #require(catalog.english(key), "\(key)")
            #expect(!text.trimmingCharacters(in: .whitespaces).isEmpty)
            #expect(text.contains("%@") == key.contains("%@"), "\(key)")
        }
    }

    /// Texts are in `Texts` and nowhere else, so that none is forgotten when the app is translated.
    @Test func noScreenHasATextOfItsOwn() throws {
        let literal = /(?:Text|Button|Label|TextField|tell|ask|accessibilityLabel)\("/
        for (name, code) in try sources() {
            #expect(code.firstMatch(of: literal) == nil, "\(name)")
            if name != "Texts.swift" { #expect(!code.contains("localized:"), "\(name)") }
        }
    }

    @Test func theInfoPlistSaysTheSameAsItsCatalog() throws {
        let catalog = try catalog("InfoPlist")
        let data = try Data(contentsOf: Self.app.appendingPathComponent("Config/Info.plist"))
        let plist = try #require(
            PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any])
        for key in catalog.strings.keys { #expect(plist[key] as? String == catalog.english(key), "\(key)") }
        for key in plist.keys where key.hasSuffix("UsageDescription") {
            #expect(catalog.strings[key] != nil, "\(key)")
        }
    }
}

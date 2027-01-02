import Foundation
import Testing

/// Compares the code of the app, which only compiles on a Mac, with its catalogs of texts. A key without a text
/// would be shown to the user as it is.
@Suite struct AppTextsTests {
    private static let apple = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()
    /// The folders of the two programs, each with `Sources/Texts.swift` and a catalog of its own.
    private static let programs = ["App", "Share"]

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

    private func catalog(_ name: String, of program: String) throws -> Catalog {
        let file = Self.apple.appendingPathComponent("\(program)/Resources/\(name).xcstrings")
        return try JSONDecoder().decode(Catalog.self, from: Data(contentsOf: file))
    }

    private func sources(of program: String) throws -> [String: String] {
        let folder = Self.apple.appendingPathComponent("\(program)/Sources")
        let names = try #require(FileManager.default.enumerator(atPath: folder.path)).compactMap {
            $0 as? String
        }
        var sources: [String: String] = [:]
        for name in names where name.hasSuffix(".swift") {
            sources[name] = try String(contentsOf: folder.appendingPathComponent(name), encoding: .utf8)
        }
        return sources
    }

    @Test(arguments: programs) func everyKeyHasAnEnglishTextAndEveryTextAKey(program: String) throws {
        let catalog = try catalog("Localizable", of: program)
        let code = try #require(try sources(of: program)["Texts.swift"])
        let keys = code.matches(of: /String\(\s*localized: "([^"]+)"/).map {
            // An interpolated text is looked up with a placeholder in its place.
            String($0.output.1).replacing(/\\\([a-z]+\)/, with: "%@")
        }
        #expect(keys.count > 10)
        #expect(Set(keys) == Set(catalog.strings.keys))
        #expect(catalog.sourceLanguage == "en")
        for key in catalog.strings.keys {
            let text = try #require(catalog.english(key), "\(key)")
            #expect(!text.trimmingCharacters(in: .whitespaces).isEmpty)
            #expect(text.contains("%@") == key.contains("%@"), "\(key)")
        }
    }

    /// Texts are in `Texts` and nowhere else, so that none is forgotten when the app is translated.
    @Test(arguments: programs + ["Common"]) func noScreenHasATextOfItsOwn(program: String) throws {
        let literal = /(?:Text|Button|Label|TextField|tell|ask|accessibilityLabel)\("/
        for (name, code) in try sources(of: program) {
            #expect(code.firstMatch(of: literal) == nil, "\(name)")
            if name != "Texts.swift" { #expect(!code.contains("localized:"), "\(name)") }
        }
    }

    @Test func theInfoPlistSaysTheSameAsItsCatalog() throws {
        let catalog = try catalog("InfoPlist", of: "App")
        let plist = try plist("App/Config/Info.plist")
        for key in catalog.strings.keys { #expect(plist[key] as? String == catalog.english(key), "\(key)") }
        for key in plist.keys where key.hasSuffix("UsageDescription") {
            #expect(catalog.strings[key] != nil, "\(key)")
        }
    }
    /// What the extension reads from the keychain is what the app has put there only if both name the same group, in
    /// the entitlements and in the query.
    @Test func bothProgramsHaveTheSameKeychainGroup() throws {
        let group = "$(AppIdentifierPrefix)me.verdet.simplepaperless"
        for path in [
            "Common/Config/iOS.entitlements", "App/Config/Mac.entitlements", "Share/Config/Mac.entitlements",
        ] {
            #expect(try plist(path)["keychain-access-groups"] as? [String] == [group], "\(path)")
        }
        let project = Self.apple.appendingPathComponent("App/Config/Project.xcconfig")
        let settings = try String(contentsOf: project, encoding: .utf8)
        #expect(settings.contains("\nKEYCHAIN_ACCESS_GROUP = \(group)\n"))
        for program in Self.programs {
            let info = try plist("\(program)/Config/Info.plist")
            #expect(info["KeychainAccessGroup"] as? String == "$(KEYCHAIN_ACCESS_GROUP)")
        }
    }

    private func plist(_ path: String) throws -> [String: Any] {
        let data = try Data(contentsOf: Self.apple.appendingPathComponent(path))
        return try #require(
            PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any])
    }
}

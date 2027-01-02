import Foundation
import Shell

/// Every text that the app shows itself. The keys are those of `Resources/Localizable.xcstrings`, which
/// `apple/Shell/Tests/ShellTests/AppTextsTests.swift` compares with this file.
enum Texts {
    static var appName: String { String(localized: "app.name") }
    static var ok: String { String(localized: "common.ok") }
    static var cancel: String { String(localized: "common.cancel") }
    static var retry: String { String(localized: "common.retry") }

    // The bar below the sign-in page, and the menu of the Mac
    static func serverBar(_ host: String) -> String { String(localized: "bar.server \(host)") }
    static var change: String { String(localized: "bar.change") }
    static var changeServer: String { String(localized: "server.change") }
    static var menuChangeServer: String { String(localized: "menu.change_server") }

    // The screen that asks for the server
    static var serverTitleFirst: String { String(localized: "server.title") }
    static var serverIntro: String { String(localized: "server.intro") }
    static var serverField: String { String(localized: "server.field") }
    static var serverHTTPNote: String { String(localized: "server.http_note") }
    static var proceed: String { String(localized: "server.continue") }
    static var checking: String { String(localized: "server.checking") }
    static func useInstead(_ address: String) -> String { String(localized: "server.use_instead \(address)") }
    static var signOutTitle: String { String(localized: "server.sign_out.title") }
    static var signOutText: String { String(localized: "server.sign_out.text") }
    static var signOutAndChange: String { String(localized: "server.sign_out.button") }

    // What the server has answered
    static var redirects: String { String(localized: "probe.redirects") }
    static var redirectsElsewhere: String { String(localized: "probe.redirects_elsewhere") }
    static var notPaperless: String { String(localized: "probe.not_paperless") }
    static var unreachable: String { String(localized: "probe.unreachable") }
    static var unreachableLocal: String { String(localized: "probe.unreachable_local") }
    static var timeout: String { String(localized: "probe.timeout") }
    static var notStored: String { String(localized: "server.not_stored") }

    static var lockedTitle: String { String(localized: "locked.title") }
    static var lockedText: String { String(localized: "locked.text") }

    static var downloading: String { String(localized: "download.running") }
    static var downloadFailed: String { String(localized: "download.failed") }
    static var saveFailed: String { String(localized: "download.not_saved") }

    static func sentence(for problem: ServerAddress.Invalid) -> String {
        switch problem {
        case .empty: String(localized: "address.empty")
        case .tooLong: String(localized: "address.too_long")
        case .unsupportedScheme: String(localized: "address.unsupported_scheme")
        case .containsCredentials: String(localized: "address.contains_credentials")
        case .containsQueryOrFragment: String(localized: "address.contains_query")
        case .needsHTTPS: String(localized: "address.needs_https")
        case .malformed: String(localized: "address.malformed")
        }
    }
}

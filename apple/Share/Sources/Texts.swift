import Foundation
import Shell

/// Every text of the extension. The keys are those of `Resources/Localizable.xcstrings`, which
/// `apple/Shell/Tests/ShellTests/AppTextsTests.swift` compares with this file.
enum Texts {
    static var title: String { String(localized: "share.title") }
    static var cancel: String { String(localized: "common.cancel") }
    static var done: String { String(localized: "common.done") }

    static var signInFirst: String { String(localized: "share.sign_in_first") }
    static var nothing: String { String(localized: "share.nothing") }
    static func unnamed(_ number: String) -> String { String(localized: "file.unnamed \(number)") }

    static var everythingSent: String { String(localized: "result.sent") }
    static var notEverythingSent: String { String(localized: "result.failed") }

    static func sentence(for state: ShareList.State) -> String {
        switch state {
        case .waiting: String(localized: "state.waiting")
        case .sending: String(localized: "state.sending")
        case .sent: String(localized: "state.sent")
        case .cancelled: String(localized: "state.cancelled")
        case .failed(let failure): sentence(for: failure)
        }
    }

    private static func sentence(for failure: ShareFailure) -> String {
        switch failure {
        case .signedOut: String(localized: "failure.signed_out")
        case .notAllowed: String(localized: "failure.not_allowed")
        case .tooLarge: String(localized: "failure.too_large")
        case .unreachable: String(localized: "failure.unreachable")
        // Nobody but Paperless-ngx knows what it does not like. The web client shows its words as well.
        case .refused(let message): message
        case .unreadable: String(localized: "failure.unreadable")
        case .other: String(localized: "failure.other")
        }
    }
}

import Foundation

/// What the page may ask the app for, through the message handler `simplePaperless`. The other side is
/// `frontend/src/lib/nativeShell.ts`.
///
/// There is no message that reads or sets the address of the server or the token, and none may be added.
public enum ShellMessage: Sendable, Equatable {
    case capabilities
    case scan

    public static let handlerName = "simplePaperless"

    /// - Parameter body: As WebKit hands it over: a dictionary for a JavaScript object. `nil` for
    ///   everything that is not exactly one of the messages.
    public init?(_ body: Any) {
        guard let object = body as? [String: Any], object.count == 1,
            let type = object["type"] as? String
        else { return nil }
        switch type {
        case "capabilities": self = .capabilities
        case "scan": self = .scan
        default: return nil
        }
    }
}

/// The answers, in values that WebKit can turn into JavaScript.
public enum ShellReply: Sendable, Equatable {
    case capabilities(scan: Bool)
    /// `nil` when the user has cancelled.
    case scanned(InboxFile?)

    public var value: [String: Any] {
        switch self {
        case .capabilities(let scan):
            return ["scan": scan]
        case .scanned(nil):
            return ["file": NSNull()]
        case .scanned(let file?):
            return [
                "file": ["id": file.id, "name": file.name, "type": file.type, "size": file.size]
                    as [String: Any]
            ]
        }
    }
}

/// Why a message is rejected. Read by a developer in the console, and by no user.
public enum ShellRefusal: String, Error, Sendable {
    case unknownMessage = "unknown message"
    case notAllowed = "not allowed"
    case unavailable = "scanning is not available"
    case busy = "the scanner is open already"
    case failed = "the scan failed"
}

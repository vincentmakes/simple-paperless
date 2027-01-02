import Foundation
import Gateway

/// What became of one file.
public enum ShareOutcome: Sendable, Equatable {
    case sent
    case failed(ShareFailure)
}

/// Why a file was not sent. Each case has a sentence of its own on the screen.
public enum ShareFailure: Sendable, Equatable {
    /// Paperless-ngx no longer accepts the token.
    case signedOut
    case notAllowed
    case tooLarge
    case unreachable
    /// What Paperless-ngx does not like about the file, in its own words.
    case refused(String)
    /// The other app did not hand over a file.
    case unreadable
    case other

    /// - Parameter code: One of the gateway's, from the table in `dev/ARCHITECTURE.md`.
    init(code: String, message: String) {
        switch code {
        case "not_authenticated": self = .signedOut
        case "permission_denied": self = .notAllowed
        case "file_too_large": self = .tooLarge
        // A server that takes too long as well: the gateway has one code for both.
        case "paperless_unreachable": self = .unreachable
        case "validation_error" where !message.isEmpty: self = .refused(message)
        default: self = .other
        }
    }
}

extension ShareOutcome {
    private struct Problem: Decodable {
        struct Detail: Decodable {
            let code: String
            let message: String?
        }
        let detail: Detail
    }

    /// Reads the gateway's answer to an upload.
    public init(status: Int, body: Data) {
        if status == 202 {
            self = .sent
        } else if let detail = (try? JSONDecoder().decode(Problem.self, from: body))?.detail {
            self = .failed(ShareFailure(code: detail.code, message: detail.message ?? ""))
        } else {
            self = .failed(.other)
        }
    }
}

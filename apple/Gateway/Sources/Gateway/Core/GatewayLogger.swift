/// Something worth a line in a log. It can hold what is listed here and nothing else, so that no query
/// string, body, header, file name or token can get into a log by mistake.
public enum GatewayLogEvent: Sendable, Equatable {
    /// Paperless-ngx did not answer, or its answer broke off.
    case paperlessDidNotAnswer(method: String, path: String, errorType: String)
    /// Paperless-ngx answered with a status of 500 or above.
    case paperlessFailed(method: String, path: String, status: Int)
    /// Paperless-ngx sent JSON of a shape that the gateway does not know.
    case unreadableAnswer(errorType: String)
    /// An error in the gateway itself, or of the session store.
    case internalError(method: String, path: String, errorType: String)
}

/// Where the gateway reports to. Without one it logs nothing.
public protocol GatewayLogger: Sendable {
    func log(_ event: GatewayLogEvent)
}

/// The name of the type of an error, never its text, which may quote what was sent.
func typeName(_ error: any Error) -> String {
    String(describing: type(of: error))
}

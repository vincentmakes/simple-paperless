import Gateway

extension GatewayLogEvent {
    /// For the log of the system. Nothing but what the event has: method, path, status, type of the error.
    public var line: String {
        switch self {
        case .paperlessDidNotAnswer(let method, let path, let errorType):
            "\(method) \(path): no answer (\(errorType))"
        case .paperlessFailed(let method, let path, let status):
            "\(method) \(path): \(status)"
        case .unreadableAnswer(let errorType):
            "An answer of Paperless-ngx has an unknown shape (\(errorType))"
        case .internalError(let method, let path, let errorType):
            "\(method) \(path): internal error (\(errorType))"
        }
    }
}

import Gateway
import Shell
import os

/// The gateway's log in that of the system. An event holds method, path, status and the type of an error, so
/// it may be read by everybody; nothing else is logged in this app.
struct SystemLog: GatewayLogger {
    private static let logger = Logger(subsystem: "me.verdet.simplepaperless", category: "gateway")

    func log(_ event: GatewayLogEvent) {
        Self.logger.error("\(event.line, privacy: .public)")
    }

    /// For what goes wrong outside of a request. The type of the error only: its text may quote an address.
    static func report(_ error: any Error, while action: StaticString) {
        logger.error(
            "\(String(describing: action), privacy: .public): \(String(describing: type(of: error)), privacy: .public)"
        )
    }
}

import Foundation

/// The address of the web client inside of the app: `app://simple-paperless/`. Nothing outside of this app
/// ever answers there.
public enum AppOrigin {
    public static let scheme = "app"
    public static let host = "simple-paperless"
    public static let root = URL(string: "app://simple-paperless/")!

    /// Whether an address is on this origin. A port or a user name makes it another one.
    public static func contains(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: true) else { return false }
        return parts.scheme?.lowercased() == scheme && parts.host?.lowercased() == host
            && parts.port == nil && parts.user == nil && parts.password == nil
    }

    /// The same for what WebKit says about the frame that sent a message. Its port is 0 if there is none.
    public static func isOwn(scheme: String, host: String, port: Int) -> Bool {
        scheme.lowercased() == self.scheme && host.lowercased() == self.host && port == 0
    }
}

import Foundation

/// The name of something that the page may ask for once.
enum OneTimeID {
    /// 192 bits from the system's generator, so that no script could guess it. URL-safe Base64, which fits the
    /// pattern that the page checks: `^[A-Za-z0-9_-]{1,64}$`.
    static func make() -> String {
        var generator = SystemRandomNumberGenerator()
        let bytes = (0..<24).map { _ in UInt8.random(in: .min ... .max, using: &generator) }
        return Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    }
}

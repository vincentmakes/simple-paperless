/// The response headers that keep the web client to its own origin, as `SecurityHeadersMiddleware` in
/// `backend/app/core/security.py`. The shell of the app puts the same ones on the files of the client.
///
/// Without `Strict-Transport-Security` and `Cross-Origin-Opener-Policy`: the app's scheme has no TLS of its
/// own, and nobody else opens its window.
public enum SecurityHeaders {
    /// `data:` images are the icons in AG Grid's style sheet, and `unsafe-inline` styles are those that
    /// MUI and AG Grid inject. Do not loosen it here: the policy is the one of the Python gateway, and the
    /// replayed contract compares it.
    public static let contentSecurityPolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "img-src 'self' data:; font-src 'self'; connect-src 'self'; "
        + "worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
        + "frame-ancestors 'none'"

    public static let all: HeaderList = [
        "Content-Security-Policy": contentSecurityPolicy,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
        "Permissions-Policy":
            "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()",
        "Cross-Origin-Resource-Policy": "same-origin",
    ]

    /// What a route has set itself wins: a file has a policy and a cache time of its own.
    static func complete(_ response: inout GatewayResponse, path: String) {
        response.headers.fill(from: all)
        if path == "/api" || path.hasPrefix("/api/") {
            response.headers.fill(from: ["Cache-Control": "no-store"])
        }
    }
}

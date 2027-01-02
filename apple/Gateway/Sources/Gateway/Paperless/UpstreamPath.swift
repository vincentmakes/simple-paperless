import Foundation

/// A path of Paperless-ngx's API, relative to the address of the configuration.
///
/// It is written out where it is used, and only ids and constants can be put into it:
/// `"/api/documents/\(id)/"`. A text from a request does not compile.
struct UpstreamPath: Sendable, ExpressibleByStringInterpolation {
    let text: String

    init(stringLiteral value: String) { text = value }

    init(stringInterpolation: StringInterpolation) { text = stringInterpolation.text }

    struct StringInterpolation: StringInterpolationProtocol {
        fileprivate var text = ""

        init(literalCapacity: Int, interpolationCount: Int) {}

        mutating func appendLiteral(_ literal: String) { text += literal }

        mutating func appendInterpolation(_ id: Int) { text += String(id) }

        mutating func appendInterpolation(_ segment: StaticString) { text += segment.description }
    }
}

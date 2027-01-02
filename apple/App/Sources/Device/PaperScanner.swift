import Foundation
import Shell

/// Scans paper into one PDF. (Foundation has a `Scanner`, for text.)
@MainActor
protocol PaperScanner {
    var isAvailable: Bool { get }
    /// The file, which belongs to the caller, or `nil` when the user has cancelled. Throws a `ShellRefusal`.
    func scan() async throws -> URL?
}

@MainActor
func makeScanner(files: TemporaryFiles) -> any PaperScanner {
    #if canImport(VisionKit) && os(iOS)
        DocumentScanner(files: files)
    #else
        NoScanner()
    #endif
}

/// A Mac has no document camera.
struct NoScanner: PaperScanner {
    let isAvailable = false
    func scan() async throws -> URL? { throw ShellRefusal.unavailable }
}

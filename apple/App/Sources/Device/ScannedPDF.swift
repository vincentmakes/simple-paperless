import CoreGraphics
import Foundation
import Shell

/// Puts scanned pages into one PDF.
enum ScannedPDF {
    /// The longer side of A4, in points.
    private static let longSide: CGFloat = 842

    /// - Parameter pages: JPEG files. They go into the PDF as they are: an image that is made from JPEG data is
    ///   not compressed anew. Away from the main thread.
    static func write(_ pages: [Data], to url: URL) async throws {
        guard let context = CGContext(url as CFURL, mediaBox: nil, nil) else { throw ShellRefusal.failed }
        do {
            for page in pages {
                guard let source = CGDataProvider(data: page as CFData),
                    let image = CGImage(
                        jpegDataProviderSource: source, decode: nil, shouldInterpolate: true,
                        intent: .defaultIntent)
                else { throw ShellRefusal.failed }
                let scale = longSide / CGFloat(max(image.width, image.height))
                var box = CGRect(
                    x: 0, y: 0, width: CGFloat(image.width) * scale, height: CGFloat(image.height) * scale)
                context.beginPage(mediaBox: &box)
                context.draw(image, in: box)
                context.endPage()
            }
            context.closePDF()
        } catch {
            context.closePDF()
            try? FileManager.default.removeItem(at: url)
            throw error
        }
    }
}

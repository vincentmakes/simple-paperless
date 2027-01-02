import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers
import XCTest

@testable import SimplePaperless

final class ScannedPDFTests: XCTestCase {
    func testEveryPictureIsAPageInItsOwnShape() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).pdf")
        defer { try? FileManager.default.removeItem(at: file) }
        try await ScannedPDF.write(
            [jpeg(width: 1000, height: 2000), jpeg(width: 800, height: 400)], to: file)
        let document = try XCTUnwrap(PDFDocument(url: file))
        XCTAssertEqual(document.pageCount, 2)
        let sizes = (0..<2).compactMap { document.page(at: $0)?.bounds(for: .mediaBox).size }
        XCTAssertEqual(sizes, [CGSize(width: 421, height: 842), CGSize(width: 842, height: 421)])
    }

    private func jpeg(width: Int, height: Int) throws -> Data {
        let context = try XCTUnwrap(
            CGContext(
                data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let data = NSMutableData()
        let target = try XCTUnwrap(
            CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(target, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(target))
        return data as Data
    }
}

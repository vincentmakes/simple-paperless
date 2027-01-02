#if canImport(VisionKit) && os(iOS)
    import Foundation
    import Shell
    import UIKit
    import VisionKit

    /// The scanner of the system, the one of the Notes app.
    @MainActor
    final class DocumentScanner: NSObject, PaperScanner {
        private let files: TemporaryFiles
        /// There while the scanner is open.
        private var continuation: CheckedContinuation<Void, any Error>?
        /// What was saved; `nil` when it was cancelled.
        private var pages: VNDocumentCameraScan?

        init(files: TemporaryFiles) { self.files = files }

        var isAvailable: Bool { VNDocumentCameraViewController.isSupported }

        func scan() async throws -> URL? {
            guard isAvailable, let presenter = Dialogs.topViewController() else {
                throw ShellRefusal.unavailable
            }
            guard continuation == nil else { throw ShellRefusal.busy }
            pages = nil
            try await withCheckedThrowingContinuation {
                (continuation: CheckedContinuation<Void, any Error>) in
                self.continuation = continuation
                let camera = VNDocumentCameraViewController()
                camera.delegate = self
                // A sheet could be swiped away without a word to the delegate.
                camera.modalPresentationStyle = .fullScreen
                presenter.present(camera, animated: true)
            }
            guard let pages, pages.pageCount > 0 else { return nil }
            self.pages = nil
            var images: [Data] = []
            for index in 0..<pages.pageCount {
                images.append(try await ScannedPage.jpeg(of: pages.imageOfPage(at: index)))
            }
            let file = try files.newFile()
            try await ScannedPDF.write(images, to: file)
            return file
        }

        private func end(_ camera: VNDocumentCameraViewController, _ result: Result<Void, any Error>) {
            camera.dismiss(animated: true)
            continuation?.resume(with: result)
            continuation = nil
        }
    }

    // `@preconcurrency`: the protocol says nothing about the main actor, but UIKit calls it there.
    extension DocumentScanner: @preconcurrency VNDocumentCameraViewControllerDelegate {
        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan
        ) {
            pages = scan
            end(controller, .success(()))
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            end(controller, .success(()))
        }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFailWithError error: any Error
        ) {
            end(controller, .failure(error))
        }
    }

    enum ScannedPage {
        /// About 250 dots per inch on A4: enough for the text recognition of Paperless-ngx, and less than a
        /// megabyte with this quality. The camera gives several times that.
        private static let maxPixels: CGFloat = 2900
        private static let quality: CGFloat = 0.6

        /// Away from the main thread. Drawn anew, which also turns an image that is only marked as turned.
        static func jpeg(of image: UIImage) async throws -> Data {
            let pixels = CGSize(
                width: image.size.width * image.scale, height: image.size.height * image.scale)
            let longest = max(pixels.width, pixels.height)
            guard longest > 0 else { throw ShellRefusal.failed }
            let factor = min(1, maxPixels / longest)
            let size = CGSize(
                width: (pixels.width * factor).rounded(), height: (pixels.height * factor).rounded())
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            return UIGraphicsImageRenderer(size: size, format: format)
                .jpegData(withCompressionQuality: quality) { _ in
                    image.draw(in: CGRect(origin: .zero, size: size))
                }
        }
    }
#endif

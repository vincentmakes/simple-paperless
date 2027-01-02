import Foundation
import Shell
import UniformTypeIdentifiers

#if os(iOS)
    import UIKit
#endif

/// What another app has shared, and the way to copies of it.
///
/// On the main actor, because nothing says that an `NSItemProvider` may be used from several threads. The copying
/// is done in its callbacks, which come on threads of their own.
@MainActor
final class SharedItems {
    private let providers: [NSItemProvider]

    init(_ context: NSExtensionContext?) {
        let items = (context?.inputItems ?? []).compactMap { $0 as? NSExtensionItem }
        providers = items.flatMap { $0.attachments ?? [] }
    }

    /// As far as they are known before the files are there.
    var names: [String] {
        providers.enumerated().map { $0.element.suggestedName ?? Texts.unnamed(String($0.offset + 1)) }
    }

    /// The copy of one of them, in `folder`.
    func file(at position: Int, in folder: URL) async throws -> SharedFile {
        let provider = providers[position]
        guard let source = SharedType.source(among: provider.registeredTypeIdentifiers) else {
            throw SharedFile.NotAFile()
        }
        let suggested = provider.suggestedName
        let arrival = Arrival<SharedFile>()
        // `@Sendable` in both cases: without it the closure would belong to the main actor, and the program would
        // end as soon as it is called on another thread.
        switch source {
        case .file(let type):
            let progress = provider.loadFileRepresentation(forTypeIdentifier: type) { @Sendable url, error in
                arrival.resolve(
                    Result {
                        guard let url else { throw error ?? SharedFile.NotAFile() }
                        // Now: the file is gone when this returns.
                        return try copy(url, type: type, suggested: suggested, into: folder)
                    })
            }
            do {
                return try await arrival.value()
            } catch {
                progress.cancel()
                throw error
            }
        case .object(let type):
            provider.loadItem(forTypeIdentifier: type, options: nil) { @Sendable item, error in
                arrival.resolve(
                    Result {
                        guard let item else { throw error ?? SharedFile.NotAFile() }
                        return try write(item, type: type, suggested: suggested, into: folder)
                    })
            }
            return try await arrival.value()
        }
    }
}

private func copy(_ url: URL, type: String, suggested: String?, into folder: URL) throws -> SharedFile {
    let name = SharedName.make(
        suggested: suggested, original: url.lastPathComponent, type: type,
        usualEnding: UTType(type)?.preferredFilenameExtension)
    return try SharedFile(copying: url, into: folder, name: name)
}

/// An address on a Mac, or a picture that an app has in memory, such as a screenshot that was just taken.
private func write(
    _ item: any NSSecureCoding, type: String, suggested: String?, into folder: URL
) throws -> SharedFile {
    if let url = item as? URL { return try copyOriginal(url, type: type, suggested: suggested, into: folder) }
    if let data = item as? Data {
        if type == SharedType.fileAddress {
            guard let url = URL(dataRepresentation: data, relativeTo: nil) else {
                throw SharedFile.NotAFile()
            }
            return try copyOriginal(url, type: type, suggested: suggested, into: folder)
        }
        let name = SharedName.make(suggested: suggested, original: nil, type: type)
        return try SharedFile(writing: data, into: folder, name: name)
    }
    #if os(iOS)
        if let data = (item as? UIImage)?.jpegData(compressionQuality: 0.9) {
            let name = SharedName.make(suggested: suggested, original: nil, type: SharedType.jpeg)
            return try SharedFile(writing: data, into: folder, name: name)
        }
    #endif
    throw SharedFile.NotAFile()
}

/// The file of the other app itself, which this one may read only for as long as it says so.
private func copyOriginal(
    _ url: URL, type: String, suggested: String?, into folder: URL
) throws -> SharedFile {
    guard url.isFileURL else { throw SharedFile.NotAFile() }
    let isScoped = url.startAccessingSecurityScopedResource()
    defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
    return try copy(url, type: type, suggested: suggested, into: folder)
}

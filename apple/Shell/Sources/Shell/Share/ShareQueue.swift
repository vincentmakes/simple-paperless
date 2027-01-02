import Foundation

/// Sends the files of a share, one after the other, like the queue of the web client. So there is never more than
/// one copy on the disk, and a slow line is not shared out among ten uploads.
public struct ShareQueue: Sendable {
    /// Gets the file at a position, and puts its copy into the folder.
    public typealias Fetch = @Sendable (_ position: Int, _ folder: URL) async throws -> SharedFile
    public typealias Send = @Sendable (SharedFile) async -> ShareOutcome

    private let folder: ShareFolder
    private let fetch: Fetch
    private let send: Send

    /// - Parameter folder: Is removed at the end.
    public init(folder: ShareFolder, fetch: @escaping Fetch, send: @escaping Send) {
        self.folder = folder
        self.fetch = fetch
        self.send = send
    }

    /// Returns when every file has come to an end. A failure does not stop the files after it; cancelling the task
    /// does.
    public func run(count: Int, report: @Sendable (ShareList.Change) async -> Void) async {
        defer { folder.remove() }
        for position in 0..<count {
            guard !Task.isCancelled else {
                await report(.init(position: position, state: .cancelled))
                continue
            }
            await report(.init(position: position, state: .sending))
            await report(.init(position: position, state: await state(of: position, report: report)))
        }
    }

    private func state(
        of position: Int, report: @Sendable (ShareList.Change) async -> Void
    ) async -> ShareList.State {
        // Its own folder, so that a copy that arrives after its turn cannot be taken for the next file.
        let place = folder.url.appendingPathComponent(String(position))
        defer { try? FileManager.default.removeItem(at: place) }
        let file: SharedFile
        do {
            try FileManager.default.createDirectory(at: place, withIntermediateDirectories: false)
            file = try await fetch(position, place)
        } catch {
            return Task.isCancelled ? .cancelled : .failed(.unreadable)
        }
        await report(.init(position: position, state: .sending, name: file.name))
        switch await send(file) {
        case .sent: return .sent
        // The answer to an upload that was given up says nothing about the file.
        case .failed(let failure): return Task.isCancelled ? .cancelled : .failed(failure)
        }
    }
}

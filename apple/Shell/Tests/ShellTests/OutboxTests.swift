import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct OutboxTests {
    private let folder = Folder()
    private let clock = Box(Date(timeIntervalSince1970: 1_000_000))

    private func outbox() -> Outbox {
        let clock = clock
        return Outbox(directory: folder.url.appendingPathComponent("outbox")) { clock.value }
    }

    private func append(
        _ text: String, to id: String, in outbox: Outbox, limit: Int = 100
    ) async throws -> Int {
        try await outbox.append(id, .data(Data(text.utf8)), limit: limit)
    }

    @Test func piecesBecomeOneFileInTheirOrder() async throws {
        let outbox = outbox()
        let id = try await outbox.begin()
        #expect(try await append("%PDF", to: id, in: outbox) == 4)
        // WebKit hands a body over as data or as a stream, which has become a file by then.
        let piece = folder.write("-1.7", to: "piece")
        #expect(try await outbox.append(id, .file(piece), limit: 100) == 8)
        #expect(try await append(" end", to: id, in: outbox) == 12)

        let taken = try #require(await outbox.take(id))
        #expect(taken.size == 12)
        #expect(try Data(contentsOf: taken.file) == Data("%PDF-1.7 end".utf8))
        // The file of the piece belongs to whoever has made it.
        #expect(folder.contents == ["outbox", "outbox/\(id)", "piece"])
        #expect(await outbox.take(id) == nil)
        await #expect(throws: Outbox.Refusal.unknown) { try await append("x", to: id, in: outbox) }
    }

    /// What WebKit makes of a piece whose bytes it drops. The page sees it in the size.
    @Test func aPieceWithoutBytesAddsNothing() async throws {
        let outbox = outbox()
        let id = try await outbox.begin()
        #expect(try await append("%PDF", to: id, in: outbox) == 4)
        #expect(try await outbox.append(id, .none, limit: 100) == 4)
    }

    @Test func nobodyElseMayReadTheFile() async throws {
        let outbox = outbox()
        let id = try await outbox.begin()
        let file = try #require(await outbox.take(id)).file
        let mode = try FileManager.default.attributesOfItem(atPath: file.path)[.posixPermissions]
        #expect((mode as? NSNumber)?.intValue == 0o600)
    }

    @Test func idsFitThePatternOfThePageAndDiffer() async throws {
        let outbox = outbox()
        var ids: Set<String> = []
        for _ in 0..<50 {
            let id = try await outbox.begin()
            ids.insert(id)
            await outbox.drop(id)
        }
        #expect(ids.count == 50)
        #expect(ids.allSatisfy { $0.wholeMatch(of: /[A-Za-z0-9_-]{1,64}/) != nil })
    }

    @Test(arguments: ["", "x", "../secret", "outbox"])
    func anUnknownIdIsNothing(id: String) async throws {
        let outbox = outbox()
        folder.write("secret", to: "secret")
        let known = try await outbox.begin()
        #expect(await outbox.take(id) == nil)
        await #expect(throws: Outbox.Refusal.unknown) { try await append("x", to: id, in: outbox) }
        await outbox.drop(id)
        #expect(folder.contents == ["outbox", "outbox/\(known)", "secret"])
    }

    @Test func whatIsTooLargeIsDropped() async throws {
        let outbox = outbox()
        let id = try await outbox.begin()
        #expect(try await append("12345", to: id, in: outbox, limit: 10) == 5)
        #expect(try await append("67890", to: id, in: outbox, limit: 10) == 10)
        await #expect(throws: Outbox.Refusal.tooLarge) {
            try await append("1", to: id, in: outbox, limit: 10)
        }
        #expect(folder.contents == ["outbox"])
        #expect(await outbox.take(id) == nil)
    }

    /// With a gap in it, the body is of no use.
    @Test func aPieceThatCannotBeReadEndsTheBody() async throws {
        let outbox = outbox()
        let id = try await outbox.begin()
        await #expect(throws: (any Error).self) {
            try await outbox.append(
                id, .file(folder.url.appendingPathComponent("missing")), limit: 100)
        }
        #expect(folder.contents == ["outbox"])
    }

    @Test func thereIsPlaceForAFewOnly() async throws {
        let outbox = outbox()
        var ids: [String] = []
        for _ in 0..<Outbox.maxBodies { ids.append(try await outbox.begin()) }
        await #expect(throws: Outbox.Refusal.tooMany) { try await outbox.begin() }
        // The older ones are all still there, and one that is done makes place.
        for id in ids { #expect(try await append("x", to: id, in: outbox) == 1) }
        await outbox.drop(ids[0])
        _ = try await outbox.begin()
    }

    @Test func tenMinutesAfterTheLastPieceItIsGone() async throws {
        let outbox = outbox()
        let (left, busy) = (try await outbox.begin(), try await outbox.begin())
        clock.update { $0 += 9 * 60 }
        #expect(try await append("x", to: busy, in: outbox) == 1)
        clock.update { $0 += 60 }
        #expect(await outbox.take(left) == nil)
        #expect(folder.contents == ["outbox", "outbox/\(busy)"])
        clock.update { $0 += 9 * 60 }
        await #expect(throws: Outbox.Refusal.unknown) { try await append("x", to: busy, in: outbox) }
        #expect(folder.contents == ["outbox"])
    }

    @Test func whatACrashHasLeftIsDeleted() async throws {
        folder.write("old", to: "outbox/left-over")
        let id = try await outbox().begin()
        #expect(folder.contents == ["outbox", "outbox/\(id)"])
    }

    @Test func everythingCanBeForgotten() async throws {
        let outbox = outbox()
        let ids = [try await outbox.begin(), try await outbox.begin()]
        await outbox.removeAll()
        #expect(folder.contents == ["outbox"])
        for id in ids { #expect(await outbox.take(id) == nil) }
    }
}

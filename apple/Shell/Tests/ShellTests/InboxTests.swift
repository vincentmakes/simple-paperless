import Foundation
import Gateway
import Testing

@testable import Shell

@Suite struct InboxTests {
    private let folder = Folder()
    private let clock = Box(Date(timeIntervalSince1970: 1_000_000))

    private func inbox() -> Inbox {
        let clock = clock
        return Inbox(directory: folder.url.appendingPathComponent("inbox")) { clock.value }
    }

    private func add(to inbox: Inbox, _ text: String = "%PDF") async throws -> InboxFile {
        try await inbox.add(
            fileAt: folder.write(text, to: "scan-\(UUID())"), name: "Scan.pdf", type: "application/pdf")
    }

    @Test func aFileIsHandedOutOnce() async throws {
        let inbox = inbox()
        let file = try await add(to: inbox)
        #expect(file.name == "Scan.pdf" && file.type == "application/pdf" && file.size == 4)
        #expect(folder.contents == ["inbox", "inbox/\(file.id)"])

        let taken = try #require(await inbox.take(file.id))
        #expect(taken.file == file)
        #expect(await inbox.take(file.id) == nil)
        #expect(try await taken.body.collect() == Data("%PDF".utf8))
        #expect(folder.contents == ["inbox"])
    }

    @Test func aFileThatNobodyReadsIsDeletedAsWell() async throws {
        let inbox = inbox()
        let file = try await add(to: inbox)
        #expect(await inbox.take(file.id) != nil)
        #expect(folder.contents == ["inbox"])
    }

    @Test func idsFitThePatternOfThePageAndDiffer() async throws {
        let inbox = inbox()
        var ids: Set<String> = []
        for _ in 0..<50 { ids.insert(try await add(to: inbox).id) }
        #expect(ids.count == 50)
        #expect(ids.allSatisfy { $0.wholeMatch(of: /[A-Za-z0-9_-]{1,64}/) != nil })
    }

    @Test(arguments: ["", "x", "../secret", "inbox"])
    func anUnknownIdIsNothing(id: String) async throws {
        let inbox = inbox()
        _ = try await add(to: inbox)
        #expect(await inbox.take(id) == nil)
    }

    @Test func afterTenMinutesItIsGone() async throws {
        let inbox = inbox()
        let old = try await add(to: inbox)
        clock.update { $0 += 9 * 60 }
        let young = try await add(to: inbox)
        clock.update { $0 += 60 }
        #expect(await inbox.take(old.id) == nil)
        #expect(folder.contents == ["inbox", "inbox/\(young.id)"])
        #expect(await inbox.take(young.id) != nil)
    }

    @Test func whatACrashHasLeftIsDeleted() async throws {
        folder.write("old", to: "inbox/left-over")
        let file = try await add(to: inbox())
        #expect(folder.contents == ["inbox", "inbox/\(file.id)"])
    }

    @Test func everythingCanBeForgotten() async throws {
        let inbox = inbox()
        let file = try await add(to: inbox)
        await inbox.removeAll()
        #expect(await inbox.take(file.id) == nil)
        #expect(folder.contents == ["inbox"])
    }

    @Test func onlyOneOfManyGetsIt() async throws {
        let inbox = inbox()
        let file = try await add(to: inbox)
        let count = await withTaskGroup(of: Bool.self) { group in
            for _ in 0..<20 { group.addTask { await inbox.take(file.id) != nil } }
            return await group.reduce(0) { $0 + ($1 ? 1 : 0) }
        }
        #expect(count == 1)
    }
}

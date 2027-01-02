import Foundation
import Testing

@testable import Gateway

@Suite struct BodyStreamTests {
    private let chunks = [Data("ab".utf8), Data("c".utf8), Data("d".utf8)]

    @Test func readToTheEnd() async throws {
        let released = Counter()
        let stream = BodyStream(chunks) { released.increase() }
        #expect(try await stream.collect() == Data("abcd".utf8))
        #expect(released.value == 1)
        // It is over, and not read again.
        #expect(try await stream.collect().isEmpty)
        stream.release()
        #expect(released.value == 1)
    }

    @Test func aReaderThatStopsReleasesIt() async throws {
        let released = Counter()
        let stream = BodyStream(chunks) { released.increase() }
        for try await _ in stream { break }
        #expect(released.value == 1)
        // A part must not look like the whole.
        await #expect(throws: CancellationError.self) { try await stream.collect() }
    }

    @Test func oneThatNobodyReadsIsReleased() {
        let released = Counter()
        do { _ = BodyStream(chunks) { released.increase() } }
        #expect(released.value == 1)
    }

    @Test func anErrorReleasesIt() async {
        let released = Counter()
        let stream = BodyStream(next: { throw UpstreamFailure.interrupted }, release: { released.increase() })
        await #expect(throws: UpstreamFailure.interrupted) { try await stream.collect() }
        #expect(released.value == 1)
    }

    @Test(.timeLimit(.minutes(1))) func aCancelledReaderReleasesItWhileItWaits() async {
        let released = Counter()
        let waiting = Counter()
        let stream = BodyStream(
            next: {
                waiting.increase()
                try await Task.sleep(for: .seconds(3600))
                return nil
            }, release: { released.increase() })
        let reader = Task { try await stream.collect() }
        while waiting.value == 0 { await Task.yield() }
        reader.cancel()
        await #expect(throws: CancellationError.self) { try await reader.value }
        #expect(released.value == 1)
    }

    @Test func itIsReadOnlyAsFastAsItIsAskedFor() async throws {
        let asked = Counter()
        let stream = BodyStream(next: {
            asked.increase()
            return Data([1])
        })
        var reader = stream.makeAsyncIterator()
        _ = try await reader.next()
        _ = try await reader.next()
        #expect(asked.value == 2)
    }
}

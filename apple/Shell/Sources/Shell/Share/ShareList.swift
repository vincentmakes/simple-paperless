/// The files of a share and how far they are: what the screen shows.
public struct ShareList: Sendable, Equatable {
    public enum State: Sendable, Equatable {
        case waiting
        case sending
        case sent
        case failed(ShareFailure)
        case cancelled
    }

    public struct Entry: Sendable, Equatable, Identifiable {
        /// Its position.
        public let id: Int
        public internal(set) var name: String
        public internal(set) var state = State.waiting
    }

    public struct Change: Sendable, Equatable {
        public let position: Int
        public let state: State
        /// Set as soon as the name is known for certain, which is when the file is there.
        public var name: String?
    }

    public private(set) var entries: [Entry]

    public init(names: [String]) {
        entries = names.enumerated().map { Entry(id: $0.offset, name: $0.element) }
    }

    public mutating func apply(_ change: Change) {
        entries[change.position].state = change.state
        if let name = change.name { entries[change.position].name = name }
    }

    /// For what stops the whole share before its first file.
    public mutating func fail(_ failure: ShareFailure) {
        for position in entries.indices { entries[position].state = .failed(failure) }
    }

    /// Nothing is waiting or under way any more.
    public var isFinished: Bool { !entries.contains { $0.state == .waiting || $0.state == .sending } }
    public var isAllSent: Bool { !entries.isEmpty && entries.allSatisfy { $0.state == .sent } }
}

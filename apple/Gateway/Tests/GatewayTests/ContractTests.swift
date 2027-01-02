import Foundation
import Testing

@testable import Gateway

extension Case: CustomTestStringConvertible {
    var testDescription: String { name }
}

@Suite("The contract with the Python gateway")
struct ContractTests {
    /// Without this, a missing directory would be no cases, and no cases would be a success.
    @Test func thereAreCases() throws {
        switch Contract.loaded {
        case .success: print(Contract.summary)
        case .failure(let problem): Issue.record(Comment(rawValue: problem.reason))
        }
        #expect(!Contract.replayed.isEmpty, Comment(rawValue: Contract.howToGetThem))
    }

    /// An entry that fits nothing is left over from something that is ported or renamed. A flag that is not
    /// known here may mean anything.
    @Test func theListsFitTheCases() {
        for entry in Contract.pendingModules {
            #expect(
                Contract.all.contains { $0.module == entry || $0.name.prefix { $0 != "[" } == entry },
                "\(entry) in pendingModules fits no case")
        }
        #expect(Set(Contract.all.flatMap(\.flags)).isSubset(of: Contract.flagsNotReplayed))
    }

    @Test("The same requests and the same answers", .timeLimit(.minutes(1)), arguments: Contract.replayed)
    func replay(_ recorded: Case) async {
        for problem in await Replay().run(recorded) { Issue.record(Comment(rawValue: problem)) }
    }
}

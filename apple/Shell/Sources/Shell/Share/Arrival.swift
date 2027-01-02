import Foundation

/// Something that a callback of the system brings, for code that waits with `await`.
///
/// Unlike a bare continuation it ends with the task: a file that first has to come out of iCloud can take minutes,
/// and somebody who cancels should not have to wait for it.
///
/// `@unchecked`: `state` is the only thing that changes, and it is private and touched only inside of `lock`.
public final class Arrival<Value: Sendable>: @unchecked Sendable {
    private enum State {
        case nothing
        case awaited(CheckedContinuation<Value, any Error>)
        case arrived(Result<Value, any Error>)
        case done
    }

    private let lock = NSLock()
    private var state = State.nothing

    public init() {}

    /// The first one counts; what comes later is dropped.
    public func resolve(_ result: Result<Value, any Error>) {
        let waiting: CheckedContinuation<Value, any Error>? = lock.withLock {
            switch state {
            case .nothing:
                state = .arrived(result)
                return nil
            case .awaited(let continuation):
                state = .done
                return continuation
            case .arrived, .done:
                return nil
            }
        }
        waiting?.resume(with: result)
    }

    /// Waits for it. To be called once.
    public func value() async throws -> Value {
        try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                let arrived: Result<Value, any Error>? = lock.withLock {
                    if case .arrived(let result) = state {
                        state = .done
                        return result
                    }
                    state = .awaited(continuation)
                    return nil
                }
                if let arrived { continuation.resume(with: arrived) }
            }
        } onCancel: {
            resolve(.failure(CancellationError()))
        }
    }
}

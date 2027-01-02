import Foundation

/// A server on this computer that does what the test says, byte by byte: also what no proper server does. One
/// request for each connection, each on a thread of its own.
///
/// Whoever sends an answer in pieces says `Content-Type: application/json`: Apple's `URLSession` holds back the
/// first 512 bytes of an answer whose type is missing or vague, to guess what it is.
final class LoopbackServer: Sendable {
    struct Failed: Error {
        let step: String
        let number = errno
    }

    struct Request: Sendable {
        /// Everything before the empty line.
        let head: String
        let body: Data

        var target: String { String(head.split(separator: " ")[1]) }

        func header(_ name: String) -> String? {
            head.components(separatedBy: "\r\n").dropFirst().lazy
                .map { $0.split(separator: ":", maxSplits: 1).map(String.init) }
                .first { $0.count == 2 && $0[0].lowercased() == name.lowercased() }?[1].trimmingCharacters(
                    in: .whitespaces)
        }
    }

    /// Where the answer goes.
    struct Connection: Sendable {
        fileprivate let descriptor: Int32

        func send(_ text: String) { _ = send(Data(text.utf8)) }

        /// `false` when the other side has gone.
        func send(_ data: Data) -> Bool {
            data.withUnsafeBytes { bytes in
                var offset = 0
                while offset < bytes.count {
                    let count = systemSend(descriptor, bytes.baseAddress! + offset, bytes.count - offset)
                    if count <= 0 { return false }
                    offset += count
                }
                return true
            }
        }

        /// Waits until the other side closes the connection.
        func waitForTheEnd() { while receive() != nil {} }

        fileprivate func receive() -> Data? {
            var buffer = [UInt8](repeating: 0, count: 64 * 1024)
            let count = recv(descriptor, &buffer, buffer.count, 0)
            return count > 0 ? Data(buffer[..<count]) : nil
        }
    }

    let port: UInt16
    private let descriptor: Int32

    var url: String { "http://127.0.0.1:\(port)" }

    /// To write to a connection that the other side has closed would end the process. With `MSG_NOSIGNAL` on Linux and
    /// `SO_NOSIGPIPE` on Darwin it would take two ways to prevent it, and the latter fails on a closed connection.
    private static let brokenPipesAreNoSignal: Void = { _ = signal(SIGPIPE, SIG_IGN) }()

    /// - Parameter pause: After each megabyte of a body, in seconds: a server that reads slowly.
    init(pause: Double = 0, _ answer: @escaping @Sendable (Request, Connection) -> Void) throws {
        Self.brokenPipesAreNoSignal
        #if canImport(Darwin)
            let stream = SOCK_STREAM
        #else
            let stream = Int32(SOCK_STREAM.rawValue)
        #endif
        let listener = socket(AF_INET, stream, 0)
        guard listener >= 0 else { throw Failed(step: "socket") }
        var address = sockaddr_in()
        #if canImport(Darwin)
            address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        #endif
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = UInt32(0x7F00_0001).bigEndian
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(listener, $0, length) == 0 && listen(listener, 64) == 0
                    && getsockname(listener, $0, &length) == 0
            }
        }
        guard bound else {
            close(listener)
            throw Failed(step: "bind")
        }
        descriptor = listener
        port = UInt16(bigEndian: address.sin_port)
        Thread.detachNewThread {
            while true {
                let client = accept(listener, nil, nil)
                guard client >= 0 else { return }
                Thread.detachNewThread {
                    let connection = Connection(descriptor: client)
                    if let request = Self.read(connection, pause: pause) { answer(request, connection) }
                    shutdown(client, Int32(SHUT_RDWR))
                    close(client)
                }
            }
        }
    }

    deinit {
        // Wakes up `accept`, which `close` alone does not on Linux.
        shutdown(descriptor, Int32(SHUT_RDWR))
        close(descriptor)
    }

    private static func read(_ connection: Connection, pause: Double) -> Request? {
        var data = Data()
        var headEnd: Range<Data.Index>?
        while headEnd == nil {
            guard let more = connection.receive() else { return nil }
            data += more
            headEnd = data.range(of: Data("\r\n\r\n".utf8))
        }
        let head = String(decoding: data[..<headEnd!.lowerBound], as: UTF8.self)
        var body = Data(data[headEnd!.upperBound...])
        let length = Request(head: head, body: Data()).header("Content-Length").flatMap { Int($0) } ?? 0
        if Request(head: head, body: Data()).header("Expect") != nil {
            connection.send("HTTP/1.1 100 Continue\r\n\r\n")
        }
        while body.count < length {
            guard let more = connection.receive() else { return nil }
            let megabytes = body.count >> 20
            body += more
            if pause > 0, body.count >> 20 > megabytes { Thread.sleep(forTimeInterval: pause) }
        }
        return Request(head: head, body: body)
    }
}

/// `send`, which inside of `Connection` is the method.
private func systemSend(
    _ descriptor: Int32, _ bytes: UnsafeRawPointer, _ count: Int
) -> Int {
    send(descriptor, bytes, count, 0)
}

import Foundation
import Network

/// A small HTTP/1.1 server on 127.0.0.1, for the app's own web views.
///
/// This is where the cache will sit (Marble for Mac, "How it is put
/// together"): every request from a page comes here, goes on to the PC when
/// the PC can be reached, and is answered from the cache or the kept copies
/// when it can't. Pages then have one origin online and offline, and
/// localhost counts as a secure origin, which IndexedDB, Web Locks and
/// crypto.subtle need. Phase 0 checks that against WebKit's custom-scheme
/// hook (MarbleMacTests/OriginSpikeTests).
///
/// It answers one request at a time per connection and keeps connections
/// open between requests. A streamed reply (the page's event stream) goes
/// out as it comes and closes the connection when it ends. It refuses
/// WebSocket upgrades, so the runtime falls back to its event stream.
final class LocalServer: @unchecked Sendable {
    struct Request: Sendable {
        let method: String
        /// The path and query, as the page asked for them.
        let target: String
        /// Header names in lower case.
        let headers: [String: String]
        let body: Data
    }

    enum Reply: Sendable {
        case whole(status: Int, headers: [String: String], body: Data)
        case stream(status: Int, headers: [String: String], chunks: AsyncStream<Data>)

        static func text(_ status: Int, _ body: String, type: String = "text/plain; charset=utf-8") -> Reply {
            .whole(status: status, headers: ["Content-Type": type], body: Data(body.utf8))
        }
    }

    typealias Handler = @Sendable (Request) async -> Reply

    private let listener: NWListener
    private let queue = DispatchQueue(label: "app.marbledrive.local-server")
    private let handler: Handler

    init(handler: @escaping Handler) throws {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        parameters.allowLocalEndpointReuse = true
        listener = try NWListener(using: parameters)
        self.handler = handler
    }

    /// Starts listening, and returns the port it was given.
    func start() async throws -> UInt16 {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<UInt16, Error>) in
            let once = Once()
            listener.stateUpdateHandler = { [weak self] state in
                switch state {
                case .ready:
                    if once.first() { continuation.resume(returning: self?.listener.port?.rawValue ?? 0) }
                case .failed(let error):
                    if once.first() { continuation.resume(throwing: error) }
                case .cancelled:
                    if once.first() { continuation.resume(throwing: CancellationError()) }
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in self?.accept(connection) }
            listener.start(queue: queue)
        }
    }

    func stop() {
        listener.cancel()
    }

    // MARK: connections

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        read(connection, buffer: Data())
    }

    private func read(_ connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 1 << 16) { [weak self] data, _, complete, error in
            guard let self else { return }
            var buffer = buffer
            if let data { buffer.append(data) }
            let parsed = Self.parse(&buffer)
            let rest = buffer
            switch parsed {
            case .some(.request(let request)):
                Task {
                    let reply = await self.handler(request)
                    await self.send(reply, request: request, on: connection)
                    if case .whole = reply, request.headers["connection"]?.lowercased() != "close" {
                        self.queue.async { self.read(connection, buffer: rest) }
                    } else {
                        connection.cancel()
                    }
                }
            case .some(.bad):
                Task {
                    await self.send(.text(400, "Bad request"), request: nil, on: connection)
                    connection.cancel()
                }
            case .none:
                if complete || error != nil {
                    connection.cancel()
                } else {
                    self.read(connection, buffer: rest)
                }
            }
        }
    }

    private enum Parsed {
        case request(Request)
        case bad
    }

    /// A whole request from the front of the buffer, which loses it; nil
    /// while more bytes are needed.
    private static func parse(_ buffer: inout Data) -> Parsed? {
        guard let end = buffer.range(of: Data("\r\n\r\n".utf8)) else {
            return buffer.count > 64 * 1024 ? .bad : nil
        }
        guard let head = String(data: buffer[buffer.startIndex..<end.lowerBound], encoding: .utf8) else { return .bad }
        var lines = head.components(separatedBy: "\r\n")
        let first = lines.removeFirst().split(separator: " ", maxSplits: 2).map(String.init)
        guard first.count >= 2 else { return .bad }
        var headers: [String: String] = [:]
        for line in lines {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            headers[name] = headers[name].map { "\($0), \(value)" } ?? value
        }
        if headers["transfer-encoding"]?.lowercased().contains("chunked") == true { return .bad }
        let length = Int(headers["content-length"] ?? "0") ?? 0
        let bodyStart = end.upperBound
        guard buffer.distance(from: bodyStart, to: buffer.endIndex) >= length else { return nil }
        let bodyEnd = buffer.index(bodyStart, offsetBy: length)
        let body = Data(buffer[bodyStart..<bodyEnd])
        buffer = Data(buffer[bodyEnd...])
        return .request(Request(method: first[0], target: first[1], headers: headers, body: body))
    }

    // MARK: replies

    private func send(_ reply: Reply, request: Request?, on connection: NWConnection) async {
        switch reply {
        case .whole(let status, let headers, let body):
            var head = headers
            head["Content-Length"] = String(body.count)
            if head["Connection"] == nil { head["Connection"] = request?.headers["connection"]?.lowercased() == "close" ? "close" : "keep-alive" }
            var out = Self.head(status, head)
            if request?.method != "HEAD" { out.append(body) }
            await write(out, on: connection)
        case .stream(let status, let headers, let chunks):
            var head = headers
            head["Connection"] = "close"
            head["Cache-Control"] = head["Cache-Control"] ?? "no-store"
            await write(Self.head(status, head), on: connection)
            for await chunk in chunks {
                guard case .ready = connection.state else { break }
                await write(chunk, on: connection)
            }
        }
    }

    private func write(_ data: Data, on connection: NWConnection) async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            connection.send(content: data, completion: .contentProcessed { _ in continuation.resume() })
        }
    }

    private static let reason = [200: "OK", 204: "No Content", 206: "Partial Content", 301: "Moved Permanently", 302: "Found", 304: "Not Modified", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 413: "Payload Too Large", 422: "Unprocessable Content", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout"]

    private static func head(_ status: Int, _ headers: [String: String]) -> Data {
        var text = "HTTP/1.1 \(status) \(reason[status] ?? "Status")\r\n"
        for (name, value) in headers.sorted(by: { $0.key < $1.key }) {
            text += "\(name): \(value)\r\n"
        }
        text += "\r\n"
        return Data(text.utf8)
    }
}

/// True the first time it is asked, false after: a continuation resumes once.
private final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false

    func first() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if done { return false }
        done = true
        return true
    }
}

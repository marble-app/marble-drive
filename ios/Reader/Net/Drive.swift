import Foundation

/// A document or file in the drive's tree (`GET /docs?tree=1`).
struct TreeItem: Decodable, Hashable {
    let kind: String
    let path: String
    let name: String?
    let title: String?
    let ext: String?
    let modified: Double?
    let bytes: Int?
    let children: [TreeItem]?

    var flat: [TreeItem] { [self] + (children ?? []).flatMap(\.flat) }
}

enum DriveFailure: LocalizedError {
    case refused
    case unreachable(String)
    case status(Int, String)

    var errorDescription: String? {
        switch self {
        case .refused: return "The drive didn’t accept the sign-in. Sign in again."
        case .unreachable(let why): return "Can’t reach the drive. \(why)"
        case .status(let code, let message): return message.isEmpty ? "The drive answered \(code)." : message
        }
    }

    /// Sending it again would be refused again.
    var isFinal: Bool {
        if case .status(let code, _) = self { return code >= 400 && code < 500 && code != 408 && code != 429 }
        return false
    }
}

/// What the reader asks of a drive.
protocol ReaderDrive: AnyObject {
    var isDemo: Bool { get }
    var address: String { get }
    func tree(folder: String) async throws -> TreeItem
    /// A document's own bytes and the version they are.
    func source(_ doc: String) async throws -> (text: String, version: Int)
    /// Whether anything was filed on a document after `since`.
    func changed(_ doc: String, since: Int) async throws -> Bool
    /// File a batch of ops; the version the document is now.
    func post(_ doc: String, ops: [[String: Any]], base: Int?, batch: String) async throws -> Int?
    func file(_ path: String) async throws -> Data
    func blob(_ sha: String) async throws -> Data
}

extension String {
    var queryEncoded: String { addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+?#"))) ?? self }
}

final class LiveDrive: ReaderDrive {
    let origin: URL
    private let secret: String
    private let session: URLSession
    let isDemo = false
    /// This phone, as the drive counts writers.
    let client = "reader-" + String(UUID().uuidString.prefix(8)).lowercased()
    var onRefused: () -> Void = {}

    var address: String { origin.absoluteString }

    init(origin: URL, secret: String) {
        self.origin = origin
        self.secret = secret
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 40
        config.httpShouldSetCookies = false
        session = URLSession(configuration: config)
    }

    private func request(_ path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: origin)!.absoluteURL)
        r.httpMethod = method
        r.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            r.httpBody = body
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return r
    }

    private func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response): (Data, URLResponse)
        do { (data, response) = try await session.data(for: r) } catch { throw DriveFailure.unreachable(error.localizedDescription) }
        guard let http = response as? HTTPURLResponse else { throw DriveFailure.unreachable("No answer.") }
        if http.statusCode == 401 { onRefused(); throw DriveFailure.refused }
        guard (200..<300).contains(http.statusCode) else {
            let said = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? ""
            throw DriveFailure.status(http.statusCode, said)
        }
        return (data, http)
    }

    func check() async throws {
        _ = try await send(request("/docs?tree=1&folder=&files=0"))
    }

    func tree(folder: String) async throws -> TreeItem {
        let (data, _) = try await send(request("/docs?tree=1&files=1&folder=\(folder.queryEncoded)"))
        return try JSONDecoder().decode(TreeItem.self, from: data)
    }

    func source(_ doc: String) async throws -> (text: String, version: Int) {
        let (data, http) = try await send(request("/source?app=\(doc.queryEncoded)"))
        let v = Int(http.value(forHTTPHeaderField: "X-Marble-Version") ?? "") ?? 0
        return (String(decoding: data, as: UTF8.self), v)
    }

    func changed(_ doc: String, since: Int) async throws -> Bool {
        let (data, _) = try await send(request("/ops?app=\(doc.queryEncoded)&since=\(since)"))
        let said = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        if said["reset"] as? Bool == true { return true }
        return !((said["batches"] as? [Any]) ?? []).isEmpty
    }

    func post(_ doc: String, ops: [[String: Any]], base: Int?, batch: String) async throws -> Int? {
        var path = "/ops?app=\(doc.queryEncoded)&client=\(client)&batch=\(batch)"
        if let base { path += "&base=\(base)" }
        let body = try JSONSerialization.data(withJSONObject: ops)
        let (data, http) = try await send(request(path, method: "POST", body: body))
        if let v = Int(http.value(forHTTPHeaderField: "X-Marble-Version") ?? "") { return v }
        return (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["v"] as? Int
    }

    func file(_ path: String) async throws -> Data {
        try await send(request("/drive/file?path=\(path.queryEncoded)")).0
    }

    func blob(_ sha: String) async throws -> Data {
        try await send(request("/blob/\(sha)")).0
    }
}

/// A drive inside the app: a book, a paper and their shelves, for looking
/// around before signing in, and for the pictures CI takes.
final class DemoDrive: ReaderDrive {
    let isDemo = true
    let address = "Sample shelf"
    private var versions: [String: Int] = [:]
    private var sources: [String: String] = [:]

    static let files: [String: String] = [
        "Reading/Library": "Library.mrbl",
        "Reading/Books/Walden": "Walden.mrbl",
        "Reading/Papers/Paper Reader": "Paper Reader.mrbl",
        "Reading/Papers/Darwin.pdf": "Darwin.pdf",
    ]

    private func bundled(_ name: String) -> Data? {
        let base = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension
        let url = Bundle.main.url(forResource: base, withExtension: ext, subdirectory: "Sample") ?? Bundle.main.url(forResource: base, withExtension: ext)
        return url.flatMap { try? Data(contentsOf: $0) }
    }

    func tree(folder: String) async throws -> TreeItem {
        func doc(_ p: String) -> TreeItem { TreeItem(kind: "doc", path: p, name: (p as NSString).lastPathComponent, title: nil, ext: nil, modified: 1, bytes: nil, children: nil) }
        let pdf = TreeItem(kind: "file", path: "Reading/Papers/Darwin.pdf", name: "Darwin.pdf", title: nil, ext: "pdf", modified: 1, bytes: 93552, children: nil)
        return TreeItem(kind: "folder", path: "Reading", name: "Reading", title: nil, ext: nil, modified: 1, bytes: nil, children: [
            doc("Reading/Library"),
            TreeItem(kind: "folder", path: "Reading/Books", name: "Books", title: nil, ext: nil, modified: 1, bytes: nil, children: [doc("Reading/Books/Walden")]),
            TreeItem(kind: "folder", path: "Reading/Papers", name: "Papers", title: nil, ext: nil, modified: 1, bytes: nil, children: [doc("Reading/Papers/Paper Reader"), pdf]),
        ])
    }

    func source(_ doc: String) async throws -> (text: String, version: Int) {
        if let s = sources[doc] { return (s, versions[doc] ?? 0) }
        guard let name = Self.files[doc], let data = bundled(name) else { throw DriveFailure.status(404, "No document “\(doc)”.") }
        let s = String(decoding: data, as: UTF8.self)
        sources[doc] = s
        return (s, versions[doc] ?? 0)
    }

    func changed(_ doc: String, since: Int) async throws -> Bool { false }

    func post(_ doc: String, ops: [[String: Any]], base: Int?, batch: String) async throws -> Int? {
        let v = (base ?? versions[doc] ?? 0) + 1
        versions[doc] = v
        return v
    }

    func file(_ path: String) async throws -> Data {
        guard let name = Self.files[path], let data = bundled(name) else { throw DriveFailure.status(404, "No file “\(path)”.") }
        return data
    }

    func blob(_ sha: String) async throws -> Data { throw DriveFailure.status(404, "") }
}

/// What the reader keeps on the phone, per drive: each document's last copy
/// and version, each file's bytes, and the ops waiting to reach the drive.
final class LocalStore {
    let root: URL

    init(drive: String) {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let key = drive.data(using: .utf8)!.base64EncodedString().replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        root = base.appendingPathComponent("Reader/\(key.prefix(40))", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    private func url(_ kind: String, _ path: String) -> URL {
        let safe = path.replacingOccurrences(of: "/", with: "__")
        let dir = root.appendingPathComponent(kind, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(safe)
    }

    struct Copy: Codable {
        var version: Int
        /// The drive may hold changes this copy lacks (someone wrote between ours).
        var stale: Bool
        var saved: Date
    }

    func source(_ doc: String) -> (text: String, copy: Copy)? {
        guard let data = try? Data(contentsOf: url("docs", doc + ".mrbl")),
              let meta = try? Data(contentsOf: url("docs", doc + ".json")),
              let copy = try? JSONDecoder().decode(Copy.self, from: meta) else { return nil }
        return (String(decoding: data, as: UTF8.self), copy)
    }

    func save(_ doc: String, text: String, copy: Copy) {
        try? Data(text.utf8).write(to: url("docs", doc + ".mrbl"), options: .atomic)
        try? JSONEncoder().encode(copy).write(to: url("docs", doc + ".json"), options: .atomic)
    }

    func file(_ path: String) -> Data? { try? Data(contentsOf: url("files", path), options: .mappedIfSafe) }
    func fileURL(_ path: String) -> URL { url("files", path) }
    func save(file path: String, data: Data) { try? data.write(to: url("files", path), options: .atomic) }

    // MARK: the outbox

    struct Pending: Codable {
        let doc: String
        let batch: String
        let ops: Data
        let base: Int?
    }

    var outbox: [Pending] {
        get { (try? JSONDecoder().decode([Pending].self, from: Data(contentsOf: root.appendingPathComponent("outbox.json")))) ?? [] }
        set { try? JSONEncoder().encode(newValue).write(to: root.appendingPathComponent("outbox.json"), options: .atomic) }
    }

    func clear() { try? FileManager.default.removeItem(at: root) }
}

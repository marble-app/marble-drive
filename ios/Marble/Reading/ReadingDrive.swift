import Foundation

/// A document or file in the drive's tree, files included (`GET /docs?tree=1&files=1`).
struct ReadingFile: Decodable, Hashable {
    let kind: String
    let path: String
    let name: String?
    let ext: String?
    var children: [ReadingFile]? = nil

    var flat: [ReadingFile] { [self] + (children ?? []).flatMap(\.flat) }
}

/// What reading asks of a drive, beyond what the rest of the app does: a
/// document's own bytes and version, so a book opens away from the drive, and
/// ops filed straight onto the change list the web page files to.
@MainActor
protocol ReadingDrive: AnyObject {
    var isDemo: Bool { get }
    var origin: URL { get }
    func readingFiles(in folder: String) async throws -> ReadingFile
    func source(of doc: String) async throws -> (text: String, version: Int)
    /// Whether anything was filed on a document after `since`.
    func changed(_ doc: String, since: Int) async throws -> Bool
    /// File a batch of ops; the version the document is now.
    func file(ops: [[String: Any]], on doc: String, base: Int?, batch: String) async throws -> Int?
    func fileData(_ path: String) async throws -> Data
    func blob(_ sha: String) async throws -> Data
}

extension String {
    var driveQueryEncoded: String { addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+?#"))) ?? self }
}

extension DriveError {
    /// Sending it again would be refused again.
    var isFinal: Bool {
        if case .status(let code, _) = self { return code >= 400 && code < 500 && code != 408 && code != 429 }
        return false
    }
}

/// The sample drive's shelf: a few chapters of Walden, a paper set from
/// Darwin, and the two pages that list them (Resources/Fixtures/Reading).
extension DemoDriveClient: ReadingDrive {
    static let readingFixtures: [String: String] = [
        "Reading/Library": "Library.mrbl",
        "Reading/Books/Walden": "Walden.mrbl",
        "Reading/Papers/Paper Reader": "Paper Reader.mrbl",
        "Reading/Papers/Darwin.pdf": "Darwin.pdf",
    ]

    static func readingFixture(_ path: String) -> Data? {
        guard let name = readingFixtures[path] else { return nil }
        let url = Bundle.main.url(forResource: (name as NSString).deletingPathExtension, withExtension: (name as NSString).pathExtension, subdirectory: "Fixtures/Reading")
        return url.flatMap { try? Data(contentsOf: $0) }
    }

    func readingFiles(in folder: String) async throws -> ReadingFile {
        ReadingFile(kind: "folder", path: folder, name: folder, ext: nil, children: Self.readingFixtures.keys.sorted().map { path in
            let pdf = path.hasSuffix(".pdf")
            return ReadingFile(kind: pdf ? "file" : "doc", path: path, name: (path as NSString).lastPathComponent, ext: pdf ? "pdf" : nil)
        })
    }

    func source(of doc: String) async throws -> (text: String, version: Int) {
        guard let data = Self.readingFixture(doc) else { throw DriveError.status(404, "No document “\(doc)”.") }
        return (String(decoding: data, as: UTF8.self), 0)
    }

    // Changes stay on the phone, in the copy the app keeps while it is open.
    func changed(_ doc: String, since: Int) async throws -> Bool { false }
    func file(ops: [[String: Any]], on doc: String, base: Int?, batch: String) async throws -> Int? { (base ?? 0) + 1 }

    func fileData(_ path: String) async throws -> Data {
        guard let data = Self.readingFixture(path) else { throw DriveError.status(404, "No file “\(path)”.") }
        return data
    }

    func blob(_ sha: String) async throws -> Data { throw DriveError.status(404, "") }
}

/// What the reader keeps on the phone, per drive: each document's last copy
/// and version, each file's bytes, and the ops waiting to reach the drive.
final class LocalStore {
    let root: URL

    init(folder: URL) {
        root = folder
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    convenience init(drive: String) {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let key = drive.data(using: .utf8)!.base64EncodedString().replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        self.init(folder: base.appendingPathComponent("Reading/\(key.prefix(40))", isDirectory: true))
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

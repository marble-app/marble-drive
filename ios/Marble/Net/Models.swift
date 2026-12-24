import Foundation

// What the drive says about itself, as the app reads it. Every type here
// decodes leniently: a field the host adds later is ignored, and a field an
// older host never sent is nil, so the app and the drive can be released
// apart.

/// A document or folder in the drive's tree (`GET /docs?tree=1`).
struct DriveItem: Decodable, Identifiable, Hashable {
    enum Kind: String, Decodable { case doc, folder, file }

    let kind: Kind
    let path: String
    let name: String?
    let title: String?
    let folder: String?
    let modified: Date?
    let bytes: Int?
    let ext: String?
    let children: [DriveItem]?

    var id: String { path }

    /// What a person calls it: the page's own title, else its file name.
    var displayName: String {
        if let title, !title.isEmpty { return title }
        let last = path.split(separator: "/").last.map(String.init) ?? path
        return last.replacingOccurrences(of: ".mrbl", with: "")
    }

    /// The folder it sits in, for a line under its name.
    var place: String {
        let parts = path.split(separator: "/").dropLast()
        return parts.isEmpty ? "Drive" : parts.joined(separator: " › ")
    }

    enum CodingKeys: String, CodingKey { case kind, path, name, title, folder, modified, bytes, ext, children }

    init(kind: Kind, path: String, title: String?, modified: Date?, children: [DriveItem]? = nil) {
        self.kind = kind
        self.path = path
        self.name = nil
        self.title = title
        self.folder = nil
        self.modified = modified
        self.bytes = nil
        self.ext = nil
        self.children = children
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = (try? c.decode(Kind.self, forKey: .kind)) ?? .doc
        path = try c.decode(String.self, forKey: .path)
        name = try? c.decode(String.self, forKey: .name)
        title = try? c.decode(String.self, forKey: .title)
        folder = try? c.decode(String.self, forKey: .folder)
        modified = c.flexibleDate(.modified)
        bytes = try? c.decode(Int.self, forKey: .bytes)
        ext = try? c.decode(String.self, forKey: .ext)
        children = try? c.decode([DriveItem].self, forKey: .children)
    }
}

/// One conversation with an agent (`GET /agent/conversations`).
struct Conversation: Decodable, Identifiable, Hashable {
    let id: String
    let title: String?
    let target: String?
    let status: String?
    let running: Bool?
    let activity: String?
    let lastStep: String?
    let asking: Bool?
    let needsReview: Bool?
    let queued: Int?
    let updatedAt: Date?
    let archived: Bool?
    var model: String?
    var effort: String?
    let provider: String?
    /// The Claude login chosen for it; nil follows the folder's.
    var account: String?
    /// The login its last turn ran on, as a person names it ("Acme").
    let accountUsedLabel: String?
    /// When the running turn began.
    let turnStartedAt: Date?
    let lastReviewedAt: Date?
    /// The glance of its newest drawing (server/agent/glance.js), and the turn
    /// that drew it: what the widgets and the Lock Screen show of its work.
    var glance: GlanceDrawing?
    var glanceTurn: String?

    enum CodingKeys: String, CodingKey {
        case id, title, target, status, running, activity, lastStep, asking, needsReview, queued, updatedAt, archived, model, effort, provider, account, accountUsedLabel, turnStartedAt, lastReviewedAt, glance, glanceTurn
    }

    init(id: String, title: String?, target: String?, status: String?, running: Bool?, activity: String?, asking: Bool?, needsReview: Bool?, updatedAt: Date?) {
        self.id = id
        self.title = title
        self.target = target
        self.status = status
        self.running = running
        self.activity = activity
        self.lastStep = nil
        self.asking = asking
        self.needsReview = needsReview
        self.queued = nil
        self.updatedAt = updatedAt
        self.archived = nil
        self.model = nil
        self.effort = nil
        self.provider = nil
        self.account = nil
        self.accountUsedLabel = nil
        self.turnStartedAt = nil
        self.lastReviewedAt = nil
        self.glance = nil
        self.glanceTurn = nil
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try? c.decode(String.self, forKey: .title)
        target = try? c.decode(String.self, forKey: .target)
        status = try? c.decode(String.self, forKey: .status)
        running = try? c.decode(Bool.self, forKey: .running)
        activity = c.text(.activity)
        lastStep = c.text(.lastStep)
        asking = (try? c.decode(Bool.self, forKey: .asking)) ?? ((try? c.decode(JSONValue.self, forKey: .asking)).map { !$0.isNull })
        needsReview = try? c.decode(Bool.self, forKey: .needsReview)
        queued = (try? c.decode(Int.self, forKey: .queued)) ?? ((try? c.decode([JSONValue].self, forKey: .queued))?.count)
        updatedAt = c.flexibleDate(.updatedAt)
        archived = try? c.decode(Bool.self, forKey: .archived)
        model = try? c.decode(String.self, forKey: .model)
        effort = try? c.decode(String.self, forKey: .effort)
        provider = try? c.decode(String.self, forKey: .provider)
        account = try? c.decode(String.self, forKey: .account)
        accountUsedLabel = try? c.decode(String.self, forKey: .accountUsedLabel)
        turnStartedAt = c.flexibleDate(.turnStartedAt)
        lastReviewedAt = c.flexibleDate(.lastReviewedAt)
        glance = try? c.decode(GlanceDrawing.self, forKey: .glance)
        glanceTurn = try? c.decode(String.self, forKey: .glanceTurn)
    }

    enum State { case asking, working, unread, failed, idle }

    var state: State {
        if asking == true { return .asking }
        if running == true || status == "running" || (queued ?? 0) > 0 { return .working }
        if status == "failed" { return .failed }
        if needsReview == true { return .unread }
        return .idle
    }

    var displayTitle: String {
        if let title, !title.isEmpty { return title }
        return "New conversation"
    }

    var targetName: String? {
        guard let target, !target.isEmpty else { return nil }
        return target.split(separator: "/").last.map(String.init)?.replacingOccurrences(of: ".mrbl", with: "")
    }
}

/// An agent waiting on a person (`GET /agent/asks`).
struct Ask: Decodable, Identifiable, Hashable {
    let conversation: String
    let turn: String
    let requestId: String
    let request: JSONValue
    let title: String?
    let target: String?
    let lead: String?
    let since: Date?

    var id: String { requestId }

    enum CodingKeys: String, CodingKey { case conversation, turn, requestId, request, title, target, lead, since }

    init(conversation: String, turn: String, requestId: String, request: JSONValue, title: String?, target: String?, lead: String?) {
        self.conversation = conversation
        self.turn = turn
        self.requestId = requestId
        self.request = request
        self.title = title
        self.target = target
        self.lead = lead
        self.since = Date()
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        conversation = try c.decode(String.self, forKey: .conversation)
        turn = try c.decode(String.self, forKey: .turn)
        requestId = try c.decode(String.self, forKey: .requestId)
        request = (try? c.decode(JSONValue.self, forKey: .request)) ?? .null
        title = try? c.decode(String.self, forKey: .title)
        target = try? c.decode(String.self, forKey: .target)
        lead = c.text(.lead)
        since = c.flexibleDate(.since)
    }

    var kind: String { request["kind"]?.string ?? "permission" }
    var tool: String { request["displayName"]?.string ?? request["tool"]?.string ?? "a tool" }

    /// The questions of a question ask, each with its options.
    var questions: [AskQuestion] {
        guard let list = request["input"]?["questions"]?.array else { return [] }
        return list.compactMap { q in
            guard let text = q["question"]?.string else { return nil }
            let options = (q["options"]?.array ?? []).compactMap { o -> AskOption? in
                guard let label = o["label"]?.string else { return nil }
                return AskOption(label: label, detail: o["description"]?.string)
            }
            return AskQuestion(text: text, header: q["header"]?.string, options: options)
        }
    }

    /// What a permission ask would do, in a line.
    var summary: String {
        if let lead, !lead.isEmpty { return lead }
        let input = request["input"]
        if let command = input?["command"]?.string { return command }
        if let path = input?["file_path"]?.string ?? input?["path"]?.string { return path }
        if let description = input?["description"]?.string { return description }
        return "\(tool) wants to run"
    }
}

struct AskQuestion: Hashable {
    let text: String
    let header: String?
    let options: [AskOption]
}

struct AskOption: Hashable {
    let label: String
    let detail: String?
}

/// One line of a conversation's record (`GET /agent/conversations/<id>`).
struct TranscriptEvent: Decodable, Identifiable, Hashable {
    let seq: Int?
    let type: String
    let turn: String?
    let body: JSONValue

    var id: String { seq.map { "s\($0)" } ?? "\(type)-\(turn ?? "")-\(body.hashValue)" }

    init(from decoder: Decoder) throws {
        let value = try JSONValue(from: decoder)
        body = value
        type = value["type"]?.string ?? "unknown"
        seq = value["seq"]?.int
        turn = value["turn"]?.string
    }

    init(type: String, turn: String?, seq: Int?, fields: [String: JSONValue]) {
        var all = fields
        all["type"] = .string(type)
        if let turn { all["turn"] = .string(turn) }
        if let seq { all["seq"] = .number(Double(seq)) }
        self.body = .object(all)
        self.type = type
        self.turn = turn
        self.seq = seq
    }

    var text: String? { body["text"]?.string }
}

struct Transcript: Decodable {
    let meta: Conversation?
    let events: [TranscriptEvent]

    enum CodingKeys: String, CodingKey { case meta, events }

    init(meta: Conversation?, events: [TranscriptEvent]) {
        self.meta = meta
        self.events = events
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        meta = try? c.decode(Conversation.self, forKey: .meta)
        events = (try? c.decode([TranscriptEvent].self, forKey: .events)) ?? []
    }
}

struct Provider: Decodable {
    let id: String
    let name: String?
    let isDefault: Bool?

    enum CodingKeys: String, CodingKey {
        case id, name
        case isDefault = "default"
    }
}

// MARK: - Any JSON

/// A JSON value the app reads into without a schema: an agent's tool input,
/// an event the host added after this build.
enum JSONValue: Codable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else if let o = try? c.decode([String: JSONValue].self) { self = .object(o) }
        else { self = .null }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    subscript(key: String) -> JSONValue? {
        if case .object(let o) = self { return o[key] }
        return nil
    }

    var string: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return n == n.rounded() ? String(Int(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return nil
        }
    }

    var int: Int? {
        if case .number(let n) = self { return Int(n) }
        if case .string(let s) = self { return Int(s) }
        return nil
    }

    var bool: Bool? {
        if case .bool(let b) = self { return b }
        return nil
    }

    var array: [JSONValue]? {
        if case .array(let a) = self { return a }
        return nil
    }

    var object: [String: JSONValue]? {
        if case .object(let o) = self { return o }
        return nil
    }

    var isNull: Bool {
        if case .null = self { return true }
        if case .bool(false) = self { return true }
        return false
    }

    /// Plain Foundation objects, for JSONSerialization.
    var foundation: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let b): return b
        case .number(let n): return n
        case .string(let s): return s
        case .array(let a): return a.map(\.foundation)
        case .object(let o): return o.mapValues(\.foundation)
        }
    }
}

// MARK: - Lenient decoding

extension KeyedDecodingContainer {
    /// A date sent as epoch milliseconds, epoch seconds or ISO 8601.
    func flexibleDate(_ key: Key) -> Date? {
        if let n = try? decode(Double.self, forKey: key) {
            return Date(timeIntervalSince1970: n > 10_000_000_000 ? n / 1000 : n)
        }
        if let s = try? decode(String.self, forKey: key) {
            if let n = Double(s) { return Date(timeIntervalSince1970: n > 10_000_000_000 ? n / 1000 : n) }
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let d = f.date(from: s) { return d }
            f.formatOptions = [.withInternetDateTime]
            return f.date(from: s)
        }
        return nil
    }

    /// Text that may arrive as a string or as an object with a text field.
    func text(_ key: Key) -> String? {
        if let s = try? decode(String.self, forKey: key) { return s }
        if let v = try? decode(JSONValue.self, forKey: key) {
            return v["text"]?.string ?? v["label"]?.string ?? v["title"]?.string
        }
        return nil
    }
}

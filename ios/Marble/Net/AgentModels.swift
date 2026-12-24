import Foundation

// What the composer offers (the agents a drive runs, their models and
// efforts, the Claude logins), and what a card says about a conversation's
// latest turn. Lenient like Models.swift.

/// An agent the drive can run (`GET /agent/providers`).
struct AgentProvider: Decodable, Identifiable, Hashable {
    let id: String
    let label: String?
    let isDefault: Bool
    let defaultModel: String?
    let models: [AgentModelOption]
    let efforts: [String]
    let signedIn: Bool?

    enum CodingKeys: String, CodingKey {
        case id, label, defaultModel, models, efforts, signedIn
        case isDefault = "default"
    }

    init(id: String, label: String?, isDefault: Bool, defaultModel: String?, models: [AgentModelOption], efforts: [String], signedIn: Bool? = true) {
        self.id = id
        self.label = label
        self.isDefault = isDefault
        self.defaultModel = defaultModel
        self.models = models
        self.efforts = efforts
        self.signedIn = signedIn
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = try? c.decode(String.self, forKey: .label)
        isDefault = (try? c.decode(Bool.self, forKey: .isDefault)) ?? false
        defaultModel = try? c.decode(String.self, forKey: .defaultModel)
        models = (try? c.decode([AgentModelOption].self, forKey: .models)) ?? []
        // Efforts arrive as ids ("high") or as { id, label }.
        if let plain = try? c.decode([String].self, forKey: .efforts) {
            efforts = plain
        } else if let rich = try? c.decode([JSONValue].self, forKey: .efforts) {
            efforts = rich.compactMap { $0["id"]?.string }
        } else {
            efforts = []
        }
        signedIn = try? c.decode(Bool.self, forKey: .signedIn)
    }

    /// Whether this is one of the Claude providers (subscription, API, credit).
    var isClaude: Bool { id.hasPrefix("claude") }
}

struct AgentModelOption: Decodable, Identifiable, Hashable {
    let id: String
    let label: String

    enum CodingKeys: String, CodingKey { case id, label }

    init(id: String, label: String) {
        self.id = id
        self.label = label
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = (try? c.decode(String.self, forKey: .label)) ?? id
    }
}

/// The drive's standing choices (`GET /agent/settings`): the model and the
/// effort each agent starts a conversation on.
struct AgentSettings: Decodable {
    let models: [String: String]
    let efforts: [String: String]

    enum CodingKeys: String, CodingKey { case models, efforts }

    init(models: [String: String] = [:], efforts: [String: String] = [:]) {
        self.models = models
        self.efforts = efforts
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        models = (try? c.decode([String: String].self, forKey: .models)) ?? [:]
        efforts = (try? c.decode([String: String].self, forKey: .efforts)) ?? [:]
    }
}

/// A Claude login the drive runs on (`GET /agent/accounts`).
struct ClaudeAccount: Decodable, Identifiable, Hashable {
    let id: String
    let label: String?
    let email: String?
    let present: Bool
    let paused: Bool

    enum CodingKeys: String, CodingKey { case id, label, email, present, paused }

    init(id: String, label: String?, email: String? = nil) {
        self.id = id
        self.label = label
        self.email = email
        self.present = true
        self.paused = false
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = try? c.decode(String.self, forKey: .label)
        email = try? c.decode(String.self, forKey: .email)
        present = (try? c.decode(Bool.self, forKey: .present)) ?? true
        paused = (try? c.decode(Bool.self, forKey: .paused)) ?? false
    }

    var name: String { label ?? id.capitalized }
}

/// What the composer can offer on this drive.
struct AgentSetup: Equatable {
    var providers: [AgentProvider] = []
    var settings = AgentSettingsValues()
    var accounts: [ClaudeAccount] = []

    struct AgentSettingsValues: Equatable {
        var models: [String: String] = [:]
        var efforts: [String: String] = [:]
    }

    var defaultProvider: AgentProvider? { providers.first(where: \.isDefault) ?? providers.first }

    func provider(_ id: String?) -> AgentProvider? {
        guard let id else { return defaultProvider }
        return providers.first { $0.id == id } ?? (id.hasPrefix("claude") ? providers.first(where: \.isClaude) : nil) ?? defaultProvider
    }

    /// What a new conversation starts on, when nothing else is chosen.
    func startingModel(_ provider: AgentProvider?) -> String? {
        guard let provider else { return nil }
        return settings.models[provider.id] ?? provider.defaultModel ?? provider.models.last?.id
    }

    func startingEffort(_ provider: AgentProvider?) -> String? {
        guard let provider else { return nil }
        return settings.efforts[provider.id] ?? (provider.efforts.contains("high") ? "high" : provider.efforts.last)
    }

    /// A model's name as a person says it ("Opus 5.5").
    func modelName(_ id: String?, provider: AgentProvider?) -> String {
        guard let id, !id.isEmpty else { return provider?.label ?? "Agent" }
        if let found = provider?.models.first(where: { $0.id == id }) { return found.label }
        for p in providers { if let found = p.models.first(where: { $0.id == id }) { return found.label } }
        return id.capitalized
    }

    static func effortName(_ id: String) -> String {
        switch id {
        case "minimal": return "Minimal"
        case "low": return "Low"
        case "medium": return "Medium"
        case "high": return "High"
        case "xhigh": return "Extra high"
        case "max": return "Max"
        case "ultra": return "Ultra"
        default: return id.capitalized
        }
    }
}

/// An image the drive keeps for an agent to look at (`POST /agent/uploads`).
struct UploadedImage: Decodable, Hashable {
    let file: String
    let path: String
    let url: String
    let name: String?
    let bytes: Int?

    /// How a message carries it, as the drive's own composer writes it.
    func block(index: Int) -> String {
        "<pasted-image index=\"\(index)\" name=\"\(Self.escape(name ?? file))\" bytes=\"\(bytes ?? 0)\" path=\"\(Self.escape(path))\" url=\"\(Self.escape(url))\"></pasted-image>"
    }

    static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;").replacingOccurrences(of: "<", with: "&lt;")
    }
}

/// A message as it was sent: what the person typed, and the images and
/// pasted text that rode in front of it.
struct SentMessage: Equatable {
    var text: String
    var images: [String]
    var pasted: Int

    /// Splits the `<pasted-image …>` and `<pasted-text …>` blocks the
    /// composers put in front of the words.
    static func parse(_ raw: String) -> SentMessage {
        var images: [String] = []
        var pasted = 0
        var rest = raw
        if let regex = try? NSRegularExpression(pattern: "<pasted-image\\b[^>]*></pasted-image>", options: []) {
            let ns = rest as NSString
            for m in regex.matches(in: rest, range: NSRange(location: 0, length: ns.length)) {
                let tag = ns.substring(with: m.range)
                if let url = attribute("url", in: tag) { images.append(url) }
            }
            rest = regex.stringByReplacingMatches(in: rest, range: NSRange(location: 0, length: ns.length), withTemplate: "")
        }
        if let regex = try? NSRegularExpression(pattern: "<pasted-(text|slides|file)\\b[^>]*>[\\s\\S]*?</pasted-(text|slides|file)>", options: []) {
            let ns = rest as NSString
            pasted = regex.numberOfMatches(in: rest, range: NSRange(location: 0, length: ns.length))
            rest = regex.stringByReplacingMatches(in: rest, range: NSRange(location: 0, length: ns.length), withTemplate: "")
        }
        return SentMessage(text: rest.trimmingCharacters(in: .whitespacesAndNewlines), images: images, pasted: pasted)
    }

    private static func attribute(_ name: String, in tag: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "\\b\(name)=\"([^\"]*)\"") else { return nil }
        let ns = tag as NSString
        guard let m = regex.firstMatch(in: tag, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return DriveTints.decodeEntities(ns.substring(with: m.range(at: 1)))
    }
}

/// What a card shows of a conversation: its latest turn's drawing, the last
/// thing it said, and the page it worked on.
struct CardGlance: Equatable {
    var drawing: String?
    /// The drawing's glance, for the widgets and the Lock Screen.
    var drawn: GlanceDrawing?
    /// The turn the card shows.
    var turn: String?
    var said: String?
    var asked: String?
    /// The page the latest turn changed, else the one it was about.
    var place: String?
    var ended: String?
    var startedAt: Date?
    var endedAt: Date?

    /// Read off a conversation's last turn (`?turns=1`).
    static func of(_ events: [TranscriptEvent], target: String?, root: String?) -> CardGlance {
        var glance = CardGlance()
        var touched: String?
        for event in events {
            switch event.type {
            case "user":
                if let text = event.text { glance.asked = SentMessage.parse(text).text }
            case "progress.drawn":
                if let html = event.body["html"]?.string, !html.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { glance.drawing = html }
                if let value = event.body["glance"], let data = try? JSONSerialization.data(withJSONObject: value.foundation), let drawn = try? JSONDecoder().decode(GlanceDrawing.self, from: data) { glance.drawn = drawn }
            case "text":
                if let text = event.text, !text.isEmpty { glance.said = text }
            case "ops.applied", "document.changed":
                if let path = event.body["path"]?.string { touched = path }
            case "tool.call":
                if let path = Self.drivePath(event.body["input"], root: root) { touched = touched ?? path }
            case "turn.started":
                glance.startedAt = event.at
                glance.turn = event.turn
            case "turn.completed", "turn.failed", "turn.cancelled":
                glance.ended = String(event.type.dropFirst(5))
                glance.endedAt = event.at
            default:
                break
            }
        }
        glance.place = touched ?? target
        return glance
    }

    /// A tool call's page or file, as a path in the drive.
    static func drivePath(_ input: JSONValue?, root: String?) -> String? {
        guard let input else { return nil }
        if let path = input["path"]?.string, !path.hasPrefix("/"), !path.isEmpty { return path.replacingOccurrences(of: ".mrbl", with: "") }
        if let file = input["file_path"]?.string, let root, !root.isEmpty {
            let base = root.hasSuffix("/") ? root : root + "/"
            if file.hasPrefix(base) {
                let inside = String(file.dropFirst(base.count))
                return inside.hasSuffix(".mrbl") ? String(inside.dropLast(5)) : inside
            }
        }
        return nil
    }
}

extension TranscriptEvent {
    /// When the drive wrote it down.
    var at: Date? {
        guard let t = body["t"], case .number(let n) = t else { return nil }
        return Date(timeIntervalSince1970: n / 1000)
    }
}

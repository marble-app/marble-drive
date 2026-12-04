import Foundation
import Security
import WidgetKit

// What the app's widgets and Live Activities know about the agents at work:
// shared by the app (which writes it) and the widget extension (which draws
// it). Nothing here may reach for the app's engine or views; only the
// drive's colours (Palette.swift) come along.
//
// An agent's live widget, the one its turn draws, is HTML and needs a web
// view. A widget and a lock screen draw natively from a few kilobytes, so the
// drive reads each drawing's glance (server/agent/glance.js): a title, what
// is happening now, a count when the work counts, and a few rows. That is
// what is drawn here.

/// A drawing's glance, as the drive sends it on a chat and on its drawings.
struct GlanceDrawing: Codable, Hashable {
    struct Row: Codable, Hashable {
        var t: String
        /// done, now, next or failed.
        var s: String?
    }

    var title: String?
    var now: String?
    var done: Int?
    var of: Int?
    var rows: [Row]?

    var fraction: Double? {
        guard let done, let of, of > 0 else { return nil }
        return min(1, max(0, Double(done) / Double(of)))
    }

    var count: String? {
        guard let done, let of, of > 0 else { return nil }
        return "\(done) of \(of)"
    }
}

/// One conversation, as a widget shows it.
struct AgentGlance: Codable, Hashable, Identifiable {
    enum Phase: String, Codable {
        case asking, working, unread, failed, idle
        /// A turn that has ended, as the lock screen says it.
        case done, stopped
    }

    var id: String
    var title: String
    /// Where the work is: the last two parts of its path.
    var place: String?
    /// The folder's colour, light and dark, as 0xRRGGBB.
    var tint: UInt32?
    var tintDark: UInt32?
    var phase: Phase
    /// What the agent is doing, in the chat's own line.
    var now: String?
    var question: String?
    /// Unix seconds.
    var startedAt: Double?
    var updatedAt: Double?
    var turn: String?
    var drawing: GlanceDrawing?

    var started: Date? { startedAt.map { Date(timeIntervalSince1970: $0) } }
    var updated: Date? { updatedAt.map { Date(timeIntervalSince1970: $0) } }
    var isLive: Bool { phase == .working || phase == .asking }
    var link: URL { URL(string: "marble://chat/\(id)")! }
}

/// Every widget's data: the agents, most pressing first.
struct AgentsSnapshot: Codable, Hashable {
    var at: Double
    var signedIn: Bool
    var agents: [AgentGlance]

    static let empty = AgentsSnapshot(at: 0, signedIn: false, agents: [])

    /// What the widget gallery shows before a drive has said anything, and
    /// what the sample drive's agents look like.
    static let sample = AgentsSnapshot(at: 0, signedIn: true, agents: [
        AgentGlance(
            id: "c1", title: "Plan the slow day in Kyoto", place: "Trips › Kyoto Trip", tint: 0x3D6B8A, tintDark: 0x7AA0B8,
            phase: .working, now: "Adding a tea house near Nanzen-ji", question: nil,
            startedAt: Date().addingTimeInterval(-202).timeIntervalSince1970, updatedAt: Date().timeIntervalSince1970, turn: "c1-t1",
            drawing: GlanceDrawing(title: "April 10", now: "Placing the tea house", done: 3, of: 4, rows: [
                .init(t: "Nishiki market", s: "done"), .init(t: "Long lunch, Okazaki", s: "done"),
                .init(t: "Philosopher’s Path, if dry", s: "done"), .init(t: "Tea at Hakusasonso", s: "now"),
            ])
        ),
        AgentGlance(
            id: "c2", title: "Tidy the grocery list", place: "Home › Groceries", tint: 0xC45C3E, tintDark: 0xE08A6A,
            phase: .asking, now: "Asking which aisle order you shop in", question: "Which order do you walk the shop in?",
            startedAt: Date().addingTimeInterval(-95).timeIntervalSince1970, updatedAt: Date().timeIntervalSince1970, turn: "c2-t1", drawing: nil
        ),
        AgentGlance(
            id: "c3", title: "Pull quotes from chapter two", place: "Reading › Reading Notes", tint: 0x2F6F5B, tintDark: 0x6FBFA2,
            phase: .unread, now: nil, question: nil, startedAt: nil, updatedAt: Date().addingTimeInterval(-3000).timeIntervalSince1970, turn: nil,
            drawing: GlanceDrawing(title: "Chapter two", now: nil, done: 3, of: 3, rows: [.init(t: "p. 41", s: "done"), .init(t: "p. 47", s: "done"), .init(t: "p. 52", s: "done")])
        ),
    ])

    /// A question waiting first, then work under way, then work finished and
    /// not yet read, then the rest; newest first within each.
    static func ranked(_ agents: [AgentGlance]) -> [AgentGlance] {
        func rank(_ p: AgentGlance.Phase) -> Int {
            switch p {
            case .asking: return 0
            case .working: return 1
            case .unread, .failed: return 2
            default: return 3
            }
        }
        return agents.sorted { a, b in
            let ra = rank(a.phase), rb = rank(b.phase)
            if ra != rb { return ra < rb }
            return (a.updatedAt ?? 0) > (b.updatedAt ?? 0)
        }
    }
}

// MARK: - Shared between the app and its widgets

enum SharedDrive {
    static let appGroup = "group.app.marbledrive.Marble"
    static let widgetKind = "app.marbledrive.Marble.agents"
    private static let service = "app.marbledrive.Marble.shared"

    /// The keychain group the app and its widgets both read, when the app is
    /// signed (`AppIdentifierPrefix` is the team's, filled in at build time).
    static var keychainGroup: String? {
        guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
              prefix.count > 2, !prefix.contains("$") else { return nil }
        return prefix + "app.marbledrive.Marble.shared"
    }

    /// A copy of the drive's address and passphrase the widgets can read, so
    /// a widget can ask the drive itself when the app has not run for a while.
    static func save(address: String, secret: String) {
        guard let group = keychainGroup else { return }
        clear()
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: address,
            kSecAttrAccessGroup as String: group,
            kSecValueData as String: Data(secret.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    static func read() -> (origin: URL, secret: String)? {
        guard let group = keychainGroup else { return nil }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccessGroup as String: group,
            kSecReturnAttributes as String: true,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let item = result as? [String: Any],
              let address = item[kSecAttrAccount as String] as? String,
              let origin = URL(string: address),
              let data = item[kSecValueData as String] as? Data,
              let secret = String(data: data, encoding: .utf8) else { return nil }
        return (origin, secret)
    }

    static func clear() {
        guard let group = keychainGroup else { return }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccessGroup as String: group]
        SecItemDelete(query as CFDictionary)
    }
}

/// The agents as the app last saw them, in the app group's container.
enum GlanceStore {
    private static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: SharedDrive.appGroup)?.appendingPathComponent("agents.json")
    }

    static func read() -> AgentsSnapshot? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(AgentsSnapshot.self, from: data)
    }

    /// Written whole, so a widget can tell how old it is; true when the
    /// agents in it changed, which is when the widgets are worth redrawing.
    @discardableResult
    static func write(_ snapshot: AgentsSnapshot) -> Bool {
        guard let file, let data = try? JSONEncoder().encode(snapshot) else { return false }
        let was = (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(AgentsSnapshot.self, from: $0) }
        try? data.write(to: file, options: .atomic)
        return was?.agents != snapshot.agents || was?.signedIn != snapshot.signedIn
    }
}

// MARK: - Asking the drive, from a widget

/// What a widget reads from the drive itself when the app's copy is old: the
/// conversations, each with the glance of its newest drawing, and the
/// questions waiting. Colours are kept from the app's last copy, since only
/// the app reads the Drive page's folder tints.
enum GlanceFetch {
    static func agents(previous: AgentsSnapshot?) async -> AgentsSnapshot? {
        guard let drive = SharedDrive.read() else { return nil }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 8
        let session = URLSession(configuration: configuration)
        func get(_ path: String) async -> Any? {
            var request = URLRequest(url: URL(string: path, relativeTo: drive.origin)!.absoluteURL)
            request.setValue("Bearer \(drive.secret)", forHTTPHeaderField: "Authorization")
            request.setValue("application/json", forHTTPHeaderField: "Accept")
            guard let (data, response) = try? await session.data(for: request),
                  (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
            return try? JSONSerialization.jsonObject(with: data)
        }
        async let chats = get("/agent/conversations")
        async let waiting = get("/agent/asks")
        guard let list = await chats as? [[String: Any]] else { return nil }
        var questions: [String: String] = [:]
        if let asks = (await waiting as? [String: Any])?["asks"] as? [[String: Any]] {
            for ask in asks {
                guard let id = ask["conversation"] as? String else { continue }
                let request = ask["request"] as? [String: Any]
                let input = request?["input"] as? [String: Any]
                let first = (input?["questions"] as? [[String: Any]])?.first?["question"] as? String
                questions[id] = first ?? (request?["tool"] as? String).map { "Allow \($0)?" } ?? "It has a question for you."
            }
        }
        let known = Dictionary((previous?.agents ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var agents: [AgentGlance] = []
        for chat in list where chat["archived"] as? Bool != true {
            guard let id = chat["id"] as? String else { continue }
            let target = chat["target"] as? String
            let asking = (chat["asking"] as? Bool == true) || questions[id] != nil
            let running = chat["running"] as? Bool == true || chat["status"] as? String == "running"
            let phase: AgentGlance.Phase = asking ? .asking : running ? .working : chat["status"] as? String == "failed" ? .failed : chat["needsReview"] as? Bool == true ? .unread : .idle
            var drawing: GlanceDrawing?
            if let raw = chat["glance"], let data = try? JSONSerialization.data(withJSONObject: raw) { drawing = try? JSONDecoder().decode(GlanceDrawing.self, from: data) }
            let before = known[id]
            agents.append(AgentGlance(
                id: id,
                title: (chat["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "New conversation",
                place: before?.place ?? Self.place(target),
                tint: before?.tint,
                tintDark: before?.tintDark,
                phase: phase,
                now: Self.line(chat["activity"]) ?? Self.line(chat["lastStep"]),
                question: questions[id],
                startedAt: running ? Self.seconds(chat["turnStartedAt"]) : nil,
                updatedAt: Self.seconds(chat["updatedAt"]),
                turn: chat["glanceTurn"] as? String,
                drawing: drawing
            ))
        }
        return AgentsSnapshot(at: Date().timeIntervalSince1970, signedIn: true, agents: Array(AgentsSnapshot.ranked(agents).prefix(8)))
    }

    static func place(_ path: String?) -> String? {
        guard let path, !path.isEmpty else { return nil }
        return path.split(separator: "/").suffix(2).map { $0.replacingOccurrences(of: ".mrbl", with: "") }.joined(separator: " › ")
    }

    private static func line(_ value: Any?) -> String? {
        if let s = value as? String, !s.isEmpty { return s }
        if let o = value as? [String: Any], let s = o["text"] as? String, !s.isEmpty { return s }
        return nil
    }

    static func seconds(_ value: Any?) -> Double? {
        if let n = value as? Double { return n > 10_000_000_000 ? n / 1000 : n }
        if let n = value as? Int { let d = Double(n); return d > 10_000_000_000 ? d / 1000 : d }
        if let s = value as? String {
            if let n = Double(s) { return n > 10_000_000_000 ? n / 1000 : n }
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            if let d = f.date(from: s) { return d.timeIntervalSince1970 }
            f.formatOptions = [.withInternetDateTime]
            return f.date(from: s)?.timeIntervalSince1970
        }
        return nil
    }
}

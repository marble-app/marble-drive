import Foundation
import WidgetKit

// The phone's boards: every agent at once (the Lock Screen's one Live
// Activity, the Dynamic Island, the Agents widgets) and the drive's day (the
// Drive widget). The drive composes each as data in a small vocabulary of
// blocks (server/glance-board.js and glance-drive.js say what each block
// is); a model designs them when the work changes shape, rules the rest of
// the time. The blocks are drawn here natively (BoardViews.swift), and the
// structure names agents by id, so the numbers are always the newest.
//
// Shared by the app and the widget extension: nothing here reaches for the
// app's engine or views.

/// How many agents there are of each kind on a board.
struct BoardCounts: Codable, Hashable {
    var ask = 0
    var work = 0
    var new = 0
    var fail = 0
    var done = 0

    init(ask: Int = 0, work: Int = 0, new: Int = 0, fail: Int = 0, done: Int = 0) {
        self.ask = ask
        self.work = work
        self.new = new
        self.fail = fail
        self.done = done
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        ask = try c.decodeIfPresent(Int.self, forKey: .ask) ?? 0
        work = try c.decodeIfPresent(Int.self, forKey: .work) ?? 0
        new = try c.decodeIfPresent(Int.self, forKey: .new) ?? 0
        fail = try c.decodeIfPresent(Int.self, forKey: .fail) ?? 0
        done = try c.decodeIfPresent(Int.self, forKey: .done) ?? 0
    }

    var live: Int { ask + work }
    /// Finished and not yet read, failed or not.
    var toRead: Int { new + fail }

    /// A tally's numeral for a kind.
    func count(_ kind: String) -> Int {
        switch kind {
        case "ask": return ask
        case "work": return work
        case "new": return new + fail
        case "done": return done
        default: return 0
        }
    }
}

/// One agent on a board.
struct BoardAgent: Codable, Hashable, Identifiable {
    var id: String
    /// Its title, and its short name for chips and rings.
    var t: String
    var s: String?
    /// Where the work is: the last two parts of its path.
    var p: String?
    /// ask, work, new, fail, done or stop.
    var ph: String
    var now: String?
    var q: String?
    /// When its turn began and when it last moved, Unix seconds.
    var st: Double?
    var up: Double?
    /// The running turn, which Stop stops.
    var turn: String?
    var g: GlanceDrawing?

    var short: String { s?.isEmpty == false ? s! : t }
    var isLive: Bool { ph == "ask" || ph == "work" }
    var started: Date? { st.map { Date(timeIntervalSince1970: $0) } }
    var updated: Date? { up.map { Date(timeIntervalSince1970: $0) } }
    var link: URL { URL(string: "marble://chat/\(id)")! }

    var phase: AgentGlance.Phase {
        switch ph {
        case "ask": return .asking
        case "work": return .working
        case "new": return .unread
        case "fail": return .failed
        case "stop": return .stopped
        default: return .done
        }
    }
}

/// One entry of a block's list: an hour, a to-do, a project, a date ahead.
struct BoardItem: Codable, Hashable {
    var t: String?
    var at: Double?
    var id: String?
    var done: Bool?
    var state: String?
    var f: Double?
    var date: String?
    var next: String?
}

/// Tomorrow's sky, on a `sky` block.
struct BoardSky: Codable, Hashable {
    var hi: Double?
    var lo: Double?
    var label: String?
    var sky: String?
    var rain: Double?
}

/// A block: `k` says which, and the keys that kind reads are set. A kind
/// this build does not know is skipped, so the drive can teach the
/// vocabulary new words before every phone has them.
struct GlanceBlock: Codable, Hashable {
    var k: String
    var text: String?
    var sub: String?
    var id: String?
    var ids: [String]?
    var rows: Int?
    var show: String?
    var more: Int?
    var of: [String]?
    var a: [GlanceBlock]?
    var b: [GlanceBlock]?
    // The drive's kinds.
    var t: String?
    var at: Double?
    var `where`: String?
    var items: [BoardItem]?
    var now: Double?
    var hi: Double?
    var lo: Double?
    var label: String?
    var sky: String?
    var rain: Double?
    var city: String?
    var tomorrow: BoardSky?
    var kicker: String?

    init(k: String, text: String? = nil, sub: String? = nil, id: String? = nil, ids: [String]? = nil, rows: Int? = nil, show: String? = nil, more: Int? = nil, of: [String]? = nil, a: [GlanceBlock]? = nil, b: [GlanceBlock]? = nil) {
        self.k = k
        self.text = text
        self.sub = sub
        self.id = id
        self.ids = ids
        self.rows = rows
        self.show = show
        self.more = more
        self.of = of
        self.a = a
        self.b = b
    }

    static let known: Set<String> = ["head", "label", "note", "tally", "hero", "ask", "rows", "rings", "chips", "steps", "cols", "next", "hours", "sky", "todo", "proj", "ahead", "news"]
}

/// A board, the agents' or the drive's.
struct Board: Codable, Hashable {
    var v: Int = 1
    /// agents or drive.
    var kind: String
    /// When it was composed, Unix seconds.
    var at: Double
    /// rules or model: who designed it.
    var by: String?
    var mode: String?
    var focus: String?
    var head: String?
    var sub: String?
    /// The drive's: morning, day, evening or night, and until when it holds.
    var part: String?
    var until: Double?
    var n: BoardCounts?
    var agents: [BoardAgent]?
    var lock: [GlanceBlock]?
    var island: [GlanceBlock]?
    var small: [GlanceBlock]?
    var medium: [GlanceBlock]?
    var large: [GlanceBlock]?

    var counts: BoardCounts { n ?? BoardCounts() }
    var list: [BoardAgent] { agents ?? [] }
    var lead: BoardAgent? { list.first { $0.id == focus } ?? list.first }
    var isLive: Bool { counts.live > 0 }
    var composed: Date { Date(timeIntervalSince1970: at) }

    /// The first block of a kind anywhere on the board, columns too: what
    /// the drive's Lock Screen accessories read the next event and the sky from.
    func firstBlock(_ kind: String) -> GlanceBlock? {
        func find(_ blocks: [GlanceBlock]?) -> GlanceBlock? {
            for block in blocks ?? [] {
                if block.k == kind { return block }
                if let inner = find(block.a) ?? find(block.b) { return inner }
            }
            return nil
        }
        return find(large) ?? find(medium) ?? find(small)
    }

    func agent(_ id: String?) -> BoardAgent? {
        guard let id else { return nil }
        return list.first { $0.id == id }
    }

    func blocks(for surface: BoardSurface) -> [GlanceBlock] {
        let raw: [GlanceBlock]?
        switch surface {
        case .lock: raw = lock
        case .island: raw = island
        case .small: raw = small
        case .medium: raw = medium
        case .large: raw = large
        }
        return (raw ?? []).filter { GlanceBlock.known.contains($0.k) }
    }

    /// The part of the board a Live Activity carries (the drive trims it to
    /// Apple's 4 KB; this is for the app, which starts the activity itself).
    var forLock: Board {
        var copy = self
        copy.small = nil
        copy.medium = nil
        copy.large = nil
        return copy
    }

    /// Where a tap on the board leads: the agent in front, or the Agents tab.
    var link: URL {
        if kind == "drive" { return URL(string: "marble://today")! }
        return lead.map(\.link) ?? URL(string: "marble://agents")!
    }
}

extension Board {
    /// When a widget showing this board should redraw on its own: as each
    /// thing on the calendar it shows starts, up to when the board holds.
    func timelineDates(from now: Date, most: Int = 6) -> [Date] {
        var times: [Double] = []
        func collect(_ blocks: [GlanceBlock]?) {
            for block in blocks ?? [] {
                if block.k == "next", let at = block.at { times.append(at) }
                for item in block.items ?? [] { if let at = item.at { times.append(at) } }
                collect(block.a)
                collect(block.b)
            }
        }
        collect(small)
        collect(medium)
        collect(large)
        let end = until ?? now.addingTimeInterval(3600).timeIntervalSince1970
        let later = Set(times.filter { $0 > now.timeIntervalSince1970 && $0 <= end + 1 }).sorted().prefix(most)
        // And every five minutes while a countdown shows, so "in 25 min"
        // stays true without a clock that ticks seconds.
        var steps: [Double] = []
        if times.contains(where: { $0 > now.timeIntervalSince1970 }) {
            var t = now.timeIntervalSince1970 + 300
            while t < min(end, now.timeIntervalSince1970 + 3900), steps.count < 13 {
                steps.append(t)
                t += 300
            }
        }
        return [now] + Set(later + steps).sorted().map { Date(timeIntervalSince1970: $0) }
    }

    /// The same board with every time moved by `seconds`: the gallery's
    /// boards, made for a fixed afternoon, drawn as if made just now.
    func shifted(by seconds: Double) -> Board {
        var copy = self
        copy.at += seconds
        copy.until = until.map { $0 + seconds }
        copy.agents = agents?.map { a in
            var b = a
            b.st = a.st.map { $0 + seconds }
            b.up = a.up.map { $0 + seconds }
            return b
        }
        func move(_ blocks: [GlanceBlock]?) -> [GlanceBlock]? {
            blocks?.map { block in
                var b = block
                b.at = block.at.map { $0 + seconds }
                b.items = block.items?.map { item in
                    var i = item
                    i.at = item.at.map { $0 + seconds }
                    return i
                }
                b.a = move(block.a)
                b.b = move(block.b)
                return b
            }
        }
        copy.lock = move(lock)
        copy.island = move(island)
        copy.small = move(small)
        copy.medium = move(medium)
        copy.large = move(large)
        return copy
    }

    /// A board kept in the app's Fixtures/Boards (ios/tools/glance-fixtures.mjs).
    static func fixture(_ name: String, bundle: Bundle = .main) -> Board? {
        guard let url = bundle.url(forResource: name, withExtension: "json", subdirectory: "Fixtures/Boards"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Board.self, from: data)
    }

    static func fixtureNames(bundle: Bundle = .main) -> [String] {
        guard let url = bundle.url(forResource: "index", withExtension: "json", subdirectory: "Fixtures/Boards"),
              let data = try? Data(contentsOf: url) else { return [] }
        return (try? JSONDecoder().decode([String].self, from: data)) ?? []
    }
}

/// Where a board is drawn, and the room it has there: content boxes in
/// points at the smallest phone each is drawn on, as the drive measures
/// them (server/glance-board.js SURFACES), and at the largest.
enum BoardSurface: String, CaseIterable {
    case lock, island, small, medium, large

    var room: CGSize {
        switch self {
        case .lock: return CGSize(width: 315, height: 132)
        case .island: return CGSize(width: 300, height: 84)
        case .small: return CGSize(width: 123, height: 123)
        case .medium: return CGSize(width: 297, height: 123)
        case .large: return CGSize(width: 297, height: 313)
        }
    }

    var largestRoom: CGSize {
        switch self {
        case .lock: return CGSize(width: 372, height: 132)
        case .island: return CGSize(width: 340, height: 84)
        case .small: return CGSize(width: 138, height: 138)
        case .medium: return CGSize(width: 332, height: 138)
        case .large: return CGSize(width: 332, height: 350)
        }
    }

    var narrow: Bool { self == .small }

    /// Space between stacked blocks.
    var gap: CGFloat {
        switch self {
        case .lock: return 7
        case .island, .small: return 6
        case .medium: return 7
        case .large: return 9
        }
    }
}

// MARK: - Kept for the widgets

/// The boards as the app or a widget last had them, in the app group's
/// container, and the folder colours of the agents on them.
enum BoardStore {
    static let agentsKind = "app.marbledrive.Marble.agents"
    static let driveKind = "app.marbledrive.Marble.drive"

    private static func file(_ name: String) -> URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: SharedDrive.appGroup)?.appendingPathComponent(name)
    }

    static func read(_ kind: String) -> Board? {
        guard let file = file("board-\(kind).json"), let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(Board.self, from: data)
    }

    /// True when what it shows changed, which is when the widgets are worth redrawing.
    @discardableResult
    static func write(_ board: Board) -> Bool {
        guard let file = file("board-\(board.kind).json"), let data = try? JSONEncoder().encode(board) else { return false }
        var was = read(board.kind)
        was?.at = board.at
        try? data.write(to: file, options: .atomic)
        return was != board
    }

    static func clear() {
        for name in ["board-agents.json", "board-drive.json", "tints.json"] {
            if let file = file(name) { try? FileManager.default.removeItem(at: file) }
        }
    }

    // Each agent's folder colour, light and dark, by conversation id: only
    // the app reads the Drive page's colours, so it writes them here for the
    // widgets and the Live Activity.
    nonisolated(unsafe) private static var tintCache: [String: [UInt32]]?

    static func writeTints(_ tints: [String: [UInt32]]) {
        guard let file = file("tints.json"), let data = try? JSONEncoder().encode(tints) else { return }
        try? data.write(to: file, options: .atomic)
        tintCache = tints
    }

    static func tint(_ id: String) -> (light: UInt32, dark: UInt32)? {
        if tintCache == nil {
            tintCache = file("tints.json").flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode([String: [UInt32]].self, from: $0) } ?? [:]
        }
        guard let pair = tintCache?[id], let light = pair.first else { return nil }
        return (light, pair.count > 1 ? pair[1] : light)
    }
}

// MARK: - Asking the drive

enum BoardFetch {
    /// A board from the drive (`/drive/glance/agents` or `/drive/glance/drive`),
    /// or nil when there is no drive, no answer, or a drive too old to have one.
    static func board(_ kind: String, wait: Int = 0, timeout: TimeInterval = 10) async -> Board? {
        guard let drive = SharedDrive.read() else { return nil }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = timeout
        let session = URLSession(configuration: configuration)
        let path = kind == "drive" ? "/drive/glance/drive?wait=\(wait)" : "/drive/glance/agents"
        var request = URLRequest(url: URL(string: path, relativeTo: drive.origin)!.absoluteURL)
        request.setValue("Bearer \(drive.secret)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return try? JSONDecoder().decode(Board.self, from: data)
    }
}

// MARK: - When the drive has no board to give

extension Board {
    /// The agents' board made here, plainly, from what the app last saw: for
    /// a drive that does not compose boards yet, or that cannot be reached.
    /// The same choices as the drive's rules, without a model's.
    static func fallback(_ snapshot: AgentsSnapshot, now: Date = Date()) -> Board {
        let agents: [BoardAgent] = snapshot.agents.compactMap { a -> BoardAgent? in
            let ph: String
            switch a.phase {
            case .asking: ph = "ask"
            case .working: ph = "work"
            case .unread: ph = "new"
            case .failed: ph = "fail"
            case .stopped: ph = "stop"
            case .done, .idle:
                // Only what finished in the last two hours.
                guard let updated = a.updatedAt, now.timeIntervalSince1970 - updated < 2 * 3600 else { return nil }
                ph = "done"
            }
            return BoardAgent(id: a.id, t: a.title, s: Self.shortName(a.title), p: a.place, ph: ph, now: a.drawing?.now ?? a.now, q: a.question, st: a.startedAt, up: a.updatedAt, turn: a.turn, g: a.drawing)
        }
        var n = BoardCounts()
        for a in agents {
            switch a.ph {
            case "ask": n.ask += 1
            case "work": n.work += 1
            case "new": n.new += 1
            case "fail": n.fail += 1
            default: n.done += 1
            }
        }
        let lead = agents.first { $0.ph == "ask" } ?? agents.first { $0.ph == "work" && $0.g != nil } ?? agents.first
        let others = agents.filter { $0.id != lead?.id }
        let mode: String
        if agents.isEmpty { mode = "quiet" } else if n.ask > 0 { mode = "ask" } else if n.live == 0 { mode = n.toRead > 0 ? "review" : "wrap" } else if n.work == 1 { mode = "single" } else if n.work <= 3 { mode = "focus" } else { mode = "many" }
        var parts: [String] = []
        if n.ask > 0 { parts.append(n.ask == 1 && lead?.ph == "ask" ? "\(lead!.short) needs you" : "\(n.ask) need you") }
        if n.work > 0 { parts.append("\(n.work) at work") }
        if n.toRead > 0 { parts.append("\(n.toRead) to read") }
        let head = mode == "quiet" ? "No agents at work" : parts.isEmpty ? "Finished" : parts.joined(separator: " · ")
        let tally = ["ask", "work", "new"].filter { n.count($0) > 0 }
        let ids = { (list: [BoardAgent]) in list.map(\.id) }
        let review = agents.filter { $0.ph == "new" || $0.ph == "fail" }
        let working = agents.filter { $0.ph == "work" }

        var board = Board(kind: "agents", at: now.timeIntervalSince1970, by: "phone", mode: mode, focus: lead?.id, head: head, n: n, agents: agents)
        guard let lead else {
            let quiet = [GlanceBlock(k: "note", text: "No agents at work")]
            board.lock = quiet; board.island = quiet; board.small = quiet; board.medium = quiet; board.large = quiet
            return board
        }
        switch mode {
        case "many":
            board.lock = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "tally", of: tally), GlanceBlock(k: "rings", ids: ids(Array(working.prefix(5))))]
            board.small = [GlanceBlock(k: "tally", of: tally)]
            board.medium = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "tally", of: tally), GlanceBlock(k: "chips", ids: ids(Array(working.prefix(2))), more: max(0, agents.count - 2))]
        case "review", "wrap":
            let list = mode == "review" ? review : agents
            board.lock = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "rows", ids: ids(Array(list.prefix(3))), show: "now")]
            board.small = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "rows", ids: ids(Array(list.prefix(2))), show: "bar")]
            board.medium = board.lock
        default:
            let rest = Array(others.prefix(4))
            board.lock = [lead.ph == "ask" ? GlanceBlock(k: "ask", id: lead.id) : GlanceBlock(k: "hero", id: lead.id, rows: lead.g?.fraction == nil ? 2 : 1)] + (rest.isEmpty ? [] : [GlanceBlock(k: "chips", ids: ids(rest))])
            board.small = [GlanceBlock(k: "hero", id: lead.id, rows: 0)]
            board.medium = [GlanceBlock(k: "cols", a: [GlanceBlock(k: "hero", id: lead.id, rows: 0)], b: rest.isEmpty ? [GlanceBlock(k: "steps", id: lead.id, rows: 4)] : [GlanceBlock(k: "rows", ids: ids(Array(rest.prefix(3))), show: "bar")])]
        }
        // The island has half the Lock Screen's room: a line an agent, or the counts.
        switch mode {
        case "ask": board.island = [GlanceBlock(k: "ask", id: lead.id)]
        case "many": board.island = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "tally", of: tally)]
        case "review", "wrap": board.island = [GlanceBlock(k: "head", text: head), GlanceBlock(k: "rows", ids: ids(Array((mode == "review" ? review : agents).prefix(2))), show: "now")]
        default: board.island = [GlanceBlock(k: "rows", ids: ids(Array(working.prefix(3))), show: "bar")]
        }
        var large: [GlanceBlock] = []
        let asking = agents.filter { $0.ph == "ask" }
        if let first = asking.first {
            large += [GlanceBlock(k: "label", text: "Needs you"), GlanceBlock(k: "ask", id: first.id)]
            if asking.count > 1 { large.append(GlanceBlock(k: "rows", ids: ids(Array(asking.dropFirst())), show: "now")) }
        }
        if !working.isEmpty {
            large.append(GlanceBlock(k: "label", text: "Working"))
            if working.count >= 4 {
                large.append(GlanceBlock(k: "rings", ids: ids(Array(working.prefix(4)))))
            } else {
                let front = working.first { $0.id == lead.id } ?? working[0]
                large.append(GlanceBlock(k: "hero", id: front.id, rows: front.g?.fraction == nil ? 2 : 1))
                let rest = working.filter { $0.id != front.id }
                if !rest.isEmpty { large.append(GlanceBlock(k: "rows", ids: ids(rest), show: "bar")) }
            }
        }
        if !review.isEmpty { large += [GlanceBlock(k: "label", text: "Ready to read"), GlanceBlock(k: "rows", ids: ids(review), show: "now")] }
        if large.isEmpty { large = [GlanceBlock(k: "label", text: "Done"), GlanceBlock(k: "rows", ids: ids(agents), show: "now")] }
        board.large = large
        return board
    }

    /// A name for a chip: the title's first words, up to eighteen characters.
    static func shortName(_ title: String) -> String {
        let small: Set<String> = ["a", "an", "the", "of", "for", "and", "to", "in", "on", "my", "with"]
        var words = title.split(whereSeparator: { $0 == " " || $0 == "·" || $0 == ":" }).map { String($0).trimmingCharacters(in: CharacterSet(charactersIn: ",;!?")) }.filter { !$0.isEmpty }
        while words.count > 1, small.contains(words[0].lowercased()) { words.removeFirst() }
        var out = ""
        for w in words {
            let next = out.isEmpty ? w : "\(out) \(w)"
            if next.count > 18 { break }
            out = next
        }
        if out.isEmpty { out = String((words.first ?? "Agent").prefix(17)) + "…" }
        var tail = out.split(separator: " ").map(String.init)
        while tail.count > 1, small.contains(tail.last!.lowercased()) { tail.removeLast() }
        return tail.joined(separator: " ")
    }
}

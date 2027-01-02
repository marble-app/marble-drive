import Foundation

/// Where a project stands, as the agent that compiled the board judged it.
enum ProjectState: String, Codable, CaseIterable {
    case needsYou = "needs-you"
    case moving, waiting, stalled, done

    var label: String {
        switch self {
        case .needsYou: return "Needs you"
        case .moving: return "Moving"
        case .waiting: return "Waiting"
        case .stalled: return "Stalled"
        case .done: return "Done"
        }
    }

    /// The order projects are listed in: what needs you first.
    var rank: Int { Self.allCases.firstIndex(of: self) ?? 0 }
}

/// Where one thing to do stands: waiting on the owner, still to do, under
/// way (by an agent or by them), or done.
enum ItemStatus: String, Codable, CaseIterable {
    case waiting, todo, doing, done

    var label: String {
        switch self {
        case .waiting: return "Waiting on you"
        case .todo: return "To do"
        case .doing: return "In progress"
        case .done: return "Done"
        }
    }
}

/// Where an item leads: a page in the drive, or a conversation.
enum ProjectLink: Hashable {
    case document(String)
    case conversation(String)

    /// `doc:<path>` or `chat:<id>` (a drive's ids are 12 hex; the sample
    /// drive's are shorter); anything else leads nowhere.
    static func parse(_ raw: String?) -> ProjectLink? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        if raw.hasPrefix("doc:") {
            let path = String(raw.dropFirst(4)).trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
            return path.isEmpty ? nil : .document(path)
        }
        if raw.hasPrefix("chat:") {
            let id = String(raw.dropFirst(5))
            return id.range(of: "^[0-9A-Za-z_-]{1,64}$", options: .regularExpression) != nil ? .conversation(id) : nil
        }
        return nil
    }

    var route: Route {
        switch self {
        case .document(let path): return .document(path)
        case .conversation(let id): return .conversation(id)
        }
    }
}

struct ProjectItem: Codable, Hashable {
    var title: String
    var detail: String?
    var status: ItemStatus
    /// A date (YYYY-MM-DD) or the agent's own words for when.
    var due: String?
    var link: String?
    /// The conversation the owner started on it from the phone, if any.
    var started: String? = nil
}

/// What the owner did to one item on this phone: ticked it, unticked it,
/// started an agent on it, or took it off the board. Marks are kept beside
/// the board, laid over it and every board after it, and told to the next
/// compile, so the agent counts them too.
struct ItemMark: Codable, Hashable {
    /// The status they gave it; nil keeps the board's.
    var status: ItemStatus?
    /// Taken off the board.
    var removed = false
    /// The conversation started on it from the phone.
    var chat: String?
    var at: Date

    var isEmpty: Bool { status == nil && !removed && chat == nil }

    /// Which item a mark is for: its project's name and its title.
    static func key(_ project: String, _ title: String) -> String { project + "\u{1F}" + title }
}

extension Project {
    /// The project as the owner left it on this phone: what they took off is
    /// gone, a tick is done, and one they started an agent on is under way.
    func marked(_ marks: [String: ItemMark]) -> Project {
        guard !marks.isEmpty else { return self }
        var out = self
        out.items = items.compactMap { item in
            guard let mark = marks[ItemMark.key(name, item.title)] else { return item }
            if mark.removed { return nil }
            var item = item
            if let status = mark.status { item.status = status }
            if let chat = mark.chat { item.started = chat }
            return item
        }
        return out
    }
}

struct Project: Codable, Hashable, Identifiable {
    var name: String
    /// The drive folder it lives in, for its colour and its agents.
    var folder: String?
    var state: ProjectState
    /// 0…1, or nil when the agent could not say.
    var progress: Double?
    var summary: String
    /// The one next thing to do, as an imperative.
    var next: String?
    var items: [ProjectItem]
    /// The colour the board's picture draws it in, `#rrggbb`, so the list
    /// under the picture wears the same one; nil is its folder's.
    var color: String? = nil

    var id: String { name }
}

/// Everything the owner has to do, as an agent on the drive compiled it:
/// a headline, the projects, and a picture of it all drawn for this board.
struct ProjectsBoard: Codable, Equatable {
    var headline: String
    var projects: [Project]
    /// The ```marble-visual the agent drew: HTML for a LiveCard.
    var visual: String?
    var compiledAt: Date
    /// The conversation it was compiled in.
    var conversation: String?
    /// The turn that made it: a turn already read is not read again.
    var turn: String? = nil

    static let maxProjects = 8
    static let maxItems = 10

    /// The board in an agent's reply: its last ```marble-projects block, and
    /// its last ```marble-visual. No valid projects block, no board. The JSON
    /// is read field by field, so one field written another way ("60%", a
    /// number for a date, an item that is not one) costs only that field.
    static func parse(_ reply: String, at: Date, conversation: String?) -> ProjectsBoard? {
        let blocks = Fence.blocks(in: reply)
        guard let json = blocks.last(where: { $0.tag == "marble-projects" })?.body,
              let value = try? JSONDecoder().decode(JSONValue.self, from: Data(json.utf8)),
              case .object(let root) = value else { return nil }
        let projects = Loose.objects(root["projects"]).compactMap(Self.project).prefix(maxProjects)
        let headline = Loose.text(root["headline"]) ?? ""
        let visual = blocks.last(where: { $0.tag == "marble-visual" })?.body.trimmingCharacters(in: .whitespacesAndNewlines)
        return ProjectsBoard(
            headline: headline.isEmpty ? "Your projects" : headline,
            projects: Array(projects),
            visual: visual?.isEmpty == false ? visual : nil,
            compiledAt: at,
            conversation: conversation
        )
    }

    private static func project(_ o: [String: JSONValue]) -> Project? {
        guard let name = Loose.text(o["name"]) else { return nil }
        return Project(
            name: name,
            folder: Loose.text(o["folder"])?.trimmingCharacters(in: CharacterSet(charactersIn: "/ ")).nonEmpty,
            state: Loose.text(o["state"]).flatMap(ProjectState.init(rawValue:)) ?? .moving,
            progress: Loose.fraction(o["progress"]),
            summary: Loose.text(o["summary"]) ?? "",
            next: Loose.text(o["next"]),
            items: Loose.objects(o["items"]).compactMap(Self.item).prefix(maxItems).map { $0 },
            color: Loose.hex(o["color"])
        )
    }

    private static func item(_ o: [String: JSONValue]) -> ProjectItem? {
        guard let title = Loose.text(o["title"]) else { return nil }
        return ProjectItem(
            title: title,
            detail: Loose.text(o["detail"]),
            status: Loose.text(o["status"]).flatMap(ItemStatus.init(rawValue:)) ?? .todo,
            due: Loose.text(o["due"]),
            link: Loose.text(o["link"])
        )
    }
}

/// Reading an agent's JSON without trusting its types.
private enum Loose {
    /// A string, or a number or flag written as one; trimmed, never empty.
    static func text(_ v: JSONValue?) -> String? {
        switch v {
        case .string, .number, .bool: return v?.string?.trimmingCharacters(in: .whitespacesAndNewlines).nonEmpty
        default: return nil
        }
    }

    /// A colour written `#rrggbb`, in small letters; anything else is none.
    static func hex(_ v: JSONValue?) -> String? {
        guard let t = text(v)?.lowercased(), t.range(of: "^#[0-9a-f]{6}$", options: .regularExpression) != nil else { return nil }
        return t
    }

    /// The objects in an array; anything else in it, or no array, is skipped.
    static func objects(_ v: JSONValue?) -> [[String: JSONValue]] {
        guard case .array(let list)? = v else { return [] }
        return list.compactMap { if case .object(let o) = $0 { return o } else { return nil } }
    }

    /// 0…1. "60%" and a whole 60 are sixty percent; 1.7 is all of it.
    static func fraction(_ v: JSONValue?) -> Double? {
        var percent = false
        var n: Double
        switch v {
        case .number(let x)?: n = x
        case .string(let s)?:
            let t = s.trimmingCharacters(in: .whitespaces)
            percent = t.hasSuffix("%")
            guard let x = Double(t.trimmingCharacters(in: CharacterSet(charactersIn: "% "))) else { return nil }
            n = x
        default: return nil
        }
        guard n.isFinite else { return nil }
        if percent || (n > 1 && n <= 100 && n == n.rounded()) { n /= 100 }
        return min(1, max(0, n))
    }
}

private extension String {
    var nonEmpty: String? { isEmpty ? nil : self }
}

/// The fenced blocks in a reply, as AgentText reads them: a line opening
/// with three backticks and a tag, the lines after it, and a closing line.
enum Fence {
    struct Block {
        let tag: String
        let body: String
    }

    static func blocks(in text: String) -> [Block] {
        let lines = text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n").components(separatedBy: "\n")
        var out: [Block] = []
        var i = 0
        while i < lines.count {
            let trimmed = lines[i].trimmingCharacters(in: .whitespaces)
            guard trimmed.hasPrefix("```") else { i += 1; continue }
            let info = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            let tag = info.split(separator: " ").first.map { String($0).lowercased() } ?? ""
            var body: [String] = []
            i += 1
            while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                body.append(lines[i])
                i += 1
            }
            out.append(Block(tag: tag, body: body.joined(separator: "\n")))
            i += 1
        }
        return out
    }
}

/// What a compile asks of the agent. The message itself is short; this rides
/// in the turn's brief, which the agent reads and the chat never shows
/// (the host caps it at 4,000 characters).
enum ProjectsBrief {
    static let prompt = "Compile my projects."

    static let text = """
    This is for the Projects tab of the Marble phone app. Compile everything I have to do across this drive, and keep it simple to read.

    Look before you write, within a budget: list_agents (what the agents are on, and who is asking me something), the documents changed in the last two weeks (list_documents), the day's page if there is one, and any document that keeps a to-do list, deadlines or a plan. Read at most about eight documents. Group what I have to do into projects: a project is a piece of work with an end (a paper, a trip, an app), usually a folder. Leave out what is finished and quiet.

    Reply with one short sentence, then exactly two fenced blocks:

    1. ```marble-projects — JSON, nothing else in the block:
    {"headline": "<one sentence: where things stand>", "projects": [{"name": "<short>", "folder": "<drive folder path, or null>", "color": "<#rrggbb>", "state": "needs-you | moving | waiting | stalled | done", "progress": <0 to 1, or null>, "summary": "<one or two sentences>", "next": "<the one next thing to do, as an imperative>", "items": [{"title": "<short>", "detail": "<one or two sentences>", "status": "waiting | todo | doing | done", "due": "<YYYY-MM-DD, or null>", "link": "doc:<document path> | chat:<conversation id> | null"}]}]}
    At most 8 projects, the most pressing first; at most 10 items each. "waiting" means it waits on me; "doing" means it is under way, by an agent or by me. Use a conversation's id from list_agents in chat: links. "color" is the project's own: its folder's data-tint in the #folder-tints list of the Drive page (drive), the longest matching data-path. With none, or one another project here already wears, choose a hue that is easy to tell from the rest, never yellow. Keep it from board to board.

    2. ```marble-visual — one picture of the whole board for a phone about 360 px wide. Show when each project needs me, on real days, with the empty days drawn too. Put a project on every day it needs me, not only the next one, and reach the next big deadline. Each project has one color and one number, the same on its days and on its button, and keeps them from board to board. Colour means the project and nothing else, and how it stands never rests on colour alone: states are inline SVG icons in var(--ink) or var(--muted), never yellow or red (needs me an exclamation mark, moving an arrow, waiting on others an hourglass, stalled a pause, done a tick). Make one thing loud, the most pressing. Give each project a short next step and how many items are left. Most boards stay close to one I have liked, with one thing changed; about one in three tries a form you have not used before that still does all of this. Never the same form twice in a row, and never a table. Add a one-line legend in words. Every project in it is a <button data-answer="project:<exact name>">, and the app opens that project when it is pressed. Otherwise use the card's tokens (var(--ink), var(--muted), var(--faint), var(--paper), var(--paper-2), var(--line)); no images, fonts or links from outside. Keep it under 7 KB.

    Change no documents while you do this.
    """

    /// The most the host takes.
    static let limit = 4000

    /// The brief, and after it what the owner did to items on the phone
    /// since the last board, in as many words as fit under the host's cap.
    static func withMarks(_ marks: [String: ItemMark]) -> String {
        let note = note(marks, room: limit - text.utf16.count - 2)
        return note.isEmpty ? text : text + "\n\n" + note
    }

    static func note(_ marks: [String: ItemMark], room: Int) -> String {
        let head = "Since the last board, on my phone:"
        let tail = "Keep what I ticked done, leave out what I took off, and list one I started an agent on as doing, with a chat: link to its conversation."
        var budget = room - head.utf16.count - tail.utf16.count - 2
        let newest = marks.sorted { $0.value.at > $1.value.at }
        let kinds: [(label: String, fits: (ItemMark) -> Bool)] = [
            ("Ticked done", { !$0.removed && $0.status == .done }),
            ("Put back to do", { !$0.removed && $0.status == .todo }),
            ("Took off the board", { $0.removed }),
            ("Started an agent on", { !$0.removed && $0.status != .done && $0.chat != nil }),
        ]
        var lines: [String] = []
        for kind in kinds {
            var names: [String] = []
            for (key, mark) in newest where kind.fits(mark) {
                let parts = key.components(separatedBy: "\u{1F}")
                var one = parts.count == 2 ? "“\(parts[1])” (\(parts[0]))" : "“\(key)”"
                if kind.label == "Started an agent on", let chat = mark.chat { one += ", chat:\(chat)" }
                let cost = one.utf16.count + 2 + (names.isEmpty ? kind.label.utf16.count + 4 : 0)
                guard cost <= budget else { break }
                budget -= cost
                names.append(one)
            }
            if !names.isEmpty { lines.append("\(kind.label): \(names.joined(separator: "; ")).") }
        }
        guard !lines.isEmpty else { return "" }
        return ([head] + lines + [tail]).joined(separator: "\n")
    }
}

/// Projects as the phone can see them on its own, before the first board
/// comes back: the agents of the last two weeks, by the folder they work in.
/// Only conversations, never the to-dos inside pages; the compile is for that.
enum ProjectFloor {
    static let window: TimeInterval = 14 * 24 * 3600

    static func build(_ conversations: [Conversation], asks: [Ask], now: Date) -> [Project] {
        let asking = Set(asks.map(\.conversation))
        var groups: [String: [(Conversation, ItemStatus)]] = [:]
        for talk in conversations {
            guard let target = talk.target, let slash = target.firstIndex(of: "/") else { continue }
            let status: ItemStatus
            if talk.asking == true || asking.contains(talk.id) { status = .waiting }
            else if talk.running == true { status = .doing }
            else if talk.needsReview == true { status = .todo }
            else { status = .done }
            let recent = talk.updatedAt.map { now.timeIntervalSince($0) <= window } ?? false
            guard recent || status == .waiting || status == .doing else { continue }
            groups[String(target[..<slash]), default: []].append((talk, status))
        }
        let rank = Dictionary(uniqueKeysWithValues: ItemStatus.allCases.enumerated().map { ($1, $0) })
        let projects = groups.map { folder, members -> (Project, Date) in
            let sorted = members.sorted {
                rank[$0.1]! != rank[$1.1]! ? rank[$0.1]! < rank[$1.1]! : ($0.0.updatedAt ?? .distantPast) > ($1.0.updatedAt ?? .distantPast)
            }
            let items = sorted.prefix(ProjectsBoard.maxItems).map { talk, status in
                ProjectItem(title: talk.displayTitle, detail: talk.activity ?? talk.lastStep, status: status, due: nil, link: "chat:\(talk.id)")
            }
            let statuses = Set(members.map(\.1))
            let state: ProjectState = statuses.contains(.waiting) || statuses.contains(.todo) ? .needsYou : (statuses.contains(.doing) ? .moving : .done)
            let next = items.first { $0.status == .waiting }.map { "Answer: \($0.title)" } ?? items.first { $0.status == .todo }.map { "Read: \($0.title)" }
            let done = members.filter { $0.1 == .done }.count
            let newest = members.compactMap(\.0.updatedAt).max() ?? .distantPast
            let project = Project(
                name: folder,
                folder: folder,
                state: state,
                progress: Double(done) / Double(members.count),
                summary: members.count == 1 ? "1 conversation in the last two weeks" : "\(members.count) conversations in the last two weeks",
                next: next,
                items: Array(items)
            )
            return (project, newest)
        }
        return projects
            .sorted { $0.0.state.rank != $1.0.state.rank ? $0.0.state.rank < $1.0.state.rank : $0.1 > $1.1 }
            .prefix(ProjectsBoard.maxProjects)
            .map(\.0)
    }
}

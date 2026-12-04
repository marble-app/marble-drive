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

    /// `doc:<path>` or `chat:<12 hex>`; anything else leads nowhere.
    static func parse(_ raw: String?) -> ProjectLink? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines) else { return nil }
        if raw.hasPrefix("doc:") {
            let path = String(raw.dropFirst(4)).trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
            return path.isEmpty ? nil : .document(path)
        }
        if raw.hasPrefix("chat:") {
            let id = String(raw.dropFirst(5))
            return id.range(of: "^[0-9a-f]{12}$", options: .regularExpression) != nil ? .conversation(id) : nil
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

    static let maxProjects = 8
    static let maxItems = 10

    /// The board in an agent's reply: its last ```marble-projects block, and
    /// its last ```marble-visual. No valid projects block, no board.
    static func parse(_ reply: String, at: Date, conversation: String?) -> ProjectsBoard? {
        let blocks = Fence.blocks(in: reply)
        guard let json = blocks.last(where: { $0.tag == "marble-projects" })?.body,
              let wire = try? JSONDecoder().decode(Wire.self, from: Data(json.utf8)) else { return nil }
        let projects = (wire.projects ?? []).compactMap(\.project).prefix(maxProjects)
        let headline = wire.headline?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let visual = blocks.last(where: { $0.tag == "marble-visual" })?.body.trimmingCharacters(in: .whitespacesAndNewlines)
        return ProjectsBoard(
            headline: headline.isEmpty ? "Your projects" : headline,
            projects: Array(projects),
            visual: visual?.isEmpty == false ? visual : nil,
            compiledAt: at,
            conversation: conversation
        )
    }

    /// The reply's JSON as it may come: any field missing, any word for a state.
    private struct Wire: Decodable {
        var headline: String?
        var projects: [WireProject]?
    }

    private struct WireProject: Decodable {
        var name: String?
        var folder: String?
        var state: String?
        var progress: Double?
        var summary: String?
        var next: String?
        var items: [WireItem]?

        var project: Project? {
            guard let name = name?.trimmingCharacters(in: .whitespacesAndNewlines), !name.isEmpty else { return nil }
            let folder = folder?.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
            let next = next?.trimmingCharacters(in: .whitespacesAndNewlines)
            return Project(
                name: name,
                folder: folder?.isEmpty == false ? folder : nil,
                state: state.flatMap(ProjectState.init(rawValue:)) ?? .moving,
                progress: progress.map { min(1, max(0, $0)) },
                summary: summary?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
                next: next?.isEmpty == false ? next : nil,
                items: (items ?? []).compactMap(\.item).prefix(ProjectsBoard.maxItems).map { $0 }
            )
        }
    }

    private struct WireItem: Decodable {
        var title: String?
        var detail: String?
        var status: String?
        var due: String?
        var link: String?

        var item: ProjectItem? {
            guard let title = title?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty else { return nil }
            return ProjectItem(
                title: title,
                detail: detail?.isEmpty == false ? detail : nil,
                status: status.flatMap(ItemStatus.init(rawValue:)) ?? .todo,
                due: due?.isEmpty == false ? due : nil,
                link: link?.isEmpty == false ? link : nil
            )
        }
    }
}

/// The fenced blocks in a reply, as AgentText reads them: a line opening
/// with three backticks and a tag, the lines after it, and a closing line.
enum Fence {
    struct Block {
        let tag: String
        let body: String
    }

    static func blocks(in text: String) -> [Block] {
        let lines = text.components(separatedBy: "\n")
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
    {"headline": "<one sentence: where things stand>", "projects": [{"name": "<short>", "folder": "<drive folder path, or null>", "state": "needs-you | moving | waiting | stalled | done", "progress": <0 to 1, or null>, "summary": "<one or two sentences>", "next": "<the one next thing to do, as an imperative>", "items": [{"title": "<short>", "detail": "<one or two sentences>", "status": "waiting | todo | doing | done", "due": "<YYYY-MM-DD, or null>", "link": "doc:<document path> | chat:<conversation id> | null"}]}]}
    At most 8 projects, the most pressing first; at most 10 items each. "waiting" means it waits on me; "doing" means it is under way, by an agent or by me. Use a conversation's id from list_agents in chat: links.

    2. ```marble-visual — one picture of the whole board for a phone about 360 px wide: progress, and what needs me, at a glance. Make it different from every picture you drew earlier in this conversation: choose the form that fits this week's work (a map, a timeline, a stack, rings, a river, a calendar strip, a constellation…), never a table. Every project in it is a <button data-answer="project:<exact name>">, and the app opens that project when it is pressed. Use the card's tokens (var(--ink), var(--muted), var(--faint), var(--paper-2), var(--paper-3), var(--line), var(--accent), var(--accent-soft), var(--danger), var(--caution)); no images, fonts or links from outside. Keep it under 6 KB.

    Change no documents while you do this.
    """
}

import Foundation
import WebKit

/// A drive that lives in the app: four sample pages, a few conversations with
/// agents and one question waiting. It is what the app shows when it is
/// launched with `-MarbleDemo YES`, which is how it is photographed in CI, and
/// what someone can look around in before they sign in to a drive of their own.
@MainActor
final class DemoDriveClient: DriveClient {
    let origin = URL(string: "marble-demo://drive")!
    let isDemo = true

    private let now: Date

    init(now: Date = Date()) {
        self.now = now
    }
    /// Conversations read here, so the sample moves them on as a drive would.
    private var reviewed: Set<String> = []
    /// Archived here, so an archive shows as it would on a drive.
    private var archived: Set<String> = []

    func signIn() async throws {}
    func prepareWebSession() async {}

    func pageURL(_ path: String) -> URL {
        URL(string: "marble-demo://drive/a/\(path.drivePathEncoded)")!
    }

    func configure(_ configuration: WKWebViewConfiguration) {
        configuration.setURLSchemeHandler(DemoPages(), forURLScheme: "marble-demo")
    }

    // MARK: the drive

    private var docs: [DriveItem] {
        [
            DriveItem(kind: .doc, path: "Home/Groceries", title: "Groceries", modified: now.addingTimeInterval(-60 * 12)),
            DriveItem(kind: .doc, path: "Trips/Kyoto Trip", title: "Kyoto in April", modified: now.addingTimeInterval(-60 * 60 * 3)),
            DriveItem(kind: .doc, path: "Reading/Reading Notes", title: "A quality without a name", modified: now.addingTimeInterval(-60 * 60 * 26)),
            DriveItem(kind: .doc, path: "Reading/Field Notes", title: "Field Notes", modified: now.addingTimeInterval(-60 * 60 * 30)),
            DriveItem(kind: .doc, path: "Home/Garden Board", title: "Garden", modified: now.addingTimeInterval(-60 * 60 * 50)),
            DriveItem(kind: .doc, path: "Home/Bike Hire", title: "Bike hire", modified: now.addingTimeInterval(-60 * 60 * 9)),
            DriveItem(kind: .doc, path: "Work/Sprint Board", title: "Sprint 14", modified: now.addingTimeInterval(-60 * 60 * 7)),
            DriveItem(kind: .doc, path: "Reading/Notebook", title: "Notebook", modified: now.addingTimeInterval(-60 * 60 * 5)),
            DriveItem(kind: .doc, path: "Days/today", title: "Two drafts before the garden", modified: now.addingTimeInterval(-60 * 60 * 2)),
            DriveItem(kind: .doc, path: "Plans/Launch Plan", title: "Spring launch", modified: now.addingTimeInterval(-60 * 60 * 4)),
            DriveItem(kind: .doc, path: "Plans/Studio Week", title: "Studio week", modified: now.addingTimeInterval(-60 * 60 * 28)),
            DriveItem(kind: .doc, path: "Home/Garden Log", title: "Garden log", modified: now.addingTimeInterval(-60 * 60 * 52)),
            DriveItem(kind: .doc, path: "Home/Lamp Puzzle", title: "Lamp Puzzle", modified: now.addingTimeInterval(-60 * 60 * 54)),
            DriveItem(kind: .doc, path: "Reading/Library", title: "Library", modified: now.addingTimeInterval(-60 * 60 * 31)),
            DriveItem(kind: .doc, path: "Reading/Books/Walden", title: "Walden", modified: now.addingTimeInterval(-60 * 60 * 32)),
            DriveItem(kind: .doc, path: "Reading/Papers/Paper Reader", title: "Paper Reader", modified: now.addingTimeInterval(-60 * 60 * 33)),
            DriveItem(kind: .doc, path: "Work/Rating Deck", title: "Method check", modified: now.addingTimeInterval(-60 * 60 * 6)),
        ]
    }

    func documents() async throws -> [DriveItem] { docs }

    func tree(folder: String) async throws -> DriveItem {
        let inFolder = docs.filter { ($0.path as NSString).deletingLastPathComponent == folder }
        if folder.isEmpty {
            let folders = Set(docs.map { ($0.path as NSString).deletingLastPathComponent }).sorted()
            return DriveItem(kind: .folder, path: "", title: "Drive", modified: nil, children: folders.map {
                DriveItem(kind: .folder, path: $0, title: $0, modified: nil)
            })
        }
        return DriveItem(kind: .folder, path: folder, title: folder, modified: nil, children: inFolder)
    }

    // MARK: the apps

    /// The pages this drive is run with, as its Apps button has them. One has
    /// no mark of its own, as a page somebody just made may not.
    func apps() async throws -> [DriveApp] {
        func mark(_ fill: String, _ line: String, _ shape: String) -> String {
            let svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><g fill='\(fill)' stroke='\(line)' stroke-width='2' stroke-linejoin='round' stroke-linecap='round'>\(shape)</g></svg>"
            return "data:image/svg+xml," + (svg.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
        }
        return [
            DriveApp(path: "Chat", name: "Home", icon: mark("#e2b9a1", "#96604a", "<path d='M5 6h22v15H15l-6 6v-6H5z'/>")),
            DriveApp(path: "Agents", name: "Agents", icon: mark("#9bb6cf", "#4f6f8f", "<circle cx='11' cy='12' r='6'/><circle cx='21' cy='20' r='6'/>")),
            DriveApp(path: "Days/today", name: "My day", icon: mark("#f0d48a", "#9a7428", "<circle cx='16' cy='16' r='6'/><path d='M16 3v3M16 26v3M3 16h3M26 16h3' fill='none'/>")),
            DriveApp(path: "Projects", name: "Projects", icon: mark("#dfc584", "#8a6f35", "<path d='M4 9h9l3 3h12v14H4z'/>")),
            DriveApp(path: "Reading/Library", name: "Library", icon: mark("#c5b4d3", "#6f5d86", "<path d='M5 5h6v22H5zM13 5h6v22h-6zM21 7l5-1 3 20-5 1z'/>")),
            DriveApp(path: "Reading/Notebook", name: "Notebook", icon: mark("#9cc0bf", "#3f7071", "<path d='M7 4h18v24H7z'/><path d='M11 10h10M11 15h10' fill='none'/>")),
            DriveApp(path: "Home/Garden Board", name: "Garden", icon: mark("#a3bfa6", "#4d6f55", "<path d='M16 28V14M16 18c-7 0-10-4-10-10 7 0 10 4 10 10zM16 15c0-6 3-9 10-9 0 6-4 9-10 9z'/>")),
            DriveApp(path: "Home/Groceries", name: "Groceries", icon: mark("#e6bcc6", "#a0596b", "<path d='M4 12h24l-3 15H7zM10 12l4-8M22 12l-4-8'/>")),
            DriveApp(path: "Home/Bike Hire", name: "Bike hire", glyph: "automations"),
        ]
    }

    // MARK: agents

    /// So long ago, kept inside today: a day starts at four (AgentDay), and
    /// four hours before half past six is yesterday. Early in the day every
    /// "ago" shrinks by the same share, so today's order holds.
    private func today(_ ago: TimeInterval) -> Date {
        let span: TimeInterval = 4 * 3600
        let room = max(0, now.timeIntervalSince(AgentDay.start(of: now, calendar: .current)) - 60)
        return now.addingTimeInterval(-(room < span ? ago * room / span : ago))
    }

    private var talk: [Conversation] {
        var list = [
            Conversation(id: "c2", title: "Tidy the grocery list", target: "Home/Groceries", status: "running", running: true, activity: "Asking which aisle order you shop in", asking: true, needsReview: false, updatedAt: today(40)),
            Conversation(id: "c1", title: "Plan the slow day in Kyoto", target: "Trips/Kyoto Trip", status: "running", running: true, activity: "Adding a tea house near Nanzen-ji", asking: false, needsReview: false, updatedAt: today(15)),
            Conversation(id: "c3", title: "Pull quotes from chapter two", target: "Reading/Reading Notes", status: "completed", running: false, activity: nil, asking: false, needsReview: !reviewed.contains("c3"), updatedAt: today(60 * 50)),
            Conversation(id: "c4", title: "Move the tomatoes to Growing", target: "Home/Garden Board", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-60 * 60 * 30)),
            Conversation(id: "c5", title: "What changed in the drive this week", target: "Chat", status: "completed", running: false, activity: nil, asking: false, needsReview: !reviewed.contains("c5"), updatedAt: today(60 * 60 * 4)),
            // Earlier days, and a page two folders down that wears Home's colour.
            Conversation(id: "c6", title: "Order the seeds for spring", target: "Home/Garden/Seed Plan", status: "completed", running: false, activity: nil, asking: false, needsReview: !reviewed.contains("c6"), updatedAt: now.addingTimeInterval(-60 * 60 * 27)),
            Conversation(id: "c7", title: "Tidy the field notes from the shore", target: "Reading/Field Notes", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-60 * 60 * 24 * 3)),
            Conversation(id: "c8", title: "Check the bike hire for the tenth", target: "Home/Bike Hire", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-60 * 60 * 24 * 3 - 3600)),
        ]
        // Their drawings' glances, as the drive sends them on each chat.
        for i in list.indices {
            list[i].glance = AgentsSnapshot.sample.agents.first { $0.id == list[i].id }?.drawing
        }
        return list.filter { !archived.contains($0.id) }
    }

    func conversations() async throws -> [Conversation] { talk }

    func asks() async throws -> [Ask] {
        [
            Ask(conversation: "c2", turn: "c2-t1", requestId: "r1", request: .object([
                "kind": .string("question"),
                "tool": .string("AskUserQuestion"),
                "input": .object(["questions": .array([.object([
                    "question": .string("Which order do you walk the shop in?"),
                    "header": .string("Aisles"),
                    "options": .array([
                        .object(["label": .string("Produce first"), "description": .string("Fruit and veg, then the pantry, dairy last")]),
                        .object(["label": .string("Dairy first"), "description": .string("Cold things first, produce at the end")]),
                    ]),
                ])])]),
            ]), title: "Tidy the grocery list", target: "Home/Groceries", lead: nil),
        ]
    }

    func transcript(_ id: String) async throws -> Transcript {
        if isProjects(id) {
            return Transcript(meta: Conversation(id: id, title: "Projects", target: "Agents", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: projectsSent.last?.at), events: projectsEvents(id, onlyLast: false))
        }
        return Transcript(meta: talk.first { $0.id == id }, events: events(of: id))
    }

    func lastTurn(_ id: String) async throws -> Transcript {
        if isProjects(id) { return Transcript(meta: nil, events: projectsEvents(id, onlyLast: true)) }
        return try await transcript(id)
    }

    /// Each sample conversation at a different point: working, asking,
    /// finished and unread, finished and read.
    private func events(of id: String) -> [TranscriptEvent] {
        let turn = "\(id)-t1"
        var seq = 0
        func e(_ type: String, _ fields: [String: JSONValue] = [:], ago: Double) -> TranscriptEvent {
            seq += 1
            var all = fields
            all["t"] = .number(now.addingTimeInterval(-ago).timeIntervalSince1970 * 1000)
            return TranscriptEvent(type: type, turn: turn, seq: seq, fields: all)
        }
        switch id {
        case "c2":
            return [
                e("user", ["text": .string("Put the list in the order I walk the shop.")], ago: 90),
                e("turn.started", ago: 88),
                e("tool.call", ["name": .string("read_document"), "input": .object(["path": .string("Home/Groceries")])], ago: 80),
                e("text", ["text": .string("The list has fourteen things across six aisles. I need one answer before I sort it.")], ago: 60),
                e("progress.drawn", ["html": .string(Self.aisleDrawing)], ago: 50),
            ]
        case "c3":
            return [
                e("user", ["text": .string("Pull the three passages that carry chapter two, with page numbers.")], ago: 60 * 58),
                e("turn.started", ago: 60 * 58),
                e("text", ["text": .string("Reading chapter two first, then the margins you wrote.")], ago: 60 * 57),
                e("tool.call", ["name": .string("read_document"), "input": .object(["path": .string("Reading/Reading Notes")])], ago: 60 * 57),
                e("text", ["text": .string("Two of the passages are in the notes already; the third is only underlined.")], ago: 60 * 55),
                e("tool.call", ["name": .string("apply_ops"), "input": .object(["path": .string("Reading/Reading Notes"), "note": .string("Three passages")])], ago: 60 * 54),
                e("ops.applied", ["count": .number(3), "path": .string("Reading/Reading Notes")], ago: 60 * 54),
                e("progress.drawn", ["html": .string(Self.quotesDrawing)], ago: 60 * 52),
                e("text", ["text": .string("The three passages are at the top of your notes, each with its page:\n\n- **p. 41**, a pattern is a relationship, not a thing\n- **p. 47**, the quality that cannot be named\n- **p. 52**, why the gate matters more than the house\n\nThe third was only underlined, so I typed it out.")], ago: 60 * 51),
                e("turn.completed", ago: 60 * 50),
            ]
        case "c4":
            return [
                e("user", ["text": .string("Move the tomatoes to Growing.")], ago: 60 * 60 * 30 + 120),
                e("turn.started", ago: 60 * 60 * 30 + 110),
                e("tool.call", ["name": .string("apply_ops"), "input": .object(["path": .string("Home/Garden Board"), "note": .string("Tomatoes to Growing")])], ago: 60 * 60 * 30 + 60),
                e("ops.applied", ["count": .number(1), "path": .string("Home/Garden Board")], ago: 60 * 60 * 30 + 60),
                e("progress.drawn", ["html": .string(Self.boardDrawing)], ago: 60 * 60 * 30 + 30),
                e("text", ["text": .string("The tomatoes are in Growing, under the beans.")], ago: 60 * 60 * 30),
                e("turn.completed", ago: 60 * 60 * 30),
            ]
        case "c6":
            return [
                e("user", ["text": .string("Order the seeds for spring, from the plan.")], ago: 60 * 60 * 27 + 300),
                e("turn.started", ago: 60 * 60 * 27 + 290),
                e("tool.call", ["name": .string("read_document"), "input": .object(["path": .string("Home/Garden/Seed Plan")])], ago: 60 * 60 * 27 + 200),
                e("progress.drawn", ["html": .string(Self.seedDrawing)], ago: 60 * 60 * 27 + 60),
                e("text", ["text": .string("Five packets are in the basket at the seed shop, about $23. I left it for you to check out.")], ago: 60 * 60 * 27),
                e("turn.completed", ago: 60 * 60 * 27),
            ]
        case "c7":
            return [
                e("user", ["text": .string("Tidy the field notes from the shore.")], ago: 60 * 60 * 72 + 400),
                e("turn.started", ago: 60 * 60 * 72 + 390),
                e("progress.drawn", ["html": .string(Self.notesDrawing)], ago: 60 * 60 * 72 + 60),
                e("text", ["text": .string("The notes are in date order, and the three sightings have their own list.")], ago: 60 * 60 * 72),
                e("turn.completed", ago: 60 * 60 * 72),
            ]
        case "c8":
            return [
                e("user", ["text": .string("Is the bike hire still on for the tenth?")], ago: 60 * 60 * 73 + 200),
                e("turn.started", ago: 60 * 60 * 73 + 190),
                e("text", ["text": .string("Yes: two bikes, collected at nine from the shop by the station, back by six.")], ago: 60 * 60 * 73),
                e("turn.completed", ago: 60 * 60 * 73),
            ]
        case "c5":
            return [
                e("user", ["text": .string("What changed in the drive this week?")], ago: 60 * 60 * 4 + 300),
                e("turn.started", ago: 60 * 60 * 4 + 290),
                e("text", ["text": .string("Looking at the pages edited since Monday.")], ago: 60 * 60 * 4 + 200),
                e("text", ["text": .string("Five pages changed this week. The garden board moved most: the tomatoes went to Growing and two beds were planted. Kyoto has a slower tenth, and the reading notes gained three passages.")], ago: 60 * 60 * 4),
                e("turn.completed", ago: 60 * 60 * 4),
            ]
        default:
            return [
                e("user", ["text": .string("The tenth is meant to be slow. Can you make it slower, and find somewhere for tea in the afternoon?")], ago: 200),
                e("turn.started", ago: 195),
                e("tool.call", ["name": .string("read_document"), "input": .object(["path": .string("Trips/Kyoto Trip")])], ago: 180),
                e("text", ["text": .string("I moved the market to the morning so lunch is unhurried, and dropped the Philosopher’s Path to *if it is dry*.")], ago: 120),
                e("tool.call", ["name": .string("apply_ops"), "input": .object(["path": .string("Trips/Kyoto Trip"), "note": .string("Slow down April 10")])], ago: 90),
                e("ops.applied", ["count": .number(3), "path": .string("Trips/Kyoto Trip")], ago: 88),
                e("progress.drawn", ["state": .string("working"), "html": .string(Self.demoDrawing)], ago: 40),
                e("text", ["text": .string(Self.demoReply)], ago: 20),
            ]
        }
    }

    func startConversation(prompt: String, target: String?, picks: AgentPicks) async throws -> String { "c1" }

    func patch(conversation: String, _ fields: [String: JSONValue]) async throws {
        if fields["reviewed"] == .bool(true) { reviewed.insert(conversation) }
    }

    func providers() async throws -> [AgentProvider] {
        [AgentProvider(id: "claude-subscription", label: "Claude", isDefault: true, defaultModel: "opus", models: [
            AgentModelOption(id: "haiku", label: "Haiku 4.5"),
            AgentModelOption(id: "sonnet", label: "Sonnet 5"),
            AgentModelOption(id: "opus", label: "Opus 5.6"),
            AgentModelOption(id: "fable", label: "Fable 5.2"),
        ], efforts: ["low", "medium", "high", "xhigh", "max"])]
    }

    func agentSettings() async throws -> AgentSettings {
        AgentSettings(models: ["claude-subscription": "opus"], efforts: ["claude-subscription": "high"])
    }

    func accounts() async throws -> [ClaudeAccount] {
        [ClaudeAccount(id: "personal", label: "Personal"), ClaudeAccount(id: "work", label: "Work")]
    }

    func upload(image: Data, type: String, name: String) async throws -> UploadedImage {
        UploadedImage(file: "0000000000000000.jpg", path: "/uploads/0000000000000000.jpg", url: "/agent/uploads/0000000000000000.jpg", name: name, bytes: image.count)
    }

    func imageData(_ url: String) async throws -> Data { throw DriveError.status(404, "") }

    func workspace() async throws -> String? { nil }

    /// The sample drive's folders wear colours, as a drive's do once someone
    /// picks them from the Drive page's row menu.
    func driveTints() async throws -> [String: String] {
        ["Home": "#c45c3e", "Reading": "#2f6f5b", "Trips": "#3d6b8a", "Days": "#6f8f7d"]
    }

    static let seedDrawing = """
    <div class="stack">
      <div class="row"><b>Seeds for spring</b><span class="meta">5 packets · about $23</span></div>
      <div class="grid"><div class="card"><small class="quiet">Beds 1–2</small><b>Tomatoes, basil</b></div><div class="card"><small class="quiet">Bed 3</small><b>Beans, peas</b></div><div class="card"><small class="quiet">Edges</small><b>Marigolds</b></div></div>
    </div>
    """

    static let notesDrawing = """
    <div class="stack">
      <div class="row"><b>Field notes</b><span class="meta">12 entries, 3 sightings</span></div>
      <div class="card"><b>Sea stars</b><small>Low tide, the north rocks</small></div>
      <div class="card"><b>Oystercatchers</b><small>A pair, on the sandbar</small></div>
      <div class="card"><b>Hermit crabs</b><small>In the pools below the steps</small></div>
      <div class="card"><b>Kelp line</b><small>Higher than last week</small></div>
      <div class="card"><b>Grey seal</b><small>Hauled out on the far reef</small></div>
      <div class="card"><b>Limpets</b><small>Counted forty on one boulder</small></div>
      <div class="card"><b>Curlew</b><small>Calling, not seen</small></div>
      <div class="card"><b>Anemones</b><small>Closed, the water was cold</small></div>
      <div class="card"><b>Sand mason worms</b><small>Tubes all along the bar</small></div>
      <div class="card"><b>Cormorants</b><small>Three, drying their wings</small></div>
      <div class="card"><b>Moon jellyfish</b><small>Stranded after the storm</small></div>
      <div class="card"><b>Sanderlings</b><small>Running the edge of the waves</small></div>
    </div>
    """

    static let aisleDrawing = """
    <div class="stack">
      <div class="row"><b>Groceries</b><span class="meta">14 things, 6 aisles</span></div>
      <div class="row"><span class="pill" aria-pressed="true">Produce</span><span class="pill">Pantry</span><span class="pill">Dairy</span></div>
      <p class="meta">Waiting on the order you walk the shop in.</p>
    </div>
    """

    static let quotesDrawing = """
    <div class="stack">
      <div class="row"><b>Chapter two</b><span class="meta">3 passages placed</span></div>
      <div class="card"><b>p. 41</b><small>A pattern is a relationship, not a thing.</small></div>
      <div class="card"><b>p. 47</b><small>The quality that cannot be named.</small></div>
      <div class="card"><b>p. 52</b><small>Why the gate matters more than the house.</small></div>
    </div>
    """

    static let boardDrawing = """
    <div class="stack">
      <div class="row"><b>Garden</b><span class="meta">1 card moved</span></div>
      <div class="grid"><div class="card"><small class="quiet">Seedlings</small><b>Basil</b></div><div class="card"><small class="quiet">Growing</small><b>Tomatoes</b></div></div>
    </div>
    """


    /// A turn's progress as the drive's drawer draws it: where the work is.
    static let demoDrawing = """
    <style>
    .k-day { display: grid; grid-template-columns: 52px 1fr; gap: 6px 10px; align-items: center; }
    .k-t { font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
    .k-s { min-height: 30px; box-sizing: border-box; display: flex; align-items: center; padding: 5px 10px; border-radius: 8px; background: var(--paper-2); font-size: 13px; }
    .k-s.now { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent-ink); }
    .k-s.next { background: none; border: 1px dashed var(--line); color: var(--faint); }
    </style>
    <div class="stack">
      <div class="row"><b>April 10</b><span class="meta">3 of 4 stops placed</span></div>
      <div class="k-day">
        <span class="k-t">9:30</span><span class="k-s">Nishiki market</span>
        <span class="k-t">12:30</span><span class="k-s">Long lunch, Okazaki</span>
        <span class="k-t">14:00</span><span class="k-s">Philosopher’s Path, if dry</span>
        <span class="k-t">15:30</span><span class="k-s now">Tea at Hakusasonso</span>
      </div>
    </div>
    """

    static let demoReply = """
    ### The slower tenth

    - **Morning:** Nishiki market, before the crowds
    - **Afternoon:** the Philosopher’s Path, *if it is dry*
    - **Tea:** Hakusasonso, ten minutes from the end of the path

    Which pace do you want for the evening?

    ```marble-visual Pick the evening
    <div class="grid">
      <button class="pick" data-answer="Keep the evening empty"><b>Empty</b><small>Nothing booked after tea</small></button>
      <button class="pick" data-answer="Add one dinner, nothing else"><b>One dinner</b><small>Somewhere close to the hotel</small></button>
    </div>
    ```
    """
    // MARK: projects

    /// How long the sample drive takes to compile a board
    /// (`-MarbleProjectsDelay 60` holds it, for a picture of the wait).
    var projectsDelay: TimeInterval = UserDefaults.standard.object(forKey: "MarbleProjectsDelay") != nil ? UserDefaults.standard.double(forKey: "MarbleProjectsDelay") : 1.5
    /// What it answers a compile with.
    var projectsReplyText = DemoDriveClient.projectsReply
    /// Conversations deleted on the drive, which a send no longer reaches.
    var projectsGone: Set<String> = []
    static let projectsConversation = "cp1"
    private var projectsMade = 0
    private var projectsSent: [(conversation: String, turn: String, at: Date, prompt: String, reply: String)] = []
    /// The brief the last compile carried.
    private(set) var lastProjectsBrief: String?
    /// What a message in the compile's conversation that is not a compile gets back.
    var projectsChatReply = "Done: the next board draws each state with its icon."
    var projectsSentCount: Int { projectsSent.count }

    func createConversation() async throws -> String {
        projectsMade += 1
        return "cp\(projectsMade)"
    }

    /// A compile's brief is answered with the sample board, `projectsDelay`
    /// later, and anything else said in a compile's conversation with a
    /// line; other messages go nowhere, as before.
    @discardableResult
    func send(_ prompt: String, in conversation: String, target: String?, brief: String?) async throws -> String? {
        let compile = brief?.contains("marble-projects") == true
        guard compile || isProjects(conversation) else { return nil }
        if projectsGone.contains(conversation) { throw DriveError.status(404, "no conversation \"\(conversation)\"") }
        if compile { lastProjectsBrief = brief }
        let turn = "\(conversation)-t\(projectsSent.filter { $0.conversation == conversation }.count + 1)"
        projectsSent.append((conversation, turn, Date(), prompt, compile ? projectsReplyText : projectsChatReply))
        return turn
    }

    private func projectsEvents(_ conversation: String, onlyLast: Bool) -> [TranscriptEvent] {
        var seq = 0
        var out: [TranscriptEvent] = []
        let mine = projectsSent.filter { $0.conversation == conversation }
        let sent = onlyLast ? Array(mine.suffix(1)) : mine
        for one in sent {
            func e(_ type: String, _ fields: [String: JSONValue] = [:]) {
                seq += 1
                var all = fields
                all["t"] = .number(one.at.timeIntervalSince1970 * 1000)
                out.append(TranscriptEvent(type: type, turn: one.turn, seq: seq, fields: all))
            }
            e("user", ["text": .string(one.prompt)])
            e("turn.started")
            if Date().timeIntervalSince(one.at) >= projectsDelay {
                e("text", ["text": .string(one.reply)])
                e("turn.completed")
            }
        }
        return out
    }

    private func isProjects(_ id: String) -> Bool { id.hasPrefix("cp") }

    /// The board a drive like this one would come back with.
    static let projectsReply = """
    Two things wait on you; Kyoto is nearly placed.

    ```marble-projects
    {"headline": "Two things wait on you; Kyoto is nearly placed", "projects": [
      {"name": "Groceries", "folder": "Home", "color": "#c45c3e", "state": "needs-you", "progress": null,
       "summary": "The list is sorted but for one answer: which aisle you start in.",
       "next": "Say which aisle you start in",
       "items": [{"title": "Say which aisle you start in", "detail": "Produce first or dairy first; the agent sorts the other thirteen things to match.", "status": "waiting", "link": "chat:c2"}]},
      {"name": "Kyoto trip", "folder": "Trips", "color": "#3d6b8a", "state": "moving", "progress": 0.75,
       "summary": "Three of the four stops on the tenth are placed; the afternoon still needs somewhere for tea.",
       "next": "Pick a tea house near Nanzen-ji",
       "items": [{"title": "Book the tea house", "detail": "Two near Nanzen-ji fit the afternoon; one closes at four, so book the other for half past two.", "status": "waiting", "due": "2027-04-08", "link": "doc:Trips/Kyoto Trip"},
                 {"title": "Slow the tenth down", "detail": "The market moved to the morning, and the Philosopher’s Path is only if it is dry.", "status": "doing", "link": "chat:c1"},
                 {"title": "Print the day", "detail": "One page with the four stops and the trains between them.", "status": "todo"},
                 {"title": "Choose the trains", "status": "done"}]},
      {"name": "Garden", "folder": "Home", "color": "#4f925c", "state": "needs-you", "progress": 0.4,
       "summary": "The tomatoes moved to Growing; the seeds for spring are not ordered yet.",
       "next": "Order the seeds for spring",
       "items": [{"title": "Order the seeds", "detail": "Five packets, about $23, from the list the agent made.", "status": "todo", "due": "2027-03-01", "link": "chat:c6"},
                 {"title": "Plant beds three and four", "status": "todo", "link": "doc:Home/Garden Board"},
                 {"title": "Move the tomatoes to Growing", "status": "done", "link": "chat:c4"}]},
      {"name": "Reading", "folder": "Reading", "color": "#7c5ca3", "state": "waiting", "progress": 0.6,
       "summary": "Three passages from chapter two are pulled and waiting to be read; the field notes are tidy.",
       "next": "Read the three passages",
       "items": [{"title": "Read the pulled quotes", "detail": "Pages 41, 47 and 52, with your margins beside them.", "status": "todo", "link": "chat:c3"},
                 {"title": "Start chapter three", "status": "todo", "link": "doc:Reading/Reading Notes"},
                 {"title": "Tidy the field notes", "status": "done", "link": "chat:c7"}]}
    ]}
    ```

    ```marble-visual This week, a colour for each project
    <style>
    .b{display:grid;gap:10px;font-family:var(--ui-font);color:var(--ink)}
    .k{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--muted)}
    .k span,.c span{display:inline-flex;align-items:center;gap:3px}
    .g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .p{all:unset;box-sizing:border-box;display:grid;gap:6px;padding:12px;border-radius:12px;background:color-mix(in srgb,var(--t) 16%,var(--paper));cursor:pointer}
    .p:active{background:color-mix(in srgb,var(--t) 26%,var(--paper))}
    .h i{width:10px;height:10px;border-radius:3px;background:var(--t);flex:none}
    .h{display:flex;align-items:center;gap:7px;font:600 15px/1.2 var(--ui-font)}
    .s{font-size:12px;font-weight:600}
    .c{display:flex;flex-wrap:wrap;gap:8px;font-size:12px;color:var(--muted)}
    svg{width:14px;height:14px;flex:none}
    .ny{color:var(--ink)}.mv,.wt{color:var(--muted)}.td{color:var(--ink)}
    </style>
    <svg width="0" height="0" style="position:absolute"><defs>
    <symbol id="i-y" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M8 4.2v4.6M8 11.2v.4" style="stroke:var(--paper)" stroke-width="1.8" stroke-linecap="round"/></symbol>
    <symbol id="i-m" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5 8h6M8.6 5.4 11 8l-2.4 2.6" style="stroke:var(--paper)" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    <symbol id="i-w" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.5 4.5h5M5.5 11.5h5M6 4.5c0 2 4 2.5 4 7M10 4.5c0 2-4 2.5-4 7" style="stroke:var(--paper)" stroke-width="1.2" fill="none"/></symbol>
    <symbol id="i-t" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/></symbol>
    <symbol id="i-d" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 1.8a6.2 6.2 0 0 1 0 12.4z" fill="currentColor"/></symbol>
    <symbol id="i-k" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="m4.8 8.2 2.2 2.2 4.2-4.6" style="stroke:var(--paper)" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    </defs></svg>
    <div class="b">
    <div class="k"><span class="ny"><svg><use href="#i-y"/></svg>waits on you</span><span class="td"><svg><use href="#i-t"/></svg>to do</span><span class="mv"><svg><use href="#i-d"/></svg>under way</span><span class="wt"><svg><use href="#i-k"/></svg>done</span></div>
    <div class="g">
    <button class="p" style="--t:#c45c3e" data-answer="project:Groceries" aria-label="Groceries"><span class="h"><i></i><svg class="ny"><use href="#i-y"/></svg>Groceries</span><span class="s ny">Needs you</span><span class="c"><span class="ny"><svg><use href="#i-y"/></svg>1</span></span></button>
    <button class="p" style="--t:#3d6b8a" data-answer="project:Kyoto trip" aria-label="Kyoto trip"><span class="h"><i></i><svg class="mv"><use href="#i-m"/></svg>Kyoto trip</span><span class="s mv">Moving · 75%</span><span class="c"><span class="ny"><svg><use href="#i-y"/></svg>1</span><span class="td"><svg><use href="#i-t"/></svg>1</span><span class="mv"><svg><use href="#i-d"/></svg>1</span><span class="wt"><svg><use href="#i-k"/></svg>1</span></span></button>
    <button class="p" style="--t:#4f925c" data-answer="project:Garden" aria-label="Garden"><span class="h"><i></i><svg class="ny"><use href="#i-y"/></svg>Garden</span><span class="s ny">Needs you · 40%</span><span class="c"><span class="td"><svg><use href="#i-t"/></svg>2</span><span class="wt"><svg><use href="#i-k"/></svg>1</span></span></button>
    <button class="p" style="--t:#7c5ca3" data-answer="project:Reading" aria-label="Reading"><span class="h"><i></i><svg class="wt"><use href="#i-w"/></svg>Reading</span><span class="s wt">Waiting · 60%</span><span class="c"><span class="td"><svg><use href="#i-t"/></svg>2</span><span class="wt"><svg><use href="#i-k"/></svg>1</span></span></button>
    </div>
    </div>
    ```
    """
    func answer(_ ask: Ask, response: JSONValue) async throws {}
    func cancel(turn: String) async throws {}
    func archive(_ conversation: String) async throws { archived.insert(conversation) }

    func events(_ pathAndQuery: String) -> AsyncThrowingStream<ServerEvent, Error> {
        AsyncThrowingStream { _ in }
    }

    // MARK: the day

    /// A made-up day, drawn the way a drive with a daily page draws it.
    private lazy var sampleDay: Day = {
        let today = Day.ymd(self.now)
        let tomorrow = Day.ymd(self.now.addingTimeInterval(86400))
        return Day(
            path: "Days/today",
            date: today,
            title: "Two drafts before the garden",
            app: "Days",
            dateLine: self.now.formatted(.dateTime.weekday(.wide).day().month(.wide)),
            edition: "No. 12",
            ear: "Clear and mild, 68° by noon",
            greeting: "Good morning.",
            summary: "A quiet morning for the two drafts, then the garden before the light goes.",
            focus: [
                DayRow(id: "f1", title: "Send the reading group your notes on chapter two", why: "They meet tomorrow at ten, and the notes are half there.", source: "Mail"),
                DayRow(id: "f2", title: "Book the ryokan for the tenth", why: "Two rooms left on the slow day.", source: "This drive"),
            ],
            todos: [
                DayRow(id: "t1", title: "Order seed potatoes", why: "The bed is ready after Sunday.", source: "This drive"),
                DayRow(id: "t2", title: "Return the library books", source: "Calendar", done: true),
                DayRow(id: "t3", title: "Draft the grant paragraph on methods", why: "Due Friday; two sentences exist.", source: "Notes"),
            ],
            hours: [
                DayHours(day: "Today", items: [DayHour(time: "10am", what: "Call with Ana"), DayHour(time: "4pm", what: "Garden, before dark")]),
                DayHours(day: "Tomorrow", items: [DayHour(time: "10am", what: "Reading group")]),
            ],
            push: DayPush(title: "Your notes for the reading group, drafted", body: "Chapter two turns on the idea that a pattern is a relationship, not a thing. Three passages carry it; I pulled them with page numbers so the group can find them."),
            rest: ["3 to-dos", "the front page", "the sky", "2 papers", "the road ahead"],
            palette: DayPalette(name: "Moss", light: ["bg": "#f4f3e7", "panel": "#fbfbf2", "ink": "#31332a", "muted": "#71746a", "faint": "#a9ac9d", "line": "#e2decc", "accent": "#657439", "accentInk": "#4f5c2c"],
                                dark: ["bg": "#181913", "panel": "#20221a", "ink": "#e7e6da", "muted": "#9ba08f", "faint": "#5d6151", "line": "#2c2e24", "accent": "#93a25e", "accentInk": "#b0bd7a"]),
            brief: DayBrief(
                front: [
                    DayStory(kicker: "Before ten", head: "The reading group meets on chapter two tomorrow", dek: "Your notes are the only ones in so far; three passages carry the argument.", url: nil),
                    DayStory(kicker: "Kyoto", head: "Two rooms left at the ryokan on the slow day", dek: "The quiet one faces the garden.", url: nil),
                ],
                weather: DayWeather(city: "Porto", unit: "F", now: 61, feels: 60, label: "Clear", sky: "clear", hi: 68, lo: 52, rain: 5, days: [
                    DayForecast(date: tomorrow, hi: 66, lo: 51, label: "Partly cloudy", sky: "partly", rain: 10),
                ]),
                papers: [
                    DayPaper(title: "Patterns that grow with their users", authors: ["A. Writer", "B. Reader"], more: 0, why: "Close to how your garden board changes over a season.", url: nil),
                ],
                ahead: [DayDate(date: Day.ymd(self.now.addingTimeInterval(86400 * 4)), label: "Fly to Kyoto")],
                painting: nil
            )
        )
    }()

    func day() async throws -> DayAnswer {
        DayAnswer(day: sampleDay, path: "Days/today", at: "06:30", zone: nil, writing: false)
    }

    func tick(dayRow id: String, done: Bool) async throws {
        sampleDay.setDone(id, done)
    }

    func notices(since: Double) async throws -> NoticeList { NoticeList(notices: [], pushing: false) }

    func registerDevice(token: String, sandbox: Bool, kinds: [String: Bool], name: String) async throws -> DeviceAnswer {
        DeviceAnswer(pushing: false, kinds: kinds)
    }

    func unregisterDevice(token: String) async throws {}

    func registerLiveActivity(token: String, conversation: String, turn: String?, sandbox: Bool) async throws {}

    /// The sample drive composes no boards: the phone makes the agents' own.
    func glanceBoard(_ kind: String) async throws -> Board {
        throw DriveError.status(404, "no boards on the sample drive")
    }

    func registerBoardActivity(token: String, start: Bool, sandbox: Bool) async throws {}

    func sendProjects(_ items: [[String: JSONValue]]) async throws {}

    /// The sample drive follows no team.
    func game() async throws -> GameAnswer {
        GameAnswer(follow: nil, teams: [], game: nil, pushing: false)
    }

    func follow(team: String?) async throws {}

    func registerGameActivity(token: String, event: String?, start: Bool, sandbox: Bool) async throws {}
}

/// Serves the sample pages from the app bundle to the demo's web views.
final class DemoPages: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.removingPercentEncoding ?? url.path
        let name = ((path as NSString).lastPathComponent as NSString).deletingPathExtension
        let file = Bundle.main.url(forResource: name, withExtension: "html", subdirectory: "Fixtures")
        // The translation lab's cases are put in the app's own folder by
        // tools/lab.sh (see LabGallery).
        let lab = path.hasPrefix("/a/Lab/") ? try? Data(contentsOf: LabFolder.cases.appending(path: "\(name).html")) : nil
        let data = lab ?? file.flatMap { try? Data(contentsOf: $0) } ?? DemoDriveClient.readingFixture(String(path.dropFirst(3))) ?? Data("<!doctype html><title>Missing</title><p>No such page.</p>".utf8)
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html; charset=utf-8"])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

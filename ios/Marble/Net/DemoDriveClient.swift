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

    private let now = Date()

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

    // MARK: agents

    private var talk: [Conversation] {
        [
            Conversation(id: "c2", title: "Tidy the grocery list", target: "Home/Groceries", status: "running", running: true, activity: "Asking which aisle order you shop in", asking: true, needsReview: false, updatedAt: now.addingTimeInterval(-40)),
            Conversation(id: "c1", title: "Plan the slow day in Kyoto", target: "Trips/Kyoto Trip", status: "running", running: true, activity: "Adding a tea house near Nanzen-ji", asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-15)),
            Conversation(id: "c3", title: "Pull quotes from chapter two", target: "Reading/Reading Notes", status: "completed", running: false, activity: nil, asking: false, needsReview: true, updatedAt: now.addingTimeInterval(-60 * 50)),
            Conversation(id: "c4", title: "Move the tomatoes to Growing", target: "Home/Garden Board", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-60 * 60 * 30)),
        ]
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
        let meta = talk.first { $0.id == id }
        let events: [TranscriptEvent] = [
            TranscriptEvent(type: "user", turn: "\(id)-t1", seq: 1, fields: ["text": .string("The tenth is meant to be slow. Can you make it slower, and find somewhere for tea in the afternoon?")]),
            TranscriptEvent(type: "turn.started", turn: "\(id)-t1", seq: 2, fields: [:]),
            TranscriptEvent(type: "tool.call", turn: "\(id)-t1", seq: 3, fields: ["name": .string("read_document"), "input": .object(["path": .string("Trips/Kyoto Trip")])]),
            TranscriptEvent(type: "text", turn: "\(id)-t1", seq: 4, fields: ["text": .string("I moved the market to the morning so lunch is unhurried, and dropped the Philosopher’s Path to *if it is dry*. For tea, **Hakusasonso** is ten minutes from the end of the path and quiet after three.")]),
            TranscriptEvent(type: "tool.call", turn: "\(id)-t1", seq: 5, fields: ["name": .string("apply_ops"), "input": .object(["note": .string("Slow down April 10")])]),
            TranscriptEvent(type: "ops.applied", turn: "\(id)-t1", seq: 6, fields: ["count": .number(3)]),
            TranscriptEvent(type: "progress.drawn", turn: "\(id)-t1", seq: 7, fields: ["state": .string("working"), "html": .string(Self.demoDrawing)]),
            TranscriptEvent(type: "text", turn: "\(id)-t1", seq: 8, fields: ["text": .string(Self.demoReply)]),
        ]
        return Transcript(meta: meta, events: events)
    }

    func startConversation(prompt: String, target: String?) async throws -> String { "c1" }

    /// A turn's progress as the drive's drawer draws it: where the work is.
    static let demoDrawing = """
    <style>
    .k-day { display: grid; grid-template-columns: 52px 1fr; gap: 6px 10px; align-items: center; }
    .k-t { font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
    .k-s { height: 30px; display: flex; align-items: center; padding: 0 10px; border-radius: 8px; background: var(--paper-2); font-size: 13px; }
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
    func send(_ prompt: String, in conversation: String, target: String?) async throws {}
    func answer(_ ask: Ask, response: JSONValue) async throws {}
    func cancel(turn: String) async throws {}
    func archive(_ conversation: String) async throws {}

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
}

/// Serves the sample pages from the app bundle to the demo's web views.
final class DemoPages: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.removingPercentEncoding ?? url.path
        let name = ((path as NSString).lastPathComponent as NSString).deletingPathExtension
        let file = Bundle.main.url(forResource: name, withExtension: "html", subdirectory: "Fixtures")
        let data = file.flatMap { try? Data(contentsOf: $0) } ?? Data("<!doctype html><title>Missing</title><p>No such page.</p>".utf8)
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html; charset=utf-8"])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

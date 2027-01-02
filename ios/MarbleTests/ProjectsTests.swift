import SwiftUI
import XCTest
@testable import Marble

/// The Projects tab: an agent's reply read into a board, the board the
/// phone makes on its own before the first one, and the compile.
@MainActor
final class ProjectsTests: XCTestCase {
    static let at = Date(timeIntervalSince1970: 1_800_000_000)

    static let fullReply = """
    Two things wait on you; the Kyoto plan is nearly done.

    ```marble-projects
    {"headline": "Two things wait on you", "projects": [
      {"name": "Kyoto trip", "folder": "Trips", "state": "moving", "progress": 0.75,
       "summary": "Three of four stops are placed.", "next": "Pick the tea house",
       "items": [{"title": "Book the tea house", "detail": "Near Nanzen-ji, before four.", "status": "waiting", "due": "2026-12-10", "link": "chat:abc123def456"},
                 {"title": "Print the day", "status": "todo", "link": "doc:Trips/Kyoto Trip"}]},
      {"name": "Garden", "folder": "Home", "state": "needs-you", "progress": null,
       "summary": "Seeds to order.", "next": null, "items": []}
    ]}
    ```

    ```marble-visual Board
    <div class="board"><button data-answer="project:Kyoto trip">Kyoto trip</button><button data-answer="project:Garden">Garden</button></div>
    ```
    """

    // MARK: the board

    func testAFullReplyIsABoard() throws {
        let board = try XCTUnwrap(ProjectsBoard.parse(Self.fullReply, at: Self.at, conversation: "abc123def456"))
        XCTAssertEqual(board.headline, "Two things wait on you")
        XCTAssertEqual(board.projects.map(\.name), ["Kyoto trip", "Garden"])
        XCTAssertEqual(board.projects[0].state, .moving)
        XCTAssertEqual(board.projects[0].progress, 0.75)
        XCTAssertEqual(board.projects[0].next, "Pick the tea house")
        XCTAssertEqual(board.projects[0].items[0].status, .waiting)
        XCTAssertEqual(board.projects[0].items[0].due, "2026-12-10")
        XCTAssertEqual(ProjectLink.parse(board.projects[0].items[0].link), .conversation("abc123def456"))
        XCTAssertEqual(board.projects[1].state, .needsYou)
        XCTAssertNil(board.projects[1].progress)
        XCTAssertTrue(board.visual?.contains(#"data-answer="project:Kyoto trip""#) ?? false)
        XCTAssertEqual(board.compiledAt, Self.at)
        XCTAssertEqual(board.conversation, "abc123def456")
    }

    /// The list under the picture wears the colour the picture drew the
    /// project in; anything that is not a colour leaves it its folder's.
    func testAProjectWearsTheColourTheBoardGivesIt() throws {
        let reply = Self.fullReply
            .replacingOccurrences(of: #""folder": "Trips","#, with: ##""folder": "Trips", "color": "#D9622B","##)
            .replacingOccurrences(of: #""folder": "Home","#, with: #""folder": "Home", "color": "green","#)
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertEqual(board.projects.map(\.color), ["#d9622b", nil])
        let light = UITraitCollection(userInterfaceStyle: .light)
        XCTAssertEqual(UIColor(ProjectLook.tint(board.projects[0])).resolvedColor(with: light).cssHex, "#d9622b")
    }

    /// Needing you is an icon and a word, never the caution yellow.
    func testWhatNeedsYouWearsTheProjectsColour() {
        let tint = Color(uiColor: .systemPurple)
        XCTAssertEqual(ProjectLook.color(ProjectState.needsYou, tint: tint), tint)
        XCTAssertEqual(ProjectLook.color(ItemStatus.waiting, tint: tint), tint)
        XCTAssertTrue(ProjectsBrief.text.contains("Colour means the project and nothing else"))
        XCTAssertFalse(ProjectsBrief.text.contains("--caution"))
    }

    func testABoardWithoutAPictureIsStillABoard() throws {
        let reply = Self.fullReply.components(separatedBy: "```marble-visual")[0]
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertNil(board.visual)
        XCTAssertEqual(board.projects.count, 2)
    }

    func testMalformedJSONIsNoBoard() {
        let reply = "```marble-projects\n{\"headline\": \"x\", \"projects\": [{\n```"
        XCTAssertNil(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertNil(ProjectsBoard.parse("Nothing to report.", at: Self.at, conversation: nil))
    }

    func testUnknownStatesReadAsMovingAndTodo() throws {
        let reply = """
        ```marble-projects
        {"headline": "h", "projects": [{"name": "A", "state": "blocked", "summary": "s", "items": [{"title": "t", "status": "later"}]}]}
        ```
        """
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertEqual(board.projects[0].state, .moving)
        XCTAssertEqual(board.projects[0].items[0].status, .todo)
    }

    func testTheBoardIsCapped() throws {
        let items = (0..<15).map { #"{"title": "item \#($0)", "status": "todo"}"# }.joined(separator: ",")
        var projects = (0..<12).map { #"{"name": "P\#($0)", "state": "moving", "progress": 1.7, "summary": "s", "items": [\#(items)]}"# }
        projects.insert(#"{"name": "  ", "state": "moving", "summary": "s", "items": []}"#, at: 0)
        let reply = "```marble-projects\n{\"headline\": \"h\", \"projects\": [\(projects.joined(separator: ","))]}\n```"
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertEqual(board.projects.count, 8)
        XCTAssertEqual(board.projects[0].name, "P0", "a project with no name is dropped")
        XCTAssertEqual(board.projects[0].items.count, 10)
        XCTAssertEqual(board.projects[0].progress, 1)
    }

    func testTheLastBlockWins() throws {
        let one = "```marble-projects\n{\"headline\": \"first\", \"projects\": []}\n```"
        let two = "```marble-projects\n{\"headline\": \"second\", \"projects\": []}\n```"
        let board = try XCTUnwrap(ProjectsBoard.parse(one + "\n\nThen again:\n\n" + two, at: Self.at, conversation: nil))
        XCTAssertEqual(board.headline, "second")
    }

    func testAFenceWithACaptionAndRoomAroundItIsRead() throws {
        let reply = "Here it is.\n\n   ```marble-projects This week  \n\n  {\"headline\": \"h\", \"projects\": []}  \n\n   ```  \nDone."
        XCTAssertEqual(try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil)).headline, "h")
    }

    func testLinksParse() {
        XCTAssertEqual(ProjectLink.parse("doc:Home/Garden"), .document("Home/Garden"))
        XCTAssertEqual(ProjectLink.parse("chat:abc123def456"), .conversation("abc123def456"))
        XCTAssertEqual(ProjectLink.parse("chat:c1"), .conversation("c1"), "the sample drive's ids")
        XCTAssertNil(ProjectLink.parse("chat:no pe"))
        XCTAssertNil(ProjectLink.parse("chat:../x"))
        XCTAssertNil(ProjectLink.parse("chat:"))
        XCTAssertNil(ProjectLink.parse("doc:"))
        XCTAssertNil(ProjectLink.parse("https://example.com"))
        XCTAssertNil(ProjectLink.parse(nil))
        XCTAssertEqual(ProjectLink.document("Home/Garden").route, .document("Home/Garden"))
        XCTAssertEqual(ProjectLink.conversation("abc123def456").route, .conversation("abc123def456"))
    }

    func testTheBriefFitsTheHost() {
        XCTAssertLessThanOrEqual(ProjectsBrief.text.count, 4000)
        XCTAssertTrue(ProjectsBrief.text.contains("marble-projects"))
        XCTAssertTrue(ProjectsBrief.text.contains("marble-visual"))
        XCTAssertTrue(ProjectsBrief.text.contains(#"data-answer="project:"#))
    }

    func testABoardRoundTripsThroughDisk() throws {
        let board = try XCTUnwrap(ProjectsBoard.parse(Self.fullReply, at: Self.at, conversation: "abc123def456"))
        let data = try JSONEncoder().encode(board)
        XCTAssertEqual(try JSONDecoder().decode(ProjectsBoard.self, from: data), board)
    }

    // MARK: the floor

    static let now = Date(timeIntervalSince1970: 1_800_000_000)

    static func talk(_ id: String, _ title: String, _ target: String, running: Bool = false, asking: Bool = false, unread: Bool = false, ago: TimeInterval) -> Conversation {
        Conversation(id: id, title: title, target: target, status: running ? "running" : "completed", running: running, activity: nil, asking: asking, needsReview: unread, updatedAt: now.addingTimeInterval(-ago))
    }

    func testTheFloorGroupsAgentsByTopFolder() {
        let floor = ProjectFloor.build([
            Self.talk("aaaaaaaaaaa1", "Plan the slow day in Kyoto", "Trips/Kyoto Trip", running: true, ago: 20),
            Self.talk("aaaaaaaaaaa2", "Tidy the grocery list", "Home/Groceries", asking: true, ago: 60),
            Self.talk("aaaaaaaaaaa3", "Order the seeds for spring", "Home/Garden/Seed Plan", ago: 3600 * 30),
        ], asks: [], now: Self.now)
        XCTAssertEqual(floor.map(\.name), ["Home", "Trips"])
        XCTAssertEqual(floor[0].folder, "Home")
        XCTAssertEqual(floor[0].state, .needsYou)
        XCTAssertEqual(floor[0].items.map(\.status), [.waiting, .done])
        XCTAssertEqual(floor[0].items[0].link, "chat:aaaaaaaaaaa2")
        XCTAssertEqual(floor[1].state, .moving)
        XCTAssertEqual(floor[1].items[0].status, .doing)
    }

    func testTheFloorLeavesOutOldWorkAndRootPages() {
        let floor = ProjectFloor.build([
            Self.talk("aaaaaaaaaaa1", "Old and done", "Reading/Old Notes", ago: 3600 * 24 * 20),
            Self.talk("aaaaaaaaaaa2", "A chat", "Chat", ago: 60),
            Self.talk("aaaaaaaaaaa3", "Old but asking", "Work/Plan", ago: 3600 * 24 * 20),
        ], asks: [Ask(conversation: "aaaaaaaaaaa3", turn: "aaaaaaaaaaa3-t1", requestId: "r", request: .null, title: nil, target: nil, lead: nil)], now: Self.now)
        XCTAssertEqual(floor.map(\.name), ["Work"])
        XCTAssertEqual(floor[0].items.map(\.status), [.waiting], "an ask makes it wait on you, however old")
    }

    func testTheFloorSaysWhatIsNext() {
        let floor = ProjectFloor.build([
            Self.talk("aaaaaaaaaaa2", "Tidy the grocery list", "Home/Groceries", asking: true, ago: 60),
            Self.talk("aaaaaaaaaaa3", "Order the seeds for spring", "Home/Garden/Seed Plan", ago: 3600),
            Self.talk("aaaaaaaaaaa4", "Pull quotes", "Reading/Notes", unread: true, ago: 120),
        ], asks: [], now: Self.now)
        XCTAssertEqual(floor[0].next, "Answer: Tidy the grocery list")
        XCTAssertEqual(floor[0].progress ?? -1, 0.5, accuracy: 0.001)
        XCTAssertEqual(floor[0].summary, "2 conversations in the last two weeks")
        XCTAssertEqual(floor[1].next, "Read: Pull quotes")
        XCTAssertEqual(floor[1].summary, "1 conversation in the last two weeks")
    }

    // MARK: the client

    override func tearDown() {
        StubDrive.routes = [:]
        StubDrive.seen = []
        super.tearDown()
    }

    static func body(of request: URLRequest) -> JSONValue? {
        var data = request.httpBody ?? Data()
        if data.isEmpty, let stream = request.httpBodyStream {
            stream.open()
            var buffer = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let n = stream.read(&buffer, maxLength: buffer.count)
                if n <= 0 { break }
                data.append(buffer, count: n)
            }
            stream.close()
        }
        return try? JSONDecoder().decode(JSONValue.self, from: data)
    }

    func testTheLiveClientSendsTheBriefAndReturnsTheTurn() async throws {
        StubDrive.routes = ["/agent/conversations/abc123def456/turns": (202, #"{"turnId":"abc123def456-t3","status":"queued"}"#)]
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubDrive.self]
        let client = LiveDriveClient(origin: URL(string: "https://drive.example")!, secret: "s", configuration: configuration)
        let turn = try await client.send("Compile my projects.", in: "abc123def456", target: nil, brief: "B")
        XCTAssertEqual(turn, "abc123def456-t3")
        let sent = try XCTUnwrap(StubDrive.seen.last.flatMap(Self.body(of:)))
        XCTAssertEqual(sent["prompt"]?.string, "Compile my projects.")
        XCTAssertEqual(sent["context"]?["brief"]?.string, "B")
        XCTAssertEqual(sent["context"]?["surface"]?.string, "chat")
    }

    func testTheSampleDriveAnswersABriefWithABoard() async throws {
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let id = try await demo.createConversation()
        let turn = try await demo.send(ProjectsBrief.prompt, in: id, target: nil, brief: ProjectsBrief.text)
        XCTAssertNotNil(turn)
        let last = try await demo.lastTurn(id)
        XCTAssertTrue(last.events.contains { $0.type == "turn.completed" && $0.turn == turn })
        let reply = last.events.filter { $0.type == "text" && $0.turn == turn }.compactMap(\.text).joined(separator: "\n\n")
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: id))
        XCTAssertGreaterThanOrEqual(board.projects.count, 3)
        XCTAssertTrue(board.projects.contains { $0.name == "Kyoto trip" })
        XCTAssertNotNil(board.visual)
    }

    // MARK: the compiler

    private func scratch() -> (URL, UserDefaults) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("projects-\(UUID().uuidString)")
        let name = "ProjectsTests-\(UUID().uuidString)"
        return (folder, UserDefaults(suiteName: name)!)
    }

    private func quick(_ compiler: ProjectsCompiler) -> ProjectsCompiler {
        compiler.pollEvery = .milliseconds(30)
        return compiler
    }

    func testACompileOnTheSampleDriveMakesAndKeepsABoard() async throws {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0.05
        let compiler = quick(ProjectsCompiler(drive: "Demo drive", folder: folder, defaults: defaults))
        XCTAssertNil(compiler.board)
        await compiler.compile(with: demo)
        XCTAssertEqual(compiler.phase, .idle)
        XCTAssertTrue(compiler.board?.projects.contains { $0.name == "Kyoto trip" } ?? false)
        XCTAssertEqual(compiler.conversationId, "cp1")
        let again = ProjectsCompiler(drive: "Demo drive", folder: folder, defaults: defaults)
        XCTAssertEqual(again.board, compiler.board, "the board is kept on the phone")
        XCTAssertEqual(again.conversationId, "cp1")
    }

    func testABoardIsStaleAfterSixHours() {
        let (folder, defaults) = scratch()
        let compiler = ProjectsCompiler(drive: "d", folder: folder, defaults: defaults)
        XCTAssertTrue(compiler.needsCompile(now: Self.at), "no board yet")
        compiler.board = ProjectsBoard(headline: "h", projects: [], visual: nil, compiledAt: Self.at, conversation: nil)
        XCTAssertFalse(compiler.needsCompile(now: Self.at.addingTimeInterval(3600)))
        XCTAssertTrue(compiler.needsCompile(now: Self.at.addingTimeInterval(7 * 3600)))
    }

    func testAReplyThatIsNotABoardKeepsTheLastBoard() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        demo.projectsReplyText = "I looked around and everything seems fine."
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        let old = ProjectsBoard(headline: "old", projects: [], visual: nil, compiledAt: Self.at, conversation: nil)
        compiler.board = old
        await compiler.compile(with: demo)
        XCTAssertEqual(compiler.board, old)
        guard case .failed(let why) = compiler.phase else { return XCTFail("\(compiler.phase)") }
        XCTAssertTrue(why.contains("not as a board"), why)
    }

    func testCompilingTwiceAtOnceSendsOneTurn() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0.05
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        async let one: Void = compiler.compile(with: demo)
        async let two: Void = compiler.compile(with: demo)
        _ = await (one, two)
        XCTAssertEqual(demo.projectsSentCount, 1)
        XCTAssertNotNil(compiler.board)
    }

    func testAGoneConversationIsReplaced() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        await compiler.compile(with: demo)
        XCTAssertEqual(compiler.conversationId, "cp1")
        demo.projectsGone = ["cp1"]
        await compiler.compile(with: demo)
        XCTAssertEqual(compiler.conversationId, "cp2")
        XCTAssertEqual(compiler.phase, .idle)
        XCTAssertEqual(compiler.board?.conversation, "cp2")
    }

    func testEachDriveKeepsItsOwnBoard() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let a = quick(ProjectsCompiler(drive: "https://a.example", folder: folder, defaults: defaults))
        await a.compile(with: demo)
        XCTAssertNotNil(a.board)
        let b = ProjectsCompiler(drive: "https://b.example", folder: folder, defaults: defaults)
        XCTAssertNil(b.board)
        XCTAssertNil(b.conversationId)
    }

    func testTheCompileStaysOutOfTheAgentsList() {
        let list = [Self.talk("c1", "One", "Trips/Kyoto Trip", ago: 1), Self.talk("cp1", "Projects", "Agents", running: true, ago: 1), Self.talk("c2", "Two", "Home/Groceries", ago: 1)]
        let parts = DriveSession.split(list, projects: "cp1")
        XCTAssertEqual(parts.shown.map(\.id), ["c1", "c2"])
        XCTAssertEqual(parts.projects?.id, "cp1")
        XCTAssertEqual(DriveSession.split(list, projects: nil).shown.count, 3)
    }

    func testTheOutcomeOfATurn() {
        func e(_ type: String, _ turn: String, _ fields: [String: JSONValue] = [:]) -> TranscriptEvent { TranscriptEvent(type: type, turn: turn, seq: nil, fields: fields) }
        let going = Transcript(meta: nil, events: [e("user", "x-t2"), e("turn.started", "x-t2")])
        XCTAssertNil(ProjectsCompiler.outcome(of: going, turn: "x-t2"))
        let done = Transcript(meta: nil, events: [e("text", "x-t1", ["text": .string("old")]), e("turn.completed", "x-t1"),
                                                  e("turn.started", "x-t2"), e("text", "x-t2", ["text": .string("a")]), e("text", "x-t2", ["text": .string("b")]), e("turn.completed", "x-t2")])
        XCTAssertEqual(ProjectsCompiler.outcome(of: done, turn: "x-t2"), .reply("a\n\nb"))
        let failed = Transcript(meta: nil, events: [e("turn.started", "x-t2"), e("turn.failed", "x-t2", ["error": .string("Usage limit")])])
        XCTAssertEqual(ProjectsCompiler.outcome(of: failed, turn: "x-t2"), .failed("Usage limit"))
        XCTAssertEqual(ProjectsCompiler.outcome(of: done, turn: nil), .reply("a\n\nb"), "no turn named: the newest")
    }

    func testABoardFinishingIsNotNewsButItsQuestionIs() {
        let done = Notice(id: "n1", at: 1, kind: "done", title: "Projects", body: "Finished", route: NoticeRoute(conversation: "cpx"), thread: nil)
        let ask = Notice(id: "n2", at: 1, kind: "ask", title: "Projects", body: "May I read?", route: NoticeRoute(conversation: "cpx"), thread: nil)
        let other = Notice(id: "n3", at: 1, kind: "done", title: "Kyoto", body: "Finished", route: NoticeRoute(conversation: "c1"), thread: nil)
        XCTAssertTrue(Notifier.quiet(done, compiles: ["cpx"]))
        XCTAssertFalse(Notifier.quiet(ask, compiles: ["cpx"]))
        XCTAssertFalse(Notifier.quiet(other, compiles: ["cpx"]))
    }

    // MARK: review fixes

    /// One field written another way does not sink the board.
    func testAFieldWrittenAnotherWayDoesNotSinkTheBoard() throws {
        let reply = "```marble-projects\r\n{\"headline\": \"h\", \"projects\": [" +
            "{\"name\": \"A\", \"state\": \"moving\", \"progress\": \"60%\", \"summary\": \"s\", \"items\": [{\"title\": \"t\", \"status\": \"todo\", \"due\": 20261210}, 123, {\"status\": \"todo\"}]}," +
            "{\"name\": \"B\", \"state\": 7, \"progress\": 60, \"summary\": null, \"items\": \"none\"}," +
            "{\"name\": \"C\", \"progress\": 0.25}" +
            "]}\r\n```\r\n"
        let board = try XCTUnwrap(ProjectsBoard.parse(reply, at: Self.at, conversation: nil))
        XCTAssertEqual(board.projects.map(\.name), ["A", "B", "C"])
        XCTAssertEqual(board.projects[0].progress ?? -1, 0.6, accuracy: 0.0001, "\"60%\" is sixty percent")
        XCTAssertEqual(board.projects[0].items.map(\.title), ["t"], "an item that is not one is dropped")
        XCTAssertEqual(board.projects[0].items[0].due, "20261210")
        XCTAssertEqual(board.projects[1].progress ?? -1, 0.6, accuracy: 0.0001, "60 is sixty percent, not all of it")
        XCTAssertEqual(board.projects[1].state, .moving)
        XCTAssertEqual(board.projects[1].items, [])
        XCTAssertEqual(board.projects[2].progress ?? -1, 0.25, accuracy: 0.0001)
    }

    /// A project opened from the floor stays on screen when the board
    /// comes back without it, and one renamed by a new board stays too.
    func testAnOpenProjectStaysWhenTheBoardReplacesTheFloor() {
        let home = Project(name: "Home", folder: "Home", state: .needsYou, progress: 0.5, summary: "s", next: nil, items: [])
        let board = ProjectsBoard(headline: "h", projects: [Project(name: "Groceries", folder: "Home", state: .needsYou, progress: nil, summary: "s", next: nil, items: [])], visual: nil, compiledAt: Self.at, conversation: nil)
        XCTAssertEqual(ProjectScreen.shown("Home", board: board, floor: [home], kept: nil), home, "the floor still has it")
        XCTAssertEqual(ProjectScreen.shown("Home", board: board, floor: [], kept: home), home, "what was opened stays")
        XCTAssertEqual(ProjectScreen.shown("Groceries", board: board, floor: [home], kept: nil)?.name, "Groceries")
        XCTAssertNil(ProjectScreen.shown("Nowhere", board: board, floor: [home], kept: nil))
    }

    /// The picture opens projects as often as it is pressed: only answers
    /// that start a turn are capped at a dozen.
    func testThePictureOpensProjectsAsOftenAsItIsPressed() {
        XCTAssertTrue(LiveFrame.admits(sends: 40, since: 1, navigates: true))
        XCTAssertFalse(LiveFrame.admits(sends: 40, since: 0.2, navigates: true), "a double press is still one")
        XCTAssertFalse(LiveFrame.admits(sends: 12, since: 1, navigates: false), "answers that start turns stay capped")
        XCTAssertTrue(LiveFrame.admits(sends: 3, since: 1, navigates: false))
    }

    /// The app sent a compile and went away. However the turn stands when it
    /// comes back, the phone looks before it sends another.
    private func sentThenGone(delay: TimeInterval) async -> (DemoDriveClient, URL, UserDefaults) {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = delay
        let gone = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        let running = Task { await gone.compile(with: demo) }
        while demo.projectsSentCount == 0 { try? await Task.sleep(for: .milliseconds(5)) }
        running.cancel()
        _ = await running.value
        return (demo, folder, defaults)
    }

    func testACompileThatFinishedWhileTheAppWasGoneIsReadNotSentAgain() async throws {
        let (demo, folder, defaults) = await sentThenGone(delay: 0.1)
        try await Task.sleep(for: .milliseconds(150))
        let back = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        XCTAssertNil(back.board)
        await back.refresh(with: demo)
        XCTAssertTrue(back.board?.projects.contains { $0.name == "Kyoto trip" } ?? false, "the finished board is read")
        XCTAssertEqual(demo.projectsSentCount, 1, "and no second compile goes out")
        XCTAssertEqual(back.phase, .idle)
    }

    func testACompileStillRunningAtLaunchIsWatchedNotSentAgain() async {
        let (demo, folder, defaults) = await sentThenGone(delay: 0.2)
        let back = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        await back.refresh(with: demo)
        XCTAssertNotNil(back.board, "the running compile is watched to its end")
        XCTAssertEqual(demo.projectsSentCount, 1)
    }

    func testACompileGivenUpOnIsReadWhenItFinishes() async throws {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        // Far enough past the giving up that a slow machine still gives up first.
        demo.projectsDelay = 2
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        compiler.giveUpAfter = 0.05
        await compiler.compile(with: demo)
        guard case .failed = compiler.phase else { return XCTFail("\(compiler.phase)") }
        try await Task.sleep(for: .milliseconds(2100))
        await compiler.refresh(with: demo)
        XCTAssertNotNil(compiler.board)
        XCTAssertEqual(compiler.phase, .idle)
        XCTAssertEqual(demo.projectsSentCount, 1)
    }

    func testAFailedCompileIsNotSentAgainOnEveryVisit() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        demo.projectsReplyText = "Everything seems fine."
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        await compiler.refresh(with: demo)
        XCTAssertEqual(demo.projectsSentCount, 1)
        await compiler.refresh(with: demo)
        let relaunched = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        await relaunched.refresh(with: demo)
        XCTAssertEqual(demo.projectsSentCount, 1, "a visit after a failure does not spend another turn")
        XCTAssertTrue(compiler.needsCompile(now: Date().addingTimeInterval(ProjectsCompiler.retryAfter + 1)), "but it tries again later")
        await compiler.compile(with: demo)
        XCTAssertEqual(demo.projectsSentCount, 2, "and a pull always compiles")
    }

    // MARK: what the owner does to items

    func testMarksAreLaidOverTheBoard() throws {
        let board = try XCTUnwrap(ProjectsBoard.parse(Self.fullReply, at: Self.at, conversation: nil))
        let kyoto = board.projects[0]
        let marks: [String: ItemMark] = [
            ItemMark.key("Kyoto trip", "Book the tea house"): ItemMark(status: .done, at: Self.at),
            ItemMark.key("Kyoto trip", "Print the day"): ItemMark(removed: true, at: Self.at),
            ItemMark.key("Garden", "Book the tea house"): ItemMark(removed: true, at: Self.at),
        ]
        let shown = kyoto.marked(marks)
        XCTAssertEqual(shown.items.map(\.title), ["Book the tea house"], "what was taken off is gone")
        XCTAssertEqual(shown.items[0].status, .done, "and a tick is done")
        XCTAssertEqual(kyoto.marked([:]), kyoto)
    }

    func testTickingUntickingRemovingAndStartingAnAgent() throws {
        let (folder, defaults) = scratch()
        let compiler = ProjectsCompiler(drive: "d", folder: folder, defaults: defaults)
        compiler.board = try XCTUnwrap(ProjectsBoard.parse(Self.fullReply, at: Self.at, conversation: nil))
        let kyoto = try XCTUnwrap(compiler.board?.projects.first)

        compiler.tick("Book the tea house", in: "Kyoto trip", done: true, was: .waiting)
        XCTAssertEqual(compiler.shown(kyoto).items[0].status, .done)
        compiler.tick("Book the tea house", in: "Kyoto trip", done: false, was: .waiting)
        XCTAssertEqual(compiler.shown(kyoto).items[0].status, .waiting, "unticked, it is what the board said")
        XCTAssertTrue(compiler.marks.isEmpty, "and leaves no mark")

        compiler.started("c9", on: "Print the day", in: "Kyoto trip")
        XCTAssertEqual(compiler.shown(kyoto).items[1].status, .doing, "an agent started on it puts it under way")
        XCTAssertEqual(compiler.shown(kyoto).items[1].started, "c9")
        XCTAssertEqual(ItemRow.ways(compiler.shown(kyoto).items[1], documents: []).map(\.route), [.document("Trips/Kyoto Trip"), .conversation("c9")], "it leads to its page and to that agent")
        compiler.tick("Print the day", in: "Kyoto trip", done: true, was: .todo)
        compiler.tick("Print the day", in: "Kyoto trip", done: false, was: .todo)
        XCTAssertEqual(compiler.shown(kyoto).items[1].status, .doing, "unticked, the agent is still on it")

        compiler.remove("Print the day", in: "Kyoto trip")
        XCTAssertEqual(compiler.shown(kyoto).items.map(\.title), ["Book the tea house"])
        compiler.remove("Print the day", in: "Kyoto trip", false)
        XCTAssertEqual(compiler.shown(kyoto).items.count, 2, "and put back")

        let again = ProjectsCompiler(drive: "d", folder: folder, defaults: defaults)
        XCTAssertEqual(again.marks, compiler.marks, "marks are kept on the phone")
    }

    func testSomethingTheBoardCalledDoneCanBeUntickedAndCleared() {
        let (folder, defaults) = scratch()
        let compiler = ProjectsCompiler(drive: "d", folder: folder, defaults: defaults)
        let project = Project(name: "P", folder: nil, state: .moving, progress: nil, summary: "", next: nil, items: [
            ProjectItem(title: "A", detail: nil, status: .done, due: nil, link: nil),
            ProjectItem(title: "B", detail: nil, status: .todo, due: nil, link: nil),
        ])
        compiler.tick("A", in: "P", done: false, was: .done)
        XCTAssertEqual(compiler.shown(project).items[0].status, .todo)
        compiler.tick("B", in: "P", done: true, was: .todo)
        compiler.clearDone(in: compiler.shown(project))
        XCTAssertEqual(compiler.shown(project).items.map(\.title), ["A"], "Clear takes what shows as done off the board")
    }

    func testMarksRideInTheNextBriefAndGoWhenTheBoardDropsTheirItem() async {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        compiler.tick("Book the tea house", in: "Kyoto trip", done: true, was: .waiting)
        compiler.remove("Water the ferns", in: "Garden")
        await compiler.compile(with: demo)
        let brief = demo.lastProjectsBrief ?? ""
        XCTAssertTrue(brief.hasPrefix(ProjectsBrief.text), "the brief comes first")
        XCTAssertTrue(brief.contains("Ticked done: “Book the tea house” (Kyoto trip)."), brief)
        XCTAssertTrue(brief.contains("Took off the board: “Water the ferns” (Garden)."), brief)
        XCTAssertNotNil(compiler.marks[ItemMark.key("Kyoto trip", "Book the tea house")], "the sample board still lists it, so the tick stays")
        XCTAssertNil(compiler.marks[ItemMark.key("Garden", "Water the ferns")], "a board without the item has heard, so the mark goes")
        XCTAssertEqual(compiler.board.flatMap { compiler.shown($0.projects[1]).items.first?.status }, .done)
    }

    func testTheBriefWithManyMarksStillFitsTheHost() {
        var marks: [String: ItemMark] = [:]
        for i in 0..<300 {
            let title = String(repeating: "a long title ", count: 8) + "\(i)"
            marks[ItemMark.key("A project with a long name \(i)", title)] = ItemMark(status: i % 2 == 0 ? .done : nil, removed: i % 2 == 1, at: Self.at.addingTimeInterval(Double(i)))
        }
        let brief = ProjectsBrief.withMarks(marks)
        XCTAssertLessThanOrEqual(brief.utf16.count, ProjectsBrief.limit)
        XCTAssertTrue(brief.contains("Ticked done: “a long title"), "the newest marks are told first")
        XCTAssertTrue(brief.contains(ProjectsBrief.text))
        XCTAssertEqual(ProjectsBrief.withMarks([:]), ProjectsBrief.text, "with no marks the brief is as it was")
    }

    func testTheBriefAsksForIconsAndColoursNotColourAlone() {
        XCTAssertTrue(ProjectsBrief.text.contains("never rests on colour alone"))
        XCTAssertTrue(ProjectsBrief.text.contains("legend in words"))
    }

    func testAMessageInTheProjectsConversationIsNoFailedCompile() async throws {
        let (folder, defaults) = scratch()
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let compiler = quick(ProjectsCompiler(drive: "d", folder: folder, defaults: defaults))
        await compiler.compile(with: demo)
        let board = try XCTUnwrap(compiler.board)
        try await demo.send("Use icons instead of dots", in: "cp1", target: nil, brief: nil)
        await compiler.catchUp(with: demo)
        XCTAssertEqual(compiler.phase, .idle, "an answer that is not a board is no news")
        XCTAssertEqual(compiler.board?.projects, board.projects)
        await compiler.catchUp(with: demo)
        XCTAssertEqual(compiler.phase, .idle)

        demo.projectsChatReply = DemoDriveClient.projectsReply.replacingOccurrences(of: "Two things wait on you; Kyoto is nearly placed\"", with: "Redrawn\"")
        try await demo.send("Redraw it", in: "cp1", target: nil, brief: nil)
        await compiler.catchUp(with: demo)
        XCTAssertEqual(compiler.board?.headline, "Redrawn", "a board in an answer is taken")
    }

    /// The sample drive's conversations live in memory, so its board and
    /// compile do too: each launch starts clean, never silenced by the last.
    func testTheSampleDriveStartsEachLaunchWithoutABoard() async {
        let demo = DemoDriveClient()
        demo.projectsDelay = 0
        let first = quick(DriveSession.compiler(for: DriveSession.demoAddress))
        await first.compile(with: demo)
        XCTAssertNotNil(first.board)
        let next = DriveSession.compiler(for: DriveSession.demoAddress)
        XCTAssertNil(next.board)
        XCTAssertNil(next.lastAttemptAt)
        XCTAssertNil(next.conversationId)
        XCTAssertTrue(next.needsCompile())
    }
}

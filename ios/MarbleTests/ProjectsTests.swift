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
}

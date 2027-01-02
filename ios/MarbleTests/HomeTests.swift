import XCTest
@testable import Marble

/// Home, its apps, and the rules the four pages move by.
@MainActor
final class HomeTests: XCTestCase {
    // MARK: the apps

    func testAnAppOpensWhereThePhoneDrawsIt() {
        let day = DayAnswer(day: nil, path: "Days/today", at: nil, zone: nil, writing: false)
        func door(_ path: String) -> DriveApp.Door { DriveApp(path: path, name: "x").door(day: day) }
        XCTAssertEqual(door("Agents"), .tab(.agents))
        XCTAssertEqual(door("Projects"), .tab(.projects))
        XCTAssertEqual(door("drive"), .tab(.drive))
        XCTAssertEqual(door("Chat"), .screen(.chats("Chat")))
        XCTAssertEqual(door("Days/today"), .screen(.today))
        XCTAssertEqual(door("Machines/Machines"), .screen(.document("Machines/Machines")))
        // Apps are kept in a folder of their own on some drives.
        XCTAssertEqual(door("Apps/Agents"), .tab(.agents))
        XCTAssertEqual(door("Apps/Chat"), .screen(.chats("Apps/Chat")))
        // A page of the person's own that shares a name is their page.
        XCTAssertEqual(door("Trips/Projects"), .screen(.document("Trips/Projects")))
    }

    func testTheChatPageIsNotASecondHome() {
        XCTAssertEqual(DriveApp(path: "Chat", name: "Home").label, "Chat")
        XCTAssertEqual(DriveApp(path: "Chat", name: "Ask").label, "Ask")
        XCTAssertEqual(DriveApp(path: "House/Plans", name: "Home").label, "Home")
    }

    func testAppsDecodeAsTheDriveSendsThem() throws {
        let json = #"[{"path":"Machines/Machines","name":"Machines","icon":"data:image/svg+xml,x"},{"path":"Board","name":"Board","glyph":"board","icon":null},{"path":"Notes/Ideas"}]"#
        let apps = try JSONDecoder().decode([DriveApp].self, from: Data(json.utf8))
        XCTAssertEqual(apps.map(\.label), ["Machines", "Board", "Ideas"])
        XCTAssertEqual(apps[1].symbol, "scribble")
        XCTAssertNil(apps[1].icon)
    }

    func testMarksAreDrawn() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("marks-\(UUID().uuidString)")
        let marks = AppMarks(folder: folder)
        let svg = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2032%2032'%3E%3Crect%20width='32'%20height='16'%20fill='%23ff0000'/%3E%3C/svg%3E"
        let png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        await marks.want([svg, png, "data:image/svg+xml,not-a-picture", "https://example.com/x.svg"])
        let drawn = try XCTUnwrap(marks.drawn[svg], "WebKit draws an SVG")
        XCTAssertEqual(drawn.cgImage?.width, AppMarks.side)
        XCTAssertEqual(Self.pixel(drawn, x: 0.5, y: 0.25), [255, 0, 0, 255], "the top half is red")
        XCTAssertEqual(Self.pixel(drawn, x: 0.5, y: 0.75)[3], 0, "and the rest is clear")
        XCTAssertNotNil(marks.drawn[png])
        XCTAssertEqual(marks.drawn.count, 2, "what is no picture, and what is not in the page, is left")
        // Kept: the next launch needs no drawing.
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path).count, 2)
    }

    private static func pixel(_ image: UIImage, x: CGFloat, y: CGFloat) -> [UInt8] {
        var out: [UInt8] = [0, 0, 0, 0]
        guard let source = image.cgImage else { return out }
        let w = CGFloat(source.width), h = CGFloat(source.height)
        let context = CGContext(data: &out, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        context?.draw(source, in: CGRect(x: -x * w, y: -(1 - y) * h, width: w, height: h))
        return out
    }

    // MARK: the chats

    func testChatsAreTheOnesBegunOnTheChatPage() {
        func talk(_ id: String, _ title: String, _ target: String, _ ago: TimeInterval) -> Conversation {
            Conversation(id: id, title: title, target: target, status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: Date(timeIntervalSince1970: 1_800_000_000 - ago))
        }
        let chats = Conversation.chats([
            talk("a", "Older", "Chat", 90), talk("b", "Newer", "Chat", 10), talk("c", "A page's agent", "Home/Groceries", 5),
            talk("d", "Kept alive · Chat · run1", "Chat", 1),
        ], on: "Chat")
        XCTAssertEqual(chats.map(\.id), ["b", "a"])
    }

    // MARK: the projects

    private func item(_ title: String, _ status: ItemStatus) -> ProjectItem {
        try! JSONDecoder().decode(ProjectItem.self, from: Data(#"{"title":"\#(title)","status":"\#(status.rawValue)"}"#.utf8))
    }

    func testWhatIsLeftComesWaitingFirst() throws {
        var project = try XCTUnwrap(ProjectsBoard.parse(DemoDriveClient.projectsReply, at: Date(), conversation: nil)?.projects.first { $0.name == "Kyoto trip" })
        project.items = [item("a", .done), item("b", .todo), item("c", .doing), item("d", .waiting), item("e", .todo)]
        XCTAssertEqual(ProjectOpened.left(project).map(\.title), ["d", "c", "b", "e"])
    }

    func testAPressInThePictureNamesAProject() throws {
        let board = try XCTUnwrap(ProjectsBoard.parse(DemoDriveClient.projectsReply, at: Date(), conversation: nil))
        XCTAssertEqual(board.project(answered: "project: Garden"), "Garden")
        XCTAssertNil(board.project(answered: "project:Nowhere"))
        XCTAssertNil(board.project(answered: "Garden"))
    }

    // MARK: the pages

    func testAPageIsTheNearestOne() {
        func at(_ x: CGFloat) -> Int { Paging.nearest(offset: x, width: 400, count: 4) }
        XCTAssertEqual([at(0), at(199), at(201), at(800), at(1200)], [0, 0, 1, 2, 3])
        XCTAssertEqual([at(-50), at(5000)], [0, 3], "nothing lies past the ends")
        XCTAssertEqual(Paging.nearest(offset: 10, width: 0, count: 4), 0)
    }

    func testPagesMoveOnlyFromTheirFirstScreens() {
        XCTAssertTrue(Paging.swipes(path: []))
        XCTAssertFalse(Paging.swipes(path: [.folder("Home")]))
        XCTAssertFalse(Paging.swipes(path: [.conversation("c1")]))
        XCTAssertTrue(Paging.showsBar(path: []))
        XCTAssertTrue(Paging.showsBar(path: [.project("Garden")]))
        XCTAssertFalse(Paging.showsBar(path: [.project("Garden"), .conversation("c1")]))
    }

    /// The foot of a page goes to the bar or to the keyboard, never to both.
    func testAPageEndsAboveTheBarOrTheKeyboard() {
        XCTAssertEqual(Paging.foot(bar: 83, keyboard: 0, safe: 34), 49)
        XCTAssertEqual(Paging.foot(bar: 0, keyboard: 0, safe: 34), 0)
        XCTAssertEqual(Paging.foot(bar: 0, keyboard: 335, safe: 34), 301)
        XCTAssertEqual(Paging.foot(bar: 83, keyboard: 335, safe: 34), 301)
    }

    func testThePagesAreInOrder() {
        XCTAssertEqual(RootTab.allCases.map(\.title), ["Home", "Drive", "Agents", "Projects"])
    }
}

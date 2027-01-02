import XCTest

/// The four pages by hand: what Home holds and opens, and the swipe between
/// Home, Drive, Agents and Projects, on the sample drive.
final class HomeFlowUITests: XCTestCase {
    var app: XCUIApplication!
    private var missed = false

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(_ screen: String? = nil, bar: Bool = true) {
        app.launchArguments = ["-MarbleDemo", "YES", "-agents.density", "grid"] + (screen.map { ["-MarbleScreen", $0] } ?? [])
        app.launch()
        if bar { XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 20)) }
        // The pages to the sides are drawn a moment after the first.
        sleep(3)
    }

    /// The page in front: its bar is there, the others' are not, and its tab is
    /// the one picked.
    private func assertFront(_ name: String, _ why: String, line: UInt = #line) {
        XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5), "\(why): \(name) is in front", line: line)
        let bar = app.navigationBars[name]
        // A machine in the cloud can take seconds over one look.
        let end = Date().addingTimeInterval(15)
        var x = bar.frame.minX
        while abs(x) >= 1, Date() < end { usleep(300_000); x = bar.frame.minX }
        XCTAssertLessThan(abs(x), 1, "\(why): \(name) has come to rest", line: line)
        XCTAssertTrue(app.tabBars.buttons[name].isSelected, "\(why): its tab is picked", line: line)
        for other in ["Home", "Drive", "Agents", "Projects"] where other != name {
            XCTAssertFalse(app.navigationBars[other].exists, "\(why): \(other) is out of the way", line: line)
        }
    }

    /// A drag at a height on the screen, from one side to the other.
    private func drag(from: CGFloat, to: CGFloat, y: CGFloat = 0.5, toY: CGFloat? = nil) {
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: CGVector(dx: from, dy: y))
            .press(forDuration: 0.02, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: to, dy: toY ?? y)), withVelocity: .fast, thenHoldForDuration: 0)
    }

    private func forward() { drag(from: 0.85, to: 0.15) }
    private func back() { drag(from: 0.15, to: 0.85) }

    /// A swipe that should bring a page to the front. A busy machine can miss
    /// one whole, and then nothing has moved: once in a test it is made again.
    private func turn(to name: String, _ why: String, line: UInt = #line, by swipe: () -> Void) {
        swipe()
        if !app.navigationBars[name].waitForExistence(timeout: 5), !missed {
            missed = true
            swipe()
        }
        assertFront(name, why, line: line)
    }

    // MARK: the pages

    func testItOpensOnHomeAndTheTabsAreInOrder() {
        launch()
        assertFront("Home", "at launch")
        let edges = ["Home", "Drive", "Agents", "Projects"].map { app.tabBars.buttons[$0].frame.minX }
        XCTAssertEqual(edges, edges.sorted())
        XCTAssertEqual(app.tabBars.buttons.count, 4)
    }

    func testASwipeMovesThroughThePagesAndBack() {
        launch()
        back()
        assertFront("Home", "nothing lies before Home")
        turn(to: "Drive", "one swipe on", by: forward)
        turn(to: "Agents", "two swipes on", by: forward)
        turn(to: "Projects", "three swipes on", by: forward)
        forward()
        assertFront("Projects", "nothing lies after Projects")
        turn(to: "Agents", "one swipe back", by: back)
        turn(to: "Drive", "two swipes back", by: back)
        turn(to: "Home", "three swipes back", by: back)
    }

    func testAShortDragComesBack() {
        launch()
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)), withVelocity: .slow, thenHoldForDuration: 0.4)
        assertFront("Home", "a fifth of the way and let go")
    }

    func testATabGoesStraightToItsPage() {
        launch()
        for name in ["Projects", "Drive", "Agents", "Home"] {
            app.tabBars.buttons[name].tap()
            assertFront(name, "its tab pressed")
        }
        // And a swipe goes on from where the tab went.
        app.tabBars.buttons["Agents"].tap()
        turn(to: "Drive", "a swipe after a tab", by: back)
    }

    func testScrollingDownNeverTurnsThePage() {
        launch()
        drag(from: 0.5, to: 0.5, y: 0.75, toY: 0.3)
        assertFront("Home", "scrolled")
        drag(from: 0.55, to: 0.4, y: 0.75, toY: 0.3)
        assertFront("Home", "scrolled a little aslant")
        turn(to: "Drive", "and a swipe still turns it", by: forward)
    }

    func testInsideSomethingASwipeIsTheWayBack() {
        launch("folder:Home")
        XCTAssertTrue(app.navigationBars["Home"].waitForExistence(timeout: 5), "the folder called Home is open")
        XCTAssertTrue(app.tabBars.buttons["Drive"].isSelected)
        // Under the last row: a drag along a row that nothing scrolls is a
        // press on it, as in any iPhone list.
        drag(from: 0.85, to: 0.15, y: 0.78)
        sleep(1)
        XCTAssertTrue(app.tabBars.buttons["Drive"].isSelected, "a swipe on leaves the folder where it is")
        XCTAssertTrue(app.navigationBars["Home"].exists)
        turn(to: "Drive", "a swipe back closes the folder, and stops at Drive") { drag(from: 0.01, to: 0.8) }
        turn(to: "Home", "and only the next one turns the page", by: back)
    }

    /// The pages sit in controllers of their own, which the keyboard does not
    /// lift by itself. What you write in stays in sight above it.
    private func assertWritable(_ field: XCUIElement, _ why: String, line: UInt = #line) {
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 20), "\(why): the keyboard is up", line: line)
        sleep(1)
        XCTAssertTrue(field.exists, "\(why): there is a field", line: line)
        XCTAssertLessThanOrEqual(field.frame.maxY, keyboard.frame.minY, "\(why): the field is above the keyboard", line: line)
        XCTAssertGreaterThan(field.frame.minY, 60, "\(why): and on the screen", line: line)
    }

    private func written(_ hint: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == %@", hint)).firstMatch
    }

    func testTheKeyboardNeverCoversAReply() {
        launch("chat:c1", bar: false)
        let capsule = app.descendants(matching: .any)["reply-capsule"]
        XCTAssertTrue(capsule.waitForExistence(timeout: 5))
        capsule.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        assertWritable(written("Reply"), "a reply")
    }

    func testTheKeyboardNeverCoversANewChat() {
        launch("chats", bar: false)
        app.staticTexts["Ask anything"].firstMatch.tap()
        assertWritable(written("Ask anything"), "a new chat")
    }

    /// A row low enough that the keyboard would stand on it, in the app's own
    /// drawing of a page and then in the page itself.
    func testTheKeyboardNeverCoversAPagesField() {
        launch("doc:Groceries", bar: false)
        let salt = NSPredicate(format: "value == 'Flaky salt'")
        let row = app.textFields.matching(salt).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10), "the list's rows can be written in")
        row.tap()
        assertWritable(row, "a page's field")

        app.terminate()
        launch("web:Groceries", bar: false)
        let web = app.webViews.textViews.matching(salt).firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 10), "and so can the page's own")
        web.tap()
        assertWritable(web, "the page's own field")
    }

    func testTheRecentShelfScrollsByItself() {
        launch("drive")
        let shelf = app.staticTexts["Recent"].firstMatch
        for _ in 0..<4 where !shelf.isHittable { drag(from: 0.5, to: 0.5, y: 0.7, toY: 0.45) }
        XCTAssertTrue(shelf.isHittable)
        let y = (shelf.frame.maxY + 70) / app.windows.firstMatch.frame.height
        drag(from: 0.8, to: 0.3, y: y)
        assertFront("Drive", "the shelf took the swipe")
    }

    // MARK: Home

    func testHomeHasTheDayTheAppsAndTheProjects() {
        launch()
        XCTAssertTrue(app.staticTexts["Waiting for your answer"].exists, "a question waiting is said")
        XCTAssertTrue(app.buttons["waiting-c2"].exists)
        for name in ["Chat", "Agents", "My day", "Projects", "Library", "Notebook", "Garden", "Groceries", "Bike hire"] {
            XCTAssertTrue(app.buttons["app-\(name)"].waitForExistence(timeout: 5), "\(name) is on Home")
        }
        XCTAssertTrue(app.buttons["home-projects"].exists)
        let garden = app.webViews.buttons["Garden"].firstMatch
        XCTAssertTrue(garden.waitForExistence(timeout: 20), "the projects' picture is drawn")
        for _ in 0..<5 where !garden.isHittable || garden.frame.maxY > app.tabBars.firstMatch.frame.minY { drag(from: 0.05, to: 0.05, y: 0.7, toY: 0.35) }
        garden.tap()
        XCTAssertTrue(app.staticTexts["Next"].waitForExistence(timeout: 5), "a press in it opens that project")
        XCTAssertTrue(app.tabBars.buttons["Home"].isSelected, "on Home")
    }

    func testASwipeOnThePictureTurnsThePage() {
        launch("home:projects")
        XCTAssertTrue(app.webViews.buttons["Garden"].firstMatch.waitForExistence(timeout: 20))
        sleep(3)
        let y = app.webViews.firstMatch.frame.midY / app.windows.firstMatch.frame.height
        drag(from: 0.85, to: 0.15, y: min(0.75, max(0.25, y)))
        assertFront("Drive", "a swipe that starts on the picture")
    }

    func testEveryAppOpens() {
        launch()
        func press(_ name: String) {
            app.tabBars.buttons["Home"].tap()
            let button = app.buttons["app-\(name)"]
            XCTAssertTrue(button.waitForExistence(timeout: 5))
            for _ in 0..<4 where !button.isHittable || button.frame.maxY > app.tabBars.firstMatch.frame.minY { drag(from: 0.05, to: 0.05, y: 0.7, toY: 0.5) }
            button.tap()
        }
        func close() {
            app.navigationBars.buttons.firstMatch.tap()
            assertFront("Home", "closed")
        }
        press("Agents")
        assertFront("Agents", "its app pressed")
        press("Projects")
        assertFront("Projects", "its app pressed")
        press("Chat")
        XCTAssertTrue(app.navigationBars["Chat"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["What changed in the drive this week"].exists, "the chats are listed")
        XCTAssertFalse(app.staticTexts["Plan the slow day in Kyoto"].exists, "and only the chats")
        XCTAssertFalse(app.tabBars.firstMatch.isHittable, "a chat's list has its own bar at the foot")
        app.buttons["Ask anything"].tap()
        XCTAssertTrue(app.navigationBars["New chat"].waitForExistence(timeout: 5))
        app.buttons["Cancel"].tap()
        XCTAssertTrue(app.navigationBars["Chat"].waitForExistence(timeout: 5))
        close()
        press("My day")
        XCTAssertTrue(app.buttons["Open the whole page"].waitForExistence(timeout: 5))
        close()
        press("Garden")
        XCTAssertTrue(app.buttons["Ask about this page"].waitForExistence(timeout: 15), "a page opens as a page")
        close()
    }

    // MARK: Projects

    func testProjectsOpensEachProjectToItsWork() {
        launch("projects")
        XCTAssertTrue(app.buttons["project-Kyoto trip"].waitForExistence(timeout: 20))
        XCTAssertFalse(app.webViews.firstMatch.exists, "the picture is on Home")
        let tick = app.buttons["tick-Book the tea house"].firstMatch
        for _ in 0..<5 where !tick.isHittable || tick.frame.maxY > app.tabBars.firstMatch.frame.minY { drag(from: 0.02, to: 0.02, y: 0.7, toY: 0.4) }
        XCTAssertEqual(tick.label, "Mark done")
        tick.tap()
        let ticked = NSPredicate { _, _ in tick.exists && tick.label == "Mark not done" }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: ticked, object: nil)], timeout: 5), .completed, "it ticks, and stays to be unticked")
        app.buttons["item-Slow the tenth down"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Open the conversation"].firstMatch.waitForExistence(timeout: 5), "an item opens in place")
        assertFront("Projects", "all without leaving the page")
    }
}

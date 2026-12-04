import XCTest

/// The tab bar, the top of the tabs, and the Projects tab on the sample
/// drive.
final class ProjectsFlowUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(_ arguments: [String]) {
        app.launchArguments = ["-MarbleDemo", "YES"] + arguments
        app.launch()
    }

    // MARK: the tab bar

    func testTheTabBarHoldsDriveAgentsAndProjects() {
        launch(["-MarbleScreen", "agents", "-agents.density", "grid"])
        let bar = app.tabBars.firstMatch
        XCTAssertTrue(bar.waitForExistence(timeout: 10))
        XCTAssertTrue(bar.buttons["Drive"].exists)
        XCTAssertTrue(bar.buttons["Agents"].exists)
        XCTAssertTrue(bar.buttons["Projects"].exists)
        XCTAssertFalse(bar.buttons["Search"].exists, "Search is gone")
    }

    func testTheTabBarStaysWhenAgentsScrolls() {
        launch(["-MarbleScreen", "agents", "-agents.density", "grid"])
        XCTAssertTrue(app.staticTexts["Plan the slow day in Kyoto"].firstMatch.waitForExistence(timeout: 10))
        for _ in 0..<3 { app.swipeUp() }
        sleep(1)
        let bar = app.tabBars.firstMatch
        XCTAssertTrue(bar.buttons["Drive"].isHittable, "the bar keeps every tab after a scroll")
        XCTAssertTrue(bar.buttons["Projects"].isHittable, "the bar keeps every tab after a scroll")
    }

    // MARK: the top

    func testAGridHeadingScrollsAwayUnderTheBar() {
        launch(["-MarbleScreen", "agents", "-agents.density", "grid"])
        let heading = app.staticTexts["Needs you"].firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 10))
        let window = app.windows.firstMatch
        let from = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.75))
        let to = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        from.press(forDuration: 0.1, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.5)
        let bar = app.navigationBars.firstMatch
        XCTAssertLessThan(heading.frame.minY, bar.frame.maxY - 4, "the heading goes under the bar, not pinned at its foot")
    }

    // MARK: Projects

    func testProjectsOpensOneProjectThenOneItemThenItsPage() {
        launch(["-MarbleScreen", "projects"])
        let project = app.buttons["project-Kyoto trip"].firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 20), "the sample board comes back")
        project.tap()
        XCTAssertTrue(app.staticTexts["Next"].waitForExistence(timeout: 5), "the project opens on what is next")
        let item = app.buttons["item-Book the tea house"].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        item.tap()
        let open = app.buttons["Open Kyoto in April"].firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 5), "the item opens in place to where it leads")
        XCTAssertTrue(app.staticTexts["Two near Nanzen-ji fit the afternoon; one closes at four, so book the other for half past two."].exists, "and to what it involves")
        open.tap()
        XCTAssertTrue(app.descendants(matching: .any)["Kyoto in April"].firstMatch.waitForExistence(timeout: 10), "its page opens")
    }

    func testAnItemTicksAndComesOffTheBoardAndBack() {
        launch(["-MarbleScreen", "projects"])
        let project = app.buttons["project-Kyoto trip"].firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 20), "the sample board comes back")
        project.tap()
        let tick = app.buttons["tick-Print the day"].firstMatch
        XCTAssertTrue(tick.waitForExistence(timeout: 5))
        tick.tap()
        XCTAssertTrue(app.buttons["Show 2 done"].waitForExistence(timeout: 5), "a ticked item goes to Done")
        let item = app.buttons["item-Book the tea house"].firstMatch
        item.swipeLeft()
        let remove = app.buttons["Remove"].firstMatch
        XCTAssertTrue(remove.waitForExistence(timeout: 5), "a swipe offers to take it off")
        remove.tap()
        let undo = app.buttons["Undo"].firstMatch
        XCTAssertTrue(undo.waitForExistence(timeout: 5), "and taking it off can be undone")
        XCTAssertFalse(app.buttons["item-Book the tea house"].exists)
        undo.tap()
        XCTAssertTrue(app.buttons["item-Book the tea house"].waitForExistence(timeout: 5), "it is back")
    }

    func testAnItemOpensToAskAnAgent() {
        launch(["-MarbleScreen", "projects"])
        let project = app.buttons["project-Kyoto trip"].firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 20))
        project.tap()
        let item = app.buttons["item-Print the day"].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 5))
        item.tap()
        let ask = app.buttons["Ask an agent"].firstMatch
        XCTAssertTrue(ask.waitForExistence(timeout: 5), "an item opens to what can be done with it")
        ask.tap()
        XCTAssertTrue(app.navigationBars["New conversation"].waitForExistence(timeout: 5), "the composer opens on a draft about it")
    }

    func testAPressOnThePictureOpensAProject() {
        launch(["-MarbleScreen", "projects"])
        let garden = app.webViews.buttons["Garden"].firstMatch
        XCTAssertTrue(garden.waitForExistence(timeout: 20), "the picture is drawn")
        garden.tap()
        XCTAssertTrue(app.staticTexts["Order the seeds for spring"].waitForExistence(timeout: 5), "the Garden project opens")
    }
}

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
}

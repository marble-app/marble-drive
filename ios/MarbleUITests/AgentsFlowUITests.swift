import XCTest

/// The Agents tab and a conversation on the sample drive, driven as a thumb
/// would: open a tile, swipe the reply capsule, open the composer, go back.
final class AgentsFlowUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", "agents", "-agents.density", "grid"]
        app.launch()
    }

    private func title(_ text: String) -> XCUIElement { app.navigationBars.staticTexts[text] }

    private func swipeCapsule(left: Bool) {
        let capsule = app.descendants(matching: .any)["reply-capsule"]
        XCTAssertTrue(capsule.waitForExistence(timeout: 5), "the reply capsule")
        let from = capsule.coordinate(withNormalizedOffset: CGVector(dx: left ? 0.85 : 0.15, dy: 0.5))
        let to = capsule.coordinate(withNormalizedOffset: CGVector(dx: left ? 0.1 : 0.9, dy: 0.5))
        from.press(forDuration: 0.05, thenDragTo: to)
    }

    func testStepThroughTodayFromTheCapsule() {
        // Ready to read: Pull quotes, then What changed. Opening the first marks it read.
        let tile = app.staticTexts["Pull quotes from chapter two"].firstMatch
        XCTAssertTrue(tile.waitForExistence(timeout: 10))
        tile.tap()
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 5))
        sleep(2) // the read lands and the tab re-sorts underneath

        swipeCapsule(left: true)
        XCTAssertTrue(title("What changed in the drive this week").waitForExistence(timeout: 5), "left steps to the next agent in the order you saw")

        swipeCapsule(left: false)
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 5), "right steps back")

        swipeCapsule(left: false)
        XCTAssertTrue(title("Plan the slow day in Kyoto").waitForExistence(timeout: 5), "and back again, into Working")

        // A running agent's capsule offers Stop.
        XCTAssertTrue(app.buttons["Stop"].waitForExistence(timeout: 5))

        // Tapping the capsule opens the composer with the keyboard.
        let capsule = app.descendants(matching: .any)["reply-capsule"]
        capsule.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "the composer opens focused")
        XCTAssertFalse(capsule.exists, "the capsule gives way to the composer")
    }

    func testBackLandsOnTheAgentStepped() {
        let tile = app.staticTexts["Plan the slow day in Kyoto"].firstMatch
        XCTAssertTrue(tile.waitForExistence(timeout: 10))
        tile.tap()
        XCTAssertTrue(title("Plan the slow day in Kyoto").waitForExistence(timeout: 5))
        swipeCapsule(left: true)
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 5))
        swipeCapsule(left: true)
        XCTAssertTrue(title("What changed in the drive this week").waitForExistence(timeout: 5))
        app.navigationBars.buttons.firstMatch.tap()
        let stepped = app.staticTexts["What changed in the drive this week"].firstMatch
        XCTAssertTrue(stepped.waitForExistence(timeout: 5))
        XCTAssertTrue(stepped.isHittable, "the tab shows the agent you stepped to")
    }

    /// Only the capsule takes a sideways swipe: elsewhere it still goes back.
    func testASwipeElsewhereStillGoesBack() {
        let tile = app.staticTexts["Pull quotes from chapter two"].firstMatch
        XCTAssertTrue(tile.waitForExistence(timeout: 10))
        tile.tap()
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 5))
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.45))
            .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.45)))
        XCTAssertTrue(app.navigationBars["Agents"].waitForExistence(timeout: 5), "a swipe on the conversation goes back")
    }

    /// A conversation opens on its newest widget, whole, between the bar and
    /// the capsule: short ones (the widget still loading as it opens) and long.
    func testAConversationOpensOnItsWidget() {
        for chat in ["chat:c1", "chat:c3"] {
            app.terminate()
            app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", chat]
            app.launch()
            let capsule = app.descendants(matching: .any)["reply-capsule"]
            XCTAssertTrue(capsule.waitForExistence(timeout: 10), chat)
            sleep(4) // the widget loads and measures itself
            let hero = app.webViews.allElementsBoundByIndex.last
            XCTAssertNotNil(hero, chat)
            guard let hero else { continue }
            let bar = app.navigationBars.firstMatch.frame
            XCTAssertGreaterThan(hero.frame.height, 100, "\(chat): the widget has drawn")
            XCTAssertGreaterThanOrEqual(hero.frame.minY, bar.maxY - 1, "\(chat): the widget's top is below the bar")
            XCTAssertLessThanOrEqual(hero.frame.maxY, capsule.frame.minY + 1, "\(chat): the widget's foot is above the capsule")
        }
    }

    func testListAndOneOpenTheirAgents() {
        for density in ["list", "one"] {
            app.terminate()
            app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", "agents", "-agents.density", density]
            app.launch()
            let row = app.staticTexts["Plan the slow day in Kyoto"].firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 10), density)
            row.tap()
            XCTAssertTrue(title("Plan the slow day in Kyoto").waitForExistence(timeout: 5), density)
        }
    }
}

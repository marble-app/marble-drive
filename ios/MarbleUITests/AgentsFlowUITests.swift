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

    private func relaunch(_ arguments: [String]) {
        app.terminate()
        app.launchArguments = ["-MarbleDemo", "YES"] + arguments
        app.launch()
    }

    private func open(_ tile: String) {
        let element = app.staticTexts[tile].firstMatch
        XCTAssertTrue(element.waitForExistence(timeout: 10), tile)
        element.tap()
        XCTAssertTrue(title(tile).waitForExistence(timeout: 5), tile)
    }

    private var capsule: XCUIElement { app.descendants(matching: .any)["reply-capsule"] }

    /// Another view, from the menu in the bar (a pop-up button, or a button).
    private func choose(_ next: String, from now: String) {
        let menu = app.descendants(matching: .any)["View: \(now)"].firstMatch
        XCTAssertTrue(menu.waitForExistence(timeout: 5), "the View menu")
        menu.tap()
        let item = app.buttons[next].firstMatch
        XCTAssertTrue(item.waitForExistence(timeout: 3), next)
        item.tap()
    }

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

    /// A swipe across a row turns the app's page, as it does anywhere else on
    /// it, and archives nothing. Archive is in the row's menu.
    func testASwipeOnARowTurnsThePageAndArchiveIsInItsMenu() {
        relaunch(["-MarbleScreen", "agents", "-agents.density", "list"])
        let row = app.staticTexts["What changed in the drive this week"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        sleep(2)
        let origin = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
        let width = app.windows.firstMatch.frame.width
        origin.withOffset(CGVector(dx: width - 40, dy: row.frame.midY))
            .press(forDuration: 0.02, thenDragTo: origin.withOffset(CGVector(dx: 40, dy: row.frame.midY)), withVelocity: .fast, thenHoldForDuration: 0)
        XCTAssertTrue(app.navigationBars["Projects"].waitForExistence(timeout: 5), "the next page")
        app.tabBars.buttons["Agents"].tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5), "the row is still there")
        row.press(forDuration: 1)
        XCTAssertTrue(app.buttons["Archive"].waitForExistence(timeout: 5), "Archive waits to be pressed")
    }

    /// Stepped away from an agent, a link to it (as a notice's tap is) brings it back.
    func testALinkToTheFirstAgentBringsItBackAfterStepping() {
        open("Plan the slow day in Kyoto")
        swipeCapsule(left: true)
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 5))
        app.open(URL(string: "marble://chat/c1")!)
        XCTAssertTrue(title("Plan the slow day in Kyoto").waitForExistence(timeout: 5), "the link shows the agent it names")
    }

    /// The composer opened and left empty folds back once the keyboard goes.
    func testTheComposerFoldsWhenTheKeyboardGoes() {
        open("Pull quotes from chapter two")
        XCTAssertTrue(capsule.waitForExistence(timeout: 5))
        capsule.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "the composer opens focused")
        let window = app.windows.firstMatch
        window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
            .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97)))
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5), "the keyboard went with the drag")
        XCTAssertTrue(capsule.waitForExistence(timeout: 3), "nothing written: the composer folds back to its capsule")
    }

    /// Choosing a model is not putting the composer away.
    func testTheModelMenuKeepsTheComposerOpen() {
        open("Pull quotes from chapter two")
        XCTAssertTrue(capsule.waitForExistence(timeout: 5))
        capsule.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        let models = app.descendants(matching: .any)["Model and effort"].firstMatch
        XCTAssertTrue(models.waitForExistence(timeout: 5), "the model menu")
        models.tap()
        sleep(1)
        XCTAssertTrue(models.exists, "the composer stays while its menu is open")
        XCTAssertFalse(capsule.exists, "not folded to the capsule")
    }

    /// Another view chosen from the menu opens where you were, not at the top.
    func testAViewChosenFromTheMenuKeepsYourPlace() {
        // Not with -agents.density: a launch argument holds the setting, and
        // the menu could not change it.
        relaunch(["-MarbleScreen", "agents"])
        let menu = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'View: '")).firstMatch
        XCTAssertTrue(menu.waitForExistence(timeout: 10), "the View menu")
        let now = String(menu.label.dropFirst("View: ".count))
        if now != "Grid" { choose("Grid", from: now) }
        sleep(1)
        let first = app.staticTexts["Tidy the grocery list"].firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 10))
        app.swipeUp()
        app.swipeUp()
        sleep(1)
        XCTAssertFalse(first.exists && first.isHittable, "the first agent has scrolled away")
        choose("One at a time", from: "Grid")
        sleep(2)
        XCTAssertTrue(app.descendants(matching: .any)["View: One at a time"].exists, "one at a time")
        XCTAssertFalse(first.exists && first.isHittable, "one at a time opens where the grid was")
    }

    /// Opened on its own (from a notice), a conversation steps in the order
    /// the tab had when it opened, though reading it re-sorts the tab.
    func testAConversationOpenedOnItsOwnStepsInTheOrderItOpenedIn() {
        relaunch(["-MarbleScreen", "chat:c3"])
        XCTAssertTrue(title("Pull quotes from chapter two").waitForExistence(timeout: 10))
        sleep(2) // the read lands and the order re-sorts underneath
        swipeCapsule(left: true)
        XCTAssertTrue(title("What changed in the drive this week").waitForExistence(timeout: 5))
    }

    /// A widget taller than the screen opens at its top, under the bar.
    func testATallWidgetOpensAtItsTop() {
        relaunch(["-MarbleScreen", "chat:c7"])
        XCTAssertTrue(capsule.waitForExistence(timeout: 10))
        sleep(4) // the widget loads and measures itself
        guard let hero = app.webViews.allElementsBoundByIndex.last else { return XCTFail("no widget") }
        let bar = app.navigationBars.firstMatch.frame
        XCTAssertGreaterThan(hero.frame.height, capsule.frame.minY - bar.maxY, "the widget is taller than the screen")
        XCTAssertGreaterThanOrEqual(hero.frame.minY, bar.maxY - 1, "its top is not under the bar")
        XCTAssertLessThan(hero.frame.minY, bar.maxY + 80, "it opens at its top")
    }
}

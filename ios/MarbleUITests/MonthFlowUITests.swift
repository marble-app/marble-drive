import XCTest

/// A page's month by hand, on the lab's Studio Diary: swipe to the next month
/// and back, choose a day, open what is on it, and put the sheet away.
final class MonthFlowUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        // The Simulator can read this checkout.
        let page = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "lab/cases/Studio Diary.html")
        app = XCUIApplication()
        app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", "case:Studio%20Diary",
                               // As on a phone that has not asked this page for a day's rest before.
                               "-month-more:Lab/Studio Diary", "NO"]
        app.launchEnvironment["MARBLE_LAB_PAGE"] = try String(contentsOf: page, encoding: .utf8)
        app.launch()
    }

    // The page itself is behind the screen and a test sees it too, so what is
    // looked for is what the app drew, by its name.
    private func wait(_ element: XCUIElement, _ words: String, _ timeout: TimeInterval) -> Bool {
        XCTWaiter().wait(for: [expectation(for: NSPredicate(format: "exists == true AND label CONTAINS %@", words), evaluatedWith: element)], timeout: timeout) == .completed
    }
    private func month(_ name: String, _ timeout: TimeInterval = 8) -> Bool { wait(app.staticTexts["month-name"].firstMatch, name, timeout) }
    private func thing(_ name: String) -> XCUIElement { app.buttons.matching(identifier: "month-thing").matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch }
    private var rest: XCUIElement { app.buttons["month-rest"].firstMatch }
    private func day(_ name: String) -> XCUIElement { app.buttons[name].firstMatch }
    private var booking: XCUIElement { app.navigationBars["Booking"] }

    /// A thumb's swipe across the grid, starting on a day.
    private func swipe(from name: String, by dx: CGFloat, _ dy: CGFloat = 0) {
        let start = day(name).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        start.press(forDuration: 0.03, thenDragTo: start.withOffset(CGVector(dx: dx, dy: dy)))
    }

    func testAMonthIsSwipedAndItsDaysOpen() {
        XCTAssertTrue(month("March 2027", 25), "the page opens on its month")
        XCTAssertTrue(day("Thursday, March 11").isSelected, "today is chosen")

        swipe(from: "Thursday, March 18", by: -240)
        XCTAssertTrue(month("April 2027"), "a swipe left is the next month")
        swipe(from: "Wednesday, April 14", by: 240)
        XCTAssertTrue(month("March 2027"), "and a swipe right is the one before")

        day("Tuesday, March 9").tap()
        XCTAssertTrue(thing("Throwing for beginners").waitForExistence(timeout: 4), "the chosen day's things are listed")
        thing("Throwing for beginners").tap()
        XCTAssertTrue(booking.waitForExistence(timeout: 6), "a press opens it in a sheet")
        app.navigationBars.buttons["Close"].firstMatch.tap()
        XCTAssertTrue(booking.waitForNonExistence(timeout: 6), "which closes")

        day("Thursday, March 11").tap()
        XCTAssertTrue(rest.waitForExistence(timeout: 4))
        rest.tap()
        XCTAssertTrue(thing("Members’ supper").waitForExistence(timeout: 6), "what the page hid is listed with the rest")
        XCTAssertTrue(rest.waitForNonExistence(timeout: 3))

        app.buttons["Add to this day"].firstMatch.tap()
        if !booking.waitForExistence(timeout: 6) { XCTFail("a new one starts where the page starts one\n\(app.debugDescription)") }
        app.navigationBars.buttons["Close"].firstMatch.tap()
        XCTAssertTrue(booking.waitForNonExistence(timeout: 6))

        // Reading down the page from a day scrolls it, and turns nothing.
        let top = day("Thursday, March 11").frame.minY
        swipe(from: "Thursday, March 25", by: 10, -260)
        XCTAssertLessThan(day("Thursday, March 11").frame.minY, top - 20, "a drag up from the grid scrolls the page")
        XCTAssertTrue(month("March 2027", 2))

        thing("Members’ supper").tap()
        XCTAssertTrue(booking.waitForExistence(timeout: 6), "one from behind the page's list opens too")
        // Put away with a thumb, it is closed on the page as well.
        booking.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)))
        XCTAssertTrue(booking.waitForNonExistence(timeout: 6))
        sleep(1)
        XCTAssertFalse(booking.exists, "and does not come back")
    }
}

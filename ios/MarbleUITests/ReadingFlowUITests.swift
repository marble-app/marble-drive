import XCTest

/// Reading by hand on the sample drive: from the front of Drive to the
/// Library, into a book, its bars up and away, a page turned, and back.
final class ReadingFlowUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(_ screen: String) {
        app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", screen]
        app.launch()
    }

    private var close: XCUIElement { app.buttons["reading-close"].firstMatch }
    private func tap(x: CGFloat, y: CGFloat = 0.5) { app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap() }

    private func openWalden() {
        let book = app.buttons["book-Walden"].firstMatch
        XCTAssertTrue(book.waitForExistence(timeout: 20), "the Library shows its books")
        book.tap()
        sleep(4)
    }

    func testFromDriveToABookAndBack() {
        launch("drive")
        let library = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Library'")).firstMatch
        XCTAssertTrue(library.waitForExistence(timeout: 20), "Drive leads to the Library")
        library.tap()
        openWalden()
        XCTAssertFalse(close.exists, "a book opens with nothing on it")
        XCTAssertFalse(app.tabBars.firstMatch.isHittable, "and covers the tabs")

        tap(x: 0.5)
        XCTAssertTrue(close.waitForExistence(timeout: 5), "a tap in the middle brings the bars")
        tap(x: 0.95)
        XCTAssertTrue(close.waitForNonExistence(timeout: 5), "turning a page puts them away")
        tap(x: 0.5)
        XCTAssertTrue(close.waitForExistence(timeout: 5))
        close.tap()
        XCTAssertTrue(app.buttons["continue"].firstMatch.waitForExistence(timeout: 8), "the Library offers the book again")

        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["continue"].firstMatch.waitForExistence(timeout: 8), "and so does the front of Drive")
        app.buttons["continue"].firstMatch.tap()
        sleep(3)
        tap(x: 0.5)
        XCTAssertTrue(close.waitForExistence(timeout: 5), "one tap from Drive opens it")
    }

    func testABooksWebPageAndBackToTheBook() {
        launch("reading:chrome")
        let web = app.buttons["reading-web"].firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 20))
        web.tap()
        let native = app.buttons["Show the app"].firstMatch
        XCTAssertTrue(native.waitForExistence(timeout: 12), "the book closes on its web page")
        native.tap()
        XCTAssertTrue(close.waitForExistence(timeout: 12), "and opens again from it")
    }

    func testABookFromItsFolderOpensOverTheList() {
        launch("folder:Reading/Books")
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Walden'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        sleep(4)
        tap(x: 0.5)
        XCTAssertTrue(close.waitForExistence(timeout: 6))
        close.tap()
        XCTAssertTrue(row.waitForExistence(timeout: 6), "closing it leaves the folder")
    }

    func testWantToReadTakesABook() {
        launch("reading:library")
        let add = app.buttons["want-add"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 20))
        for _ in 0..<4 where !add.isHittable { app.swipeUp() }
        add.tap()
        let title = app.textFields["Title"].firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 5))
        title.tap()
        title.typeText("Emma")
        app.buttons["Add"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Emma"].firstMatch.waitForExistence(timeout: 5))
    }
}

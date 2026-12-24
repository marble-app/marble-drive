import XCTest

/// The deck by hand, on the sample drive's Method check: swipe a card right,
/// press a round button, come back with Back, and reach a sprint's end.
final class DeckFlowUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-MarbleDemo", "YES", "-MarbleScreen", "doc:Rating%20Deck", "-MarbleDeck", "open"]
        app.launch()
    }

    private var card: XCUIElement { app.descendants(matching: .any)["deck-card"].firstMatch }
    private var progress: XCUIElement { app.descendants(matching: .any)["deck-progress"].firstMatch }

    /// The card in front says these words (its parts read as one element).
    private func showing(_ words: String, timeout: TimeInterval = 4) -> Bool {
        let expect = expectation(for: NSPredicate(format: "label CONTAINS %@", words), evaluatedWith: card)
        return XCTWaiter().wait(for: [expect], timeout: timeout) == .completed
    }

    private func answered(_ n: Int, of total: Int = 12, timeout: TimeInterval = 5) -> Bool {
        let expect = expectation(for: NSPredicate(format: "value == %@", "\(n) of \(total)"), evaluatedWith: progress)
        return XCTWaiter().wait(for: [expect], timeout: timeout) == .completed
    }

    func testSwipesAndButtonsAnswerCardsAndBackBringsOneBack() {
        XCTAssertTrue(card.waitForExistence(timeout: 20), "the deck opens on a card")
        XCTAssertTrue(answered(0))
        XCTAssertTrue(showing("Let the dough rest before kneading."), "the first card is the first step")

        card.swipeRight()
        XCTAssertTrue(answered(1), "a swipe right answers the card")
        XCTAssertTrue(showing("Bake with steam for the first part of the bake."), "and the next one is in front")

        app.buttons["In part"].firstMatch.tap()
        XCTAssertTrue(answered(2), "a round button answers the card")

        app.buttons["Back"].firstMatch.tap()
        XCTAssertTrue(showing("Bake with steam for the first part of the bake."), "Back brings the last card back")
        XCTAssertTrue(answered(2), "with its answer kept")

        app.buttons["Not at all"].firstMatch.tap()
        XCTAssertTrue(showing("Season the dish with acid at the end."), "changing it moves on to the next open card")
        XCTAssertTrue(answered(2), "changing an answer adds none")

        // Two swipes straight after each other, as a thumb does them: the
        // second lands on the next card while the first is still leaving.
        card.swipeLeft()
        card.swipeUp()
        XCTAssertTrue(app.buttons["deck-next-sprint"].waitForExistence(timeout: 4), "four answers end the first sprint (\(progress.value ?? "-"))")
        app.buttons["deck-next-sprint"].tap()
        XCTAssertTrue(showing("Turn the fish halfway through the cure."), "the next sprint starts on its first card")
    }

    func testASwipeDownAsksAndGivesNoAnswer() {
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        card.swipeDown()
        let ask = app.descendants(matching: .any)["deck-ask-field"].firstMatch
        if !ask.waitForExistence(timeout: 6) { XCTFail("a swipe down opens a question about the card\n\(app.debugDescription)") }
        XCTAssertTrue(app.buttons["What does this step mean, in plain words?"].firstMatch.exists, "with questions to send in one press")
        app.buttons["deck-ask-cancel"].firstMatch.tap()
        XCTAssertTrue(answered(0, timeout: 3), "asking gives no answer")
        XCTAssertTrue(showing("Let the dough rest before kneading."), "and the same card is still in front")
    }

    func testTheQuestionButtonAsksToo() {
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        app.buttons["deck-ask-open"].firstMatch.tap()
        if !app.descendants(matching: .any)["deck-ask-field"].firstMatch.waitForExistence(timeout: 6) { XCTFail("the question button opens the question\n\(app.debugDescription)") }
    }
}

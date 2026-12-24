import XCTest
import UIKit
import SwiftUI
@testable import Marble

/// The deck: how a page's description decodes, how its cards fall into
/// sprints, which card comes next, and how a drag reads.
final class DeckTests: XCTestCase {
    private let json = """
    {"k":"deck","key":"m:d","t":"Is this step in the workflow?","noun":"step","ready":true,
     "choices":[{"v":"full","t":"In full"},{"v":"part","t":"In part"},{"v":"none","t":"Not at all"},{"v":"unsure","t":"Can't tell"}],
     "swipe":{"right":"full","left":"none","up":"part"},"ramp":[2,3],
     "groups":[{"key":"m:g1","t":"One","nk":"m:n1","nt":"","ph":"A note"},{"key":"m:g2","t":"Two"},{"key":"m:g3","t":"Three"}],
     "cards":[{"key":"m:c1","g":0,"t":"First","s":[{"t":"In the notes: first."},{"t":"“A quote.”","q":true}],"v":"full"},
              {"key":"m:c2","g":0,"t":"Second"},
              {"key":"m:c3","g":1,"t":"Third"},
              {"key":"m:c4","g":2,"t":"Fourth"},
              {"key":"m:c5","g":2,"t":"Fifth","v":"none"}]}
    """

    private func node() throws -> PageNode {
        try JSONDecoder().decode(PageNode.self, from: Data(json.utf8))
    }

    func testADeckDecodes() throws {
        let deck = try node()
        XCTAssertEqual(deck.k, "deck")
        XCTAssertEqual(deck.cards?.count, 5)
        XCTAssertEqual(deck.cards?.first?.s?.last?.q, true)
        XCTAssertEqual(deck.groups?.first?.nk, "m:n1")
        XCTAssertEqual(deck.swipe?["up"], "part")
    }

    func testButtonsRunLeftUpRightThenTheRest() throws {
        let keys = DeckKeys(try node())
        XCTAssertEqual(keys.keys.map(\.choice.v), ["none", "part", "full", "unsure"])
        XCTAssertEqual(keys.byWay[.right]?.choice.v, "full")
        XCTAssertEqual(keys.keys.last?.throwWay, .down, "an answer with no swipe leaves downward")
        XCTAssertEqual(keys.keys.last?.symbol, "questionmark")
        XCTAssertEqual(keys.mapped, [.right, .left, .up])
    }

    func testSprintsEndWhereAGroupEnds() {
        // Groups of 2, 1, 2: the first sprint wants 2 and takes the first
        // group; the rest is the last sprint.
        let plan = DeckPlan(groupOf: [0, 0, 1, 2, 2], ramp: [2, 3])
        XCTAssertEqual(plan.sprints, [0..<2, 2..<5])
        XCTAssertEqual(plan.sprint(of: 3), 1)
        // A group is never split, even when it overshoots.
        XCTAssertEqual(DeckPlan(groupOf: [0, 0, 0, 1], ramp: [2, 2]).sprints, [0..<3, 3..<4])
        // A short tail joins the sprint before it.
        XCTAssertEqual(DeckPlan(groupOf: [0, 0, 1, 1, 2], ramp: [2, 2, 10]).sprints, [0..<2, 2..<5])
        XCTAssertEqual(DeckPlan(groupOf: [0, 1, 2], ramp: nil).sprints, [0..<3])
        XCTAssertEqual(DeckPlan(groupOf: [], ramp: [2]).sprints, [])
    }

    func testTheStepZeroRampMatchesThePage() {
        // 240 cards in groups like the page's: the web's focus mode and the
        // deck cut the same sprints from the same ramp.
        var groups: [Int] = []
        let sizes = [5, 3, 3] + Array(repeating: 1, count: 92) + Array(repeating: 2, count: 29) + Array(repeating: 3, count: 16) + [5, 4, 4, 4, 6]
        for (g, n) in sizes.enumerated() { groups += Array(repeating: g, count: n) }
        let plan = DeckPlan(groupOf: groups, ramp: [10, 20, 30, 40, 45, 45, 50])
        XCTAssertEqual(plan.sprints.count, 7)
        XCTAssertEqual(plan.sprints.first, 0..<11)
        XCTAssertEqual(plan.sprints.last?.upperBound, groups.count)
    }

    func testTheNextCardIsTheNextWithoutAnAnswer() {
        let plan = DeckPlan(groupOf: [0, 0, 1, 2, 2], ramp: nil)
        let answered: Set<Int> = [0, 2, 4]
        XCTAssertEqual(plan.firstOpen { answered.contains($0) }, 1)
        XCTAssertEqual(plan.nextOpen(after: 1) { answered.contains($0) || $0 == 1 }, 3)
        // Past the last open card, it wraps to the first.
        XCTAssertEqual(plan.nextOpen(after: 3) { answered.contains($0) || $0 == 3 }, 1)
        XCTAssertNil(plan.nextOpen(after: 3) { _ in true })
    }

    func testAQuestionCarriesTheCardAsPastedTextInFrontOfTheWords() throws {
        let deck = try node()
        let card = try XCTUnwrap(deck.cards?.first)
        let topic = DeckAskTopic(page: "Rating the steps", question: "Is this step in the workflow?", noun: "step", card: card, group: "One", workflow: "Phase\n1. Load the data", selected: "first")
        let prompt = DeckAskPrompt.build(question: "What does relax mean here?", topic: topic)
        XCTAssertTrue(prompt.hasPrefix("<pasted-text index=\"1\""), "the context rides first, as the composer pastes it")
        XCTAssertTrue(prompt.hasSuffix("What does relax mean here?"), "the question is the words after it")
        XCTAssertTrue(prompt.contains("The step: First"))
        XCTAssertTrue(prompt.contains("“A quote.”"))
        XCTAssertTrue(prompt.contains("The words I picked out: “first”"))
        XCTAssertTrue(prompt.contains("One, what it is judged against:\nPhase\n1. Load the data"))
        let shown = SentMessage.parse(prompt)
        XCTAssertEqual(shown.text, "What does relax mean here?", "the chat shows the question alone")
        XCTAssertEqual(shown.pasted, 1)
    }

    func testAContextReadsAsPlainLines() throws {
        let json = #"[{"k":"text","key":"a","t":"The workflow","small":true},{"k":"text","key":"b","t":"Set up","h":4},{"k":"list","key":"c","ordered":true,"items":[{"key":"d","t":"Load the data"},{"key":"e","t":"Relax it"}]}]"#
        let nodes = try JSONDecoder().decode([PageNode].self, from: Data(json.utf8))
        XCTAssertEqual(deckPlainText(nodes), "The workflow\n\nSet up\n1. Load the data\n2. Relax it")
    }

    func testThePageCanOrderTheButtons() throws {
        // Step 0 puts "In full" and "Not at all" at the thumb's end.
        let ordered = json.replacingOccurrences(of: #""ramp":[2,3],"#, with: #""ramp":[2,3],"order":["part","unsure","none","full"],"#)
        let keys = DeckKeys(try JSONDecoder().decode(PageNode.self, from: Data(ordered.utf8)))
        XCTAssertEqual(keys.keys.map(\.choice.v), ["part", "unsure", "none", "full"])
        XCTAssertEqual(keys.byWay[.left]?.choice.v, "none", "the swipes stay as they were")
        let partial = json.replacingOccurrences(of: #""ramp":[2,3],"#, with: #""ramp":[2,3],"order":["full"],"#)
        XCTAssertEqual(DeckKeys(try JSONDecoder().decode(PageNode.self, from: Data(partial.utf8))).keys.map(\.choice.v), ["full", "none", "part", "unsure"], "answers the page leaves out follow in the thumb's order")
    }

    func testACardCanAskItsOwnQuestion() throws {
        // Coding dimensions: each card has its own answers, and a fold that
        // says how to choose. The deck's swipes give only answers it has.
        let own = json.replacingOccurrences(of: #"{"key":"m:c2","g":0,"t":"Second"}"#, with: #"{"key":"m:c2","g":0,"t":"Shape","hk":"m:h2","ch":[{"v":"pipeline","t":"Fixed pipeline"},{"v":"hub","t":"Hub of views"},{"v":"loop","t":"Item loop"},{"v":"tune","t":"Tune loop"},{"v":"monitor","t":"Monitor"},{"v":"unsure","t":"Can't tell"}]}"#)
        let deck = try JSONDecoder().decode(PageNode.self, from: Data(own.utf8))
        let card = try XCTUnwrap(deck.cards?[1])
        XCTAssertEqual(card.hk, "m:h2")
        let keys = DeckKeys(deck, card: card)
        XCTAssertEqual(keys.keys.count, 6)
        XCTAssertTrue(keys.many, "six answers are laid out as a grid")
        XCTAssertEqual(keys.mapped, [], "none of the deck's swiped answers is this card's")
        XCTAssertEqual(keys.label("hub"), "Hub of views")
        let first = try XCTUnwrap(deck.cards?[0])
        XCTAssertNil(first.ch)
        XCTAssertEqual(DeckKeys(deck, card: first).keys.map(\.choice.v), ["none", "part", "full", "unsure"], "a card without its own answers takes the deck's")
        XCTAssertFalse(DeckKeys(deck, card: first).many)
    }

    func testACardCarriesTheLinesItIsMatchedTo() throws {
        let picked = json.replacingOccurrences(of: #"{"key":"m:c2","g":0,"t":"Second"}"#, with: #"{"key":"m:c2","g":0,"t":"Second","p":["3","5"]}"#)
        let deck = try JSONDecoder().decode(PageNode.self, from: Data(picked.utf8))
        XCTAssertEqual(deck.cards?[1].p, ["3", "5"])
        XCTAssertNil(deck.cards?[0].p)
    }

    @MainActor
    func testAContextLineKeepsItsNumberAndCanBeTapped() throws {
        // The second phase starts at task 3: its lines say 3 and 4, not 1 and 2.
        let json = #"[{"k":"text","key":"b","t":"Choose the settings","h":4},{"k":"list","key":"c","ordered":true,"items":[{"key":"m:d","t":"Set the relaxation","value":"3","press":true},{"key":"e","t":"Set the phonons","value":"4"}]}]"#
        let nodes = try JSONDecoder().decode([PageNode].self, from: Data(json.utf8))
        let reading = try XCTUnwrap(deckReading(nodes, theme: .drive, picked: ["3"]))
        XCTAssertEqual(reading.string, "Choose the settings\n3.\tSet the relaxation\n4.\tSet the phonons")
        let at = (reading.string as NSString).range(of: "Set the relaxation").location
        let link = reading.attribute(.link, at: at, effectiveRange: nil) as? URL
        XCTAssertEqual(link?.absoluteString, "marble-deck-line:m%3Ad", "a line that is a button can be tapped")
        let other = (reading.string as NSString).range(of: "Set the phonons").location
        XCTAssertNil(reading.attribute(.link, at: other, effectiveRange: nil), "a plain line cannot")
        let matched = reading.attribute(.foregroundColor, at: at, effectiveRange: nil) as? UIColor
        let plain = reading.attribute(.foregroundColor, at: other, effectiveRange: nil) as? UIColor
        XCTAssertNotEqual(matched, plain, "the line the card is matched to is set apart")
        XCTAssertEqual(deckPlainText(nodes), "Choose the settings\n3. Set the relaxation\n4. Set the phonons")
    }

    func testAWordIsLookedForByItsStem() {
        XCTAssertEqual(deckTermStem("symmetry"), "symmetr")
        XCTAssertEqual(deckTermStem("Candidates"), "candidat")
        XCTAssertEqual(deckTermStem("run"), "run", "a short word is looked for whole")
        let text = "Constrain the symmetry of the candidates; keep symmetric cells"
        let found = deckTermRanges(in: text, term: "symmetry").map { (text as NSString).substring(with: $0) }
        XCTAssertEqual(found, ["symmetry", "symmetric"], "each place is washed to the end of its word")
        XCTAssertTrue(deckTermRanges(in: "asymmetry", term: "symmetry").isEmpty, "only where a word starts")
        XCTAssertFalse(deckTermWorth("the"))
        XCTAssertFalse(deckTermWorth("with"))
        XCTAssertFalse(deckTermWorth("42"))
        XCTAssertTrue(deckTermWorth("Wyckoff"))
    }

    func testACardsWordsCanBeTappedAndTheOneLookedForIsWashed() {
        let text = deckTermText("Relax the cubic parent", term: "relaxed", wash: .yellow)
        let linked = text.runs.compactMap { run in run.link.map { _ in String(text[run.range].characters) } }
        XCTAssertEqual(linked, ["Relax", "cubic", "parent"], "the words worth looking for, not \"the\"")
        let washed = text.runs.compactMap { run in run[AttributeScopes.SwiftUIAttributes.BackgroundColorAttribute.self].map { _ in String(text[run.range].characters) } }
        XCTAssertEqual(washed, ["Relax"])
    }

    @MainActor
    func testAWordIsWashedInTheContextAndItsLinesAreNamed() throws {
        let json = #"[{"k":"text","key":"b","t":"Relax","h":4},{"k":"list","key":"c","ordered":true,"items":[{"key":"d","t":"Relax the cell","value":"5"},{"key":"e","t":"Set the phonons","value":"6"},{"key":"f","t":"Relaxation settings","value":"7"}]}]"#
        let nodes = try JSONDecoder().decode([PageNode].self, from: Data(json.utf8))
        XCTAssertEqual(deckTermLines(nodes, term: "relaxed"), ["5", "7"])
        let reading = try XCTUnwrap(deckReading(nodes, theme: .drive, term: "relax"))
        let at = (reading.string as NSString).range(of: "Relaxation").location
        XCTAssertNotNil(reading.attribute(.backgroundColor, at: at, effectiveRange: nil))
        let other = (reading.string as NSString).range(of: "phonons").location
        XCTAssertNil(reading.attribute(.backgroundColor, at: other, effectiveRange: nil))
    }

    func testADragAnswersOnlyFarEnoughOrFastEnough() {
        let mapped: Set<DeckWay> = [.right, .left, .up]
        XCTAssertNil(DeckSwipe.decide(CGSize(width: 60, height: 4), predicted: CGSize(width: 90, height: 4), mapped: mapped), "a short slow drag springs back")
        XCTAssertEqual(DeckSwipe.decide(CGSize(width: 130, height: 10), predicted: CGSize(width: 140, height: 10), mapped: mapped), .right)
        XCTAssertEqual(DeckSwipe.decide(CGSize(width: -50, height: 6), predicted: CGSize(width: -400, height: 20), mapped: mapped), .left, "a flick answers")
        XCTAssertEqual(DeckSwipe.decide(CGSize(width: 8, height: -140), predicted: CGSize(width: 8, height: -160), mapped: mapped), .up)
        XCTAssertNil(DeckSwipe.decide(CGSize(width: 4, height: 200), predicted: CGSize(width: 4, height: 400), mapped: mapped), "down gives no answer here")
        XCTAssertNil(DeckSwipe.decide(CGSize(width: 20, height: -30), predicted: CGSize(width: 400, height: -30), mapped: mapped), "a flick against the drag's way is not an answer")
        XCTAssertEqual(DeckSwipe.progress(CGSize(width: 55, height: 0), mapped: mapped)?.1 ?? 0, 0.5, accuracy: 0.01)
    }
}

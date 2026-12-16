import XCTest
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

import XCTest
@testable import Marble

final class GlanceTests: XCTestCase {
    /// The state the drive pushes (server/live-activities.js contentState)
    /// decodes as the activity's own, key for key.
    func testTheDrivesLiveActivityStateDecodes() throws {
        let json = """
        {"state":"working","now":"Reading the page","startedAt":1796000000,"turn":"c1-t2",
         "glance":{"title":"April 10","now":"Placing the tea house","done":3,"of":4,
                   "rows":[{"t":"Nishiki market","s":"done"},{"t":"Tea at Hakusasonso","s":"now"}]}}
        """
        let state = try JSONDecoder().decode(AgentActivityAttributes.ContentState.self, from: Data(json.utf8))
        XCTAssertEqual(state.phase, .working)
        XCTAssertTrue(state.isLive)
        XCTAssertEqual(state.started, Date(timeIntervalSince1970: 1_796_000_000))
        XCTAssertEqual(state.glance?.count, "3 of 4")
        XCTAssertEqual(state.glance?.fraction ?? 0, 0.75, accuracy: 0.001)
        XCTAssertEqual(state.glance?.rows?.last?.s, "now")
        let ended = try JSONDecoder().decode(AgentActivityAttributes.ContentState.self, from: Data(#"{"state":"done"}"#.utf8))
        XCTAssertEqual(ended.phase, .done)
        XCTAssertFalse(ended.isLive)
        XCTAssertNil(ended.glance)
    }

    func testAChatCarriesItsGlance() throws {
        let json = #"[{"id":"c1","title":"Plan","running":true,"glance":{"title":"T","done":1,"of":2},"glanceTurn":"c1-t3"}]"#
        let list = try JSONDecoder().decode([Conversation].self, from: Data(json.utf8))
        XCTAssertEqual(list.first?.glance?.done, 1)
        XCTAssertEqual(list.first?.glanceTurn, "c1-t3")
    }

    func testTheMostPressingAgentComesFirst() {
        func agent(_ id: String, _ phase: AgentGlance.Phase, _ at: Double) -> AgentGlance {
            AgentGlance(id: id, title: id, place: nil, tint: nil, tintDark: nil, phase: phase, now: nil, question: nil, startedAt: nil, updatedAt: at, turn: nil, drawing: nil)
        }
        let ranked = AgentsSnapshot.ranked([agent("old", .idle, 9), agent("new", .unread, 1), agent("work", .working, 2), agent("ask", .asking, 0), agent("work2", .working, 5)])
        XCTAssertEqual(ranked.map(\.id), ["ask", "work2", "work", "new", "old"])
    }

    func testAGlanceBecomesAnActivityState() {
        let first = AgentsSnapshot.sample.agents[0]
        let state = first.activityState
        XCTAssertEqual(state.state, "working")
        XCTAssertEqual(state.turn, "c1-t1")
        XCTAssertEqual(state.glance, first.drawing)
        XCTAssertEqual(AgentsSnapshot.sample.agents[1].activityState.state, "asking")
        XCTAssertEqual(first.link.absoluteString, "marble://chat/c1")
        XCTAssertEqual(GlanceFetch.place("Trips/Kyoto Trip.mrbl"), "Trips › Kyoto Trip")
        XCTAssertEqual(GlanceFetch.seconds(1_796_000_000_000), 1_796_000_000)
    }

    func testTheRowsShownAreTheOnesAroundWhatIsHappeningNow() {
        let rows = ["a", "b", "c", "d"].map { GlanceDrawing.Row(t: $0, s: $0 == "d" ? "now" : "done") }
        XCTAssertEqual(GlanceRows.window(rows, limit: 2).map(\.t), ["c", "d"])
        XCTAssertEqual(GlanceRows.window(rows, limit: 4).map(\.t), ["a", "b", "c", "d"])
        let middle = ["a", "b", "c", "d", "e"].enumerated().map { GlanceDrawing.Row(t: $0.element, s: $0.offset < 2 ? "done" : $0.offset == 2 ? "now" : "next") }
        XCTAssertEqual(GlanceRows.window(middle, limit: 3).map(\.t), ["b", "c", "d"], "one done, the one now, one next")
        let finished = ["a", "b", "c"].map { GlanceDrawing.Row(t: $0, s: "done") }
        XCTAssertEqual(GlanceRows.window(finished, limit: 2).map(\.t), ["b", "c"])
    }
}

import SwiftUI
import XCTest
@testable import Marble

/// The boards (Board.swift): what the drive sends decodes, and every board
/// the drive composes for the made-up drives in Fixtures/Boards fits each
/// surface's room when drawn in the real type, at the smallest phone each
/// is drawn on and at the largest. The drive fits its boards by estimate
/// (server/glance-board.js); this is where the estimate is checked. Each
/// measurement is printed as `fit <board> <surface> <room> <height>` for the
/// CI log.
@MainActor
final class BoardTests: XCTestCase {
    private var names: [String] { Board.fixtureNames() }

    func testEveryFixtureDecodes() throws {
        XCTAssertGreaterThanOrEqual(names.count, 20, "the boards are in the app's Fixtures/Boards")
        for name in names {
            let board = try XCTUnwrap(Board.fixture(name), name)
            XCTAssertEqual(board.v, 1)
            XCTAssertTrue(["agents", "drive"].contains(board.kind), name)
            let surfaces: [BoardSurface] = board.kind == "agents" ? BoardSurface.allCases : [.small, .medium, .large]
            for surface in surfaces {
                XCTAssertFalse(board.blocks(for: surface).isEmpty, "\(name) \(surface.rawValue) has something to show")
            }
        }
    }

    /// The height a stack of blocks takes at a width, every block drawn.
    private func height(_ board: Board, _ surface: BoardSurface, width: CGFloat) -> CGFloat {
        let view = BoardStack(blocks: board.blocks(for: surface), context: BoardContext(board: board, surface: surface, activity: surface == .lock), strict: true)
            .frame(width: width)
            .environment(\.colorScheme, .light)
            .environment(\.dynamicTypeSize, .large)
        let host = UIHostingController(rootView: view)
        return host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
    }

    func testEveryBoardFitsEverySurfaceAtTheSmallestAndLargestPhone() throws {
        var over: [String] = []
        for name in names {
            let board = try XCTUnwrap(Board.fixture(name))
            let surfaces: [BoardSurface] = board.kind == "agents" ? BoardSurface.allCases : [.small, .medium, .large]
            for surface in surfaces {
                for room in [surface.room, surface.largestRoom] {
                    let h = height(board, surface, width: room.width)
                    print("fit \(name) \(surface.rawValue) \(Int(room.width))x\(Int(room.height)) \(Int(h.rounded(.up)))")
                    if h > room.height + 0.5 { over.append("\(name) \(surface.rawValue) at \(Int(room.width)): \(Int(h)) > \(Int(room.height))") }
                }
            }
        }
        XCTAssertTrue(over.isEmpty, "over the room:\n" + over.joined(separator: "\n"))
    }

    /// A board the phone made itself (a drive without boards) fits too.
    func testThePhonesOwnBoardFits() {
        for snapshot in [AgentsSnapshot.sample, .empty] {
            let board = Board.fallback(snapshot)
            for surface in BoardSurface.allCases {
                XCTAssertFalse(board.blocks(for: surface).isEmpty, "\(surface.rawValue)")
                let h = height(board, surface, width: surface.room.width)
                print("fit phone-made \(surface.rawValue) \(Int(surface.room.width))x\(Int(surface.room.height)) \(Int(h.rounded(.up)))")
                XCTAssertLessThanOrEqual(h, surface.room.height + 0.5, "phone-made \(surface.rawValue)")
            }
        }
        let board = Board.fallback(.sample)
        XCTAssertEqual(board.mode, "ask")
        XCTAssertEqual(board.lead?.ph, "ask")
        XCTAssertEqual(board.counts.work, 1)
    }

    /// Apple delivers at most 4 KB to a Live Activity; the drive trims the
    /// board to what the Lock Screen and the island draw.
    func testTheLiveActivitysStateFitsApplesLimit() throws {
        for name in names where name.hasPrefix("agents") {
            let board = try XCTUnwrap(Board.fixture(name))
            let state = try JSONEncoder().encode(board.activityState)
            XCTAssertLessThan(state.count, 3_900, "\(name): \(state.count) bytes")
            let back = try JSONDecoder().decode(AgentsBoardAttributes.ContentState.self, from: state)
            XCTAssertEqual(back.board.lock, board.lock)
            XCTAssertNil(back.board.large, "the Live Activity carries no Home Screen blocks")
        }
    }

    /// What the drive pushes decodes as the activity's own state, key for key.
    func testTheDrivesPushedStateDecodes() throws {
        let json = """
        {"board":{"v":1,"kind":"agents","at":1796421600,"by":"model","mode":"ask","focus":"c2","head":"Grocery list wants your aisle order",
         "n":{"ask":1,"work":1,"new":0,"fail":0,"done":0},
         "agents":[{"id":"c2","t":"Tidy the grocery list","s":"Grocery list","ph":"ask","q":"Which order?","st":1796421000},
                   {"id":"c1","t":"Plan Kyoto","ph":"work","turn":"c1-t2","g":{"done":3,"of":4,"rows":[{"t":"Tea","s":"now"}]}}],
         "lock":[{"k":"ask","id":"c2"},{"k":"chips","ids":["c1"]},{"k":"sparkle","id":"c1"}],
         "island":[{"k":"ask","id":"c2"}]}}
        """
        let state = try JSONDecoder().decode(AgentsBoardAttributes.ContentState.self, from: Data(json.utf8))
        XCTAssertEqual(state.board.lead?.id, "c2")
        XCTAssertEqual(state.board.counts.live, 2)
        XCTAssertEqual(state.board.blocks(for: .lock).map(\.k), ["ask", "chips"], "a kind this build does not know is skipped")
        XCTAssertEqual(state.board.agent("c1")?.g?.fraction ?? 0, 0.75, accuracy: 0.001)
        XCTAssertEqual(state.board.link.absoluteString, "marble://chat/c2")
    }

    /// The drive's widget redraws as each thing on its calendar starts.
    func testTheDriveWidgetStepsThroughTheDay() throws {
        let board = try XCTUnwrap(Board.fixture("drive-morning"))
        let now = Date(timeIntervalSince1970: board.at)
        let dates = board.timelineDates(from: now)
        XCTAssertEqual(dates.first, now)
        XCTAssertTrue(dates.dropFirst().allSatisfy { $0 > now && $0.timeIntervalSince1970 <= (board.until ?? .infinity) + 1 })
        XCTAssertNotNil(board.firstBlock("next"), "the accessories find the next event, in a column or not")
        let shifted = board.shifted(by: 3600)
        XCTAssertEqual(shifted.at, board.at + 3600)
        XCTAssertEqual(shifted.until, board.until.map { $0 + 3600 })
    }

    func testAShortNameIsTheTitlesFirstWords() {
        XCTAssertEqual(Board.shortName("Plan the slow day in Kyoto"), "Plan the slow day")
        XCTAssertEqual(Board.shortName("The grocery list for the week"), "grocery list")
        XCTAssertLessThanOrEqual(Board.shortName("Supercalifragilisticexpialidocious").count, 18)
    }
}

import SwiftUI
import WebKit
import XCTest
@testable import Marble

/// A drive answering from memory: each path a status and a body, and every
/// request kept so a test can read what was asked.
final class StubDrive: URLProtocol {
    nonisolated(unsafe) static var routes: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var seen: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.seen.append(request)
        let path = request.url?.path ?? ""
        let (status, body) = Self.routes[path] ?? (404, "no such route")
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@MainActor
final class AgentsGalleryTests: XCTestCase {
    /// The Drive page as the host serves it at /a/drive: the carrier's
    /// script in the head, the tints in a hidden list in the body.
    static let servedDrive = """
    <!doctype html><html><head><script>window.__marble = { v: 12 };</script></head>
    <body><main data-marble-id="root">
    <ul class="folder-tints" id="folder-tints" data-marble-id="foldtints" hidden>
      <li data-marble-id="ilgluvbj" data-path="Acme" data-tint="#d067bd" data-marble-removable></li>
      <li data-marble-id="i8h2pm17" data-path="Research/MiniHTML" data-tint="#8B5E3C" data-marble-removable></li>
    </ul></main></body></html>
    """

    override func tearDown() {
        DriveTints.shared.forget()
        StubDrive.routes = [:]
        StubDrive.seen = []
        super.tearDown()
    }

    // MARK: folder colours

    func testTintsParseFromTheServedDrivePage() {
        XCTAssertEqual(DriveTints.parse(Self.servedDrive), ["Acme": "#d067bd", "Research/MiniHTML": "#8b5e3c"])
    }

    /// The host refuses a .mrbl at /drive/file, so the tints are read off the
    /// served page, and the read says it is not a visit.
    func testTintsComeFromTheServedDrivePage() async throws {
        StubDrive.routes = [
            "/drive/file": (400, #"{"error":"a .mrbl is a document, not a file"}"#),
            "/a/drive": (200, Self.servedDrive),
        ]
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubDrive.self]
        let client = LiveDriveClient(origin: URL(string: "https://drive.example")!, secret: "s", configuration: configuration)
        let tints = try await client.driveTints()
        XCTAssertEqual(tints["Acme"], "#d067bd")
        let asked = try XCTUnwrap(StubDrive.seen.last)
        XCTAssertEqual(asked.url?.path, "/a/drive")
        XCTAssertEqual(asked.value(forHTTPHeaderField: "Sec-Fetch-Dest"), "empty")
    }

    /// A page that is not the Drive's (a tunnel's error, a drive waking up)
    /// says nothing about the tints: the ones kept stay.
    func testAPageThatIsNotTheDrivesHasNoTints() async throws {
        let waking = "<!doctype html><html><body><h1>Your drive is waking up</h1></body></html>"
        XCTAssertNil(DriveTints.parse(waking), "not the Drive page: no answer")
        XCTAssertEqual(DriveTints.parse(#"<html data-marble="1"><main data-marble-id="root"></main></html>"#), [:], "the Drive page with no tints: none")

        StubDrive.routes = ["/a/drive": (200, waking)]
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubDrive.self]
        let client = LiveDriveClient(origin: URL(string: "https://drive.example")!, secret: "s", configuration: configuration)
        do {
            _ = try await client.driveTints()
            XCTFail("a waking page is not an empty list of tints")
        } catch {}
    }

    func testANestedFolderWearsItsNearestTintedAncestor() {
        DriveTints.shared.update(["Acme": "#d067bd"])
        XCTAssertEqual(DriveTints.shared.tint(for: "Acme/Orchard/Acme Project Notes"), "#d067bd")
        XCTAssertEqual(DriveTints.shared.tint(for: "Acme/Orchard"), "#d067bd")
        XCTAssertNil(DriveTints.shared.tint(for: "Acmex/Doc"))
        DriveTints.shared.update(["Acme": "#d067bd", "Acme/Orchard": "#3366cc"])
        XCTAssertEqual(DriveTints.shared.tint(for: "Acme/Orchard/Acme Project Notes"), "#3366cc")
        XCTAssertTrue(DriveColors.hasColour("Acme/Orchard/Acme Project Notes"))
    }

    func testNoTintsFallsBackWithoutError() {
        DriveTints.shared.forget()
        XCTAssertFalse(DriveColors.hasColour("Acme/Orchard/Acme Project Notes"))
        XCTAssertTrue(DriveColors.hasColour("Research/Notes"))
    }

    // MARK: the feed

    /// Pacific time, where the owner reads; the day turns at 4 a.m.
    static var pacific: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        return calendar
    }

    static func at(_ month: Int, _ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        pacific.date(from: DateComponents(year: 2026, month: month, day: day, hour: hour, minute: minute))!
    }

    /// 3 p.m. on Thursday, Dec 3.
    static let now = at(12, 3, 15)

    static func talk(_ id: String, _ kind: String, _ updated: Date?) -> Conversation {
        Conversation(
            id: id, title: id, target: "Acme/Orchard/Notes",
            status: kind == "working" ? "running" : (kind == "failed" ? "failed" : "completed"),
            running: kind == "working", activity: nil, asking: kind == "asking",
            needsReview: kind == "unread", updatedAt: updated
        )
    }

    func testTheDayTurnsAtFourInTheMorning() {
        let calendar = Self.pacific
        XCTAssertEqual(AgentDay.start(of: Self.at(12, 4, 3, 59), calendar: calendar), Self.at(12, 3, 4))
        XCTAssertEqual(AgentDay.start(of: Self.at(12, 4, 4), calendar: calendar), Self.at(12, 4, 4))
        XCTAssertEqual(AgentDay.start(of: Self.at(12, 3, 23, 30), calendar: calendar), Self.at(12, 3, 4))
    }

    func testLiveWorkAlwaysShowsToday() {
        let twoDaysAgo = Self.at(12, 1, 10)
        let feed = AgentFeed.build([Self.talk("w", "working", twoDaysAgo), Self.talk("a", "asking", twoDaysAgo)], asks: [], now: Self.now, calendar: Self.pacific)
        XCTAssertEqual(feed.sections.map(\.section), [.needsYou, .working])
        XCTAssertEqual(feed.order, ["a", "w"])
        XCTAssertTrue(feed.earlier.isEmpty)
    }

    func testSectionsComeInOrderNewestFirst() {
        let feed = AgentFeed.build([
            Self.talk("done-old", "idle", Self.at(12, 3, 5)),
            Self.talk("done-new", "idle", Self.at(12, 3, 14)),
            Self.talk("ready", "unread", Self.at(12, 3, 9)),
            Self.talk("broke", "failed", Self.at(12, 3, 12)),
            Self.talk("work", "working", Self.at(12, 3, 13)),
            Self.talk("ask", "asking", Self.at(12, 3, 8)),
        ], asks: [], now: Self.now, calendar: Self.pacific)
        XCTAssertEqual(feed.sections.map(\.section), [.needsYou, .working, .ready, .done])
        XCTAssertEqual(feed.sections.map { $0.conversations.map(\.id) }, [["ask"], ["work"], ["broke", "ready"], ["done-new", "done-old"]])
        XCTAssertEqual(feed.order, ["ask", "work", "broke", "ready", "done-new", "done-old"])
        XCTAssertEqual(AgentSection.allCases.map(\.title), ["Needs you", "Working", "Ready to read", "Done"])
    }

    func testEarlierDaysAreNewestFirstWithUnreadCounts() {
        let feed = AgentFeed.build([
            Self.talk("today", "idle", Self.at(12, 3, 4, 30)),
            Self.talk("late-last-night", "unread", Self.at(12, 3, 1)),
            Self.talk("yesterday-noon", "idle", Self.at(12, 2, 12)),
            Self.talk("monday", "failed", Self.at(11, 30, 9)),
            Self.talk("undated", "idle", nil),
        ], asks: [], now: Self.now, calendar: Self.pacific)
        XCTAssertEqual(feed.order, ["today"])
        XCTAssertEqual(feed.earlier.map(\.id), [Self.at(12, 2, 4), Self.at(11, 30, 4), .distantPast])
        XCTAssertEqual(feed.earlier.first?.conversations.map(\.id), ["late-last-night", "yesterday-noon"])
        XCTAssertEqual(feed.earlier.map(\.unread), [1, 1, 0])
    }

    func testAnAskTheListHasNotCaughtUpWithStillShows() {
        let ask = Ask(conversation: "new", turn: "t", requestId: "r", request: .null, title: "Fresh question", target: "Acme/Orchard/Notes", lead: nil)
        let feed = AgentFeed.build([Self.talk("old-ask", "idle", Self.at(11, 20, 9))], asks: [ask, Ask(conversation: "old-ask", turn: "t2", requestId: "r2", request: .null, title: nil, target: nil, lead: nil)], now: Self.now, calendar: Self.pacific)
        XCTAssertEqual(feed.sections.first?.section, .needsYou)
        XCTAssertEqual(Set(feed.sections.first?.conversations.map(\.id) ?? []), ["new", "old-ask"])
        XCTAssertEqual(feed.sections.first?.conversations.first { $0.id == "new" }?.title, "Fresh question")
        XCTAssertTrue(feed.earlier.isEmpty, "a conversation waiting on you is never put away")
    }

    func testNeighbourStepsWithinTheOrderOnly() {
        let order = ["a", "b", "c"]
        XCTAssertEqual(AgentFeed.neighbour(in: order, of: "b", step: 1), "c")
        XCTAssertEqual(AgentFeed.neighbour(in: order, of: "b", step: -1), "a")
        XCTAssertNil(AgentFeed.neighbour(in: order, of: "a", step: -1))
        XCTAssertNil(AgentFeed.neighbour(in: order, of: "c", step: 1))
        XCTAssertNil(AgentFeed.neighbour(in: order, of: "zzz", step: 1))
    }

    /// Opened before the list came, a conversation takes the first order the
    /// tab has, and keeps it while reading re-sorts the tab.
    func testStepsKeepTheFirstOrderSeen() {
        var seen: [String] = []
        XCTAssertEqual(ConversationView.stepOrder(seen: &seen, live: ["a", "b", "c"], from: "a"), ["a", "b", "c"])
        XCTAssertEqual(ConversationView.stepOrder(seen: &seen, live: ["b", "c", "a"], from: "b"), ["a", "b", "c"], "the re-sorted tab does not move the steps")
    }

    func testDayTitles() {
        let calendar = Self.pacific
        XCTAssertEqual(AgentDay.title(Self.at(12, 2, 4), now: Self.now, calendar: calendar), "Yesterday")
        XCTAssertEqual(AgentDay.title(Self.at(11, 30, 4), now: Self.now, calendar: calendar), "Monday")
        XCTAssertEqual(AgentDay.title(Self.at(11, 20, 4), now: Self.now, calendar: calendar), "Nov 20")
        XCTAssertEqual(AgentDay.title(.distantPast, now: Self.now, calendar: calendar), "Undated")
    }

    func testDensitiesZoomInOrder() {
        XCTAssertEqual(AgentDensity.list.closer, .grid)
        XCTAssertEqual(AgentDensity.grid.closer, .one)
        XCTAssertNil(AgentDensity.one.closer)
        XCTAssertEqual(AgentDensity.one.further, .grid)
        XCTAssertEqual(AgentDensity.grid.further, .list)
        XCTAssertNil(AgentDensity.list.further)
    }

    // MARK: previews

    func testAPreviewPageSetsItsTypeSize() {
        let small = LiveDocument.page(source: "<p>hi</p>", dark: false, flush: true, fontSize: 12)
        XCTAssertTrue(small.contains("--visual-font-size: 12px;"))
        let full = LiveDocument.page(source: "<p>hi</p>", dark: false, flush: true)
        XCTAssertTrue(full.contains("--visual-font-size: 15px;"))
    }

    /// The folder colours arrive after the first cards have drawn: a card
    /// already drawn takes its folder's colour then, not only when next made.
    func testANewFolderColourReloadsACardAlreadyDrawn() {
        var frame = LiveFrame(html: "<p>x</p>", flush: false, dark: false, height: .constant(0))
        let coordinator = frame.makeCoordinator()
        coordinator.load(WKWebView(), html: frame.html, dark: false)
        XCTAssertFalse(coordinator.mustReload(for: frame), "nothing changed")
        frame.accent = Color(red: 0.82, green: 0.4, blue: 0.74)
        XCTAssertTrue(coordinator.mustReload(for: frame), "the folder's colour came")
    }

    /// News from the agent brings the screen back to its widget, except
    /// when the widget is taller than the screen and you are reading it.
    func testNewsDoesNotPullAReaderOffATallWidget() {
        XCTAssertFalse(ConversationScreen.landsOnNews(reading: true, heroIsTall: true))
        XCTAssertTrue(ConversationScreen.landsOnNews(reading: false, heroIsTall: true))
        XCTAssertTrue(ConversationScreen.landsOnNews(reading: false, heroIsTall: false))
    }

    /// A tile's widget is laid out in smaller type than the conversation's, so
    /// each keeps its own measured height.
    func testHeightsAreKeptPerTypeSize() {
        XCTAssertNotEqual(LiveCard.slot("<p>x</p>", fontSize: 12), LiveCard.slot("<p>x</p>", fontSize: nil))
        XCTAssertEqual(LiveCard.slot("<p>x</p>", fontSize: nil), LiveCard.slot("<p>x</p>", fontSize: nil))
    }
}

/// The sample drive's today stays today whatever the hour: a day starts at
/// four, and something "four hours ago" at half past six was yesterday.
@MainActor
final class SampleDayTests: XCTestCase {
    func testTheSampleDrivesTodayIsTodayAtAnyHour() async throws {
        let calendar = Calendar.current
        for hour in [4, 5, 6, 7, 12, 23] {
            let now = calendar.date(bySettingHour: hour, minute: 30, second: 0, of: Date())!
            let demo = DemoDriveClient(now: now)
            let feed = AgentFeed.build(try await demo.conversations(), asks: try await demo.asks(), now: now)
            let today = Set(feed.sections.flatMap(\.conversations).map(\.id))
            XCTAssertTrue(today.isSuperset(of: ["c1", "c2", "c3", "c5"]), "at \(hour):30 today holds \(today.sorted())")
        }
    }
}

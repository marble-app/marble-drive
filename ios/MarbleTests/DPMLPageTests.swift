import XCTest
@testable import Marble

/// A DPML region of a live page, end to end in a real web view: dpml-read.js
/// finds it, native.js posts it as k "dpml" instead of guessing at it,
/// PatternKit reads it, and a gesture on the phone lands on the page and comes
/// back in the next read. The page is Fixtures/Sprint Board.html.
@MainActor
final class DPMLPageTests: XCTestCase {
    private struct TimedOut: Error {}

    private func wait(_ what: String, timeout: Double = 30, until done: () -> Bool) async throws {
        let end = Date().addingTimeInterval(timeout)
        while !done() {
            if Date() > end { XCTFail("timed out waiting for \(what)"); throw TimedOut() }
            try await Task.sleep(for: .milliseconds(100))
        }
    }

    private func region(_ engine: PageEngine) -> PageNode? {
        func find(_ nodes: [PageNode]) -> PageNode? {
            for n in nodes {
                if n.k == "dpml" { return n }
                if let f = find(n.c ?? []) { return f }
            }
            return nil
        }
        return engine.tree.flatMap { find($0.nodes) }
    }

    /// What the page holds now for a record's field, read the way the app reads it.
    private func value(_ engine: PageEngine, _ item: String, _ field: String) -> String? {
        guard let json = region(engine)?.dpml, let doc = try? DPDocument(json: json, sink: DPLogSink()) else { return nil }
        return doc.collection("tasks")?.items.first { $0.id == item }?.attrs[field]
    }

    func testARegionIsDrawnFromItsRecordsAndAGestureComesBack() async throws {
        let client = DemoDriveClient()
        let engine = PageEngine(path: "Work/Sprint Board", client: client)
        try await wait("the page to describe itself") { region(engine) != nil }

        let node = try XCTUnwrap(region(engine))
        XCTAssertEqual(node.key, "m:sb-board", "the region is the box that holds the patterns, not the page")
        let tree = try XCTUnwrap(engine.tree)
        XCTAssertTrue(tree.nodes.contains { $0.t?.contains("Anything not done") == true }, "the words after the region are still the page's")
        XCTAssertFalse(tree.nodes.contains { $0.k == "board" || $0.k == "cards" }, "nothing in the region was guessed at")

        let doc = try DPDocument(json: XCTUnwrap(node.dpml), sink: DPPageSink(engine: engine, key: node.key))
        let tasks = try XCTUnwrap(doc.collection("tasks"))
        XCTAssertEqual(tasks.items.count, 4)
        XCTAssertEqual(tasks.attrs["view"], "kanban-board")
        XCTAssertEqual(DPDerive.derive(tasks, measure: "count", whereClause: "status!=done"), 3)
        XCTAssertEqual(DPDerive.derive(tasks, measure: "sum:points", whereClause: "status!=done"), 10)

        // A card moved to Doing on the phone is moved on the page.
        let card = try XCTUnwrap(tasks.items.first { $0.id == "sb-i2" })
        doc.moveToGroup(card, field: "status", value: "doing")
        XCTAssertEqual(card.attrs["status"], "doing", "the phone shows the move at once")
        try await wait("the page to hold the move") { value(engine, "sb-i2", "status") == "doing" }

        // Opening a record is a look, and the page keeps it too.
        let od = try XCTUnwrap(doc.allNodes("overview-detail").first)
        doc.setAttr(od.id, "open", "sb-i2", look: true)
        try await wait("the page to hold the open record") {
            guard let json = region(engine)?.dpml, let d = try? DPDocument(json: json, sink: DPLogSink()) else { return false }
            return d.allNodes("overview-detail").first?.attrs["open"] == "sb-i2"
        }
        _ = client
    }

    /// Words with markup reach the phone with it (the reader adds `html`, and
    /// the page's base), and an edit on the phone keeps the markup on the page.
    func testWordsWithMarkupKeepItOnThePage() async throws {
        let client = DemoDriveClient()
        let engine = PageEngine(path: "Work/Sprint Board", client: client)
        try await wait("the page to describe itself") { region(engine) != nil }
        let node = try XCTUnwrap(region(engine))
        let json = try XCTUnwrap(node.dpml)
        let tree = try JSONDecoder().decode(DPTreeJSON.self, from: Data(json.utf8))
        XCTAssertFalse((tree.base ?? "").isEmpty, "the reader sends the page's base")

        let doc = try DPDocument(json: json, sink: DPPageSink(engine: engine, key: node.key))
        let tasks = try XCTUnwrap(doc.collection("tasks"))
        let card = try XCTUnwrap(tasks.items.first { $0.id == "sb-i1" })
        XCTAssertEqual(card.markup("notes"), "It loops after a <b>password reset</b>.")
        doc.setWords(card, try XCTUnwrap(tasks.field(named: "notes")), "It loops after a password reset in Safari.")
        if case .setInner? = doc.lastFiled {} else { XCTFail("an edit of words with markup files setInner: \(String(describing: doc.lastFiled))") }
        try await wait("the page to hold the edit with its bold") {
            guard let json = region(engine)?.dpml, let d = try? DPDocument(json: json, sink: DPLogSink()) else { return false }
            return d.collection("tasks")?.items.first { $0.id == "sb-i1" }?.markup("notes") == "It loops after a <b>password reset</b> in Safari."
        }
        _ = client
    }

    /// A line of words holding values, straight in <body>, is its own region:
    /// it reaches the phone whole (its words, its values in place, its when),
    /// and its values read the collection the board's region holds.
    func testALineOfWordsCountsAnotherRegion() async throws {
        let client = DemoDriveClient()
        let engine = PageEngine(path: "Work/Sprint Board", client: client)
        try await wait("the page to describe itself") { region(engine) != nil }
        func all(_ nodes: [PageNode]) -> [PageNode] { nodes.flatMap { ($0.k == "dpml" ? [$0] : []) + all($0.c ?? []) } }
        let regions = all(try XCTUnwrap(engine.tree).nodes)
        let board = try XCTUnwrap(regions.first { $0.key == "m:sb-board" })
        let lineNode = try XCTUnwrap(regions.first { $0.dpml?.contains("tasks are done") == true }, "the line is read as a region of its own")
        let shared = DPPageRegions()
        let boardDoc = try DPDocument(json: XCTUnwrap(board.dpml), sink: DPLogSink())
        let lineDoc = try DPDocument(json: XCTUnwrap(lineNode.dpml), sink: DPLogSink())
        shared.set(board.key, boardDoc)
        shared.set(lineNode.key, lineDoc)
        lineDoc.outside = { [weak lineDoc] id in shared.element(id, except: lineDoc) }
        let line = try XCTUnwrap(lineDoc.root.children.first)
        XCTAssertEqual(line.kind, "html")
        XCTAssertEqual(line.attrs["when"], "count(#tasks) > 0", "the line keeps its when")
        XCTAssertEqual(line.runs.compactMap(\.text).joined(), " of  tasks are done.", "the line keeps its words")
        let values = line.runs.compactMap(\.valueAttrs).map { DPValueView.text($0, doc: lineDoc) }
        XCTAssertEqual(values, ["1", "4"], "its values count #tasks in the board's region")
        XCTAssertTrue(lineDoc.shows(line), "its when reads the board's region too")
        _ = client
    }

    /// 2.3: who the person is is a look on the page's <body>, so every region
    /// of a page and the page's own kit read the same one: the reader sends
    /// the body's id, and the phone files me there, not on its region.
    func testMeIsFiledOnTheBody() async throws {
        let client = DemoDriveClient()
        let engine = PageEngine(path: "Work/Sprint Board", client: client)
        try await wait("the page to describe itself") { region(engine) != nil }
        let node = try XCTUnwrap(region(engine))
        let json = try XCTUnwrap(node.dpml)
        let tree = try JSONDecoder().decode(DPTreeJSON.self, from: Data(json.utf8))
        XCTAssertEqual(tree.body, "sb-body", "the reader sends the body's id")
        let doc = try DPDocument(json: json, sink: DPPageSink(engine: engine, key: node.key))
        XCTAssertNotEqual(doc.root.id, "sb-body", "the region is not the body")
        doc.setMe("Ada Kim")
        XCTAssertEqual(doc.me, "Ada Kim", "the phone shows it at once")
        func all(_ nodes: [PageNode]) -> [PageNode] { nodes.flatMap { ($0.k == "dpml" ? [$0] : []) + all($0.c ?? []) } }
        try await wait("every region of the page to read me from the body") {
            let regions = all(engine.tree?.nodes ?? [])
            return regions.count > 1 && regions.allSatisfy { r in (try? DPDocument(json: r.dpml ?? "", sink: DPLogSink()))?.me == "Ada Kim" }
        }
        _ = client
    }
}

import XCTest
@testable import Marble

/// What the translation lab checks with pictures, checked here by hand: a page
/// runs in the app's own web view, its parts arrive as native ones, and a
/// gesture on a native part lands on the page's element.
@MainActor
final class LabTests: XCTestCase {
    private let page = """
    <!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Lab</title><style>
    .top{display:flex;justify-content:space-between;align-items:center}.pills{display:flex;flex-wrap:wrap;gap:8px}.pill{display:inline-flex;border:1px solid #ccc;border-radius:99px;padding:4px 12px}
    .nums{display:flex;gap:30px}.nums b{display:block;font-size:28px}.nums span{font-size:13px}.pad{display:grid;grid-template-columns:repeat(2,1fr)}.pad button{height:80px}
    </style></head><body><main>
    <div class="pills" data-marble-id="who"><span class="pill" data-marble-id="a">Ines<button aria-label="Remove Ines">×</button></span><span class="pill" data-marble-id="b">Paul<button aria-label="Remove Paul">×</button></span></div>
    <div class="nums"><div><b>22</b><span>chapters</span></div><div><b>14</b><span>read</span></div><div><b>9</b><span>days</span></div></div>
    <section data-marble-id="s1"><div class="top"><h2>Later</h2><button data-marble-id="add">Add</button></div><p data-marble-id="p">Nothing chosen</p></section>
    <div class="pad" data-marble-id="pad" data-marble-phone="picture"><button>One</button><button>Two</button><button>Three</button><button>Four</button></div>
    </main><script>
    document.querySelector('.pills').addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') e.target.parentElement.remove(); });
    document.querySelector('.pad').addEventListener('click', (e) => { document.querySelector('p').textContent = 'Chose ' + e.target.textContent; });
    </script></body></html>
    """

    private func open() async throws -> PageEngine {
        try FileManager.default.createDirectory(at: LabFolder.cases, withIntermediateDirectories: true)
        try page.write(to: LabFolder.cases.appending(path: "Lab Test.html"), atomically: true, encoding: .utf8)
        let engine = PageEngine(path: "Lab/Lab Test", client: client)
        try await until("the page is read") { engine.tree != nil }
        return engine
    }
    private let client = DemoDriveClient()

    private func until(_ what: String, _ test: () -> Bool) async throws {
        for _ in 0..<200 { if test() { return }; try await Task.sleep(for: .milliseconds(100)) }
        XCTFail("Waited for: \(what)")
    }

    private func nodes(_ engine: PageEngine) -> [PageNode] {
        func all(_ list: [PageNode]) -> [PageNode] { list.flatMap { [$0] + all($0.c ?? []) } }
        return all(engine.tree?.nodes ?? [])
    }

    func testPartsArriveAndGesturesLand() async throws {
        let engine = try await open()
        let chips = try XCTUnwrap(nodes(engine).first { $0.k == "chips" })
        XCTAssertEqual(chips.items?.map { $0.t }, ["Ines", "Paul"])
        let stats = try XCTUnwrap(nodes(engine).first { $0.k == "stats" })
        XCTAssertEqual(stats.items?.map { $0.value }, ["22", "14", "9"])
        let section = try XCTUnwrap(nodes(engine).first { $0.k == "section" && $0.t == "Later" })
        XCTAssertEqual(section.side?.first?.t, "Add")

        // The chip's cross is the page's own button.
        let ines = try XCTUnwrap(chips.items?.first)
        XCTAssertTrue(ines.canRemove)
        engine.takeOut(ines)
        try await until("Ines is gone") { !self.nodes(engine).contains { ($0.items ?? []).contains { $0.t == "Ines" } } }

        // A tap on a live picture presses what stands there on the page.
        let pad = try XCTUnwrap(nodes(engine).first { $0.k == "island" })
        XCTAssertEqual(pad.live, true)
        XCTAssertEqual(pad.holds?.count, 4)
        await engine.act(pad.key, "tap", ["x": 0.75, "y": 0.75])
        try await until("the page says Four") { self.nodes(engine).contains { $0.t == "Chose Four" } }
    }

    /// A field of a kind the app doesn't know costs that field, or the part
    /// that needs it, and the rest of the page still opens.
    func testAPageSurvivesAFieldItCannotRead() throws {
        let json = """
        {"title":"T","tokens":{},"nodes":[
          {"k":"text","key":"a","t":"Before"},
          {"k":"list","key":"b","ticks":true,"items":[{"key":"b1","t":"One"},{"t":"No key"},{"t":"Nor here"},{"key":"b3","t":"Three"}]},
          {"key":"c","t":"No kind"},
          {"k":"text","key":"d","t":"After","h":"two"}]}
        """
        let (tree, dropped) = try PageTree.reading(Data(json.utf8))
        XCTAssertEqual(tree.nodes.map(\.key), ["a", "b", "d"])
        XCTAssertEqual(tree.nodes[1].items?.map(\.key), ["b1", "b3"])
        XCTAssertNil(tree.nodes[2].h)
        XCTAssertFalse(dropped.isEmpty)
        let whole = try PageTree.reading(Data(#"{"title":"T","tokens":{},"nodes":[{"k":"text","key":"a","t":"x"}]}"#.utf8))
        XCTAssertTrue(whole.dropped.isEmpty)
    }

    func testWholeWordsPickTheSymbol() {
        XCTAssertEqual(ActionSymbol.of("Add a job"), "plus")
        XCTAssertNil(ActionSymbol.of("Address"))
        XCTAssertNil(ActionSymbol.of("Running order"))
        // What it does comes first; a later word is only what it is about.
        XCTAssertNil(ActionSymbol.of("Recount the boxes with new labels"))
        XCTAssertEqual(ActionSymbol.of("Load more"), "ellipsis")
    }
}

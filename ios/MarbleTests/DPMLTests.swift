import SwiftUI
import XCTest
@testable import Marble

/// DPML 2 on the phone: every made-up app in Fixtures/DPML decodes, the phone
/// picks the same drawn form as the web for every width and context
/// (fits.json, written from vocab.mjs), derives the same numbers (derive.json,
/// from tree.mjs), and its gestures file Marble ops that undo.
final class DPMLTests: XCTestCase {
    private func url(_ name: String) throws -> URL {
        try XCTUnwrap(Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "Fixtures/DPML"), "Fixtures/DPML/\(name).json is in the app")
    }

    private func document(_ name: String) throws -> DPDocument {
        let sink = DPLogSink()
        sink.echo = false
        return try DPDocument(json: Data(contentsOf: url(name)), sink: sink)
    }

    /// today and now as the JavaScript answers pinned them, before any
    /// document opens: a derived collection of free times is worked out then.
    override func setUpWithError() throws {
        let pins = try JSONDecoder().decode(DPExprCases.self, from: Data(contentsOf: url("exprs")))
        DPExpr.todayOverride = pins.today
        DPExpr.nowOverride = pins.now
    }

    override func tearDown() {
        DPExpr.todayOverride = nil
        DPExpr.nowOverride = nil
    }

    func testEveryFixtureDecodes() throws {
        let names = try JSONDecoder().decode([String].self, from: Data(contentsOf: url("index")))
        XCTAssertTrue(Set(names).isSuperset(of: ["groceries", "reading", "sprint", "team", "pizza21", "usecases", "inbox", "calendar", "plan", "invoice", "checkout", "review", "habits", "files", "chat", "analytics", "notes", "settings21", "wishlist", "recipes", "hiring"]), "\(names)")
        for name in names {
            let doc = try document(name)
            XCTAssertFalse(doc.root.children.isEmpty, name)
        }
    }

    func testTheSameFitsAsTheWeb() throws {
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url("fits"))) as? [[String: Any]])
        XCTAssertGreaterThan(cases.count, 1000)
        var wrong = 0
        for c in cases {
            let ctx = c["ctx"] as? [String: Any] ?? [:]
            let got = DPVocab.fitFor(c["pattern"] as! String, c["dim"] as! String, c["value"] as! String, width: (c["width"] as! NSNumber).doubleValue,
                                     groups: (ctx["groups"] as? NSNumber)?.intValue ?? 1, columns: (ctx["columns"] as? NSNumber)?.intValue ?? 0,
                                     labels: (ctx["labels"] as? NSNumber)?.doubleValue ?? 0, overview: (ctx["overview"] as? NSNumber)?.doubleValue ?? 0,
                                     days: (ctx["days"] as? NSNumber)?.intValue ?? 0, cols: (ctx["cols"] as? NSNumber)?.intValue ?? 0, picked: (ctx["picked"] as? NSNumber)?.intValue ?? 0)
            if got != c["expect"] as? String { wrong += 1 }
        }
        XCTAssertEqual(wrong, 0, "fit cases that differ from vocab.mjs")
    }

    func testTheSameNumbersAsTheWeb() throws {
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url("derive"))) as? [[String: Any]])
        var docs: [String: DPDocument] = [:]
        for c in cases {
            let name = c["fixture"] as! String
            if docs[name] == nil { docs[name] = try document(name) }
            let d = docs[name]!
            // 2.3: a derived collection's records, and a sheet's cells.
            if c["kind"] as? String == "derived" {
                let got = d.collection(c["collection"] as? String)?.items ?? []
                let want = c["items"] as! [[String: Any]]
                XCTAssertEqual(got.map { $0.key ?? "" }, want.map { $0["key"] as? String ?? "" }, "\(name) #\(c["collection"]!)")
                XCTAssertEqual(got.map(\.attrs), want.map { $0["a"] as? [String: String] ?? [:] }, "\(name) #\(c["collection"]!)")
                continue
            }
            if c["kind"] as? String == "sheet" {
                let node = try XCTUnwrap(d.node(c["sheet"] as! String))
                let sheet = DPXSheet(cells: node.cells.map { .init(at: $0.at, text: $0.text, calc: $0.calc) }, page: { d.pageTarget($0) })
                for (at, w) in c["cells"] as! [String: Any] {
                    switch sheet.cell(at) {
                    case .null: XCTAssertTrue(w is NSNull, "\(name) \(at)")
                    case .num(let n): XCTAssertEqual((w as? NSNumber)?.doubleValue ?? .nan, n, accuracy: 1e-9, "\(name) \(at)")
                    case .str(let s): XCTAssertEqual(w as? String, s, "\(name) \(at)")
                    case let v: XCTFail("\(name) \(at): \(v)")
                    }
                }
                continue
            }
            let got = DPDerive.derive(d.collection(c["collection"] as? String), measure: c["measure"] as! String, whereClause: c["where"] as? String, page: { d.pageTarget($0) })
            let want = (c["expect"] as? NSNumber)?.doubleValue
            if let want { XCTAssertEqual(got ?? .nan, want, accuracy: 1e-9, "\(c)") } else { XCTAssertNil(got, "\(c)") }
        }
    }

    func testGesturesFileOpsThatUndo() throws {
        let doc = try document("sprint")
        let sink = doc.sink as! DPLogSink
        let tasks = try XCTUnwrap(doc.collection("#tasks"))
        let first = tasks.items[0]
        doc.moveToGroup(first, field: "status", value: "done")
        XCTAssertEqual(sink.filed.last?.op, .setAttr(id: first.id, name: "status", value: "done"))
        XCTAssertEqual(DPDerive.derive(tasks, measure: "count", whereClause: "status!=done"), 1)
        doc.undo()
        XCTAssertEqual(first.attrs["status"], "doing")
        let added = try XCTUnwrap(doc.addItem(to: tasks))
        doc.setWords(added, try XCTUnwrap(tasks.field(named: "title")), "From the phone")
        XCTAssertEqual(added.words("title"), "From the phone")
        if case let .insert(parent, _, html)? = sink.filed.first(where: { if case .insert = $0.op { return true } else { return false } })?.op {
            XCTAssertEqual(parent, tasks.id)
            XCTAssertTrue(html.hasPrefix("<dp-item"), html)
        } else {
            XCTFail("adding files an insert")
        }
        doc.remove(added)
        doc.undo()
        XCTAssertEqual(tasks.items.last?.words("title"), "From the phone")
    }

    func testABoardBesideItsDetailNeedsRoomForBoth() {
        let board = DPVocab.firstNeed("collection", "view", "kanban-board", groups: 3)
        XCTAssertEqual(DPVocab.fitFor("overview-detail", "open-in", "side-by-side", width: 1194, overview: board), "side-by-side")
        XCTAssertEqual(DPVocab.fitFor("overview-detail", "open-in", "side-by-side", width: 1000, overview: board), "dialog")
        XCTAssertEqual(DPVocab.fitFor("overview-detail", "open-in", "side-by-side", width: 393, overview: board), "push")
        XCTAssertEqual(DPVocab.fitFor("collection", "view", "data-table", width: 393, columns: 3), "stacked")
        XCTAssertEqual(DPVocab.fitFor("app", "nav", "sidebar", width: 393), "tab-bar")
    }

    /// 2.1: every calc, when and where in the fixtures gives the JavaScript's answer.
    func testTheSameExpressionsAsTheWeb() throws {
        let cases = try JSONDecoder().decode(DPExprCases.self, from: Data(contentsOf: url("exprs")))
        XCTAssertGreaterThan(cases.cases.count, 1000)
        var docs: [String: DPDocument] = [:]
        for c in cases.cases where docs[c.fixture] == nil { docs[c.fixture] = try document(c.fixture) }
        let wrong = cases.run(docs)
        XCTAssertEqual(wrong.count, 0, wrong.prefix(10).joined(separator: "\n"))
    }

    /// 2.1 gestures: a pick-one turns the other off in one step, nested
    /// records take ops, an action sets and undoes, a step is kept.
    func testTwoOneGestures() throws {
        let pz = try document("pizza21")
        let buy = try XCTUnwrap(pz.collection("#buy"))
        let flour = try XCTUnwrap(buy.items.first { $0.words("title") == "00 flour" })
        let opts = try XCTUnwrap(flour.sub["options"])
        let other = try XCTUnwrap(opts.items.first { !$0.has("picked") })
        pz.toggle(other, "picked")
        XCTAssertEqual(opts.items.filter { $0.has("picked") }.map(\.id), [other.id])
        XCTAssertEqual(DPExpr.num(pz.calcValue(flour, try XCTUnwrap(buy.field(named: "price")))), 4.5)
        pz.undo()
        XCTAssertFalse(other.has("picked"))
        let added = try XCTUnwrap(pz.addItem(to: opts, words: "Corner shop"))
        XCTAssertEqual(added.words("title"), "Corner shop")
        XCTAssertTrue(pz.html(of: flour).contains("Corner shop"))
        let ib = try document("inbox")
        let mail = try XCTUnwrap(ib.collection("#mail"))
        let archive = try XCTUnwrap(mail.actions.first { $0.attrs["label"] == "Archive" })
        let m0 = mail.items[0]
        ib.run(archive, on: m0)
        XCTAssertTrue(m0.has("archived"))
        ib.undo()
        XCTAssertFalse(m0.has("archived"))
        let co = try document("checkout")
        let steps = try XCTUnwrap(co.allNodes("steps").first)
        XCTAssertEqual(co.missing(in: steps.children[1]).count, 4)
        co.step(steps, to: steps.children[1])
        XCTAssertEqual(steps.attrs["current"], steps.children[1].id)
        XCTAssertEqual(DPVocab.fitFor("collection", "view", "matrix", width: 393, days: 14), "matrix-week")
        XCTAssertEqual(DPVocab.fitFor("collection", "view", "matrix", width: 820, days: 14), "matrix")
    }

    /// 2.2: a set value in parentheses is an expression on the record; a
    /// new record takes its collection's where; referrers; shown.
    func testTwoTwo() throws {
        let lib = try document("library")
        let loans = try XCTUnwrap(lib.collection("#loans"))
        let renew = try XCTUnwrap(loans.actions.first { ($0.attrs["set"] ?? "").contains("(") })
        let l0 = try XCTUnwrap(loans.items.first { $0.attrs["due"] != nil })
        let due0 = try XCTUnwrap(l0.attrs["due"])
        lib.run(renew, on: l0)
        XCTAssertEqual(l0.attrs["due"], DPExpr.isoOf(DPExpr.dayOf(due0) + 14))
        lib.undo()
        XCTAssertEqual(l0.attrs["due"], due0)
        let members = try XCTUnwrap(lib.collection("#members"))
        let m1 = try XCTUnwrap(members.items.first { $0.key == "m1" })
        let refs = lib.referrers(m1, try XCTUnwrap(members.field(named: "loans")))
        XCTAssertTrue(refs.allSatisfy { $0.attrs["member"] == "m1" && !$0.has("returned") })
        let sm = try document("samples")
        let boxes = try XCTUnwrap(sm.collection("#boxes"))
        sm.setAttr(sm.allNodes("overview-detail")[0].id, "open", boxes.items[1].id, look: true)
        let added = try XCTUnwrap(sm.addItem(to: try XCTUnwrap(sm.collection("#samples")), attrs: [("row", "2"), ("col", "3")]))
        XCTAssertEqual(added.attrs["box"], boxes.items[1].refKey)
        XCTAssertEqual(DPDocument.setTerms("due=(today + 3) done"), ["due=(today + 3)", "done"])
    }

    // MARK: what used to fall back on the phone

    /// `shown` counts what the collection shows now: its where, the person's
    /// filter, and the words in its search box, as on the web.
    @MainActor func testShownFollowsTheSearch() throws {
        let doc = try document("moving")
        let boxes = try XCTUnwrap(doc.collection("#boxes"))
        let stat = try XCTUnwrap(doc.allNodes("stat").first { $0.attrs["shown"] != nil })
        XCTAssertEqual(DPValueView.text(stat.attrs, doc: doc), "6")
        doc.searches[boxes.id] = "paint"
        XCTAssertEqual(DPValueView.text(stat.attrs, doc: doc), "1", "the search box narrows what shown counts")
        doc.searches[boxes.id] = "DRAWER"
        XCTAssertEqual(doc.visible(boxes).map { $0.words("title") }, ["Plan drawers"], "any case, in the fields search names (notes too)")
        doc.searches[boxes.id] = "o"
        doc.setFilter(boxes, "room", "office")
        XCTAssertEqual(DPValueView.text(stat.attrs, doc: doc), "3", "the filter and the search together")
        XCTAssertEqual(DPCollectionReading(node: boxes, width: 393, doc: doc).items.count, 3, "the list draws what the stat counts")
        // A view of the same records follows the collection's own box, and draws none of its own.
        let lens = try XCTUnwrap(doc.allNodes("view").first)
        let lensReading = DPCollectionReading(node: boxes, width: 393, doc: doc, lens: lens)
        XCTAssertEqual(lensReading.items.count, 3)
        XCTAssertNil(lensReading.attrs["search"])
        doc.searches[boxes.id] = nil
        doc.setFilter(boxes, "room", nil)
        XCTAssertEqual(DPValueView.text(stat.attrs, doc: doc), "6")
    }

    /// `unique`: a gesture that would leave two records holding the same values
    /// is put back, nothing is filed, and the person is told which record has them.
    func testUniqueIsKeptOnThePhone() throws {
        let gr = try document("grades")
        let sink = gr.sink as! DPLogSink
        let scores = try XCTUnwrap(gr.collection("#scores"))
        let filed = sink.filed.count
        XCTAssertNil(gr.addItem(to: scores, attrs: [("student", "ada"), ("work", "a1")]))
        XCTAssertEqual(scores.items.count, 5)
        XCTAssertEqual(sink.filed.count, filed, "nothing filed")
        XCTAssertEqual(gr.refusal, "Another record already has this student and assignment.")
        XCTAssertFalse(gr.canUndo)
        gr.refusal = nil
        // An empty cell of the grid still adds the record that belongs there.
        let added = try XCTUnwrap(gr.addItem(to: scores, attrs: [("student", "grace"), ("work", "a2")]))
        XCTAssertEqual(scores.items.count, 6)
        XCTAssertNil(gr.refusal)
        if case let .insert(parent, _, html)? = sink.filed.last?.op {
            XCTAssertEqual(parent, scores.id)
            XCTAssertTrue(html.contains("student=\"grace\"") && html.contains("work=\"a2\""), html)
        } else { XCTFail("an empty cell's add files an insert") }
        // Moving a record onto another's values is refused, and it keeps its own.
        gr.setAttr(added.id, "work", "a1")
        XCTAssertEqual(added.attrs["work"], "a2")
        XCTAssertEqual(gr.refusal, "Another record already has this student and assignment.")
        gr.refusal = nil
        gr.setAttr(added.id, "score", "77")
        XCTAssertEqual(added.attrs["score"], "77", "a field unique does not name is free")
        // A pair the file already holds does not block other edits to it.
        gr.apply(.insert(parentID: scores.id, beforeID: nil, html: "<dp-item data-marble-id=\"dup1\" student=\"ada\" work=\"a1\" score=\"50\"></dp-item>"))
        gr.setAttr("dup1", "score", "51")
        XCTAssertEqual(gr.item("dup1")?.attrs["score"], "51")
        XCTAssertNil(gr.refusal)

        // A freezer box: an empty cell adds a sample in the open box; a taken one is refused.
        let sm = try document("samples")
        let boxes = try XCTUnwrap(sm.collection("#boxes")), samples = try XCTUnwrap(sm.collection("#samples"))
        sm.setAttr(sm.allNodes("overview-detail")[0].id, "open", boxes.items[0].id, look: true)
        let s1 = try XCTUnwrap(sm.addItem(to: samples, attrs: [("row", "2"), ("col", "4")]))
        XCTAssertEqual(s1.attrs["box"], boxes.items[0].refKey)
        XCTAssertNil(sm.addItem(to: samples, attrs: [("row", "1"), ("col", "1")]))
        XCTAssertEqual(sm.refusal, "S-0141 already has this box and row and column.")
    }

    /// A chart's bar pressed files the look the filter menu files (`filtered`
    /// on the collection), and pressed again clears it. The chart keeps every bar.
    @MainActor func testABarPressFilters() throws {
        let an = try document("analytics")
        let sink = an.sink as! DPLogSink
        let sales = try XCTUnwrap(an.collection("#sales"))
        let month = try XCTUnwrap(sales.field(named: "month"))
        let october = sales.items.filter { $0.attrs["month"]?.hasPrefix("2026-10") == true }
        XCTAssertEqual(DPDocument.filterValue(of: october, field: month), "2026-10-01", "a month's bar holds one date")
        XCTAssertNil(DPDocument.filterValue(of: sales.items, field: month), "a bar of several values is not pressable")
        an.toggleFilter(sales, "month", "2026-10-01")
        XCTAssertEqual(sink.filed.last?.op, .setAttr(id: sales.id, name: "filtered", value: "month=2026-10-01"))
        XCTAssertEqual(sink.filed.last?.look, true, "a look, not undone")
        XCTAssertFalse(an.canUndo)
        let reading = DPCollectionReading(node: sales, width: 393, doc: an)
        XCTAssertEqual(reading.items.count, 2, "the records show October's orders")
        XCTAssertEqual(reading.items(ignoringFilterOn: "month").count, 6, "the chart keeps every bar")
        an.setFilter(sales, "region", "east")
        XCTAssertEqual(sales.attrs["filtered"], "month=2026-10-01 region=east")
        XCTAssertEqual(DPCollectionReading(node: sales, width: 393, doc: an).items.count, 1)
        an.toggleFilter(sales, "month", "2026-10-01")
        XCTAssertEqual(sales.attrs["filtered"], "region=east", "pressed again, the bar's filter clears")
        // A choice's bar, from a view of the records.
        let mv = try document("moving")
        let boxes = try XCTUnwrap(mv.collection("#boxes"))
        DPMLGallery.perform("bar=studio", on: mv)
        XCTAssertEqual(boxes.attrs["filtered"], "room=studio")
        XCTAssertEqual(mv.visible(boxes).count, 2)
        DPMLGallery.perform("bar=studio", on: mv)
        XCTAssertNil(boxes.attrs["filtered"])
    }

    /// Bold, italics, links and code reach the phone; typing keeps the markup
    /// of what was not changed (setInner), and undo brings it back.
    func testWordsKeepTheirMarkup() throws {
        let doc = try document("moving")
        let sink = doc.sink as! DPLogSink
        let boxes = try XCTUnwrap(doc.collection("#boxes"))
        let notes = try XCTUnwrap(boxes.field(named: "notes"))
        let paints = try XCTUnwrap(boxes.items.first { $0.words("title") == "Paints and brushes" })
        let html = "Wrap the <b>wet palettes</b> in film, and <i>do not</i> stack anything on them."
        XCTAssertEqual(paints.markup("notes"), html)
        let drawn = DPInline.attributed(DPInline.runs(html))
        XCTAssertTrue(drawn.runs.contains { $0.inlinePresentationIntent == .stronglyEmphasized && String(drawn[$0.range].characters) == "wet palettes" })
        doc.setWords(paints, notes, paints.words("notes") + " Ask first.")
        let id = try XCTUnwrap(paints.texts["notes"]?.id)
        XCTAssertEqual(sink.filed.last?.op, .setInner(id: id, html: "Wrap the <b>wet palettes</b> in film, and <i>do not</i> stack anything on them. Ask first."))
        doc.undo()
        XCTAssertEqual(sink.filed.last?.op, .setInner(id: id, html: html))
        XCTAssertEqual(paints.markup("notes"), html)
        doc.setWords(paints, notes, "Nothing special.")
        XCTAssertEqual(sink.filed.last?.op, .setText(id: id, text: "Nothing special."), "no markup left: setText")
        doc.undo()
        XCTAssertEqual(paints.markup("notes"), html, "undo puts the markup back")
        let printer = try XCTUnwrap(boxes.items.first { $0.words("title") == "Printer" })
        XCTAssertEqual(DPInline.runs(try XCTUnwrap(printer.markup("notes"))).first { $0.href != nil }?.href, "https://example.org/printer")
        // A document's block.
        let block = try XCTUnwrap(doc.allNodes("document").first?.children.first { $0.html?.contains("<code>4471</code>") == true })
        doc.setBlockWords(block, (block.text ?? "") + " Thanks, Marta.")
        if case let .setInner(bid, h)? = sink.filed.last?.op {
            XCTAssertEqual(bid, block.id)
            XCTAssertTrue(h.hasSuffix("<code>4471</code>. Thanks, Marta."), h)
            XCTAssertTrue(h.contains("<a href=\"https://example.org/permits\">online</a>"), h)
        } else { XCTFail("a block with markup files setInner") }
        // A removed record comes back with its markup.
        doc.remove(paints)
        doc.undo()
        XCTAssertEqual(boxes.items.first { $0.id == paints.id }?.markup("notes"), html)
    }

    /// A plan's picture: its src resolves against the page's base, and a data
    /// URL is drawn at once.
    @MainActor func testAPlanDrawsItsPicture() throws {
        let doc = try document("moving")
        let furniture = try XCTUnwrap(doc.collection("#furniture"))
        let url = try XCTUnwrap(doc.resolve(furniture.attrs["background"]))
        XCTAssertEqual(url.scheme, "data")
        XCTAssertNotNil(DPPictureImage<EmptyView, EmptyView>.local(url), "the picture decodes")
        doc.base = URL(string: "https://drive.example/a/Work/")
        XCTAssertEqual(doc.resolve("plans/floor plan.png")?.absoluteString, "https://drive.example/a/Work/plans/floor%20plan.png")
        XCTAssertEqual(doc.resolve("/a/Home/plan.png")?.absoluteString, "https://drive.example/a/Home/plan.png")
        XCTAssertEqual(doc.resolve("https://example.org/p.png")?.absoluteString, "https://example.org/p.png")
    }

    // MARK: 2.3

    /// Every dp-picture in the examples, filled for its first records (and
    /// forms) as the web kit's fillPicture() fills it (pictures.json).
    func testTheSamePicturesAsTheWeb() throws {
        func same(_ n: DPSVGNode?, _ j: Any?) -> Bool {
            guard let n, let d = j as? [String: Any] else { return n == nil && (j == nil || j is NSNull) }
            guard n.tag == d["tag"] as? String, n.attrs == (d["a"] as? [String: String] ?? [:]), n.text == d["text"] as? String else { return false }
            let kids = d["c"] as? [Any] ?? []
            return n.children.count == kids.count && zip(n.children, kids).allSatisfy { same($0, $1) }
        }
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url("pictures"))) as? [[String: Any]])
        XCTAssertGreaterThan(cases.count, 10)
        var docs: [String: DPDocument] = [:]
        for c in cases {
            let name = c["fixture"] as! String
            if docs[name] == nil { docs[name] = try document(name) }
            let doc = docs[name]!
            var got: DPSVGNode? = nil
            if let f = c["form"] as? String, let pid = c["picture"] as? String, let form = doc.node(f), let pic = doc.node(pid)?.picture {
                got = doc.filled(pic, scope: doc.scope(ofForm: form))
            } else if let id = c["item"] as? String, let it = doc.item(id), let col = doc.collection(of: it), let pic = doc.picture(of: col) {
                got = doc.filled(pic, scope: doc.scope(of: it))
            }
            XCTAssertTrue(same(got, c["svg"]), "\(name) \(c["item"] ?? c["form"] ?? "")")
        }
    }

    /// me, a ref reading the record it names, a sheet's cell from the page,
    /// and records worked out from records, drawn but never edited.
    func testTwoThree() throws {
        let trip = try document("trip23")
        if case .null = trip.value("me", in: trip.pageScope) {} else { XCTFail("nobody has said who they are yet") }
        XCTAssertTrue(DPExpr.truthy(trip.value("me != \"Ada Kim\"", in: trip.pageScope)), "while me is empty, nothing is theirs")
        trip.root.attrs["me"] = "Ada Kim"
        if case .str(let me) = trip.value("me", in: trip.pageScope) { XCTAssertEqual(me, "Ada Kim") } else { XCTFail("me is the body's me") }
        let settle = try XCTUnwrap(trip.allNodes("collection").first { $0.attrs["derive"]?.hasPrefix("settle") == true })
        XCTAssertFalse(settle.items.isEmpty)
        XCTAssertTrue(settle.items.allSatisfy(\.isDerived))
        XCTAssertEqual(trip.collection(of: settle.items[0])?.id, settle.id, "a derived record belongs to its derived collection")
        // A ref reads the record it names.
        if let costs = trip.allNodes("collection").first(where: { $0.field(named: "payer")?.type == "ref" }), let c0 = costs.items.first {
            let v = trip.value("payer.title", in: try XCTUnwrap(trip.scope(of: c0)))
            XCTAssertNotNil(DPExpr.display(v), "payer.title reads the payer's title")
        }
        let budget = try document("budget")
        let sheet = try XCTUnwrap(budget.allNodes("sheet").first)
        let id = try XCTUnwrap(sheet.attrs["id"])
        let cell = try XCTUnwrap(sheet.cells.first { $0.calc != nil })
        XCTAssertNotNil(DPExpr.num(budget.value("#\(id).\(cell.at)", in: budget.pageScope)), "#\(id).\(cell.at) reads the sheet")
    }

    /// 2.3's parts as the document holds them: a thread's replies, folds and
    /// anchors, reactions, me on a live page's body, a place, files, sounds
    /// and code, suggest, the palette and the tour (the Linux check holds the
    /// same, in swift/check/main.swift).
    func testTwoThreeParts() throws {
        func open(_ n: String) throws -> (DPDocument, DPLogSink) { let s = DPLogSink(); s.echo = false; return (try DPDocument(json: Data(contentsOf: url(n)), sink: s), s) }
        func check(_ ok: Bool, _ what: @autoclosure () -> String, line: UInt = #line) { XCTAssertTrue(ok, what(), line: line) }
        let now = try XCTUnwrap(DPExpr.nowOverride)
        let (rv, rvSink) = try open("review23")
        let comments = rv.collection("comments")!
        let tf = rv.threadFields(comments)
        check(tf.reply?.name == "re" && tf.resolve?.name == "resolved" && tf.on?.name == "about" && tf.resolver?.name == "resolved-by" && tf.reactions.map(\.name) == ["reacts"], "a thread's fields")
        let entries = rv.threadEntries(comments, items: comments.items, fields: tf)
        check(entries.map { $0.item.key ?? "" } == ["c1", "c2", "c3", "c4", "c5"] && entries.map(\.depth) == [0, 1, 0, 1, 0], "replies nest under what they answer: \(entries.map { "\($0.item.key ?? "")/\($0.depth)" })")
        check(entries.filter(\.hidden).map { $0.item.key ?? "" } == ["c4"], "a resolved thread folds its replies")
        check(DPDocument.commentCounts(entries) == ["b-who": 2, "b-flow": 2, "b-price": 1], "comments per block: \(DPDocument.commentCounts(entries))")
        let byKey = { (k: String) in comments.items.first { $0.key == k }! }
        let c1 = byKey("c1"), c3 = byKey("c3"), c5 = byKey("c5")
        check(rv.resolvedBy(c3, in: comments, tf) == "Jun Lee", "who resolved a thread")
        check(rv.anchorWords(tf.on!, "b-price").hasPrefix("Do we show the price"), "an anchor reads as its block's words")
        rv.showComments(on: "b-price", in: comments)
        check(rv.threadEntries(comments, items: comments.items, fields: tf).filter { !$0.hidden }.map { $0.item.key ?? "" } == ["c5"], "a mark pressed shows only its comments")
        rv.showComments(on: nil, in: comments)
        rv.reply(to: c1, in: comments)
        let n0 = comments.items.count
        check(!rv.send("Commuters it is.", in: comments) && rv.waitingForMe != nil && comments.items.count == n0, "a thread with no me asks who the person is first")
        rv.setMe("Ada Kim")
        let reply = comments.items.last!
        check(comments.items.count == n0 + 1 && reply.attrs["re"] == "c1" && reply.attrs["who"] == "Ada Kim" && reply.attrs["at"] == now && reply.words("title") == "Commuters it is." && reply.key != nil, "a reply files the reply field, who and when: \(reply.attrs)")
        check(rvSink.filed.first?.look == true && rvSink.filed.first?.op == .setAttr(id: rv.bodyID, name: "me", value: "Ada Kim"), "me is a look on the body")
        check(rv.replyTo[comments.id] == nil, "the reply line clears once sent")
        rv.showComments(on: "b-price", in: comments)
        rv.send("Before, as Jun says.", in: comments)
        check(comments.items.last?.attrs["about"] == "b-price" && comments.items.last?.attrs["re"] == nil, "a comment sent while a block's comments show is about that block")
        rv.showComments(on: nil, in: comments)
        rv.resolve(c5, in: comments)
        check(c5.has("resolved") && c5.attrs["resolved-by"] == "Ada Kim", "Resolve fills resolved-by with me")
        rv.undo()
        check(!c5.has("resolved") && c5.attrs["resolved-by"] == nil, "and one undo takes both back")
        rv.reopen(c3, in: comments)
        check(!c3.has("resolved") && c3.attrs["resolved-by"] == nil, "Reopen clears who resolved it")
        let rf = comments.field(named: "reacts")!
        rv.toggleReaction(c1, rf, "agree")
        check(c1.attrs["reacts"] == "agree:Jun Lee,Ada Kim", "a reaction adds the person's own: \(c1.attrs["reacts"] ?? "nil")")
        rv.toggleReaction(c1, rf, "thanks")
        rv.toggleReaction(c1, rf, "agree")
        check(c1.attrs["reacts"] == "agree:Jun Lee|thanks:Ada Kim" && rvSink.filed.last?.op == .setAttr(id: c1.id, name: "reacts", value: "agree:Jun Lee|thanks:Ada Kim"), "and takes it back, the whole value filed: \(c1.attrs["reacts"] ?? "nil")")
        check(DPReactions.write(rf, DPReactions.parse("thanks:Ada|agree:Jun")) == "agree:Jun|thanks:Ada" && DPReactions.toggled(rf, "agree:Ada Kim", "agree", me: "Ada Kim") == nil, "reactions keep their options' order; none left is none")
        // An assistant's thread: its own me, and its brief handed on.
        let (asst, _) = try open("assistant")
        let chat = asst.collection("chat")!
        check(asst.send("Shorter, please.", in: chat) && chat.items.last?.attrs["who"] == "me" && asst.lastRun == chat.attrs["run"], "a thread's run is handed on when a message is sent")
        check(asst.allNodes("suggest").first?.options.map(\.value) == ["Make the headlines shorter", "Try a darker accent", "Add the yearly price"], "dp-suggest's options")
        // A live page's tree names its body: me goes there.
        var tree = try JSONSerialization.jsonObject(with: Data(contentsOf: url("approvals"))) as! [String: Any]
        tree["body"] = "pg-body"
        let liveSink = DPLogSink(); liveSink.echo = false
        let live = try DPDocument(json: JSONSerialization.data(withJSONObject: tree), sink: liveSink)
        live.setMe("Jun Lee")
        check(live.bodyID == "pg-body" && liveSink.filed.first?.op == .setAttr(id: "pg-body", name: "me", value: "Jun Lee") && live.me == "Jun Lee", "on a live page me is filed on the body")
        // Places.
        check(DPPlaceField.shown("47.6141,-122.3270") == "47.6141, -122.3270" && DPPlaceField.value(lat: " 47.62 ", lng: "-122.35") == "47.62,-122.35" && DPPlaceField.value(lat: "91", lng: "0") == nil && DPPlaceField.parse("a,b") == nil, "places")
        // Files and code.
        let (sn, snSink) = try open("snippets")
        let snips = sn.collection("snippets")!
        let att = snips.field(named: "attachment")!, code = snips.field(named: "code")!
        check(code.isWords && att.isMedia && !att.isScalar, "code is words, a file is media")
        let s0 = snips.items[0]
        let m0 = s0.media["attachment"]!
        check(m0.tag == "a" && m0.src == "media/sample-log.txt", "a file field's element")
        check(DPDocument.fileName("/drive/file?path=Work%2Fnotes%201.txt") == "notes 1.txt" && DPDocument.fileName("media/a.csv?v=2") == "a.csv", "a file's name")
        sn.setMedia(s0, att, href: "/drive/file?path=x%2Fy.csv", name: "y.csv")
        check(s0.media["attachment"]?.src == "/drive/file?path=x%2Fy.csv" && s0.media["attachment"]?.text == "y.csv" && snSink.filed.suffix(2).map(\.op) == [.setAttr(id: m0.id, name: "href", value: "/drive/file?path=x%2Fy.csv"), .setText(id: m0.id, text: "y.csv")], "a new file sets the element's href and name")
        sn.undo()
        check(s0.media["attachment"]?.src == "media/sample-log.txt" && s0.media["attachment"]?.text == "sample-log.txt", "and undo puts them back")
        let fresh = sn.addItem(to: snips)!
        sn.setMedia(fresh, att, href: "a.txt", name: "a.txt")
        if case let .insert(parent, _, html)? = snSink.filed.last?.op { check(parent == fresh.id && html.contains(#"field="attachment" href="a.txt">a.txt</a>"#), "a record with no file gets the element: \(html)") } else { check(false, "insert a file element") }
        check(fresh.media["attachment"]?.src == "a.txt", "the element is the record's")
        sn.undo()
        check(fresh.media["attachment"] == nil, "and undone")
        sn.setWords(fresh, code, "def f():\n  return 1")
        if case let .insert(_, _, html)? = snSink.filed.last?.op { check(html.hasPrefix("<pre ") && html.contains("def f():\n  return 1"), "code is inserted in a pre: \(html)") } else { check(false, "insert code") }
        check(fresh.words("code") == "def f():\n  return 1", "code keeps its lines: \(fresh.words("code"))")
        let s2 = snips.items[2]
        sn.remove(s2)
        sn.undo()
        check(snips.items.first { $0.id == s2.id }?.media["attachment"]?.src == "media/orders-sample.csv", "a removed record comes back with its file")
        let (mu, _) = try open("music")
        let tracks = mu.collection("tracks")!
        let track = tracks.items[0]
        check(track.media["clip"]?.tag == "audio", "a sound's element")
        mu.setMedia(track, tracks.field(named: "clip")!, href: "b.wav", name: "b.wav")
        check(track.media["clip"]?.src == "b.wav", "a new sound sets its src")
        // Suggest, the palette and the tour.
        let (ob, obSink) = try open("onboard")
        check(ob.suggestValues("#companies", typed: "nor") == ["Northwind Press"], "suggest: titles")
        check(ob.suggestValues("#people", typed: "a") == ["Ana Ruiz", "Chloe Martin", "Dev Patel", "Erin Walsh"], "suggest: those that start with it first: \(ob.suggestValues("#people", typed: "a"))")
        check(ob.suggestValues("#people.company", typed: "press") == ["Northwind Press"] && ob.suggestValues("#people.company", typed: "northwind press").isEmpty, "suggest: a field's values, once each, not what is typed")
        let app = ob.allNodes("app").first!, tour = ob.allNodes("tour").first!
        let places = app.children.filter { $0.kind == "place" }
        check(ob.tips(of: tour).count == 3, "a tour's tips")
        ob.showTip(tour, 2)
        check(ob.touring == DPTouring(tour: tour.id, at: 2) && app.attrs["current"] == places[1].id && obSink.filed.last?.look == true, "a tip in another place goes there (a look)")
        ob.endTour(tour, file: true)
        check(ob.touring == nil && tour.attrs["seen"] == "" && obSink.filed.last?.look == true, "Done files seen, a look")
        ob.tourAgain(tour)
        check(tour.attrs["seen"] == nil, "Show the tour again takes it back")
        let entries2 = ob.paletteEntries(app)
        check(entries2.filter { $0.kind == .places }.map(\.label) == ["People", "Companies", "Follow-ups"], "the palette's places")
        check(entries2.contains { $0.kind == .records && $0.label == "Ana Ruiz" && $0.hint == "People" } && entries2.contains { $0.kind == .actions && $0.label == "Draft follow-ups to leads" }, "its records and actions")
        check(!entries2.contains { $0.label.hasPrefix("Log a call today") }, "an action on one record waits for an open record")
        check(DPDocument.paletteResults(entries2, query: "lumen").first?.label == "Lumen Clinic" && DPDocument.paletteRank("Harbor Bakery", "bak") == 3, "the palette ranks")
        let dev = DPDocument.paletteResults(entries2, query: "dev").first { $0.kind == .records }!
        ob.paletteQuery = "dev"
        ob.runPalette(dev)
        let od = ob.allNodes("overview-detail").first!
        check(ob.paletteQuery == nil && od.attrs["open"] == ob.collection("people")!.items.first { $0.words("title") == "Dev Patel" }!.id && ob.currentPlace(app) === places[0], "a record chosen opens where it is")
    }

    /// A tip sits under its part when it fits, else over it, else at the foot.
    @MainActor func testATipSitsBesideItsPart() {
        let card = CGSize(width: 300, height: 150), size = CGSize(width: 390, height: 800)
        XCTAssertEqual(DPTourCard.place(CGRect(x: 20, y: 100, width: 350, height: 200), card: card, in: size, top: 0, bottom: 800).side, "below")
        XCTAssertEqual(DPTourCard.place(CGRect(x: 20, y: 600, width: 350, height: 100), card: card, in: size, top: 0, bottom: 800).side, "above")
        XCTAssertEqual(DPTourCard.place(CGRect(x: 20, y: 50, width: 350, height: 700), card: card, in: size, top: 0, bottom: 800).side, "inside")
        XCTAssertEqual(DPTourCard.place(nil, card: card, in: size, top: 0, bottom: 800).side, "inside", "a part not drawn: the tip at the foot")
        let below = DPTourCard.place(CGRect(x: 300, y: 100, width: 80, height: 40), card: card, in: size, top: 0, bottom: 800)
        XCTAssertEqual(below.y, 152)
        XCTAssertEqual(below.x, 82, "kept inside the screen")
    }

    /// 2.3's views: compare, graph, timeline, slots, map, player and stories
    /// decide what the web kit decides and file the same ops.
    func testTwoThreeViews() throws {
        let pl = try document("plans")
        let plans = try XCTUnwrap(pl.collection("#plans"))
        XCTAssertEqual(DPCollectionReading(node: plans, width: 390, doc: pl).drawn, "compare-one", "three plans need 650 points")
        XCTAssertEqual(DPCollectionReading(node: plans, width: 700, doc: pl).drawn, "compare")
        XCTAssertTrue(DPViewGestures.perform("out=starter", on: pl))
        XCTAssertEqual(plans.attrs["picked"], "team business")
        XCTAssertEqual(DPCollectionReading(node: plans, width: 500, doc: pl).drawn, "compare", "two columns fit in 480")
        let rows = DPCompare.rowFields(plans, show: plans.names("show"))
        let cols = DPCompare.columns(plans, attrs: plans.attrs, shown: pl.shown(plans))
        let differs = DPCompare.differs(rows, cols, doc: pl)
        let history = try XCTUnwrap(rows.firstIndex { $0.name == "history" })
        XCTAssertFalse(differs[history], "both keep a year of history")
        XCTAssertTrue(differs[0], "their prices differ")

        let fl = try document("flow")
        let steps = try XCTUnwrap(fl.collection("#steps"))
        let lf = try XCTUnwrap(DPGraph.linkField(steps, attrs: steps.attrs))
        XCTAssertEqual(DPGraph.edges(fl.shown(steps), lf).count, 7)
        let tour = try XCTUnwrap(steps.items.first { $0.key == "tour" }), signup = try XCTUnwrap(steps.items.first { $0.key == "signup" })
        fl.addLink(tour, to: signup, field: lf)
        XCTAssertEqual(tour.attrs["next"], "signup")
        fl.undo()
        XCTAssertNil(tour.attrs["next"])
        let g = DPGraph.layout(fl.shown(steps), DPGraph.edges(fl.shown(steps), lf), width: 1400, xField: nil, yField: nil)
        let tx = try XCTUnwrap(g.pos[tour.id]).x, sx = try XCTUnwrap(g.pos[signup.id]).x
        XCTAssertGreaterThan(tx, sx, "what a flow leads to sits after it")

        let rm = try document("roadmap")
        let work = try XCTUnwrap(rm.collection("#work"))
        let start = try XCTUnwrap(work.field(named: "start")), end = work.field(named: "end")
        let plan = try XCTUnwrap(DPTimelinePlan.make(items: rm.shown(work), laneOf: { _ in 0 }, start: start, end: end, unit: nil, scale: "all", window: nil, t0: nil,
                                                     trackW: 600, title: { $0.words("title") }, links: work.field(named: "after"), all: work.items))
        XCTAssertEqual(plan.deps.count, 6, "each record's links name what it waits on")
        let research = try XCTUnwrap(work.items.first { $0.key == "research" })
        XCTAssertEqual(plan.axis.resizeOps(research, start: "start", end: "end", by: 3), [.setAttr(id: research.id, name: "end", value: "2026-12-15")], "an end dragged files the end alone")

        let cu = try document("cuts")
        let clips = try XCTUnwrap(cu.collection("#clips"))
        let cs = try XCTUnwrap(clips.field(named: "start"))
        let cp = try XCTUnwrap(DPTimelinePlan.make(items: cu.shown(clips), laneOf: { _ in 0 }, start: cs, end: clips.field(named: "end"),
                                                   unit: "s", scale: "all", window: clips.attrs["window"], t0: nil, trackW: 600, title: { $0.words("title") }, links: nil, all: clips.items))
        XCTAssertEqual(cp.label, "0:00 to 6:00")
        let (a, b) = cp.dragWindow(edge: nil, inside: true, x0: 0.2, x: 0.45)
        XCTAssertEqual(cp.windowValue(a, b), "180,540")
        XCTAssertNil(cp.windowValue(cp.fullLo, cp.fullHi), "the whole span is no window")

        let bk = try document("booking")
        let bookings = try XCTUnwrap(bk.collection("#bookings"))
        bk.root.attrs["me"] = "Jun Lee"
        let n = bookings.items.count
        XCTAssertTrue(DPViewGestures.perform("slot", on: bk))
        XCTAssertEqual(bookings.items.count, n + 1, "pressing a free time runs Book")

        let pc = try document("places")
        let cafes = try XCTUnwrap(pc.collection("#cafes"))
        XCTAssertTrue(DPViewGestures.perform("pin=47.615:-122.32", on: pc))
        XCTAssertEqual(cafes.items[0].attrs["at"], "47.61500,-122.32000")
        pc.setMapView(cafes.id, lat: 47.61, lng: -122.33, zoom: 13.456)
        XCTAssertEqual(cafes.attrs["zoom"], "13.46")

        let mu = try document("music")
        let tracks = try XCTUnwrap(mu.collection("#tracks"))
        XCTAssertTrue(DPViewGestures.perform("play", on: mu))
        XCTAssertEqual(DPPlayerQueue.current(mu.shown(tracks), now: "playing", chosen: nil)?.words("title"), "Two bells", "the now toggle moves to what plays")
        XCTAssertEqual(tracks.items.filter { $0.has("playing") }.count, 1, "one at a time")
    }
}

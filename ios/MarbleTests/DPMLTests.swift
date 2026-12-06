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
                                     days: (ctx["days"] as? NSNumber)?.intValue ?? 0, cols: (ctx["cols"] as? NSNumber)?.intValue ?? 0)
            if got != c["expect"] as? String { wrong += 1 }
        }
        XCTAssertEqual(wrong, 0, "fit cases that differ from vocab.mjs")
    }

    func testTheSameNumbersAsTheWeb() throws {
        // A calc may read today (a habit's streak): pin it to the day the
        // JavaScript answers were written, as the expression test does.
        DPExpr.todayOverride = try JSONDecoder().decode(DPExprCases.self, from: Data(contentsOf: url("exprs"))).today
        defer { DPExpr.todayOverride = nil }
        let cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url("derive"))) as? [[String: Any]])
        var docs: [String: DPDocument] = [:]
        for c in cases {
            let name = c["fixture"] as! String
            if docs[name] == nil { docs[name] = try document(name) }
            let d = docs[name]!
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
}

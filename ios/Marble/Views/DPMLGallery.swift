import OSLog
import SwiftUI

private let galleryLog = Logger(subsystem: "app.marbledrive.Marble", category: "dpml")

/// DPML 2 documents drawn natively, from the made-up apps in Fixtures/DPML
/// (dpml2/swift/export-tree.mjs), for CI's pictures:
/// `-MarbleScreen dpml:<fixture>` draws one as it opens, and
/// `dpml:<fixture>@<gesture>,…` makes gestures first, through the same calls a
/// tap makes, so a picture shows the op it filed along the bottom.
///
/// Gestures: `open` (the first record of the first overview), `view=<value>`
/// (the first collection's view), `tick` (the first unticked record), `move`
/// (the first record of a board to the next column), `add` (a record to the
/// first collection that takes one), `place=<label>` (the app's place).
/// 2.1: `one` (pick the other option of the first record's nested pick-one),
/// `action=<label>` (run it on the first record it is offered on, or on the
/// page), `step=<n>`, `filter=<field>=<value>`, `day` (tick today on a
/// habit), `drag` (move a placed record, a timeline bar or an event), `send`
/// (a message in the open conversation), `nested` (a record in the open
/// record's first nested collection).
/// 2.2 on the phone: `search=<words>` (typed in the first search box),
/// `bar=<value>` (the first chart's bar with that value pressed), `dupe` (a
/// record added with the values of one a `unique` collection already has:
/// refused, and said), `rich` (words added to the first field with markup),
/// `swipe` / `swipe=start` (the first swipeable row slid open).
/// 2.3: `me=Ada_Kim` (who the person is; _ for a space). The 2.3 views'
/// gestures are DPViewGestures' (DPViews23Model.swift): `pick=<key>`,
/// `out=<key>`, `choose=<key>`, `at=<key>` (compare), `link=<a>:<b>`,
/// `select=<key>`, `nodexy=<key>:<x>:<y>` (graph), `resize`, `window=<a>..<b>`
/// (timeline), `slot`, `pin=<lat>:<lng>`, `mapadd=<lat>:<lng>`, `play[=<n>]`,
/// `story=<n>`, `hold`.
struct DPMLGallery: View {
    let screen: String
    @State private var document: DPDocument?
    @State private var sink = DPLogSink()

    private var spec: (name: String, gestures: [String]) {
        let rest = screen.split(separator: ":", maxSplits: 1).last.map(String.init) ?? ""
        let parts = rest.split(separator: "@", maxSplits: 1).map(String.init)
        return (parts.first ?? "", parts.count > 1 ? parts[1].split(separator: ",").map(String.init) : [])
    }

    var body: some View {
        Group {
            if let document {
                DPDocumentView(document: document)
                    .overlay(alignment: .bottom) { filed(document) }
            } else {
                Text("No DPML fixture called \(spec.name)").font(.headline)
            }
        }
        .task {
            guard document == nil else { return }
            sink.echo = true
            guard let url = Bundle.main.url(forResource: spec.name, withExtension: "json", subdirectory: "Fixtures/DPML"),
                  let data = try? Data(contentsOf: url),
                  let doc = try? DPDocument(json: data, sink: sink) else { return }
            // A fixture's pictures resolve against its own folder, as a page's against its base.
            if doc.base == nil { doc.base = url.deletingLastPathComponent() }
            document = doc
            galleryLog.notice("gallery \(screen, privacy: .public) opened")
            try? await Task.sleep(for: .milliseconds(700))
            for g in spec.gestures { Self.perform(g, on: doc); try? await Task.sleep(for: .milliseconds(400)) }
            // What a picture of this screen can be checked against: a blank
            // picture after this line is a drawing that never came, not a launch.
            galleryLog.notice("gallery \(screen, privacy: .public) ready")
        }
    }

    @ViewBuilder private func filed(_ doc: DPDocument) -> some View {
        if let line = doc.lastFiled?.jsonString ?? doc.lastRun.map({ "run: \($0)" }), !spec.gestures.isEmpty {
            Text(line)
                .font(.system(size: 10, design: .monospaced))
                .lineLimit(3)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .padding(.horizontal, 12)
                .padding(.bottom, doc.allNodes("app").isEmpty ? 18 : 96)
                .accessibilityLabel("Filed \(line)")
        }
    }

    static func perform(_ gesture: String, on doc: DPDocument) {
        let kv = gesture.split(separator: "=", maxSplits: 1).map(String.init)
        let collections = doc.allNodes("collection")
        if DPViewGestures.perform(gesture, on: doc) { return }
        switch kv[0] {
        case "open":
            if let od = doc.allNodes("overview-detail").first, let c = od.children.first(where: { $0.kind == "collection" }), let it = c.items.first {
                doc.setAttr(od.id, "open", it.id, look: true)
            }
        case "view":
            if kv.count > 1, let c = collections.first { doc.setAttr(c.id, "view", kv[1]) }
        case "tick":
            for c in collections {
                guard let t = c.fields.first(where: { $0.type == "toggle" }), let it = c.items.first(where: { !$0.has(t.name) }) else { continue }
                doc.toggle(it, t.name); return
            }
        case "move":
            if let c = collections.first(where: { $0.attrs["view"] == "kanban-board" }), let g = c.attrs["group-by"], let f = c.field(named: g),
               let it = c.items.first, let at = f.options.firstIndex(where: { $0.value == it.attrs[g] }), at + 1 < f.options.count {
                doc.moveToGroup(it, field: g, value: f.options[at + 1].value)
            }
        case "add":
            if let c = collections.first(where: { $0.attrs["add"] != nil }), let it = doc.addItem(to: c), let title = c.titleField {
                doc.setWords(it, title, "Written on the phone")
            }
        case "place":
            if kv.count > 1, let app = doc.allNodes("app").first, let p = app.children.first(where: { $0.attrs["label"] == kv[1] }) {
                doc.setAttr(app.id, "current", p.id, look: true)
            }
        case "one":
            for c in collections {
                for it in c.items {
                    for sub in it.sub.values {
                        guard let f = sub.fields.first(where: { $0.isOne }), let off = sub.items.first(where: { !$0.has(f.name) }) else { continue }
                        doc.setToggle(off, f.name, on: true, in: sub); return
                    }
                }
            }
        case "action":
            guard kv.count > 1 else { return }
            for a in doc.allNodes("action") where a.attrs["label"] == kv[1] {
                if a.attrs["for"] == "item", let c = a.parent, let it = c.items.first(where: { doc.offers(a, on: $0) && DPDerive.matches($0, c.attrs["where"], in: c, page: { doc.pageTarget($0) }) }) {
                    doc.run(a, on: it)
                } else {
                    doc.run(a)
                }
                return
            }
        case "step":
            if kv.count > 1, let n = Int(kv[1]), let st = doc.allNodes("steps").first {
                let steps = st.children.filter { $0.kind == "step" }
                if n < steps.count { doc.step(st, to: steps[n]) }
            }
        case "filter":
            let fv = kv.count > 1 ? kv[1].split(separator: "=", maxSplits: 1).map(String.init) : []
            if fv.count == 2, let c = collections.first(where: { $0.field(named: fv[0]) != nil }) {
                doc.setAttr(c.id, "filtered", "\(fv[0])=\(fv[1])", look: true)
            }
        case "day":
            if let c = collections.first(where: { $0.attrs["view"] == "matrix" }), let it = c.items.last, let by = c.attrs["by"] {
                doc.toggleDate(it, by, DPExpr.isoOf(DPExpr.todayDay()))
            }
        case "drag":
            if let c = collections.first(where: { $0.attrs["view"] == "canvas" }), let it = c.items.first(where: { $0.attrs[c.attrs["x-by"] ?? "x"] != nil }) {
                let xf = c.attrs["x-by"] ?? "x", yf = c.attrs["y-by"] ?? "y"
                let x = (Double(it.attrs[xf] ?? "") ?? 0) + 24, y = (Double(it.attrs[yf] ?? "") ?? 0) - 20
                doc.perform([.setAttr(id: it.id, name: xf, value: DPExpr.jsNumber(x)), .setAttr(id: it.id, name: yf, value: DPExpr.jsNumber(max(y, 0)))])
            } else if let c = collections.first(where: { $0.attrs["view"] == "timeline" }), let sf = c.attrs["start-by"], let it = c.items.first(where: { $0.attrs[sf] != nil }) {
                var ops: [DPOp] = [.setAttr(id: it.id, name: sf, value: DPExpr.isoOf(DPExpr.dayOf(it.attrs[sf]!) + 3))]
                if let ef = c.attrs["end-by"], let e = it.attrs[ef] { ops.append(.setAttr(id: it.id, name: ef, value: DPExpr.isoOf(DPExpr.dayOf(e) + 3))) }
                doc.perform(ops)
            } else if let c = collections.first(where: { $0.attrs["view"] == "calendar" }), let df = c.attrs["date-by"], let it = c.items.first {
                doc.setAttr(it.id, df, DPExpr.isoOf(DPExpr.dayOf(it.attrs[df] ?? "") + 1))
            }
        case "search":
            if kv.count > 1, let c = collections.first(where: { $0.attrs["search"] != nil }) { doc.searches[c.id] = kv[1] }
        case "bar":
            // The first chart: a collection drawn as one, or a dp-view of one.
            guard kv.count > 1 else { return }
            if let c = collections.first(where: { $0.attrs["view"] == "chart" && $0.attrs["x"] != nil }), let x = c.attrs["x"] {
                doc.toggleFilter(c, x, kv[1])
            } else if let v = doc.allNodes("view").first(where: { $0.attrs["view"] == "chart" && $0.attrs["x"] != nil }), let c = doc.collection((v.attrs["of"] ?? "").split(separator: ".").first.map(String.init)), let x = v.attrs["x"] {
                doc.toggleFilter(c, x, kv[1])
            }
        case "dupe":
            for c in collections {
                guard let u = c.attrs["unique"] else { continue }
                let names = DPField.list(u)
                guard let it = c.items.first(where: { doc.uniqueKey($0, names) != nil }) else { continue }
                doc.addItem(to: c, attrs: names.compactMap { n in it.attrs[n].map { (n, $0) } })
                return
            }
        case "me":
            // 2.3: who the person is (spaces written as _), a look on the body.
            if kv.count > 1 { doc.setMe(kv[1].replacingOccurrences(of: "_", with: " ")) }
        case "swipe":
            // The first row of a list that has swipe actions, slid open at
            // its end (`swipe`) or its start (`swipe=start`).
            for c in collections where (c.attrs["removable"] != nil || c.actions.contains { $0.attrs["for"] == "item" }) && ["list", "task-list", nil].contains(c.attrs["view"]) {
                guard let it = c.items.first else { continue }
                doc.swiped = it.id + (kv.count > 1 && kv[1] == "start" ? ">" : "<")
                return
            }
        case "rich":
            for c in collections {
                for it in c.items {
                    guard let f = c.fields.first(where: { it.markup($0.name) != nil }) else { continue }
                    doc.setWords(it, f, it.words(f.name) + " Ask before moving it.")
                    return
                }
            }
        case "send", "nested":
            guard let od = doc.allNodes("overview-detail").first, let c = od.children.first(where: { $0.kind == "collection" }),
                  let open = od.attrs["open"], let it = c.items.first(where: { $0.id == open }),
                  let f = c.fields.first(where: { $0.type == "records" }), let sub = it.sub[f.name] else { return }
            var attrs: [(String, String)] = []
            if let a = sub.attrs["author-by"], let me = sub.attrs["me"] { attrs.append((a, me)) }
            if let t = sub.attrs["time-by"] { attrs.append((t, DPDocument.nowValue("now"))) }
            doc.addItem(to: sub, attrs: attrs, words: kv[0] == "send" ? "Yes, put it in the card's menu." : "Added on the phone")
        default: break
        }
    }
}

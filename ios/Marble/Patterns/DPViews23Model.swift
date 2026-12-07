import Foundation

// DPML 2.3's views on the phone, the parts that are not SwiftUI: which
// records a comparison shows and where they differ, where a graph puts its
// cards and how its links bend, a timeline's axis (days, or numbers in
// seconds, minutes or hours), its window and the ops its drags file, free
// times by day, places and map zoom, and what a player plays next. The web
// kit's views.js and space.js make the same decisions; these are checked on
// Linux against the fixtures, and DPViews23Views.swift draws them.

/// A point in a view's own space.
struct DPPt: Equatable {
    var x: Double
    var y: Double
    init(_ x: Double, _ y: Double) { self.x = x; self.y = y }
}

/// One step of a drawn line: where it starts, a straight run, or a curve
/// with its two control points.
enum DPPathStep: Equatable {
    case move(DPPt)
    case line(DPPt)
    case curve(DPPt, DPPt, DPPt)

    var end: DPPt {
        switch self { case .move(let p), .line(let p): return p; case .curve(_, _, let p): return p }
    }
}

enum DPViewMath {
    /// Math.round in JavaScript: halves go up.
    static func jsRound(_ x: Double) -> Double { (x + 0.5).rounded(.down) }
    static func clamp(_ x: Double, _ lo: Double, _ hi: Double) -> Double { Swift.min(Swift.max(x, lo), hi) }
    static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    /// 0 for Sunday … 6 for Saturday. Day 0 (1970-01-01) was a Thursday.
    static func weekday(_ day: Int) -> Int { ((day % 7) + 7 + 4) % 7 }
    static func two(_ n: Int) -> String { n < 10 ? "0\(n)" : "\(n)" }
}

// MARK: compare

/// view="compare": the picked records as columns, the fields `show` names as
/// rows, the rows whose values differ marked.
enum DPCompare {
    /// The records compared: `picked` (keys, a look) in its order, else the
    /// first `limit` (3) of those shown.
    static func columns(_ c: DPNode, attrs: [String: String], shown: [DPItem]) -> [DPItem] {
        if let raw = attrs["picked"] {
            var out: [DPItem] = []
            for k in DPField.list(raw) {
                if let it = c.items.first(where: { $0.key == k || $0.id == k }), !out.contains(where: { $0 === it }) { out.append(it) }
            }
            return out
        }
        let n = Swift.max(1, Int(attrs["limit"] ?? "") ?? 3)
        return Array(shown.prefix(n))
    }

    /// The toggle drawn as Choose in each column's head: a `one` toggle that
    /// is not worked out.
    static func oneField(_ c: DPNode) -> DPField? { c.fields.first { $0.isOne && !$0.isCalc } }

    /// The rows: the fields `show` names, else every field, never the title,
    /// the one toggle or nested records.
    static func rowFields(_ c: DPNode, show: [String]) -> [DPField] {
        let title = c.titleField, one = oneField(c)
        let named = show.isEmpty ? c.fields : show.compactMap { c.field(named: $0) }
        return named.filter { $0.id != title?.id && $0.id != one?.id && $0.type != "records" }
    }

    /// The plain value two cells are compared by, as the web compares them.
    static func key(_ f: DPField, _ it: DPItem, doc: DPDocument) -> String {
        if f.isWords { return it.words(f.name) }
        if f.type == "image" { return it.images[f.name]?.src ?? "" }
        if ["file", "audio", "video"].contains(f.type) { return it.media[f.name]?.src ?? "" }
        if f.isCalc { return DPExpr.display(doc.calcValue(it, f)) ?? "" }
        if f.type == "toggle" { return it.has(f.name) ? "1" : "0" }
        guard let v = it.attrs[f.name], !v.isEmpty else { return "" }
        if ["money", "number", "range"].contains(f.type) { return Double(v).map(DPExpr.jsNumber) ?? "" }
        if f.type == "ref" || f.type == "refs" { return DPField.list(v).joined(separator: " ") }
        return v
    }

    /// Which rows differ: more than one column, and more than one value.
    static func differs(_ rows: [DPField], _ cols: [DPItem], doc: DPDocument) -> [Bool] {
        rows.map { f in cols.count > 1 && Set(cols.map { key(f, $0, doc: doc) }).count > 1 }
    }

    /// Records that could join the comparison: not shown in it, not worked out.
    static func left(_ c: DPNode, _ cols: [DPItem]) -> [DPItem] {
        c.items.filter { it in !it.isDerived && !cols.contains { $0 === it } }
    }
}

extension DPDocument {
    /// Add to compare, or take out: the picked keys, filed as a look.
    func setPicked(_ c: DPNode, targetID: String? = nil, keys: [String]) {
        setAttr(targetID ?? c.id, "picked", keys.joined(separator: " "), look: true)
    }
}

// MARK: graph

/// view="graph": records as cards, `links-by` as curves between them, laid
/// out in layers by their links or placed by `x-by` and `y-by`.
enum DPGraph {
    struct Edge: Hashable {
        let from: String
        let to: String
        /// The key the link holds, as written.
        let key: String
    }

    struct Layout: Equatable {
        var pos: [String: DPPt] = [:]
        var nodeW: Double = 196
        var nodeH: Double = 58
        var width: Double = 280
        var height: Double = 0
        /// The layers run down the page rather than across.
        var topDown = false
        var scale: Double = 1
        /// Placed by the file (x-by and y-by): a card drags to move.
        var placed = false
    }

    /// The links field: a ref or refs.
    static func linkField(_ c: DPNode, attrs: [String: String]) -> DPField? {
        guard let f = attrs["links-by"].flatMap({ c.field(named: $0) }), f.type == "ref" || f.type == "refs" else { return nil }
        return f
    }

    static func links(_ it: DPItem, _ lf: DPField) -> [String] { DPField.list(it.attrs[lf.name]) }

    /// A record by a link's key: its key, or its id.
    static func byKey(_ nodes: [DPItem]) -> [String: DPItem] {
        var m: [String: DPItem] = [:]
        for n in nodes { m[n.refKey] = n; m[n.id] = n }
        return m
    }

    static func edges(_ nodes: [DPItem], _ lf: DPField) -> [Edge] {
        let m = byKey(nodes)
        var out: [Edge] = []
        for a in nodes {
            for k in links(a, lf) {
                guard let b = m[k], b !== a, !out.contains(where: { $0.from == a.id && $0.to == b.id }) else { continue }
                out.append(Edge(from: a.id, to: b.id, key: k))
            }
        }
        return out
    }

    /// The ops a new list of links files: a refs field keeps the whole list,
    /// a ref the last one named.
    static func linkOps(_ it: DPItem, _ lf: DPField, _ keys: [String]) -> [DPOp] {
        var ks: [String] = []
        for k in keys where !ks.contains(k) { ks.append(k) }
        let v: String? = ks.isEmpty ? nil : (lf.type == "refs" ? ks.joined(separator: " ") : ks.last)
        return [.setAttr(id: it.id, name: lf.name, value: v)]
    }

    /// graphLayout() in views.js: longest path from the roots (a loop is cut
    /// where it closes), one pass of barycentres, layers across while cards
    /// keep 120 points, else down the page; x-by and y-by place what they hold.
    static func layout(_ nodes: [DPItem], _ edges: [Edge], width: Double, xField: String?, yField: String?) -> Layout {
        var preds: [String: [String]] = [:]
        for n in nodes { preds[n.id] = [] }
        for e in edges { preds[e.to]?.append(e.from) }
        var layer: [String: Int] = [:], state: [String: Int] = [:]
        func depth(_ id: String) -> Int {
            if state[id] == 2 { return layer[id] ?? 0 }
            if state[id] == 1 { return -1 }
            state[id] = 1
            var d = 0
            for p in preds[id] ?? [] { let x = depth(p); if x >= 0 { d = Swift.max(d, x + 1) } }
            state[id] = 2
            layer[id] = d
            return d
        }
        for n in nodes { _ = depth(n.id) }
        let L = nodes.isEmpty ? 1 : (layer.values.max() ?? 0) + 1
        var byLayer: [[String]] = Array(repeating: [], count: L)
        for n in nodes { byLayer[layer[n.id] ?? 0].append(n.id) }
        var at: [String: Int] = [:]
        for ns in byLayer { for (j, n) in ns.enumerated() { at[n] = j } }
        if L > 1 {
            for l in 1..<L {
                var bc: [String: Double] = [:]
                for n in byLayer[l] {
                    let ps = preds[n] ?? []
                    bc[n] = ps.isEmpty ? Double(at[n] ?? 0) : ps.reduce(0.0) { $0 + Double(at[$1] ?? 0) } / Double(ps.count)
                }
                byLayer[l] = byLayer[l].enumerated().sorted { a, b in
                    let x = bc[a.element] ?? 0, y = bc[b.element] ?? 0
                    if x != y { return x < y }
                    return (at[a.element] ?? 0) < (at[b.element] ?? 0)
                }.map(\.element)
                for (j, n) in byLayer[l].enumerated() { at[n] = j }
            }
        }
        var g = Layout()
        let W = Swift.max(280, width), NH = 58.0, PAD = 8.0
        let maxN = Double(Swift.max(1, byLayer.map(\.count).max() ?? 1))
        g.width = W
        g.nodeH = NH
        var NW = Swift.min(196, ((W - PAD * 2 - Double(L - 1) * 56) / Double(L)).rounded(.down))
        if NW >= 120 {
            let gx = L > 1 ? Swift.min(110, (W - PAD * 2 - Double(L) * NW) / Double(L - 1)) : 0, gy = 18.0
            for (l, ns) in byLayer.enumerated() {
                for (j, n) in ns.enumerated() {
                    g.pos[n] = DPPt(PAD + Double(l) * (NW + gx), PAD + ((maxN - Double(ns.count)) * (NH + gy)) / 2 + Double(j) * (NH + gy))
                }
            }
            g.height = PAD * 2 + maxN * (NH + gy) - gy
        } else {
            g.topDown = true
            let gx = 16.0, gy = 44.0
            NW = Swift.max(96, Swift.min(196, ((W - PAD * 2 - (maxN - 1) * gx) / maxN).rounded(.down)))
            for (l, ns) in byLayer.enumerated() {
                let rowW = Double(ns.count) * NW + Double(ns.count - 1) * gx
                for (j, n) in ns.enumerated() {
                    g.pos[n] = DPPt(PAD + Swift.max(0, (W - PAD * 2 - rowW) / 2) + Double(j) * (NW + gx), PAD + Double(l) * (NH + gy))
                }
            }
            g.height = PAD * 2 + Double(L) * (NH + gy) - gy
        }
        g.nodeW = NW
        // Placed by the file, in points; a record with no place yet keeps the
        // place its layer gives it until it is dragged.
        if let fx = xField, let fy = yField {
            g.placed = true
            func place(_ n: DPItem) -> (Double, Double)? {
                guard let x = n.attrs[fx].flatMap(Double.init), let y = n.attrs[fy].flatMap(Double.init) else { return nil }
                return (x, y)
            }
            var ext = 0.0
            for n in nodes { if let p = place(n) { ext = Swift.max(ext, p.0 + NW) } }
            g.scale = ext > W - PAD ? (W - PAD) / ext : 1
            for n in nodes {
                if let p = place(n) { g.pos[n.id] = DPPt(Swift.min(W - NW - 2, Swift.max(0, p.0 * g.scale)), Swift.max(0, p.1 * g.scale)) }
            }
            for n in nodes { if let p = g.pos[n.id] { g.height = Swift.max(g.height, p.y + NH + PAD) } }
        }
        return g
    }

    /// Where a link leaves a card (its dot) and where it arrives.
    static func ends(_ p: DPPt, _ q: DPPt, _ g: Layout) -> (DPPt, DPPt) {
        g.topDown ? (DPPt(p.x + g.nodeW / 2, p.y + g.nodeH), DPPt(q.x + g.nodeW / 2, q.y - 3))
                  : (DPPt(p.x + g.nodeW, p.y + g.nodeH / 2), DPPt(q.x - 3, q.y + g.nodeH / 2))
    }

    /// edgePath() in views.js: a curve from one card's dot to the next card's
    /// edge, bent round the side of any card the plain curve would run under.
    /// Gives the steps and the point the link's own button sits on.
    static func edgePath(_ p: DPPt, _ q: DPPt, _ g: Layout, others: [DPPt]? = nil) -> (steps: [DPPathStep], mid: DPPt) {
        let tb = g.topDown
        let (a, b) = ends(p, q, g)
        let x1 = a.x, y1 = a.y, x2 = b.x, y2 = b.y
        let c = Swift.max(tb ? 24 : 30, (tb ? abs(y2 - y1) : abs(x2 - x1)) / 2)
        let c1 = tb ? DPPt(x1, y1 + c) : DPPt(x1 + c, y1), c2 = tb ? DPPt(x2, y2 - c) : DPPt(x2 - c, y2)
        let plain: ([DPPathStep], DPPt) = ([.move(a), .curve(c1, c2, b)], DPPt((x1 + x2) / 2, (y1 + y2) / 2))
        guard let rects = others else { return plain }
        func pt(_ t: Double) -> DPPt {
            let u = 1 - t
            return DPPt(u * u * u * x1 + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * x2,
                        u * u * u * y1 + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * y2)
        }
        let hit = rects.filter { r in
            var t = 0.1
            while t < 0.95 {
                let s = pt(t)
                if s.x > r.x - 6, s.x < r.x + g.nodeW + 6, s.y > r.y - 6, s.y < r.y + g.nodeH + 6 { return true }
                t += 0.1
            }
            return false
        }
        guard !hit.isEmpty else { return plain }
        let bx0 = hit.map(\.x).min()! - 16, bx1 = hit.map { $0.x + g.nodeW }.max()! + 16
        let by0 = hit.map(\.y).min()! - 16, by1 = hit.map { $0.y + g.nodeH }.max()! + 16
        var wx: Double, wy: Double
        if tb {
            wy = (y1 + y2) / 2
            let left = x1 <= (bx0 + bx1) / 2
            wx = left ? bx0 : bx1
            if wx < 4 || wx > g.width - 4 { wx = left ? bx1 : bx0 }
            if wx < 4 || wx > g.width - 4 { return plain }
        } else {
            wx = (x1 + x2) / 2
            let up = y1 <= (by0 + by1) / 2
            wy = up ? by0 : by1
            if wy < 4 { wy = by1 }
        }
        let k = c * 0.8
        let w = DPPt(wx, wy)
        // `S` reflects the first curve's last control point about the bend.
        let steps: [DPPathStep] = tb
            ? [.move(a), .curve(DPPt(x1, y1 + k), DPPt(wx, wy - k), w), .curve(DPPt(wx, wy + k), DPPt(x2, y2 - k), b)]
            : [.move(a), .curve(DPPt(x1 + k, y1), DPPt(wx - k, wy), w), .curve(DPPt(wx + k, wy), DPPt(x2 - k, y2), b)]
        return (steps, w)
    }

    /// The card under a point, if any (the one dragged onto).
    static func node(at p: DPPt, _ g: Layout, except: String? = nil) -> String? {
        for (id, q) in g.pos where id != except {
            if p.x >= q.x, p.x <= q.x + g.nodeW, p.y >= q.y, p.y <= q.y + g.nodeH { return id }
        }
        return nil
    }
}

extension DPDocument {
    /// Link two records: the links field gains the other's key.
    func addLink(_ from: DPItem, to: DPItem, field lf: DPField) {
        let now = DPGraph.links(from, lf)
        guard from !== to, !now.contains(to.refKey), !now.contains(to.id) else { return }
        perform(DPGraph.linkOps(from, lf, now + [to.refKey]))
    }

    /// Take a link back.
    func removeLink(_ from: DPItem, key: String, field lf: DPField) {
        let now = DPGraph.links(from, lf)
        guard now.contains(key) else { return }
        perform(DPGraph.linkOps(from, lf, now.filter { $0 != key }))
    }

    /// A placed card dragged: its x and y, in the file's points.
    func placeNode(_ it: DPItem, x: Double, y: Double, xField: String, yField: String) {
        perform([.setAttr(id: it.id, name: xField, value: DPExpr.jsNumber(Swift.max(0, DPViewMath.jsRound(x)))),
                 .setAttr(id: it.id, name: yField, value: DPExpr.jsNumber(Swift.max(0, DPViewMath.jsRound(y))))])
    }
}

// MARK: timeline

/// Positions on a timeline's axis: days since 1970 for dates (a bar ends
/// after its last day), the field's own numbers otherwise, in `unit`.
struct DPTimeAxis: Equatable {
    let numeric: Bool
    let unit: String
    let step: Double

    static let unitSteps: [String: [Double]] = [
        "s": [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200],
        "min": [1, 2, 5, 10, 15, 30, 60, 120, 240, 480],
        "h": [0.25, 0.5, 1, 2, 3, 6, 12, 24, 48],
    ]

    static func of(start sf: DPField, end ef: DPField?, unit: String?) -> DPTimeAxis {
        if sf.type == "number" || sf.type == "range" {
            let u = unit ?? ""
            let st = Double(ef?.attrs["step"] ?? sf.attrs["step"] ?? "") ?? (u == "h" ? 0.25 : 1)
            return DPTimeAxis(numeric: true, unit: u, step: st > 0 ? st : 1)
        }
        return DPTimeAxis(numeric: false, unit: "day", step: 1)
    }

    /// Where a start sits.
    func s(_ v: String) -> Double { numeric ? (Double(v.trimmingCharacters(in: .whitespaces)) ?? .nan) : Double(DPExpr.dayOf(v)) }
    /// Where an end sits: after its last day.
    func e(_ v: String) -> Double { numeric ? s(v) : Double(DPExpr.dayOf(v) + 1) }
    func valid(_ v: String?) -> Bool { guard let v, !v.isEmpty else { return false }; return numeric ? Double(v.trimmingCharacters(in: .whitespaces)) != nil : DPExpr.isDate(v) }

    /// A position as the file writes it: a number on the field's step, or a
    /// date keeping the time the old value had.
    func put(_ n: Double, like: String? = nil) -> String {
        if numeric {
            let r = DPViewMath.jsRound(n / step) * step
            return DPExpr.jsNumber(DPViewMath.jsRound(r * 10000) / 10000)
        }
        return DPExpr.isoOf(Int(n.rounded(.down))) + String((like ?? "").dropFirst(10))
    }

    func putEnd(_ n: Double, like: String? = nil) -> String { numeric ? put(n, like: like) : put(n - 1, like: like) }

    func fmt(_ n: Double) -> String { numeric ? Self.fmtUnits(n, unit) : DPDerive.shortDate(DPExpr.isoOf(Int(n.rounded(.down)))) }

    /// fmtUnits() in views.js: 1:05 for seconds and minutes, 1:02:05 past an
    /// hour, 1.5 h for hours, else the number.
    static func fmtUnits(_ n: Double, _ unit: String) -> String {
        let neg = n < 0, a = abs(n)
        var s: String
        switch unit {
        case "s":
            let t = Int(DPViewMath.jsRound(a)), h = t / 3600, m = (t % 3600) / 60, x = t % 60
            s = h > 0 ? "\(h):\(DPViewMath.two(m)):\(DPViewMath.two(x))" : "\(m):\(DPViewMath.two(x))"
        case "min":
            let t = Int(DPViewMath.jsRound(a))
            s = "\(t / 60):\(DPViewMath.two(t % 60))"
        case "h": s = DPDerive.format(a, "number") + " h"
        default: s = DPDerive.format(a, "number")
        }
        return (neg ? "-" : "") + s
    }

    /// A round step that puts at most `most` ticks over the span.
    func niceStep(_ span: Double, most: Int) -> Double {
        let list = Self.unitSteps[unit] ?? [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]
        for s in list where span / s <= Double(most) { return s }
        let top = list[list.count - 1]
        return top * (span / Double(most) / top).rounded(.up)
    }

    /// `window="start,end"`, inclusive: two dates, or two numbers in the unit.
    func window(_ raw: String?) -> (Double, Double)? {
        guard let raw else { return nil }
        let p = raw.split(separator: ",", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        guard p.count >= 2, !p[0].isEmpty, !p[1].isEmpty else { return nil }
        let lo = s(p[0]), hi = e(p[1])
        return lo.isFinite && hi.isFinite && hi > lo ? (lo, hi) : nil
    }

    func windowString(_ lo: Double, _ hi: Double) -> String {
        numeric ? "\(put(lo)),\(put(hi))" : "\(DPExpr.isoOf(Int(lo))),\(DPExpr.isoOf(Int(hi) - 1))"
    }

    /// Drag a bar: its start and its end move together, on whole days or the
    /// field's step.
    func moveOps(_ it: DPItem, start sf: String, end ef: String?, by d: Double) -> [DPOp] {
        var ops: [DPOp] = []
        if let sv = it.attrs[sf] { ops.append(.setAttr(id: it.id, name: sf, value: put(s(sv) + d, like: sv))) }
        if let ef, let ev = it.attrs[ef], !ev.isEmpty {
            ops.append(.setAttr(id: it.id, name: ef, value: numeric ? put((Double(ev) ?? 0) + d) : put(Double(DPExpr.dayOf(ev)) + d, like: ev)))
        }
        return ops.filter { if case let .setAttr(_, n, v) = $0 { return it.attrs[n] != v }; return true }
    }

    /// Drag a bar's end: the end alone, never before its start.
    func resizeOps(_ it: DPItem, start sf: String, end ef: String?, by d: Double) -> [DPOp] {
        guard let ef, let sv = it.attrs[sf], let ev = it.attrs[ef], !ev.isEmpty else { return [] }
        let end = Swift.max(s(sv) + (numeric ? step : 1), e(ev) + d)
        let v = putEnd(end, like: ev)
        return v == ev ? [] : [.setAttr(id: it.id, name: ef, value: v)]
    }

    /// A drag of so many points as a whole number of days or steps.
    func snap(_ units: Double) -> Double { numeric ? DPViewMath.jsRound(units / step) * step : DPViewMath.jsRound(units) }
}

/// What a timeline draws, worked out once per draw: the span, the window,
/// the ticks, each bar's place and the arrows between them.
struct DPTimelinePlan {
    struct Bar: Identifiable {
        let id: String
        let lane: Int
        /// Left and right, 0 to 1 across the track (a milestone has one).
        let l: Double
        let r: Double
        let milestone: Bool
        let labelLeft: Bool
        let cutStart: Bool
        let cutEnd: Bool
        /// The end is inside the window, so it drags.
        let hasEnd: Bool
        let title: String
    }

    struct Mark { let lane: Int; let l: Double; let w: Double }

    let axis: DPTimeAxis
    let lo: Double, hi: Double, fullLo: Double, fullHi: Double
    let label: String
    let windowed: Bool
    let paging: Bool
    let ticks: [(at: Double, text: String)]
    let today: Double?
    let bars: [Bar]
    /// What waits on what: an arrow from the end of `from` to the start of `to`.
    let deps: [(from: String, to: String)]
    let marks: [Mark]
    /// The window on the strip, 0 to 1.
    let winL: Double, winR: Double

    var empty: Bool { bars.isEmpty && marks.isEmpty }

    /// VIEWS.timeline in views.js, without the drawing.
    static func make(items: [DPItem], laneOf: (DPItem) -> Int, start sf: DPField, end ef: DPField?, unit: String?, scale: String,
                     window raw: String?, t0: String?, trackW: Double, title: (DPItem) -> String, links: DPField?, all: [DPItem]) -> DPTimelinePlan? {
        let ax = DPTimeAxis.of(start: sf, end: ef, unit: unit)
        let recs = items.filter { ax.valid($0.attrs[sf.name]) }
        guard !recs.isEmpty else { return nil }
        func S(_ i: DPItem) -> Double { ax.s(i.attrs[sf.name] ?? "") }
        func E(_ i: DPItem) -> Double? {
            guard let ef, ax.valid(i.attrs[ef.name]) else { return nil }
            return Swift.max(ax.e(i.attrs[ef.name]!), S(i))
        }
        let minS = recs.map(S).min()!
        let maxE = recs.map { E($0) ?? S($0) + (ax.numeric ? 0 : 1) }.max()!
        let most = Swift.max(2, Int((trackW / 64).rounded(.down)))
        var fullLo: Double, fullHi: Double
        if ax.numeric {
            let lo0 = Swift.min(0, minS)
            let st = ax.niceStep(Swift.max(maxE - lo0, ax.step), most: most)
            fullLo = (lo0 / st).rounded(.down) * st
            fullHi = Swift.max(fullLo + st, (maxE / st).rounded(.up) * st)
        } else {
            fullLo = minS - 1; fullHi = maxE + 1
            // A milestone near the end keeps room for its words after it.
            for i in recs where E(i) == nil {
                let k = Swift.min(0.6, (Double(title(i).count) * 7 + 30) / trackW)
                let h = ((S(i) - fullLo * k) / (1 - k)).rounded(.up)
                if h > fullHi { fullHi = h }
            }
        }
        let sc = ax.numeric ? "all" : scale
        let win = ax.window(raw)
        var lo: Double, hi: Double
        if let win { (lo, hi) = win }
        else if sc != "all" {
            let span: Double = sc == "day" ? 1 : sc == "week" ? 7 : 31
            let start = t0 ?? (sc == "day" ? DPExpr.isoOf(DPExpr.todayDay()) : DPExpr.isoOf(Int(minS)))
            lo = Double(DPExpr.dayOf(start)); hi = lo + span
        } else { lo = fullLo; hi = fullHi }
        let total = Swift.max(ax.numeric ? ax.step : 1, hi - lo)
        func frac(_ n: Double) -> Double { (n - lo) / total }
        var ticks: [(at: Double, text: String)] = []
        if ax.numeric {
            let st = ax.niceStep(total, most: most)
            var t = (lo / st).rounded(.up) * st
            while t < hi - 1e-9 { ticks.append((frac(t), ax.fmt(t))); t += st }
        } else {
            let n = Int(total)
            for k in 0..<Swift.max(n, 0) {
                let d = Int(lo) + k
                let iso = DPExpr.isoOf(d)
                let show = total <= 31 ? (total <= 14 || DPViewMath.weekday(d) == 1) : iso.hasSuffix("-01")
                if show {
                    let text = total <= 31 ? String(Int(iso.suffix(2)) ?? 0) : DPViewMath.months[(Int(iso.dropFirst(5).prefix(2)) ?? 1) - 1]
                    ticks.append((Double(k) / total, text))
                }
            }
        }
        var today: Double?
        if !ax.numeric { let t = Double(DPExpr.todayDay()); if t >= lo && t < hi { today = frac(t) } }
        var bars: [Bar] = []
        for i in recs {
            let t = title(i), s = S(i)
            if let e = E(i) {
                let l = frac(s), r = frac(e)
                if r <= 0 || l >= 1 { continue }
                bars.append(Bar(id: i.id, lane: laneOf(i), l: Swift.max(0, l), r: Swift.min(1, r), milestone: false, labelLeft: false, cutStart: l < 0, cutEnd: r > 1, hasEnd: r <= 1, title: t))
            } else {
                let p = frac(s)
                if p < 0 || p > 1 { continue }
                let left = p + (Double(t.count) * 7 + 24) / trackW > 1
                bars.append(Bar(id: i.id, lane: laneOf(i), l: p, r: p, milestone: true, labelLeft: left, cutStart: false, cutEnd: false, hasEnd: false, title: t))
            }
        }
        var deps: [(from: String, to: String)] = []
        if let lf = links {
            for i in recs {
                for k in DPField.list(i.attrs[lf.name]) {
                    guard let p = all.first(where: { $0.key == k || $0.id == k }), p !== i,
                          bars.contains(where: { $0.id == p.id }), bars.contains(where: { $0.id == i.id }) else { continue }
                    deps.append((p.id, i.id))
                }
            }
        }
        let fspan = fullHi - fullLo
        let marks = recs.map { i -> Mark in
            let s = S(i), e = E(i) ?? s
            let l = (s - fullLo) / fspan
            return Mark(lane: laneOf(i), l: l, w: Swift.max((e - fullLo) / fspan - l, 0.005))
        }
        let label: String
        if win != nil || sc != "all" { label = "\(ax.fmt(lo)) to \(ax.numeric ? ax.fmt(hi) : ax.fmt(hi - 1))" }
        else if ax.numeric { label = "\(ax.fmt(fullLo)) to \(ax.fmt(fullHi))" }
        else { label = "\(ax.fmt(lo + 1)) to \(ax.fmt(hi - 2))" }
        return DPTimelinePlan(axis: ax, lo: lo, hi: hi, fullLo: fullLo, fullHi: fullHi, label: label, windowed: win != nil, paging: win == nil && sc != "all",
                              ticks: ticks, today: today, bars: bars, deps: deps, marks: marks,
                              winL: Swift.max(0, (lo - fullLo) / fspan), winR: Swift.min(1, (hi - fullLo) / fspan))
    }

    /// The window a strip's drag leaves, as the file keeps it: nil for the
    /// whole span (no window at all).
    func windowValue(_ a: Double, _ b: Double) -> String? {
        a <= fullLo && b >= fullHi ? nil : axis.windowString(a, b)
    }

    /// dragWindow() in views.js: a drag on the window pans it, on an edge
    /// resizes it, and a press elsewhere on the strip brings it there first.
    /// `x0` and `x` are 0 to 1 across the strip; `edge` is "l", "r" or nil.
    func dragWindow(edge: String?, inside: Bool, x0: Double, x: Double) -> (Double, Double) {
        let span = fullHi - fullLo, q = axis.step
        func snap(_ n: Double) -> Double { DPViewMath.jsRound(n / q) * q }
        var a0 = Swift.max(fullLo, lo), b0 = Swift.min(fullHi, hi)
        if edge == nil && !inside {
            let w = b0 - a0, c = fullLo + x0 * span
            a0 = Swift.max(fullLo, Swift.min(fullHi - w, snap(c - w / 2))); b0 = a0 + w
        }
        let d = snap((x - x0) * span)
        switch edge {
        case "l": return (Swift.max(fullLo, Swift.min(b0 - q, a0 + d)), b0)
        case "r": return (a0, Swift.min(fullHi, Swift.max(a0 + q, b0 + d)))
        default:
            let w = b0 - a0, a = Swift.max(fullLo, Swift.min(fullHi - w, a0 + d))
            return (a, a + w)
        }
    }

    /// An arrow from what a record waits on to the record: straight along a
    /// lane, a curve when there is room, else an elbow (drawDeps in views.js).
    static func depPath(from a: DPPt, to b: DPPt) -> [DPPathStep] {
        let x1 = a.x, y1 = a.y, x2 = b.x - 1, y2 = b.y
        if abs(y2 - y1) < 2 && x2 > x1 + 2 { return [.move(DPPt(x1, y1)), .line(DPPt(x2, y1))] }
        if x2 - x1 >= 16 {
            let c = Swift.max(8, (x2 - x1) / 2)
            return [.move(DPPt(x1, y1)), .curve(DPPt(x1 + c, y1), DPPt(x2 - c, y2), DPPt(x2, y2))]
        }
        let mid = abs(y2 - y1) < 2 ? y1 + 18 : (y1 + y2) / 2
        return [.move(DPPt(x1, y1)), .line(DPPt(x1 + 6, y1)), .line(DPPt(x1 + 6, mid)), .line(DPPt(x2 - 9, mid)), .line(DPPt(x2 - 9, y2)), .line(DPPt(x2, y2))]
    }
}

// MARK: slots

/// A day of free times.
struct DPSlotDay: Identifiable {
    let day: String
    var items: [DPItem]
    var id: String { day }
}

/// view="slots": times to book, by day.
enum DPSlots {
    /// The start field: `start-by`, else the first datetime.
    static func startField(_ c: DPNode, attrs: [String: String]) -> DPField? {
        attrs["start-by"].flatMap { c.field(named: $0) } ?? c.fields.first { $0.type == "datetime" }
    }

    /// The records with a time, in time order, by day.
    static func days(_ items: [DPItem], start sf: String) -> [DPSlotDay] {
        let timed = items.filter { ($0.attrs[sf] ?? "").range(of: #"T\d\d:\d\d"#, options: .regularExpression) != nil }
            .enumerated().sorted { a, b in
                let x = a.element.attrs[sf]!, y = b.element.attrs[sf]!
                return x == y ? a.offset < b.offset : x < y
            }.map(\.element)
        var out: [DPSlotDay] = []
        for it in timed {
            let d = String(it.attrs[sf]!.prefix(10))
            if let i = out.firstIndex(where: { $0.day == d }) { out[i].items.append(it) } else { out.append(DPSlotDay(day: d, items: [it])) }
        }
        return out
    }

    /// The times of day the days hold, in order.
    static func times(_ days: [DPSlotDay], start sf: String) -> [String] {
        Array(Set(days.flatMap { $0.items.map { hhmm($0.attrs[sf] ?? "") } })).sorted()
    }

    static func hhmm(_ v: String) -> String { String(v.dropFirst(11).prefix(5)) }

    /// "Today, Dec 7", or "Mon, Dec 7".
    static func dayLabel(_ iso: String) -> String {
        let d = DPExpr.dayOf(iso)
        let m = DPViewMath.months[(Int(iso.dropFirst(5).prefix(2)) ?? 1) - 1], n = Int(iso.dropFirst(8).prefix(2)) ?? 0
        return d == DPExpr.todayDay() ? "Today, \(m) \(n)" : "\(DPViewMath.weekdays[DPViewMath.weekday(d)]), \(m) \(n)"
    }

    /// fmtTime() in the web kit: 10:30 am.
    static func time(_ v: String) -> String {
        guard let r = v.range(of: #"\d{2}:\d{2}"#, options: .regularExpression) else { return v }
        let s = String(v[r]), h = Int(s.prefix(2)) ?? 0
        return "\(h % 12 == 0 ? 12 : h % 12):\(s.suffix(2))\(h < 12 ? " am" : " pm")"
    }
}

extension DPDocument {
    /// A time pressed: the collection's first per-record action offered on
    /// it runs. False when it has none (the view opens the record instead).
    @discardableResult
    func pressSlot(_ c: DPNode, start: String, field sf: String) -> Bool {
        guard let it = c.items.first(where: { $0.attrs[sf] == start }) else { return false }
        guard let a = c.actions.first(where: { $0.attrs["for"] == "item" && offers($0, on: it) }) else { return false }
        run(a, on: it)
        return true
    }
}

// MARK: places

/// A place is "lat,lng" in decimal degrees: shown to four places (about ten
/// metres), kept to five when a person places it.
enum DPPlace {
    static func parse(_ v: String?) -> (lat: Double, lng: Double)? {
        let m = (v ?? "").split(separator: ",", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        guard m.count == 2, !m[0].isEmpty, !m[1].isEmpty, let lat = Double(m[0]), let lng = Double(m[1]), lat.isFinite, lng.isFinite,
              abs(lat) <= 90, abs(lng) <= 180 else { return nil }
        return (lat, lng)
    }

    static func string(_ lat: Double, _ lng: Double, places n: Int = 5) -> String {
        String(format: "%.\(n)f,%.\(n)f", lat, lng)
    }

    static func words(_ v: String?) -> String? {
        guard let p = parse(v) else { return nil }
        return String(format: "%.4f, %.4f", p.lat, p.lng)
    }

    /// Web Mercator: the zoom at which a span of longitude fills a width of
    /// points (a world 256 × 2^z wide), and the span a zoom shows.
    static func zoom(lngSpan: Double, width: Double) -> Double { log2(width * 360 / (256 * Swift.max(lngSpan, 1e-9))) }
    static func lngSpan(zoom: Double, width: Double) -> Double { width * 360 / (256 * pow(2, zoom)) }

    /// The span of latitude a height of points shows at a zoom, about a centre.
    static func latSpan(zoom: Double, height: Double, lat: Double) -> Double {
        func wy(_ la: Double) -> Double { let s = sin(DPViewMath.clamp(la, -85.05, 85.05) * .pi / 180); return (0.5 - log((1 + s) / (1 - s)) / (4 * .pi)) * 256 * pow(2, zoom) }
        func latAt(_ y: Double) -> Double { let n = Double.pi - 2 * Double.pi * y / (256 * pow(2, zoom)); return 180 / .pi * atan(sinh(n)) }
        let cy = wy(lat)
        return abs(latAt(cy - height / 2) - latAt(cy + height / 2))
    }

    /// The zoom as the file keeps it: to two places.
    static func zoomString(_ z: Double) -> String { DPExpr.jsNumber(DPViewMath.jsRound(z * 100) / 100) }

    /// The map's room: as wide as it is given, 0.62 of that tall, 260 to 520.
    static func mapHeight(_ width: Double) -> Double { DPViewMath.clamp((width * 0.62).rounded(), 260, 520) }
}

extension DPDocument {
    /// A pin dragged, or Move here: the place, to five places.
    func setPlace(_ it: DPItem, field: String, lat: Double, lng: Double) {
        setAttr(it.id, field, DPPlace.string(lat, lng))
    }

    /// A press on the map adds a place there.
    @discardableResult
    func addPlace(to c: DPNode, field: String, lat: Double, lng: Double) -> DPItem? {
        addItem(to: c, attrs: [(field, DPPlace.string(lat, lng))])
    }

    /// Where the person left the map: its centre and zoom, each their own (looks).
    func setMapView(_ targetID: String, lat: Double, lng: Double, zoom: Double) {
        let n = node(targetID)
        var ops: [DPOp] = []
        let c = DPPlace.string(lat, lng), z = DPPlace.zoomString(zoom)
        if n?.attrs["center"] != c { ops.append(.setAttr(id: targetID, name: "center", value: c)) }
        if n?.attrs["zoom"] != z { ops.append(.setAttr(id: targetID, name: "zoom", value: z)) }
        if !ops.isEmpty { perform(ops, look: true) }
    }
}

// MARK: player and stories

/// view="player": what plays now, and what plays next.
enum DPPlayerQueue {
    /// The record playing: the one the now toggle is on, else the page's
    /// own choice, else the first.
    static func current(_ queue: [DPItem], now nf: String?, chosen: String?) -> DPItem? {
        if let nf, let it = queue.first(where: { $0.has(nf) }) { return it }
        if let chosen, let it = queue.first(where: { $0.id == chosen }) { return it }
        return queue.first
    }

    static func step(_ queue: [DPItem], from cur: DPItem?, by d: Int) -> DPItem? {
        guard let cur, let k = queue.firstIndex(where: { $0 === cur }), k + d >= 0, k + d < queue.count else { return nil }
        return queue[k + d]
    }

    /// The source a record plays, as the file writes it.
    static func src(_ it: DPItem, field: String) -> String? {
        guard let m = it.media[field], !m.src.isEmpty else { return nil }
        return m.src
    }

    /// 1:05.
    static func clock(_ t: Double) -> String {
        let s = t.isFinite && t > 0 ? t : 0
        return "\(Int(s / 60)):\(DPViewMath.two(Int(s.truncatingRemainder(dividingBy: 60))))"
    }
}

extension DPDocument {
    /// Play another: the now toggle moves to it in one step (one undo), or,
    /// with no toggle, the page's own choice moves.
    func play(_ it: DPItem, in c: DPNode, now nf: String?) {
        if let nf {
            if !it.has(nf) { setToggle(it, nf, on: true, in: c) }
        } else {
            looking["player:\(c.id)"] = it.id
        }
    }
}

/// One at a time with `advance`: stories. The record shown is page state
/// (`looking`), moved on by time, a tap, or the person.
enum DPStory {
    /// The record after (or before) this one, nil at either end.
    static func step(_ order: [String], from cur: String?, by d: Int) -> String? {
        guard let cur, let i = order.firstIndex(of: cur), i + d >= 0, i + d < order.count else { return nil }
        return order[i + d]
    }
}

// MARK: gestures for the gallery

/// The 2.3 views' gestures for `-MarbleScreen dpml:<fixture>@<gesture>,…`,
/// each through the call a press makes. A gesture's words never hold a comma
/// (the gallery splits on them): `window=0..120`, `pin=47.61:-122.33`.
enum DPViewGestures {
    static func perform(_ gesture: String, on doc: DPDocument) -> Bool {
        let kv = gesture.split(separator: "=", maxSplits: 1).map(String.init)
        let arg = kv.count > 1 ? kv[1] : ""
        let cols = doc.allNodes("collection")
        func first(_ views: String...) -> DPNode? { cols.first { views.contains($0.attrs["view"] ?? "") } }
        func byKey(_ c: DPNode, _ k: String) -> DPItem? { c.items.first { $0.key == k || $0.id == k } }
        switch kv[0] {
        case "pick", "out":
            // Add a record to the first comparison, or take one out.
            guard let c = first("compare") else { return false }
            let keys = DPCompare.columns(c, attrs: c.attrs, shown: doc.shown(c)).map(\.refKey)
            doc.setPicked(c, keys: kv[0] == "pick" ? keys + [arg] : keys.filter { $0 != arg })
        case "choose":
            // A comparison's one toggle, from a column's head.
            guard let c = first("compare"), let one = DPCompare.oneField(c), let it = byKey(c, arg) else { return false }
            doc.toggle(it, one.name)
        case "at":
            // The record a comparison shows when it has room for one.
            guard let c = first("compare") else { return false }
            doc.looking["compare:\(c.id)"] = arg
        case "link":
            // `link=from:to` on the first graph.
            let p = arg.split(separator: ":").map(String.init)
            guard p.count == 2, let c = first("graph"), let lf = DPGraph.linkField(c, attrs: c.attrs), let a = byKey(c, p[0]), let b = byKey(c, p[1]) else { return false }
            doc.addLink(a, to: b, field: lf)
        case "select":
            guard let c = first("graph"), let it = byKey(c, arg) else { return false }
            doc.looking["graph:\(c.id)"] = "n:" + it.id
        case "nodexy":
            // `nodexy=key:x:y`: a placed graph's card dragged there.
            let p = arg.split(separator: ":").map(String.init)
            guard p.count == 3, let c = first("graph"), let fx = c.attrs["x-by"], let fy = c.attrs["y-by"], let it = byKey(c, p[0]),
                  let x = Double(p[1]), let y = Double(p[2]) else { return false }
            doc.placeNode(it, x: x, y: y, xField: fx, yField: fy)
        case "resize":
            // The first bar with an end, its end dragged later.
            guard let c = first("timeline"), let sfn = c.attrs["start-by"], let sf = c.field(named: sfn), let efn = c.attrs["end-by"],
                  let it = c.items.first(where: { ($0.attrs[efn] ?? "") != "" }) else { return false }
            let ax = DPTimeAxis.of(start: sf, end: c.field(named: efn), unit: c.attrs["unit"])
            doc.perform(ax.resizeOps(it, start: sfn, end: efn, by: ax.numeric ? Double(arg) ?? 30 : Double(arg) ?? 3))
        case "window":
            // `window=0..120`: the context strip's window, a look.
            guard let c = first("timeline", "chart") else { return false }
            doc.setAttr(c.id, "window", arg.isEmpty ? nil : arg.replacingOccurrences(of: "..", with: ","), look: true)
        case "slot":
            // The first free time pressed.
            guard let c = first("slots"), let sf = DPSlots.startField(c, attrs: c.attrs), let d = DPSlots.days(doc.shown(c), start: sf.name).first,
                  let st = d.items.first?.attrs[sf.name] else { return false }
            doc.pressSlot(c, start: st, field: sf.name)
        case "pin", "mapadd":
            // `pin=lat:lng` moves the first map's first place; `mapadd=lat:lng` presses the map there.
            let p = arg.split(separator: ":").compactMap { Double($0) }
            guard p.count == 2, let c = first("map"), let af = c.attrs["at-by"] else { return false }
            if kv[0] == "mapadd" { doc.addPlace(to: c, field: af, lat: p[0], lng: p[1]) }
            else if let it = c.items.first(where: { DPPlace.parse($0.attrs[af]) != nil }) { doc.setPlace(it, field: af, lat: p[0], lng: p[1]) }
        case "play":
            // The next record plays (or the nth, counting from 1).
            guard let c = first("player") else { return false }
            let q = doc.shown(c), nf = c.attrs["now-by"]
            let cur = DPPlayerQueue.current(q, now: nf, chosen: doc.looking["player:\(c.id)"])
            let next = Int(arg).flatMap { $0 >= 1 && $0 <= q.count ? q[$0 - 1] : nil } ?? DPPlayerQueue.step(q, from: cur, by: 1)
            if let next { doc.play(next, in: c, now: nf) }
        case "story", "hold":
            // `story=n`: the nth story shown (from 1); `hold`: held there.
            guard let c = cols.first(where: { $0.attrs["view"] == "focus" && $0.attrs["advance"] != nil }) else { return false }
            if kv[0] == "hold" { doc.looking["story-paused:\(c.id)"] = "held"; return true }
            let q = doc.shown(c)
            if let n = Int(arg), n >= 1, n <= q.count { doc.looking["story:\(c.id)"] = q[n - 1].id }
        default:
            return false
        }
        return true
    }
}

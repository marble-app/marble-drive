import AVFoundation
import AVKit
import MapKit
import SwiftUI

// The views DPML 2.3 adds, each a value of a collection's `view`: compare,
// graph, slots (free times), map (MapKit) and player (AVPlayer); and what 2.3
// adds to two 2.1 views: the timeline (dependencies, numbers with a unit, a
// resizable end, a context strip with its window) and one at a time with
// `advance` (stories). What to draw is worked out in DPViews23Model.swift;
// every gesture files the op the web kit files (kit/23/views.js, space.js).
// Where someone is looking (the record a comparison shows, the week of free
// times) is page state on the document; what a person chooses to see
// (picked, window, center, zoom) is a look on the file.

// MARK: shared

extension DPCollectionReading {
    /// A record's title, or what it is called when it has none.
    func name(_ it: DPItem) -> String {
        let t = it.words(titleField?.name ?? "title")
        return t.isEmpty ? "Untitled" : t
    }
}

/// A path drawn from a model's steps; with `hitWidth`, the band round it a
/// finger can press.
struct DPStepsShape: Shape {
    let steps: [DPPathStep]
    var hitWidth: CGFloat = 0

    func path(in rect: CGRect) -> Path {
        let p = Self.path(steps)
        return hitWidth > 0 ? p.strokedPath(StrokeStyle(lineWidth: hitWidth, lineCap: .round)) : p
    }

    static func point(_ p: DPPt) -> CGPoint { CGPoint(x: CGFloat(p.x), y: CGFloat(p.y)) }

    static func path(_ steps: [DPPathStep]) -> Path {
        var p = Path()
        for s in steps {
            switch s {
            case .move(let a): p.move(to: point(a))
            case .line(let a): p.addLine(to: point(a))
            case .curve(let c1, let c2, let e): p.addCurve(to: point(e), control1: point(c1), control2: point(c2))
            }
        }
        return p
    }

    /// An arrowhead at the end, pointing the way the path arrives.
    static func arrow(_ steps: [DPPathStep], length: Double = 7.4) -> Path {
        guard steps.count > 1, let last = steps.last else { return Path() }
        let tip = last.end
        var from = steps[steps.count - 2].end
        if case .curve(_, let c2, _) = last, c2 != tip { from = c2 }
        let a = atan2(tip.y - from.y, tip.x - from.x)
        var p = Path()
        p.move(to: point(tip))
        p.addLine(to: point(DPPt(tip.x - length * cos(a - 0.43), tip.y - length * sin(a - 0.43))))
        p.addLine(to: point(DPPt(tip.x - length * cos(a + 0.43), tip.y - length * sin(a + 0.43))))
        p.closeSubpath()
        return p
    }
}

/// A chip naming a linked record, with a cross that takes the link back.
private struct DPUnlinkChip: View {
    let text: String
    let remove: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            Text(text).lineLimit(1)
            Button(action: remove) {
                Image(systemName: "xmark").font(.caption2.weight(.bold)).frame(width: 22, height: 22)
            }
            .buttonStyle(.plain)
            .foregroundStyle(DPStyle.muted)
            .accessibilityLabel("Remove the link to \(text)")
        }
        .font(.footnote)
        .padding(.leading, 9)
        .padding(.trailing, 2)
        .background(DPStyle.paper2, in: Capsule())
    }
}

// MARK: compare

/// view="compare": a label column and a column per picked record, the rows
/// whose values differ marked. Add to compare and the cross on a column file
/// `picked` (a look); a one toggle is Choose in each column's head. Under its
/// room (140 + 170 a column), one record at a time, picked or swiped.
struct DPCompareView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let cols = DPCompare.columns(node, attrs: reading.attrs, shown: reading.items)
        let rows = DPCompare.rowFields(node, show: reading.names("show"))
        let differs = DPCompare.differs(rows, cols, doc: doc)
        let left = DPCompare.left(node, cols)
        VStack(alignment: .leading, spacing: 10) {
            if reading.drawn == "compare" {
                if !left.isEmpty {
                    HStack { Spacer(minLength: 0); addMenu(left, cols) }
                }
                if cols.isEmpty { nothing } else { table(cols, rows, differs) }
            } else {
                oneAtATime(cols, rows, differs, left)
            }
        }
    }

    /// With no records at all, the collection's own empty words say it.
    @ViewBuilder private var nothing: some View {
        if !node.items.isEmpty {
            Text("Nothing to compare yet.").foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
        }
    }

    private func keys(_ cols: [DPItem]) -> [String] { cols.map(\.refKey) }

    private func addMenu(_ left: [DPItem], _ cols: [DPItem]) -> some View {
        Menu {
            ForEach(left) { it in
                Button(reading.name(it)) { doc.setPicked(node, targetID: reading.targetID, keys: keys(cols) + [it.refKey]) }
            }
        } label: {
            Label("Add to compare", systemImage: "plus").lineLimit(1)
        }
        .menuStyle(.button)
        .buttonStyle(.bordered)
        .tint(DPStyle.ink)
        .fixedSize()
    }

    private func isOn(_ it: DPItem) -> Bool { DPCompare.oneField(node).map { it.has($0.name) } ?? false }

    /// A column's head: its title (which opens it), a cross that takes it
    /// out, and Choose when the collection has a one toggle.
    private func head(_ it: DPItem, _ cols: [DPItem], big: Bool) -> some View {
        let t = reading.name(it)
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                if let onOpen {
                    Button { onOpen(it) } label: { Text(t).multilineTextAlignment(.leading) }
                        .buttonStyle(.plain)
                } else {
                    Text(t)
                }
                Spacer(minLength: 0)
                Button {
                    doc.setPicked(node, targetID: reading.targetID, keys: keys(cols).filter { $0 != it.refKey })
                } label: {
                    Image(systemName: "xmark").font(.footnote.weight(.semibold)).frame(width: 32, height: 32)
                }
                .buttonStyle(.plain)
                .foregroundStyle(DPStyle.muted)
                .accessibilityLabel("Take \(t) out of the comparison")
            }
            .font(big ? Font.title3.weight(.semibold) : Font.headline)
            .foregroundStyle(DPStyle.ink)
            if let one = DPCompare.oneField(node) {
                let on = it.has(one.name)
                let chosen = on ? "Chosen" : ""
                Button { doc.toggle(it, one.name) } label: {
                    if on { Label(one.label, systemImage: "checkmark") } else { Text("Choose") }
                }
                .font(.subheadline)
                .modifier(DPActionStyle(primary: on))
                .accessibilityValue(chosen)
            }
        }
    }

    /// A row's name, marked with a dot when its values differ.
    private func rowLabel(_ f: DPField, _ differs: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if differs { Circle().fill(DPStyle.accent).frame(width: 7, height: 7).accessibilityHidden(true) }
            Text(f.label)
        }
        .font(.footnote.weight(differs ? .semibold : .regular))
        .foregroundStyle(differs ? DPStyle.ink : DPStyle.muted)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(differs ? "\(f.label), differs" : f.label)
    }

    private func legend(_ words: String) -> some View {
        HStack(spacing: 6) {
            Circle().fill(DPStyle.accent).frame(width: 7, height: 7)
            Text(words)
        }
        .font(.caption)
        .foregroundStyle(DPStyle.muted)
    }

    /// A cell: what the value says, the way its type is drawn; a dash for none.
    @ViewBuilder private func cell(_ f: DPField, _ it: DPItem) -> some View {
        let k = DPCompare.key(f, it, doc: doc)
        if f.type == "toggle" {
            if it.has(f.name) {
                Image(systemName: "checkmark").font(.footnote.weight(.semibold)).accessibilityLabel("Yes")
            } else {
                Text("–").foregroundStyle(DPStyle.faint).accessibilityLabel("No")
            }
        } else if k.isEmpty {
            Text("–").foregroundStyle(DPStyle.faint).accessibilityLabel("None")
        } else if f.isWords {
            Text(it.words(f.name))
        } else if f.type == "image", let img = it.images[f.name] {
            DPPicture(src: img.src, alt: img.alt).frame(maxHeight: 112)
        } else if f.isCalc {
            Text(f.type == "date" || f.type == "datetime" ? DPDerive.shortDate(String(k.prefix(10))) : k)
        } else if f.type == "money" {
            Text(DPDerive.format(Double(k), "money", currency: f.attrs["currency"] ?? "USD")).monospacedDigit()
        } else if f.type == "number" || f.type == "range" {
            Text(DPDerive.format(Double(k), "number")).monospacedDigit()
        } else {
            DPFieldValue(field: f, item: it)
        }
    }

    private func table(_ cols: [DPItem], _ rows: [DPField], _ differs: [Bool]) -> some View {
        Grid(alignment: .topLeading, horizontalSpacing: 0, verticalSpacing: 0) {
            GridRow(alignment: .bottom) {
                Group {
                    if differs.contains(true) { legend("Differs") } else { Color.clear.frame(height: 1) }
                }
                .frame(width: 120, alignment: .bottomLeading)
                .padding(10)
                ForEach(cols) { it in
                    head(it, cols, big: false)
                        .padding(10)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                        .background(isOn(it) ? DPStyle.paper2 : Color.clear)
                }
            }
            ForEach(Array(rows.enumerated()), id: \.element.id) { r, f in
                Divider()
                GridRow {
                    rowLabel(f, differs[r])
                        .frame(width: 120, alignment: .topLeading)
                        .padding(10)
                    ForEach(cols) { it in
                        cell(f, it)
                            .foregroundStyle(differs[r] ? DPStyle.ink : DPStyle.muted)
                            .padding(10)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                            .background(isOn(it) ? DPStyle.paper2 : Color.clear)
                    }
                }
            }
        }
        .font(.subheadline)
        .clipShape(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
        .dpCard()
    }

    /// Which record a narrow comparison shows: the one picked, else the
    /// chosen one, else the first.
    private func current(_ cols: [DPItem]) -> DPItem? {
        cols.first { $0.refKey == doc.looking["compare:\(node.id)"] } ?? cols.first(where: isOn) ?? cols.first
    }

    private func show(_ it: DPItem) { doc.looking["compare:\(node.id)"] = it.refKey }

    @ViewBuilder private func oneAtATime(_ cols: [DPItem], _ rows: [DPField], _ differs: [Bool], _ left: [DPItem]) -> some View {
        let at = current(cols)
        if cols.count > 1 || !left.isEmpty {
            HStack(spacing: 10) {
                if cols.count > 1 { nav(cols, at) }
                Spacer(minLength: 0)
                if !left.isEmpty { addMenu(left, cols) }
            }
        }
        if let at {
            let i = cols.firstIndex { $0 === at } ?? 0
            let lw = max(96, (reading.width - 28) * 0.4)
            VStack(alignment: .leading, spacing: 8) {
                head(at, cols, big: true)
                if differs.contains(true) { legend("Differs from the others") }
                VStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.element.id) { r, f in
                        Divider()
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            rowLabel(f, differs[r]).frame(width: lw, alignment: .leading)
                            cell(f, at)
                                .font(.subheadline)
                                .foregroundStyle(differs[r] ? DPStyle.ink : DPStyle.muted)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(.vertical, 8)
                    }
                }
            }
            .padding(.horizontal, 14)
            .padding(.top, 12)
            .padding(.bottom, 4)
            .background(isOn(at) ? DPStyle.paper2 : DPStyle.card, in: RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous).strokeBorder(DPStyle.line))
            // A finger swipes between records, as a phone pages.
            .simultaneousGesture(DragGesture(minimumDistance: 24).onEnded { v in
                let dx = v.translation.width, dy = v.translation.height
                guard abs(dx) > 50, abs(dx) > 1.5 * abs(dy) else { return }
                let j = i + (dx < 0 ? 1 : -1)
                if j >= 0, j < cols.count { show(cols[j]) }
            })
            .accessibilityAction(named: "Next") { if i + 1 < cols.count { show(cols[i + 1]) } }
            .accessibilityAction(named: "Previous") { if i > 0 { show(cols[i - 1]) } }
        } else {
            nothing
        }
    }

    /// The records being compared, as a segmented control while their names
    /// fit, else a menu.
    @ViewBuilder private func nav(_ cols: [DPItem], _ at: DPItem?) -> some View {
        let sel = Binding<String>(get: { at?.refKey ?? "" }, set: { doc.looking["compare:\(node.id)"] = $0 })
        let need = cols.reduce(8.0) { $0 + Double(reading.name($1).count) * 7.6 + 30 }
        if need <= Double(reading.width) {
            Picker("Showing", selection: sel) {
                ForEach(cols) { Text(reading.name($0)).tag($0.refKey) }
            }
            .pickerStyle(.segmented)
        } else {
            Picker("Showing", selection: sel) {
                ForEach(cols) { Text(reading.name($0)).tag($0.refKey) }
            }
            .pickerStyle(.menu)
            .tint(DPStyle.ink)
        }
    }
}

// MARK: graph

/// view="graph": records as cards, `links-by` as curves between them, laid
/// out in layers by their links or placed by `x-by` and `y-by`. Drag from a
/// card's dot onto another card to link them (setAttr the links field);
/// drag a placed card to move it (setAttr x and y). Under 480 points, a list
/// with chips for what each record leads to and a menu that adds a link.
struct DPGraphView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var moving: String?
    @State private var moved: CGSize = .zero
    @State private var linkFrom: String?
    @State private var linkTo: CGPoint = .zero
    @State private var linkOver: String?

    private let space = "dp-graph-plane"
    private var selKey: String { "graph:\(node.id)" }
    private var selection: String { doc.looking[selKey] ?? "" }
    private func select(_ s: String?) { doc.looking[selKey] = s }

    /// The fields a card shows under its title: what `show` names, but words,
    /// the links and the place.
    private func metaFields(_ lf: DPField) -> [DPField] {
        reading.showFields.filter { f in
            f.id != reading.titleField?.id && f.name != lf.name && !f.isWords && f.name != reading.attrs["x-by"] && f.name != reading.attrs["y-by"]
        }
    }

    var body: some View {
        if let lf = DPGraph.linkField(node, attrs: reading.attrs) {
            if reading.drawn == "graph-list" { list(reading.items, lf) } else { plane(reading.items, lf) }
        }
    }

    private func linkMenu(_ n: DPItem, _ nodes: [DPItem], _ lf: DPField) -> some View {
        let now = DPGraph.links(n, lf)
        let options = nodes.filter { $0 !== n && !now.contains($0.refKey) && !now.contains($0.id) }
        return Group {
            if !options.isEmpty {
                Menu {
                    ForEach(options) { m in
                        Button(reading.name(m)) { doc.addLink(n, to: m, field: lf) }
                    }
                } label: {
                    Label("Add a link", systemImage: "plus").font(.footnote).lineLimit(1)
                }
                .menuStyle(.button)
                .buttonStyle(.bordered)
                .controlSize(.small)
                .tint(DPStyle.ink)
                .accessibilityLabel("Add a link from \(reading.name(n))")
            }
        }
    }

    private func chips(_ n: DPItem, _ lf: DPField, _ byKey: [String: DPItem]) -> some View {
        ForEach(DPGraph.links(n, lf), id: \.self) { k in
            DPUnlinkChip(text: byKey[k].map { reading.name($0) } ?? k) { doc.removeLink(n, key: k, field: lf) }
        }
    }

    // MARK: the list

    private func list(_ nodes: [DPItem], _ lf: DPField) -> some View {
        let m = DPGraph.byKey(nodes)
        let meta = metaFields(lf)
        return VStack(spacing: 0) {
            ForEach(Array(nodes.enumerated()), id: \.element.id) { i, n in
                if i > 0 { Divider().padding(.leading, 14) }
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(reading.name(n)).fontWeight(.medium)
                        Spacer(minLength: 4)
                        DPFlow(spacing: 8) {
                            ForEach(meta.filter { DPFieldValue.has($0, n) }) { f in DPFieldValue(field: f, item: n) }
                        }
                        .font(.footnote)
                        .foregroundStyle(DPStyle.muted)
                        .fixedSize()
                    }
                    .contentShape(Rectangle())
                    .onTapGesture { onOpen?(n) }
                    DPFlow(spacing: 6, lineSpacing: 6) {
                        if !DPGraph.links(n, lf).isEmpty {
                            Text(lf.label).font(.footnote).foregroundStyle(DPStyle.muted).padding(.vertical, 4)
                        }
                        chips(n, lf, m)
                        linkMenu(n, nodes, lf)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(n.id == openID ? DPStyle.accentSoft : Color.clear)
            }
        }
        .dpCard()
    }

    // MARK: the plane

    private func layout(_ nodes: [DPItem], _ edges: [DPGraph.Edge]) -> DPGraph.Layout {
        let fx = reading.attrs["x-by"].flatMap { node.field(named: $0) }, fy = reading.attrs["y-by"].flatMap { node.field(named: $0) }
        let both = fx != nil && fy != nil
        return DPGraph.layout(nodes, edges, width: Double(reading.width), xField: both ? fx?.name : nil, yField: both ? fy?.name : nil)
    }

    /// Where a card is drawn: its place, or where it is being dragged.
    private func at(_ id: String, _ g: DPGraph.Layout) -> DPPt {
        var p = g.pos[id] ?? DPPt(0, 0)
        if moving == id { p.x += Double(moved.width); p.y += Double(moved.height) }
        return p
    }

    private func plane(_ nodes: [DPItem], _ lf: DPField) -> some View {
        let edges = DPGraph.edges(nodes, lf)
        let g = layout(nodes, edges)
        let m = DPGraph.byKey(nodes)
        let sel = selection
        let selNode = sel.hasPrefix("n:") ? nodes.first { "n:" + $0.id == sel } : nil
        let selEdge = sel.hasPrefix("e:") ? edges.first { "e:\($0.from)|\($0.key)" == sel } : nil
        return VStack(alignment: .leading, spacing: 8) {
            ZStack(alignment: .topLeading) {
                Color.clear
                    .contentShape(Rectangle())
                    .onTapGesture { if !sel.isEmpty { select(nil) } }
                edgeLines(nodes, edges, g, sel)
                ForEach(edges, id: \.self) { e in edgeTarget(e, nodes, g) }
                ForEach(nodes) { n in card(n, nodes, lf, g, meta: metaFields(lf)) }
                if let e = selEdge, let a = m[e.from] {
                    let path = DPGraph.edgePath(at(e.from, g), at(e.to, g), g, others: others(e, nodes, g))
                    Button("Remove link") {
                        select(nil)
                        doc.removeLink(a, key: e.key, field: lf)
                    }
                    .font(.footnote)
                    .buttonStyle(.bordered)
                    .tint(DPStyle.ink)
                    .background(DPStyle.card, in: Capsule())
                    .position(x: CGFloat(path.mid.x), y: CGFloat(path.mid.y))
                }
            }
            .frame(width: CGFloat(g.width), height: CGFloat(g.height), alignment: .topLeading)
            .coordinateSpace(.named(space))
            .background(DPStyle.paper)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(DPStyle.line))
            .accessibilityElement(children: .contain)
            .accessibilityLabel(reading.attrs["label"] ?? "Graph")
            tools(selNode, selEdge, nodes, lf, m)
        }
    }

    private func others(_ e: DPGraph.Edge, _ nodes: [DPItem], _ g: DPGraph.Layout) -> [DPPt]? {
        moving == nil ? nodes.filter { $0.id != e.from && $0.id != e.to }.compactMap { g.pos[$0.id] } : nil
    }

    /// The links, under the cards: curves with arrowheads, the picked one in
    /// the accent; and the line a link being dragged draws.
    private func edgeLines(_ nodes: [DPItem], _ edges: [DPGraph.Edge], _ g: DPGraph.Layout, _ sel: String) -> some View {
        Canvas { ctx, _ in
            for e in edges {
                let steps = DPGraph.edgePath(at(e.from, g), at(e.to, g), g, others: others(e, nodes, g)).steps
                let on = sel == "e:\(e.from)|\(e.key)"
                let color = on ? DPStyle.accent : DPStyle.faint
                ctx.stroke(DPStepsShape.path(steps), with: .color(color), lineWidth: on ? 2.25 : 1.5)
                ctx.fill(DPStepsShape.arrow(steps), with: .color(color))
            }
            if let from = linkFrom, let p = g.pos[from] {
                let start = DPGraph.ends(p, p, g).0
                var line = Path()
                line.move(to: DPStepsShape.point(start))
                line.addLine(to: linkTo)
                ctx.stroke(line, with: .color(DPStyle.accent), style: StrokeStyle(lineWidth: 1.5, dash: [4, 4]))
            }
        }
        .frame(width: CGFloat(g.width), height: CGFloat(g.height))
        .allowsHitTesting(false)
    }

    /// A band along a link a finger can press to pick it.
    private func edgeTarget(_ e: DPGraph.Edge, _ nodes: [DPItem], _ g: DPGraph.Layout) -> some View {
        let steps = DPGraph.edgePath(at(e.from, g), at(e.to, g), g, others: others(e, nodes, g)).steps
        return Color.clear
            .frame(width: CGFloat(g.width), height: CGFloat(g.height))
            .contentShape(DPStepsShape(steps: steps, hitWidth: 18))
            .onTapGesture { select("e:\(e.from)|\(e.key)") }
            .accessibilityHidden(true)
    }

    private func card(_ n: DPItem, _ nodes: [DPItem], _ lf: DPField, _ g: DPGraph.Layout, meta: [DPField]) -> some View {
        let picked = selection == "n:" + n.id
        let hot = picked || n.id == openID || linkOver == n.id
        let p = at(n.id, g)
        let outs = DPGraph.links(n, lf).compactMap { k in nodes.first { $0.refKey == k || $0.id == k } }.map { reading.name($0) }
        return VStack(alignment: .leading, spacing: 3) {
            Text(reading.name(n)).font(.subheadline.weight(.medium)).lineLimit(1)
            let shown = meta.filter { DPFieldValue.has($0, n) }
            if !shown.isEmpty {
                HStack(spacing: 6) {
                    ForEach(shown) { f in DPFieldValue(field: f, item: n) }
                }
                .font(.caption)
                .foregroundStyle(DPStyle.muted)
                .lineLimit(1)
            }
        }
        .padding(.leading, 10)
        .padding(.trailing, 16)
        .frame(width: CGFloat(g.nodeW), height: CGFloat(g.nodeH), alignment: .leading)
        .background(linkOver == n.id ? DPStyle.accentSoft : DPStyle.card, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(hot ? DPStyle.accent : DPStyle.line, lineWidth: hot ? 1.5 : 1))
        .contentShape(Rectangle())
        .onTapGesture {
            select("n:" + n.id)
            onOpen?(n)
        }
        .gesture(moveGesture(n, g), including: g.placed ? .all : .subviews)
        .overlay(alignment: g.topDown ? .bottom : .trailing) { port(n, nodes, lf, g) }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(outs.isEmpty ? reading.name(n) : "\(reading.name(n)), \(lf.label.lowercased()) \(outs.joined(separator: ", "))")
        .accessibilityAddTraits(.isButton)
        .offset(x: CGFloat(p.x), y: CGFloat(p.y))
    }

    /// A placed card dragged: its x and y, in the file's points.
    private func moveGesture(_ n: DPItem, _ g: DPGraph.Layout) -> some Gesture {
        DragGesture(minimumDistance: 6)
            .onChanged { v in moving = n.id; moved = v.translation }
            .onEnded { v in
                moving = nil
                moved = .zero
                guard let fx = reading.attrs["x-by"], let fy = reading.attrs["y-by"], let p0 = g.pos[n.id] else { return }
                doc.placeNode(n, x: (p0.x + Double(v.translation.width)) / g.scale, y: (p0.y + Double(v.translation.height)) / g.scale, xField: fx, yField: fy)
            }
    }

    /// The dot a link is dragged from: on the card's right edge, or its
    /// bottom when the layers run down. Its target is larger than it looks.
    private func port(_ n: DPItem, _ nodes: [DPItem], _ lf: DPField, _ g: DPGraph.Layout) -> some View {
        Circle()
            .fill(linkFrom == n.id ? DPStyle.accentSoft : DPStyle.card)
            .overlay(Circle().strokeBorder(linkFrom == n.id ? DPStyle.accent : DPStyle.muted, lineWidth: 1.5))
            .frame(width: 11, height: 11)
            .frame(width: 32, height: 32)
            .contentShape(Rectangle())
            .offset(x: g.topDown ? 0 : 16, y: g.topDown ? 16 : 0)
            .gesture(DragGesture(minimumDistance: 2, coordinateSpace: .named(space))
                .onChanged { v in
                    linkFrom = n.id
                    linkTo = v.location
                    linkOver = DPGraph.node(at: DPPt(Double(v.location.x), Double(v.location.y)), g, except: n.id)
                }
                .onEnded { v in
                    let over = DPGraph.node(at: DPPt(Double(v.location.x), Double(v.location.y)), g, except: n.id)
                    linkFrom = nil
                    linkOver = nil
                    if let over, let to = nodes.first(where: { $0.id == over }) { doc.addLink(n, to: to, field: lf) }
                })
            .accessibilityHidden(true)
    }

    /// Under the plane: what the picked card leads to (chips and a menu, the
    /// twin of the drag), the picked link's ends, or how to link.
    @ViewBuilder private func tools(_ selNode: DPItem?, _ selEdge: DPGraph.Edge?, _ nodes: [DPItem], _ lf: DPField, _ m: [String: DPItem]) -> some View {
        if let n = selNode {
            DPFlow(spacing: 6, lineSpacing: 6) {
                HStack(spacing: 4) {
                    Text(reading.name(n)).fontWeight(.semibold).foregroundStyle(DPStyle.ink)
                    Text(lf.label.lowercased())
                }
                .padding(.vertical, 4)
                chips(n, lf, m)
                linkMenu(n, nodes, lf)
            }
            .font(.footnote)
            .foregroundStyle(DPStyle.muted)
        } else if let e = selEdge, let a = m[e.from], let b = m[e.to] {
            HStack(spacing: 4) {
                Text("From")
                Text(reading.name(a)).fontWeight(.semibold).foregroundStyle(DPStyle.ink)
                Text("to")
                Text(reading.name(b)).fontWeight(.semibold).foregroundStyle(DPStyle.ink)
            }
            .font(.footnote)
            .foregroundStyle(DPStyle.muted)
        } else {
            Text("Drag from the dot on a card onto another card to link them.")
                .font(.footnote)
                .foregroundStyle(DPStyle.muted)
        }
    }
}

// MARK: slots

/// view="slots": free times as a grid of days by times of day, seven days at
/// a time; under 512 points an agenda, each day's times in rows that wrap.
/// Pressing a time runs the collection's first per-record action offered on
/// it (Book), else opens it.
struct DPSlotsView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if let sf = DPSlots.startField(node, attrs: reading.attrs) {
            let days = DPSlots.days(reading.items, start: sf.name)
            if days.isEmpty {
                Text(reading.attrs["empty"] ?? "No times left.").foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
            } else if reading.drawn == "slots" {
                grid(days, sf)
            } else {
                agenda(days, sf)
            }
        }
    }

    private func slot(_ it: DPItem, _ sf: DPField, _ day: String) -> some View {
        let st = it.attrs[sf.name] ?? ""
        let en = reading.attrs["end-by"].flatMap { it.attrs[$0] } ?? ""
        let act = reading.itemActions.first { doc.offers($0, on: it) }
        let what = act?.attrs["label"] ?? (onOpen != nil ? "Open" : "")
        let t = reading.titleField.map { it.words($0.name) } ?? ""
        var words = "\(DPSlots.dayLabel(day)), \(DPSlots.time(st))"
        if !en.isEmpty { words += " to \(DPSlots.time(en))" }
        if !t.isEmpty { words += ", \(t)" }
        if !what.isEmpty { words += ", \(what)" }
        return Button {
            if !doc.pressSlot(node, start: st, field: sf.name) { onOpen?(it) }
        } label: {
            VStack(spacing: 1) {
                Text(DPSlots.time(st)).font(.subheadline.weight(.medium)).monospacedDigit().lineLimit(1)
                if !t.isEmpty { Text(t).font(.caption2).foregroundStyle(DPStyle.muted).lineLimit(1) }
            }
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(DPStyle.card, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(DPStyle.line))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(DPStyle.ink)
        .disabled(act == nil && onOpen == nil)
        .accessibilityLabel(words)
    }

    private func grid(_ all: [DPSlotDay], _ sf: DPField) -> some View {
        let key = "slots:\(node.id)"
        let at = min(max(Int(doc.looking[key] ?? "") ?? 0, 0), max(all.count - 1, 0))
        let days = Array(all[at..<min(at + 7, all.count)])
        let times = DPSlots.times(days, start: sf.name)
        return VStack(alignment: .leading, spacing: 10) {
            if all.count > 7, let a = days.first, let b = days.last {
                HStack(spacing: 4) {
                    Button { doc.looking[key] = String(max(0, at - 7)) } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                        .disabled(at == 0)
                        .accessibilityLabel("Earlier days")
                    Text("\(DPSlots.dayLabel(a.day)) to \(DPSlots.dayLabel(b.day))").font(.subheadline.weight(.semibold))
                    Button { doc.looking[key] = String(at + 7) } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }
                        .disabled(at + 7 >= all.count)
                        .accessibilityLabel("Later days")
                }
                .foregroundStyle(DPStyle.ink)
            }
            Grid(horizontalSpacing: 7, verticalSpacing: 6) {
                GridRow {
                    ForEach(days) { d in
                        Text(DPSlots.dayLabel(d.day))
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(DPStyle.muted)
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityAddTraits(.isHeader)
                    }
                }
                Divider()
                ForEach(times, id: \.self) { t in
                    GridRow {
                        ForEach(days) { d in
                            if let it = d.items.first(where: { DPSlots.hhmm($0.attrs[sf.name] ?? "") == t }) {
                                slot(it, sf, d.day)
                            } else {
                                Color.clear.frame(height: 44)
                            }
                        }
                    }
                }
            }
        }
    }

    private func agenda(_ days: [DPSlotDay], _ sf: DPField) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(days.enumerated()), id: \.element.id) { i, d in
                if i > 0 { Divider() }
                VStack(alignment: .leading, spacing: 8) {
                    Text(DPSlots.dayLabel(d.day))
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(DPStyle.muted)
                        .accessibilityAddTraits(.isHeader)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 7)], spacing: 7) {
                        ForEach(d.items) { it in slot(it, sf, d.day) }
                    }
                }
                .padding(.vertical, 10)
            }
        }
    }
}

// MARK: map

/// One record's place on a map.
private struct DPMapPoint: Identifiable {
    let item: DPItem
    let lat: Double
    let lng: Double
    var id: String { item.id }
    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
}

/// view="map": a MapKit map with a pin per record at its place (`at-by`).
/// A press on a pin opens its record; hold a pin and drag it, or hold the
/// map and choose Move here, to file setAttr on the place; a press on the
/// map adds a place there when the collection takes new records. Where the
/// person leaves the map is kept as `center` and `zoom`, looks. The phone
/// draws Apple's maps, so `tiles` and `credit` (for a browser's tiles) are
/// not needed. Under 300 points, a list of places with their coordinates.
struct DPMapView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var position: MapCameraPosition = .automatic
    /// The center and zoom the map was last set to, or last filed.
    @State private var shownView: String?
    @State private var asking: CLLocationCoordinate2D?
    @State private var dragging: String?
    @State private var drag: CGSize = .zero

    private var field: DPField? { reading.attrs["at-by"].flatMap { node.field(named: $0) } }
    private var fileView: String { "\(reading.attrs["center"] ?? "")|\(reading.attrs["zoom"] ?? "")" }

    /// The place a record added from the bar takes: the middle of the map.
    static func newPlace(_ node: DPNode, _ reading: DPCollectionReading, _ doc: DPDocument) -> [(String, String)] {
        guard reading.drawn == "map", let af = reading.attrs["at-by"], let c = doc.looking["map:\(node.id)"] else { return [] }
        return [(af, c)]
    }

    var body: some View {
        if let af = field {
            if reading.drawn == "map-list" { list(af) } else { map(af) }
        }
    }

    private func points(_ af: DPField) -> [DPMapPoint] {
        reading.items.compactMap { it in DPPlace.parse(it.attrs[af.name]).map { DPMapPoint(item: it, lat: $0.lat, lng: $0.lng) } }
    }

    private func list(_ af: DPField) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(reading.items.enumerated()), id: \.element.id) { i, it in
                if i > 0 { Divider().padding(.leading, 14) }
                HStack {
                    Text(reading.name(it)).fontWeight(.medium)
                    Spacer()
                    Text(DPPlace.words(it.attrs[af.name]) ?? "No place yet").font(.footnote).foregroundStyle(DPStyle.muted).monospacedDigit()
                }
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(it.id == openID ? DPStyle.accentSoft : Color.clear)
                .contentShape(Rectangle())
                .onTapGesture { onOpen?(it) }
            }
        }
        .dpCard()
    }

    private func map(_ af: DPField) -> some View {
        let pts = points(af)
        let unplaced = reading.items.filter { DPPlace.parse($0.attrs[af.name]) == nil }
        let w = Double(max(200, reading.width)), h = DPPlace.mapHeight(w)
        return VStack(alignment: .leading, spacing: 8) {
            MapReader { proxy in
                Map(position: $position) {
                    ForEach(pts) { p in
                        Annotation(reading.name(p.item), coordinate: p.coordinate, anchor: .bottom) {
                            pin(p, af, proxy)
                        }
                    }
                }
                .mapStyle(.standard(pointsOfInterest: .excludingAll))
                .onMapCameraChange(frequency: .onEnd) { ctx in
                    let c = ctx.region.center
                    let here = DPPlace.string(c.latitude, c.longitude)
                    if doc.looking["map:\(node.id)"] != here { doc.looking["map:\(node.id)"] = here }
                    // Only where the person moved it is kept, never the fit.
                    guard position.positionedByUser else { return }
                    let z = DPPlace.zoom(lngSpan: ctx.region.span.longitudeDelta, width: w)
                    shownView = "\(here)|\(DPPlace.zoomString(z))"
                    doc.setMapView(reading.targetID, lat: c.latitude, lng: c.longitude, zoom: z)
                }
                .onTapGesture { pt in press(pt, proxy, pts, af) }
                .simultaneousGesture(LongPressGesture(minimumDuration: 0.5).sequenced(before: DragGesture(minimumDistance: 0)).onEnded { v in
                    if case .second(true, let d?) = v, let c = proxy.convert(d.location, from: .local) { asking = c }
                })
            }
            .frame(height: CGFloat(h))
            .clipShape(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous).strokeBorder(DPStyle.line))
            .accessibilityLabel("Map")
            if !unplaced.isEmpty {
                DPFlow(spacing: 6, lineSpacing: 6) {
                    Text("No place yet").font(.footnote).foregroundStyle(DPStyle.muted).padding(.vertical, 5)
                    ForEach(unplaced) { it in
                        Button(reading.name(it)) { onOpen?(it) }
                            .font(.footnote)
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .tint(DPStyle.ink)
                    }
                }
            }
        }
        .onAppear { follow(w) }
        .onChange(of: fileView) { follow(w) }
        .confirmationDialog("Put a place here", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
            if let c = asking { here(c, pts, unplaced, af) }
        }
    }

    /// The map follows the file's center and zoom when they change from
    /// elsewhere; with none, it fits its places.
    private func follow(_ w: Double) {
        guard fileView != shownView else { return }
        shownView = fileView
        if let c = DPPlace.parse(reading.attrs["center"]), let z = Double(reading.attrs["zoom"] ?? ""), z > 0 {
            let span = MKCoordinateSpan(latitudeDelta: DPPlace.latSpan(zoom: z, height: DPPlace.mapHeight(w), lat: c.lat), longitudeDelta: DPPlace.lngSpan(zoom: z, width: w))
            position = .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: c.lat, longitude: c.lng), span: span))
        } else {
            position = .automatic
        }
    }

    /// A press near a pin opens its record; anywhere else it adds a place
    /// there, when the collection takes new records.
    private func press(_ pt: CGPoint, _ proxy: MapProxy, _ pts: [DPMapPoint], _ af: DPField) {
        for p in pts {
            if let s = proxy.convert(p.coordinate, to: .local), hypot(s.x - pt.x, s.y - 16 - pt.y) < 26 { onOpen?(p.item); return }
        }
        guard reading.addLabel != nil, let c = proxy.convert(pt, from: .local) else { return }
        if let it = doc.addPlace(to: node, field: af.name, lat: c.latitude, lng: c.longitude) { onOpen?(it) }
    }

    /// Move here: the open record, or any; Add here.
    @ViewBuilder private func here(_ c: CLLocationCoordinate2D, _ pts: [DPMapPoint], _ unplaced: [DPItem], _ af: DPField) -> some View {
        let open = reading.items.first { $0.id == openID }
        let movable = open.map { [$0] } ?? (unplaced + pts.map(\.item)).prefix(8).map { $0 }
        ForEach(movable) { it in
            Button("Move \(reading.name(it)) here") { doc.setPlace(it, field: af.name, lat: c.latitude, lng: c.longitude) }
        }
        if let add = reading.addLabel {
            Button("\(add) here") {
                if let it = doc.addPlace(to: node, field: af.name, lat: c.latitude, lng: c.longitude) { onOpen?(it) }
            }
        }
    }

    private func pin(_ p: DPMapPoint, _ af: DPField, _ proxy: MapProxy) -> some View {
        let open = p.item.id == openID
        return Image(systemName: "mappin.circle.fill")
            .font(.system(size: 30))
            .symbolRenderingMode(.palette)
            .foregroundStyle(Color.white, open ? DPStyle.ink : DPStyle.accent)
            .shadow(color: .black.opacity(0.25), radius: 1, y: 1)
            .scaleEffect(dragging == p.id ? 1.15 : 1)
            .offset(dragging == p.id ? drag : .zero)
            .onTapGesture { onOpen?(p.item) }
            // Hold, then drag: the place moves where the pin's point is let go.
            .gesture(LongPressGesture(minimumDuration: 0.3).sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .global))
                .onChanged { v in
                    if case .second(true, let d) = v { dragging = p.id; drag = d?.translation ?? .zero }
                }
                .onEnded { v in
                    dragging = nil
                    drag = .zero
                    guard case .second(true, let d?) = v, hypot(d.translation.width, d.translation.height) > 3,
                          let tip = proxy.convert(p.coordinate, to: .global),
                          let c = proxy.convert(CGPoint(x: tip.x + d.translation.width, y: tip.y + d.translation.height), from: .global) else { return }
                    doc.setPlace(p.item, field: af.name, lat: c.latitude, lng: c.longitude)
                })
            .accessibilityLabel("\(reading.name(p.item)), \(DPPlace.words(p.item.attrs[af.name]) ?? "")")
            .accessibilityAddTraits(.isButton)
    }
}

// MARK: player

/// The sound or film a player plays: AVPlayer, its time and length, and what
/// happens when it ends. Kept by the view, never filed.
@MainActor
@Observable
final class DPPlayback {
    let player = AVPlayer()
    var playing = false
    var time: Double = 0
    var duration: Double = 0
    var failed = false
    /// Play was pressed on this source: only then is a failure said.
    var tried = false
    /// Play the next source as soon as it is loaded.
    @ObservationIgnored var wantPlay = false
    @ObservationIgnored var onEnd: (() -> Void)?
    @ObservationIgnored private(set) var key: String?
    @ObservationIgnored private var watching = false

    /// Its clock and its end, watched once it first loads (a playback the
    /// view throws away never watches anything).
    private func watch() {
        guard !watching else { return }
        watching = true
        _ = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 4), queue: .main) { [weak self] t in
            MainActor.assumeIsolated { self?.tick(t) }
        }
        _ = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak self] n in
            let item = n.object as AnyObject?
            MainActor.assumeIsolated { self?.ended(item) }
        }
        // Another sound started (a detail's, or another player): this one stops.
        _ = NotificationCenter.default.addObserver(forName: .dpSoundStarts, object: nil, queue: .main) { [weak self] n in
            let other = n.object as AnyObject?
            MainActor.assumeIsolated { if let self, other !== self, self.playing { self.pause() } }
        }
    }

    private func tick(_ t: CMTime) {
        if t.seconds.isFinite { time = t.seconds }
        if let d = player.currentItem?.duration.seconds, d.isFinite, d > 0 { duration = d }
    }

    private func ended(_ item: AnyObject?) {
        guard let item, item === player.currentItem else { return }
        playing = false
        onEnd?()
    }

    /// The record that plays now; a new one starts from its beginning.
    func load(_ url: URL?, key: String) {
        watch()
        guard self.key != key else { return }
        self.key = key
        time = 0
        duration = 0
        failed = false
        tried = false
        guard let url else { player.replaceCurrentItem(with: nil); playing = false; return }
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        // Its length, or that it cannot be played (a file that is not there).
        Task { [weak self] in
            do {
                let (playable, d) = try await item.asset.load(.isPlayable, .duration)
                guard let self, self.player.currentItem === item else { return }
                if d.seconds.isFinite, d.seconds > 0 { self.duration = d.seconds }
                if !playable { self.failed = true; self.playing = false }
            } catch {
                guard let self, self.player.currentItem === item else { return }
                self.failed = true
                self.playing = false
            }
        }
        if wantPlay { play() } else { playing = false }
    }

    func play() {
        wantPlay = true
        tried = true
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        #endif
        if duration > 0, time >= duration - 0.05 { player.seek(to: .zero); time = 0 }
        NotificationCenter.default.post(name: .dpSoundStarts, object: self)
        player.play()
        playing = player.currentItem != nil && !failed
    }

    func pause() {
        wantPlay = false
        player.pause()
        playing = false
    }

    func seek(_ t: Double) {
        time = t
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600))
    }
}

/// view="player": a stage over the queue. The stage plays the record whose
/// `now-by` toggle is on, with play and pause, previous, next and a
/// scrubber; when one ends the next plays. Playing another files setAttr on
/// the now toggle (one: the other off, in the same step). The queue is the
/// collection's records, each with a play mark, moved up and down from its
/// menu. Over 720 points the queue sits beside the stage.
struct DPPlayerView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var playback = DPPlayback()

    private var srcField: DPField? { reading.attrs["src-by"].flatMap { node.field(named: $0) } }
    private var nowField: String? { reading.attrs["now-by"].flatMap { node.field(named: $0)?.name } }

    var body: some View {
        if let sf = srcField {
            let queue = reading.items
            let cur = DPPlayerQueue.current(queue, now: nowField, chosen: doc.looking["player:\(node.id)"])
            let src = cur.flatMap { DPPlayerQueue.src($0, field: sf.name) }
            Group {
                if reading.drawn == "player-wide" {
                    HStack(alignment: .top, spacing: 20) {
                        stage(cur, queue, sf).frame(maxWidth: .infinity)
                        queueList(queue, cur).frame(maxWidth: .infinity)
                    }
                } else {
                    VStack(spacing: 12) {
                        stage(cur, queue, sf)
                        queueList(queue, cur)
                    }
                }
            }
            .onChange(of: "\(cur?.id ?? "")|\(src ?? "")", initial: true) { _, key in
                playback.load(doc.resolve(src), key: key)
            }
            .onAppear { watchEnd() }
            .onDisappear { playback.pause() }
        }
    }

    /// When one ends the next plays: the now toggle moves to it.
    private func watchEnd() {
        let d = doc, n = node, nf = nowField, p = playback
        p.onEnd = { [weak d, weak p] in
            guard let d, let p else { return }
            let q = d.shown(n)
            let cur = DPPlayerQueue.current(q, now: nf, chosen: d.looking["player:\(n.id)"])
            if let next = DPPlayerQueue.step(q, from: cur, by: 1) { p.wantPlay = true; d.play(next, in: n, now: nf) } else { p.wantPlay = false }
        }
    }

    private func playRecord(_ it: DPItem, cur: DPItem?) {
        if it === cur {
            if playback.playing { playback.pause() } else { playback.play() }
        } else {
            playback.wantPlay = true
            doc.play(it, in: node, now: nowField)
        }
    }

    private func step(_ d: Int, _ queue: [DPItem], _ cur: DPItem?) {
        guard let n = DPPlayerQueue.step(queue, from: cur, by: d) else { return }
        playback.wantPlay = playback.wantPlay || playback.playing
        doc.play(n, in: node, now: nowField)
    }

    private func stage(_ cur: DPItem?, _ queue: [DPItem], _ sf: DPField) -> some View {
        let sub = reading.showFields.filter { $0.id != sf.id && $0.name != nowField && !$0.isWords }
        return VStack(spacing: 10) {
            if sf.type == "video" {
                VideoPlayer(player: playback.player)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            } else if let cur, let pic = doc.picture(of: node) {
                DPPictureView(picture: pic, scope: doc.scope(of: cur)).frame(width: 144, height: 144)
            }
            Text(cur.map { reading.name($0) } ?? "Nothing to play")
                .font(.title3.weight(.medium))
                .multilineTextAlignment(.center)
            if let cur {
                let shown = sub.filter { DPFieldValue.has($0, cur) }
                if !shown.isEmpty {
                    DPFlow(spacing: 10) {
                        ForEach(shown) { f in DPFieldValue(field: f, item: cur) }
                    }
                    .font(.subheadline)
                    .foregroundStyle(DPStyle.muted)
                }
            }
            if playback.failed && playback.tried {
                Text("Couldn't play this \(sf.type == "video" ? "video" : "sound"). Its file is missing or can't be read.")
                    .font(.footnote)
                    .foregroundStyle(DPStyle.muted)
                    .multilineTextAlignment(.center)
            }
            VStack(spacing: 2) {
                Slider(value: Binding(get: { playback.time }, set: { playback.seek($0) }), in: 0...max(playback.duration, 0.01))
                    .tint(DPStyle.ink)
                    .disabled(playback.duration <= 0)
                    .accessibilityLabel("Position")
                    .accessibilityValue(DPPlayerQueue.clock(playback.time))
                HStack {
                    Text(DPPlayerQueue.clock(playback.time))
                    Spacer()
                    Text(DPPlayerQueue.clock(playback.duration))
                }
                .font(.caption)
                .monospacedDigit()
                .foregroundStyle(DPStyle.muted)
                .accessibilityHidden(true)
            }
            HStack(spacing: 28) {
                Button {
                    if playback.time > 2 { playback.seek(0) } else { step(-1, queue, cur) }
                } label: {
                    Image(systemName: "backward.fill").font(.title3).frame(width: 44, height: 44)
                }
                .disabled(DPPlayerQueue.step(queue, from: cur, by: -1) == nil && playback.time <= 2)
                .accessibilityLabel("Previous")
                Button {
                    if let cur { playRecord(cur, cur: cur) }
                } label: {
                    Image(systemName: playback.playing ? "pause.fill" : "play.fill")
                        .font(.title2)
                        .foregroundStyle(DPStyle.paper)
                        .frame(width: 56, height: 56)
                        .background(DPStyle.ink, in: Circle())
                }
                .disabled(cur == nil)
                .accessibilityLabel(playback.playing ? "Pause" : "Play")
                Button { step(1, queue, cur) } label: {
                    Image(systemName: "forward.fill").font(.title3).frame(width: 44, height: 44)
                }
                .disabled(DPPlayerQueue.step(queue, from: cur, by: 1) == nil)
                .accessibilityLabel("Next")
            }
            .buttonStyle(.plain)
            .foregroundStyle(DPStyle.ink)
        }
        .padding(16)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Now playing")
        .dpCard()
    }

    /// The queue: a play mark at the start of each row, the one playing
    /// filled; Move up and Move down in a row's menu reorder the collection.
    private func queueList(_ queue: [DPItem], _ cur: DPItem?) -> some View {
        let meta = reading.showFields.filter { $0.id != srcField?.id && $0.name != nowField && !$0.isWords }
        return VStack(spacing: 0) {
            ForEach(Array(queue.enumerated()), id: \.element.id) { i, it in
                if i > 0 { Divider().padding(.leading, 60) }
                let isCur = it === cur
                let sounding = isCur && playback.playing
                HStack(spacing: 12) {
                    Button { playRecord(it, cur: cur) } label: {
                        Image(systemName: sounding ? "pause.fill" : "play.fill")
                            .font(.footnote)
                            .foregroundStyle(isCur ? DPStyle.paper : DPStyle.ink)
                            .frame(width: 36, height: 36)
                            .background(isCur ? DPStyle.ink : Color.clear, in: Circle())
                            .overlay(Circle().strokeBorder(isCur ? DPStyle.ink : DPStyle.line))
                            .frame(width: 44, height: 44)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(sounding ? "Pause" : "Play") \(reading.name(it))")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(reading.name(it)).fontWeight(isCur ? .semibold : .medium)
                        let shown = meta.filter { DPFieldValue.has($0, it) }
                        if !shown.isEmpty {
                            HStack(spacing: 8) { ForEach(shown) { f in DPFieldValue(field: f, item: it) } }
                                .font(.footnote)
                                .foregroundStyle(DPStyle.muted)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 8)
                .frame(minHeight: 52)
                .background(it.id == openID ? DPStyle.accentSoft : Color.clear)
                .contentShape(Rectangle())
                .onTapGesture { onOpen?(it) }
                .contextMenu {
                    if reading.reorderable {
                        Button("Move up", systemImage: "arrow.up") { doc.shift(it, by: -1, among: queue) }.disabled(i == 0)
                        Button("Move down", systemImage: "arrow.down") { doc.shift(it, by: 1, among: queue) }.disabled(i == queue.count - 1)
                    }
                    if reading.removable { Button("Remove", systemImage: "trash", role: .destructive) { doc.remove(it) } }
                }
                .accessibilityAction(named: "Move up") { if reading.reorderable, i > 0 { doc.shift(it, by: -1, among: queue) } }
                .accessibilityAction(named: "Move down") { if reading.reorderable, i < queue.count - 1 { doc.shift(it, by: 1, among: queue) } }
            }
        }
        .dpCard()
    }
}

// MARK: timeline

/// Bars on lanes along an axis of days, or of numbers (`unit` s, min or h:
/// clips on tracks). A record with no end is a milestone. Drag a bar to move
/// it (setAttr its start and its end, one step); drag its right edge to file
/// its end alone. `links-by` names what a record waits on, drawn as arrows
/// from their ends to its start. With `context`, a strip under the lanes
/// holds every record, small, and the window the lanes show: drag it, its
/// edges, or press the strip, and the window is filed as a look. Under 480
/// points, a list by lane, each record with its span.
struct DPTimelineView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var dragging: String?
    @State private var resizing = false
    @State private var dragX: CGFloat = 0
    /// The window while the strip is dragged ("" is the whole span).
    @State private var liveWindow: String?
    @State private var grab: DPWindowGrab?

    private static let tickH: CGFloat = 20
    private static let laneH: CGFloat = 40
    private static let trackH: CGFloat = 36

    private var startField: DPField? {
        reading.attrs["start-by"].flatMap { node.field(named: $0) } ?? node.fields.first { $0.type == "date" || $0.type == "datetime" }
    }
    private var endField: DPField? { reading.attrs["end-by"].flatMap { node.field(named: $0) } }
    private var linkField: DPField? {
        guard let f = reading.attrs["links-by"].flatMap({ node.field(named: $0) }), f.type == "ref" || f.type == "refs" else { return nil }
        return f
    }
    private var lanes: [DPOption?] { reading.groupField != nil ? reading.groups.map { Optional($0) } : [nil] }
    private func lane(_ it: DPItem) -> Int {
        guard reading.groupField != nil, let g = reading.group(of: it) else { return 0 }
        return max(0, reading.groups.firstIndex { $0.value == g } ?? 0)
    }
    private var nameW: CGFloat { reading.width >= 640 ? 140 : 110 }
    private var trackW: CGFloat { max(120, reading.width - nameW) }
    private var pageKey: String { "timeline:\(node.id)" }

    private func plan(_ sf: DPField) -> DPTimelinePlan? {
        let win = liveWindow.map { $0.isEmpty ? nil : $0 } ?? reading.attrs["window"]
        return DPTimelinePlan.make(items: reading.items, laneOf: { lane($0) }, start: sf, end: endField, unit: reading.attrs["unit"], scale: reading.value("scale"),
                                   window: win, t0: doc.looking[pageKey], trackW: Double(trackW), title: { reading.name($0) }, links: linkField, all: node.items)
    }

    var body: some View {
        if let sf = startField {
            if reading.drawn == "lanes" {
                list(sf)
            } else if let p = plan(sf) {
                wide(p, sf)
            } else if !reading.items.isEmpty {
                Text(DPTimeAxis.of(start: sf, end: endField, unit: nil).numeric ? "Nothing placed yet." : "Nothing dated yet.")
                    .foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
            }
        }
    }

    // MARK: the list

    private func span(_ it: DPItem, _ ax: DPTimeAxis, _ sf: DPField) -> String {
        func show(_ v: String) -> String { ax.numeric ? ax.fmt(Double(v) ?? 0) : DPDerive.shortDate(String(v.prefix(10))) }
        guard let s = it.attrs[sf.name], !s.isEmpty else { return "" }
        guard let ef = endField, let e = it.attrs[ef.name], !e.isEmpty else { return show(s) }
        return "\(show(s)) to \(show(e))"
    }

    private func list(_ sf: DPField) -> some View {
        let ax = DPTimeAxis.of(start: sf, end: endField, unit: reading.attrs["unit"])
        func at(_ it: DPItem) -> Double { let v = it.attrs[sf.name] ?? ""; return ax.valid(v) ? ax.s(v) : .infinity }
        let order = reading.items.enumerated().sorted { at($0.element) == at($1.element) ? $0.offset < $1.offset : at($0.element) < at($1.element) }.map(\.element)
        return VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(lanes.enumerated()), id: \.offset) { li, o in
                let its = order.filter { lane($0) == li }
                if !its.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        if let o { Text(o.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted) }
                        VStack(spacing: 0) {
                            ForEach(Array(its.enumerated()), id: \.element.id) { i, it in
                                if i > 0 { Divider().padding(.leading, 14) }
                                let milestone = endField.flatMap { it.attrs[$0.name] }.map { $0.isEmpty } ?? true
                                HStack {
                                    Image(systemName: milestone ? "diamond.fill" : "rectangle.fill").font(.caption2).foregroundStyle(DPStyle.accent)
                                    Text(reading.name(it)).fontWeight(.medium)
                                    Spacer()
                                    Text(span(it, ax, sf)).font(.footnote).foregroundStyle(DPStyle.muted).monospacedDigit()
                                }
                                .padding(.horizontal, 14)
                                .frame(minHeight: 44)
                                .background(it.id == openID ? DPStyle.accentSoft : Color.clear)
                                .contentShape(Rectangle())
                                .onTapGesture { onOpen?(it) }
                            }
                        }
                        .dpCard()
                    }
                }
            }
        }
    }

    // MARK: the lanes

    private func wide(_ p: DPTimelinePlan, _ sf: DPField) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            head(p)
            ZStack(alignment: .topLeading) {
                VStack(alignment: .leading, spacing: 0) {
                    ticks(p)
                    ForEach(Array(lanes.enumerated()), id: \.offset) { li, o in laneRow(p, li, o, sf) }
                }
                if !p.deps.isEmpty { deps(p) }
            }
            if reading.attrs["context"] != nil { strip(p) }
        }
    }

    private func head(_ p: DPTimelinePlan) -> some View {
        HStack(spacing: 6) {
            if p.paging {
                Button { page(p, -1) } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                    .accessibilityLabel("Earlier")
            }
            Text(p.label).font(.subheadline.weight(.semibold)).monospacedDigit()
            if p.paging {
                Button { page(p, 1) } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }
                    .accessibilityLabel("Later")
            }
            Spacer(minLength: 0)
            if p.windowed {
                Button("Show all") { doc.setAttr(reading.targetID, "window", nil, look: true) }
                    .buttonStyle(.bordered)
                    .tint(DPStyle.ink)
            }
        }
        .foregroundStyle(DPStyle.ink)
    }

    /// Day, week or month at a time: a step is that span.
    private func page(_ p: DPTimelinePlan, _ dir: Int) {
        let span = ["day": 1, "week": 7, "month": 31][reading.value("scale")] ?? 7
        doc.looking[pageKey] = DPExpr.isoOf(Int(p.lo) + span * dir)
    }

    private func ticks(_ p: DPTimelinePlan) -> some View {
        ZStack(alignment: .topLeading) {
            Color.clear.frame(width: nameW + trackW, height: Self.tickH)
            ForEach(Array(p.ticks.enumerated()), id: \.offset) { _, t in
                Text(t.text)
                    .font(.caption2)
                    .monospacedDigit()
                    .foregroundStyle(DPStyle.muted)
                    .fixedSize()
                    .position(x: nameW + CGFloat(t.at) * trackW, y: 8)
            }
        }
        .frame(width: nameW + trackW, height: Self.tickH, alignment: .topLeading)
        .accessibilityHidden(true)
    }

    private func laneRow(_ p: DPTimelinePlan, _ li: Int, _ o: DPOption?, _ sf: DPField) -> some View {
        HStack(spacing: 0) {
            Text(o?.label ?? "")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(DPStyle.muted)
                .lineLimit(2)
                .frame(width: nameW - 8, alignment: .leading)
                .padding(.trailing, 8)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 8, style: .continuous).fill(DPStyle.paper2)
                if let t = p.today {
                    Rectangle()
                        .fill(Color(dpLight: 0xB4533E, dpDark: 0xE07A62).opacity(0.6))
                        .frame(width: 2, height: Self.trackH + 4)
                        .offset(x: CGFloat(t) * trackW - 1, y: -2)
                        .accessibilityHidden(true)
                }
                ForEach(p.bars.filter { $0.lane == li }) { b in
                    if let it = reading.items.first(where: { $0.id == b.id }) {
                        if b.milestone { milestone(b, it, p, sf) } else { bar(b, it, p, sf) }
                    }
                }
            }
            .frame(width: trackW, height: Self.trackH, alignment: .topLeading)
        }
        .frame(height: Self.laneH)
    }

    /// Points to positions on the axis.
    private func per(_ p: DPTimelinePlan) -> Double { max(p.axis.numeric ? p.axis.step : 1, p.hi - p.lo) / Double(trackW) }

    private func finish(_ it: DPItem, _ p: DPTimelinePlan, _ sf: DPField, end: Bool, dx: CGFloat) {
        let d = p.axis.snap(Double(dx) * per(p))
        dragging = nil
        resizing = false
        dragX = 0
        guard d != 0 else { return }
        let ops = end ? p.axis.resizeOps(it, start: sf.name, end: endField?.name, by: d) : p.axis.moveOps(it, start: sf.name, end: endField?.name, by: d)
        doc.perform(ops)
    }

    private func bar(_ b: DPTimelinePlan.Bar, _ it: DPItem, _ p: DPTimelinePlan, _ sf: DPField) -> some View {
        let w = max(CGFloat(b.r - b.l) * trackW, trackW * 0.012)
        let live = dragging == b.id
        let width = live && resizing ? max(8, w + dragX) : w
        let x = CGFloat(b.l) * trackW + (live && !resizing ? dragX : 0)
        let open = it.id == openID
        let cut = b.cutStart || b.cutEnd
        return Text(b.title)
            .font(.caption)
            .lineLimit(1)
            .padding(.horizontal, 7)
            .frame(width: width, height: 26, alignment: .leading)
            .background(open ? DPStyle.accentSoft : DPStyle.card, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous)
                .strokeBorder(open ? DPStyle.accent : (cut ? DPStyle.faint : DPStyle.line), style: StrokeStyle(lineWidth: 1, dash: cut ? [3, 3] : [])))
            .overlay(alignment: .trailing) {
                if b.hasEnd && endField != nil { endHandle(b, it, p, sf) }
            }
            .contentShape(Rectangle())
            .onTapGesture { onOpen?(it) }
            .gesture(DragGesture(minimumDistance: 6)
                .onChanged { v in dragging = b.id; resizing = false; dragX = v.translation.width }
                .onEnded { v in finish(it, p, sf, end: false, dx: v.translation.width) })
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(b.title), \(span(it, p.axis, sf))")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(named: "Later") { _ = doc.perform(p.axis.moveOps(it, start: sf.name, end: endField?.name, by: p.axis.step)) }
            .accessibilityAction(named: "Earlier") { _ = doc.perform(p.axis.moveOps(it, start: sf.name, end: endField?.name, by: -p.axis.step)) }
            .offset(x: x, y: 5)
    }

    /// The right edge: a drag files the end alone.
    private func endHandle(_ b: DPTimelinePlan.Bar, _ it: DPItem, _ p: DPTimelinePlan, _ sf: DPField) -> some View {
        Color.clear
            .frame(width: 18, height: 26)
            .overlay { Capsule().fill(DPStyle.faint).frame(width: 2, height: 10) }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 2)
                .onChanged { v in dragging = b.id; resizing = true; dragX = v.translation.width }
                .onEnded { v in finish(it, p, sf, end: true, dx: v.translation.width) })
            .accessibilityHidden(true)
    }

    private func milestone(_ b: DPTimelinePlan.Bar, _ it: DPItem, _ p: DPTimelinePlan, _ sf: DPField) -> some View {
        let x = CGFloat(b.l) * trackW + (dragging == b.id ? dragX : 0)
        let labelW = min(220, CGFloat(b.title.count) * 6.8 + 8)
        let diamond = Rectangle()
            .fill(it.id == openID ? DPStyle.accent : DPStyle.ink)
            .frame(width: 10, height: 10)
            .rotationEffect(.degrees(45))
            .frame(width: 14, height: 14)
        let words = Text(b.title).font(.caption).lineLimit(1).frame(width: labelW, alignment: b.labelLeft ? .trailing : .leading)
        return HStack(spacing: 6) {
            if b.labelLeft { words; diamond } else { diamond; words }
        }
        .frame(height: 26)
        .contentShape(Rectangle())
        .onTapGesture { onOpen?(it) }
        .gesture(DragGesture(minimumDistance: 6)
            .onChanged { v in dragging = b.id; resizing = false; dragX = v.translation.width }
            .onEnded { v in finish(it, p, sf, end: false, dx: v.translation.width) })
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(b.title), \(span(it, p.axis, sf))")
        .accessibilityAddTraits(.isButton)
        .offset(x: b.labelLeft ? x - labelW - 13 : x - 7, y: 5)
    }

    /// What waits on what: arrows drawn over the lanes, from the end of what
    /// a record waits on to its start.
    private func deps(_ p: DPTimelinePlan) -> some View {
        let tw = Double(trackW), x0 = Double(nameW)
        func y(_ b: DPTimelinePlan.Bar) -> Double { Double(Self.tickH) + Double(b.lane) * Double(Self.laneH) + Double(Self.laneH - Self.trackH) / 2 + 18 }
        func right(_ b: DPTimelinePlan.Bar) -> Double { x0 + b.r * tw + (b.milestone ? 7 : 0) }
        func left(_ b: DPTimelinePlan.Bar) -> Double { x0 + b.l * tw - (b.milestone ? 7 : 0) }
        return Canvas { ctx, _ in
            for d in p.deps {
                guard let a = p.bars.first(where: { $0.id == d.from }), let b = p.bars.first(where: { $0.id == d.to }) else { continue }
                let steps = DPTimelinePlan.depPath(from: DPPt(right(a), y(a)), to: DPPt(left(b), y(b)))
                ctx.stroke(DPStepsShape.path(steps), with: .color(DPStyle.muted), style: StrokeStyle(lineWidth: 1.25, lineJoin: .round))
                ctx.fill(DPStepsShape.arrow(steps, length: 6.5), with: .color(DPStyle.muted))
            }
        }
        .frame(width: nameW + trackW, height: Self.tickH + CGFloat(lanes.count) * Self.laneH)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // MARK: the context strip

    private func strip(_ p: DPTimelinePlan) -> some View {
        let n = max(lanes.count, 1)
        let rowH = CGFloat(max(2, min(6, 34 / n)))
        let h = max(28, 8 + CGFloat(n) * (rowH + 2))
        let wl = CGFloat(p.winL) * trackW, wr = CGFloat(p.winR) * trackW
        return HStack(spacing: 0) {
            Color.clear.frame(width: nameW, height: 1)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 8, style: .continuous).fill(DPStyle.paper2)
                ForEach(Array(p.marks.enumerated()), id: \.offset) { _, m in
                    RoundedRectangle(cornerRadius: 1)
                        .fill(DPStyle.faint)
                        .frame(width: max(2, CGFloat(m.w) * trackW), height: rowH)
                        .offset(x: CGFloat(m.l) * trackW, y: 4 + CGFloat(m.lane) * (rowH + 2))
                }
                RoundedRectangle(cornerRadius: 6, style: .continuous)
                    .fill(DPStyle.accent.opacity(0.14))
                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(DPStyle.accent, lineWidth: 1.5))
                    .overlay(alignment: .leading) { Capsule().fill(DPStyle.accent).frame(width: 2, height: h * 0.44).padding(.leading, 4) }
                    .overlay(alignment: .trailing) { Capsule().fill(DPStyle.accent).frame(width: 2, height: h * 0.44).padding(.trailing, 4) }
                    .frame(width: max(wr - wl, 10), height: h)
                    .offset(x: wl)
            }
            .frame(width: trackW, height: h, alignment: .topLeading)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { v in
                    let x0 = Double(v.startLocation.x / trackW)
                    if grab == nil {
                        let tol = Double(16 / trackW)
                        let edge: String? = abs(x0 - p.winL) <= tol ? "l" : abs(x0 - p.winR) <= tol ? "r" : nil
                        grab = DPWindowGrab(plan: p, edge: edge, inside: x0 > p.winL && x0 < p.winR)
                    }
                    guard let g = grab else { return }
                    let (a, b) = g.plan.dragWindow(edge: g.edge, inside: g.inside, x0: x0, x: Double(v.location.x / trackW))
                    liveWindow = g.plan.windowValue(a, b) ?? ""
                }
                .onEnded { _ in
                    let val = liveWindow.flatMap { $0.isEmpty ? nil : $0 }
                    grab = nil
                    liveWindow = nil
                    if val != reading.attrs["window"] { doc.setAttr(reading.targetID, "window", val, look: true) }
                })
            .accessibilityElement()
            .accessibilityLabel("Shown: \(p.label)")
            .accessibilityHint("Swipe up or down to move it.")
            .accessibilityAdjustableAction { dir in
                let w = max(p.axis.step, p.hi - p.lo)
                let d = max(p.axis.step, DPViewMath.jsRound(w * 0.1 / p.axis.step) * p.axis.step) * (dir == .increment ? 1 : -1)
                let a = max(p.fullLo, min(p.fullHi - w, max(p.fullLo, p.lo) + d))
                doc.setAttr(reading.targetID, "window", p.windowValue(a, a + w), look: true)
            }
        }
    }
}

/// A drag on a context strip: the plan it began on, and what it holds.
struct DPWindowGrab {
    let plan: DPTimelinePlan
    let edge: String?
    let inside: Bool
}

// MARK: stories

/// One at a time with `advance`: each record moves on by itself after so
/// many seconds, a segment per record along the top filling with time. A
/// press holds it; a tap on the left third goes back, elsewhere on. With
/// `cover`, the picture fills the frame and the words sit on it. A story is
/// read, not typed into; Previous, pause and Skip are under it.
struct DPStoryView: View {
    let node: DPNode
    let reading: DPCollectionReading
    @Environment(DPDocument.self) private var doc
    @Environment(\.scenePhase) private var phase
    @State private var elapsed: Double = 0
    @State private var held = false
    @State private var away = false
    @State private var ended = false
    @State private var history: [String] = []

    private var curKey: String { "story:\(node.id)" }
    private var pausedKey: String { "story-paused:\(node.id)" }
    private var seconds: Double { max(0.5, Double(reading.attrs["advance"] ?? "") ?? 5) }
    private var paused: Bool { doc.looking[pausedKey] != nil }
    private var frameW: CGFloat { reading.coverField != nil ? min(reading.width, 480) : reading.width }

    var body: some View {
        let items = reading.items
        let order = items.map(\.id)
        let cur = items.first { $0.id == doc.looking[curKey] } ?? items.first
        let at = cur.flatMap { c in items.firstIndex { $0 === c } } ?? 0
        VStack(spacing: 12) {
            if let cur {
                story(cur, count: items.count, at: at, order: order)
                bar(cur, order: order)
            } else {
                Text(reading.attrs["empty"] ?? "Nothing to show yet.").foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 40)
            }
        }
        .frame(maxWidth: reading.coverField != nil ? CGFloat(480) : CGFloat.infinity)
        .frame(maxWidth: .infinity)
        .task(id: cur?.id) { await run(order, cur?.id) }
        .onChange(of: phase) { _, p in away = p != .active }
    }

    /// The clock: the time that has passed, checked twenty times a second
    /// (a long gap counts as a quarter second, as the web caps a frame),
    /// stopped while paused, held, at the end, or away.
    private func run(_ order: [String], _ cur: String?) async {
        if !ended { elapsed = 0 }
        let clock = ContinuousClock()
        var last = clock.now
        while !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(50))
            if Task.isCancelled { return }
            let now = clock.now
            let gap = Double((now - last).components.attoseconds) / 1e18 + Double((now - last).components.seconds)
            last = now
            guard !paused, !held, !away, !ended else { continue }
            elapsed = min(seconds, elapsed + min(0.25, gap))
            if elapsed >= seconds { step(1, order: order, cur: cur) }
        }
    }

    private func step(_ d: Int, order: [String], cur: String?) {
        if d > 0 {
            if let n = DPStory.step(order, from: cur, by: 1) {
                if let cur { history.append(cur) }
                ended = false
                doc.looking[curKey] = n
            } else {
                ended = true
                elapsed = seconds
                doc.looking[pausedKey] = "end"
            }
        } else if let back = history.popLast() {
            ended = false
            doc.looking[curKey] = back
        } else {
            elapsed = 0
        }
    }

    /// Pause or play; at the end, Play starts over.
    private func toggle(_ order: [String]) {
        if ended {
            history = []
            ended = false
            elapsed = 0
            doc.looking[curKey] = order.first
            doc.looking[pausedKey] = nil
        } else {
            doc.looking[pausedKey] = paused ? nil : "paused"
        }
    }

    private func segments(_ count: Int, at: Int, onPhoto: Bool) -> some View {
        HStack(spacing: 4) {
            ForEach(0..<count, id: \.self) { k in
                let f = k < at ? 1 : k == at ? min(1, elapsed / seconds) : 0
                Capsule()
                    .fill(onPhoto ? Color.white.opacity(0.38) : DPStyle.line)
                    .frame(height: 3)
                    .overlay(alignment: .leading) {
                        GeometryReader { g in
                            Capsule().fill(onPhoto ? Color.white : DPStyle.ink).frame(width: g.size.width * CGFloat(f))
                        }
                    }
            }
        }
        .frame(height: 3)
        .accessibilityHidden(true)
    }

    /// The fields `show` names, as words: on a photo, in one quiet line.
    private func metaWords(_ it: DPItem) -> String {
        reading.showFields.compactMap { f in
            guard let v = it.attrs[f.name], !v.isEmpty else { return nil }
            return f.type == "toggle" ? f.label : doc.display(f, v)
        }.joined(separator: " · ")
    }

    private func story(_ it: DPItem, count: Int, at: Int, order: [String]) -> some View {
        let img = reading.coverField.flatMap { it.images[$0.name] } ?? node.fields.first { $0.type == "image" }.flatMap { it.images[$0.name] }
        let title = reading.name(it)
        return Group {
            if reading.coverField != nil {
                Color.clear
                    .aspectRatio(4 / 5, contentMode: .fit)
                    .overlay { DPFillPicture(src: img?.src, alt: img?.alt) }
                    .overlay {
                        LinearGradient(stops: [.init(color: .black.opacity(0), location: 0.45), .init(color: .black.opacity(0.62), location: 1)], startPoint: .top, endPoint: .bottom)
                    }
                    .overlay(alignment: .bottomLeading) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(title).font(.title3.weight(.semibold)).foregroundStyle(Color.white)
                            let m = metaWords(it)
                            if !m.isEmpty { Text(m).font(.subheadline).foregroundStyle(Color.white.opacity(0.86)) }
                        }
                        .padding(16)
                    }
                    .overlay(alignment: .top) { segments(count, at: at, onPhoto: true).padding(.horizontal, 12).padding(.top, 11) }
                    .clipShape(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    segments(count, at: at, onPhoto: false)
                    if let img { DPCover(image: img, title: title, height: 220) }
                    Text(title).font(.title2.weight(.semibold))
                    DPFlow(spacing: 10) {
                        ForEach(reading.showFields.filter { DPFieldValue.has($0, it) }) { f in DPFieldValue(field: f, item: it) }
                    }
                    .font(.subheadline)
                    .foregroundStyle(DPStyle.muted)
                }
                .padding(14)
                .dpCard()
            }
        }
        .contentShape(Rectangle())
        .onTapGesture { loc in step(loc.x < frameW / 3 ? -1 : 1, order: order, cur: it.id) }
        .onLongPressGesture(minimumDuration: 0.25, maximumDistance: 12, perform: {}, onPressingChanged: { held = $0 })
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(at + 1) of \(count): \(title)\(metaWords(it).isEmpty ? "" : ", " + metaWords(it))")
        .accessibilityAction(named: "Next") { step(1, order: order, cur: it.id) }
        .accessibilityAction(named: "Previous") { step(-1, order: order, cur: it.id) }
    }

    /// Previous, pause or play, the actions, and Skip, as the web's focus bar.
    private func bar(_ it: DPItem, order: [String]) -> some View {
        let acts = reading.itemActions.filter { doc.offers($0, on: it) }
        let stopped = paused || ended
        return HStack(spacing: 10) {
            Button("Previous") { step(-1, order: order, cur: it.id) }
                .buttonStyle(.bordered)
                .tint(DPStyle.ink)
                .disabled(history.isEmpty)
            Spacer(minLength: 0)
            Button { toggle(order) } label: {
                Image(systemName: stopped ? "play.fill" : "pause.fill").frame(width: 36, height: 36)
            }
            .buttonStyle(.plain)
            .foregroundStyle(DPStyle.ink)
            .accessibilityLabel(stopped ? "Play" : "Pause")
            ForEach(Array(acts.enumerated()), id: \.element.id) { j, a in
                Button(a.attrs["label"] ?? "") { doc.run(a, on: it) }
                    .modifier(DPActionStyle(primary: j == 0))
                    .modifier(DPKey(key: a.attrs["shortcut"]))
            }
            Button("Skip") {
                guard let i = order.firstIndex(of: it.id), !order.isEmpty else { return }
                history.append(it.id)
                ended = false
                doc.looking[curKey] = order[(i + 1) % order.count]
            }
            .buttonStyle(.bordered)
            .tint(DPStyle.ink)
        }
    }
}

// MARK: a picture that fills its frame

extension DPSVGNode {
    init(tag: String, attrs: [String: String], children: [DPSVGNode] = [], text: String? = nil) {
        self.tag = tag
        self.attrs = attrs
        self.children = children
        self.text = text
    }
}

/// An SVG picture written into the file as a `data:` URL (a story's photo
/// drawn as shapes), read into the SVG subset a dp-picture draws, since the
/// phone's image decoder reads no SVG.
enum DPDataSVG {
    @MainActor static var cache: [String: DPSVGNode] = [:]

    @MainActor static func node(_ src: String) -> DPSVGNode? {
        guard src.hasPrefix("data:image/svg+xml"), let comma = src.firstIndex(of: ",") else { return nil }
        if let hit = cache[src] { return hit }
        let head = src[src.startIndex..<comma], body = String(src[src.index(after: comma)...])
        let xml: String? = head.hasSuffix(";base64")
            ? Data(base64Encoded: body.removingPercentEncoding ?? body, options: .ignoreUnknownCharacters).flatMap { String(data: $0, encoding: .utf8) }
            : body.removingPercentEncoding
        guard let data = xml?.data(using: .utf8) else { return nil }
        let reader = Reader()
        let parser = XMLParser(data: data)
        parser.delegate = reader
        guard parser.parse(), let root = reader.root, root.tag == "svg" else { return nil }
        cache[src] = root
        return root
    }

    private final class Reader: NSObject, XMLParserDelegate {
        var stack: [DPSVGNode] = []
        var root: DPSVGNode?

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
            stack.append(DPSVGNode(tag: name, attrs: attributes))
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) {
            guard !stack.isEmpty else { return }
            stack[stack.count - 1].text = (stack[stack.count - 1].text ?? "") + string
        }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            guard var n = stack.popLast() else { return }
            let t = n.text?.trimmingCharacters(in: .whitespacesAndNewlines)
            n.text = (t?.isEmpty ?? true) ? nil : t
            if stack.isEmpty { root = n } else { stack[stack.count - 1].children.append(n) }
        }
    }
}

/// A picture that fills its frame, cropped: a story's cover. An SVG `data:`
/// URL is drawn as shapes; anything else is fetched or read.
struct DPFillPicture: View {
    let src: String?
    let alt: String?
    @Environment(DPDocument.self) private var doc

    var body: some View {
        Group {
            if let src, let svg = DPDataSVG.node(src) {
                let vb = DPPictureFill.viewBox(svg.attrs["viewBox"]) ?? (0, 0, 100, 100)
                DPSVGView(svg: svg).aspectRatio(vb.w / max(vb.h, 1), contentMode: .fill)
            } else if let url = doc.resolve(src) {
                DPPictureImage(url: url) { img in img.resizable().scaledToFill() } placeholder: { DPStyle.paper3 }
            } else {
                DPStyle.paper3
            }
        }
        .accessibilityLabel(alt ?? "")
    }
}

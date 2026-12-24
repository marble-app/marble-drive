import SwiftUI

// Figures: parts of a page whose meaning is where things sit. native.js
// reads them by their geometry (see "figures" there) and the app draws them
// again on the same axes, natively, rather than as the soup of letters and
// names their reading order makes.
//
//   lanes, axis x   rows across one shared axis: a Gantt chart, a timeline,
//                   a video editor's tracks, a project's lanes, a strip
//   lanes, axis y   day columns down an hour scale: a day or week calendar
//   matrix          a grid of cells: a heatmap, a month, a well plate
//   meter           a fill in a track
//   plane           marks on two axes: a scatter, a 2×2 map
//
// Every gesture goes back to the page's own element. A tick presses the
// page's tick, a row's menu presses the page's buttons (the ones it shows
// on hover too, since a phone has none), and a bar carried along its days is
// replayed on the page's bar as the drag a mouse would make, so the page's
// own code moves it, files it and can undo it.

// MARK: - Shared

extension FigureMark {
    /// A mark that stands for a thing: a bar, a milestone, a point.
    var isPlaced: Bool { k == "bar" || k == "ms" || k == "pt" }
}

enum FigureWords {
    /// What a mark says about itself, less the name its row already shows:
    /// "Orchard Figures, Dec 2 – 4 · 3 days" under "Orchard Figures" is
    /// "Dec 2 – 4 · 3 days".
    static func detail(_ tip: String?, name: String?) -> String? {
        guard var tip = tip?.trimmingCharacters(in: .whitespaces), !tip.isEmpty else { return nil }
        if let name, !name.isEmpty, tip.hasPrefix(name) {
            tip = String(tip.dropFirst(name.count)).trimmingCharacters(in: CharacterSet(charactersIn: " ,:;–—-·"))
        }
        if tip.hasSuffix(".") { tip.removeLast() }
        return tip.isEmpty ? nil : tip
    }

    static func destroys(_ label: String) -> Bool {
        let l = label.lowercased()
        return l.hasPrefix("delete") || l.hasPrefix("remove")
    }

    static func symbol(_ label: String) -> String {
        let l = label.lowercased()
        if l.contains("milestone") { return "diamond" }
        if l.contains("subtask") { return "plus" }
        return ActionSymbol.of(label) ?? "circle.dashed"
    }
}

/// Diagonal hatching across a rectangle, for days a page marks as off.
private func hatch(_ context: GraphicsContext, _ rect: CGRect, _ colour: Color) {
    var c = context
    c.clip(to: Path(rect))
    var path = Path()
    var x = rect.minX - rect.height
    while x < rect.maxX {
        path.move(to: CGPoint(x: x, y: rect.maxY))
        path.addLine(to: CGPoint(x: x + rect.height, y: rect.minY))
        x += 6
    }
    c.stroke(path, with: .color(colour), lineWidth: 1)
}

// MARK: - Lanes across an axis

/// Where the axis is scrolled to, read only by the scale so that scrolling
/// redraws the scale's labels and nothing else.
@Observable
final class LaneScroll {
    var x: CGFloat = 0
}

/// Rows on one shared axis. The names stay put down the left; the axis
/// scrolls under the finger, opens on now, and pinches wider or narrower.
/// A tap on a row or its bar opens what it is and what can be done to it; a
/// bar held for a moment can be carried along its days, or one of its ends
/// pulled.
struct LanesBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var width: CGFloat = 0
    @State private var zoom: CGFloat = 1
    @State private var pinchFrom: CGFloat?
    @State private var position = ScrollPosition(edge: .leading)
    @State private var placed = false
    @State private var openedID: String?
    @State private var scroll = LaneScroll()

    private var rows: [LaneRow] { node.lanes ?? [] }
    private var ticks: [FigureTick] { node.ticks ?? [] }
    private var coarse: [FigureTick] { ticks.filter { ($0.lv ?? 0) == 0 } }
    private var fine: [FigureTick] { ticks.filter { $0.lv == 1 } }
    private var strip: Bool { node.strip == true }
    private var hasNames: Bool { !strip && rows.contains { $0.t?.isEmpty == false } }
    private var nameWidth: CGFloat { hasNames ? min(max(width * 0.38, 112), 172) : 0 }
    private var viewport: CGFloat { max(width - nameWidth - (hasNames ? 0.5 : 0), 80) }
    private var baseLength: CGFloat { CGFloat(node.len ?? 300) }
    /// The whole axis in points: as long as the page drew it, times the
    /// pinch, and never shorter than the room there is.
    private var length: CGFloat { max(viewport, baseLength * zoom) }
    private var headHeight: CGFloat { ticks.isEmpty ? 0 : (fine.isEmpty || coarse.isEmpty ? 26 : 42) }

    static func height(_ row: LaneRow, strip: Bool) -> CGFloat {
        if strip { return 44 }
        if row.g == true { return 36 }
        return (row.depth ?? 0) > 0 ? 40 : 44
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            if hasNames {
                names.frame(width: nameWidth)
                Rectangle().fill(theme.line).frame(width: 0.5)
            }
            ScrollView(.horizontal) {
                chart.frame(width: length, alignment: .leading)
            }
            .scrollIndicators(.hidden)
            .scrollPosition($position)
            .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.x } action: { _, new in scroll.x = new }
            .simultaneousGesture(magnify)
        }
        .padding(.vertical, Space.xs)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { new in
            width = new
            openOnNow()
        }
        .modifier(CardSurface(enabled: !insideCard))
        .sheet(isPresented: Binding(get: { openedID != nil }, set: { if !$0 { openedID = nil } })) {
            if let row = rows.first(where: { $0.id == openedID }) {
                LaneSheet(row: row, snap: node.snap, engine: engine)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(node.t ?? "Chart")
    }

    /// The first time there is room to measure, the axis scrolls to now, or
    /// to where the page had it.
    private func openOnNow() {
        guard !placed, width > 0 else { return }
        placed = true
        // The sample drive can open a row by itself (`-MarbleOpenLane name`),
        // which is how CI photographs a row's sheet.
        if let name = UserDefaults.standard.string(forKey: "MarbleOpenLane"), let row = rows.first(where: { $0.t == name }) {
            Task {
                try? await Task.sleep(for: .milliseconds(600))
                openedID = row.id
            }
        }
        let at = node.now ?? node.view?.a
        guard let at, length > viewport else { return }
        // Once the axis has been laid out, or the scroll has nowhere to go.
        Task {
            try? await Task.sleep(for: .milliseconds(80))
            position.scrollTo(x: max(0, min(CGFloat(at) * length - viewport * 0.3, length - viewport)))
        }
    }

    private var magnify: some Gesture {
        MagnifyGesture(minimumScaleDelta: 0.02)
            .onChanged { value in
                let from = pinchFrom ?? zoom
                if pinchFrom == nil { pinchFrom = zoom }
                let least = viewport / max(baseLength, 1)
                zoom = min(max(from * value.magnification, min(least, 1)), 4)
            }
            .onEnded { _ in pinchFrom = nil }
    }

    private var names: some View {
        VStack(alignment: .leading, spacing: 0) {
            if headHeight > 0 {
                Text(node.ht ?? "")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(theme.muted)
                    .padding(.leading, 12)
                    .padding(.bottom, 6)
                    .frame(maxWidth: .infinity, alignment: .bottomLeading)
                    .frame(height: headHeight, alignment: .bottomLeading)
                Rectangle().fill(theme.line).frame(height: 0.5)
            }
            ForEach(rows) { row in
                LaneName(row: row, engine: engine) { openedID = row.id }
                    .frame(height: Self.height(row, strip: strip))
                    .background(row.g == true ? theme.ink.opacity(0.035) : .clear)
            }
        }
    }

    private var chart: some View {
        VStack(alignment: .leading, spacing: 0) {
            if headHeight > 0 {
                LaneScale(coarse: coarse, fine: fine, now: node.now, length: length, height: headHeight, scroll: scroll)
                Rectangle().fill(theme.line).frame(height: 0.5)
            }
            ZStack(alignment: .topLeading) {
                LaneBackdrop(node: node, rows: rows, length: length, strip: strip)
                VStack(spacing: 0) {
                    ForEach(rows) { row in
                        LaneTrack(row: row, length: length, height: Self.height(row, strip: strip), snap: node.snap, engine: engine) { openedID = row.id }
                    }
                }
            }
        }
    }
}

/// A row's name, its tick and its fold, and a plus on a row that heads
/// others when the page offers one.
struct LaneName: View {
    let row: LaneRow
    let engine: PageEngine
    var open: () -> Void
    @Environment(\.docTheme) private var theme

    private var adder: FigureAct? {
        row.g == true ? row.acts?.first { $0.t.lowercased().hasPrefix("add") } : nil
    }

    var body: some View {
        HStack(spacing: 4) {
            if let depth = row.depth, depth > 0 {
                Color.clear.frame(width: CGFloat(depth) * 14, height: 1)
            }
            if let fold = row.fold {
                Button { engine.press(fold.key) } label: {
                    Image(systemName: "chevron.right")
                        .font(.caption2.weight(.bold))
                        .rotationEffect(.degrees(fold.open == true ? 90 : 0))
                        .foregroundStyle(theme.muted)
                        .frame(width: 18, height: 30)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(fold.open == true ? "Fold away what is under it" : "Show what is under it")
            }
            if let check = row.check {
                LaneTick(on: check.on == true, mixed: check.mixed == true) { engine.press(check.key) }
            }
            Button(action: open) {
                Group {
                    if row.g == true {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(row.t ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink)
                            if let s = row.s, !s.isEmpty { Text(s).font(.caption).foregroundStyle(theme.muted) }
                        }
                        .lineLimit(1)
                    } else {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(row.t ?? "")
                                .font(.subheadline)
                                .foregroundStyle(row.done == true ? theme.muted : theme.ink)
                                .lineLimit(row.s == nil ? 2 : 1)
                            if let s = row.s, !s.isEmpty {
                                Text(s).font(.caption2).foregroundStyle(theme.muted).lineLimit(1)
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            if let adder {
                Button { engine.press(adder.key) } label: {
                    Image(systemName: "plus")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(theme.accent)
                        .frame(width: 30, height: 30)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(adder.t)
            }
        }
        .padding(.leading, row.check == nil && row.fold == nil ? 12 : 6)
        .padding(.trailing, 2)
        .contextMenu { LaneActions(row: row, engine: engine) }
    }
}

/// The small round tick a row of a chart carries.
struct LaneTick: View {
    let on: Bool
    var mixed = false
    let action: () -> Void
    @Environment(\.docTheme) private var theme
    @State private var pending: Bool?

    var body: some View {
        let shown = pending ?? on
        Button {
            pending = !shown
            action()
        } label: {
            Image(systemName: shown ? "checkmark.circle.fill" : mixed ? "circle.lefthalf.filled" : "circle")
                .font(.system(size: 17))
                .foregroundStyle(shown ? theme.accent : theme.muted.opacity(0.6))
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 26, height: 30)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: shown)
        .onChange(of: on) { _, _ in pending = nil }
        .accessibilityLabel(shown ? "Done" : "Not done")
        .accessibilityAddTraits(.isToggle)
    }
}

/// What a row's menu offers: its tick, and every button the page gives it.
struct LaneActions: View {
    let row: LaneRow
    let engine: PageEngine

    var body: some View {
        if let check = row.check {
            Button(check.on == true ? "Not done" : "Done", systemImage: check.on == true ? "circle" : "checkmark.circle") { engine.press(check.key) }
        }
        ForEach(row.acts ?? []) { act in
            Button(role: FigureWords.destroys(act.t) ? .destructive : nil) {
                engine.press(act.key)
            } label: {
                Label(act.t, systemImage: FigureWords.symbol(act.t))
            }
        }
    }
}

/// The axis's divisions across the top: coarse ones (a week and its date)
/// over fine ones (its days), with a dot where now is.
struct LaneScale: View {
    let coarse: [FigureTick]
    let fine: [FigureTick]
    let now: Double?
    let length: CGFloat
    let height: CGFloat
    var scroll: LaneScroll? = nil
    @Environment(\.docTheme) private var theme

    var body: some View {
        // A coarse division scrolled partly off the left keeps its words in
        // view at the edge until its end pushes them off, as Calendar's
        // month names do.
        let pin = scroll?.x ?? 0
        return ZStack(alignment: .topLeading) {
            ForEach(coarse) { tick in
                let start = CGFloat(tick.a) * length
                let end = CGFloat(tick.b) * length
                let point = end - start < 8
                let x = point ? start : min(max(start, pin), max(start, end - 96))
                let w = end - x
                HStack(spacing: 4) {
                    Text(tick.t).font(.caption.weight(.semibold)).foregroundStyle(tick.on == true ? theme.accent : theme.ink)
                    if let s = tick.s { Text(s).font(.caption).foregroundStyle(theme.muted) }
                }
                .lineLimit(1)
                .padding(.leading, point ? 0 : 6)
                .frame(width: point ? 72 : max(0, w), alignment: point ? .center : .leading)
                .offset(x: point ? start - 36 : x, y: fine.isEmpty ? (height - 16) / 2 : 4)
            }
            ForEach(fine) { tick in
                let w = CGFloat(tick.b - tick.a) * length
                if w >= 11 {
                    Text(tick.t)
                        .font(.caption2)
                        .foregroundStyle(tick.on == true ? theme.accent : theme.muted)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(width: w)
                        .offset(x: CGFloat(tick.a) * length, y: coarse.isEmpty ? (height - 14) / 2 : height - 18)
                }
            }
            if let now {
                Circle()
                    .fill(theme.accent)
                    .frame(width: 7, height: 7)
                    .offset(x: CGFloat(now) * length - 3.5, y: height - 3.5)
            }
        }
        .frame(width: length, height: height, alignment: .topLeading)
        .clipped()
        .accessibilityHidden(true)
    }
}

/// What runs the whole height of the chart behind its rows: the grounds of
/// rows that head others, weekends and days off, the start of each coarse
/// division, deadlines, and now.
struct LaneBackdrop: View {
    let node: PageNode
    let rows: [LaneRow]
    let length: CGFloat
    let strip: Bool
    @Environment(\.docTheme) private var theme

    var body: some View {
        let heights = rows.map { LanesBlock.height($0, strip: strip) }
        let total = heights.reduce(0, +)
        Canvas { context, size in
            var y: CGFloat = 0
            for (index, row) in rows.enumerated() {
                let h = heights[index]
                if row.g == true {
                    context.fill(Path(CGRect(x: 0, y: y, width: size.width, height: h)), with: .color(theme.ink.opacity(0.035)))
                }
                y += h
                if index < rows.count - 1 {
                    context.fill(Path(CGRect(x: 0, y: y - 0.25, width: size.width, height: 0.5)), with: .color(theme.line.opacity(0.55)))
                }
            }
            let back = node.back ?? []
            for band in back where band.k == "band" {
                let rect = CGRect(x: CGFloat(band.a) * size.width, y: 0, width: max(1, CGFloat(band.b - band.a) * size.width), height: size.height)
                let colour = Color(css: band.c) ?? theme.ink.opacity(0.04)
                if band.hatch == true { hatch(context, rect, colour) } else { context.fill(Path(rect), with: .color(colour)) }
            }
            let lines = back.filter { $0.k == "rule" && $0.grid == true }.map(\.a)
            let divisions = lines.isEmpty ? (node.ticks ?? []).filter { ($0.lv ?? 0) == 0 && $0.a > 0.0001 && $0.b - $0.a > 0.0001 }.map(\.a) : lines
            for a in divisions {
                context.fill(Path(CGRect(x: CGFloat(a) * size.width - 0.25, y: 0, width: 0.5, height: size.height)), with: .color(theme.line))
            }
            for rule in back where rule.k == "rule" && rule.grid != true && rule.now != true {
                var path = Path()
                let x = CGFloat(rule.a) * size.width
                path.move(to: CGPoint(x: x, y: 0))
                path.addLine(to: CGPoint(x: x, y: size.height))
                context.stroke(path, with: .color(Color(css: rule.c) ?? theme.accent), style: StrokeStyle(lineWidth: 1, dash: rule.dash == true ? [4, 3] : []))
            }
            if let now = node.now {
                let x = CGFloat(now) * size.width
                context.fill(Path(CGRect(x: x - 0.75, y: 0, width: 1.5, height: size.height)), with: .color(theme.accent))
            }
        }
        .frame(width: length, height: total)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// One row's marks, each where the page placed it.
struct LaneTrack: View {
    let row: LaneRow
    let length: CGFloat
    let height: CGFloat
    let snap: Double?
    let engine: PageEngine
    var open: () -> Void

    var body: some View {
        ZStack(alignment: .leading) {
            Color.clear
            ForEach(row.marks ?? []) { mark in
                LaneMark(mark: mark, row: row, length: length, height: height, snap: snap, engine: engine, open: open)
            }
        }
        .frame(width: length, height: height, alignment: .leading)
    }
}

/// A bar, a milestone, a point, or the faint span of a row that heads
/// others. A bar the page lets a hand carry is carried here too: hold it,
/// then slide; near an end, the end alone moves. Each step it passes is one
/// division of the page's own scale, and letting go hands the page the drag.
struct LaneMark: View {
    let mark: FigureMark
    let row: LaneRow
    let length: CGFloat
    let height: CGFloat
    let snap: Double?
    let engine: PageEngine
    var open: () -> Void
    @Environment(\.docTheme) private var theme
    @State private var shift = 0
    @State private var edge: String?
    @State private var lifted = false

    private var step: CGFloat { CGFloat(snap ?? 0) * length }
    private var carries: Bool { mark.move == true && (snap ?? 0) > 0 && mark.k != "band" }
    private var colour: Color { Color(css: mark.c) ?? theme.accent.opacity(0.35) }

    var body: some View {
        let d = CGFloat(shift) * step
        var x0 = CGFloat(mark.a) * length
        var x1 = CGFloat(mark.b) * length
        if edge == "start" { x0 += d } else if edge == "end" { x1 += d } else { x0 += d; x1 += d }
        let w = max(x1 - x0, 6)
        return shape(width: w)
            .contentShape(.rect)
            .scaleEffect(lifted ? 1.04 : 1, anchor: .center)
            .shadow(color: .black.opacity(lifted ? 0.18 : 0), radius: lifted ? 6 : 0, y: lifted ? 2 : 0)
            .overlay(alignment: .top) {
                if lifted, shift != 0 {
                    Text(shift > 0 ? "+\(shift)" : "\(shift)")
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(.regularMaterial, in: .capsule)
                        .fixedSize()
                        .offset(y: -22)
                }
            }
            .onTapGesture { open() }
            .gesture(carry(width: w), including: carries ? .all : .subviews)
            .offset(x: mark.k == "ms" ? x0 - 8 : mark.k == "pt" ? x0 - 7 : x0)
            .sensoryFeedback(.selection, trigger: shift)
            .sensoryFeedback(.impact(weight: .light), trigger: lifted)
            .accessibilityElement()
            .accessibilityLabel([row.t, FigureWords.detail(mark.tip, name: row.t) ?? mark.t].compactMap { $0 }.joined(separator: ", "))
            .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder
    private func shape(width w: CGFloat) -> some View {
        switch mark.k {
        case "band":
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(colour)
                .frame(width: w, height: max(8, height - 8))
        case "ms":
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(colour)
                .frame(width: 11, height: 11)
                .rotationEffect(.degrees(45))
                .frame(width: 16, height: 16)
        case "pt":
            Circle()
                .fill(colour)
                .frame(width: 10, height: 10)
                .frame(width: 14, height: 14)
        default:
            let tall: CGFloat = mark.slim == true ? 7 : (row.depth ?? 0) > 0 ? 18 : 22
            RoundedRectangle(cornerRadius: mark.slim == true ? 3 : 6, style: .continuous)
                .fill(colour)
                .overlay {
                    RoundedRectangle(cornerRadius: mark.slim == true ? 3 : 6, style: .continuous)
                        .strokeBorder(theme.ink.opacity(0.08), lineWidth: 0.5)
                }
                .overlay(alignment: .leading) {
                    if let p = mark.p, p > 0 {
                        Capsule()
                            .fill(Color(css: mark.pc) ?? theme.accent)
                            .frame(width: max(3, w * CGFloat(p)), height: mark.slim == true ? tall : 4)
                    }
                }
                .overlay(alignment: .leading) {
                    if let t = mark.t, w >= 44, mark.slim != true {
                        Text(t)
                            .font(.caption2)
                            .foregroundStyle(theme.ink)
                            .lineLimit(1)
                            .padding(.horizontal, 6)
                    }
                }
                .frame(width: w, height: tall)
                .frame(height: max(tall, 30))
        }
    }

    private func carry(width w: CGFloat) -> some Gesture {
        LongPressGesture(minimumDuration: 0.3)
            .sequenced(before: DragGesture(minimumDistance: 0))
            .onChanged { value in
                guard case .second(true, let drag) = value else { return }
                if !lifted { lifted = true }
                guard let drag else { return }
                if edge == nil {
                    let x = drag.startLocation.x
                    if mark.ends == true, mark.k == "bar", w >= 24, x <= 12 { edge = "start" }
                    else if mark.ends == true, mark.k == "bar", w >= 24, x >= w - 12 { edge = "end" }
                    else { edge = "move" }
                }
                guard step > 0 else { return }
                let n = Int((drag.translation.width / step).rounded())
                if n != shift { shift = n }
            }
            .onEnded { _ in
                let n = shift
                let e = edge ?? "move"
                lifted = false
                guard n != 0, let snap else {
                    shift = 0
                    edge = nil
                    return
                }
                let value: [String: Any] = ["d": Double(n) * snap, "edge": e, "axis": "x"]
                Task {
                    await engine.act(mark.key, "drag", value)
                    // The page redraws the bar where it now is; if it chose
                    // not to move it, this one goes back.
                    try? await Task.sleep(for: .seconds(1.2))
                    shift = 0
                    edge = nil
                }
            }
    }
}

/// A row opened: what it is, when, its tick, steps to move it, and the
/// page's buttons for it.
struct LaneSheet: View {
    let row: LaneRow
    let snap: Double?
    let engine: PageEngine
    @Environment(\.dismiss) private var dismiss
    @Environment(\.docTheme) private var theme

    private var main: FigureMark? { row.marks?.first(where: \.isPlaced) ?? row.marks?.first }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(row.t ?? "").font(.headline).foregroundStyle(theme.ink)
                        if let when = FigureWords.detail(main?.tip, name: row.t) ?? row.s {
                            Text(when).font(.subheadline).foregroundStyle(theme.muted)
                        }
                    }
                    .padding(.vertical, 2)
                    if let check = row.check {
                        Toggle("Done", isOn: Binding(get: { check.on == true }, set: { _ in engine.press(check.key) }))
                    }
                }
                if let mark = main, mark.move == true, let snap, snap > 0, mark.k != "band" {
                    Section {
                        HStack {
                            Button("Earlier", systemImage: "chevron.left") { carry(mark, -snap, "move") }
                                .buttonStyle(.borderless)
                            Spacer()
                            Button { carry(mark, snap, "move") } label: {
                                HStack(spacing: 4) { Text("Later"); Image(systemName: "chevron.right") }
                            }
                            .buttonStyle(.borderless)
                        }
                        if mark.ends == true, mark.k == "bar" {
                            HStack {
                                Button("Shorter", systemImage: "minus") { carry(mark, -snap, "end") }
                                    .buttonStyle(.borderless)
                                Spacer()
                                Button("Longer", systemImage: "plus") { carry(mark, snap, "end") }
                                    .buttonStyle(.borderless)
                            }
                        }
                    }
                }
                let acts = row.acts ?? []
                if !acts.isEmpty {
                    Section {
                        ForEach(acts) { act in
                            Button(role: FigureWords.destroys(act.t) ? .destructive : nil) {
                                engine.press(act.key)
                                if FigureWords.destroys(act.t) { dismiss() }
                            } label: {
                                Label(act.t, systemImage: FigureWords.symbol(act.t))
                            }
                        }
                    }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .tint(theme.accent)
        .presentationDetents([.medium, .large])
    }

    private func carry(_ mark: FigureMark, _ d: Double, _ edge: String) {
        let value: [String: Any] = ["d": d, "edge": edge, "axis": "x"]
        Task { await engine.act(mark.key, "drag", value) }
    }
}

// MARK: - Lanes down an axis: a calendar

/// Day columns placing events down an hour scale. A phone shows up to three
/// side by side; more than that, a row of days to pick from and the picked
/// day the full width, the way Calendar's day view reads.
struct DayColumnsBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var picked: String?

    private var columns: [LaneRow] { node.lanes ?? [] }
    private var height: CGFloat { min(max(CGFloat(node.len ?? 600), 420), 1400) }
    private var many: Bool { columns.count > 3 }
    private var shown: [LaneRow] {
        guard many else { return columns }
        let id = picked ?? columns.first(where: { $0.now != nil })?.id ?? columns.first(where: { ($0.marks ?? []).contains(where: \.isPlaced) })?.id ?? columns.first?.id
        return columns.filter { $0.id == id }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            if many {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(columns) { column in
                            let on = shown.first?.id == column.id
                            Button { picked = column.id } label: {
                                Text(column.t ?? "")
                                    .underline(column.now != nil && !on)
                                    .font(.subheadline.weight(on ? .semibold : .regular))
                                    .foregroundStyle(on ? theme.paper : theme.ink)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(on ? theme.accent : theme.ink.opacity(0.06), in: .capsule)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 12)
                }
            } else {
                HStack(spacing: 0) {
                    Color.clear.frame(width: 48, height: 1)
                    ForEach(columns) { column in
                        Text(column.t ?? "").font(.caption.weight(.semibold)).foregroundStyle(theme.ink).frame(maxWidth: .infinity)
                    }
                }
            }
            HStack(alignment: .top, spacing: 0) {
                ZStack(alignment: .topTrailing) {
                    ForEach(node.ticks ?? []) { tick in
                        Text(tick.t)
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(theme.muted)
                            .lineLimit(1)
                            .offset(y: CGFloat(tick.a) * height - 6)
                    }
                }
                .frame(width: 44, height: height, alignment: .topTrailing)
                .padding(.trailing, 4)
                ForEach(shown) { column in
                    DayColumn(column: column, node: node, height: height, engine: engine)
                }
            }
            .padding(.trailing, 8)
        }
        .padding(.vertical, Space.m)
        .modifier(CardSurface(enabled: !insideCard))
    }
}

struct DayColumn: View {
    let column: LaneRow
    let node: PageNode
    let height: CGFloat
    let engine: PageEngine
    @Environment(\.docTheme) private var theme

    var body: some View {
        ZStack(alignment: .top) {
            Canvas { context, size in
                for tick in node.ticks ?? [] where (tick.lv ?? 0) == 0 {
                    context.fill(Path(CGRect(x: 0, y: CGFloat(tick.a) * size.height, width: size.width, height: 0.5)), with: .color(theme.line))
                }
                for band in node.back ?? [] where band.k == "band" {
                    context.fill(Path(CGRect(x: 0, y: CGFloat(band.a) * size.height, width: size.width, height: CGFloat(band.b - band.a) * size.height)), with: .color(Color(css: band.c) ?? theme.ink.opacity(0.04)))
                }
                if let now = column.now ?? (node.lanes?.contains { $0.now != nil } == true ? nil : node.now) {
                    let colour = Color(css: column.rules?.first { $0.now == true }?.c) ?? theme.accent
                    context.fill(Path(CGRect(x: 0, y: CGFloat(now) * size.height - 0.75, width: size.width, height: 1.5)), with: .color(colour))
                    context.fill(Path(ellipseIn: CGRect(x: -3.5, y: CGFloat(now) * size.height - 3.5, width: 7, height: 7)), with: .color(colour))
                }
            }
            ForEach((column.marks ?? []).filter { $0.k != "rule" && $0.k != "band" }) { mark in
                let top = CGFloat(mark.a) * height
                let tall = max(CGFloat(mark.b - mark.a) * height, 18)
                let fill = Color(css: mark.c) ?? theme.accent.opacity(0.2)
                Button { if mark.press == true { engine.press(mark.key) } } label: {
                    VStack(alignment: .leading, spacing: 1) {
                        if let t = mark.t { Text(t).font(.caption.weight(.medium)).foregroundStyle(theme.ink).lineLimit(tall > 34 ? 2 : 1) }
                        if tall > 34, let more = FigureWords.detail(mark.tip, name: mark.t) ?? mark.s { Text(more).font(.caption2).foregroundStyle(theme.muted).lineLimit(1) }
                    }
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                    .background(fill, in: .rect(cornerRadius: 6, style: .continuous))
                }
                .buttonStyle(.plain)
                .frame(height: tall)
                .padding(.horizontal, 2)
                .offset(y: top)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height, alignment: .top)
    }
}

// MARK: - A grid of cells

/// Small cells in rows and columns, each the page's colour, with the names
/// of its rows and columns. A tap picks a cell and says what it is; a cell
/// the page lets you press is pressed on the page.
struct MatrixBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var picked: String?

    private var rows: [MatrixRow] { node.grid ?? [] }
    private var count: Int { max(node.n ?? 0, (rows.flatMap(\.cells).map(\.i).max() ?? -1) + 1) }
    private var size: CGFloat { min(max(CGFloat(node.cell ?? 22), 18), 40) }
    private var rowNames: Bool { rows.contains { $0.t?.isEmpty == false } }
    private var pickedCell: MatrixCell? { rows.flatMap(\.cells).first { $0.key == picked } }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(horizontalSpacing: 3, verticalSpacing: 3) {
                    if let cols = node.cols {
                        GridRow {
                            if rowNames { Color.clear.frame(width: 1, height: 1) }
                            ForEach(0..<count, id: \.self) { i in
                                Color.clear
                                    .frame(width: size, height: 14)
                                    .overlay(alignment: .leading) {
                                        Text(i < cols.count ? cols[i] : "")
                                            .font(.caption2)
                                            .foregroundStyle(theme.muted)
                                            .fixedSize()
                                    }
                            }
                        }
                    }
                    ForEach(rows) { row in
                        GridRow {
                            if rowNames {
                                Text(row.t ?? "")
                                    .font(.caption2)
                                    .foregroundStyle(theme.muted)
                                    .lineLimit(1)
                                    .gridColumnAlignment(.trailing)
                            }
                            ForEach(0..<count, id: \.self) { i in
                                cell(row.cells.first { $0.i == i })
                            }
                        }
                    }
                }
                .padding(Space.m)
            }
            if let cell = pickedCell, let said = cell.tip ?? cell.t {
                Text(said)
                    .font(.footnote)
                    .foregroundStyle(theme.ink)
                    .padding(.horizontal, Space.m)
                    .padding(.bottom, Space.s)
                    .transition(.opacity)
            }
        }
        .modifier(CardSurface(enabled: !insideCard))
        .animation(Motion.colour, value: picked)
    }

    @ViewBuilder
    private func cell(_ cell: MatrixCell?) -> some View {
        if let cell {
            let shape = RoundedRectangle(cornerRadius: cell.round == true ? size / 2 : 4, style: .continuous)
            Button {
                picked = picked == cell.key ? nil : cell.key
                if cell.press == true { engine.press(cell.key) }
            } label: {
                shape
                    .fill(Color(css: cell.c) ?? theme.ink.opacity(0.05))
                    .overlay {
                        if let t = cell.t {
                            Text(t)
                                .font(.system(size: max(9, size * 0.42), weight: cell.on == true ? .semibold : .regular))
                                .foregroundStyle(theme.ink)
                                .minimumScaleFactor(0.6)
                        }
                    }
                    .overlay {
                        if cell.on == true || picked == cell.key {
                            shape.strokeBorder(theme.accent, lineWidth: 1.5)
                        }
                    }
                    .frame(width: size, height: size)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(cell.tip ?? cell.t ?? "Cell")
        } else {
            Color.clear.frame(width: size, height: size)
        }
    }
}

// MARK: - A fill in a track

/// A meter: its name and its reading over a slim track filled to its value
/// in the page's colour. One set off from a middle line (a change up or
/// down) fills from where the page starts it.
struct MeterBlock: View {
    let node: PageNode
    @Environment(\.docTheme) private var theme

    private var value: Double { min(max(node.v ?? 0, 0), 1) }
    private var reading: String { node.val ?? "\(Int((value * 100).rounded()))%" }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if node.t?.isEmpty == false || node.val != nil {
                HStack(alignment: .firstTextBaseline) {
                    Text(node.t ?? "").font(.doc(.subheadline)).foregroundStyle(theme.ink)
                    Spacer(minLength: Space.s)
                    Text(reading).font(.doc(.subheadline).monospacedDigit()).foregroundStyle(theme.muted)
                }
            }
            Capsule()
                .fill(Color(css: node.track) ?? theme.ink.opacity(0.08))
                .frame(height: 6)
                .overlay(alignment: .leading) {
                    GeometryReader { proxy in
                        Capsule()
                            .fill(Color(css: node.tint) ?? theme.accent)
                            .frame(width: max(6, proxy.size.width * value))
                            .offset(x: proxy.size.width * min(max(node.a ?? 0, 0), 1))
                    }
                }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(node.t ?? "Meter")
        .accessibilityValue(reading)
    }
}

// MARK: - Marks on two axes

/// A scatter or a 2×2: the page's regions, the words at its edges, and its
/// marks where it put them. A tap on a mark says what it is.
struct PlaneBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var picked: String?

    private var ratio: CGFloat { min(max(CGFloat(node.ar ?? 1.4), 0.7), 2.2) }
    private var pickedMark: PlaneMark? { node.marks?.first { $0.key == picked } }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            GeometryReader { proxy in
                let w = proxy.size.width
                let h = proxy.size.height
                ZStack(alignment: .topLeading) {
                    ForEach(node.regions ?? []) { region in
                        Rectangle()
                            .fill(Color(css: region.c) ?? theme.ink.opacity(0.03))
                            .frame(width: CGFloat(region.w) * w, height: CGFloat(region.h) * h)
                            .overlay(alignment: .topLeading) {
                                if let t = region.t { Text(t).font(.caption2).foregroundStyle(theme.muted).padding(4) }
                            }
                            .offset(x: CGFloat(region.x) * w, y: CGFloat(region.y) * h)
                    }
                    ForEach(node.labels ?? []) { label in
                        Text(label.t)
                            .font(.caption2.weight(.medium))
                            .foregroundStyle(theme.muted)
                            .fixedSize()
                            .position(x: min(max(CGFloat(label.x) * w, 30), w - 30), y: min(max(CGFloat(label.y) * h, 8), h - 8))
                    }
                    ForEach(node.marks ?? []) { mark in
                        PlaneMarkView(mark: mark, picked: picked == mark.key, width: w)
                            .position(x: CGFloat(mark.x) * w, y: CGFloat(mark.y) * h)
                            .onTapGesture {
                                picked = picked == mark.key ? nil : mark.key
                                if mark.press == true { engine.press(mark.key) }
                            }
                    }
                }
            }
            .aspectRatio(ratio, contentMode: .fit)
            if let mark = pickedMark, let said = mark.tip ?? mark.t {
                Text(said).font(.footnote).foregroundStyle(theme.ink)
            }
        }
        .padding(Space.m)
        .modifier(CardSurface(enabled: !insideCard))
        .animation(Motion.colour, value: picked)
    }
}

struct PlaneMarkView: View {
    let mark: PlaneMark
    let picked: Bool
    let width: CGFloat
    @Environment(\.docTheme) private var theme

    var body: some View {
        let colour = Color(css: mark.c) ?? theme.accent
        if let t = mark.t, CGFloat(mark.w) * width >= 24 {
            Text(t)
                .font(.caption2.weight(.medium))
                .foregroundStyle(theme.ink)
                .lineLimit(1)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(colour.opacity(0.22), in: .capsule)
                .overlay { Capsule().strokeBorder(picked ? theme.accent : colour.opacity(0.5), lineWidth: picked ? 1.5 : 0.5) }
                .fixedSize()
        } else {
            Circle()
                .fill(colour)
                .frame(width: 10, height: 10)
                .overlay { if picked { Circle().strokeBorder(theme.accent, lineWidth: 2).frame(width: 16, height: 16) } }
                .frame(width: 24, height: 24)
                .contentShape(.circle)
        }
    }
}

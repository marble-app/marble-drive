import SwiftUI
import Charts

// The views DPML 2.1 added, each a value of a collection's `view`, plus the
// steps, the writing surface, a contents list and page-level actions. Each
// reads the collection through DPCollectionReading (its where, filter, search
// and sort already applied) and files the same ops the web kit files.

// MARK: shared

/// The open record, and how to open another: an overview-detail hands this
/// down so a detail's breadcrumbs and a tree can open records.
private struct DPOpenKey: EnvironmentKey { static let defaultValue: ((DPItem) -> Void)? = nil }
private struct DPScrollKey: EnvironmentKey { static let defaultValue: ((String) -> Void)? = nil }
extension EnvironmentValues {
    var dpOpen: ((DPItem) -> Void)? {
        get { self[DPOpenKey.self] }
        set { self[DPOpenKey.self] = newValue }
    }
    /// Scroll the page to a node's id: what a contents list presses.
    var dpScrollTo: ((String) -> Void)? {
        get { self[DPScrollKey.self] }
        set { self[DPScrollKey.self] = newValue }
    }
}

enum DPTone {
    /// One accent, the caution gold, then quiet greys: the colours a choice
    /// may lend a calendar's events. Never a rainbow.
    static func of(_ index: Int) -> Color {
        switch index {
        case 0: return DPStyle.accent
        case 1: return Color(dpLight: 0xA07A2C, dpDark: 0xD9B25E)
        default: return DPStyle.faint
        }
    }
}

enum DPDay {
    static func month(_ day: Int) -> (year: Int, month: Int) {
        let p = DPExpr.isoOf(day).split(separator: "-").compactMap { Int($0) }
        return (p[0], p[1])
    }
    static func firstOfMonth(_ day: Int) -> Int {
        let m = month(day)
        return DPExpr.dayOf(String(format: "%04d-%02d-01", m.year, m.month))
    }
    static func daysIn(_ day: Int) -> Int {
        let m = month(day)
        let next = m.month == 12 ? String(format: "%04d-01-01", m.year + 1) : String(format: "%04d-%02d-01", m.year, m.month + 1)
        return DPExpr.dayOf(next) - firstOfMonth(day)
    }
    /// 0 for Monday … 6 for Sunday. Day 0 (1970-01-01) was a Thursday.
    static func weekday(_ day: Int) -> Int { ((day % 7) + 7 + 3) % 7 }
    static func label(_ day: Int, _ format: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = format
        return f.string(from: Date(timeIntervalSince1970: Double(day) * 86400))
    }
}

// MARK: calendar

/// Events on their days. A month while seven columns fit (448), a week while
/// 600 do, an agenda under that. Press a day to add on it; drag an event to
/// another day, which files setAttr on its date (a datetime keeps its time).
struct DPCalendarView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    /// Which month or week is shown: where someone is looking, the page's.
    @State private var anchor: Int?

    private var dateField: String {
        reading.attrs["date-by"] ?? node.fields.first { $0.type == "date" || $0.type == "datetime" }?.name ?? "date"
    }
    private var colorField: DPField? { reading.attrs["color-by"].flatMap { node.field(named: $0) } }
    private var timeField: String? { node.fields.first { $0.type == "time" }?.name }
    private var span: String { DPVocab.fitFor("collection", "span", reading.value("span"), width: Double(reading.width)) }

    private func day(_ it: DPItem) -> Int? { it.attrs[dateField].map { DPExpr.dayOf($0) } }
    private func events(on d: Int) -> [DPItem] {
        reading.items.filter { day($0) == d }.sorted { ($0.attrs[timeField ?? ""] ?? $0.attrs[dateField] ?? "") < ($1.attrs[timeField ?? ""] ?? $1.attrs[dateField] ?? "") }
    }
    private func tone(_ it: DPItem) -> Color {
        guard let f = colorField, let v = it.attrs[f.name], let i = f.options.firstIndex(where: { $0.value == v }) else { return DPTone.of(0) }
        return DPTone.of(i)
    }
    private var start: Int {
        if let anchor { return anchor }
        let today = DPExpr.todayDay()
        let days = reading.items.compactMap(day).sorted()
        if days.contains(where: { DPDay.month($0) == DPDay.month(today) }) || days.isEmpty { return today }
        return days.first { $0 >= today } ?? days[0]
    }

    private func add(on d: Int) {
        guard reading.addLabel != nil else { return }
        if let it = doc.addItem(to: node, attrs: [(dateField, DPExpr.isoOf(d))]) { onOpen?(it) }
    }

    private func move(_ id: String, to d: Int) -> Bool {
        guard let it = doc.item(id), let old = it.attrs[dateField] else { return false }
        let v = old.count > 10 ? DPExpr.isoOf(d) + old.dropFirst(10) : DPExpr.isoOf(d)
        doc.setAttr(it.id, dateField, v)
        return true
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if span != "agenda" { stepper }
            switch span {
            case "month": month
            case "week": week
            default: agenda
            }
        }
    }

    private var stepper: some View {
        let first = span == "month" ? DPDay.firstOfMonth(start) : start - DPDay.weekday(start)
        return HStack {
            Text(span == "month" ? DPDay.label(first, "MMMM yyyy") : "\(DPDay.label(first, "MMM d")) – \(DPDay.label(first + 6, "MMM d"))")
                .font(.headline)
            Spacer()
            Button { anchor = span == "month" ? DPDay.firstOfMonth(first - 1) : start - 7 } label: { Image(systemName: "chevron.left").frame(width: 32, height: 32) }
                .accessibilityLabel(span == "month" ? "Previous month" : "Previous week")
            Button { anchor = span == "month" ? first + DPDay.daysIn(first) : start + 7 } label: { Image(systemName: "chevron.right").frame(width: 32, height: 32) }
                .accessibilityLabel(span == "month" ? "Next month" : "Next week")
        }
        .foregroundStyle(DPStyle.ink)
    }

    private func chip(_ it: DPItem) -> some View {
        HStack(spacing: 4) {
            Circle().fill(tone(it)).frame(width: 6, height: 6)
            Text(it.words(reading.titleField?.name ?? "title")).lineLimit(1)
        }
        .font(.caption2)
        .padding(.horizontal, 4)
        .padding(.vertical, 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(it.id == openID ? DPStyle.accentSoft : DPStyle.paper2, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture { onOpen?(it) }
        .draggable(it.id)
    }

    private var month: some View {
        let first = DPDay.firstOfMonth(start)
        let lead = DPDay.weekday(first)
        let count = DPDay.daysIn(first)
        let cells = Array(0..<(((lead + count + 6) / 7) * 7))
        let today = DPExpr.todayDay()
        return VStack(spacing: 4) {
            HStack(spacing: 4) {
                ForEach(["M", "T", "W", "T", "F", "S", "S"].indices, id: \.self) { i in
                    Text(["M", "T", "W", "T", "F", "S", "S"][i]).font(.caption2.weight(.semibold)).foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity)
                }
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 4) {
                ForEach(cells, id: \.self) { i in
                    let d = first + i - lead
                    if i < lead || i >= lead + count {
                        Color.clear.frame(height: 72)
                    } else {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(i - lead + 1)")
                                .font(.caption.weight(d == today ? .bold : .regular))
                                .foregroundStyle(d == today ? DPStyle.accent : DPStyle.ink)
                                .monospacedDigit()
                            let evs = events(on: d)
                            ForEach(evs.prefix(2)) { chip($0) }
                            if evs.count > 2 { Text("+\(evs.count - 2)").font(.caption2).foregroundStyle(DPStyle.muted) }
                            Spacer(minLength: 0)
                        }
                        .padding(4)
                        .frame(maxWidth: .infinity, minHeight: 72, alignment: .topLeading)
                        .background(DPStyle.card, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(DPStyle.line))
                        .contentShape(Rectangle())
                        .onTapGesture { add(on: d) }
                        .dropDestination(for: String.self) { ids, _ in ids.contains { move($0, to: d) } }
                        .accessibilityElement(children: .contain)
                        .accessibilityLabel(DPDay.label(d, "MMMM d"))
                    }
                }
            }
        }
    }

    private var week: some View {
        let first = start - DPDay.weekday(start)
        return HStack(alignment: .top, spacing: 6) {
            ForEach(0..<7, id: \.self) { i in
                let d = first + i
                VStack(alignment: .leading, spacing: 4) {
                    Text(DPDay.label(d, "EEE d")).font(.caption.weight(.semibold)).foregroundStyle(d == DPExpr.todayDay() ? DPStyle.accent : DPStyle.muted)
                    ForEach(events(on: d)) { it in
                        VStack(alignment: .leading, spacing: 1) {
                            if let t = timeField, let v = it.attrs[t] { Text(v).font(.caption2).foregroundStyle(DPStyle.muted).monospacedDigit() }
                            chip(it)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, minHeight: 160, alignment: .topLeading)
                .padding(4)
                .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                .contentShape(Rectangle())
                .onTapGesture { add(on: d) }
                .dropDestination(for: String.self) { ids, _ in ids.contains { move($0, to: d) } }
            }
        }
    }

    private var agenda: some View {
        let days = Array(Set(reading.items.compactMap(day))).sorted()
        return VStack(alignment: .leading, spacing: 12) {
            ForEach(days, id: \.self) { d in
                VStack(alignment: .leading, spacing: 4) {
                    Text(DPCollectionReading.dayLabel(DPExpr.isoOf(d)) + (DPCollectionReading.dayLabel(DPExpr.isoOf(d)).count < 10 ? " · " + DPDay.label(d, "EEE") : ""))
                        .font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                    VStack(spacing: 0) {
                        ForEach(Array(events(on: d).enumerated()), id: \.element.id) { i, it in
                            if i > 0 { Divider().padding(.leading, 14) }
                            HStack(spacing: 10) {
                                Circle().fill(tone(it)).frame(width: 8, height: 8)
                                Text(it.words(reading.titleField?.name ?? "title")).fontWeight(.medium)
                                Spacer()
                                if let t = timeField, let v = it.attrs[t] { Text(v).foregroundStyle(DPStyle.muted).monospacedDigit() }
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

// MARK: timeline

/// Bars on lanes along time. Day, week, month or the whole span (`scale`);
/// a record with no end is a milestone. Drag a bar to move it: one gesture
/// files setAttr on its start and its end. Under 480 points, a list by lane.
struct DPTimelineView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var dragging: String?
    @State private var dragX: CGFloat = 0

    private var startField: String { reading.attrs["start-by"] ?? node.fields.first { $0.type == "date" || $0.type == "datetime" }?.name ?? "start" }
    private var endField: String? { reading.attrs["end-by"] }
    private var laneLabel: CGFloat { 104 }

    private func s(_ it: DPItem) -> Int? { it.attrs[startField].map { DPExpr.dayOf($0) } }
    private func e(_ it: DPItem) -> Int? { endField.flatMap { it.attrs[$0] }.map { DPExpr.dayOf($0) } }
    private var lanes: [(DPOption?, [DPItem])] {
        let dated = reading.items.filter { s($0) != nil }
        if reading.groupField != nil {
            return reading.groups.map { g -> (DPOption?, [DPItem]) in (Optional(g), dated.filter { reading.group(of: $0) == g.value }) }
        }
        return [(nil, dated)]
    }
    private var range: (Int, Int) {
        let all = reading.items.compactMap(s) + reading.items.compactMap(e)
        guard let lo = all.min(), let hi = all.max() else { let t = DPExpr.todayDay(); return (t, t + 7) }
        return (lo, hi + 1)
    }
    private var pxPerDay: CGFloat {
        switch reading.value("scale") {
        case "day": return 120
        case "week": return 24
        case "month": return 6
        default:
            let (lo, hi) = range
            return max(4, (reading.width - laneLabel - 8) / CGFloat(max(hi - lo, 1)))
        }
    }

    var body: some View {
        if reading.drawn == "lanes" { list } else if reading.value("scale") == "all" { plot } else { ScrollView(.horizontal) { plot } }
    }

    private var list: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(lanes.enumerated()), id: \.offset) { _, lane in
                VStack(alignment: .leading, spacing: 4) {
                    if let o = lane.0 { Text(o.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted) }
                    VStack(spacing: 0) {
                        ForEach(lane.1.sorted { (s($0) ?? 0) < (s($1) ?? 0) }) { it in
                            HStack {
                                Image(systemName: e(it) == nil ? "diamond.fill" : "rectangle.fill").font(.caption2).foregroundStyle(DPStyle.accent)
                                Text(it.words(reading.titleField?.name ?? "title")).fontWeight(.medium)
                                Spacer()
                                Text(dates(it)).font(.footnote).foregroundStyle(DPStyle.muted).monospacedDigit()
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

    private func dates(_ it: DPItem) -> String {
        let a = DPDerive.shortDate(it.attrs[startField].map { String($0.prefix(10)) })
        guard let end = endField.flatMap({ it.attrs[$0] }) else { return a }
        return "\(a) – \(DPDerive.shortDate(String(end.prefix(10))))"
    }

    private var plot: some View {
        let (lo, hi) = range
        let w = CGFloat(hi - lo) * pxPerDay
        return VStack(alignment: .leading, spacing: 6) {
            // Month marks along the top.
            ZStack(alignment: .topLeading) {
                Color.clear.frame(width: w, height: 16)
                ForEach(monthStarts(lo, hi), id: \.self) { d in
                    Text(DPDay.label(d, "MMM")).font(.caption2).foregroundStyle(DPStyle.muted).offset(x: CGFloat(d - lo) * pxPerDay)
                }
            }
            .padding(.leading, laneLabel)
            ForEach(Array(lanes.enumerated()), id: \.offset) { _, lane in
                HStack(alignment: .top, spacing: 0) {
                    Text(lane.0?.label ?? "").font(.footnote.weight(.semibold)).foregroundStyle(DPStyle.muted).frame(width: laneLabel, alignment: .leading).padding(.top, 6)
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(lane.1) { it in bar(it, lo: lo) }
                    }
                    .frame(width: w, alignment: .leading)
                    .padding(.vertical, 4)
                    .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
            }
        }
    }

    private func monthStarts(_ lo: Int, _ hi: Int) -> [Int] {
        var out: [Int] = []
        var d = DPDay.firstOfMonth(lo)
        if d < lo { d += DPDay.daysIn(d) }
        while d < hi { out.append(d); d += DPDay.daysIn(d) }
        return out
    }

    @ViewBuilder private func bar(_ it: DPItem, lo: Int) -> some View {
        let start = s(it) ?? lo
        let x = CGFloat(start - lo) * pxPerDay + (dragging == it.id ? dragX : 0)
        let title = it.words(reading.titleField?.name ?? "title")
        Group {
            if let end = e(it) {
                Text(title).font(.caption).lineLimit(1).padding(.horizontal, 6)
                    .frame(width: max(CGFloat(end - start + 1) * pxPerDay, 18), height: 24, alignment: .leading)
                    .background(it.id == openID ? DPStyle.accent.opacity(0.35) : DPStyle.accentSoft, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(DPStyle.accent.opacity(0.5)))
            } else {
                HStack(spacing: 4) {
                    Rectangle().fill(DPStyle.accent).frame(width: 10, height: 10).rotationEffect(.degrees(45))
                    Text(title).font(.caption).lineLimit(1)
                }
                .frame(height: 24)
            }
        }
        .offset(x: x)
        .contentShape(Rectangle())
        .onTapGesture { onOpen?(it) }
        .gesture(DragGesture(minimumDistance: 6)
            .onChanged { v in dragging = it.id; dragX = v.translation.width }
            .onEnded { v in
                let days = Int((v.translation.width / pxPerDay).rounded())
                dragging = nil; dragX = 0
                shift(it, by: days)
            })
        .accessibilityLabel("\(title), \(dates(it))")
    }

    private func shift(_ it: DPItem, by days: Int) {
        guard days != 0 else { return }
        func moved(_ v: String) -> String { DPExpr.isoOf(DPExpr.dayOf(v) + days) + v.dropFirst(10) }
        var ops: [DPOp] = []
        if let v = it.attrs[startField] { ops.append(.setAttr(id: it.id, name: startField, value: moved(v))) }
        if let ef = endField, let v = it.attrs[ef] { ops.append(.setAttr(id: it.id, name: ef, value: moved(v))) }
        doc.perform(ops)
    }
}

// MARK: chart

/// A measure over the records, by a field: bars, lines, or a table of the
/// same numbers, largest first.
struct DPChartView: View {
    let node: DPNode
    let reading: DPCollectionReading
    @Environment(DPDocument.self) private var doc

    struct Point: Identifiable {
        let id: String; let label: String; let series: String; let value: Double
        /// The value pressing this bar filters by, if every record in it holds one.
        var filter: String? = nil
    }

    private var xField: DPField? { reading.attrs["x"].flatMap { node.field(named: $0) } }

    private func key(_ it: DPItem) -> (String, String)? {
        guard let f = xField else { return nil }
        switch f.type {
        case "date", "datetime":
            guard let v = it.attrs[f.name] else { return nil }
            let d = DPExpr.dayOf(v)
            switch reading.attrs["bucket"] ?? "day" {
            case "month": return (String(v.prefix(7)), DPDay.label(d, "MMM"))
            case "week": let m = d - DPDay.weekday(d); return (DPExpr.isoOf(m), DPDay.label(m, "MMM d"))
            default: return (String(v.prefix(10)), DPDay.label(d, "MMM d"))
            }
        case "choice":
            guard let v = it.attrs[f.name] else { return nil }
            let i = f.options.firstIndex { $0.value == v } ?? 999
            return (String(format: "%03d", i), f.option(v)?.label ?? v)
        case "ref":
            guard let v = it.attrs[f.name] else { return nil }
            return (v, reading.refTitle(f, v))
        default:
            let v = f.isWords ? it.words(f.name) : (it.attrs[f.name] ?? "")
            return v.isEmpty ? nil : (v, v)
        }
    }

    /// The collection a press files its filter on: the records' own, never a
    /// lens's flattened copy (the file holds no element for that).
    private var filterTarget: DPNode? { doc.node(node.id) === node && node.nestedField == nil ? node : nil }
    /// The bar's value the filter holds now, if it is this chart's x.
    private var chosen: String? {
        guard let x = xField else { return nil }
        return DPDocument.filterTerms(node).first { $0.0 == x.name }?.1
    }

    private var points: [Point] {
        let parts = (reading.attrs["y"] ?? "count").split(separator: ":").map(String.init)
        let kind = parts[0]
        let yField = parts.count > 1 ? node.field(named: parts[1]) : nil
        let series = reading.groupField
        var order: [String] = []
        var groups: [String: (label: String, series: String, values: [Double])] = [:]
        var byX: [String: [DPItem]] = [:]
        // A press filters the collection by x; the chart keeps every bar, so
        // the chosen one can be seen among the others and pressed again.
        let items = xField.map { reading.items(ignoringFilterOn: $0.name) } ?? reading.items
        for it in items {
            guard let kv = key(it) else { continue }
            let k = kv.0, label = kv.1
            byX[k, default: []].append(it)
            let sname = series.map { s in s.option(it.attrs[s.name])?.label ?? it.attrs[s.name] ?? "" } ?? ""
            let gk = k + "\u{1}" + sname
            if groups[gk] == nil { groups[gk] = (label, sname, []); order.append(gk) }
            let v = yField.map { DPExpr.num(doc.fieldValue(it, $0)) ?? .nan } ?? 1
            if !v.isNaN { groups[gk]!.values.append(v) }
        }
        let keys = xField.map { ["date", "datetime", "choice"].contains($0.type) } == true ? order.sorted() : order
        return keys.map { gk in
            let g = groups[gk]!
            let v: Double
            switch kind {
            case "avg": v = g.values.isEmpty ? 0 : g.values.reduce(0, +) / Double(g.values.count)
            case "count": v = Double(g.values.count)
            case "min": v = g.values.min() ?? 0
            case "max": v = g.values.max() ?? 0
            default: v = g.values.reduce(0, +)
            }
            let x = String(gk.split(separator: "\u{1}", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
            let f = filterTarget != nil ? xField.flatMap { DPDocument.filterValue(of: byX[x] ?? [], field: $0) } : nil
            return Point(id: gk, label: g.label, series: g.series, value: v, filter: f)
        }
    }

    /// Press a bar: the collection shows only its records (`filtered`, a look
    /// shared by every view of them); press it again to show them all.
    private func press(_ label: String, in pts: [Point]) {
        guard let c = filterTarget, let x = xField, let v = pts.first(where: { $0.label == label })?.filter else { return }
        doc.toggleFilter(c, x.name, v)
    }

    private func faded(_ p: Point) -> Bool { chosen != nil && p.filter != chosen }

    /// What the press chose, and the way back to every record.
    @ViewBuilder private func chosenLine(_ pts: [Point]) -> some View {
        if let chosen, let c = filterTarget, let x = xField, let p = pts.first(where: { $0.filter == chosen }) {
            HStack(spacing: 8) {
                Text("Only \(p.label)").font(.footnote.weight(.medium)).foregroundStyle(DPStyle.muted)
                Spacer(minLength: 0)
                Button("Show all") { doc.setFilter(c, x.name, nil) }.font(.footnote.weight(.semibold)).buttonStyle(.plain).foregroundStyle(DPStyle.accent)
            }
        }
    }

    private var money: Bool {
        let parts = (reading.attrs["y"] ?? "").split(separator: ":").map(String.init)
        return parts.count > 1 && node.field(named: parts[1])?.type == "money"
    }

    var body: some View {
        let pts = points
        switch reading.value("mark") {
        case "table":
            VStack(spacing: 0) {
                ForEach(Array(pts.sorted { $0.value > $1.value }.enumerated()), id: \.element.id) { i, p in
                    if i > 0 { Divider().padding(.leading, 14) }
                    HStack {
                        Text(p.label).fontWeight(.medium)
                        if !p.series.isEmpty { Text(p.series).foregroundStyle(DPStyle.muted) }
                        Spacer()
                        Text(DPDerive.format(p.value, money ? "money" : "number")).monospacedDigit()
                    }
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .background(chosen != nil && p.filter == chosen ? DPStyle.accentSoft : Color.clear)
                    .opacity(faded(p) ? 0.5 : 1)
                    .contentShape(Rectangle())
                    .onTapGesture { press(p.label, in: pts) }
                    .accessibilityAddTraits(p.filter != nil ? .isButton : [])
                }
            }
            .dpCard()
        case "line":
            VStack(alignment: .leading, spacing: 8) {
                pressable(lineChart(pts), pts).frame(height: 220)
                chosenLine(pts)
            }
            .padding(12).dpCard()
        default:
            VStack(alignment: .leading, spacing: 8) {
                pressable(barChart(pts), pts).frame(height: 220)
                chosenLine(pts)
            }
            .padding(12).dpCard()
        }
    }

    /// A press on the plot finds the bar under it by its x.
    private func pressable(_ chart: some View, _ pts: [Point]) -> some View {
        chart.chartOverlay { proxy in
            GeometryReader { geo in
                Rectangle().fill(.clear).contentShape(Rectangle())
                    .gesture(SpatialTapGesture().onEnded { tap in
                        guard let frame = proxy.plotFrame else { return }
                        let x = tap.location.x - geo[frame].origin.x
                        if let label: String = proxy.value(atX: x) { press(label, in: pts) }
                    })
            }
        }
    }

    /// One colour for one series; the system's for several.
    @ViewBuilder private func barChart(_ pts: [Point]) -> some View {
        if reading.groupField == nil {
            Chart(pts) { p in
                BarMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value))
                    .foregroundStyle(DPStyle.accent)
                    .opacity(faded(p) ? 0.3 : 1)
            }
        } else {
            Chart(pts) { p in
                BarMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value))
                    .foregroundStyle(by: .value("Series", p.series))
                    .opacity(faded(p) ? 0.3 : 1)
            }
        }
    }

    @ViewBuilder private func lineChart(_ pts: [Point]) -> some View {
        if reading.groupField == nil {
            Chart(pts) { p in
                LineMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value)).foregroundStyle(DPStyle.accent)
                PointMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value)).foregroundStyle(DPStyle.accent)
            }
        } else {
            Chart(pts) { p in
                LineMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value)).foregroundStyle(by: .value("Series", p.series))
                PointMark(x: .value(xField?.label ?? "x", p.label), y: .value("Value", p.value)).foregroundStyle(by: .value("Series", p.series))
            }
        }
    }
}

// MARK: tree

/// Records that hold records through a ref to their own collection
/// (`parent-by`): folders that open and close. What is open is the page's.
struct DPTreeView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @State private var closed: Set<String> = []

    struct Row: Identifiable { let item: DPItem; let depth: Int; let hasChildren: Bool; var id: String { item.id } }

    private var parentField: String { reading.attrs["parent-by"] ?? "parent" }

    private var rows: [Row] {
        let items = reading.items
        let keys = Set(items.map(\.refKey) + items.map(\.id))
        var kids: [String: [DPItem]] = [:]
        var roots: [DPItem] = []
        for it in items {
            if let p = it.attrs[parentField], keys.contains(p) { kids[p, default: []].append(it) } else { roots.append(it) }
        }
        var out: [Row] = []
        func walk(_ it: DPItem, _ depth: Int) {
            let ch = (kids[it.refKey] ?? []) + (it.key != nil ? (kids[it.id] ?? []) : [])
            out.append(Row(item: it, depth: depth, hasChildren: !ch.isEmpty))
            if !closed.contains(it.id) { ch.forEach { walk($0, depth + 1) } }
        }
        roots.forEach { walk($0, 0) }
        return out
    }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { i, row in
                if i > 0 { Divider().padding(.leading, 14 + CGFloat(row.depth) * 18) }
                HStack(spacing: 8) {
                    if row.hasChildren {
                        Button {
                            if closed.contains(row.id) { closed.remove(row.id) } else { closed.insert(row.id) }
                        } label: {
                            Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                                .rotationEffect(.degrees(closed.contains(row.id) ? 0 : 90))
                                .frame(width: 20, height: 28)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(closed.contains(row.id) ? "Open" : "Close")
                    } else {
                        Color.clear.frame(width: 20, height: 28)
                    }
                    Image(systemName: row.hasChildren ? "folder" : "doc").foregroundStyle(DPStyle.muted)
                    Text(row.item.words(reading.titleField?.name ?? "title")).fontWeight(.medium).lineLimit(1)
                    Spacer(minLength: 6)
                    DPFlow(spacing: 8) {
                        ForEach(reading.showFields.filter { DPFieldValue.has($0, row.item) }) { f in DPFieldValue(field: f, item: row.item) }
                    }
                    .font(.footnote)
                    .foregroundStyle(DPStyle.muted)
                    .fixedSize()
                }
                .padding(.leading, 8 + CGFloat(row.depth) * 18)
                .padding(.trailing, 12)
                .frame(minHeight: 44)
                .background(row.id == openID ? DPStyle.accentSoft : Color.clear)
                .contentShape(Rectangle())
                .onTapGesture { onOpen?(row.item) }
            }
        }
        .dpCard()
    }
}

/// A tree record's chain of parents, each one a press away.
struct DPBreadcrumbs: View {
    let collection: DPNode
    let item: DPItem
    @Environment(\.dpOpen) private var open

    private var chain: [DPItem] {
        guard let pf = collection.attrs["parent-by"] else { return [] }
        var out: [DPItem] = []
        var cur = item
        var seen: Set<String> = [item.id]
        while let p = cur.attrs[pf], let up = collection.items.first(where: { $0.refKey == p || $0.id == p }), !seen.contains(up.id) {
            out.insert(up, at: 0); seen.insert(up.id); cur = up
        }
        return out
    }

    var body: some View {
        if !chain.isEmpty {
            DPFlow(spacing: 4) {
                ForEach(chain) { it in
                    HStack(spacing: 4) {
                        Button(it.words(collection.titleField?.name ?? "title")) { open?(it) }.buttonStyle(.plain).foregroundStyle(DPStyle.accent)
                        Image(systemName: "chevron.right").font(.caption2).foregroundStyle(DPStyle.faint)
                    }
                }
            }
            .font(.footnote)
        }
    }
}

// MARK: thread

/// Messages in order, the person's own on the right, a composer at the end
/// when the collection takes new records. Sending inserts one record with the
/// person as its author and now as its time.
struct DPThreadView: View {
    let node: DPNode
    let reading: DPCollectionReading
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""

    private var authorField: String? { reading.attrs["author-by"] }
    private var timeField: String? { reading.attrs["time-by"] }
    private var me: String? { reading.attrs["me"] }

    private var messages: [DPItem] {
        guard let t = timeField else { return reading.items }
        return reading.items.enumerated().sorted { a, b in
            let x = a.element.attrs[t] ?? "", y = b.element.attrs[t] ?? ""
            return x == y ? a.offset < b.offset : x < y
        }.map(\.element)
    }

    private func author(_ it: DPItem) -> String {
        guard let a = authorField, let v = it.attrs[a] else { return "" }
        return node.field(named: a)?.option(v)?.label ?? v
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(messages) { it in
                let mine = authorField.flatMap { it.attrs[$0] } == me && me != nil
                HStack {
                    if mine { Spacer(minLength: 40) }
                    VStack(alignment: mine ? .trailing : .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(author(it)).font(.caption.weight(.semibold))
                            if let t = timeField, let v = it.attrs[t] { Text(DPDerive.ago(v)).font(.caption) }
                        }
                        .foregroundStyle(DPStyle.muted)
                        Text(it.words(reading.titleField?.name ?? "title"))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(mine ? DPStyle.accentSoft : DPStyle.paper2, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .multilineTextAlignment(mine ? .trailing : .leading)
                    }
                    if !mine { Spacer(minLength: 40) }
                }
                .contextMenu { if reading.removable { Button("Remove", role: .destructive) { doc.remove(it) } } }
            }
            if let add = reading.addLabel {
                HStack(spacing: 8) {
                    TextField(add, text: $draft, axis: .vertical)
                        .lineLimit(1...5)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                        #if os(iOS)
                        .submitLabel(.send)
                        #endif
                        .onSubmit(send)
                    Button(action: send) { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                        .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .accessibilityLabel("Send")
                }
                .padding(.top, 4)
            }
        }
    }

    private func send() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        var attrs: [(String, String)] = []
        if let a = authorField, let me { attrs.append((a, me)) }
        if let t = timeField { attrs.append((t, DPDocument.nowValue(node.field(named: t)?.type == "date" ? "today" : "now"))) }
        doc.addItem(to: node, attrs: attrs, words: text)
        draft = ""
    }
}

// MARK: one at a time

/// One record, large: what is left to look at (its `where`), previous and
/// next, and the actions as buttons that act on it and move on. An action's
/// `key` is its keyboard key.
struct DPFocusView: View {
    let node: DPNode
    let reading: DPCollectionReading
    @Environment(DPDocument.self) private var doc
    @State private var index = 0

    var body: some View {
        let items = reading.items
        let i = min(index, max(items.count - 1, 0))
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("\(items.count) left").font(.subheadline).foregroundStyle(DPStyle.muted).monospacedDigit()
                Spacer()
                Button { index = max(i - 1, 0) } label: { Image(systemName: "chevron.left").frame(width: 36, height: 36) }
                    .disabled(i == 0).keyboardShortcut(.leftArrow, modifiers: []).accessibilityLabel("Previous")
                Button { index = min(i + 1, max(items.count - 1, 0)) } label: { Image(systemName: "chevron.right").frame(width: 36, height: 36) }
                    .disabled(i >= items.count - 1).keyboardShortcut(.rightArrow, modifiers: []).accessibilityLabel("Next")
            }
            if items.isEmpty {
                Text(reading.attrs["empty"] ?? "Nothing left.").foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 40)
            } else {
                let it = items[i]
                VStack(alignment: .leading, spacing: 10) {
                    let img = reading.coverField.flatMap { it.images[$0.name] } ?? node.fields.first { $0.type == "image" }.flatMap { it.images[$0.name] }
                    DPCover(image: img, title: it.words(reading.titleField?.name ?? "title"), height: 220)
                    Text(it.words(reading.titleField?.name ?? "title")).font(.title2.weight(.semibold))
                    DPFlow(spacing: 10) {
                        ForEach(reading.showFields.filter { DPFieldValue.has($0, it) }) { f in DPFieldValue(field: f, item: it) }
                    }
                    .font(.subheadline)
                    .foregroundStyle(DPStyle.muted)
                }
                .padding(14)
                .dpCard()
                HStack(spacing: 10) {
                    let acts = reading.itemActions.filter { doc.offers($0, on: it) }
                    ForEach(Array(acts.enumerated()), id: \.element.id) { j, a in
                        let key = a.attrs["key"]
                        // The first action is the one filled button; the rest are outlined.
                        Button { doc.run(a, on: it) } label: {
                            HStack(spacing: 6) {
                                Text(a.attrs["label"] ?? "")
                                if let key { Text(key.uppercased()).font(.caption.monospaced()).opacity(0.7).padding(.horizontal, 5).background(DPStyle.paper3.opacity(0.5), in: RoundedRectangle(cornerRadius: 4)) }
                            }
                            .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .modifier(DPActionStyle(primary: j == 0))
                        .modifier(DPKey(key: key))
                    }
                }
            }
        }
    }
}

// MARK: the habit grid

/// Records by days: the last `days` days (or a week, where they do not fit),
/// a cell for each, filled where the dates field holds that day. A press
/// ticks or unticks the day: one setAttr of the whole field.
struct DPMatrixView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    @Environment(DPDocument.self) private var doc

    private var byField: String { reading.attrs["by"] ?? node.fields.first { $0.type == "dates" }?.name ?? "done" }
    private var days: Int { reading.drawn == "matrix-week" ? 7 : (Int(reading.attrs["days"] ?? "") ?? 14) }
    private var window: [Int] { let t = DPExpr.todayDay(); return (0..<days).map { t - days + 1 + $0 } }
    private var extra: [DPField] { reading.showFields.filter { $0.name != byField } }

    var body: some View {
        let cols = window
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Spacer(minLength: 0).frame(maxWidth: .infinity)
                ForEach(cols, id: \.self) { d in
                    VStack(spacing: 1) {
                        Text(DPDay.label(d, "EEEEE")).font(.caption2).foregroundStyle(DPStyle.faint)
                        Text(DPDay.label(d, "d")).font(.caption2.weight(d == DPExpr.todayDay() ? .bold : .regular)).monospacedDigit()
                    }
                    .frame(width: CGFloat(DPVocab.matrixDay))
                }
                ForEach(extra) { f in Text(f.label).font(.caption2.weight(.semibold)).foregroundStyle(DPStyle.muted).frame(width: 64, alignment: .trailing) }
            }
            .padding(.vertical, 6)
            .padding(.horizontal, 10)
            ForEach(reading.items) { it in
                Divider()
                let set = Set(DPField.list(it.attrs[byField]))
                HStack(spacing: 0) {
                    Text(it.words(reading.titleField?.name ?? "title")).fontWeight(.medium).lineLimit(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .contentShape(Rectangle())
                        .onTapGesture { onOpen?(it) }
                    ForEach(cols, id: \.self) { d in
                        let iso = DPExpr.isoOf(d)
                        Button { doc.toggleDate(it, byField, iso) } label: {
                            Circle()
                                .fill(set.contains(iso) ? DPStyle.accent : Color.clear)
                                .overlay(Circle().strokeBorder(set.contains(iso) ? DPStyle.accent : DPStyle.line, lineWidth: 1.5))
                                .frame(width: 20, height: 20)
                                .frame(width: CGFloat(DPVocab.matrixDay), height: 44)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(DPDay.label(d, "MMM d")): \(set.contains(iso) ? "done" : "not done")")
                    }
                    ForEach(extra) { f in DPFieldValue(field: f, item: it, plain: true).frame(width: 64, alignment: .trailing) }
                }
                .padding(.horizontal, 10)
            }
        }
        .dpCard()
    }
}

// MARK: plan

/// Records placed on a plane by their coordinates (x-by, y-by, sized by w-by
/// and h-by, in `unit`s of a plane `width` by `height`). Drag a record to move
/// it: one gesture, setAttr x and y. Records with no place wait under the
/// plane. Under 420 points, a list with each record's place.
struct DPCanvasView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc
    @State private var dragging: String?
    @State private var drag: CGSize = .zero

    private var xf: String { reading.attrs["x-by"] ?? "x" }
    private var yf: String { reading.attrs["y-by"] ?? "y" }
    private var wf: String? { reading.attrs["w-by"] }
    private var hf: String? { reading.attrs["h-by"] }
    private var unit: String { reading.attrs["unit"] ?? "" }
    private var planeW: Double { Double(reading.attrs["width"] ?? "") ?? 100 }
    private var planeH: Double { Double(reading.attrs["height"] ?? "") ?? 100 }
    /// The plan's picture, under the records: a drive path or URL as the file
    /// writes it, resolved against the page's base.
    private var background: URL? { doc.resolve(reading.attrs["background"]) }
    private func n(_ it: DPItem, _ f: String?) -> Double? { f.flatMap { it.attrs[$0] }.flatMap { Double($0) } }
    private var placed: [DPItem] { reading.items.filter { n($0, xf) != nil && n($0, yf) != nil } }
    private var unplaced: [DPItem] { reading.items.filter { n($0, xf) == nil || n($0, yf) == nil } }

    var body: some View {
        if reading.drawn == "placed-list" {
            VStack(spacing: 0) {
                ForEach(Array(reading.items.enumerated()), id: \.element.id) { i, it in
                    if i > 0 { Divider().padding(.leading, 14) }
                    HStack {
                        Text(it.words(reading.titleField?.name ?? "title")).fontWeight(.medium)
                        Spacer()
                        if let x = n(it, xf), let y = n(it, yf) {
                            Text("\(DPExpr.jsNumber(x)), \(DPExpr.jsNumber(y)) \(unit)").foregroundStyle(DPStyle.muted).monospacedDigit()
                        } else {
                            Text("Not placed").foregroundStyle(DPStyle.faint)
                        }
                    }
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                    .onTapGesture { onOpen?(it) }
                }
            }
            .dpCard()
        } else {
            VStack(alignment: .leading, spacing: 10) {
                plane
                if !unplaced.isEmpty {
                    Text("Not placed yet").font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                    VStack(spacing: 0) {
                        ForEach(Array(unplaced.enumerated()), id: \.element.id) { i, it in
                            if i > 0 { Divider().padding(.leading, 14) }
                            HStack {
                                Text(it.words(reading.titleField?.name ?? "title")).fontWeight(.medium)
                                Spacer()
                                Button("Place") { place(it) }.buttonStyle(.bordered).tint(DPStyle.ink)
                            }
                            .padding(.horizontal, 14)
                            .frame(minHeight: 44)
                        }
                    }
                    .dpCard()
                }
            }
        }
    }

    private var plane: some View {
        let width = max(reading.width, 200)
        let k = width / CGFloat(planeW)
        return ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 10, style: .continuous).fill(DPStyle.paper2)
                .frame(width: width, height: CGFloat(planeH) * k)
                .overlay {
                    // The picture spans the whole plane, `width` by `height`
                    // units, so its corners are the plane's and a record sits
                    // on it where its x and y say.
                    if let background {
                        DPPictureImage(url: background) { image in
                            image.resizable()
                        } placeholder: {
                            Color.clear
                        }
                        .frame(width: width, height: CGFloat(planeH) * k)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .accessibilityHidden(true)
                    }
                }
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DPStyle.line))
                .accessibilityLabel("Plan")
            ForEach(placed) { it in
                // As the web sizes a placed record: its w and h in units, and
                // never under 56 by 36 points (what a record without them takes).
                let w = max(CGFloat(n(it, wf) ?? 0) * k, 56), h = max(CGFloat(n(it, hf) ?? 0) * k, 36)
                let x = CGFloat(n(it, xf) ?? 0) * k + (dragging == it.id ? drag.width : 0)
                let y = CGFloat(n(it, yf) ?? 0) * k + (dragging == it.id ? drag.height : 0)
                Group {
                    if let pic = doc.picture(of: node) {
                        // 2.3: the collection's picture draws each record on the plan.
                        DPPictureView(picture: pic, scope: doc.scope(of: it))
                            .frame(width: w, height: h)
                            .overlay(RoundedRectangle(cornerRadius: 4, style: .continuous).strokeBorder(it.id == openID ? DPStyle.accent : Color.clear, lineWidth: 2))
                    } else {
                        Text(it.words(reading.titleField?.name ?? "title"))
                            .font(.caption.weight(.medium))
                            .lineLimit(2)
                            .multilineTextAlignment(.center)
                            .padding(2)
                            .frame(width: w, height: h)
                            .background(it.id == openID ? DPStyle.accentSoft : DPStyle.card, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder(it.id == openID ? DPStyle.accent : DPStyle.faint))
                    }
                }
                    .offset(x: x, y: y)
                    .onTapGesture { onOpen?(it) }
                    .gesture(DragGesture(minimumDistance: 4)
                        .onChanged { v in dragging = it.id; drag = v.translation }
                        .onEnded { v in
                            dragging = nil; drag = .zero
                            move(it, dx: Double(v.translation.width / k), dy: Double(v.translation.height / k))
                        })
                    .accessibilityLabel("\(it.words(reading.titleField?.name ?? "title")) at \(DPExpr.jsNumber(n(it, xf) ?? 0)), \(DPExpr.jsNumber(n(it, yf) ?? 0)) \(unit)")
            }
        }
        .frame(width: width, height: CGFloat(planeH) * k, alignment: .topLeading)
    }

    private func move(_ it: DPItem, dx: Double, dy: Double) {
        let w = n(it, wf) ?? 0, h = n(it, hf) ?? 0
        let x = min(max(((n(it, xf) ?? 0) + dx).rounded(), 0), max(planeW - w, 0))
        let y = min(max(((n(it, yf) ?? 0) + dy).rounded(), 0), max(planeH - h, 0))
        var ops: [DPOp] = []
        if x != n(it, xf) { ops.append(.setAttr(id: it.id, name: xf, value: DPExpr.jsNumber(x))) }
        if y != n(it, yf) { ops.append(.setAttr(id: it.id, name: yf, value: DPExpr.jsNumber(y))) }
        doc.perform(ops)
    }

    /// A record with no place goes to the middle of the plane, ready to drag.
    func place(_ it: DPItem) {
        let w = n(it, wf) ?? 0, h = n(it, hf) ?? 0
        doc.perform([.setAttr(id: it.id, name: xf, value: DPExpr.jsNumber(((planeW - w) / 2).rounded())),
                     .setAttr(id: it.id, name: yf, value: DPExpr.jsNumber(((planeH - h) / 2).rounded()))])
    }
}

// MARK: steps

/// Steps in order. Where the person is (`current`) is kept in the file, so
/// they come back to it. Next waits until the step's required fields hold
/// values, and says which do not.
struct DPStepsView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0

    private var steps: [DPNode] { node.children.filter { $0.kind == "step" } }
    private var index: Int {
        let c = node.attrs["current"]
        return steps.firstIndex { $0.id == c || $0.attrs["label"] == c } ?? 0
    }
    private var drawn: String { DPVocab.fitFor("steps", "style", node.attrs["style"] ?? "numbered", width: Double(width)) }

    var body: some View {
        let i = index
        let cur = steps.isEmpty ? nil : steps[i]
        VStack(alignment: .leading, spacing: 14) {
            if drawn == "numbered" {
                HStack(spacing: 6) {
                    ForEach(Array(steps.enumerated()), id: \.element.id) { j, s in
                        HStack(spacing: 6) {
                            ZStack {
                                Circle().fill(j <= i ? DPStyle.ink : DPStyle.paper3).frame(width: 22, height: 22)
                                if j < i { Image(systemName: "checkmark").font(.caption2.weight(.bold)).foregroundStyle(DPStyle.paper) }
                                else { Text("\(j + 1)").font(.caption.weight(.semibold)).foregroundStyle(j == i ? DPStyle.paper : DPStyle.muted) }
                            }
                            Text(s.attrs["label"] ?? "").font(.subheadline.weight(j == i ? .semibold : .regular)).foregroundStyle(j == i ? DPStyle.ink : DPStyle.muted).lineLimit(1)
                        }
                        if j < steps.count - 1 { Rectangle().fill(DPStyle.line).frame(height: 1).frame(maxWidth: .infinity) }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Step \(i + 1) of \(steps.count) · \(cur?.attrs["label"] ?? "")").font(.subheadline.weight(.semibold))
                    ProgressView(value: Double(i + 1), total: Double(max(steps.count, 1))).tint(DPStyle.ink)
                }
            }
            if let cur { DPChildren(node: cur) }
            let missing = cur.map { doc.missing(in: $0) } ?? []
            HStack {
                if i > 0 { Button("Back") { doc.step(node, to: steps[i - 1]) }.buttonStyle(.bordered).tint(DPStyle.ink) }
                Spacer()
                if i < steps.count - 1 {
                    Button("Next") { doc.step(node, to: steps[i + 1]) }
                        .buttonStyle(.borderedProminent).tint(DPStyle.ink).foregroundStyle(DPStyle.paper)
                        .disabled(!missing.isEmpty)
                }
            }
            if !missing.isEmpty {
                Text("Still to fill in: \(missing.compactMap { $0.field?.label }.joined(separator: ", "))").font(.footnote).foregroundStyle(DPStyle.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
    }
}

// MARK: a writing surface and its contents

/// Headings, paragraphs and lists a person types in. Each block files
/// setText when they leave it; a new paragraph is one insert.
struct DPDocumentEditView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(node.children) { b in DPBlockField(block: b).id(b.id) }
            Button {
                doc.perform([.insert(parentID: node.id, beforeID: nil, html: DPHTML.write(DPElement(tag: "p", attrs: [("data-marble-id", doc.newID())])))])
            } label: {
                Label("New paragraph", systemImage: "plus").font(.subheadline)
            }
            .foregroundStyle(DPStyle.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct DPBlockField: View {
    let block: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    /// A block with markup is drawn with it until the person presses it to type.
    @State private var editing = false
    @FocusState private var focused: Bool

    private var font: Font {
        switch block.tag ?? "p" {
        case "h1": return .largeTitle.weight(.semibold)
        case "h2": return .title2.weight(.semibold)
        case "h3": return .title3.weight(.semibold)
        default: return .body
        }
    }

    var body: some View {
        if let html = block.html, !editing, !focused {
            // Bold, italics, links and code as the file has them; typed as
            // plain words, the markup of what is not changed is kept (setInner).
            Text(DPInline.attributed(DPInline.runs(html), base: doc.base))
                .font(font)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture {
                    editing = true
                    DispatchQueue.main.async { focused = true }
                }
                .accessibilityAddTraits(.isButton)
                .accessibilityHint("Double-tap to edit")
        } else {
            TextField(block.tag?.hasPrefix("h") == true ? "Heading" : "Write here", text: $draft, axis: .vertical)
                .font(font)
                .focused($focused)
                .onAppear { draft = block.text ?? "" }
                .onChange(of: block.text) { _, now in if !focused { draft = now ?? "" } }
                .onChange(of: focused) { _, now in
                    if !now { doc.setBlockWords(block, draft); editing = false }
                }
        }
    }
}

/// A contents list drawn from the headings in the element it names; never
/// stored, so it follows every change to them.
struct DPContentsView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @Environment(\.dpScrollTo) private var scrollTo

    private var headings: [DPNode] {
        guard let id = node.attrs["for"].map({ $0.hasPrefix("#") ? String($0.dropFirst()) : $0 }), let target = doc.element(htmlID: id) else { return [] }
        var out: [DPNode] = []
        func walk(_ n: DPNode) { if n.kind == "html", let t = n.tag, ["h1", "h2", "h3"].contains(t) { out.append(n) }; n.children.forEach(walk) }
        walk(target)
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(headings) { h in
                Button { scrollTo?(h.id) } label: {
                    Text(h.text ?? "").font(h.tag == "h3" ? .footnote : .subheadline).foregroundStyle(h.tag == "h3" ? DPStyle.muted : DPStyle.ink)
                        .padding(.leading, h.tag == "h3" ? 14 : 0)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(12)
        .dpCard(DPStyle.paper2)
        .accessibilityLabel("Contents")
    }
}

// MARK: actions on the page

/// A dp-action outside a collection: a button. One with `confirm` asks first,
/// in the words the file gives; one with `run` hands its brief to an agent.
struct DPActionButton: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var asking = false

    var body: some View {
        Button(node.attrs["label"] ?? "", role: node.attrs["confirm"] != nil ? .destructive : nil) {
            if node.attrs["confirm"] != nil { asking = true } else { doc.run(node) }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        .confirmationDialog(node.attrs["confirm"] ?? "", isPresented: $asking, titleVisibility: .visible) {
            Button(node.attrs["label"] ?? "", role: .destructive) { doc.run(node) }
        }
    }
}

/// A dp-view: the records of the collection it names, drawn its own way.
struct DPLensView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    var body: some View {
        if let c = doc.lens(node) {
            DPCollectionView(node: c, lens: node)
        }
    }
}

/// An action's `key` as its keyboard shortcut, when it has one.
struct DPKey: ViewModifier {
    let key: String?
    @ViewBuilder func body(content: Content) -> some View {
        if let key, let ch = key.first {
            content.keyboardShortcut(KeyEquivalent(ch), modifiers: [])
        } else {
            content
        }
    }
}

/// The one filled button, or an outlined one.
struct DPActionStyle: ViewModifier {
    let primary: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if primary {
            content.buttonStyle(.borderedProminent).tint(DPStyle.ink).foregroundStyle(DPStyle.paper)
        } else {
            content.buttonStyle(.bordered).tint(DPStyle.ink)
        }
    }
}


// MARK: grid by two

/// Records crossed by two fields: rows by one (`rows-by`), columns by the
/// other (`cols-by`), one record a cell, its `value` shown and typed in the
/// cell, a `summary` (avg, sum, count, min, max) at the row and column ends.
/// An empty cell adds the record that belongs there. Under the room its
/// columns need, each row lists its cells.
struct DPPivotView: View {
    let node: DPNode
    let reading: DPCollectionReading
    var onOpen: ((DPItem) -> Void)?
    var openID: String?
    @Environment(DPDocument.self) private var doc

    private var rowsBy: String? { reading.attrs["rows-by"] }
    private var colsBy: String? { reading.attrs["cols-by"] }
    private var valueField: DPField? { reading.attrs["value"].flatMap { node.field(named: $0) } }
    private var summary: String? { reading.attrs["summary"] }

    private func key(_ it: DPItem, _ f: String?) -> String { guard let f else { return "" }; return it.attrs[f] ?? it.words(f) }
    private func cell(_ row: String, _ col: String) -> DPItem? {
        reading.items.first { key($0, rowsBy) == row && key($0, colsBy) == col }
    }
    private func numbers(_ its: [DPItem]) -> [Double] {
        guard let f = valueField else { return [] }
        return its.compactMap { DPExpr.num(doc.fieldValue($0, f)) }
    }
    private func summarize(_ its: [DPItem]) -> String {
        guard let summary, let f = valueField else { return "" }
        let nums = numbers(its)
        let v: Double?
        switch summary {
        case "count": v = Double(its.count)
        case "sum": v = nums.reduce(0, +)
        case "min": v = nums.min()
        case "max": v = nums.max()
        default: v = nums.isEmpty ? nil : nums.reduce(0, +) / Double(nums.count)
        }
        return DPDerive.format(v, f.type == "money" ? "money" : "number")
    }
    private func add(_ row: String, _ col: String) {
        guard reading.addLabel != nil, let r = rowsBy, let c = colsBy else { return }
        doc.addItem(to: node, attrs: [(r, row), (c, col)])
    }
    private var summaryTitle: String {
        switch summary { case "count": return "Count"; case "sum": return "Total"; case "min": return "Lowest"; case "max": return "Highest"; default: return "Average" }
    }

    var body: some View {
        let rows = reading.groups(of: rowsBy)
        let cols = reading.groups(of: colsBy)
        if reading.drawn == "pivot-list" {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(rows) { r in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(r.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                            Spacer()
                            if summary != nil { Text("\(summaryTitle) \(summarize(reading.items.filter { key($0, rowsBy) == r.value }))").font(.subheadline).foregroundStyle(DPStyle.muted).monospacedDigit() }
                        }
                        VStack(spacing: 0) {
                            ForEach(Array(cols.enumerated()), id: \.element.id) { j, c in
                                if j > 0 { Divider().padding(.leading, 14) }
                                HStack {
                                    Text(c.label)
                                    Spacer()
                                    DPPivotCell(item: cell(r.value, c.value), field: valueField, collection: node, width: 120, alignment: .trailing) { add(r.value, c.value) }
                                }
                                .padding(.horizontal, 14)
                                .frame(minHeight: 44)
                            }
                        }
                        .dpCard()
                    }
                }
            }
        } else {
            let w = CGFloat(DPVocab.pivotCell)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 0) {
                    Text("").frame(width: CGFloat(DPVocab.pivotRow), alignment: .leading)
                    ForEach(cols) { c in Text(c.label).lineLimit(1).frame(width: w) }
                    if summary != nil { Text(summaryTitle).frame(width: w) }
                }
                .font(.footnote.weight(.semibold))
                .foregroundStyle(DPStyle.muted)
                .padding(.vertical, 8)
                ForEach(rows) { r in
                    Divider()
                    HStack(spacing: 0) {
                        Text(r.label).fontWeight(.medium).lineLimit(1).frame(width: CGFloat(DPVocab.pivotRow), alignment: .leading)
                        ForEach(cols) { c in
                            DPPivotCell(item: cell(r.value, c.value), field: valueField, collection: node, width: w - 6, alignment: .center) { add(r.value, c.value) }
                                .frame(width: w)
                                .accessibilityLabel("\(r.label), \(c.label)")
                        }
                        if summary != nil { Text(summarize(reading.items.filter { key($0, rowsBy) == r.value })).fontWeight(.semibold).monospacedDigit().frame(width: w) }
                    }
                    .padding(.vertical, 4)
                }
                if summary != nil {
                    Divider()
                    HStack(spacing: 0) {
                        Text(summaryTitle).font(.footnote.weight(.semibold)).foregroundStyle(DPStyle.muted).frame(width: CGFloat(DPVocab.pivotRow), alignment: .leading)
                        ForEach(cols) { c in Text(summarize(reading.items.filter { key($0, colsBy) == c.value })).fontWeight(.semibold).monospacedDigit().frame(width: w) }
                        Text(summarize(reading.items)).fontWeight(.semibold).monospacedDigit().frame(width: w)
                    }
                    .padding(.vertical, 8)
                }
            }
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .dpCard()
        }
    }
}

/// One cell of a pivot: the record's value, typed in place (setAttr, or
/// setText for a word field); an empty cell adds the record that belongs there.
struct DPPivotCell: View {
    let item: DPItem?
    let field: DPField?
    let collection: DPNode
    let width: CGFloat
    let alignment: TextAlignment
    let add: () -> Void
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    @FocusState private var focused: Bool

    private var current: String {
        guard let item, let f = field else { return "" }
        if f.isWords { return item.words(f.name) }
        return item.attrs[f.name] ?? ""
    }
    private var editable: Bool { field.map { !$0.isCalc && !$0.isReferrers && $0.type != "records" } ?? false }

    var body: some View {
        Group {
            if let item, let f = field, editable {
                TextField("", text: $draft)
                    .multilineTextAlignment(alignment)
                    .monospacedDigit()
                    .focused($focused)
                    #if os(iOS)
                    .keyboardType(["number", "money", "range", "rating"].contains(f.type) ? .decimalPad : .default)
                    #endif
                    .onAppear { draft = current }
                    .onChange(of: current) { _, now in if !focused { draft = now } }
                    .onChange(of: focused) { _, now in if !now { commit(item, f) } }
                    .onChange(of: doc.refusals) { _, _ in if !focused { draft = current } }
                    .onSubmit { commit(item, f) }
            } else if let item, let f = field {
                Text(DPDerive.format(doc.fieldValue(item, f), f.type == "money" ? "money" : "number")).monospacedDigit()
            } else {
                Button(action: add) { Image(systemName: "plus").font(.caption).foregroundStyle(DPStyle.faint).frame(maxWidth: .infinity, minHeight: 36) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Add here")
            }
        }
        .font(.callout)
        .frame(width: width, height: 36)
        .background(item == nil ? Color.clear : DPStyle.paper2, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
    }

    private func commit(_ item: DPItem, _ f: DPField) {
        let v = draft.trimmingCharacters(in: .whitespaces)
        if f.isWords { doc.setWords(item, f, v); return }
        if ["number", "money", "range", "rating"].contains(f.type), !v.isEmpty, Double(v) == nil { draft = current; return }
        doc.setAttr(item.id, f.name, v.isEmpty ? nil : v)
    }
}

import SwiftUI

// A collection: its records, shown as the pattern its `view` names, in the
// drawn form its own width allows. Switching the view is one setAttr; the
// records do not move. A dp-view is another lens on the same records: its
// attributes override the collection's, and its records are the collection's.

/// What a collection's attributes say, read once per draw.
struct DPCollectionReading {
    let node: DPNode
    let width: CGFloat
    var doc: DPDocument? = nil
    /// A dp-view drawing these records with attributes of its own.
    var lens: DPNode? = nil
    /// What is typed in the search box: the page's, never filed. Nil reads
    /// the document's (what the collection's own box holds).
    var search: String? = nil

    /// The collection's attributes, with a lens's laid over them. A lens
    /// takes no filter, search or add of the collection's (the web kit draws
    /// none on a view): it shows what the collection's own controls leave.
    var attrs: [String: String] {
        guard let lens else { return node.attrs }
        var a = node.attrs
        for k in ["filter", "search", "add"] { a.removeValue(forKey: k) }
        for (k, v) in lens.attrs where k != "of" { a[k] = v }
        return a
    }

    /// Where a choice of view or dimension is filed: the lens, if there is one.
    var targetID: String { lens?.id ?? node.id }

    func names(_ attr: String) -> [String] { DPField.list(attrs[attr]) }

    /// A dimension's value: the file's, unless `compact` overrides it in a compact room.
    func value(_ dim: String) -> String {
        if width > 0, Double(width) < DPVocab.compactBelow, let v = DPOverrides.parse(attrs["compact"])[dim] { return v }
        return attrs[dim] ?? DPVocab.defaultValue("collection", dim)
    }

    var view: String { value("view") }
    var density: String { value("density") }
    var groupField: DPField? { attrs["group-by"].flatMap { node.field(named: $0) } }
    var tickField: DPField? { node.fields.first { $0.type == "toggle" && !$0.isOne } ?? node.fields.first { $0.type == "toggle" } }
    var titleField: DPField? { node.titleField }
    var showFields: [DPField] { names("show").compactMap { node.field(named: $0) } }
    var addLabel: String? { attrs["add"] }
    var removable: Bool { attrs["removable"] != nil }
    var reorderable: Bool { attrs["sort-by"] == nil && (attrs["reorder"] ?? "manual") == "manual" }
    var coverField: DPField? { attrs["cover"].flatMap { node.field(named: $0) } }
    var filterFields: [DPField] { names("filter").compactMap { node.field(named: $0) } }
    var searchFields: [DPField] { names("search").compactMap { node.field(named: $0) } }
    var itemActions: [DPNode] { node.actions.filter { $0.attrs["for"] == "item" } }
    var bulkActions: [DPNode] { node.actions.filter { $0.attrs["for"] != "item" } }

    // MARK: references

    func target(of f: DPField) -> DPNode? { doc?.collection(f.attrs["of"]) }

    /// The title of the record a reference names (by key, or by id).
    func refTitle(_ f: DPField, _ key: String) -> String {
        guard let t = target(of: f), let it = t.items.first(where: { $0.refKey == key || $0.id == key }) else { return key }
        let w = it.words(t.titleField?.name ?? "title")
        return w.isEmpty ? key : w
    }

    // MARK: groups

    /// The groups, in the order the schema lists them: a choice's options, a
    /// ref's records, the people named, the days the records fall on.
    var groups: [DPOption] {
        guard let g = groupField else { return [] }
        switch g.type {
        case "choice": return g.options
        case "ref":
            guard let t = target(of: g) else { return [] }
            return t.items.map { DPOption(id: "\(g.name)=\($0.refKey)", value: $0.refKey, label: $0.words(t.titleField?.name ?? "title")) }
        case "toggle":
            return [DPOption(id: "\(g.name)=on", value: "on", label: g.label), DPOption(id: "\(g.name)=off", value: "off", label: "Not \(g.label.lowercased())")]
        case "date", "datetime":
            var seen: [String] = []
            for it in items { if let v = it.attrs[g.name], !seen.contains(String(v.prefix(10))) { seen.append(String(v.prefix(10))) } }
            return seen.map { DPOption(id: "\(g.name)=\($0)", value: $0, label: Self.dayLabel($0)) }
        default:
            var seen: [String] = []
            for it in node.items { if let v = it.attrs[g.name], !seen.contains(v) { seen.append(v) } }
            return seen.map { DPOption(id: "\(g.name)=\($0)", value: $0, label: $0) }
        }
    }

    /// "Today", "Yesterday", or the date: how a day bucket is named.
    static func dayLabel(_ iso: String) -> String {
        let d = DPExpr.dayOf(iso), t = DPExpr.todayDay()
        if d == t { return "Today" }
        if d == t - 1 { return "Yesterday" }
        if d == t + 1 { return "Tomorrow" }
        return DPDerive.shortDate(iso)
    }

    /// The group a record is in. A record with no value sits in the first.
    func group(of item: DPItem) -> String? {
        guard let g = groupField else { return nil }
        switch g.type {
        case "toggle": return item.has(g.name) ? "on" : "off"
        case "date", "datetime": return item.attrs[g.name].map { String($0.prefix(10)) }
        default: return item.attrs[g.name] ?? groups.first?.value
        }
    }

    func option(_ value: String) -> DPOption? { groups.first { $0.value == value } }

    /// May a record move to this group? Not past an option's limit, and only
    /// along the moves its current option allows.
    func canMove(_ item: DPItem, to value: String) -> Bool {
        guard let g = groupField, group(of: item) != value else { return false }
        if g.type == "date" || g.type == "datetime" { return false }
        if let limit = option(value)?.limit, items(in: value).count >= limit { return false }
        if let cur = group(of: item), let allowed = option(cur)?.to, !allowed.isEmpty, !allowed.contains(value) { return false }
        return true
    }

    /// What a record moved to a group is set to.
    func moveOps(_ item: DPItem, to value: String) -> (String, String?)? {
        guard let g = groupField else { return nil }
        if g.type == "toggle" { return (g.name, value == "on" ? "" : nil) }
        return (g.name, value)
    }

    // MARK: which records, in what order

    /// The filter a person chose: `filtered="region=west"`, a look on the collection.
    var filtered: [(String, String)] { DPDocument.filterTerms(node) }

    /// The document's rule for what a collection shows (its where, the filter,
    /// the search), so a stat with `shown` counts what is drawn here.
    private func passes(_ it: DPItem, ignoring: String? = nil) -> Bool {
        if let doc { return doc.passes(it, in: node, attrs: attrs, search: search, ignoring: ignoring) }
        return DPDocument.passesFilter(it, in: node, ignoring: ignoring) && DPDocument.matchesSearch(it, in: node, attrs: node.attrs, search: search ?? "")
    }

    var items: [DPItem] { sorted(node.items.filter { passes($0) }) }

    /// What the collection shows but for the filter on one field: a chart
    /// pressed to filter by its x keeps every bar.
    func items(ignoringFilterOn field: String) -> [DPItem] { sorted(node.items.filter { passes($0, ignoring: field) }) }

    private func sorted(_ all: [DPItem]) -> [DPItem] {
        guard let sortBy = attrs["sort-by"], !sortBy.isEmpty else { return all }
        let parts = sortBy.split(separator: ":").map(String.init)
        let name = parts[0]
        let desc = parts.count > 1 && parts[1] == "desc"
        let field = node.field(named: name)
        let numeric = ["number", "money", "range", "rating"].contains(field?.type ?? "") || field?.isCalc == true
        func key(_ it: DPItem) -> String {
            if let f = field, f.isCalc, let doc { return DPExpr.display(doc.calcValue(it, f)) ?? "" }
            if let f = field, f.type == "choice" { return String(format: "%04d", f.options.firstIndex { $0.value == it.attrs[name] } ?? 9999) }
            return it.attrs[name] ?? it.words(name)
        }
        return all.enumerated().sorted { a, b in
            let ka = key(a.element), kb = key(b.element)
            if ka == kb { return a.offset < b.offset }
            let less: Bool = numeric ? (Double(ka) ?? 0) < (Double(kb) ?? 0) : ka.localizedStandardCompare(kb) == .orderedAscending
            return desc ? !less : less
        }.map { $0.element }
    }

    func items(in group: String) -> [DPItem] { items.filter { self.group(of: $0) == group } }

    func isHighlighted(_ item: DPItem) -> Bool {
        guard let h = attrs["highlight"], let doc else { return false }
        return doc.holds(h, for: item)
    }

    /// The drawn form: the view's first fit that this width meets.
    var drawn: String {
        DPVocab.fitFor("collection", "view", view, width: Double(width), groups: groups.count, columns: showFields.count, days: Int(attrs["days"] ?? "") ?? 14,
                       cols: view == "pivot" ? groups(of: attrs["cols-by"]).count + (attrs["summary"] != nil ? 1 : 0) : 0)
    }

    /// The values a field takes, as groups: a choice's options, a ref's
    /// records, or the values the records hold, in order. A pivot's rows and
    /// columns.
    func groups(of name: String?) -> [DPOption] {
        guard let name, let f = node.field(named: name) else { return [] }
        if f.type == "choice" { return f.options }
        if f.type == "ref", let t = target(of: f) {
            return t.items.map { DPOption(id: "\(f.name)=\($0.refKey)", value: $0.refKey, label: $0.words(t.titleField?.name ?? "title")) }
        }
        let numeric = ["number", "money", "range", "rating"].contains(f.type)
        // A number with a min and a max is every value between, so an empty
        // place has a cell to fill.
        if numeric, let lo = Int(f.attrs["min"] ?? ""), let hi = Int(f.attrs["max"] ?? ""), hi >= lo, hi - lo <= 60 {
            return (lo...hi).map { DPOption(id: "\(f.name)=\($0)", value: String($0), label: String($0)) }
        }
        var seen: [String] = []
        for it in node.items { let v = it.attrs[f.name] ?? it.words(f.name); if !v.isEmpty, !seen.contains(v) { seen.append(v) } }
        seen.sort { numeric ? (Double($0) ?? 0) < (Double($1) ?? 0) : $0.localizedStandardCompare($1) == .orderedAscending }
        return seen.map { DPOption(id: "\(f.name)=\($0)", value: $0, label: $0) }
    }

    /// Records are numbered in order by the kit (`numbered`), never typed.
    var numbered: Bool { attrs["numbered"] != nil }

    var rowPadding: CGFloat {
        switch density { case "compact": return 6; case "comfortable": return 14; default: return 10 }
    }
}

/// `compact="view:task-list open-in:push"` as a dictionary.
enum DPOverrides {
    static func parse(_ s: String?) -> [String: String] {
        var out: [String: String] = [:]
        for term in (s ?? "").split(whereSeparator: { $0.isWhitespace }) {
            let kv = term.split(separator: ":", maxSplits: 1).map(String.init)
            if kv.count == 2 { out[kv[0]] = kv[1] }
        }
        return out
    }

    /// `choose="view:kanban-board,data-table density"`: each open dimension and the values offered.
    static func choices(_ s: String?, pattern: String) -> [DPChoice] {
        (s ?? "").split(whereSeparator: { $0.isWhitespace }).map { term in
            let kv = term.split(separator: ":", maxSplits: 1).map(String.init)
            let dim = kv[0]
            let values = kv.count > 1 ? kv[1].split(separator: ",").map(String.init) : (DPVocab.patterns[pattern]?.dims[dim]?.values ?? [])
            return DPChoice(dim: dim, values: values)
        }
    }
}

/// One open dimension and the values a person may pick.
struct DPChoice: Identifiable {
    let dim: String
    let values: [String]
    var id: String { dim }
}

// MARK: the collection

struct DPCollectionView: View {
    let node: DPNode
    /// Set when the collection is an overview: a tap opens the record.
    var onOpen: ((DPItem) -> Void)? = nil
    var openID: String? = nil
    /// The open record's detail, drawn under it (open-in: in-place).
    var inPlaceDetail: ((DPItem) -> AnyView)? = nil
    /// A dp-view's own attributes over the collection's.
    var lens: DPNode? = nil

    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0
    /// The column a paged board shows. Where someone is looking, so it is the page's.
    @State private var page: String?
    @State private var confirming: DPNode?
    /// A row's action that asks first (`confirm`), and the record it acts on.
    @State private var asking: DPRowAsk?
    @FocusState private var focused: String?

    private var r: DPCollectionReading { DPCollectionReading(node: node, width: width, doc: doc, lens: lens) }
    /// The search box's words, kept on the document so `shown` follows them.
    private var search: Binding<String> {
        Binding(get: { doc.searches[node.id] ?? "" }, set: { doc.searches[node.id] = $0.isEmpty ? nil : $0 })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            if node.items.isEmpty && !["calendar", "matrix", "matrix-week", "thread", "canvas"].contains(r.drawn) {
                if let empty = r.attrs["empty"] {
                    Text(empty).foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
                }
            } else {
                content
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
        .animation(.easeInOut(duration: 0.15), value: r.drawn)
        .confirmationDialog(confirming?.attrs["confirm"] ?? "", isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }), titleVisibility: .visible) {
            if let a = confirming { Button(a.attrs["label"] ?? "", role: .destructive) { doc.run(a); confirming = nil } }
        }
        .confirmationDialog(asking?.action.attrs["confirm"] ?? "", isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
            if let a = asking { Button(a.action.attrs["label"] ?? "", role: .destructive) { doc.run(a.action, on: a.item); asking = nil } }
        }
    }

    /// A record's action: at once, or after its question.
    private func runRow(_ a: DPNode, _ it: DPItem) {
        if a.attrs["confirm"] != nil { asking = DPRowAsk(action: a, item: it) } else { doc.run(a, on: it) }
    }

    // MARK: the pattern's own controls

    /// Its open dimensions, filters, bulk actions and add button on rows that
    /// wrap rather than run off the side; a search box; and a paged board's
    /// column switcher on a row of its own.
    @ViewBuilder private var header: some View {
        let choices = DPOverrides.choices(r.attrs["choose"], pattern: "collection")
        let hasControls = !choices.isEmpty || r.addLabel != nil || !r.filterFields.isEmpty || !r.bulkActions.isEmpty
        if hasControls || r.drawn == "paged" || r.attrs["search"] != nil {
            VStack(alignment: .leading, spacing: 10) {
                if hasControls {
                    HStack(alignment: .center, spacing: 12) {
                        DPFlow(spacing: 14, lineSpacing: 8) {
                            ForEach(r.filterFields) { f in DPFilterMenu(node: node, field: f, reading: r) }
                            DPChooseMenus(node: node, pattern: "collection", choices: choices, targetID: r.targetID, current: r.attrs)
                            ForEach(r.bulkActions) { a in
                                Button(a.attrs["label"] ?? "") { if a.attrs["confirm"] != nil { confirming = a } else { doc.run(a) } }
                                    .foregroundStyle(DPStyle.ink)
                            }
                        }
                        Spacer(minLength: 0)
                        if let add = r.addLabel, !["thread"].contains(r.drawn) { addButton(add) }
                    }
                }
                if r.attrs["search"] != nil {
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass").foregroundStyle(DPStyle.muted)
                        TextField("Search", text: search)
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            .submitLabel(.search)
                            #endif
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                if r.drawn == "paged" { pagePicker }
            }
            .font(.subheadline)
        }
    }

    private func addButton(_ add: String) -> some View {
        Button {
            let group = r.drawn == "paged" ? (r.groupField.map { ($0.name, currentPage) }) : nil
            if let it = doc.addItem(to: node, group: group.map { (field: $0.0, value: $0.1) }) {
                if let onOpen { onOpen(it) } else { DispatchQueue.main.async { focused = it.id } }
            }
        } label: {
            Label(add, systemImage: "plus").lineLimit(1)
        }
        .buttonStyle(.borderedProminent)
        .tint(DPStyle.ink)
        .foregroundStyle(DPStyle.paper)
        .fixedSize()
    }

    private var currentPage: String { page ?? r.groups.first?.value ?? "" }

    private var pagePicker: some View {
        Picker("Column", selection: Binding(get: { currentPage }, set: { page = $0 })) {
            ForEach(r.groups) { g in Text("\(g.label) \(r.items(in: g.value).count)").tag(g.value) }
        }
        .pickerStyle(.segmented)
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private var content: some View {
        switch r.drawn {
        case "task-list": rows(task: true)
        case "cards": cards
        case "columns": board
        case "paged": column(currentPage, fill: true)
        case "table": table
        case "stacked": stacked
        case "calendar": DPCalendarView(node: node, reading: r, onOpen: onOpen, openID: openID)
        case "timeline", "lanes": DPTimelineView(node: node, reading: r, onOpen: onOpen, openID: openID)
        case "chart": DPChartView(node: node, reading: r)
        case "tree": DPTreeView(node: node, reading: r, onOpen: onOpen, openID: openID)
        case "thread": DPThreadView(node: node, reading: r)
        case "focus": DPFocusView(node: node, reading: r)
        case "matrix", "matrix-week": DPMatrixView(node: node, reading: r, onOpen: onOpen)
        case "canvas", "placed-list": DPCanvasView(node: node, reading: r, onOpen: onOpen, openID: openID)
        case "pivot", "pivot-list": DPPivotView(node: node, reading: r, onOpen: onOpen, openID: openID)
        default: rows(task: false)
        }
    }

    // MARK: list and checklist

    @ViewBuilder private func rows(task: Bool) -> some View {
        if let g = r.groupField {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(r.groups) { grp in
                    let its = r.items(in: grp.value)
                    if !its.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 8) {
                                Text(grp.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                                Spacer(minLength: 0)
                                if r.addLabel != nil, g.type != "date", g.type != "datetime" { groupAdd(grp.value) }
                            }
                            rowStack(its, task: task)
                        }
                    }
                }
            }
        } else {
            rowStack(r.items, task: task)
        }
    }

    /// An add in a group's head: the new record takes that group's value.
    private func groupAdd(_ value: String) -> some View {
        Button {
            guard let g = r.groupField else { return }
            if let it = doc.addItem(to: node, group: (field: g.name, value: value)) {
                if let onOpen { onOpen(it) } else { DispatchQueue.main.async { focused = it.id } }
            }
        } label: {
            Image(systemName: "plus").font(.footnote.weight(.semibold)).foregroundStyle(DPStyle.muted).frame(width: 28, height: 28)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(r.addLabel ?? "Add") here")
    }

    /// Rows a person can swipe: a removable collection's, or one with actions
    /// on each record. An open-in-place detail keeps plain rows (its own
    /// buttons would take the row's touches in a list).
    private var swipeable: Bool { inPlaceDetail == nil && (r.removable || !r.itemActions.isEmpty) }

    @ViewBuilder private func rowStack(_ its: [DPItem], task: Bool) -> some View {
        if swipeable {
            DPSwipeList(items: its, divider: task ? 46 : 14) { i, it in
                rowContent(i, it, task: task)
            } leading: { it in
                // The first action offered on this record, at the start.
                if let a = r.itemActions.first(where: { doc.offers($0, on: it) }) {
                    Button(role: a.attrs["remove"] != nil ? .destructive : nil) { runRow(a, it) } label: { Text(a.attrs["label"] ?? "") }
                        .tint(a.attrs["remove"] != nil ? nil : DPStyle.swipe)
                }
            } trailing: { it in
                if r.removable {
                    Button(role: .destructive) { doc.remove(it) } label: { Label("Remove", systemImage: "trash") }
                }
            } menu: { it in
                menu(for: it, among: its)
            }
            .dpCard()
            .clipShape(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
        } else {
            plainRows(its, task: task)
        }
    }

    private func rowContent(_ i: Int, _ it: DPItem, task: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 0) {
            if r.numbered {
                Text("\(i + 1).").foregroundStyle(DPStyle.muted).monospacedDigit().frame(minWidth: 22, alignment: .trailing).padding(.leading, 12)
            }
            DPRow(item: it, reading: r, task: task, open: onOpen, isOpen: it.id == openID, focused: $focused)
        }
    }

    private func plainRows(_ its: [DPItem], task: Bool) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(its.enumerated()), id: \.element.id) { i, it in
                if i > 0 { Divider().padding(.leading, task ? 46 : 14) }
                VStack(spacing: 0) {
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        if r.numbered {
                            Text("\(i + 1).").foregroundStyle(DPStyle.muted).monospacedDigit().frame(minWidth: 22, alignment: .trailing).padding(.leading, 12)
                        }
                        DPRow(item: it, reading: r, task: task, open: onOpen, isOpen: it.id == openID, focused: $focused)
                    }
                    .contextMenu { menu(for: it, among: its) }
                    if it.id == openID, let inPlaceDetail {
                        inPlaceDetail(it).padding(.horizontal, 14).padding(.bottom, 12)
                    }
                }
            }
        }
        .dpCard()
    }

    // MARK: cards

    private var cards: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 220), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) {
            ForEach(r.items) { it in
                DPCard(item: it, reading: r, open: onOpen, isOpen: it.id == openID)
                    .contextMenu { menu(for: it, among: r.items) }
            }
        }
    }

    // MARK: board

    private var board: some View {
        HStack(alignment: .top, spacing: 10) {
            ForEach(r.groups) { g in column(g.value, fill: false) }
        }
    }

    private func columnHead(_ value: String, count: Int) -> some View {
        let g = r.option(value)
        return HStack(spacing: 6) {
            Text(g?.label ?? value).font(.subheadline.weight(.semibold))
            if let limit = g?.limit {
                Text("\(count) of \(limit)").font(.subheadline).foregroundStyle(count >= limit ? DPStyle.ink : DPStyle.muted).monospacedDigit()
            } else {
                Text("\(count)").font(.subheadline).foregroundStyle(DPStyle.muted).monospacedDigit()
            }
            Spacer(minLength: 0)
            if r.addLabel != nil, r.canAdd(to: value) { groupAdd(value) }
        }
        .padding(.horizontal, 4)
    }

    private func column(_ value: String, fill: Bool) -> some View {
        let its = r.items(in: value)
        return VStack(alignment: .leading, spacing: 8) {
            if !fill { columnHead(value, count: its.count) }
            ForEach(its) { it in
                DPCard(item: it, reading: r, open: onOpen, isOpen: it.id == openID, hideGroup: true)
                    .draggable(it.id)
                    .contextMenu { menu(for: it, among: its) }
            }
            if its.isEmpty {
                Color.clear.frame(height: 40)
            }
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
        // A card dropped here takes this column's value and goes to its end:
        // setAttr, then move, as on the web. A move its stage does not allow,
        // or into a full column, is refused.
        .dropDestination(for: String.self) { ids, _ in
            var moved = false
            for id in ids {
                guard let it = doc.item(id), r.canMove(it, to: value), let mv = r.moveOps(it, to: value) else { continue }
                if let v = mv.1 { doc.moveToGroup(it, field: mv.0, value: v, toEnd: true) } else { doc.setAttr(it.id, mv.0, nil) }
                moved = true
            }
            return moved
        }
    }

    // MARK: table

    /// Columns as wide as the vocabulary says a table column is, so the
    /// table is drawn only where its `needs` were met.
    private var table: some View {
        let shown = r.showFields
        let cell = CGFloat(DPVocab.tableField - 16)
        return VStack(spacing: 0) {
            HStack(spacing: 16) {
                Text(r.titleField?.label ?? "").frame(maxWidth: .infinity, alignment: .leading)
                ForEach(shown) { f in Text(f.label).frame(width: cell, alignment: .leading) }
            }
            .font(.footnote.weight(.semibold))
            .foregroundStyle(DPStyle.muted)
            .padding(.vertical, 8)
            ForEach(r.items) { it in
                Divider()
                HStack(spacing: 16) {
                    Text(it.words(r.titleField?.name ?? "title")).fontWeight(.medium).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                    ForEach(shown) { f in DPFieldValue(field: f, item: it, plain: true).lineLimit(1).frame(width: cell, alignment: .leading) }
                }
                .padding(.vertical, 9)
                .padding(.horizontal, 6)
                .background(it.id == openID ? DPStyle.accentSoft : Color.clear, in: RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
                .onTapGesture { onOpen?(it) }
                .contextMenu { menu(for: it, among: r.items) }
            }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 4)
        .dpCard()
    }

    /// A table without room for its columns: each row a card that leads with
    /// its title and two fields.
    private var stacked: some View {
        VStack(spacing: 8) {
            ForEach(r.items) { it in
                VStack(alignment: .leading, spacing: 6) {
                    Text(it.words(r.titleField?.name ?? "title")).font(.body.weight(.medium))
                    ForEach(r.showFields.prefix(2)) { f in
                        HStack(alignment: .firstTextBaseline) {
                            Text(f.label).foregroundStyle(DPStyle.muted)
                            Spacer()
                            DPFieldValue(field: f, item: it, plain: true)
                        }
                        .font(.subheadline)
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .dpCard(it.id == openID ? DPStyle.accentSoft : DPStyle.card)
                .contentShape(Rectangle())
                .onTapGesture { onOpen?(it) }
                .contextMenu { menu(for: it, among: r.items) }
            }
        }
    }

    // MARK: a record's menu: the touch twin of every drag, and its actions

    @ViewBuilder private func menu(for it: DPItem, among: [DPItem]) -> some View {
        if r.groupField != nil, r.view == "kanban-board" {
            let targets = r.groups.filter { r.canMove(it, to: $0.value) }
            if !targets.isEmpty {
                Menu("Move to") {
                    ForEach(targets) { o in
                        Button(o.label) {
                            if let mv = r.moveOps(it, to: o.value) { if let v = mv.1 { doc.moveToGroup(it, field: mv.0, value: v) } else { doc.setAttr(it.id, mv.0, nil) } }
                        }
                    }
                }
            }
        }
        ForEach(r.itemActions.filter { doc.offers($0, on: it) }) { a in
            Button(a.attrs["label"] ?? "", role: a.attrs["remove"] != nil ? .destructive : nil) { runRow(a, it) }
        }
        if r.reorderable, among.count > 1 {
            if among.first?.id != it.id { Button("Move up") { doc.shift(it, by: -1, among: among) } }
            if among.last?.id != it.id { Button("Move down") { doc.shift(it, by: 1, among: among) } }
        }
        if r.removable {
            Button("Remove", role: .destructive) { doc.remove(it) }
        }
    }
}

/// A record's action waiting on its question.
struct DPRowAsk: Identifiable {
    let action: DPNode
    let item: DPItem
    var id: String { action.id + "/" + item.id }
}

/// Rows in a list sized to its rows, so each can carry swipe actions inside
/// a page that scrolls: the list itself does not scroll, and takes the height
/// its rows need. Each row keeps its menu (hold) as well.
///
/// The height is the sum of the rows' own heights, which depend only on the
/// width, never the list's content size: a tab bar or a split view may adopt
/// a list as its scroll view and move its insets, and a size read back from
/// the list could then chase itself.
struct DPSwipeList<Row: View, Leading: View, Trailing: View, MenuItems: View>: View {
    let items: [DPItem]
    /// Where the hairline between two rows starts.
    let divider: CGFloat
    @ViewBuilder let row: (Int, DPItem) -> Row
    @ViewBuilder let leading: (DPItem) -> Leading
    @ViewBuilder let trailing: (DPItem) -> Trailing
    @ViewBuilder let menu: (DPItem) -> MenuItems
    @State private var heights: [String: CGFloat] = [:]
    /// Until a row has measured itself, a guess with room to spare, so every
    /// row is laid out and measured on the first pass.
    private static var guess: CGFloat { 72 }

    private var height: CGFloat { items.reduce(0) { $0 + (heights[$1.id] ?? Self.guess) } }

    var body: some View {
        List {
            ForEach(Array(items.enumerated()), id: \.element.id) { i, it in
                VStack(spacing: 0) {
                    if i > 0 { Divider().padding(.leading, divider) }
                    row(i, it)
                }
                .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { h in
                    if Swift.abs((heights[it.id] ?? -1) - h) > 0.5 { heights[it.id] = h }
                }
                .labelStyle(.titleAndIcon)
                .contextMenu { menu(it) }
                .swipeActions(edge: .leading, allowsFullSwipe: true) { leading(it) }
                .swipeActions(edge: .trailing, allowsFullSwipe: true) { trailing(it) }
                .listRowInsets(EdgeInsets())
                .listRowSeparator(.hidden)
                .listRowBackground(Color.clear)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .scrollDisabled(true)
        .environment(\.defaultMinListRowHeight, 1)
        .contentMargins(.vertical, 0, for: .scrollContent)
        .frame(height: max(height, 1))
    }
}

extension DPCollectionReading {
    /// Whether a group can take one more record.
    func canAdd(to value: String) -> Bool {
        guard let limit = option(value)?.limit else { return true }
        return items(in: value).count < limit
    }
}

// MARK: a row

struct DPRow: View {
    let item: DPItem
    let reading: DPCollectionReading
    let task: Bool
    let open: ((DPItem) -> Void)?
    let isOpen: Bool
    var focused: FocusState<String?>.Binding
    @Environment(DPDocument.self) private var doc

    /// A record's other fields. The group's field is the section already,
    /// except a date or datetime: the row keeps its time.
    private var meta: [DPField] {
        let g = reading.groupField
        let keepGroup = g?.type == "date" || g?.type == "datetime"
        return reading.showFields.filter { ($0.name != g?.name || keepGroup) && $0.name != reading.tickField?.name }
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if task, let tick = reading.tickField {
                Button {
                    doc.toggle(item, tick.name)
                } label: {
                    Image(systemName: item.has(tick.name) ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(item.has(tick.name) ? DPStyle.accent : DPStyle.faint)
                        .frame(width: 22)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(tick.label)
                .accessibilityValue(item.has(tick.name) ? "On" : "Off")
            } else if reading.isHighlighted(item) {
                Circle().fill(DPStyle.accent).frame(width: 8, height: 8).accessibilityLabel("Stands out")
            }
            let inline = reading.width >= 520
            Group {
                if inline {
                    HStack(alignment: .firstTextBaseline, spacing: 10) { title; Spacer(minLength: 8); metaLine }
                } else {
                    VStack(alignment: .leading, spacing: 3) { title; metaLine }
                }
            }
            if open == nil { Spacer(minLength: 0) }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, reading.rowPadding)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(isOpen ? DPStyle.accentSoft : Color.clear)
        .contentShape(Rectangle())
        .onTapGesture { open?(item) }
    }

    @ViewBuilder private var title: some View {
        let ticked = task && reading.tickField.map { item.has($0.name) } == true
        let strong = reading.isHighlighted(item)
        if let f = reading.titleField, open == nil {
            DPWordField(item: item, field: f, placeholder: f.label, focused: focused)
                .foregroundStyle(ticked ? DPStyle.muted : DPStyle.ink)
        } else if !item.words(reading.titleField?.name ?? "title").isEmpty {
            // A record with no title (a loan reads as its book) gives no blank line.
            Text(item.words(reading.titleField?.name ?? "title"))
                .fontWeight(strong ? .semibold : .medium)
                .foregroundStyle(ticked ? DPStyle.muted : DPStyle.ink)
        }
    }

    @ViewBuilder private var metaLine: some View {
        let fields = meta.filter { DPFieldValue.has($0, item) }
        if !fields.isEmpty {
            DPFlow(spacing: 8) {
                ForEach(fields) { f in DPFieldValue(field: f, item: item, labelled: ["ref", "refs", "referrers"].contains(f.type)) }
            }
            .font(.footnote)
            .foregroundStyle(DPStyle.muted)
        }
    }
}

// MARK: a card

struct DPCard: View {
    let item: DPItem
    let reading: DPCollectionReading
    let open: ((DPItem) -> Void)?
    let isOpen: Bool
    var hideGroup = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let cover = reading.coverField {
                DPCover(image: item.images[cover.name], title: item.words(reading.titleField?.name ?? "title"))
            } else if let img = item.images.values.first {
                DPPicture(src: img.src, alt: img.alt).frame(maxHeight: 140)
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                if reading.isHighlighted(item) { Circle().fill(DPStyle.accent).frame(width: 7, height: 7) }
                Text(item.words(reading.titleField?.name ?? "title"))
                    .font(.body.weight(.medium))
                    .foregroundStyle(DPStyle.ink)
                    .multilineTextAlignment(.leading)
            }
            let notes = reading.node.fields.first { $0.type == "long-text" && !$0.isTitle }
            if let notes, !item.words(notes.name).isEmpty, reading.density != "compact" {
                DPWords.text(item, notes.name, base: reading.doc?.base).font(.footnote).foregroundStyle(DPStyle.muted).lineLimit(2)
            }
            let fields = reading.showFields.filter { !(hideGroup && $0.name == reading.groupField?.name) && DPFieldValue.has($0, item) }
            if !fields.isEmpty {
                DPFlow(spacing: 8) { ForEach(fields) { f in DPFieldValue(field: f, item: item) } }
                    .font(.footnote)
                    .foregroundStyle(DPStyle.muted)
            }
        }
        .padding(reading.density == "compact" ? 9 : 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpCard(isOpen ? DPStyle.accentSoft : DPStyle.card)
        .contentShape(Rectangle())
        .onTapGesture { open?(item) }
    }
}

/// A card's cover: its picture, or a quiet tile where it has none yet.
struct DPCover: View {
    let image: DPImage?
    let title: String
    var height: CGFloat = 120
    @Environment(DPDocument.self) private var doc: DPDocument?

    var body: some View {
        Group {
            if let image, !image.src.isEmpty, let url = doc?.resolve(image.src) ?? URL(string: image.src) {
                DPPictureImage(url: url) { img in img.resizable().scaledToFill() } placeholder: { placeholder }
            } else {
                placeholder
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .accessibilityLabel(image?.alt ?? "")
    }

    private var placeholder: some View {
        ZStack {
            DPStyle.paper3
            Image(systemName: "photo").font(.title2).foregroundStyle(DPStyle.faint)
        }
    }
}

// MARK: a value, drawn by its type

struct DPFieldValue: View {
    let field: DPField
    let item: DPItem
    /// In a table cell or a stacked row: words without chips.
    var plain = false
    /// In a row's meta, a ref says what it is before its chips ("Paid by Ada").
    var labelled = false
    @Environment(DPDocument.self) private var doc

    static func has(_ f: DPField, _ it: DPItem) -> Bool {
        if f.isCalc || f.isReferrers { return true }
        if f.type == "records" { return !(it.sub[f.name]?.items.isEmpty ?? true) }
        return f.isWords ? !it.words(f.name).isEmpty : (f.type == "image" ? it.images[f.name] != nil : it.attrs[f.name] != nil)
    }

    private func chip(_ s: String) -> some View {
        Text(s).padding(.horizontal, 7).padding(.vertical, 2).background(DPStyle.paper3, in: Capsule())
    }

    private var reading: DPCollectionReading? {
        doc.collection(of: item).map { DPCollectionReading(node: $0, width: 0, doc: doc) }
    }

    var body: some View {
        let v = item.attrs[field.name]
        if field.isCalc {
            Text(DPDerive.format(doc.calcValue(item, field), field.type == "money" ? "money" : (field.attrs["format"] ?? "number"), currency: field.attrs["currency"] ?? "USD"))
                .monospacedDigit()
        } else {
            switch field.type {
            case "choice":
                let label = field.option(v)?.label ?? v ?? ""
                if plain { Text(label) } else { chip(label) }
            case "person":
                HStack(spacing: 5) {
                    Text(DPDerive.initials(v ?? ""))
                        .font(.system(size: 9, weight: .semibold))
                        .frame(width: 18, height: 18)
                        .background(DPStyle.paper3, in: Circle())
                    Text(v ?? "")
                }
            case "date": Text(DPDerive.shortDate(v)).monospacedDigit()
            case "datetime":
                Text(field.attrs["format"] == "ago" ? DPDerive.ago(v ?? "") : DPFieldValue.dateTime(v ?? "")).monospacedDigit()
            case "time": Text(v ?? "").monospacedDigit()
            case "number", "range": Text(v ?? "").monospacedDigit()
            case "rating": DPStars(value: Int(Double(v ?? "") ?? 0), max: Int(field.attrs["max"] ?? "") ?? 5)
            case "money": Text(DPDerive.format(v.flatMap { Double($0) }, "money", currency: field.attrs["currency"] ?? "USD")).monospacedDigit()
            case "toggle":
                // Not a Label: a list row lends a Label its own style and size.
                if v != nil {
                    HStack(spacing: 3) { Image(systemName: "checkmark").imageScale(.small); Text(field.label) }
                } else if plain { Text("–") }
            case "url": Text(URL(string: v ?? "")?.host() ?? v ?? "").underline()
            case "email": Text(v ?? "").underline()
            case "color":
                HStack(spacing: 5) {
                    Circle().fill(Color(dpHex: v ?? "")).frame(width: 12, height: 12).overlay(Circle().strokeBorder(DPStyle.line))
                    Text(v ?? "").monospaced()
                }
            case "tags":
                let labels = DPField.list(v).map { t in field.option(t)?.label ?? t }
                if plain { Text(labels.joined(separator: ", ")) } else { HStack(spacing: 4) { ForEach(labels, id: \.self) { chip($0) } } }
            case "dates": Text("\(DPField.list(v).count) days")
            case "ref":
                HStack(spacing: 4) {
                    if labelled { Text(field.label).foregroundStyle(DPStyle.faint) }
                    Text(reading?.refTitle(field, v ?? "") ?? v ?? "")
                }
            case "month": Text(DPFieldValue.month(v ?? "")).monospacedDigit()
            case "referrers":
                let titles = doc.referrers(item, field).map { DPFieldValue.referrerTitle($0, doc: doc) }
                if plain { Text(titles.isEmpty ? "–" : titles.joined(separator: ", ")) } else {
                    HStack(spacing: 4) {
                        if labelled { Text(field.label).foregroundStyle(DPStyle.faint) }
                        DPFlow(spacing: 4) { ForEach(Array(titles.enumerated()), id: \.offset) { chip($0.element) } }
                    }
                }
            case "refs":
                let titles = DPField.list(v).map { reading?.refTitle(field, $0) ?? $0 }
                if plain { Text(titles.joined(separator: ", ")) } else {
                    HStack(spacing: 4) {
                        if labelled { Text(field.label).foregroundStyle(DPStyle.faint) }
                        DPFlow(spacing: 4) { ForEach(titles, id: \.self) { chip($0) } }
                    }
                }
            case "records":
                let n = item.sub[field.name]?.items.count ?? 0
                Text("\(field.label) \(n)")
            case "image": if let i = item.images[field.name] { DPPicture(src: i.src, alt: i.alt).frame(maxHeight: 40) }
            default: DPWords.text(item, field.name, base: doc.base).lineLimit(plain ? 2 : 1)
            }
        }
    }

    /// "Dec 2026": a month as the web writes it.
    static func month(_ ym: String) -> String {
        let p = ym.split(separator: "-").compactMap { Int($0) }
        guard p.count >= 2, (1...12).contains(p[1]) else { return ym }
        let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        return "\(names[p[1] - 1]) \(p[0])"
    }

    /// A referring record as a chip: its title, else its first shown field,
    /// so a loan reads as its book.
    static func referrerTitle(_ r: DPItem, doc: DPDocument) -> String {
        guard let c = doc.collection(of: r) else { return r.id }
        let t = r.words(c.titleField?.name ?? "title")
        if !t.isEmpty { return t }
        let reading = DPCollectionReading(node: c, width: 0, doc: doc)
        if let f = reading.showFields.first ?? c.fields.first(where: { $0.type == "ref" }) {
            if f.type == "ref", let v = r.attrs[f.name] { return reading.refTitle(f, v) }
            return r.attrs[f.name] ?? r.words(f.name)
        }
        return r.id
    }

    /// "Dec 5, 09:12": a datetime as the web writes it without format="ago".
    static func dateTime(_ iso: String) -> String {
        let d = DPDerive.shortDate(String(iso.prefix(10)))
        return iso.count > 11 ? "\(d), \(iso.dropFirst(11).prefix(5))" : d
    }
}

/// Stars for a rating: filled up to the value.
struct DPStars: View {
    let value: Int
    let max: Int
    var body: some View {
        HStack(spacing: 1) {
            ForEach(0..<Swift.max(max, 1), id: \.self) { i in
                Image(systemName: i < value ? "star.fill" : "star").font(.caption2)
            }
        }
        .accessibilityLabel("\(value) of \(max)")
    }
}

extension Color {
    /// `#7fa8c9` as a colour; a value that is not one draws as the line colour.
    init(dpHex: String) {
        let h = dpHex.hasPrefix("#") ? String(dpHex.dropFirst()) : dpHex
        if h.count == 6, let n = UInt32(h, radix: 16) {
            self.init(red: Double((n >> 16) & 0xFF) / 255, green: Double((n >> 8) & 0xFF) / 255, blue: Double(n & 0xFF) / 255)
        } else {
            self = DPStyle.line
        }
    }
}

// MARK: words a person types

/// A record's words as a field. It files setText when the person leaves the
/// field or presses return, never on each key. A collection hands in its own
/// focus, so the record it just added comes up ready to type in.
struct DPWordField: View {
    let item: DPItem
    let field: DPField
    var placeholder = ""
    var focused: FocusState<String?>.Binding? = nil
    var big = false
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    /// Words with markup are drawn with it until the person presses them to type.
    @State private var editing = false
    @FocusState private var own: String?

    private var focus: FocusState<String?>.Binding { focused ?? $own }
    private var key: String { field.isTitle ? item.id : item.id + "/" + field.name }
    private var isFocused: Bool { focus.wrappedValue == key }
    private var font: Font { big ? .title3.weight(.semibold) : (field.isTitle ? .body.weight(.medium) : .body) }

    var body: some View {
        if let html = item.markup(field.name), !editing, !isFocused {
            // Bold, italics, links and code, as the file has them. Typing them
            // as plain words keeps the markup of what is not changed (setInner).
            Text(DPInline.attributed(DPInline.runs(html), base: doc.base))
                .font(font)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
                .onTapGesture {
                    editing = true
                    DispatchQueue.main.async { focus.wrappedValue = key }
                }
                .accessibilityAddTraits(.isButton)
                .accessibilityHint("Double-tap to edit")
        } else {
            Group {
                if field.type == "long-text" {
                    TextField(placeholder, text: $draft, axis: .vertical).lineLimit(2...8)
                } else {
                    TextField(placeholder, text: $draft)
                }
            }
            .font(font)
            .focused(focus, equals: key)
            .onAppear { draft = item.words(field.name) }
            .onChange(of: item.words(field.name)) { _, now in if !isFocused { draft = now } }
            .onChange(of: isFocused) { _, now in if !now { commit(); editing = false } }
            .onChange(of: doc.refusals) { _, _ in if !isFocused { draft = item.words(field.name) } }
            .onSubmit(commit)
            #if os(iOS)
            .submitLabel(.done)
            #endif
        }
    }

    private func commit() { doc.setWords(item, field, draft) }
}

/// A record's words, with their bold, italics, links and code when they hold any.
enum DPWords {
    static func text(_ item: DPItem, _ field: String, base: URL?) -> Text {
        if let html = item.markup(field) { return Text(DPInline.attributed(DPInline.runs(html), base: base)) }
        return Text(verbatim: item.words(field))
    }
}

// MARK: open dimensions and filters

/// A menu for each dimension the file leaves open. A choice files setAttr on
/// the pattern (or its lens); that is a design decision kept in the file, not
/// a look. group-by and sort-by offer field names, by their labels.
struct DPChooseMenus: View {
    let node: DPNode
    let pattern: String
    let choices: [DPChoice]
    var targetID: String? = nil
    var current: [String: String]? = nil
    @Environment(DPDocument.self) private var doc

    private func name(_ dim: String, _ v: String) -> String {
        if dim == "group-by" || dim == "sort-by" {
            let f = v.split(separator: ":").first.map(String.init) ?? v
            return node.field(named: f)?.label ?? f
        }
        return DPVocab.name(pattern, dim, v)
    }

    private func title(_ dim: String) -> String {
        switch dim {
        case "group-by": return "Group by"
        case "sort-by": return "Sort by"
        default: return dim.replacingOccurrences(of: "-", with: " ").capitalized
        }
    }

    var body: some View {
        ForEach(choices) { c in
            let now = (current ?? node.attrs)[c.dim] ?? DPVocab.defaultValue(pattern, c.dim)
            Menu {
                Picker(title(c.dim), selection: Binding(get: { now }, set: { doc.setAttr(targetID ?? node.id, c.dim, $0) })) {
                    ForEach(c.values, id: \.self) { v in Text(name(c.dim, v)).tag(v) }
                }
                .pickerStyle(.inline)
            } label: {
                HStack(spacing: 4) {
                    if c.dim == "sort-by" || c.dim == "group-by" { Text(title(c.dim)).foregroundStyle(DPStyle.muted) }
                    Text(name(c.dim, now)).lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down").font(.caption2)
                }
                .foregroundStyle(DPStyle.ink)
                .fixedSize()
            }
            .accessibilityLabel("\(title(c.dim)): \(name(c.dim, now))")
        }
    }
}

/// A filter a person chooses: All, or one value of a field. What they chose is
/// a look on the collection (`filtered`), shared by every view of its records.
struct DPFilterMenu: View {
    let node: DPNode
    let field: DPField
    let reading: DPCollectionReading
    @Environment(DPDocument.self) private var doc

    private var values: [DPOption] {
        if !field.options.isEmpty { return field.options }
        if field.type == "toggle" { return [DPOption(id: "on", value: "on", label: field.label), DPOption(id: "off", value: "off", label: "Not \(field.label.lowercased())")] }
        if field.type == "ref" || field.type == "refs", let t = reading.target(of: field) {
            return t.items.map { DPOption(id: $0.id, value: $0.refKey, label: $0.words(t.titleField?.name ?? "title")) }
        }
        var seen: [String] = []
        for it in node.items { for v in (field.type == "tags" ? DPField.list(it.attrs[field.name]) : [it.attrs[field.name] ?? it.words(field.name)]) where !v.isEmpty && !seen.contains(v) { seen.append(v) } }
        return seen.map { DPOption(id: $0, value: $0, label: $0) }
    }

    private var chosen: String { reading.filtered.first { $0.0 == field.name }?.1 ?? "" }

    private func set(_ v: String) { doc.setFilter(node, field.name, v) }

    var body: some View {
        Menu {
            Picker(field.label, selection: Binding(get: { chosen }, set: set)) {
                Text("Any \(field.label.lowercased())").tag("")
                ForEach(values) { o in Text(o.label).tag(o.value) }
            }
            .pickerStyle(.inline)
        } label: {
            HStack(spacing: 4) {
                Text(field.label).foregroundStyle(DPStyle.muted)
                Text(values.first { $0.value == chosen }?.label ?? "Any \(field.label.lowercased())").lineLimit(1)
                Image(systemName: "chevron.up.chevron.down").font(.caption2)
            }
            .foregroundStyle(DPStyle.ink)
            .fixedSize()
        }
        .accessibilityLabel("Filter \(field.label)")
    }
}

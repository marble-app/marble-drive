import SwiftUI

// A collection: its records, shown as the pattern its `view` names, in the
// drawn form its own width allows. Switching the view is one setAttr; the
// records do not move.

/// What a collection's attributes say, read once per draw.
struct DPCollectionReading {
    let node: DPNode
    let width: CGFloat

    /// A dimension's value: the file's, unless `compact` overrides it in a compact room.
    func value(_ dim: String) -> String {
        if width > 0, Double(width) < DPVocab.compactBelow, let v = DPOverrides.parse(node.attrs["compact"])[dim] { return v }
        return node.attrs[dim] ?? DPVocab.defaultValue("collection", dim)
    }

    var view: String { value("view") }
    var density: String { value("density") }
    var groupField: DPField? { node.attrs["group-by"].flatMap { node.field(named: $0) } }
    var tickField: DPField? { node.fields.first { $0.type == "toggle" } }
    var titleField: DPField? { node.titleField }
    var showFields: [DPField] { node.names("show").compactMap { node.field(named: $0) } }
    var addLabel: String? { node.attrs["add"] }
    var removable: Bool { node.attrs["removable"] != nil }
    var reorderable: Bool { node.attrs["sort-by"] == nil && (node.attrs["reorder"] ?? "manual") == "manual" }

    /// The groups, in the order the schema lists them: a choice's options, or
    /// the people named, in the order they first appear.
    var groups: [DPOption] {
        guard let g = groupField else { return [] }
        if g.type == "choice" { return g.options }
        var seen: [String] = []
        for it in node.items { if let v = it.attrs[g.name], !seen.contains(v) { seen.append(v) } }
        return seen.map { DPOption(id: "\(g.name)=\($0)", value: $0, label: $0) }
    }

    /// The group a record is in. A record with no value sits in the first.
    func group(of item: DPItem) -> String? {
        guard let g = groupField else { return nil }
        return item.attrs[g.name] ?? groups.first?.value
    }

    var items: [DPItem] {
        let all = node.items
        guard let sortBy = node.attrs["sort-by"], !sortBy.isEmpty else { return all }
        let parts = sortBy.split(separator: ":").map(String.init)
        let name = parts[0]
        let desc = parts.count > 1 && parts[1] == "desc"
        let field = node.field(named: name)
        let numeric = ["number", "money"].contains(field?.type ?? "")
        func key(_ it: DPItem) -> String { it.attrs[name] ?? it.words(name) }
        return all.enumerated().sorted { a, b in
            let ka = key(a.element), kb = key(b.element)
            if ka == kb { return a.offset < b.offset }
            let less: Bool = numeric ? (Double(ka) ?? 0) < (Double(kb) ?? 0) : ka.localizedStandardCompare(kb) == .orderedAscending
            return desc ? !less : less
        }.map { $0.element }
    }

    func items(in group: String) -> [DPItem] { items.filter { self.group(of: $0) == group } }

    /// The drawn form: the view's first fit that this width meets.
    var drawn: String {
        DPVocab.fitFor("collection", "view", view, width: Double(width), groups: groups.count, columns: showFields.count)
    }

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

    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0
    /// The column a paged board shows. Where someone is looking, so it is the page's.
    @State private var page: String?
    @FocusState private var focused: String?

    private var r: DPCollectionReading { DPCollectionReading(node: node, width: width) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            header
            if node.items.isEmpty {
                if let empty = node.attrs["empty"] {
                    Text(empty).foregroundStyle(DPStyle.muted).frame(maxWidth: .infinity).padding(.vertical, 24)
                }
            } else {
                content
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
        .animation(.easeInOut(duration: 0.15), value: r.drawn)
    }

    /// The pattern's own controls: its open dimensions and its add button on
    /// one row that never wraps, and a paged board's column switcher on a row
    /// of its own under them.
    @ViewBuilder private var header: some View {
        let choices = DPOverrides.choices(node.attrs["choose"], pattern: "collection")
        if !choices.isEmpty || r.addLabel != nil || r.drawn == "paged" {
            VStack(alignment: .leading, spacing: 10) {
                if !choices.isEmpty || r.addLabel != nil {
                    HStack(spacing: 14) {
                        Spacer(minLength: 0)
                        DPChooseMenus(node: node, pattern: "collection", choices: choices)
                        if let add = r.addLabel {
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
                    }
                }
                if r.drawn == "paged" { pagePicker }
            }
            .font(.subheadline)
        }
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
        default: rows(task: false)
        }
    }

    // MARK: list and checklist

    @ViewBuilder private func rows(task: Bool) -> some View {
        if r.groupField != nil {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(r.groups) { g in
                    let its = r.items(in: g.value)
                    if !its.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(g.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                            rowStack(its, task: task)
                        }
                    }
                }
            }
        } else {
            rowStack(r.items, task: task)
        }
    }

    private func rowStack(_ its: [DPItem], task: Bool) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(its.enumerated()), id: \.element.id) { i, it in
                if i > 0 { Divider().padding(.leading, task ? 46 : 14) }
                VStack(spacing: 0) {
                    DPRow(item: it, reading: r, task: task, open: onOpen, isOpen: it.id == openID, focused: $focused)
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

    private func column(_ value: String, fill: Bool) -> some View {
        let g = r.groups.first { $0.value == value }
        let its = r.items(in: value)
        return VStack(alignment: .leading, spacing: 8) {
            if !fill {
                HStack(spacing: 6) {
                    Text(g?.label ?? value).font(.subheadline.weight(.semibold))
                    Text("\(its.count)").font(.subheadline).foregroundStyle(DPStyle.muted).monospacedDigit()
                }
                .padding(.horizontal, 4)
            }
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
        // setAttr, then move, as on the web.
        .dropDestination(for: String.self) { ids, _ in
            guard let field = r.groupField else { return false }
            for id in ids { if let it = doc.item(id) { doc.moveToGroup(it, field: field.name, value: value, toEnd: true) } }
            return true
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

    // MARK: a record's menu: the touch twin of every drag

    @ViewBuilder private func menu(for it: DPItem, among: [DPItem]) -> some View {
        if let g = r.groupField, r.view == "kanban-board" {
            Menu("Move to") {
                ForEach(r.groups.filter { $0.value != r.group(of: it) }) { o in
                    Button(o.label) { doc.moveToGroup(it, field: g.name, value: o.value) }
                }
            }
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

// MARK: a row

struct DPRow: View {
    let item: DPItem
    let reading: DPCollectionReading
    let task: Bool
    let open: ((DPItem) -> Void)?
    let isOpen: Bool
    var focused: FocusState<String?>.Binding
    @Environment(DPDocument.self) private var doc

    private var meta: [DPField] {
        reading.showFields.filter { $0.name != reading.groupField?.name && $0.name != reading.tickField?.name }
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
        if let f = reading.titleField, open == nil {
            DPWordField(item: item, field: f, placeholder: f.label, focused: focused)
                .foregroundStyle(ticked ? DPStyle.muted : DPStyle.ink)
        } else {
            Text(item.words(reading.titleField?.name ?? "title"))
                .fontWeight(.medium)
                .foregroundStyle(ticked ? DPStyle.muted : DPStyle.ink)
        }
    }

    @ViewBuilder private var metaLine: some View {
        let fields = meta.filter { DPFieldValue.has($0, item) }
        if !fields.isEmpty {
            DPFlow(spacing: 8) {
                ForEach(fields) { f in DPFieldValue(field: f, item: item) }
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
            if let img = item.images.values.first {
                DPPicture(src: img.src, alt: img.alt).frame(maxHeight: 140)
            }
            Text(item.words(reading.titleField?.name ?? "title"))
                .font(.body.weight(.medium))
                .foregroundStyle(DPStyle.ink)
                .multilineTextAlignment(.leading)
            let notes = reading.node.fields.first { $0.type == "long-text" && !$0.isTitle }
            if let notes, !item.words(notes.name).isEmpty, reading.density != "compact" {
                Text(item.words(notes.name)).font(.footnote).foregroundStyle(DPStyle.muted).lineLimit(2)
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

// MARK: a value, drawn by its type

struct DPFieldValue: View {
    let field: DPField
    let item: DPItem
    /// In a table cell or a stacked row: words without chips.
    var plain = false

    static func has(_ f: DPField, _ it: DPItem) -> Bool {
        f.isWords ? !it.words(f.name).isEmpty : (f.type == "image" ? it.images[f.name] != nil : it.attrs[f.name] != nil)
    }

    var body: some View {
        let v = item.attrs[field.name]
        switch field.type {
        case "choice":
            let label = field.option(v)?.label ?? v ?? ""
            if plain { Text(label) } else {
                Text(label).padding(.horizontal, 7).padding(.vertical, 2).background(DPStyle.paper3, in: Capsule())
            }
        case "person":
            HStack(spacing: 5) {
                Text(DPDerive.initials(v ?? ""))
                    .font(.system(size: 9, weight: .semibold))
                    .frame(width: 18, height: 18)
                    .background(DPStyle.paper3, in: Circle())
                Text(v ?? "")
            }
        case "date": Text(DPDerive.shortDate(v)).monospacedDigit()
        case "number": Text(v ?? "").monospacedDigit()
        case "money": Text(DPDerive.format(v.flatMap { Double($0) }, "money", currency: field.attrs["currency"] ?? "USD")).monospacedDigit()
        case "toggle":
            if v != nil { Label(field.label, systemImage: "checkmark") } else if plain { Text("–") }
        case "url": Text(URL(string: v ?? "")?.host() ?? v ?? "").underline()
        case "image": if let i = item.images[field.name] { DPPicture(src: i.src, alt: i.alt).frame(maxHeight: 40) }
        default: Text(item.words(field.name)).lineLimit(plain ? 2 : 1)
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
    @FocusState private var own: String?

    private var focus: FocusState<String?>.Binding { focused ?? $own }
    private var key: String { field.isTitle ? item.id : item.id + "/" + field.name }
    private var isFocused: Bool { focus.wrappedValue == key }

    var body: some View {
        Group {
            if field.type == "long-text" {
                TextField(placeholder, text: $draft, axis: .vertical).lineLimit(2...8)
            } else {
                TextField(placeholder, text: $draft)
            }
        }
        .font(big ? .title3.weight(.semibold) : (field.isTitle ? .body.weight(.medium) : .body))
        .focused(focus, equals: key)
        .onAppear { draft = item.words(field.name) }
        .onChange(of: item.words(field.name)) { _, now in if !isFocused { draft = now } }
        .onChange(of: isFocused) { _, now in if !now { commit() } }
        .onSubmit(commit)
        #if os(iOS)
        .submitLabel(.done)
        #endif
    }

    private func commit() { doc.setWords(item, field, draft) }
}

// MARK: open dimensions

/// A menu for each dimension the file leaves open. A choice files setAttr on
/// the pattern; that is a design decision kept in the file, not a look.
struct DPChooseMenus: View {
    let node: DPNode
    let pattern: String
    let choices: [DPChoice]
    @Environment(DPDocument.self) private var doc

    var body: some View {
        ForEach(choices) { c in
            let current = node.attrs[c.dim] ?? DPVocab.defaultValue(pattern, c.dim)
            Menu {
                Picker(c.dim.replacingOccurrences(of: "-", with: " ").capitalized, selection: Binding(get: { current }, set: { doc.setAttr(node.id, c.dim, $0) })) {
                    ForEach(c.values, id: \.self) { v in Text(DPVocab.name(pattern, c.dim, v)).tag(v) }
                }
                .pickerStyle(.inline)
            } label: {
                HStack(spacing: 4) {
                    Text(DPVocab.name(pattern, c.dim, current)).lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down").font(.caption2)
                }
                .foregroundStyle(DPStyle.ink)
                .fixedSize()
            }
            .accessibilityLabel("\(c.dim.replacingOccurrences(of: "-", with: " ").capitalized): \(DPVocab.name(pattern, c.dim, current))")
        }
    }
}

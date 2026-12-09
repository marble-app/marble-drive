import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// MARK: overview and detail

/// An overview and the open record's detail. Side by side needs the
/// overview's own first form plus a 360 point detail; under that the detail
/// opens over the overview as a dialog, and under 600 points it pushes. The
/// open record is `open` on the pattern, filed as a look.
struct DPOverviewDetailView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0

    /// The overview: a collection, or a dp-view over records that live elsewhere.
    private var collection: DPNode? {
        if let c = node.children.first(where: { $0.kind == "collection" }) { return c }
        if let v = node.children.first(where: { $0.kind == "view" }) { return doc.lens(v) }
        return nil
    }
    private var detailFields: [String] { node.children.first { $0.kind == "detail" }?.names("fields") ?? [] }
    private var openItem: DPItem? { node.attrs["open"].flatMap { id in collection?.items.first { $0.id == id } } }

    private var openIn: String {
        if width > 0, Double(width) < DPVocab.compactBelow, let v = DPOverrides.parse(node.attrs["compact"])["open-in"] { return v }
        return node.attrs["open-in"] ?? DPVocab.defaultValue("overview-detail", "open-in")
    }

    private var drawn: String {
        guard let c = collection else { return "push" }
        let r = DPCollectionReading(node: c, width: width, doc: doc)
        let overview = DPVocab.firstNeed("collection", "view", c.attrs["view"] ?? "list", groups: r.groups.count, columns: r.showFields.count, days: Int(c.attrs["days"] ?? "") ?? 14)
        return DPVocab.fitFor("overview-detail", "open-in", openIn, width: Double(width), overview: overview)
    }

    private func open(_ it: DPItem) { doc.setAttr(node.id, "open", it.id, look: true) }
    private func close() { doc.setAttr(node.id, "open", nil, look: true) }

    var body: some View {
        Group {
            if let c = collection {
                switch drawn {
                case "side-by-side":
                    HStack(alignment: .top, spacing: 16) {
                        DPCollectionView(node: c, onOpen: open, openID: openItem?.id)
                            .dpTourTarget(c.attrs["id"])
                            .frame(maxWidth: .infinity)
                        pane(c).frame(width: 360)
                    }
                case "in-place":
                    DPCollectionView(node: c, onOpen: { it in openItem?.id == it.id ? close() : open(it) }, openID: openItem?.id,
                                     inPlaceDetail: { it in AnyView(DPDetailForm(collection: c, item: it, fields: detailFields)) })
                        .dpTourTarget(c.attrs["id"])
                default:
                    DPCollectionView(node: c, onOpen: open, openID: openItem?.id)
                        .dpTourTarget(c.attrs["id"])
                        .navigationDestination(isPresented: Binding(get: { drawn == "push" && openItem != nil }, set: { if !$0 { close() } })) {
                            if let it = openItem {
                                ScrollView {
                                    DPDetailForm(collection: c, item: it, fields: detailFields).padding(16)
                                }
                                .background(DPStyle.paper)
                                // The title is the first field, typed in place; the bar does not repeat it.
                                .navigationTitle("")
                                #if os(iOS)
                                .navigationBarTitleDisplayMode(.inline)
                                #endif
                            }
                        }
                        .sheet(item: Binding(get: { drawn == "dialog" || drawn == "sheet" ? openItem : nil }, set: { if $0 == nil { close() } })) { it in
                            NavigationStack {
                                ScrollView { DPDetailForm(collection: c, item: it, fields: detailFields).padding(16) }
                                    .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { close() } } }
                            }
                            // The page under the sheet cannot show an alert while it is up.
                            .dpRefusals(doc)
                            .presentationDetents(drawn == "sheet" ? [.medium, .large] : [.large])
                        }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
        .environment(\.dpOpen, open)
    }

    @ViewBuilder private func pane(_ c: DPNode) -> some View {
        paneBody(c).dpTourTarget(node.children.first { $0.kind == "detail" }?.attrs["id"])
    }

    @ViewBuilder private func paneBody(_ c: DPNode) -> some View {
        if let it = openItem {
            DPDetailForm(collection: c, item: it, fields: detailFields)
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .dpCard()
        } else {
            Text("Open a \((c.titleField?.label ?? "record").lowercased()) to see it here.")
                .foregroundStyle(DPStyle.muted)
                .frame(maxWidth: .infinity, minHeight: 160)
                .dpCard(DPStyle.paper2)
        }
    }
}

/// The open record's fields, each one an editor that files its own op. A
/// field with `when` shows only while it holds for this record; a records
/// field is the record's own nested collection; a calc is read, not edited.
struct DPDetailForm: View {
    let collection: DPNode
    let item: DPItem
    let fields: [String]
    @Environment(DPDocument.self) private var doc
    @State private var confirming: DPNode?

    private var shown: [DPField] {
        let all = fields.isEmpty ? collection.fields : fields.compactMap { collection.field(named: $0) }
        return all.filter { doc.holds($0.attrs["when"], for: item) }
    }
    private var actions: [DPNode] { collection.actions.filter { $0.attrs["for"] == "item" && doc.offers($0, on: item) } }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if collection.attrs["parent-by"] != nil { DPBreadcrumbs(collection: collection, item: item) }
            // 2.3: the collection's picture heads the open record.
            if let pic = doc.picture(of: collection) {
                DPPictureView(picture: pic, scope: doc.scope(of: item)).frame(maxWidth: .infinity, maxHeight: 200)
            }
            ForEach(shown) { f in
                if f.isTitle, f.isCalc || collection.attrs["derive"] != nil {
                    Text(DPExpr.display(doc.fieldValue(item, f)) ?? "").font(.title3.weight(.semibold))
                } else if f.isTitle {
                    DPWordField(item: item, field: f, placeholder: f.label, big: true)
                } else if f.type == "toggle" && !f.isCalc {
                    DPRecordEditor(field: f, item: item)
                } else if f.type == "records", let sub = item.sub[f.name] {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(f.label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted)
                        DPCollectionView(node: sub)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 4) {
                            Text(f.label).font(.footnote).foregroundStyle(DPStyle.muted)
                            if let h = f.attrs["help"] { DPHelpButton(words: h).font(.footnote) }
                        }
                        DPRecordEditor(field: f, item: item)
                    }
                }
            }
            if !actions.isEmpty {
                HStack(spacing: 10) {
                    ForEach(actions) { a in
                        Button(a.attrs["label"] ?? "", role: a.attrs["remove"] != nil ? .destructive : nil) {
                            if a.attrs["confirm"] != nil { confirming = a } else { doc.run(a, on: item) }
                        }
                        .buttonStyle(.bordered)
                        .tint(DPStyle.ink)
                        .modifier(DPKey(key: a.attrs["shortcut"]))
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .confirmationDialog(confirming?.attrs["confirm"] ?? "", isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } }), titleVisibility: .visible) {
            if let a = confirming { Button(a.attrs["label"] ?? "", role: .destructive) { doc.run(a, on: item); confirming = nil } }
        }
    }
}

/// One field of a record, as the control its type calls for.
struct DPRecordEditor: View {
    let field: DPField
    let item: DPItem
    @Environment(DPDocument.self) private var doc

    private var reading: DPCollectionReading? { doc.collection(of: item).map { DPCollectionReading(node: $0, width: 0, doc: doc) } }
    private func set(_ v: String?) { doc.setAttr(item.id, field.name, v) }

    /// A choice offers what its current option may move to (`to`), and no
    /// option already at its limit.
    private var choiceField: DPField {
        // Its `to`, its limits, and (2.3) each option's `when` on this record.
        DPField(id: field.id, name: field.name, type: field.type, label: field.label, role: field.role, attrs: field.attrs, options: doc.offeredOptions(field, for: item))
    }

    var body: some View {
        if field.isCalc || item.isDerived {
            DPFieldValue(field: field, item: item, plain: true).font(.body.weight(.medium))
        } else if field.stages {
            DPStagesEditor(field: field, item: item)
        } else if field.gauge != nil, field.type != "range" {
            HStack(spacing: 10) {
                DPFieldGauge(field: field, item: item, large: true)
                DPScalarField(id: item.id, name: field.name, value: item.attrs[field.name], type: field.type, placeholder: field.attrs["placeholder"] ?? field.label).frame(maxWidth: 120)
            }
        } else {
            switch field.type {
            case "text" where field.attrs["suggest"] != nil:
                // 2.3: values offered as the person types.
                DPSuggestField(key: item.id + "/" + field.name, value: item.words(field.name), spec: field.attrs["suggest"] ?? "", placeholder: field.label) { doc.setWords(item, field, $0) }
            case "text", "long-text":
                DPWordField(item: item, field: field, placeholder: field.label)
                    .padding(8)
                    .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            case "choice":
                DPChoicePicker(field: choiceField, value: item.attrs[field.name] ?? field.options.first?.value ?? "") { set($0) }
            case "toggle":
                Toggle(field.label, isOn: Binding(get: { item.has(field.name) }, set: { doc.setToggle(item, field.name, on: $0) }))
            case "date":
                DPDateEditor(value: item.attrs[field.name]) { set($0) }
            case "datetime", "time":
                DPTimeEditor(value: item.attrs[field.name], withDate: field.type == "datetime") { set($0) }
            case "month":
                DPMonthEditor(value: item.attrs[field.name]) { set($0) }
            case "referrers":
                DPFieldValue(field: field, item: item)
            case "color":
                DPColorEditor(value: item.attrs[field.name]) { set($0) }
            case "range":
                DPRangeEditor(value: item.attrs[field.name], attrs: field.attrs) { set($0) }
            case "rating":
                DPRatingEditor(value: item.attrs[field.name], max: Int(field.attrs["max"] ?? "") ?? 5) { set($0) }
            case "tags":
                DPTagsEditor(field: field, value: item.attrs[field.name]) { v, on in doc.setListValue(item, field.name, v, on: on) }
            case "ref":
                if let r = reading, let t = r.target(of: field) {
                    DPRefPicker(field: field, target: t, value: item.attrs[field.name]) { set($0) }
                }
            case "refs":
                if let r = reading, let t = r.target(of: field) {
                    DPRefsEditor(field: field, target: t, value: item.attrs[field.name], reading: r) { v, on in doc.setListValue(item, field.name, v, on: on) }
                }
            case "dates":
                let today = DPExpr.isoOf(DPExpr.todayDay())
                let has = DPField.list(item.attrs[field.name]).contains(today)
                HStack {
                    Text("\(DPField.list(item.attrs[field.name]).count) days").foregroundStyle(DPStyle.muted)
                    Spacer()
                    Button(has ? "Done today" : "Tick today") { doc.toggleDate(item, field.name, today) }.buttonStyle(.bordered).tint(DPStyle.ink)
                }
            case "image":
                if let i = item.images[field.name] { DPPicture(src: i.src, alt: i.alt) }
            // 2.3
            case "place": DPPlaceEditor(item: item, field: field)
            case "code": DPCodeEditor(item: item, field: field)
            case "file", "audio", "video": DPMediaEditor(field: field, item: item)
            case "reactions": DPReactionChips(field: field, item: item)
            case "anchor": DPAnchorChip(id: item.attrs[field.name])
            default:
                DPScalarField(id: item.id, name: field.name, value: item.attrs[field.name], type: field.type, placeholder: field.attrs["placeholder"] ?? field.label)
            }
        }
    }
}

/// A date and time (or a time alone) as the file writes it: YYYY-MM-DDTHH:MM, HH:MM.
struct DPTimeEditor: View {
    let value: String?
    let withDate: Bool
    let set: (String?) -> Void

    private static func formatter(_ withDate: Bool) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = withDate ? "yyyy-MM-dd'T'HH:mm" : "HH:mm"
        return f
    }

    var body: some View {
        let f = Self.formatter(withDate)
        if let value, let d = f.date(from: String(value.prefix(withDate ? 16 : 5))) {
            DatePicker("", selection: Binding(get: { d }, set: { set(f.string(from: $0)) }), displayedComponents: withDate ? [.date, .hourAndMinute] : [.hourAndMinute])
                .labelsHidden()
                .environment(\.timeZone, TimeZone(identifier: "UTC")!)
        } else {
            Button(withDate ? "Add a date and time" : "Add a time") { set(withDate ? DPDocument.nowValue("now") : "09:00") }
        }
    }
}

/// A month, YYYY-MM: a year and its twelve months in a menu.
struct DPMonthEditor: View {
    let value: String?
    let set: (String?) -> Void

    private var current: (Int, Int) {
        let p = (value ?? "").split(separator: "-").compactMap { Int($0) }
        if p.count >= 2 { return (p[0], p[1]) }
        let m = DPDay.month(DPExpr.todayDay())
        return (m.year, m.month)
    }

    var body: some View {
        let (y, m) = current
        Menu {
            ForEach([y - 1, y, y + 1], id: \.self) { year in
                Section(String(year)) {
                    ForEach(1...12, id: \.self) { month in
                        let v = String(format: "%04d-%02d", year, month)
                        Button { set(v) } label: {
                            if year == y && month == m && value != nil { Label(DPFieldValue.month(v), systemImage: "checkmark") } else { Text(DPFieldValue.month(v)) }
                        }
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Text(value.map(DPFieldValue.month) ?? "Choose a month")
                Image(systemName: "chevron.up.chevron.down").font(.caption2)
            }
            .foregroundStyle(DPStyle.ink)
        }
    }
}

struct DPColorEditor: View {
    let value: String?
    let set: (String?) -> Void

    private static func hex(_ c: Color) -> String {
        #if canImport(UIKit)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(c).getRed(&r, green: &g, blue: &b, alpha: &a)
        #else
        let n = NSColor(c).usingColorSpace(.sRGB) ?? .black
        let r = n.redComponent, g = n.greenComponent, b = n.blueComponent
        #endif
        func h(_ x: CGFloat) -> String { String(format: "%02x", Int((min(max(x, 0), 1) * 255).rounded())) }
        return "#" + h(r) + h(g) + h(b)
    }

    var body: some View {
        HStack(spacing: 10) {
            ColorPicker("", selection: Binding(get: { Color(dpHex: value ?? "#888888") }, set: { set(Self.hex($0)) }), supportsOpacity: false)
                .labelsHidden()
            Text(value ?? "").monospaced().foregroundStyle(DPStyle.muted)
        }
    }
}

/// A slider that files one setAttr when the finger lifts, not on every step.
struct DPRangeEditor: View {
    let value: String?
    let attrs: [String: String]
    let set: (String?) -> Void
    @State private var draft: Double = 0

    private var lo: Double { Double(attrs["min"] ?? "") ?? 0 }
    private var hi: Double { Double(attrs["max"] ?? "") ?? 100 }
    private var step: Double { Double(attrs["step"] ?? "") ?? 1 }

    var body: some View {
        HStack(spacing: 12) {
            Slider(value: $draft, in: lo...max(hi, lo + step), step: step, onEditingChanged: { editing in
                if !editing { set(DPExpr.jsNumber(draft)) }
            })
            Text(DPExpr.jsNumber(draft)).monospacedDigit().frame(minWidth: 32, alignment: .trailing)
        }
        .onAppear { draft = Double(value ?? "") ?? lo }
        .onChange(of: value) { _, now in draft = Double(now ?? "") ?? lo }
    }
}

struct DPRatingEditor: View {
    let value: String?
    let max: Int
    let set: (String?) -> Void

    var body: some View {
        let v = Int(Double(value ?? "") ?? 0)
        HStack(spacing: 2) {
            ForEach(1...Swift.max(max, 1), id: \.self) { i in
                Button { set(i == v ? nil : String(i)) } label: {
                    Image(systemName: i <= v ? "star.fill" : "star").font(.title3).frame(width: 36, height: 36)
                }
                .buttonStyle(.plain)
                .foregroundStyle(i <= v ? DPStyle.ink : DPStyle.faint)
                .accessibilityLabel("\(i) of \(max)")
            }
        }
    }
}

/// Tags: each option a chip that turns on or off. A field with no options
/// takes words, as a field does.
struct DPTagsEditor: View {
    let field: DPField
    let value: String?
    let toggle: (String, Bool) -> Void

    var body: some View {
        let on = Set(DPField.list(value))
        DPFlow(spacing: 6, lineSpacing: 6) {
            ForEach(field.options) { o in
                Button { toggle(o.value, !on.contains(o.value)) } label: {
                    Text(o.label)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(on.contains(o.value) ? DPStyle.ink : DPStyle.paper2, in: Capsule())
                        .foregroundStyle(on.contains(o.value) ? DPStyle.paper : DPStyle.ink)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on.contains(o.value) ? .isSelected : [])
            }
        }
    }
}

/// A ref: one record of another collection, by its title.
struct DPRefPicker: View {
    let field: DPField
    let target: DPNode
    let value: String?
    let set: (String?) -> Void

    var body: some View {
        Picker(field.label, selection: Binding(get: { value ?? "" }, set: { set($0.isEmpty ? nil : $0) })) {
            Text("None").tag("")
            ForEach(target.items) { it in Text(it.words(target.titleField?.name ?? "title")).tag(it.refKey) }
        }
        .pickerStyle(.menu)
        .labelsHidden()
    }
}

/// Refs: the records named, as chips, and a menu to add or take one away.
struct DPRefsEditor: View {
    let field: DPField
    let target: DPNode
    let value: String?
    let reading: DPCollectionReading
    let toggle: (String, Bool) -> Void

    var body: some View {
        let on = DPField.list(value)
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            DPFlow(spacing: 6) {
                ForEach(on, id: \.self) { k in
                    Text(reading.refTitle(field, k)).padding(.horizontal, 8).padding(.vertical, 4).background(DPStyle.paper3, in: Capsule())
                }
            }
            Spacer(minLength: 0)
            Menu {
                ForEach(target.items) { it in
                    let has = on.contains(it.refKey)
                    Button { toggle(it.refKey, !has) } label: {
                        if has { Label(it.words(target.titleField?.name ?? "title"), systemImage: "checkmark") } else { Text(it.words(target.titleField?.name ?? "title")) }
                    }
                }
            } label: {
                Image(systemName: "plus.circle").font(.title3).frame(width: 36, height: 36)
            }
            .accessibilityLabel("Change \(field.label)")
        }
    }
}

struct DPChoicePicker: View {
    let field: DPField
    let value: String
    let set: (String) -> Void

    /// A few short options fit a segmented control; more go in a menu.
    private var segmented: Bool {
        field.options.count <= 4 && field.options.map(\.label.count).reduce(0, +) <= 28
    }

    var body: some View {
        let picker = Picker(field.label, selection: Binding(get: { value }, set: set)) {
            ForEach(field.options) { o in Text(o.label).tag(o.value) }
        }
        if segmented {
            picker.pickerStyle(.segmented).labelsHidden()
        } else {
            picker.pickerStyle(.menu).labelsHidden()
        }
    }
}

struct DPDateEditor: View {
    let value: String?
    let set: (String?) -> Void

    var body: some View {
        if let value, let date = DPDerive.isoDate(value) {
            DatePicker("", selection: Binding(get: { date }, set: { set(DPDerive.iso($0)) }), displayedComponents: .date)
                .labelsHidden()
                .environment(\.timeZone, TimeZone(identifier: "UTC")!)
        } else {
            Button("Add a date") { set(DPDerive.today) }
        }
    }
}

/// A scalar typed as words (a number, an amount, a person, a link): filed as
/// one setAttr when the person leaves the field.
struct DPScalarField: View {
    let id: String
    let name: String
    let value: String?
    let type: String
    var placeholder = ""
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    @FocusState private var mine: Bool

    var body: some View {
        TextField(placeholder, text: $draft)
            .focused($mine)
            .monospacedDigit()
            .padding(8)
            .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            #if os(iOS)
            .keyboardType(["number", "money", "range", "rating"].contains(type) ? .decimalPad : (type == "url" ? .URL : (type == "email" ? .emailAddress : .default)))
            .textInputAutocapitalization(type == "person" ? .words : .never)
            #endif
            .onAppear { draft = value ?? "" }
            .onChange(of: value) { _, now in if !mine { draft = now ?? "" } }
            .onChange(of: mine) { _, now in if !now { commit() } }
            .onChange(of: doc.refusals) { _, _ in if !mine { draft = value ?? "" } }
            .onSubmit(commit)
    }

    private func commit() {
        let v = draft.trimmingCharacters(in: .whitespaces)
        if type == "number" || type == "money", !v.isEmpty, Double(v) == nil { draft = value ?? ""; return }
        doc.setAttr(id, name, v.isEmpty ? nil : v)
    }
}

// MARK: app

/// The app's places. A sidebar while 760 points fit, a tab bar after that.
/// The current place is `current` on the app, filed as a look.
struct DPAppView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0

    private var places: [DPNode] { node.children.filter { $0.kind == "place" } }
    private var currentID: String {
        let c = node.attrs["current"]
        return (places.first { $0.id == c || $0.attrs["label"] == c } ?? places.first)?.id ?? ""
    }
    private var drawn: String { DPVocab.fitFor("app", "nav", node.attrs["nav"] ?? "sidebar", width: Double(width)) }
    private var title: String { node.attrs["label"] ?? doc.title }

    private func label(_ p: DPNode) -> String { p.attrs["label"] ?? "" }
    /// A place may name its symbol; otherwise its first letter, so nothing is guessed.
    private func icon(_ p: DPNode) -> String {
        if let i = p.attrs["icon"] { return i }
        guard let ch = label(p).lowercased().first, ch.isLetter, ch.isASCII else { return "circle" }
        return "\(ch).circle"
    }
    private func select(_ id: String) { doc.setAttr(node.id, "current", id, look: true) }
    /// badgeOf() in parts.js: a number over 0 (rounded), or words; nil otherwise.
    private func badge(_ p: DPNode) -> String? {
        guard let src = p.attrs["badge"] else { return nil }
        switch doc.value(src, in: doc.pageScope) {
        case .num(let n): let r = Int(n.rounded()); return n.isFinite && r != 0 ? String(r) : nil
        case .str(let s): return s.isEmpty ? nil : s
        default: return nil
        }
    }
    @Environment(\.dpInPage) private var inPage

    var body: some View {
        if inPage { inPageBody } else { ownScreen }
    }

    /// Inside a page that scrolls, a tab bar or a split view has no screen to
    /// own: the places are a picker over the current one, as the web draws an
    /// app in a narrow frame.
    private var inPageBody: some View {
        let selection = Binding<String>(get: { currentID }, set: { select($0) })
        return VStack(alignment: .leading, spacing: 12) {
            if places.count > 1 || hasPalette {
                HStack(spacing: 10) {
                    if places.count > 1 {
                        if places.count <= 4 {
                            Picker(title, selection: selection) {
                                ForEach(places) { p in Text(label(p)).tag(p.id) }
                            }
                            .pickerStyle(.segmented)
                        } else {
                            Picker(title, selection: selection) {
                                ForEach(places) { p in Label(label(p), systemImage: icon(p)).tag(p.id) }
                            }
                            .pickerStyle(.menu)
                        }
                    }
                    if hasPalette {
                        Spacer(minLength: 0)
                        DPPaletteButton().buttonStyle(.bordered).tint(DPStyle.ink)
                    }
                }
            }
            if let p = places.first(where: { $0.id == currentID }) {
                DPChildren(node: p, skipTitle: label(p))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .modifier(DPTourHost())
        .sheet(isPresented: paletteOpen) { DPPaletteSheet(app: node) }
    }

    /// 2.3: `palette`: a search over places, records and actions, from the
    /// bar's search button, or ⌘K with a keyboard.
    private var hasPalette: Bool { node.attrs["palette"] != nil }
    private var paletteOpen: Binding<Bool> {
        Binding(get: { hasPalette && doc.paletteQuery != nil }, set: { if !$0 { doc.paletteQuery = nil } })
    }

    private var ownScreen: some View {
        Group {
            switch drawn {
            case "sidebar":
                NavigationSplitView {
                    List(selection: Binding<String?>(get: { currentID }, set: { if let id = $0 { select(id) } })) {
                        ForEach(places) { p in Label(label(p), systemImage: icon(p)).tag(p.id as String?) }
                    }
                    .navigationTitle(title)
                } detail: {
                    if let p = places.first(where: { $0.id == currentID }) {
                        NavigationStack { place(p) }
                    }
                }
            case "none":
                NavigationStack {
                    ScrollViewReader { proxy in
                        ScrollView { DPChildren(node: node).padding(16) }
                            .background(DPStyle.paper)
                            .modifier(DPTourHost(scrollTo: { id in withAnimation { proxy.scrollTo(id) } }))
                    }
                    .navigationTitle(title)
                    .toolbar { if hasPalette { ToolbarItem(placement: .primaryAction) { DPPaletteButton() } } }
                }
            default:
                TabView(selection: Binding<String>(get: { currentID }, set: { select($0) })) {
                    ForEach(places) { p in
                        // 2.3: badge="expression": a steady dot while over 0, the
                        // number in its name, never a digit on the tab.
                        let n = badge(p)
                        Tab(value: p.id) {
                            NavigationStack { place(p) }
                        } label: {
                            Label(label(p), systemImage: icon(p)).accessibilityLabel(n.map { "\(label(p)), \($0)" } ?? label(p))
                        }
                        .badge(n == nil ? nil : Text(""))
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .dpMeasureWidth($width)
        .sheet(isPresented: paletteOpen) { DPPaletteSheet(app: node) }
    }

    /// A place's own screen: it scrolls, shows the tour while it is current,
    /// and carries the palette's search button.
    private func place(_ p: DPNode) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                DPChildren(node: p, skipTitle: label(p))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
            }
            .background(DPStyle.paper)
            .modifier(DPTourHost(place: p, scrollTo: { id in withAnimation { proxy.scrollTo(id) } }))
        }
        .navigationTitle(label(p))
        .toolbar { if hasPalette { ToolbarItem(placement: .primaryAction) { DPPaletteButton() } } }
    }
}

// MARK: tabs

struct DPTabsView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0

    private var tabs: [DPNode] { node.children.filter { $0.kind == "tab" } }
    private var current: DPNode? {
        let c = node.attrs["current"]
        return tabs.first { $0.id == c || $0.attrs["label"] == c } ?? tabs.first
    }
    private var labelsWidth: Double {
        tabs.reduce(0) { $0 + Double(Self.textWidth($1.attrs["label"] ?? "")) + 28 }
    }
    private var drawn: String {
        DPVocab.fitFor("tabs", "style", node.attrs["style"] ?? "segmented", width: Double(width), labels: labelsWidth)
    }
    private var selection: Binding<String> {
        Binding(get: { current?.id ?? "" }, set: { doc.setAttr(node.id, "current", $0, look: true) })
    }

    static func textWidth(_ s: String) -> CGFloat {
        #if canImport(UIKit)
        return (s as NSString).size(withAttributes: [.font: UIFont.preferredFont(forTextStyle: .subheadline)]).width
        #else
        return (s as NSString).size(withAttributes: [.font: NSFont.preferredFont(forTextStyle: .subheadline)]).width
        #endif
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch drawn {
            case "menu":
                Menu {
                    Picker("", selection: selection) { ForEach(tabs) { t in Text(t.attrs["label"] ?? "").tag(t.id) } }.pickerStyle(.inline)
                } label: {
                    HStack(spacing: 4) { Text(current?.attrs["label"] ?? "").fontWeight(.semibold); Image(systemName: "chevron.up.chevron.down").font(.caption2) }
                        .foregroundStyle(DPStyle.ink)
                }
            case "underline":
                HStack(spacing: 18) {
                    ForEach(tabs) { t in
                        Button { selection.wrappedValue = t.id } label: {
                            VStack(spacing: 4) {
                                Text(t.attrs["label"] ?? "").fontWeight(t.id == current?.id ? .semibold : .regular)
                                Rectangle().fill(t.id == current?.id ? DPStyle.ink : Color.clear).frame(height: 2)
                            }
                            .fixedSize()
                        }
                        .buttonStyle(.plain)
                    }
                }
            default:
                Picker("", selection: selection) { ForEach(tabs) { t in Text(t.attrs["label"] ?? "").tag(t.id) } }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
            }
            if let current { DPChildren(node: current) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
    }
}

// MARK: dashboard and stats

struct DPDashboardView: View {
    let node: DPNode
    @State private var width: CGFloat = 0

    private var drawn: String { DPVocab.fitFor("dashboard", "arrangement", node.attrs["arrangement"] ?? "grid", width: Double(width)) }

    var body: some View {
        Group {
            if drawn == "grid" {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 260), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) {
                    ForEach(node.children) { c in
                        if c.kind == "stat" { DPStatView(node: c, asRow: false) } else { DPNodeView(node: c) }
                    }
                }
            } else {
                VStack(spacing: 8) {
                    ForEach(node.children) { c in
                        if c.kind == "stat" { DPStatView(node: c, asRow: true) } else { DPNodeView(node: c) }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
    }
}

/// A number derived from a collection, computed on every change. A tile on
/// a wide grid; on a phone, a row with its number at the end.
struct DPStatView: View {
    let node: DPNode
    /// nil: decide by the room it has.
    let asRow: Bool?
    @Environment(DPDocument.self) private var doc
    @State private var width: CGFloat = 0

    /// 2.3: a stat drawn as a bar or a ring against its `max` (100).
    private var gauge: (kind: String, share: Double)? {
        guard let a = node.attrs["as"], a == "bar" || a == "ring" else { return nil }
        let n = DPValueView.number(node.attrs, doc: doc) ?? 0
        return (a, n / (Double(node.attrs["max"] ?? "") ?? 100))
    }

    var body: some View {
        let value = DPValueView.text(node.attrs, doc: doc)
        let label = node.attrs["label"] ?? ""
        let row = asRow ?? (Double(width) < DPVocab.compactBelow)
        Group {
            if let g = gauge {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(label).foregroundStyle(DPStyle.muted)
                        Spacer()
                        Text(value).font(.title3.weight(.semibold)).monospacedDigit()
                        if g.kind == "ring" { DPGauge(kind: "ring", share: g.share, size: 28, label: label) }
                    }
                    if g.kind == "bar" { DPGauge(kind: "bar", share: g.share, label: label) }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .dpCard()
            } else if row {
                HStack(alignment: .firstTextBaseline) {
                    Text(label).foregroundStyle(DPStyle.muted)
                    Spacer()
                    Text(value).font(.title3.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .dpCard()
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text(label).font(.footnote).foregroundStyle(DPStyle.muted)
                    Text(value).font(.title.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
                }
                .padding(14)
                .frame(maxWidth: asRow == nil ? 280 : .infinity, alignment: .leading)
                .dpCard()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
        .accessibilityElement(children: .combine)
    }
}

// MARK: forms

/// A form keeps each value on its own field (`value`), filed as you go;
/// there is no Save. Labels sit beside fields while 560 points fit.
struct DPFormView: View {
    let node: DPNode
    @State private var width: CGFloat = 0
    /// What is typed in the form's search box (`search`): the page's.
    @State private var query = ""

    private var drawn: String { DPVocab.fitFor("form", "labels", node.attrs["labels"] ?? "top", width: Double(width)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if node.attrs["search"] != nil {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass").foregroundStyle(DPStyle.muted)
                    TextField("Search settings", text: $query)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            ForEach(node.children) { c in
                if c.kind == "field" {
                    DPFormFieldView(node: c).dpCard()
                } else {
                    DPNodeView(node: c)
                }
            }
        }
        .environment(\.dpLabelsLeft, drawn == "left")
        .environment(\.dpFormQuery, query)
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpMeasureWidth($width)
    }
}

private struct DPFormQueryKey: EnvironmentKey { static let defaultValue = "" }
extension EnvironmentValues {
    /// A form's search: fields whose label does not hold it are not drawn.
    var dpFormQuery: String {
        get { self[DPFormQueryKey.self] }
        set { self[DPFormQueryKey.self] = newValue }
    }
}

struct DPFieldsetView: View {
    let node: DPNode
    @Environment(\.dpFormQuery) private var query

    private var matches: Bool {
        query.isEmpty || node.children.contains { $0.field?.label.localizedCaseInsensitiveContains(query) == true }
    }

    var body: some View {
        if matches { group }
    }

    private var group: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let label = node.label, !label.isEmpty {
                Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.muted).padding(.leading, 4)
            }
            VStack(spacing: 0) {
                ForEach(Array(node.children.enumerated()), id: \.element.id) { i, c in
                    if i > 0 { Divider().padding(.leading, 14) }
                    DPNodeView(node: c)
                }
            }
            .dpCard()
        }
    }
}

struct DPFormFieldView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @Environment(\.dpLabelsLeft) private var labelsLeft

    @Environment(\.dpFormQuery) private var query

    var body: some View {
        if let f = node.field, doc.shows(node), query.isEmpty || f.label.localizedCaseInsensitiveContains(query) {
            VStack(alignment: .leading, spacing: 4) {
                if f.type == "toggle" {
                    Toggle(f.label, isOn: Binding(get: { node.attrs["value"] != nil }, set: { doc.setAttr(node.id, "value", $0 ? "" : nil) }))
                } else if labelsLeft {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(f.label).frame(width: 180, alignment: .leading)
                        control(f)
                    }
                } else {
                    HStack(spacing: 4) {
                        Text(f.label).font(.footnote).foregroundStyle(DPStyle.muted)
                        if let h = f.attrs["help"] { DPHelpButton(words: h).font(.footnote) }
                    }
                    control(f)
                }
                if let hint = node.attrs["hint"] {
                    Text(hint).font(.footnote).foregroundStyle(DPStyle.muted).padding(.leading, labelsLeft && f.type != "toggle" ? 192 : 0)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        }
    }

    @ViewBuilder private func control(_ f: DPField) -> some View {
        switch f.type {
        case "choice":
            // 2.3: an option with when is offered only while it holds on the form.
            let sc = doc.scope(for: node)
            let offered = DPField(id: f.id, name: f.name, type: f.type, label: f.label, role: f.role, attrs: f.attrs, options: f.options.filter { $0.value == node.attrs["value"] || doc.holds($0.when, in: sc) })
            DPChoicePicker(field: offered, value: node.attrs["value"] ?? f.options.first?.value ?? "") { doc.setAttr(node.id, "value", $0) }
        case "date":
            DPDateEditor(value: node.attrs["value"]) { doc.setAttr(node.id, "value", $0) }
        case "datetime", "time":
            DPTimeEditor(value: node.attrs["value"], withDate: f.type == "datetime") { doc.setAttr(node.id, "value", $0) }
        case "month":
            DPMonthEditor(value: node.attrs["value"]) { doc.setAttr(node.id, "value", $0) }
        case "color":
            DPColorEditor(value: node.attrs["value"]) { doc.setAttr(node.id, "value", $0) }
        case "range":
            DPRangeEditor(value: node.attrs["value"], attrs: f.attrs) { doc.setAttr(node.id, "value", $0) }
        case "rating":
            DPRatingEditor(value: node.attrs["value"], max: Int(f.attrs["max"] ?? "") ?? 5) { doc.setAttr(node.id, "value", $0) }
        case "text" where f.attrs["suggest"] != nil:
            DPSuggestField(key: node.id, value: node.attrs["value"] ?? "", spec: f.attrs["suggest"] ?? "", placeholder: f.label) { v in
                let t = v.trimmingCharacters(in: .whitespaces)
                doc.setAttr(node.id, "value", t.isEmpty ? nil : t)
            }
        case "tags":
            DPTagsEditor(field: f, value: node.attrs["value"]) { v, on in
                var list = DPField.list(node.attrs["value"])
                if on { if !list.contains(v) { list.append(v) } } else { list.removeAll { $0 == v } }
                doc.setAttr(node.id, "value", list.isEmpty ? nil : list.joined(separator: " "))
            }
        default:
            DPScalarField(id: node.id, name: "value", value: node.attrs["value"], type: f.type, placeholder: f.attrs["placeholder"] ?? f.label)
        }
    }
}

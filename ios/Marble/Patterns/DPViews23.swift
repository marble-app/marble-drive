import SwiftUI

// The parts DPML 2.3 added that are drawn natively here: banners, a number
// as a bar or a ring, a choice as a trail of stages, a spreadsheet, a
// document to read, help behind a question mark, and a form's rules. Each
// files the ops the web kit's parts.js files.

// MARK: a banner

/// Words across the region while its `when` holds, in a tone (note, good,
/// warn, bad) with an icon in the tone's colour, its actions, and Dismiss
/// (a look, so each person closes their own).
struct DPBannerView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    private var tone: String { node.attrs["tone"] ?? DPVocab.defaultValue("banner", "tone") }
    private var symbol: String {
        switch tone { case "good": return "checkmark.circle.fill"; case "warn": return "exclamationmark.triangle.fill"; case "bad": return "xmark.octagon.fill"; default: return "info.circle.fill" }
    }
    private var tint: Color {
        switch tone {
        case "good": return Color(dpLight: 0x2F7D4F, dpDark: 0x7CC79A)
        case "warn": return Color(dpLight: 0xA07A2C, dpDark: 0xD9B25E)
        case "bad": return Color(dpLight: 0xB3261E, dpDark: 0xF2B8B5)
        default: return DPStyle.accent
        }
    }

    var body: some View {
        if node.attrs["dismissed"] == nil {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Image(systemName: symbol).foregroundStyle(tint).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 8) {
                    if let t = node.text, !t.isEmpty { Text(t).foregroundStyle(DPStyle.ink) }
                    let acts = node.children.filter { $0.kind == "action" }
                    if !acts.isEmpty { HStack(spacing: 8) { ForEach(acts) { DPActionButton(node: $0) } } }
                }
                Spacer(minLength: 0)
                if node.attrs["dismiss"] != nil {
                    Button { doc.setAttr(node.id, "dismissed", "", look: true) } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).foregroundStyle(DPStyle.muted) }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Dismiss")
                }
            }
            .font(.subheadline)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tint.opacity(0.12), in: RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
            .accessibilityElement(children: .contain)
        }
    }
}

// MARK: a number against its range

/// A bar or a ring from 0 (or `min`) to `max` (100): a thin track, never a
/// spinner. Past the end it shows full, in the ink.
struct DPGauge: View {
    let kind: String
    let share: Double
    var size: CGFloat = 28
    var label: String = ""

    var body: some View {
        let p = max(0, min(share, 1))
        Group {
            if kind == "ring" {
                ZStack {
                    Circle().stroke(DPStyle.line, lineWidth: size / 7)
                    Circle().trim(from: 0, to: p).stroke(share > 1 ? DPStyle.ink : DPStyle.accent, style: StrokeStyle(lineWidth: size / 7, lineCap: .round)).rotationEffect(.degrees(-90))
                }
                .frame(width: size, height: size)
            } else {
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(DPStyle.line)
                        Capsule().fill(share > 1 ? DPStyle.ink : DPStyle.accent).frame(width: g.size.width * p)
                    }
                }
                .frame(height: 6)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(label)
        .accessibilityValue("\(Int((share * 100).rounded())) percent")
    }
}

extension DPField {
    /// A number field's range for a bar or a ring: `min` (0) to `max` (100).
    var gaugeRange: (lo: Double, hi: Double) {
        let lo = Double(attrs["min"] ?? "") ?? 0
        let hi = Double(attrs["max"] ?? "") ?? 100
        return (lo, hi > lo ? hi : lo + 1)
    }
    /// Drawn as a bar or a ring (`as`), when it holds a number.
    var gauge: String? {
        guard let a = attrs["as"], a == "bar" || a == "ring", ["number", "range", "money"].contains(type) || isCalc else { return nil }
        return a
    }
    /// A choice drawn as a trail of stages.
    var stages: Bool { attrs["as"] == "stages" && type == "choice" && !options.isEmpty }
}

/// A record's number as its bar or ring, with the label and the number.
struct DPFieldGauge: View {
    let field: DPField
    let item: DPItem
    var large = false
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let n = DPExpr.num(doc.fieldValue(item, field))
        let r = field.gaugeRange
        HStack(spacing: 6) {
            if !large { Text(field.label).foregroundStyle(DPStyle.faint) }
            DPGauge(kind: field.gauge ?? "bar", share: n.map { ($0 - r.lo) / (r.hi - r.lo) } ?? 0, size: large ? 28 : 14, label: field.label)
                .frame(width: field.gauge == "bar" ? (large ? nil : 48) : nil)
            Text(n.map { DPDerive.format($0, field.type == "money" ? "money" : "number", currency: field.attrs["currency"] ?? "USD") } ?? "–").monospacedDigit()
        }
    }
}

// MARK: a choice as stages

/// Where the record is along its options, the ones before it done. A row's
/// compact trail; in a detail, each stage a button that moves the record
/// there when its option's `to`, limit and when allow.
struct DPStagesTrail: View {
    let field: DPField
    let value: String?

    var body: some View {
        let i = field.options.firstIndex { $0.value == value } ?? -1
        HStack(spacing: 6) {
            HStack(spacing: 2) {
                ForEach(Array(field.options.enumerated()), id: \.element.id) { k, _ in
                    Capsule().fill(k <= i ? DPStyle.accent : DPStyle.line).opacity(k < i ? 0.55 : 1).frame(width: 12, height: 4)
                }
            }
            if i >= 0 { Text(field.options[i].label) }
        }
        .accessibilityElement()
        .accessibilityLabel("\(field.label): \(i >= 0 ? field.options[i].label : "not started"), \(i + 1) of \(field.options.count)")
    }
}

struct DPStagesEditor: View {
    let field: DPField
    let item: DPItem
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let v = item.attrs[field.name]
        let i = field.options.firstIndex { $0.value == v } ?? -1
        let allowed = Set(doc.offeredOptions(field, for: item).map(\.value))
        VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(field.options.enumerated()), id: \.element.id) { k, o in
                Button {
                    if o.value != v { doc.setAttr(item.id, field.name, o.value) }
                } label: {
                    HStack(spacing: 10) {
                        ZStack {
                            Circle().fill(k <= i ? DPStyle.accent : DPStyle.paper3).frame(width: 22, height: 22)
                            if k < i { Image(systemName: "checkmark").font(.caption2.weight(.bold)).foregroundStyle(DPStyle.paper) }
                        }
                        Text(o.label).fontWeight(k == i ? .semibold : .regular).foregroundStyle(k == i || allowed.contains(o.value) ? DPStyle.ink : DPStyle.faint)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 40)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(k != i && !allowed.contains(o.value))
                .accessibilityAddTraits(k == i ? .isSelected : [])
            }
        }
    }
}

// MARK: the sheet

/// Cells by A1 in a grid that scrolls inside itself when it is wider than
/// its room (the one part allowed to). `head="row col"` makes the first row
/// or column labels. A press on a cell types in it: words file setText (or
/// insert the cell); words starting with = file its calc.
struct DPSheetView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc
    @State private var editing: String?
    @State private var draft = ""
    @FocusState private var focused: Bool

    private var cols: Int { max(1, min(104, Int(node.attrs["cols"] ?? "") ?? 1)) }
    private var rows: Int { max(1, min(500, Int(node.attrs["rows"] ?? "") ?? max(1, node.cells.compactMap { DPXSheet.splitA1($0.at)?.1 }.max() ?? 1))) }
    private var head: Set<String> { Set(DPField.list(node.attrs["head"])) }
    private var widths: [CGFloat] { DPPictureFill.numbers(node.attrs["widths"] ?? "").map { CGFloat($0) * 11 } }

    private func shown(_ at: String, _ sheet: DPXSheet) -> (String, Bool) {
        guard let c = node.cells.first(where: { $0.at == at }) else { return ("", false) }
        let v = sheet.cell(at)
        if c.calc != nil {
            switch v {
            case .num(let n): return (n.isFinite ? DPDerive.format(n, "number") : "#ERR", true)
            case .bool(let b): return (b ? "Yes" : "No", false)
            case .null: return ("", false)
            default: return (DPExpr.display(v) ?? "", false)
            }
        }
        if case .num = v { return (c.text, true) }
        return (c.text, false)
    }

    var body: some View {
        let sheet = DPXSheet(cells: node.cells.map { .init(at: $0.at, text: $0.text, calc: $0.calc) }, page: { doc.pageTarget($0) })
        VStack(alignment: .leading, spacing: 8) {
            if let at = editing {
                HStack(spacing: 8) {
                    Text(at).font(.footnote.monospaced().weight(.semibold)).foregroundStyle(DPStyle.muted)
                    TextField("Words, or = and a formula", text: $draft)
                        .font(.body.monospaced())
                        .focused($focused)
                        .onSubmit { commit(at) }
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                    Button("Done") { commit(at) }.buttonStyle(.borderedProminent).tint(DPStyle.ink).foregroundStyle(DPStyle.paper)
                }
                .padding(8)
                .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            ScrollView(.horizontal) {
                Grid(horizontalSpacing: 0, verticalSpacing: 0) {
                    ForEach(1...rows, id: \.self) { r in
                        GridRow {
                            ForEach(1...cols, id: \.self) { c in
                                let at = DPXSheet.colName(c) + String(r)
                                let cellShown = shown(at, sheet)
                                let s = cellShown.0, isNum = cellShown.1
                                let label = (r == 1 && head.contains("row")) || (c == 1 && head.contains("col"))
                                Button {
                                    let cell = node.cells.first { $0.at == at }
                                    draft = cell.map { $0.calc.map { "=" + $0 } ?? $0.text } ?? ""
                                    editing = at
                                    focused = true
                                } label: {
                                    Text(s)
                                        .font(label ? .footnote.weight(.semibold) : .callout)
                                        .foregroundStyle(label ? DPStyle.muted : DPStyle.ink)
                                        .monospacedDigit()
                                        .lineLimit(1)
                                        .padding(.horizontal, 8)
                                        .frame(width: c - 1 < widths.count ? widths[c - 1] : 86, height: 36, alignment: isNum ? .trailing : .leading)
                                        .background(editing == at ? DPStyle.accentSoft : label ? DPStyle.paper2 : DPStyle.card)
                                        .overlay(Rectangle().stroke(DPStyle.line, lineWidth: 0.5))
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("\(at), \(s.isEmpty ? "empty" : s)")
                            }
                        }
                    }
                }
            }
            .scrollIndicators(.hidden)
            .dpCard()
        }
    }

    private func commit(_ at: String) {
        doc.typeInCell(node, at: at, draft)
        editing = nil
        focused = false
    }
}

// MARK: a document to read

/// `dp-document read`: words to read, not type in, in the chosen size and
/// measure; a line of how far along the person is.
struct DPReaderView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    private var size: String { node.attrs["size"] ?? DPVocab.defaultValue("document", "size") }
    private var measure: String { node.attrs["measure"] ?? DPVocab.defaultValue("document", "measure") }
    private var font: Font { size == "small" ? .callout : size == "large" ? .title3 : .body }
    private var width: CGFloat { measure == "narrow" ? 460 : measure == "wide" ? 760 : 600 }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(node.children) { b in
                Group {
                    switch b.tag ?? "p" {
                    case "h1": Text(b.text ?? "").font(.largeTitle.weight(.semibold))
                    case "h2": Text(b.text ?? "").font(.title2.weight(.semibold)).padding(.top, 6)
                    case "h3": Text(b.text ?? "").font(.title3.weight(.semibold))
                    case "blockquote": Text(b.text ?? "").italic().foregroundStyle(DPStyle.muted).padding(.leading, 14)
                    default:
                        if let h = b.html { Text(DPInline.attributed(DPInline.runs(h), base: doc.base)).font(font).lineSpacing(5) } else { Text(b.text ?? "").font(font).lineSpacing(5) }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .id(b.id)
            }
        }
        .frame(maxWidth: width, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }
}

// MARK: help

/// `help="words"` on a part or a field: a question mark that shows them.
struct DPHelpButton: View {
    let words: String
    @State private var shown = false

    var body: some View {
        Button { shown = true } label: { Image(systemName: "questionmark.circle").foregroundStyle(DPStyle.muted) }
            .buttonStyle(.plain)
            .accessibilityLabel("Help")
            .accessibilityHint(words)
            .popover(isPresented: $shown) {
                Text(words).font(.subheadline).padding(14).frame(maxWidth: 300).presentationCompactAdaptation(.popover)
            }
    }
}

// MARK: a form's rule

/// A rule in a form shows its words while it does not hold.
struct DPRuleNote: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if let test = node.attrs["test"], !doc.holds(test, in: doc.scope(for: node)) {
            Label(node.attrs["says"] ?? "This does not hold yet.", systemImage: "exclamationmark.circle")
                .font(.footnote)
                .foregroundStyle(Color(dpLight: 0xA07A2C, dpDark: 0xD9B25E))
        }
    }
}

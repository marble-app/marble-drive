import SwiftUI

// The small parts a page is full of: a line of things side by side, chips,
// figures in a row, what stands beside a heading, and the buttons a row
// carries. Like the rest of the native page, each hands its gestures back to
// the page's own elements.

// MARK: - Pressing

extension PageEngine {
    /// A link goes where it leads, through the page's own routing (another
    /// page opens natively); anything else presses the page's control.
    func follow(_ key: String, href: String?, with open: OpenURLAction) {
        if let href, !href.hasPrefix("marble-act"), let url = URL(string: href) { open(url) } else { press(key) }
    }

    /// Ticks a check, whichever kind of control the page made it from.
    func tick(_ check: PageNode) {
        if check.k == "toggle" { Task { await act(check.key, "check", !(check.on ?? false)) } } else { press(check.key) }
    }

    /// Takes a part out: by its own button when it has one, so the page does
    /// whatever else it does then.
    func takeOut(_ item: PageItem) {
        if let button = item.rm { press(button) } else { Task { await act(item.rk ?? item.key, "remove") } }
    }
}

// MARK: - Words written in place

/// A short run of words the page lets a person change, changed where it
/// stands: a row's name, a cell of a table. Return ends it.
struct InlineField: View {
    let edit: String
    let words: String
    var placeholder = "Write here"
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var draft = ""
    @State private var sent = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(placeholder, text: $draft, axis: .vertical)
            .focused($focused)
            .tint(theme.accent)
            .submitLabel(.done)
            .onAppear { draft = words; sent = words }
            .onChange(of: words) { _, now in if !focused { draft = now; sent = now } }
            .onChange(of: draft) { _, text in
                if text.contains("\n") { draft = text.replacingOccurrences(of: "\n", with: ""); focused = false }
            }
            .onChange(of: focused) { _, now in
                guard !now, draft != sent else { return }
                sent = draft
                engine.type(edit, draft)
            }
    }
}

// MARK: - Buttons

/// A button as a pill: ink on a quiet wash. The page's one main action is
/// filled, so it can't be taken for one that is switched off, and one that is
/// on is washed in the page's accent.
struct PillButton: ButtonStyle {
    var filled = false
    var on = false
    var small = false
    @Environment(\.docTheme) private var theme
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let ink = filled ? theme.paper : (on ? theme.accent : theme.ink)
        let wash = filled ? theme.ink.opacity(configuration.isPressed ? 0.75 : 1)
            : on ? theme.accent.opacity(configuration.isPressed ? 0.28 : 0.16)
            : theme.ink.opacity(configuration.isPressed ? 0.14 : 0.07)
        configuration.label
            .font(small ? .footnote.weight(.medium) : .subheadline.weight(.medium))
            .foregroundStyle(ink)
            .padding(.horizontal, small ? 11 : 14)
            .multilineTextAlignment(.leading)
            .padding(.vertical, small ? 5 : 7)
            .frame(minHeight: small ? 30 : 36)
            // A capsule on one line; words that take two keep its corner.
            .background(wash, in: .rect(cornerRadius: small ? 15 : 18, style: .continuous))
            // A finger needs more room than the pill takes.
            .contentShape(Rectangle().inset(by: small ? -7 : -4))
            .opacity(enabled ? 1 : 0.4)
    }
}

/// What a button says: its picture, its symbol, its words.
struct ButtonFace: View {
    let node: PageNode

    private var label: String { node.t?.isEmpty == false ? node.t! : (node.name ?? "") }
    private var symbol: String? { node.run == true ? "play.fill" : (node.adds == true ? "plus" : ActionSymbol.of(label)) }

    var body: some View {
        if let img = node.img {
            HStack(spacing: Space.s) {
                RemoteImage(src: img.src, key: img.key)
                    .aspectRatio(img.ar ?? 1, contentMode: .fit)
                    .frame(height: 24)
                    .clipShape(.marble(Radius.control / 2))
                if !label.isEmpty { Text(label) }
            }
        } else if let symbol {
            Label(label, systemImage: symbol)
        } else {
            Text(label)
        }
    }
}

/// One button at the size a line or a heading has room for.
struct SmallButton: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { engine.follow(node.key, href: node.href, with: openURL) } label: { ButtonFace(node: node).lineLimit(1) }
            .buttonStyle(PillButton(filled: node.prominent == true, on: node.on == true, small: true))
            .disabled(node.off == true)
            .accessibilityLabel(node.name ?? node.t ?? "")
    }
}

/// Buttons that don't fit where they stand, behind one.
struct ButtonMenu: View {
    let nodes: [PageNode]
    let engine: PageEngine
    var title: String? = nil
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        let menu = Menu {
            ForEach(nodes) { node in
                Button { engine.follow(node.key, href: node.href, with: openURL) } label: { ButtonFace(node: node) }
                    .disabled(node.off == true)
            }
        } label: {
            if let title {
                Label(title, systemImage: "ellipsis")
            } else {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.medium))
                    .frame(width: 44, height: 32)
                    .contentShape(.rect)
            }
        }
        .tint(theme.ink)
        .accessibilityLabel(title ?? "More")
        if title != nil {
            menu.buttonStyle(PillButton())
        } else {
            menu
        }
    }
}

/// What a row can do besides open: one button said in words, more in a menu.
struct RowActs: View {
    let item: PageItem
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        let acts = item.acts ?? []
        if acts.count == 1, acts[0].t.count <= 14 {
            Button { engine.follow(acts[0].key, href: acts[0].href, with: openURL) } label: { Text(acts[0].t).lineLimit(1) }
                .buttonStyle(PillButton(small: true))
                .fixedSize()
        } else if !acts.isEmpty {
            Menu {
                ForEach(acts) { act in
                    Button {
                        engine.follow(act.key, href: act.href, with: openURL)
                    } label: {
                        if let symbol = act.run == true ? "play.fill" : ActionSymbol.of(act.t) { Label(act.t, systemImage: symbol) } else { Text(act.t) }
                    }
                }
                if item.canRemove {
                    Button("Delete", systemImage: "trash", role: .destructive) { engine.takeOut(item) }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.medium))
                    .foregroundStyle(theme.muted)
                    .frame(width: 36, height: 44)
                    .contentShape(.rect)
            }
            .accessibilityLabel("More for \((item.title ?? "").marblePlain)")
        }
    }
}

// MARK: - Ratings

/// A row of stars, filled up to the one chosen. A tap on one sets it, on the
/// page's own star.
struct RateBlock: View {
    let node: PageNode
    let engine: PageEngine
    var small = false
    @Environment(\.docTheme) private var theme
    @State private var pending: Int?

    var body: some View {
        let options = node.opts ?? []
        let filled = pending ?? Int(node.num ?? 0)
        HStack(spacing: 0) {
            ForEach(Array(options.enumerated()), id: \.element.id) { index, option in
                Button {
                    pending = index + 1
                    if let key = option.key { engine.press(key) }
                } label: {
                    Image(systemName: index < filled ? "star.fill" : "star")
                        .font(.system(size: small ? 15 : 20))
                        .foregroundStyle(index < filled ? theme.accent : theme.muted.opacity(0.55))
                        .frame(width: small ? 24 : 36, height: small ? 32 : 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.leading, small ? 0 : -8)
        .sensoryFeedback(.selection, trigger: filled)
        .onChange(of: engine.revision) { _, _ in pending = nil }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(node.t?.isEmpty == false ? node.t! : "Rating")
        .accessibilityValue("\(filled) of \(options.count)")
        .accessibilityAdjustableAction { direction in
            let next = filled + (direction == .increment ? 1 : -1)
            guard options.indices.contains(next - 1), let key = options[next - 1].key else { return }
            pending = next
            engine.press(key)
        }
    }
}

// MARK: - Compact controls

/// A control at the size of the words beside it: in a line, at the end of a
/// heading, in a cell.
struct CompactPart: View {
    let node: PageNode
    let engine: PageEngine
    /// In a table the column says what the control is.
    var bare = false
    @Environment(\.docTheme) private var theme
    @State private var pending: String?

    /// Whether there is a compact way to draw this.
    static func fits(_ node: PageNode) -> Bool {
        switch node.k {
        case "text": return node.edit == nil && (node.t ?? "").count <= 24 && !(node.t ?? "").contains("\n")
        case "button", "check", "menu", "rate": return true
        case "toggle": return (node.t ?? "").count <= 14
        case "choose": return (node.opts ?? []).contains { $0.on == true }
        default: return false
        }
    }

    var body: some View {
        switch node.k {
        case "text":
            Text((node.t ?? "").marbleAttributed)
                .font(.subheadline.monospacedDigit())
                .foregroundStyle(theme.muted)
                .lineLimit(1)
        case "button":
            SmallButton(node: node, engine: engine)
        case "rate":
            RateBlock(node: node, engine: engine, small: true)
        case "check":
            HStack(spacing: Space.xs) {
                CheckCircle(on: node.on ?? false) { engine.tick(node) }
                if !bare, node.plainLabel != true, let t = node.t, !t.isEmpty { Text(t).font(.subheadline).foregroundStyle(theme.ink) }
            }
        case "toggle":
            HStack(spacing: Space.s) {
                if !bare, let t = node.t, !t.isEmpty { Text(t).font(.subheadline).foregroundStyle(theme.muted).lineLimit(1) }
                Toggle(node.t ?? "", isOn: Binding(get: { pending.map { $0 == "on" } ?? node.on ?? false }, set: { value in
                    pending = value ? "on" : "off"
                    Task { await engine.act(node.key, "check", value) }
                }))
                .labelsHidden()
                .tint(theme.accent)
            }
            .onChange(of: node.on) { _, _ in pending = nil }
        case "menu":
            Picker(node.t ?? "", selection: Binding(get: { pending ?? node.sel ?? "" }, set: { value in
                pending = value
                Task { await engine.act(node.key, "value", value) }
            })) {
                ForEach(node.opts ?? []) { option in Text(option.t).tag(option.v ?? option.t) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .tint(theme.accent)
            // Its words stay on one line; what is beside it moves down instead.
            .fixedSize(horizontal: (node.opts?.first { ($0.v ?? $0.t) == node.sel }?.t.count ?? 0) <= 28, vertical: true)
            .onChange(of: node.sel) { _, _ in pending = nil }
        case "choose":
            Picker("", selection: Binding(get: { pending ?? node.opts?.first { $0.on == true }?.id ?? "" }, set: { id in
                pending = id
                if let key = node.opts?.first(where: { $0.id == id })?.key { engine.press(key) }
            })) {
                ForEach(node.opts ?? []) { option in Text(option.t).tag(option.id) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .tint(theme.accent)
            .onChange(of: node.opts?.first { $0.on == true }?.id) { _, _ in pending = nil }
        default:
            NodeView(node: node, engine: engine, depth: 2, openInPage: { _ in })
        }
    }
}

// MARK: - A section's heading

/// A section's name with what the page sets beside it. One button keeps its
/// words; more fold into a menu, so the name is never squeezed.
struct SectionHead: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme

    private var beside: [PageNode] { (node.side ?? []).filter(CompactPart.fits) }
    private var under: [PageNode] { (node.side ?? []).filter { !CompactPart.fits($0) } }

    var body: some View {
        let level = Swift.max(2, node.level ?? 2)
        let buttons = beside.filter { $0.k == "button" }
        let folds = buttons.count > 1 || (buttons.first?.t ?? "").count > 16 || (buttons.count == 1 && beside.count > 2)
        HStack(alignment: .center, spacing: Space.s) {
            Text(node.t?.marbleAttributed ?? AttributedString())
                .font(Typeset.heading(level))
                .tracking(Typeset.tracking(level))
                .foregroundStyle(theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .contextMenu {
                    if node.removable == true {
                        Button("Delete", systemImage: "trash", role: .destructive) { Task { await engine.act(node.key, "remove") } }
                    }
                }
            ForEach(beside.filter { folds ? $0.k != "button" : true }) { part in
                CompactPart(node: part, engine: engine).fixedSize()
            }
            if folds { ButtonMenu(nodes: buttons, engine: engine) }
        }
        if !under.isEmpty {
            Blocks(nodes: under, engine: engine, depth: depth + 1, openInPage: openInPage)
        }
    }
}

// MARK: - A line

/// Things the page sets side by side on one line: a day and its count, a name
/// and its switch. They stay one line while they fit, and wrap when not.
struct LineBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme

    private var parts: [PageNode] { node.c ?? [] }
    /// Words that can wrap beside small parts that can't.
    private var onlyWords: PageNode? {
        let words = parts.filter { $0.k == "text" && (($0.t ?? "").count > 18 || $0.isHeading) }
        return words.count == 1 && parts.allSatisfy { $0.k != "meter" && CompactPart.fits($0) || $0.key == words[0].key } ? words[0] : nil
    }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .center, spacing: Space.s) {
                ForEach(parts) { part in
                    if node.far == true, part.key == parts.last?.key { Spacer(minLength: Space.s) }
                    face(part, wraps: false)
                }
            }
            if let words = onlyWords {
                HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                    ForEach(parts) { part in
                        if part.key == words.key {
                            face(part, wraps: true).frame(maxWidth: .infinity, alignment: .leading)
                        } else {
                            face(part, wraps: false).fixedSize()
                        }
                    }
                }
            } else {
                FlowLayout(spacing: Space.s) {
                    ForEach(parts) { part in face(part, wraps: true) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func face(_ part: PageNode, wraps: Bool) -> some View {
        switch part.k {
        case "text":
            if part.edit != nil {
                // A text field has no width of its own to be set out by, so a
                // short one takes the width of its words.
                let words = part.raw ?? part.t ?? ""
                if !words.isEmpty, words.count <= 16 {
                    Text(words).font(Typeset.font(part, theme: theme)).lineLimit(1).fixedSize().padding(.trailing, 8).hidden()
                        .overlay(alignment: .leading) { EditableText(node: part, engine: engine) }
                } else {
                    EditableText(node: part, engine: engine)
                }
            } else {
                Text((part.t ?? "").marbleAttributed)
                    .font(Typeset.font(part, theme: theme))
                    .textCase(part.eyebrow == true ? .uppercase : nil)
                    .tracking(part.eyebrow == true ? 0.6 : 0)
                    .foregroundStyle(Typeset.colour(part, theme: theme))
                    .tint(theme.accent)
                    .fixedSize(horizontal: !wraps, vertical: true)
                    .accessibilityAddTraits(part.isHeading ? .isHeader : [])
            }
        case "meter":
            MeterBlock(node: part).frame(minWidth: 72, maxWidth: .infinity)
        case "choose":
            if wraps { CompactPart(node: part, engine: engine) } else { ChooseBlock(node: part, engine: engine).fixedSize() }
        default:
            CompactPart(node: part, engine: engine)
        }
    }
}

// MARK: - Chips

/// Short words in capsules: tags, people, what is in the cupboard. One with a
/// cross on the page has one here; one the page opens, opens.
struct PageChipsBlock: View {
    let node: PageNode
    let engine: PageEngine

    var body: some View {
        FlowLayout(spacing: node.plain == true ? Space.xs : Space.s) {
            ForEach(node.items ?? []) { item in ChipView(item: item, engine: engine, key: node.plain == true) }
        }
    }
}

struct ChipView: View {
    let item: PageItem
    let engine: PageEngine
    /// A name in a figure's key: its colour and its words, with no capsule.
    var key = false
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL
    @State private var writing = false
    @State private var draft = ""

    private var presses: Bool { item.press == true || item.edit != nil }

    var body: some View {
        HStack(spacing: 0) {
            if presses {
                Button {
                    if item.edit != nil { draft = item.t ?? ""; writing = true } else { engine.follow(item.key, href: item.href, with: openURL) }
                } label: { words }
                .buttonStyle(.plain)
            } else {
                words
            }
            if item.canRemove {
                Button { engine.takeOut(item) } label: {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(theme.muted)
                        .frame(width: 32, height: 36)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Remove \(item.t ?? "")")
            }
        }
        .background(key ? .clear : item.on == true ? theme.accent.opacity(0.16) : theme.ink.opacity(0.06), in: .capsule)
        .alert("Change this", isPresented: $writing) {
            TextField("Name", text: $draft)
            Button("Cancel", role: .cancel) {}
            Button("Save") { if let edit = item.edit { engine.type(edit, draft) } }
        }
    }

    private var words: some View {
        HStack(spacing: 6) {
            if let tint = Color(css: item.tint) { 
                // A pale colour still has to show on the paper.
                Circle().fill(tint).overlay { if key { Circle().strokeBorder(theme.ink.opacity(0.28), lineWidth: 0.5) } }.frame(width: key ? 9 : 7, height: key ? 9 : 7)
            }
            Text(item.t ?? "")
                .font(key ? .footnote : .subheadline)
                .foregroundStyle(key ? theme.muted : item.on == true ? theme.accent : theme.ink)
                .lineLimit(1)
        }
        .padding(.leading, key ? 0 : Space.m)
        .padding(.trailing, item.canRemove ? 0 : Space.m)
        .frame(minHeight: key ? 22 : 36)
        .contentShape(.rect)
    }
}

// MARK: - Figures in a row

/// Numbers with what they count under them, read at a glance.
struct PageStatsBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard

    private var items: [PageItem] { node.items ?? [] }
    /// Two to three across; four make two rows of two.
    private var across: Int {
        let long = items.contains { ($0.value ?? "").count > 8 || ($0.title ?? "").count > 22 }
        if items.count == 2 || items.count == 4 || long { return 2 }
        return 3
    }

    var body: some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: Space.m, alignment: .topLeading), count: across)
        LazyVGrid(columns: columns, alignment: .leading, spacing: Space.l) {
            ForEach(items) { item in
                VStack(alignment: .leading, spacing: Space.hair) {
                    Text(item.value ?? "")
                        .font(.doc(.title2, weight: .semibold).monospacedDigit())
                        .tracking(Tracking.title)
                        .foregroundStyle(theme.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text((item.title ?? "").marbleAttributed)
                        .font(.footnote)
                        .foregroundStyle(theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                    if let sub = item.sub, !sub.isEmpty {
                        Text(sub.marbleAttributed)
                            .font(.caption)
                            .foregroundStyle(theme.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(insideCard ? 0 : Space.l)
        .modifier(CardSurface(enabled: !insideCard))
    }
}

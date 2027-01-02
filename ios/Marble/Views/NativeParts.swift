import SwiftUI

// The native parts a page is drawn with. Each takes one node of the page's
// tree and hands every gesture back to the page through the engine.

// MARK: - Ticks

/// The round tick of a checklist, as Reminders draws it. It answers on the
/// way down and shows the new state at once; the page's own answer replaces
/// it a moment later.
struct CheckCircle: View {
    let on: Bool
    let action: () -> Void
    @Environment(\.docTheme) private var theme
    @State private var pending: Bool?

    var body: some View {
        let shown = pending ?? on
        Button {
            pending = !shown
            action()
        } label: {
            Image(systemName: shown ? "checkmark.circle.fill" : "circle")
                .font(.system(size: 22, weight: .regular))
                .foregroundStyle(shown ? theme.accent : theme.muted.opacity(0.55))
                .contentTransition(.symbolEffect(.replace))
                .frame(width: 30, height: 30)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: shown)
        .onChange(of: on) { _, _ in pending = nil }
        .accessibilityLabel(shown ? "Done" : "Not done")
        .accessibilityAddTraits(.isToggle)
    }
}

struct CheckLine: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme

    var body: some View {
        HStack(spacing: 10) {
            CheckCircle(on: node.on ?? false) { engine.press(node.key) }
            if node.plainLabel != true {
                Text(node.t ?? "").font(.doc(.body)).foregroundStyle(theme.ink)
            }
            Spacer(minLength: 0)
        }
    }
}

struct ToggleLine: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var pending: Bool?

    var body: some View {
        if node.radio == true {
            Button {
                pending = true
                Task { await engine.act(node.key, "check", true) }
            } label: {
                HStack {
                    Text(node.t ?? "").foregroundStyle(theme.ink)
                    Spacer()
                    if pending ?? node.on ?? false { Image(systemName: "checkmark").foregroundStyle(theme.accent).fontWeight(.semibold) }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .onChange(of: node.on) { _, _ in pending = nil }
        } else {
            Toggle(isOn: Binding(get: { pending ?? node.on ?? false }, set: { value in
                pending = value
                Task { await engine.act(node.key, "check", value) }
            })) {
                FormLabel(title: node.t ?? "", note: node.note)
            }
            .tint(theme.accent)
            .onChange(of: node.on) { _, _ in pending = nil }
        }
    }
}

// MARK: - Lists

struct ListBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var reordering = false

    private var items: [PageItem] { node.items ?? [] }
    private var isChecklist: Bool { items.contains { $0.check != nil || $0.edit != nil } }

    var body: some View {
        if isChecklist {
            VStack(spacing: 0) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    ChecklistRow(item: item, engine: engine, canMove: node.sortable == true, onReorder: { reordering = true })
                    if index < items.count - 1 {
                        Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, item.check != nil ? 52 : 16)
                    }
                }
            }
            .modifier(CardSurface(enabled: !insideCard))
            .sheet(isPresented: $reordering) {
                ReorderSheet(title: "Reorder", rows: items.map { ReorderRow(key: $0.key, title: ($0.t ?? $0.raw ?? "").marblePlain, removable: $0.removable == true) }, engine: engine)
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(node.ordered == true ? "\(index + 1)." : "•")
                            .font(.doc(.body).monospacedDigit())
                            .foregroundStyle(theme.muted)
                            .frame(minWidth: 14, alignment: .trailing)
                        Text((item.t ?? "").marbleAttributed)
                            .font(.doc(.body))
                            .foregroundStyle(theme.ink)
                            .lineSpacing(3)
                            .tint(theme.accent)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }
}

struct ChecklistRow: View {
    let item: PageItem
    let engine: PageEngine
    var canMove: Bool
    var onReorder: () -> Void
    @Environment(\.docTheme) private var theme
    @State private var draft = ""
    @State private var sent = ""
    @FocusState private var focused: Bool

    private var done: Bool { item.check?.on ?? false }

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            if let check = item.check {
                CheckCircle(on: done) {
                    if check.k == "toggle" { Task { await engine.act(check.key, "check", !(check.on ?? false)) } } else { engine.press(check.key) }
                }
            }
            if let edit = item.edit {
                TextField("Item", text: $draft, axis: .vertical)
                    .font(.doc(.body))
                    .foregroundStyle(done ? theme.muted : theme.ink)
                    .strikethrough(done, color: theme.muted)
                    .focused($focused)
                    .tint(theme.accent)
                    .submitLabel(.done)
                    .onAppear { draft = item.raw ?? item.t?.marblePlain ?? ""; sent = draft }
                    .onChange(of: item.raw) { _, raw in if !focused, let raw { draft = raw; sent = raw } }
                    .onChange(of: focused) { _, now in
                        if !now, draft != sent { sent = draft; engine.type(edit, draft) }
                    }
                    .onChange(of: draft) { _, text in
                        // Return ends the line, as it does in Reminders.
                        if text.contains("\n") { draft = text.replacingOccurrences(of: "\n", with: ""); focused = false }
                    }
            } else {
                Text((item.t ?? "").marbleAttributed)
                    .font(.doc(.body))
                    .foregroundStyle(done ? theme.muted : theme.ink)
                    .strikethrough(done, color: theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.leading, item.check != nil ? 10 : 16)
        .padding(.trailing, 16)
        .padding(.vertical, 8)
        .frame(minHeight: 48)
        .contentShape(.rect)
        .contextMenu {
            if canMove { Button("Reorder", systemImage: "arrow.up.arrow.down") { onReorder() } }
            if item.removable == true {
                Button("Delete", systemImage: "trash", role: .destructive) { Task { await engine.act(item.key, "remove") } }
            }
        }
    }
}

/// The card a list of rows sits on: the page's card colour, a hairline, the
/// card's corner. Never a coloured edge.
struct CardSurface: ViewModifier {
    var enabled = true
    @Environment(\.docTheme) private var theme

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            content
                .surface(theme.card, line: theme.line)
                .environment(\.insideCard, true)
        } else {
            content
        }
    }
}

// MARK: - Cards

struct CardsBlock: View {
    let node: PageNode
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard
    @State private var reordering = false

    private var items: [PageItem] { node.items ?? [] }

    /// Two across; a word or a number apiece (a character with its sound, a
    /// key) sits as many across as fit.
    private var columns: [GridItem] {
        let tiny = items.count >= 3 && items.allSatisfy { ($0.title ?? "").count <= 5 && ($0.sub ?? "").count <= 7 && $0.img == nil && $0.check == nil && ($0.chips ?? []).isEmpty && ($0.meta ?? []).isEmpty }
        return tiny ? [GridItem(.adaptive(minimum: 64), spacing: 8)] : [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }
    /// Room for what the fullest of them says, so they stand level and no
    /// tile is mostly empty.
    private var least: CGFloat {
        let facts = items.contains { $0.value != nil || !($0.chips ?? []).isEmpty || !($0.meta ?? []).isEmpty }
        let under = items.map { ($0.sub ?? "").count }.max() ?? 0
        let name = items.map { ($0.title ?? "").count }.max() ?? 0
        return 24 + (name > 18 ? 38 : 20) + (under == 0 ? 0 : under > 44 ? 54 : under > 22 ? 38 : 22) + (facts ? 20 : 0)
    }

    var body: some View {
        Group {
            switch node.layout ?? "list" {
            case "grid":
                LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
                    ForEach(items) { item in CardTile(item: item, engine: engine, openInPage: openInPage, minHeight: least) }
                }
            case "carousel", "row":
                ScrollView(.horizontal, showsIndicators: false) {
                    LazyHStack(alignment: .top, spacing: 12) {
                        ForEach(items) { item in
                            CardTile(item: item, engine: engine, openInPage: openInPage)
                                .frame(width: 200)
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.viewAligned)
                .scrollClipDisabled()
            default:
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                        CardRow(item: item, engine: engine, canMove: node.sortable == true, onReorder: { reordering = true }, openInPage: openInPage)
                        if index < items.count - 1 {
                            Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, item.check != nil || item.img != nil ? 64 : 16)
                        }
                    }
                }
                .modifier(CardSurface(enabled: !insideCard))
            }
        }
        .sheet(isPresented: $reordering) {
            ReorderSheet(title: "Reorder", rows: items.map { ReorderRow(key: $0.key, title: $0.title ?? "", removable: $0.removable == true) }, engine: engine)
        }
    }
}

/// A card as a row: what Mail and Reminders draw. The name, a line under it,
/// small facts, a value at the end, and a chevron when it opens.
struct CardRow: View {
    let item: PageItem
    let engine: PageEngine
    var canMove: Bool
    var onReorder: () -> Void
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme

    private var opens: Bool { !(item.c ?? []).isEmpty }

    var body: some View {
        let row = HStack(alignment: .center, spacing: 12) {
            if let check = item.check {
                CheckCircle(on: check.on ?? false) {
                    if check.k == "toggle" { Task { await engine.act(check.key, "check", !(check.on ?? false)) } } else { engine.press(check.key) }
                }
            } else if let img = item.img {
                RemoteImage(src: img.src, key: img.key)
                    .environment(\.pageEngine, engine)
                    .frame(width: CGFloat(img.w ?? 44), height: CGFloat(img.w ?? 44))
                    .clipShape(.rect(cornerRadius: img.w == nil ? 8 : 0, style: .continuous))
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if let tint = Color(css: item.tint) {
                        Circle().fill(tint).frame(width: 7, height: 7)
                    }
                    // A name the page lets a person change is changed in the
                    // row, unless a tap on the row already opens something.
                    if let edit = item.titleEdit, !opens, item.press != true {
                        InlineField(edit: edit, words: item.titleRaw ?? (item.title ?? "").marblePlain, placeholder: item.titlePh ?? "Name", engine: engine)
                            .font(.doc(.body, weight: .medium))
                            .foregroundStyle(item.check?.on == true || item.struck == true ? theme.muted : theme.ink)
                            .strikethrough(item.struck == true, color: theme.muted)
                    } else {
                        Text((item.title ?? "").marbleAttributed)
                            .font(.doc(.body, weight: .medium))
                            .foregroundStyle(item.check?.on == true || item.struck == true ? theme.muted : theme.ink)
                            .strikethrough(item.check?.on == true || item.struck == true, color: theme.muted)
                            .lineLimit(2)
                    }
                }
                if let edit = item.subEdit, !opens, item.press != true {
                    InlineField(edit: edit, words: item.subRaw ?? (item.sub ?? "").marblePlain, placeholder: item.subPh ?? "Add a line", engine: engine)
                        .font(.doc(.subheadline))
                        .foregroundStyle(theme.muted)
                } else if let sub = item.sub, !sub.isEmpty {
                    Text(sub.marbleAttributed)
                        .font(.doc(.subheadline))
                        .foregroundStyle(theme.muted)
                        .lineLimit(2)
                }
                let facts = (item.chips ?? []) + (item.meta ?? [])
                if !facts.isEmpty {
                    Text(facts.joined(separator: " · "))
                        .font(.caption)
                        .foregroundStyle(theme.muted.opacity(0.85))
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            if let value = item.value {
                Text(value)
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(theme.muted)
            }
            if !opens { RowActs(item: item, engine: engine) }
            if opens || item.press == true {
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(theme.muted.opacity(0.5))
            }
        }
        .padding(.horizontal, Space.l)
        .padding(.vertical, Space.m)
        .frame(minHeight: 52)
        .contentShape(.rect)

        Group {
            if opens {
                NavigationLink {
                    CardDetail(item: item, engine: engine, openInPage: openInPage)
                } label: { row }
                .buttonStyle(RowPress())
            } else if item.press == true {
                Button { engine.press(item.key) } label: { row }
                    .buttonStyle(RowPress())
            } else {
                row
            }
        }
        .contextMenu {
            if canMove { Button("Reorder", systemImage: "arrow.up.arrow.down") { onReorder() } }
            Button("Show in the page", systemImage: "safari") { openInPage(item.key) }
            if item.canRemove {
                Button("Delete", systemImage: "trash", role: .destructive) { engine.takeOut(item) }
            }
        }
    }
}

/// A card as a tile, for a grid or a shelf that scrolls sideways.
struct CardTile: View {
    let item: PageItem
    let engine: PageEngine
    var openInPage: (String?) -> Void
    var minHeight: CGFloat = 96
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        let tile = VStack(alignment: .leading, spacing: 6) {
            if let img = item.img, let small = img.w {
                RemoteImage(src: img.src, key: img.key)
                    .environment(\.pageEngine, engine)
                    .frame(width: CGFloat(small), height: CGFloat(small / max(0.5, min(img.ar ?? 1, 2))))
            } else if let img = item.img {
                RemoteImage(src: img.src, key: img.key)
                    .environment(\.pageEngine, engine)
                    .aspectRatio(max(0.6, min(img.ar ?? 1.5, 2)), contentMode: .fit)
                    .frame(maxWidth: .infinity)
                    .clipShape(.rect(cornerRadius: 10, style: .continuous))
            }
            HStack(alignment: .top, spacing: 6) {
                if let check = item.check {
                    CheckCircle(on: check.on ?? false) { engine.press(check.key) }
                        .padding(.leading, -4)
                }
                Text((item.title ?? "").marbleAttributed)
                    .font(.doc(.subheadline, weight: .semibold))
                    .foregroundStyle(item.struck == true ? theme.muted : theme.ink)
                    .strikethrough(item.struck == true, color: theme.muted)
                    .lineLimit(2)
            }
            if let sub = item.sub, !sub.isEmpty {
                Text(sub.marbleAttributed)
                    .font(.doc(.footnote))
                    .foregroundStyle(theme.muted)
                    .lineLimit(3)
            }
            Spacer(minLength: 0)
            let facts = [item.value].compactMap { $0 } + (item.chips ?? []) + (item.meta ?? [])
            if !facts.isEmpty {
                Text(facts.joined(separator: " · "))
                    .font(.caption2)
                    .foregroundStyle(theme.muted.opacity(0.85))
                    .lineLimit(1)
            }
        }
        .padding(Space.m)
        .frame(maxWidth: .infinity, minHeight: minHeight, alignment: .topLeading)
        .surface(theme.card, line: theme.line)
        .contentShape(.rect(cornerRadius: Radius.card, style: .continuous))

        Group {
            if !(item.c ?? []).isEmpty {
                NavigationLink { CardDetail(item: item, engine: engine, openInPage: openInPage) } label: { tile }
                    .buttonStyle(CardPress())
            } else if item.press == true {
                Button { engine.press(item.key) } label: { tile }
                    .buttonStyle(CardPress())
            } else {
                tile
            }
        }
        .contextMenu {
            ForEach(item.acts ?? []) { act in
                Button(act.t) { engine.follow(act.key, href: act.href, with: openURL) }
            }
            Button("Show in the page", systemImage: "safari") { openInPage(item.key) }
            if item.canRemove {
                Button("Delete", systemImage: "trash", role: .destructive) { engine.takeOut(item) }
            }
        }
    }
}

/// The screen a card opens to: everything the card holds, with the parts the
/// row already showed written in full and editable where the page allows.
struct CardDetail: View {
    let item: PageItem
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Blocks(nodes: item.c ?? [], engine: engine, depth: 1, openInPage: openInPage)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(theme.paper.ignoresSafeArea())
        .navigationTitle((item.title ?? "").marblePlain)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Show in the page", systemImage: "safari") { openInPage(item.key) }
                    if item.canRemove {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            engine.takeOut(item)
                            dismiss()
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis")
                }
            }
        }
    }
}

// MARK: - Boards

/// A board's columns as pages that snap, each one a list of cards: on a
/// phone, one column at a time is the whole board, held in one hand.
struct BoardBlock: View {
    let node: PageNode
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 12) {
                ForEach(node.items ?? []) { column in
                    let cards = column.c?.first { $0.k == "cards" }
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(column.title ?? "")
                                .font(.headline)
                                .foregroundStyle(theme.ink)
                            Text("\(cards?.items?.count ?? 0)")
                                .font(.subheadline.monospacedDigit())
                                .foregroundStyle(theme.muted)
                            Spacer()
                        }
                        .padding(.horizontal, 4)
                        if let cards {
                            VStack(spacing: 8) {
                                ForEach(cards.items ?? []) { card in
                                    CardTile(item: card, engine: engine, openInPage: openInPage, minHeight: 0)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                        }
                        // What the column itself offers: a card to add, a
                        // word about being empty.
                        let own = (column.c ?? []).filter { $0.k == "button" || ($0.k == "text" && !$0.isHeading && $0.t != column.title) }
                        if !own.isEmpty { Blocks(nodes: own, engine: engine, depth: 2, openInPage: openInPage) }
                    }
                    .padding(Space.s + 2)
                    .background(theme.ink.opacity(0.04), in: .rect(cornerRadius: Radius.card + 4, style: .continuous))
                    .containerRelativeFrame(.horizontal) { width, _ in width * 0.84 }
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.viewAligned)
        .scrollClipDisabled()
    }
}

// MARK: - Choices and buttons

struct ChooseBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var pending: String?

    private var options: [PageOption] { node.opts ?? [] }
    private var current: String { pending ?? options.first(where: { $0.on == true })?.id ?? "" }
    private var fitsSegments: Bool { options.count <= 4 && options.reduce(0) { $0 + $1.t.count } <= 34 }

    var body: some View {
        if fitsSegments {
            Picker("", selection: Binding(get: { current }, set: { choose($0) })) {
                ForEach(options) { option in Text(option.t).tag(option.id) }
            }
            .pickerStyle(.segmented)
            .sensoryFeedback(.selection, trigger: current)
            .onChange(of: options.first(where: { $0.on == true })?.id) { _, _ in pending = nil }
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(options) { option in
                        let on = option.id == current
                        Button { choose(option.id) } label: {
                            Text(option.t)
                                .font(.subheadline.weight(on ? .semibold : .regular))
                                .padding(.horizontal, 14)
                                .frame(minHeight: 36)
                                .foregroundStyle(on ? theme.paper : theme.ink)
                                .background(on ? theme.ink : theme.ink.opacity(0.06), in: .capsule)
                                .contentShape(.capsule)
                        }
                        .buttonStyle(.plain)
                        .animation(Motion.colour, value: on)
                    }
                }
            }
            .scrollClipDisabled()
            .sensoryFeedback(.selection, trigger: current)
            .onChange(of: options.first(where: { $0.on == true })?.id) { _, _ in pending = nil }
        }
    }

    private func choose(_ id: String) {
        guard id != current else { return }
        pending = id
        if let key = options.first(where: { $0.id == id })?.key { engine.press(key) }
    }
}

struct ButtonRow: View {
    let nodes: [PageNode]
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.openURL) private var openURL

    var body: some View {
        // A toolbar's worth of buttons would fill the screen: the first few
        // stay, and the rest are one tap away.
        // Keys (a number pad, letters) are only any use all at once.
        let keys = nodes.allSatisfy { ($0.t ?? "").count <= 2 && $0.img == nil }
        let shown = nodes.count > 6 && !keys ? Array(nodes.prefix(4)) : nodes
        FlowLayout(spacing: 8) {
            ForEach(shown) { node in
                Button { engine.follow(node.key, href: node.href, with: openURL) } label: { ButtonFace(node: node) }
                    .buttonStyle(PillButton(filled: node.prominent == true, on: node.on == true))
                    .disabled(node.off == true)
                    .accessibilityLabel(node.name ?? node.t ?? "")
            }
            if shown.count < nodes.count {
                ButtonMenu(nodes: Array(nodes.dropFirst(shown.count)), engine: engine, title: "More")
            }
        }
    }
}

/// Lays children in lines, wrapping to the next line when one is full.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    /// A child's own size, or what it makes of a whole line when it is wider
    /// than one.
    private static func size(_ view: LayoutSubview, in width: CGFloat) -> CGSize {
        let own = view.sizeThatFits(.unspecified)
        guard width.isFinite, own.width > width else { return own }
        let fitted = view.sizeThatFits(ProposedViewSize(width: width, height: nil))
        return CGSize(width: min(fitted.width, width), height: fitted.height)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = Self.size(view, in: width)
            if x > 0, x + size.width > width + 0.5 { x = 0; y += line + spacing; line = 0 }
            x += size.width + spacing
            line = max(line, size.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + line)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for view in subviews {
            let size = Self.size(view, in: bounds.width)
            if x > bounds.minX, x + size.width > bounds.maxX + 0.5 { x = bounds.minX; y += line + spacing; line = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            line = max(line, size.height)
        }
    }
}

// MARK: - Fields

/// What a control is called, with its hint under it, as a form row says it.
struct FormLabel: View {
    let title: String
    var note: String? = nil
    @Environment(\.docTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: Space.hair) {
            Text(title)
                .font(.body)
                .foregroundStyle(theme.ink)
            if let note, !note.isEmpty {
                Text(note)
                    .font(.footnote)
                    .foregroundStyle(theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Two or more controls in a row, drawn as Settings draws a form: one card,
/// a row each, the name on the left and the value on the right, a hint
/// under the name.
struct FormBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard

    var body: some View {
        let rows = node.c ?? []
        VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                FormRow(node: row, engine: engine)
                    .padding(.horizontal, insideCard ? 0 : Space.l)
                if index < rows.count - 1 {
                    Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, insideCard ? 0 : Space.l)
                }
            }
        }
        .modifier(CardSurface(enabled: !insideCard))
    }
}

struct FormRow: View {
    let node: PageNode
    let engine: PageEngine

    var body: some View {
        Group {
            switch node.k {
            case "field": FieldBlock(node: node, engine: engine, inline: true)
            case "menu": MenuBlock(node: node, engine: engine)
            case "toggle": ToggleLine(node: node, engine: engine)
            case "slider": SliderBlock(node: node, engine: engine)
            default: NodeView(node: node, engine: engine, depth: 1, openInPage: { _ in })
            }
        }
        .padding(.vertical, Space.s + 2)
        .frame(minHeight: 48)
    }
}

struct FieldBlock: View {
    let node: PageNode
    let engine: PageEngine
    /// A row of a form: the name on the left, the value on the right.
    var inline = false
    @Environment(\.docTheme) private var theme
    @State private var draft = ""
    @State private var sent = ""
    @FocusState private var focused: Bool

    var body: some View {
        Group {
            if let kind = DateField.Kind(node.type) {
                DateField(node: node, engine: engine, kind: kind)
            } else if inline && node.multi != true {
                HStack(alignment: .firstTextBaseline, spacing: Space.m) {
                    FormLabel(title: node.t ?? "", note: node.note)
                        .layoutPriority(1)
                    Spacer(minLength: Space.s)
                    entry
                        .multilineTextAlignment(.trailing)
                    unitLabel
                }
                .tint(theme.accent)
            } else {
                stacked
            }
        }
        .onAppear { draft = node.val ?? ""; sent = draft }
        .onChange(of: node.val) { _, value in if !focused, let value { draft = value; sent = value } }
        .onChange(of: focused) { _, now in if !now { commit() } }
    }

    /// Where the words go, set in the page's ink.
    private var entry: some View {
        Group {
            if node.multi == true {
                TextField(prompt, text: $draft, axis: .vertical).lineLimit(3...10)
            } else {
                TextField(prompt, text: $draft)
                    .keyboardType(keyboard)
                    .textContentType(node.type == "email" ? .emailAddress : nil)
                    .textInputAutocapitalization(capitalised ? .sentences : .never)
                    .autocorrectionDisabled(!capitalised)
                    .submitLabel(.done)
                    .onSubmit { commit() }
            }
        }
        .focused($focused)
        .font(.body)
        .foregroundStyle(theme.ink)
        .accessibilityLabel(node.name ?? node.t ?? "")
    }

    @ViewBuilder
    private var unitLabel: some View {
        if let unit = node.unit, !unit.isEmpty {
            Text(unit)
                .font(.body)
                .foregroundStyle(theme.muted)
                .accessibilityHidden(true)
        }
    }

    private var stacked: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let label = node.t, !label.isEmpty {
                Text(label).font(.footnote.weight(.medium)).foregroundStyle(theme.muted)
            }
            HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                entry
                unitLabel
            }
            .tint(theme.accent)
            .padding(.horizontal, Space.m)
            .padding(.vertical, Space.m)
            .background(theme.card, in: .rect(cornerRadius: Radius.field, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radius.field, style: .continuous).strokeBorder(focused ? theme.accent : theme.line, lineWidth: focused ? 1.5 : 0.5))
            .animation(Motion.colour, value: focused)
            if let note = node.note, !note.isEmpty {
                Text(note).font(.footnote).foregroundStyle(theme.muted)
            }
        }
    }

    /// What an empty field shows: the page's own words, else whether it can
    /// stay empty, as the system's forms say it.
    private var prompt: String {
        if let ph = node.ph, !ph.isEmpty { return ph }
        if inline { return node.req == true ? "Required" : "Optional" }
        return ""
    }

    /// Prose gets capitals and spelling; names, numbers and addresses don't.
    private var capitalised: Bool {
        switch node.type {
        case "email", "url", "number", "tel", "search", "password": return false
        default: return true
        }
    }

    private var keyboard: UIKeyboardType {
        switch node.type {
        case "email": return .emailAddress
        case "number": return .decimalPad
        case "url": return .URL
        case "tel": return .phonePad
        case "search": return .webSearch
        default: return .default
        }
    }

    private func commit() {
        guard draft != sent else { return }
        sent = draft
        engine.type(node.key, draft)
    }
}

/// A date or a time, chosen the way iOS chooses one rather than typed as
/// "2026-12-03". An empty one offers to be set; one that may be empty can be
/// cleared again. What is chosen goes to the page's own field as the page
/// writes it, a moment after the wheel stops.
struct DateField: View {
    enum Kind {
        case date, time, both

        init?(_ type: String?) {
            switch type {
            case "date": self = .date
            case "time": self = .time
            case "datetime-local": self = .both
            default: return nil
            }
        }
    }

    let node: PageNode
    let engine: PageEngine
    let kind: Kind
    @Environment(\.docTheme) private var theme
    @State private var value: Date?
    @State private var settle: Task<Void, Never>?

    var body: some View {
        HStack(alignment: .center, spacing: Space.m) {
            FormLabel(title: node.t ?? "", note: node.note)
                .layoutPriority(1)
            Spacer(minLength: Space.s)
            if let current = value {
                DatePicker("", selection: Binding(get: { current }, set: { choose($0) }), displayedComponents: components)
                    .labelsHidden()
                if node.req != true {
                    Button {
                        settle?.cancel()
                        value = nil
                        engine.type(node.key, "")
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.body)
                            .foregroundStyle(theme.muted.opacity(0.5))
                            .frame(width: 28, height: 44)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear \(node.t ?? "")")
                }
            } else {
                Button(kind == .time ? "Add a time" : "Add a date") {
                    let now = Date()
                    value = now
                    engine.type(node.key, Self.format(now, kind))
                }
                .font(.subheadline.weight(.medium))
                .fixedSize()
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .controlSize(.small)
            }
        }
        .tint(theme.accent)
        .animation(Motion.settle, value: value == nil)
        .onAppear { value = Self.parse(node.val, kind) }
        .onChange(of: node.val) { _, now in
            if settle == nil { value = Self.parse(now, kind) }
        }
    }

    private var components: DatePickerComponents {
        switch kind {
        case .date: return [.date]
        case .time: return [.hourAndMinute]
        case .both: return [.date, .hourAndMinute]
        }
    }

    private func choose(_ date: Date) {
        value = date
        settle?.cancel()
        settle = Task {
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled else { return }
            engine.type(node.key, Self.format(date, kind))
            settle = nil
        }
    }

    private static func formatter(_ pattern: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.dateFormat = pattern
        return f
    }

    static func parse(_ text: String?, _ kind: Kind) -> Date? {
        guard let text, !text.isEmpty else { return nil }
        let patterns: [String]
        switch kind {
        case .date: patterns = ["yyyy-MM-dd"]
        case .time: patterns = ["HH:mm", "HH:mm:ss"]
        case .both: patterns = ["yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss"]
        }
        for pattern in patterns {
            if let date = formatter(pattern).date(from: text) { return date }
        }
        return nil
    }

    static func format(_ date: Date, _ kind: Kind) -> String {
        switch kind {
        case .date: return formatter("yyyy-MM-dd").string(from: date)
        case .time: return formatter("HH:mm").string(from: date)
        case .both: return formatter("yyyy-MM-dd'T'HH:mm").string(from: date)
        }
    }
}

struct MenuBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var pending: String?

    var body: some View {
        HStack(alignment: .center, spacing: Space.m) {
            FormLabel(title: node.t?.isEmpty == false ? node.t! : "Choose", note: node.note)
                .layoutPriority(1)
            Spacer(minLength: Space.s)
            Picker(node.t ?? "", selection: Binding(get: { pending ?? node.sel ?? "" }, set: { value in
                pending = value
                Task { await engine.act(node.key, "value", value) }
            })) {
                ForEach(node.opts ?? []) { option in Text(option.t).tag(option.v ?? option.t) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .tint(theme.accent)
        }
        .sensoryFeedback(.selection, trigger: pending)
        .onChange(of: node.sel) { _, _ in pending = nil }
    }
}

struct SliderBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var value: Double = 0

    var body: some View {
        VStack(alignment: .leading, spacing: Space.xs) {
            if let label = node.t, !label.isEmpty {
                HStack(alignment: .firstTextBaseline) {
                    Text(label).font(.body).foregroundStyle(theme.ink)
                    Spacer()
                    Text(value.formatted(.number.precision(.fractionLength(0...2))) + (node.unit.map { " \($0)" } ?? ""))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(theme.muted)
                        .contentTransition(.numericText(value: value))
                }
            }
            let low = node.min ?? 0
            let high = Swift.max(node.max ?? 100, low + 0.0001)
            Slider(value: $value, in: low...high, step: node.step ?? 1, onEditingChanged: { editing in
                if !editing { Task { await engine.act(node.key, "value", String(value)) } }
            })
            .tint(theme.accent)
            if let note = node.note, !note.isEmpty {
                Text(note).font(.footnote).foregroundStyle(theme.muted)
            }
        }
        .onAppear { value = node.num ?? 0 }
        .onChange(of: node.num) { _, now in if let now { value = now } }
    }
}

// MARK: - Pictures and islands

struct RemoteImage: View {
    let src: String
    /// The page's own element for it. A file this phone can't read by itself
    /// (a drawing in the page, one behind a sign-in) is taken from the page.
    var key: String? = nil
    @Environment(\.docTheme) private var theme
    @Environment(\.pageEngine) private var engine
    @State private var taken: UIImage?

    /// It fills the box it is given, and is never wider than that box: a
    /// picture of another shape than expected would push the page off screen.
    var body: some View {
        Color.clear.overlay { picture }.clipped()
    }

    @ViewBuilder
    private var picture: some View {
        if src.isEmpty {
            // A drawing in the page has no file. It is taken again when the
            // page changes, and the last one stands until then.
            Group {
                if let taken { Image(uiImage: taken).resizable().scaledToFit() } else { Color.clear }
            }
            .task(id: engine?.revision ?? 0) {
                try? await Task.sleep(for: .milliseconds(200))
                guard !Task.isCancelled, let key, let engine, let image = await engine.shot(of: key) else { return }
                taken = image
            }
        } else {
            AsyncImage(url: URL(string: src), transaction: Transaction(animation: Motion.colour)) { phase in
                switch phase {
                case .success(let image): image.resizable().scaledToFill()
                case .failure:
                    if let taken {
                        Image(uiImage: taken).resizable().scaledToFill()
                    } else {
                        blank.task(id: src) { if let key, let engine { taken = await engine.shot(of: key) } }
                    }
                default: blank
                }
            }
        }
    }

    private var blank: some View { Rectangle().fill(theme.ink.opacity(0.06)) }
}

private struct PageEngineKey: EnvironmentKey { static let defaultValue: PageEngine? = nil }

extension EnvironmentValues {
    /// The page being drawn, for the few parts that ask it for a picture.
    var pageEngine: PageEngine? {
        get { self[PageEngineKey.self] }
        set { self[PageEngineKey.self] = newValue }
    }
}

struct PictureBlock: View {
    let node: PageNode
    let engine: PageEngine
    var body: some View {
        RemoteImage(src: node.src ?? "", key: node.key)
            .environment(\.pageEngine, engine)
            .aspectRatio(node.ar ?? 1.5, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .clipShape(.rect(cornerRadius: 12, style: .continuous))
            .accessibilityLabel(node.alt ?? "")
    }
}

/// A part with no native counterpart (a chart, a canvas, a drawing): shown
/// as a picture of the live page's own drawing, and opened in the page.
///
/// A live one (a month, a crossword) is drawn that way on purpose, because its
/// shape is what it says: a tap on it lands on the page where the finger did,
/// and the corner button opens it in the page.
struct IslandBlock: View {
    let node: PageNode
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @State private var shot: UIImage?
    @State private var size = CGSize.zero

    private var taps: Bool { node.live == true && !(node.holds ?? []).isEmpty }

    var body: some View {
        picture
            .task(id: engine.revision) {
                try? await Task.sleep(for: .milliseconds(250))
                guard !Task.isCancelled else { return }
                if let image = await engine.shot(of: node.key) { shot = image }
            }
    }

    @ViewBuilder
    private var picture: some View {
        if node.live == true {
            drawing
                .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
                .contentShape(.rect)
                .gesture(SpatialTapGesture().onEnded { tap in
                    guard taps, size.width > 1, size.height > 1 else { openInPage(node.key); return }
                    let at: [String: Any] = ["x": Double(tap.location.x / size.width), "y": Double(tap.location.y / size.height)]
                    Task { await engine.act(node.key, "tap", at) }
                })
                .accessibilityElement()
                .accessibilityLabel(node.said?.isEmpty == false ? node.said! : (node.t ?? "Drawing"))
                .accessibilityAction(named: "Open in the page") { openInPage(node.key) }
                .contextMenu {
                    Button("Show in the page", systemImage: "safari") { openInPage(node.key) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            closed
        }
    }

    private var small: CGFloat? {
        guard let wide = node.iw, wide < 220 else { return nil }
        return CGFloat(wide)
    }

    /// The page's own drawing, as large as the page drew it.
    private var drawing: some View {
        Group {
            if let shot {
                Image(uiImage: shot).resizable().scaledToFit()
            } else {
                Rectangle()
                    .fill(theme.ink.opacity(0.04))
                    .aspectRatio(Swift.max(0.12, (node.iw ?? 4) / Swift.max(node.ih ?? 3, 1)), contentMode: .fit)
            }
        }
        // A small one (a key's five dots) keeps the size the page gave it.
        .frame(maxWidth: small ?? .infinity)
        // Only enough to soften it: a grid's last square reaches the corner.
        .clipShape(.marble(4))
    }

    private var closed: some View {
        Button { openInPage(node.key) } label: {
            ZStack(alignment: .bottomTrailing) {
                if let shot {
                    Image(uiImage: shot)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity)
                } else {
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(theme.ink.opacity(0.04))
                        .aspectRatio(max(0.75, (node.iw ?? 4) / Swift.max(node.ih ?? 3, 1)), contentMode: .fit)
                        .overlay {
                            Image(systemName: "chart.xyaxis.line").font(.title2).foregroundStyle(theme.muted.opacity(0.5))
                        }
                }
                Label("Open", systemImage: "arrow.up.left.and.arrow.down.right")
                    .labelStyle(.iconOnly)
                    .font(.footnote.weight(.semibold))
                    .padding(8)
                    .background(.regularMaterial, in: .circle)
                    .padding(8)
            }
            .clipShape(.rect(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(theme.line, lineWidth: 0.5))
        }
        .buttonStyle(CardPress())
        .accessibilityLabel(node.t?.isEmpty == false ? node.t! : "Drawing, opens in the page")
    }
}

// MARK: - Tables

struct TableBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard

    private var columns: Int { Swift.max(node.head?.count ?? 0, node.rows?.map(\.cells.count).max() ?? 0) }
    private var head: [String]? { (node.head ?? []).contains(where: { !$0.isEmpty }) ? node.head : nil }

    var body: some View {
        if columns <= 2, head == nil {
            pairs.modifier(CardSurface(enabled: !insideCard))
        } else {
            // A table wraps its words to fit the screen. It scrolls sideways
            // only when the longest word of every column can't stand side by
            // side.
            ViewThatFits(in: .horizontal) {
                grid(roomy: false)
                ScrollView(.horizontal, showsIndicators: false) { grid(roomy: true) }
            }
            .modifier(CardSurface(enabled: !insideCard))
        }
    }

    /// Two columns read as a name and its value, as Settings lists them.
    private var pairs: some View {
        VStack(spacing: 0) {
            let rows = node.rows ?? []
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    if let first = row.cells.first {
                        CellView(cell: first, engine: engine)
                            .font(.doc(.body))
                            .foregroundStyle(theme.ink)
                    }
                    Spacer(minLength: 12)
                    if row.cells.count > 1 {
                        CellView(cell: row.cells[1], engine: engine)
                            .font(.doc(.body))
                            .foregroundStyle(theme.muted)
                            .multilineTextAlignment(.trailing)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 11)
                if index < rows.count - 1 {
                    Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, 16)
                }
            }
        }
    }

    private func grid(roomy: Bool) -> some View {
        let rows = node.rows ?? []
        return TableLayout(narrowest: narrowest, roomy: roomy) {
            if let head {
                ForEach(0..<columns, id: \.self) { column in
                    Text(head.indices.contains(column) ? head[column] : "")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(theme.muted)
                }
                Rectangle().fill(theme.line)
            }
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                ForEach(0..<columns, id: \.self) { column in
                    Group {
                        if row.cells.indices.contains(column) {
                            CellView(cell: row.cells[column], engine: engine)
                        } else {
                            Color.clear.frame(width: 1, height: 1)
                        }
                    }
                    .font(.doc(.subheadline))
                    .foregroundStyle(theme.ink)
                }
                Rectangle().fill(index < rows.count - 1 ? theme.line : .clear)
            }
        }
        .padding(.horizontal, Space.m)
        .padding(.vertical, Space.s)
    }

    /// The least each column can be without breaking a word.
    private var narrowest: [CGFloat] {
        func word(_ text: String, _ letter: CGFloat) -> CGFloat {
            let longest = text.split(whereSeparator: { $0 == " " || $0 == "\n" }).map(\.count).max() ?? 0
            return Swift.min(CGFloat(longest) * letter + 3, 150)
        }
        return (0..<columns).map { column in
            var least: CGFloat = 20
            if let head, head.indices.contains(column) { least = Swift.max(least, word(head[column], 7.3)) }
            for row in node.rows ?? [] where row.cells.indices.contains(column) {
                let cell = row.cells[column]
                var width = word(cell.t.marblePlain, 7.8)
                if cell.edit != nil { width = Swift.max(width + 5, 44) }
                for part in cell.c ?? [] {
                    switch part.k {
                    case "check": width += 34
                    case "toggle": width += 52
                    case "button": width += CGFloat((part.t ?? "").count) * 7.5 + 28
                    case "rate": width += CGFloat((part.opts ?? []).count) * 24
                    default: width += 72
                    }
                }
                least = Swift.max(least, width)
            }
            return least
        }
    }
}

/// Columns as wide as their words ask, shared out fairly when they ask for
/// more than there is. Each row is its cells and then the hairline under it.
struct TableLayout: Layout {
    let narrowest: [CGFloat]
    /// Scrolled sideways: every column gets the width it would like.
    let roomy: Bool
    private let gap: CGFloat = 11
    private let pad: CGFloat = 9

    private func widths(_ subviews: Subviews, in width: CGFloat?) -> [CGFloat] {
        let count = narrowest.count
        guard count > 0 else { return [] }
        let gaps = gap * CGFloat(count - 1)
        var like = narrowest
        for (index, view) in subviews.enumerated() where index % (count + 1) < count {
            let column = index % (count + 1)
            like[column] = Swift.max(like[column], Swift.min(view.sizeThatFits(.unspecified).width, 260))
        }
        if roomy { return like }
        guard let width, width.isFinite else { return narrowest }
        let least = narrowest.reduce(0, +)
        let spare = Swift.max(0, width - gaps - least)
        let asks = zip(like, narrowest).map { $0 - $1 }
        let asked = asks.reduce(0, +)
        if asked <= spare {
            let more = (spare - asked) / CGFloat(count)
            return like.map { $0 + more }
        }
        // Short asks are met in full first; what is left goes to the long
        // ones, which wrap either way.
        var left = spare
        var given = narrowest
        let order = asks.indices.sorted { asks[$0] < asks[$1] }
        for (place, column) in order.enumerated() {
            let share = Swift.min(asks[column], left / CGFloat(order.count - place))
            given[column] += share
            left -= share
        }
        return given
    }

    private func heights(_ subviews: Subviews, _ widths: [CGFloat]) -> [CGFloat] {
        let step = widths.count + 1
        return stride(from: 0, to: subviews.count, by: step).map { start in
            (0..<widths.count).reduce(0) { tallest, column in
                guard subviews.indices.contains(start + column) else { return tallest }
                return Swift.max(tallest, subviews[start + column].sizeThatFits(ProposedViewSize(width: widths[column], height: nil)).height)
            } + pad * 2
        }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let columns = widths(subviews, in: proposal.width)
        guard !columns.isEmpty else { return .zero }
        return CGSize(width: columns.reduce(0, +) + gap * CGFloat(columns.count - 1), height: heights(subviews, columns).reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let columns = widths(subviews, in: roomy ? nil : bounds.width)
        guard !columns.isEmpty else { return }
        let step = columns.count + 1
        var y = bounds.minY
        for (row, height) in heights(subviews, columns).enumerated() {
            var x = bounds.minX
            for (column, width) in columns.enumerated() where subviews.indices.contains(row * step + column) {
                subviews[row * step + column].place(at: CGPoint(x: x, y: y + height / 2), anchor: .leading, proposal: ProposedViewSize(width: width, height: height - pad * 2))
                x += width + gap
            }
            y += height
            if subviews.indices.contains(row * step + columns.count) {
                subviews[row * step + columns.count].place(at: CGPoint(x: bounds.minX, y: y - 0.5), proposal: ProposedViewSize(width: bounds.width, height: 0.5))
            }
        }
    }
}

/// A cell: its words, changed in place where the page allows it, and any
/// control the page sets in it.
struct CellView: View {
    let cell: PageCell
    let engine: PageEngine

    var body: some View {
        let parts = cell.c ?? []
        HStack(spacing: Space.s) {
            ForEach(parts.filter { $0.k == "check" }) { CompactPart(node: $0, engine: engine, bare: true) }
            if let edit = cell.edit {
                InlineField(edit: edit, words: cell.raw ?? cell.t.marblePlain, placeholder: "–", engine: engine)
                    .frame(minWidth: 44)
            } else if !cell.t.isEmpty {
                Text(cell.t.marbleAttributed)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(parts.filter { $0.k != "check" }) { CompactPart(node: $0, engine: engine, bare: true) }
        }
    }
}

// MARK: - Reordering

struct ReorderRow: Identifiable, Hashable {
    let key: String
    let title: String
    let removable: Bool
    var id: String { key }
}

/// A list's rows in Edit mode: drag to reorder, delete with the red button.
/// Each change is filed as the page's own move or remove.
struct ReorderSheet: View {
    let title: String
    @State var rows: [ReorderRow]
    let engine: PageEngine
    @Environment(\.dismiss) private var dismiss
    @Environment(\.docTheme) private var theme

    var body: some View {
        NavigationStack {
            List {
                ForEach(rows) { row in
                    Text(row.title.isEmpty ? "Untitled" : row.title)
                        .deleteDisabled(!row.removable)
                }
                .onMove { from, to in
                    guard let index = from.first else { return }
                    let moving = rows[index]
                    rows.move(fromOffsets: from, toOffset: to)
                    let at = rows.firstIndex(of: moving) ?? 0
                    let before = at + 1 < rows.count ? rows[at + 1].key : nil
                    Task { await engine.act(moving.key, "move", before) }
                }
                .onDelete { offsets in
                    for index in offsets {
                        let key = rows[index].key
                        Task { await engine.act(key, "remove") }
                    }
                    rows.remove(atOffsets: offsets)
                }
            }
            .environment(\.editMode, .constant(.active))
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .tint(theme.accent)
        .presentationDetents([.medium, .large])
    }
}

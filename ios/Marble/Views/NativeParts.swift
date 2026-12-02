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
                Text(node.t ?? "").font(.doc(.body, serif: theme.serif)).foregroundStyle(theme.ink)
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
                Text(node.t ?? "").font(.doc(.body, serif: theme.serif)).foregroundStyle(theme.ink)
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
                            .font(.doc(.body, serif: theme.serif).monospacedDigit())
                            .foregroundStyle(theme.muted)
                            .frame(minWidth: 14, alignment: .trailing)
                        Text((item.t ?? "").marbleAttributed)
                            .font(.doc(.body, serif: theme.serif))
                            .foregroundStyle(theme.ink)
                            .lineSpacing(theme.serif ? 4 : 2)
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
                    .font(.doc(.body, serif: theme.serif))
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
                    .font(.doc(.body, serif: theme.serif))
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
/// drive's twelve-to-fourteen corner. Never a coloured edge.
struct CardSurface: ViewModifier {
    var enabled = true
    @Environment(\.docTheme) private var theme

    @ViewBuilder
    func body(content: Content) -> some View {
        if enabled {
            content
                .background(theme.card, in: .rect(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(theme.line, lineWidth: 0.5))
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

    var body: some View {
        Group {
            switch node.layout ?? "list" {
            case "grid":
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], alignment: .leading, spacing: 12) {
                    ForEach(items) { item in CardTile(item: item, engine: engine, openInPage: openInPage) }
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
                RemoteImage(src: img.src)
                    .frame(width: 44, height: 44)
                    .clipShape(.rect(cornerRadius: 8))
            }
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if let tint = Color(css: item.tint) {
                        Circle().fill(tint).frame(width: 7, height: 7)
                    }
                    Text((item.title ?? "").marbleAttributed)
                        .font(.doc(.body, serif: theme.serif, weight: .semibold))
                        .foregroundStyle(item.check?.on == true ? theme.muted : theme.ink)
                        .strikethrough(item.check?.on == true, color: theme.muted)
                        .lineLimit(2)
                }
                if let sub = item.sub, !sub.isEmpty {
                    Text(sub.marbleAttributed)
                        .font(.doc(.subheadline, serif: theme.serif))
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
            if opens || item.press == true {
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(theme.muted.opacity(0.5))
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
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
            Button("Show in Page", systemImage: "safari") { openInPage(item.key) }
            if item.removable == true {
                Button("Delete", systemImage: "trash", role: .destructive) { Task { await engine.act(item.key, "remove") } }
            }
        }
    }
}

/// A row answers a press in colour, on the way down, and never pops.
struct RowPress: ButtonStyle {
    @Environment(\.docTheme) private var theme
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? theme.ink.opacity(0.06) : .clear)
            .animation(.easeOut(duration: 0.1), value: configuration.isPressed)
    }
}

/// A card as a tile, for a grid or a shelf that scrolls sideways.
struct CardTile: View {
    let item: PageItem
    let engine: PageEngine
    var openInPage: (String?) -> Void
    var minHeight: CGFloat = 96
    @Environment(\.docTheme) private var theme

    var body: some View {
        let tile = VStack(alignment: .leading, spacing: 6) {
            if let img = item.img {
                RemoteImage(src: img.src)
                    .aspectRatio(max(0.6, min(img.ar ?? 1.5, 2)), contentMode: .fill)
                    .frame(maxWidth: .infinity)
                    .clipShape(.rect(cornerRadius: 10))
            }
            HStack(alignment: .top, spacing: 6) {
                if let check = item.check {
                    CheckCircle(on: check.on ?? false) { engine.press(check.key) }
                        .padding(.leading, -4)
                }
                Text((item.title ?? "").marbleAttributed)
                    .font(.doc(.subheadline, serif: theme.serif, weight: .semibold))
                    .foregroundStyle(theme.ink)
                    .lineLimit(2)
            }
            if let sub = item.sub, !sub.isEmpty {
                Text(sub.marbleAttributed)
                    .font(.doc(.footnote, serif: theme.serif))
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
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: minHeight, alignment: .topLeading)
        .background(theme.card, in: .rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(theme.line, lineWidth: 0.5))
        .contentShape(.rect(cornerRadius: 14))

        Group {
            if !(item.c ?? []).isEmpty {
                NavigationLink { CardDetail(item: item, engine: engine, openInPage: openInPage) } label: { tile }
                    .buttonStyle(TilePress())
            } else if item.press == true {
                Button { engine.press(item.key) } label: { tile }
                    .buttonStyle(TilePress())
            } else {
                tile
            }
        }
        .contextMenu {
            Button("Show in Page", systemImage: "safari") { openInPage(item.key) }
            if item.removable == true {
                Button("Delete", systemImage: "trash", role: .destructive) { Task { await engine.act(item.key, "remove") } }
            }
        }
    }
}

/// A tile is shaped like a thing you can press, so it gives a little.
struct TilePress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.8), value: configuration.isPressed)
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
                    Button("Show in Page", systemImage: "safari") { openInPage(item.key) }
                    if item.removable == true {
                        Button("Delete", systemImage: "trash", role: .destructive) {
                            Task { await engine.act(item.key, "remove") }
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
            LazyHStack(alignment: .top, spacing: 12) {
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
                                }
                            }
                        }
                    }
                    .padding(10)
                    .background(theme.ink.opacity(0.04), in: .rect(cornerRadius: 16))
                    .containerRelativeFrame(.horizontal) { width, _ in width * 0.82 }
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
                                .padding(.vertical, 7)
                                .foregroundStyle(on ? theme.paper : theme.ink)
                                .background(on ? theme.ink : theme.ink.opacity(0.06), in: .capsule)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .scrollClipDisabled()
            .onChange(of: options.first(where: { $0.on == true })?.id) { _, _ in pending = nil }
        }
    }

    private func choose(_ id: String) {
        pending = id
        if let key = options.first(where: { $0.id == id })?.key { engine.press(key) }
    }
}

struct ButtonRow: View {
    let nodes: [PageNode]
    let engine: PageEngine
    @Environment(\.docTheme) private var theme

    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(nodes) { node in
                Button {
                    if let href = node.href, let url = URL(string: href), !href.hasPrefix("marble-act") {
                        UIApplication.shared.open(url)
                    } else {
                        engine.press(node.key)
                    }
                } label: {
                    if let symbol = node.run == true ? "play.fill" : (node.adds == true ? "plus" : ActionSymbol.of(node.t ?? "")) {
                        Label(node.t ?? "", systemImage: symbol)
                    } else {
                        Text(node.t ?? "")
                    }
                }
                .font(.subheadline.weight(.medium))
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .tint(node.prominent == true || node.on == true ? theme.accent : theme.ink)
                .disabled(node.off == true)
            }
        }
    }
}

/// Lays children in lines, wrapping to the next line when one is full.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width { x = 0; y += line + spacing; line = 0 }
            x += size.width + spacing
            line = max(line, size.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + line)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, line: CGFloat = 0
        for view in subviews {
            let size = view.sizeThatFits(.unspecified)
            if x > bounds.minX, x + size.width > bounds.maxX { x = bounds.minX; y += line + spacing; line = 0 }
            view.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            line = max(line, size.height)
        }
    }
}

// MARK: - Fields

struct FieldBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var draft = ""
    @State private var sent = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let label = node.t, !label.isEmpty {
                Text(label).font(.footnote.weight(.medium)).foregroundStyle(theme.muted)
            }
            Group {
                if node.multi == true {
                    TextField(node.ph ?? "", text: $draft, axis: .vertical).lineLimit(3...10)
                } else {
                    TextField(node.ph ?? "", text: $draft)
                        .keyboardType(keyboard)
                        .textContentType(node.type == "email" ? .emailAddress : nil)
                        .onSubmit { commit() }
                }
            }
            .focused($focused)
            .font(.body)
            .foregroundStyle(theme.ink)
            .tint(theme.accent)
            .padding(.horizontal, 12)
            .padding(.vertical, 11)
            .background(theme.card, in: .rect(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(focused ? theme.accent : theme.line, lineWidth: focused ? 1.5 : 0.5))
        }
        .onAppear { draft = node.val ?? ""; sent = draft }
        .onChange(of: node.val) { _, value in if !focused, let value { draft = value; sent = value } }
        .onChange(of: focused) { _, now in if !now { commit() } }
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

struct MenuBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var pending: String?

    var body: some View {
        HStack {
            Text(node.t?.isEmpty == false ? node.t! : "Choose").foregroundStyle(theme.ink)
            Spacer()
            Picker(node.t ?? "", selection: Binding(get: { pending ?? node.sel ?? "" }, set: { value in
                pending = value
                Task { await engine.act(node.key, "value", value) }
            })) {
                ForEach(node.opts ?? []) { option in Text(option.t).tag(option.v ?? option.t) }
            }
            .pickerStyle(.menu)
            .tint(theme.accent)
        }
        .onChange(of: node.sel) { _, _ in pending = nil }
    }
}

struct SliderBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var value: Double = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let label = node.t, !label.isEmpty {
                HStack {
                    Text(label).font(.footnote.weight(.medium)).foregroundStyle(theme.muted)
                    Spacer()
                    Text(value.formatted(.number.precision(.fractionLength(0...2)))).font(.footnote.monospacedDigit()).foregroundStyle(theme.muted)
                }
            }
            let low = node.min ?? 0
            let high = Swift.max(node.max ?? 100, low + 0.0001)
            Slider(value: $value, in: low...high, step: node.step ?? 1, onEditingChanged: { editing in
                if !editing { Task { await engine.act(node.key, "value", String(value)) } }
            })
            .tint(theme.accent)
        }
        .onAppear { value = node.num ?? 0 }
        .onChange(of: node.num) { _, now in if let now { value = now } }
    }
}

// MARK: - Pictures and islands

struct RemoteImage: View {
    let src: String
    @Environment(\.docTheme) private var theme

    var body: some View {
        AsyncImage(url: URL(string: src), transaction: Transaction(animation: .easeOut(duration: 0.2))) { phase in
            switch phase {
            case .success(let image): image.resizable().scaledToFill()
            default: Rectangle().fill(theme.ink.opacity(0.06))
            }
        }
    }
}

struct PictureBlock: View {
    let node: PageNode
    var body: some View {
        RemoteImage(src: node.src ?? "")
            .aspectRatio(node.ar ?? 1.5, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .clipShape(.rect(cornerRadius: 12))
            .accessibilityLabel(node.alt ?? "")
    }
}

/// A part with no native counterpart (a chart, a canvas, a drawing): shown
/// as a picture of the live page's own drawing, and opened in the page.
struct IslandBlock: View {
    let node: PageNode
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @State private var shot: UIImage?

    var body: some View {
        Button { openInPage(node.key) } label: {
            ZStack(alignment: .bottomTrailing) {
                if let shot {
                    Image(uiImage: shot)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity)
                } else {
                    RoundedRectangle(cornerRadius: 12)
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
            .clipShape(.rect(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(theme.line, lineWidth: 0.5))
        }
        .buttonStyle(TilePress())
        .accessibilityLabel(node.t?.isEmpty == false ? node.t! : "Drawing, opens in the page")
        .task(id: engine.revision) {
            try? await Task.sleep(for: .milliseconds(250))
            if let image = await engine.shot(of: node.key) { shot = image }
        }
    }
}

// MARK: - Tables

struct TableBlock: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard

    private var columns: Int { Swift.max(node.head?.count ?? 0, node.rows?.map(\.cells.count).max() ?? 0) }

    var body: some View {
        if columns <= 2 {
            // Two columns read as a name and its value, as Settings lists them.
            VStack(spacing: 0) {
                let rows = node.rows ?? []
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text((row.cells.first?.t ?? "").marbleAttributed)
                            .font(.doc(.body, serif: theme.serif))
                            .foregroundStyle(theme.ink)
                        Spacer(minLength: 12)
                        if row.cells.count > 1 {
                            Text(row.cells[1].t.marbleAttributed)
                                .font(.doc(.body, serif: theme.serif))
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
            .modifier(CardSurface(enabled: !insideCard))
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 10) {
                    if let head = node.head {
                        GridRow {
                            ForEach(Array(head.enumerated()), id: \.offset) { _, title in
                                Text(title).font(.footnote.weight(.semibold)).foregroundStyle(theme.muted)
                            }
                        }
                        Rectangle().fill(theme.line).frame(height: 0.5).gridCellUnsizedAxes(.horizontal)
                    }
                    ForEach(node.rows ?? []) { row in
                        GridRow {
                            ForEach(row.cells) { cell in
                                Text(cell.t.marbleAttributed)
                                    .font(.doc(.subheadline, serif: theme.serif))
                                    .foregroundStyle(theme.ink)
                                    .frame(maxWidth: 260, alignment: .leading)
                            }
                        }
                    }
                }
                .padding(16)
            }
            .modifier(CardSurface(enabled: !insideCard))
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

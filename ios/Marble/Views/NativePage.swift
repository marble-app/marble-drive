import SwiftUI

/// A live page, drawn natively.
///
/// Every element on screen is one the page itself shows, in the page's own
/// order, with the page's paper and accent. A press, a tick or a word typed
/// here goes back to the page's element (PageEngine.act), so what the phone
/// changes is what the web would have changed.
struct NativePage: View {
    let tree: PageTree
    let engine: PageEngine
    /// A title too long for the bar is set at the top of the page instead,
    /// wrapped, in the page's own face.
    var heading: String? = nil
    /// A part the reader asked to go to, from the page's list of contents.
    var jump: Binding<String?> = .constant(nil)
    var openInPage: (String?) -> Void

    @Environment(\.docTheme) private var theme
    @Environment(\.openRoute) private var openRoute
    @Environment(\.chromeScroll) private var chromeScroll
    @Environment(\.headingScroll) private var headingScroll

    var body: some View {
        ScrollViewReader { scroller in
            page
                .onChange(of: jump.wrappedValue) { _, key in
                    guard let key else { return }
                    withAnimation(Motion.room) { scroller.scrollTo(key, anchor: .top) }
                    jump.wrappedValue = nil
                }
        }
        .modifier(OpensOver(over: tree.over, engine: engine, openInPage: openInPage))
    }

    /// A long page draws the parts near the screen; a short one draws whole,
    /// so everything in it moves together.
    @ViewBuilder
    private func column<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        if tree.nodes.count > 30 {
            LazyVStack(alignment: .leading, spacing: Space.m, content: content)
        } else {
            VStack(alignment: .leading, spacing: Space.m, content: content)
        }
    }

    private var page: some View {
        ScrollView {
            column {
                if let heading {
                    Text(heading)
                        .font(.display)
                        .tracking(Tracking.display)
                        .foregroundStyle(theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, Space.xs)
                        .padding(.bottom, Space.xs)
                }
                Blocks(nodes: tree.nodes, engine: engine, depth: 0, openInPage: openInPage)
                    .environment(\.pageTools, writingTools)
                    .environment(\.pageEngine, engine)
                if tree.truncated == true {
                    Button {
                        openInPage(nil)
                    } label: {
                        Label("The rest of this page is in the page view", systemImage: "safari")
                            .font(.footnote)
                    }
                    .buttonStyle(.borderless)
                    .tint(theme.accent)
                    .padding(.top, 8)
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.top, Space.xs)
            .padding(.bottom, Space.underBar + Space.l)
            .frame(maxWidth: Space.measure, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        // Reading down the page folds the bar at its foot out of the way;
        // the first move back up, or the top of the page, brings it back.
        .onScrollGeometryChange(for: CGFloat.self) { geometry in
            geometry.contentOffset.y + geometry.contentInsets.top
        } action: { old, new in
            if new < 40 { chromeScroll(false) }
            else if new - old > 8 { chromeScroll(true) }
            else if old - new > 8 { chromeScroll(false) }
            if heading != nil { headingScroll(new > 56) }
        }
        .environment(\.openURL, OpenURLAction { url in
            if url.scheme == "marble-act", let key = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "k" })?.value {
                engine.press(key)
                return .handled
            }
            if let path = drivePath(url) {
                openRoute(.document(path))
                return .handled
            }
            return .systemAction
        })
    }

    /// A page with a surface to write in and a formatting bar: the bar goes
    /// above the keyboard rather than in the page.
    private var writingTools: PageNode? {
        var tools: PageNode?
        var writes = false
        func look(_ nodes: [PageNode]) {
            for node in nodes {
                if node.k == "tools", tools == nil { tools = node }
                if node.k == "flow" { writes = true }
                if let c = node.c { look(c) }
                for item in node.items ?? [] { look(item.c ?? []) }
            }
        }
        look(tree.nodes)
        return writes ? tools : nil
    }

    private func drivePath(_ url: URL) -> String? {
        guard url.path.hasPrefix("/a/"), url.host == engine.webView.url?.host else { return nil }
        let raw = String(url.path.dropFirst(3))
        return raw.removingPercentEncoding ?? raw
    }
}

/// A run of nodes, with neighbouring buttons gathered into one row.
struct Blocks: View {
    let nodes: [PageNode]
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme

    enum Block: Identifiable {
        case node(PageNode)
        case buttons([PageNode])
        var id: String {
            switch self {
            case .node(let n): return n.key
            case .buttons(let ns): return "buttons-" + (ns.first?.key ?? "")
            }
        }
    }

    private var blocks: [Block] {
        var out: [Block] = []
        var run: [PageNode] = []
        for node in nodes {
            if node.k == "button" {
                run.append(node)
                continue
            }
            if !run.isEmpty { out.append(.buttons(run)); run = [] }
            out.append(.node(node))
        }
        if !run.isEmpty { out.append(.buttons(run)) }
        return out
    }

    var body: some View {
        ForEach(blocks) { block in
            switch block {
            case .node(let node):
                if node.apart == true {
                    VStack(alignment: .leading, spacing: Space.m) {
                        Rectangle().fill(theme.line).frame(height: 0.5)
                        NodeView(node: node, engine: engine, depth: depth, openInPage: openInPage)
                    }
                } else {
                    NodeView(node: node, engine: engine, depth: depth, openInPage: openInPage)
                }
            case .buttons(let nodes):
                ButtonRow(nodes: nodes, engine: engine)
            }
        }
    }
}

struct NodeView: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void

    @Environment(\.pageTools) private var pageTools

    @Environment(\.docTheme) private var theme

    var body: some View {
        switch node.k {
        case "text":
            if node.edit != nil {
                EditableText(node: node, engine: engine)
            } else {
                TextBlock(node: node)
            }
        case "section":
            SectionBlock(node: node, engine: engine, depth: depth, openInPage: openInPage)
        case "group", "bar":
            if node.form == true {
                FormBlock(node: node, engine: engine)
            } else {
                GroupBlock(node: node, engine: engine, depth: depth, openInPage: openInPage)
            }
        case "line":
            LineBlock(node: node, engine: engine)
        case "chips":
            PageChipsBlock(node: node, engine: engine)
        case "stats":
            PageStatsBlock(node: node, engine: engine)
        case "list":
            ListBlock(node: node, engine: engine)
        case "cards":
            CardsBlock(node: node, engine: engine, openInPage: openInPage)
        case "board":
            BoardBlock(node: node, engine: engine, openInPage: openInPage)
        case "choose":
            ChooseBlock(node: node, engine: engine)
        case "rate":
            RateBlock(node: node, engine: engine)
        case "button":
            ButtonRow(nodes: [node], engine: engine)
        case "check":
            CheckLine(node: node, engine: engine)
        case "toggle":
            ToggleLine(node: node, engine: engine)
        case "field":
            FieldBlock(node: node, engine: engine)
        case "menu":
            MenuBlock(node: node, engine: engine)
        case "slider":
            SliderBlock(node: node, engine: engine)
        case "img":
            PictureBlock(node: node, engine: engine)
        case "island":
            IslandBlock(node: node, engine: engine, openInPage: openInPage)
        case "table":
            TableBlock(node: node, engine: engine)
        case "details":
            DetailsBlock(node: node, engine: engine, depth: depth, openInPage: openInPage)
        case "rule":
            Rectangle().fill(theme.line).frame(height: 1).padding(.vertical, 4)
        case "flow":
            FlowBlock(node: node, engine: engine, depth: depth, openInPage: openInPage)
        case "tools":
            if pageTools == nil { ToolsRow(node: node, engine: engine) }
        case "dpml":
            DPMLRegion(node: node, engine: engine)
        case "deck":
            DeckLauncher(node: node, engine: engine)
        case "lanes":
            if node.axis == "y" {
                DayColumnsBlock(node: node, engine: engine)
            } else {
                LanesBlock(node: node, engine: engine)
            }
        case "matrix":
            MatrixBlock(node: node, engine: engine)
        case "meter":
            MeterBlock(node: node)
        case "plane":
            PlaneBlock(node: node, engine: engine)
        case "month":
            MonthBlock(node: node, engine: engine)
        default:
            EmptyView()
        }
    }
}

// MARK: - Words

struct TextBlock: View {
    let node: PageNode
    @Environment(\.docTheme) private var theme

    var body: some View {
        Text(node.t?.marbleAttributed ?? AttributedString())
            .font(Typeset.font(node, theme: theme))
            .strikethrough(node.struck == true, color: theme.muted)
            .textCase(node.eyebrow == true ? .uppercase : nil)
            .tracking(node.eyebrow == true ? 0.6 : Typeset.tracking(node.h ?? 9))
            .foregroundStyle(Typeset.colour(node, theme: theme))
            .lineSpacing(Typeset.leading(node, theme: theme))
            .multilineTextAlignment(node.center == true ? .center : .leading)
            .frame(maxWidth: .infinity, alignment: node.center == true ? .center : .leading)
            .padding(.leading, node.quote == true ? 14 : 0)
            .padding(.top, Typeset.above(node))
            .textSelection(.enabled)
            .tint(theme.accent)
            .accessibilityAddTraits(node.isHeading ? .isHeader : [])
    }
}

enum Typeset {
    static func font(_ node: PageNode, theme: DocTheme) -> Font {
        if node.mono == true { return .system(node.small == true ? .footnote : .callout, design: .monospaced) }
        if let level = node.h, level > 0 { return heading(level) }
        if node.eyebrow == true { return .caption.weight(.semibold) }
        if node.small == true { return .doc(.footnote) }
        if node.italic == true || node.quote == true { return .doc(.body).italic() }
        return .doc(.body)
    }

    static func colour(_ node: PageNode, theme: DocTheme) -> Color {
        if node.muted == true || node.struck == true || node.eyebrow == true || node.quote == true { return theme.muted }
        return theme.ink
    }

    /// A heading by its level, the same scale for a heading on its own and
    /// one that names a section: semibold throughout, set a little tight
    /// when it is large.
    static func heading(_ level: Int) -> Font {
        switch level {
        case ...1: return .doc(.title, weight: .semibold)
        case 2: return .doc(.title2, weight: .semibold)
        case 3: return .doc(.title3, weight: .semibold)
        default: return .doc(.headline, weight: .semibold)
        }
    }

    static func tracking(_ level: Int) -> CGFloat {
        level <= 2 ? Tracking.title : 0
    }

    static func leading(_ node: PageNode, theme: DocTheme) -> CGFloat {
        node.isHeading ? 1 : 3
    }

    static func above(_ node: PageNode) -> CGFloat {
        switch node.h ?? 0 {
        case 1, 2: return Space.l
        case 3: return Space.s
        default: return 0
        }
    }
}

/// Text the page lets a person write in, written here the same way: it looks
/// like the words around it until it is tapped, then it is a field.
struct EditableText: View {
    let node: PageNode
    let engine: PageEngine

    @Environment(\.docTheme) private var theme
    @State private var draft = ""
    @State private var sent = ""
    @FocusState private var focused: Bool
    @State private var debounce: Task<Void, Never>?

    var body: some View {
        TextField(node.ph?.isEmpty == false ? node.ph! : "Write here", text: $draft, axis: .vertical)
            .font(Typeset.font(node, theme: theme))
            .strikethrough(node.struck == true, color: theme.muted)
            .foregroundStyle(Typeset.colour(node, theme: theme))
            .lineSpacing(Typeset.leading(node, theme: theme))
            .focused($focused)
            .tint(theme.accent)
            .padding(.top, Typeset.above(node))
            .onAppear { draft = node.raw ?? node.t?.marblePlain ?? ""; sent = draft }
            .onChange(of: node.raw) { _, raw in
                if !focused, let raw, raw != draft { draft = raw; sent = raw }
            }
            .onChange(of: draft) { _, text in
                guard focused, text != sent, let key = node.edit else { return }
                debounce?.cancel()
                debounce = Task {
                    try? await Task.sleep(for: .milliseconds(300))
                    guard !Task.isCancelled else { return }
                    sent = text
                    engine.type(key, text)
                }
            }
            .onChange(of: focused) { _, now in
                if !now, draft != sent, let key = node.edit {
                    debounce?.cancel()
                    sent = draft
                    engine.type(key, draft)
                }
            }
    }
}

// MARK: - Structure

struct SectionBlock: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            SectionHead(node: node, engine: engine, depth: depth, openInPage: openInPage)
            if let children = node.c, !children.isEmpty {
                Blocks(nodes: children, engine: engine, depth: depth + 1, openInPage: openInPage)
            }
        }
        // Sections stand apart by space alone: a group's width above the
        // first on the page, less inside another.
        .padding(.top, depth == 0 ? Space.l : Space.xs)
    }
}

/// A box the page draws around its parts. One level of card; inside a card,
/// boxes dissolve into spacing so nothing is a card in a card.
struct GroupBlock: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @Environment(\.insideCard) private var insideCard

    var body: some View {
        let content = VStack(alignment: .leading, spacing: Space.m) {
            Blocks(nodes: node.c ?? [], engine: engine, depth: depth + 1, openInPage: openInPage)
        }
        if insideCard || node.plain == true || node.k == "bar" || isOnlyCollections {
            content
        } else {
            content
                .padding(Space.l)
                .frame(maxWidth: .infinity, alignment: .leading)
                .surface(theme.card, line: theme.line)
                .environment(\.insideCard, true)
                .contextMenu {
                    if node.removable == true {
                        Button("Delete", systemImage: "trash", role: .destructive) { Task { await engine.act(node.key, "remove") } }
                    }
                }
        }
    }

    /// A box that only holds a list of rows is the rows' own card already.
    private var isOnlyCollections: Bool {
        let kinds = Set((node.c ?? []).map(\.k))
        return !kinds.isEmpty && kinds.isSubset(of: ["cards", "list", "board", "table", "button", "choose", "stats"])
    }
}

private struct InsideCardKey: EnvironmentKey { static let defaultValue = false }

extension EnvironmentValues {
    var insideCard: Bool {
        get { self[InsideCardKey.self] }
        set { self[InsideCardKey.self] = newValue }
    }
}

struct DetailsBlock: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void
    @State private var open = false
    @Environment(\.docTheme) private var theme

    var body: some View {
        DisclosureGroup(isExpanded: Binding(get: { open }, set: { now in withAnimation(Motion.settle) { open = now } })) {
            VStack(alignment: .leading, spacing: Space.m) {
                Blocks(nodes: node.c ?? [], engine: engine, depth: depth + 1, openInPage: openInPage)
            }
            .padding(.top, Space.s)
        } label: {
            Text(node.t ?? "Details")
                .font(.doc(.headline, weight: .semibold))
                .foregroundStyle(theme.ink)
        }
        .tint(theme.muted)
        .onAppear { open = node.open ?? false }
    }
}

/// A page's formatting bar where there is nothing to write in: a row of its
/// buttons, pressed like any other.
struct ToolsRow: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                ForEach(node.c ?? []) { button in
                    Button {
                        engine.press(button.key)
                    } label: {
                        Group {
                            if let symbol = FlowTools.symbol(for: button.name ?? button.t ?? "") {
                                Image(systemName: symbol)
                            } else {
                                Text(button.t ?? "").font(.subheadline.weight(.semibold))
                            }
                        }
                        .frame(minWidth: 44, minHeight: 44)
                        .background(button.on == true ? theme.accent.opacity(0.16) : .clear, in: .marble(Radius.control))
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(button.on == true ? theme.accent : theme.ink)
                    .accessibilityLabel(button.name ?? button.t ?? "")
                }
            }
        }
    }
}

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
    var openInPage: (String?) -> Void

    @Environment(\.docTheme) private var theme
    @Environment(\.openRoute) private var openRoute

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let heading {
                    Text(heading)
                        .font(.doc(.largeTitle, serif: theme.serif, weight: .bold))
                        .foregroundStyle(theme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, 6)
                }
                Blocks(nodes: tree.nodes.filter { !($0.k == "bar" && $0.edge == "top") }, engine: engine, depth: 0, openInPage: openInPage)
                    .environment(\.pageTools, writingTools)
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
            .padding(.horizontal, 20)
            .padding(.top, 4)
            .padding(.bottom, 120)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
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
                NodeView(node: node, engine: engine, depth: depth, openInPage: openInPage)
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
            GroupBlock(node: node, engine: engine, depth: depth, openInPage: openInPage)
        case "list":
            ListBlock(node: node, engine: engine)
        case "cards":
            CardsBlock(node: node, engine: engine, openInPage: openInPage)
        case "board":
            BoardBlock(node: node, engine: engine, openInPage: openInPage)
        case "choose":
            ChooseBlock(node: node, engine: engine)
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
            PictureBlock(node: node)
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
            .textCase(node.eyebrow == true ? .uppercase : nil)
            .tracking(node.eyebrow == true ? 0.9 : 0)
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
        let serif = (node.serif ?? theme.serif) && node.mono != true
        if node.mono == true { return .system(.callout, design: .monospaced) }
        switch node.h ?? 0 {
        case 1: return .doc(.largeTitle, serif: serif, weight: .bold)
        case 2: return .doc(.title2, serif: serif, weight: .bold)
        case 3: return .doc(.title3, serif: serif, weight: .semibold)
        case 4...: return .doc(.headline, serif: serif)
        default: break
        }
        if node.eyebrow == true { return .caption.weight(.semibold) }
        if node.small == true { return .doc(.footnote, serif: serif) }
        if node.italic == true || node.quote == true { return .doc(.body, serif: serif).italic() }
        return .doc(.body, serif: serif)
    }

    static func colour(_ node: PageNode, theme: DocTheme) -> Color {
        if node.muted == true || node.eyebrow == true || node.quote == true { return theme.muted }
        return theme.ink
    }

    static func leading(_ node: PageNode, theme: DocTheme) -> CGFloat {
        if node.isHeading { return 1 }
        return (node.serif ?? theme.serif) ? 5 : 3
    }

    static func above(_ node: PageNode) -> CGFloat {
        switch node.h ?? 0 {
        case 1, 2: return 10
        case 3: return 4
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
        VStack(alignment: .leading, spacing: 12) {
            Text(node.t?.marbleAttributed ?? AttributedString())
                .font(headerFont)
                .foregroundStyle(theme.ink)
                .accessibilityAddTraits(.isHeader)
            if let children = node.c, !children.isEmpty {
                Blocks(nodes: children, engine: engine, depth: depth + 1, openInPage: openInPage)
            }
        }
        .padding(.top, depth == 0 ? 14 : 6)
    }

    private var headerFont: Font {
        switch node.level ?? 2 {
        case ...2: return .doc(.title2, serif: theme.serif, weight: .bold)
        case 3: return .doc(.title3, serif: theme.serif, weight: .semibold)
        default: return .doc(.headline, serif: theme.serif)
        }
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
        let content = VStack(alignment: .leading, spacing: 12) {
            Blocks(nodes: node.c ?? [], engine: engine, depth: depth + 1, openInPage: openInPage)
        }
        if insideCard || isOnlyCollections {
            content
        } else {
            content
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(theme.card, in: .rect(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(theme.line, lineWidth: 0.5))
                .environment(\.insideCard, true)
        }
    }

    /// A box that only holds a list of rows is the rows' own card already.
    private var isOnlyCollections: Bool {
        let kinds = Set((node.c ?? []).map(\.k))
        return !kinds.isEmpty && kinds.isSubset(of: ["cards", "list", "board", "table", "button", "choose"])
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
        DisclosureGroup(isExpanded: $open) {
            VStack(alignment: .leading, spacing: 12) {
                Blocks(nodes: node.c ?? [], engine: engine, depth: depth + 1, openInPage: openInPage)
            }
            .padding(.top, 8)
        } label: {
            Text(node.t ?? "Details")
                .font(.doc(.headline, serif: theme.serif))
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
                        .frame(minWidth: 36, minHeight: 36)
                        .padding(.horizontal, 4)
                        .background(button.on == true ? theme.accent.opacity(0.18) : theme.card, in: RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(button.on == true ? theme.accent : theme.ink)
                    .accessibilityLabel(button.name ?? button.t ?? "")
                }
            }
        }
    }
}

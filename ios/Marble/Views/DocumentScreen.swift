import SwiftUI
import UIKit
import WebKit

/// One document. The native view is in front; the live page runs behind it
/// and is one tap away. Both are the same page: a tick in one is a tick in the
/// other, and an agent's edit arrives in whichever is showing.
struct DocumentScreen: View {
    let path: String
    /// Opens on the live page, at this part when it names one ("" for the top).
    var reveal: String? = nil

    enum Mode: String { case native, page }

    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var system
    @State private var engine: PageEngine?
    @State private var mode: Mode = .native
    @State private var composing = false
    @State private var watching: Conversation?
    /// The page has had its say about how it opens. After that the choice is
    /// the person's: "Show the app" stays the app when the page redraws.
    @State private var opened = false
    /// The keyboard is up: the page has the bottom of the screen to itself.
    @State private var typing = false
    /// The person is reading down the page: the ask bar folds to a button.
    @State private var reading = false
    /// A long title is set as the page's heading; the bar takes it over
    /// once that heading has scrolled under it, so it is never said twice.
    @State private var headingGone = false
    /// The part of the page picked from its contents, until the page is there.
    @State private var jump: String?

    /// A Library or a page of papers, which the app draws from the document
    /// itself; its web page runs only when it is asked for.
    private var shelf: ReadingStore.Kind? {
        guard let kind = session.reading.kind(of: path), kind != .book else { return nil }
        return kind
    }
    /// What the page says it is, once it has been read.
    private var found: ReadingStore.Kind? {
        guard let node = engine?.tree?.nodes.first, node.k == "reading" else { return nil }
        return node.type.flatMap(ReadingStore.Kind.init)
    }

    private var theme: DocTheme {
        // The app's own shelves follow the phone, having no page to match.
        if shelf != nil, mode == .native {
            var own = DocTheme.drive
            own.dark = system == .dark
            return own
        }
        return DocTheme(engine?.tree?.tokens)
    }
    /// The drive's name for the page first, so the title does not change
    /// under the reader when the page finishes drawing.
    private var title: String {
        if let known = session.documents.first(where: { $0.path == path })?.displayName { return known }
        if let t = engine?.tree?.title, !t.isEmpty { return t }
        return path.split(separator: "/").last.map(String.init) ?? path
    }
    private var longTitle: Bool { title.count > 20 }
    /// The title the bar shows: none while the page's own heading says it.
    private var barTitle: String {
        let headed = longTitle && mode == .native && engine?.tree != nil && !["notes", "reading"].contains(engine?.tree?.nodes.first?.k)
        return headed && !headingGone ? "" : title
    }
    private var agents: [Conversation] { session.conversations(on: path) }
    private var busy: Conversation? { agents.first { $0.state == .asking } ?? agents.first { $0.state == .working } }

    var body: some View {
        ZStack {
            theme.paper.ignoresSafeArea()
            if let shelf, mode == .native {
                ReadingShelf(kind: shelf, path: path)
            } else if let engine {
                WebLayer(webView: engine.webView)
                    .ignoresSafeArea(edges: .bottom)
                    .opacity(mode == .page || engine.tree == nil && isFailed ? 1 : 0.02)
                    .allowsHitTesting(mode == .page)
                    .accessibilityHidden(mode != .page)

                if mode == .native {
                    nativeLayer(engine)
                        .transition(.opacity)
                }
            }
        }
        .animation(Motion.crossfade, value: mode)
        .animation(Motion.crossfade, value: engine?.tree == nil)
        .environment(\.docTheme, theme)
        .environment(\.chromeScroll) { down in
            guard down != reading else { return }
            withAnimation(Motion.settle) { reading = down }
        }
        .environment(\.headingScroll) { gone in
            guard gone != headingGone else { return }
            withAnimation(Motion.colour) { headingGone = gone }
        }
        .tint(theme.accent)
        .navigationTitle(barTitle)
        .navigationBarTitleDisplayMode(mode == .native && !longTitle ? .large : .inline)
        .toolbarColorScheme(theme.scheme, for: .navigationBar)
        .toolbar { toolbar }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !typing {
                AskBar(busy: busy, theme: theme, compact: reading && mode == .native && busy == nil) {
                    if let busy { watching = busy } else { composing = true }
                }
                .padding(.horizontal, Space.page)
                .padding(.bottom, Space.xs)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(Motion.settle, value: typing)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            if !composing && watching == nil { typing = true }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            typing = false
        }
        .sheet(isPresented: $composing) {
            Composer(target: path, targetName: title) { id in
                composing = false
                Task {
                    await session.refreshAgents()
                    watching = session.conversations.first { $0.id == id }
                        ?? Conversation(id: id, title: nil, target: path, status: "running", running: true, activity: nil, asking: false, needsReview: false, updatedAt: Date())
                }
            }
            .presentationDetents([.height(260), .large])
        }
        .sheet(item: $watching) { conversation in
            NavigationStack {
                ConversationView(id: conversation.id, compact: true)
            }
            .presentationDetents([.medium, .large])
            .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }
        .onAppear { attach() }
        .onChange(of: engine?.tree?.opens, initial: true) { _, opens in
            guard !opened, engine?.tree != nil else { return }
            opened = true
            if opens == "page", mode == .native { mode = .page }
        }
        .onChange(of: found, initial: true) { _, kind in if let kind { recognised(kind) } }
        .onChange(of: busy?.id) { was, now in
            // An agent has finished with these shelves: read them again.
            if shelf != nil, was != nil, now == nil { Task { await session.reading.refresh(documents: session.documents) } }
        }
    }

    private var isFailed: Bool {
        if case .failed = engine?.phase { return true }
        return false
    }

    @ViewBuilder
    private func nativeLayer(_ engine: PageEngine) -> some View {
        if found != nil {
            Loading().background(theme.paper.ignoresSafeArea())
        } else if let tree = engine.tree, let notes = tree.nodes.first, notes.k == "notes" {
            NotesApp(node: notes, engine: engine, openInPage: showInPage)
        } else if let tree = engine.tree {
            NativePage(tree: tree, engine: engine, heading: longTitle ? title : nil, jump: $jump, openInPage: showInPage)
                .background(theme.paper.ignoresSafeArea())
                .refreshable { engine.reload() }
        } else if case .failed(let why) = engine.phase {
            VStack(spacing: Space.l) {
                Quiet(title: "Couldn’t draw this page", detail: why, symbol: "doc.questionmark")
                Button("Show the web page") { mode = .page }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
            }
            .background(theme.paper.ignoresSafeArea())
        } else {
            Loading()
                .background(theme.paper.ignoresSafeArea())
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if mode == .native, shelf == nil, let contents = engine?.tree?.contents, !contents.isEmpty {
                Menu {
                    ForEach(contents) { place in Button(place.t) { jump = place.key } }
                } label: {
                    Image(systemName: "list.bullet")
                }
                .accessibilityLabel("Contents")
            }
            Button {
                mode == .native ? showInPage(nil) : showNative()
            } label: {
                Image(systemName: mode == .native ? "safari" : "square.text.square")
            }
            .accessibilityLabel(mode == .native ? "Show the web page" : "Show the app")

            Menu {
                if let engine, shelf == nil || mode == .page {
                    Section {
                        Button("Undo", systemImage: "arrow.uturn.backward") { engine.undo() }
                            .disabled(engine.tree?.canUndo != true)
                        Button("Redo", systemImage: "arrow.uturn.forward") { engine.redo() }
                            .disabled(engine.tree?.canRedo != true)
                    }
                }
                if engine != nil || shelf != nil {
                    Section {
                        Button("Ask an agent", systemImage: "bubble.left.and.text.bubble.right") { composing = true }
                        Button("Reload", systemImage: "arrow.clockwise") {
                            if shelf != nil, mode == .native { Task { await session.reading.refresh(documents: session.documents) } } else { engine?.reload() }
                        }
                    }
                    if let client = session.client, !client.isDemo {
                        Section {
                            ShareLink(item: client.pageURL(path)) { Label("Share link", systemImage: "square.and.arrow.up") }
                            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = client.pageURL(path) }
                            Button("Open in Safari", systemImage: "safari") { UIApplication.shared.open(client.pageURL(path)) }
                        }
                    }
                }
            } label: {
                Image(systemName: "ellipsis")
            }
            .accessibilityLabel("More")
        }
    }

    /// The page turned out to be something to read. A book opens over the
    /// list it was opened from; its web page, when asked for, stays a page.
    private func recognised(_ kind: ReadingStore.Kind) {
        session.reading.learn(path, kind)
        guard mode == .native, session.reading.kind(of: path) == kind else {
            if mode == .native { mode = .page }
            return
        }
        stopPage()
        if kind == .book {
            let title = title
            dismiss()
            session.reading.open(path, title: title)
        }
    }

    private func stopPage() {
        engine = nil
        session.engines.drop(path)
    }

    private func showNative() {
        guard let kind = session.reading.kind(of: path) else {
            // A book that can't be set stays the page it is.
            if found == nil { mode = .native }
            return
        }
        mode = .native
        stopPage()
        if kind == .book {
            let title = title
            dismiss()
            session.reading.open(path, title: title)
        } else {
            Task { await session.reading.refresh(documents: session.documents) }
        }
    }

    private func attach(page: Bool = false) {
        // Shelves need no page behind them until it is asked for.
        let web = UserDefaults.standard.string(forKey: "MarbleScreen")?.hasPrefix("web:") == true
        if shelf != nil, !page, reveal == nil, !web { return }
        guard engine == nil, let client = session.client else { return }
        let engine = session.engines.engine(for: path, client: client)
        engine.onOpenDocument = { target in openRoute(.document(target)) }
        self.engine = engine
        if let start = UserDefaults.standard.string(forKey: "MarbleScreen"), start.hasPrefix("web:") { mode = .page }
        if let reveal {
            mode = .page
            if !reveal.isEmpty {
                Task {
                    while engine.tree == nil { try? await Task.sleep(for: .milliseconds(200)) }
                    try? await Task.sleep(for: .milliseconds(300))
                    engine.reveal(reveal)
                }
            }
        }
        // The sample drive can press a part by itself once the page is drawn
        // (`-MarbleTap m:<id>`), which is how CI shows a tap going through.
        if client.isDemo, let tap = UserDefaults.standard.string(forKey: "MarbleTap") {
            Task {
                while engine.tree == nil { try? await Task.sleep(for: .milliseconds(200)) }
                try? await Task.sleep(for: .milliseconds(600))
                for key in tap.split(separator: ",") { engine.press(String(key)); try? await Task.sleep(for: .milliseconds(300)) }
            }
        }
        // It can carry a figure's mark too (`-MarbleDrag "row name|steps|edge"`),
        // as a hand on the native chart would, and log where the page put
        // it, which is how CI checks a drag goes through WebKit to the page.
        if client.isDemo, let spec = UserDefaults.standard.string(forKey: "MarbleDrag") {
            Task {
                while engine.tree == nil { try? await Task.sleep(for: .milliseconds(200)) }
                try? await Task.sleep(for: .milliseconds(900))
                let parts = spec.split(separator: "|").map(String.init)
                guard parts.count >= 2, let steps = Double(parts[1]) else { return }
                func find(_ top: [PageNode]) -> (PageNode, LaneRow)? {
                    var found: (PageNode, LaneRow)?
                    func look(_ nodes: [PageNode]) {
                        for node in nodes where found == nil {
                            if node.k == "lanes", let row = node.lanes?.first(where: { $0.t == parts[0] }) { found = (node, row) }
                            look(node.c ?? [])
                            for item in node.items ?? [] { look(item.c ?? []) }
                            for part in node.flow?.parts ?? [] { look(part.embed ?? []) }
                            for part in node.parts ?? [] { look(part.embed ?? []) }
                        }
                    }
                    look(top)
                    return found
                }
                guard let found = find(engine.tree?.nodes ?? []), let mark = found.1.marks?.first(where: \.isPlaced), let snap = found.0.snap else {
                    log.notice("demo drag: no such row \(parts[0], privacy: .public)")
                    return
                }
                log.notice("demo drag before: \(mark.a) \(mark.b) \(mark.tip ?? "", privacy: .public)")
                let value: [String: Any] = ["d": steps * snap, "edge": parts.count > 2 ? parts[2] : "move", "axis": "x"]
                await engine.act(mark.key, "drag", value)
                try? await Task.sleep(for: .milliseconds(900))
                if let moved = find(engine.tree?.nodes ?? [])?.1, let after = moved.marks?.first(where: \.isPlaced) {
                    log.notice("demo drag after: \(after.a) \(after.b) \(after.tip ?? "", privacy: .public)")
                }
            }
        }
        // It can also type into the page's note (`-MarbleWrite "words⏎more"`,
        // ⏎ a return, ⌫ the delete key), through the native text view, and
        // log what the page made of it, which is how CI checks writing.
        if client.isDemo, let script = UserDefaults.standard.string(forKey: "MarbleWrite") {
            Task {
                while engine.tree == nil { try? await Task.sleep(for: .milliseconds(200)) }
                try? await Task.sleep(for: .milliseconds(900))
                NotificationCenter.default.post(name: .marbleDemoWrite, object: engine, userInfo: ["script": script])
            }
        }
    }

    private func showInPage(_ key: String?) {
        mode = .page
        attach(page: true)
        if let key, let engine {
            Task {
                try? await Task.sleep(for: .milliseconds(260))
                engine.reveal(key)
            }
        }
    }
}

/// Hosts the engine's web view; the same view moves between screens.
struct WebLayer: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> UIView {
        let host = UIView()
        host.backgroundColor = .clear
        adopt(host)
        return host
    }

    func updateUIView(_ host: UIView, context: Context) {
        if webView.superview !== host { adopt(host) }
    }

    private func adopt(_ host: UIView) {
        webView.removeFromSuperview()
        webView.frame = host.bounds
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.addSubview(webView)
    }
}

/// The bar at the foot of every document: ask an agent about this page, or,
/// while one is working on it, what it is doing now. Reading down the page
/// folds it to a round button at the corner, the way Safari's bar steps
/// aside; it never folds while an agent is at work, because that line is
/// the news.
struct AskBar: View {
    let busy: Conversation?
    let theme: DocTheme
    var compact = false
    let action: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Spacer(minLength: 0)
            Button(action: action) {
                HStack(spacing: Space.m) {
                    if let busy {
                        StatusDot(state: busy.state, size: 9)
                            .frame(width: 20)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(busy.state == .asking ? "An agent is asking you" : "An agent is working here")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(theme.ink)
                            Text(busy.activity ?? busy.lastStep ?? busy.displayTitle)
                                .font(.caption)
                                .foregroundStyle(theme.muted)
                                .lineLimit(1)
                        }
                        .transition(.opacity)
                        Spacer(minLength: Space.s)
                        Image(systemName: "chevron.up")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(theme.muted)
                    } else {
                        Image(systemName: "text.bubble")
                            .font(.system(size: 17, weight: .medium))
                            .foregroundStyle(theme.accent)
                            .frame(width: 20)
                        if !compact {
                            Text("Ask about this page")
                                .font(.body)
                                .foregroundStyle(theme.muted)
                                .lineLimit(1)
                                .transition(.opacity)
                            Spacer(minLength: 0)
                        }
                    }
                }
                .padding(.horizontal, compact ? 0 : Space.l)
                .frame(width: compact ? 52 : nil, height: 52)
                .frame(maxWidth: compact ? 52 : .infinity)
                .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.interactive(), in: .capsule)
            .accessibilityLabel(busy == nil ? "Ask about this page" : (busy?.state == .asking ? "An agent is asking you" : "An agent is working here"))
        }
        .animation(Motion.settle, value: compact)
        .animation(Motion.settle, value: busy?.id)
    }
}

/// A page on its way: its title and the shape of its first lines.
struct Loading: View {
    @Environment(\.docTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            ForEach(0..<6, id: \.self) { i in
                RoundedRectangle(cornerRadius: 5, style: .continuous)
                    .fill(theme.ink.opacity(0.05))
                    .frame(height: i == 0 ? 22 : 14)
                    .frame(maxWidth: i == 0 ? 180 : (i % 3 == 2 ? 240 : .infinity), alignment: .leading)
            }
            Spacer()
        }
        .padding(.horizontal, Space.page)
        .padding(.vertical, Space.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .accessibilityLabel("Opening")
    }
}

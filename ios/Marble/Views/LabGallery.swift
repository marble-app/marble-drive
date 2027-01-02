import SwiftUI
import UIKit
import WebKit

/// Where the translation lab keeps its cases and its pictures: the app's own
/// Documents folder, which `simctl get_app_container` gives a path to.
enum LabFolder {
    static let root = URL.documentsDirectory.appending(path: "Lab")
    static let cases = root.appending(path: "in")
    static let shots = root.appending(path: "out")
}

/// The translation lab, run on the Simulator by tools/lab.sh as
/// `-MarbleDemo YES -MarbleScreen lab`.
///
/// Each case in Documents/Lab/in is opened the way the app opens any page,
/// drawn by the same NativePage, and photographed from its first line to its
/// last, in light and in dark, next to a picture of the page as Safari's engine
/// draws it. What the app read of the page is kept beside the pictures, so
/// lab/mark.mjs can hold what is on screen against what the page says.
struct LabGallery: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> LabController { LabController() }
    func updateUIViewController(_ controller: LabController, context: Context) {}
}

final class LabController: UIViewController {
    private let client = DemoDriveClient()
    /// The longest page worth a picture, in points, and how much of it is
    /// drawn at once: a Mac's graphics won't hold a taller view, and it comes
    /// out black.
    private let longest: CGFloat = 6000
    private let atOnce: CGFloat = 2400
    private var started = false

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        Task { await run() }
    }

    private func run() async {
        let files = FileManager.default
        try? files.createDirectory(at: LabFolder.shots, withIntermediateDirectories: true)
        let names = ((try? files.contentsOfDirectory(atPath: LabFolder.cases.path())) ?? [])
            .filter { $0.hasSuffix(".html") }.map { String($0.dropLast(5)) }.sorted()
        var report: [[String: Any]] = []
        for scheme in [UIUserInterfaceStyle.light, .dark] {
            view.window?.overrideUserInterfaceStyle = scheme
            for name in names { report.append(await photograph(name, scheme)) }
        }
        let data = try? JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
        try? data?.write(to: LabFolder.root.appending(path: "done.json"))
    }

    private func photograph(_ name: String, _ scheme: UIUserInterfaceStyle) async -> [String: Any] {
        let look = scheme == .dark ? "dark" : "light"
        var line: [String: Any] = ["name": name, "scheme": look]
        let engine = PageEngine(path: "Lab/\(name)", client: client)
        let web = engine.webView
        web.frame = view.bounds
        view.addSubview(web)
        defer { web.removeFromSuperview() }
        let start = Date()
        while engine.tree == nil, Date().timeIntervalSince(start) < 15 { try? await Task.sleep(for: .milliseconds(60)) }
        guard engine.tree != nil else { line["error"] = "no tree"; return line }
        line["read"] = Int(Date().timeIntervalSince(start) * 1000)
        // Late pictures and scripts that draw after the page opens.
        try? await Task.sleep(for: .milliseconds(900))

        if let page = try? await web.takeSnapshot(configuration: nil) { save(page, "\(name).web.\(look)") }
        guard let tree = engine.tree else { return line }
        line["nodes"] = tree.nodes.count

        let drawn = Date()
        let screen = UIHostingController(rootView: LabScreen(name: name, tree: tree, engine: engine))
        screen.overrideUserInterfaceStyle = scheme
        addChild(screen)
        screen.view.frame = view.bounds
        view.addSubview(screen.view)
        screen.didMove(toParent: self)
        screen.view.layoutIfNeeded()
        line["draw"] = Int(Date().timeIntervalSince(drawn) * 1000)
        defer {
            screen.willMove(toParent: nil)
            screen.view.removeFromSuperview()
            screen.removeFromParent()
        }
        try? await Task.sleep(for: .milliseconds(700))
        // Stretched towards its own length, so few pictures hold the whole
        // page. Twice, because a part not drawn yet has only a guessed height.
        for _ in 0..<2 {
            guard let scroll = Self.scroll(in: screen.view) else { break }
            let whole = scroll.contentSize.height + scroll.adjustedContentInset.top + scroll.adjustedContentInset.bottom
            line["height"] = Int(whole)
            line["wide"] = Int(Swift.max(0, scroll.contentSize.width - scroll.bounds.width))
            screen.view.frame.size.height = Swift.min(atOnce, Swift.max(view.bounds.height, whole))
            screen.view.layoutIfNeeded()
            try? await Task.sleep(for: .milliseconds(450))
        }
        await engine.shotsTaken()
        try? await Task.sleep(for: .milliseconds(350))

        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.opaque = true
        let bounds = screen.view.bounds
        func shot() -> UIImage {
            UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
                screen.view.drawHierarchy(in: bounds, afterScreenUpdates: true)
            }
        }
        // Each picture starts where the one before ended, under the bar.
        var shots: [(image: UIImage, from: CGFloat, at: CGFloat)] = [(shot(), 0, 0)]
        var end = bounds.height
        if let scroll = Self.scroll(in: screen.view) {
            let bar = scroll.adjustedContentInset.top + 12
            while end < longest {
                let last = scroll.contentSize.height + scroll.adjustedContentInset.bottom - bounds.height
                let was = scroll.contentOffset.y
                let next = Swift.min(last, was + bounds.height - bar)
                guard next > was + 2 else { break }
                scroll.setContentOffset(CGPoint(x: 0, y: next), animated: false)
                try? await Task.sleep(for: .milliseconds(500))
                await engine.shotsTaken()
                try? await Task.sleep(for: .milliseconds(200))
                let moved = scroll.contentOffset.y - was
                guard moved > 2 else { break }
                shots.append((shot(), bounds.height - moved, end))
                end += moved
            }
        }
        line["drawn"] = Int(end)
        let picture = UIGraphicsImageRenderer(size: CGSize(width: bounds.width, height: end), format: format).image { context in
            for s in shots {
                context.cgContext.saveGState()
                context.cgContext.clip(to: CGRect(x: 0, y: s.at, width: bounds.width, height: bounds.height - s.from))
                s.image.draw(at: CGPoint(x: 0, y: s.at - s.from))
                context.cgContext.restoreGState()
            }
        }
        save(picture, "\(name).app.\(look)")
        if let deck = Self.deck(in: tree.nodes), deck.ready == true { await photograph(deck, engine, tree, name, look) }
        if let month = Self.month(in: tree.nodes) { line["month"] = await turn(month, engine, name, look) }
        return line
    }

    private static func month(in nodes: [PageNode]) -> PageNode? {
        for node in nodes {
            if node.month != nil { return node }
            if let inside = month(in: node.c ?? []) { return inside }
        }
        return nil
    }

    /// A month is pressed as well as drawn: something on it is opened, and it
    /// is turned to the next. What came of each is photographed and said.
    private func turn(_ node: PageNode, _ engine: PageEngine, _ name: String, _ look: String) async -> [String: Any] {
        guard let month = node.month else { return [:] }
        var line: [String: Any] = ["from": "\(node.t ?? "") \(month.y ?? 0)", "items": month.items?.count ?? 0]
        func wait(_ test: () -> Bool) async -> Bool {
            for _ in 0..<40 { if test() { return true }; try? await Task.sleep(for: .milliseconds(100)) }
            return false
        }
        if let more = month.days.first(where: { $0.more != nil })?.more, let json = await engine.act(more, "month-more") as? String {
            line["behind"] = (try? JSONDecoder().decode([MonthItem].self, from: Data(json.utf8)))?.map { "\($0.t) \($0.s ?? "")" } ?? []
        }
        if let item = month.items?.first(where: { $0.press == true }) {
            await engine.act(item.key, "month-press")
            line["opened"] = await wait { engine.tree?.over != nil }
            try? await Task.sleep(for: .milliseconds(500))
            if let over = engine.tree?.over {
                line["sheet"] = over.t
                await photograph(OverSheet(opened: over, over: over, engine: engine, close: {}, openInPage: { _ in }), engine, "\(name).sheet.\(look)", look)
                await engine.act(over.key, "over-close")
                line["closed"] = await wait { engine.tree?.over == nil }
            }
        }
        if let next = month.next {
            await engine.act(next, "month-to")
            line["turned"] = await wait { Self.month(in: engine.tree?.nodes ?? [])?.month?.m != month.m }
            try? await Task.sleep(for: .milliseconds(400))
            if let tree = engine.tree {
                line["to"] = Self.month(in: tree.nodes).map { "\($0.t ?? "") \($0.month?.y ?? 0)" } ?? "no month"
                await photograph(LabScreen(name: name, tree: tree, engine: engine), engine, "\(name).next.\(look)", look)
            }
        }
        return line
    }

    private func photograph<Content: View>(_ content: Content, _ engine: PageEngine, _ file: String, _ look: String) async {
        let theme = DocTheme(engine.tree?.tokens)
        let screen = UIHostingController(rootView: content.environment(\.docTheme, theme).tint(theme.accent))
        screen.overrideUserInterfaceStyle = look == "dark" ? .dark : .light
        addChild(screen)
        screen.view.frame = view.bounds
        view.addSubview(screen.view)
        screen.didMove(toParent: self)
        try? await Task.sleep(for: .milliseconds(900))
        let picture = UIGraphicsImageRenderer(bounds: view.bounds).image { _ in
            screen.view.drawHierarchy(in: screen.view.bounds, afterScreenUpdates: true)
        }
        screen.willMove(toParent: nil)
        screen.view.removeFromSuperview()
        screen.removeFromParent()
        save(picture, file)
    }

    private static func deck(in nodes: [PageNode]) -> PageNode? {
        for node in nodes {
            if node.k == "deck" { return node }
            if let inside = deck(in: node.c ?? []) { return inside }
        }
        return nil
    }

    /// A deck's own screen: the card in front, and what it is judged against.
    private func photograph(_ deck: PageNode, _ engine: PageEngine, _ tree: PageTree, _ name: String, _ look: String) async {
        let theme = DocTheme(tree.tokens)
        let screen = UIHostingController(rootView: DeckScreen(key: deck.key, engine: engine).environment(\.docTheme, theme))
        screen.overrideUserInterfaceStyle = look == "dark" ? .dark : .light
        addChild(screen)
        screen.view.frame = view.bounds
        view.addSubview(screen.view)
        screen.didMove(toParent: self)
        defer {
            screen.willMove(toParent: nil)
            screen.view.removeFromSuperview()
            screen.removeFromParent()
        }
        try? await Task.sleep(for: .seconds(2))
        let picture = UIGraphicsImageRenderer(bounds: view.bounds).image { _ in
            screen.view.drawHierarchy(in: screen.view.bounds, afterScreenUpdates: true)
        }
        save(picture, "\(name).deck.\(look)")
    }

    private static func scroll(in view: UIView) -> UIScrollView? {
        var best: UIScrollView?
        func look(_ v: UIView) {
            if let s = v as? UIScrollView, s.bounds.width > v.window.map({ $0.bounds.width * 0.9 }) ?? 300, s.contentSize.height > best?.contentSize.height ?? 0 { best = s }
            v.subviews.forEach(look)
        }
        look(view)
        return best
    }

    private func save(_ image: UIImage, _ name: String) {
        try? image.pngData()?.write(to: LabFolder.shots.appending(path: "\(name).png"))
    }
}

/// A case as its screen: the page under its title, without the ask bar, which
/// would float over the middle of a picture this long.
private struct LabScreen: View {
    let name: String
    let tree: PageTree
    let engine: PageEngine

    var body: some View {
        let now = engine.tree ?? tree
        let theme = DocTheme(now.tokens)
        let long = name.count > 20
        NavigationStack {
            Group {
                if let notes = now.nodes.first, notes.k == "notes" {
                    NotesApp(node: notes, engine: engine, openInPage: { _ in })
                } else {
                    NativePage(tree: now, engine: engine, heading: long ? name : nil, openInPage: { _ in })
                }
            }
            .background(theme.paper.ignoresSafeArea())
            .navigationTitle(long ? "" : name)
            .navigationBarTitleDisplayMode(long ? .inline : .large)
            .toolbarColorScheme(theme.scheme, for: .navigationBar)
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if now.contents != nil { Image(systemName: "list.bullet") }
                    Image(systemName: "safari")
                    Image(systemName: "ellipsis")
                }
            }
        }
        .environment(\.docTheme, theme)
        .tint(theme.accent)
    }
}

import SwiftUI

@main
struct MarbleApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var session = DriveSession()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session)
                .tint(Palette.accentInk)
        }
        // iOS wakes the app now and then to look for notices (Notifications.swift).
        .backgroundTask(.appRefresh(Notifier.refreshTask)) {
            await Notifier.backgroundLook()
        }
    }
}

/// Four pages, side by side: Home, the drive, the agents in it, and the
/// projects they add up to. On an iPhone a swipe moves between them
/// (TabPager); an iPad has room for a sidebar instead.
///
/// The tab bar is for moving between lists, and stays where it is: it never
/// shrinks away on a scroll. What a list opens (a page, a
/// conversation, the day) takes the whole screen, with its own bar at its
/// foot (the ask bar, the composer), so there is only ever one bar there.
/// A card opens by growing into its screen and the screen shrinks back into
/// it, so the way back is the way in.
struct RootView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab: RootTab = .home
    @State private var homePath: [Route] = []
    @State private var drivePath: [Route] = []
    @State private var agentsPath: [Route] = []
    @State private var projectsPath: [Route] = []
    @State private var started = false
    @State private var notifier = Notifier.shared

    private var startScreen: String { UserDefaults.standard.string(forKey: "MarbleScreen") ?? "" }

    var body: some View {
        Group {
            if startScreen.hasPrefix("game") {
                // CI's pictures of a game on the Lock Screen and in the island.
                GameGallery(islandFirst: startScreen == "game:island")
            } else if startScreen.hasPrefix("glance") {
                // CI's pictures of the widgets and the Lock Screen.
                GlanceGallery(lock: startScreen == "glance:lock")
            } else if startScreen == "lab" {
                // The translation lab: every case, photographed whole.
                LabGallery()
            } else if startScreen.hasPrefix("dpml:") {
                // CI's pictures of DPML 2 apps drawn natively (Patterns/).
                DPMLGallery(screen: startScreen)
            } else if startScreen.hasPrefix("board") {
                // CI's pictures of the boards: `board:<fixture>`, `board-large:<fixture>`.
                BoardGallery(screen: startScreen)
            } else if session.phase == .ready && !startScreen.hasPrefix("signin") {
                tabs
            } else {
                SignInView()
            }
        }
        .onOpenURL { url in open(url) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, session.phase == .ready {
                // The followed team's game: looked at every ten seconds while open.
                GameWatch.shared.wake(session)
                Task {
                    await session.refreshAgents()
                    // A compile that went on, or ended, while the app was away.
                    if let client = session.client {
                        let projects = session.projects
                        let shown = tab == .projects || tab == .home
                        Task { shown ? await projects.refresh(with: client) : await projects.catchUp(with: client) }
                    }
                    await session.refreshDay()
                    await notifier.readStatus()
                }
            }
            if phase == .background {
                Notifier.scheduleLook()
                GameWatch.shared.sleep()
            }
        }
        .onChange(of: notifier.pendingRoute) { _, route in
            guard let route, session.phase == .ready else { return }
            notifier.pendingRoute = nil
            follow(route)
        }
        .animation(Motion.crossfade, value: session.phase == .ready)
    }

    /// Whether a page opens as a book, over the whole app.
    private func readsBook(_ route: Route) -> Bool { session.readsBook(route) }

    /// The stack of the tab in front.
    private var front: Binding<[Route]> {
        path(of: tab)
    }

    private func path(of tab: RootTab) -> Binding<[Route]> {
        switch tab {
        case .home: return $homePath
        case .drive: return $drivePath
        case .agents: return $agentsPath
        case .projects: return $projectsPath
        }
    }

    /// One of the four, whole: its stack, and what it needs from up here.
    /// The pager draws each in a controller of its own, which passes none of
    /// this down by itself.
    private func page(_ tab: RootTab, swipes: Bool) -> some View {
        TabStack(path: path(of: tab)) {
            switch tab {
            case .home: HomeView()
            case .drive: DriveHomeView()
            case .agents: AgentsView()
            case .projects: ProjectsView()
            }
        }
        .environment(session)
        .environment(\.openTab) { self.tab = $0 }
        .environment(\.tabsSwipe, swipes)
        .tint(Palette.accentInk)
    }

    private var tabs: some View {
        @Bindable var reading = session.reading
        return tabViews
            .fullScreenCover(item: $reading.opened) {
                // Its web page was asked for from inside the book.
                guard let web = reading.webNext else { return }
                reading.webNext = nil
                front.wrappedValue.append(.place(web, nil))
            } content: { item in
                ReadingCover(item: item, reading: session.reading)
            }
            .onChange(of: session.reading.opened?.path) { _, path in
                // One reader at a time: the page behind it stops.
                if let path { session.engines.drop(path) }
            }
    }

    private var tabViews: some View {
        Group {
            if UIDevice.current.userInterfaceIdiom == .phone {
                TabPager(
                    selection: $tab,
                    pages: RootTab.allCases.map { one in
                        TabPager.Page(tab: one, path: path(of: one).wrappedValue, marked: one == .agents && !session.asks.isEmpty, view: AnyView(page(one, swipes: true)))
                    },
                    reselected: { path(of: $0).wrappedValue = [] }
                )
                .ignoresSafeArea()
            } else {
                TabView(selection: $tab) {
                    ForEach(RootTab.allCases, id: \.self) { one in
                        Tab(one.title, systemImage: one.symbol, value: one) { page(one, swipes: false) }
                            // A question waiting is marked, not counted: a digit reads
                            // as a pile to clear, and one answer is all it asks for.
                            .badge(one == .agents && !session.asks.isEmpty ? Text("") : nil)
                    }
                }
                .tabViewStyle(.sidebarAdaptable)
                .tabBarMinimizeBehavior(.never)
            }
        }
        .sensoryFeedback(.selection, trigger: tab)
        .task {
            guard !started else { return }
            started = true
            await session.refresh()
            goToStartScreen()
            // A notice tapped to launch the app arrives before the tabs exist.
            if let route = notifier.pendingRoute {
                notifier.pendingRoute = nil
                follow(route)
            }
        }
    }

    /// Where a tapped notice points: the day, a page, or a conversation.
    private func follow(_ route: NoticeRoute) {
        if route.today == true {
            tab = .home
            homePath = [.today]
        } else if let path = route.path {
            tab = .drive
            drivePath = readsBook(.document(path)) ? [] : [.document(path)]
        } else if let conversation = route.conversation {
            tab = .agents
            agentsPath = [.conversation(conversation)]
        }
    }

    /// A screen named at launch (`-MarbleScreen doc:Groceries`), for the demo
    /// and for the screenshots CI takes of it.
    private func goToStartScreen() {
        let screen = startScreen.removingPercentEncoding ?? startScreen
        let parts = screen.split(separator: ":", maxSplits: 1).map(String.init)
        guard let kind = parts.first else { return }
        let arg = parts.count > 1 ? parts[1] : ""
        func doc(_ name: String) -> String? {
            session.documents.first { $0.path.hasSuffix("/" + name) || $0.path == name || $0.displayName == name }?.path
        }
        if ["drive", "folder", "doc", "web", "reading", "case"].contains(kind) { tab = .drive }
        switch kind {
        case "folder": drivePath = [.folder(arg)]
        case "today", "story": homePath = [.today]
        case "chats": homePath = [.chats(arg.isEmpty ? "Chat" : arg)]
        case "doc", "web": if let path = doc(arg) { drivePath = [.document(path)] }
        case "case":
            // One of the lab's pages, handed over by a test that drives it.
            if let page = ProcessInfo.processInfo.environment["MARBLE_LAB_PAGE"] {
                try? FileManager.default.createDirectory(at: LabFolder.cases, withIntermediateDirectories: true)
                try? page.write(to: LabFolder.cases.appending(path: "\(arg).html"), atomically: true, encoding: .utf8)
            }
            drivePath = [.document("Lab/\(arg)")]
        case "reading": Task { await startReading(arg) }
        case "agents":
            tab = .agents
            // `agents:c5` brings that agent into view, for the screenshots.
            if !arg.isEmpty {
                Task {
                    try? await Task.sleep(for: .seconds(1.5))
                    session.agentFocus = arg
                }
            }
        case "chat":
            tab = .agents
            agentsPath = [.conversation(arg)]
        case "projects": tab = .projects
        case "project":
            tab = .projects
            projectsPath = [.project(arg)]
        default: break
        }
    }

    /// `reading:library`, `reading:book`, `reading:paper` and the rest of what
    /// screenshots.sh asks for, on the sample drive's shelves.
    private func startReading(_ what: String) async {
        let reading = session.reading
        while !reading.loadedOnce { try? await Task.sleep(for: .milliseconds(100)) }
        guard let library = reading.library else { return }
        if what == "library" { drivePath = [.document(library)]; return }
        var opening = ReadingStore.Opening()
        switch what {
        case "chrome", "paper-chrome": opening.chrome = true
        case "type": opening.sheet = .type
        case "contents": opening.sheet = .contents
        case "scroll": opening.flow = "scroll"
        case "theme": opening.theme = "paper"; opening.face = "garamond"
        case "paper-page": opening.mode = "page"
        case "paper-later": opening.page = 3
        case "paper-page-later": opening.page = 3; opening.mode = "page"
        default: break
        }
        if what.hasPrefix("paper"), opening.mode == nil { opening.mode = "reflow" }
        reading.opening = opening
        reading.opened = what.hasPrefix("paper") ? reading.papers.first : reading.books.first
    }

    /// A drive link (…/a/Some/Page) opens that page; a widget's link
    /// (marble://chat/<id>) opens that conversation.
    private func open(_ url: URL) {
        if url.scheme == "marble" {
            let id = url.pathComponents.dropFirst().first
            if url.host == "chat", let id, !id.isEmpty {
                tab = .agents
                agentsPath = [.conversation(id)]
            } else if url.host == "agents" {
                tab = .agents
            } else if url.host == "today" {
                // The day's widget: the day it was drawn from.
                tab = .home
                homePath = [.today]
            }
            return
        }
        guard url.path.hasPrefix("/a/") else { return }
        let raw = String(url.path.dropFirst(3))
        let path = raw.removingPercentEncoding ?? raw
        tab = .drive
        if !readsBook(.document(path)) { drivePath.append(.document(path)) }
    }
}

/// One page's stack: its first screen, the screens it pushes, and the two
/// ways a screen is opened on it.
struct TabStack<Root: View>: View {
    @Binding var path: [Route]
    @ViewBuilder let root: Root

    @Environment(DriveSession.self) private var session
    @Namespace private var zoom
    /// Screens opened from a card, which grow out of it.
    @State private var zoomed: Set<Route> = []

    var body: some View {
        NavigationStack(path: $path) {
            root
                .navigationDestination(for: Route.self) { route in
                    RouteView(route: route, zoom: zoomed.contains(route) ? zoom : nil)
                }
        }
        .environment(\.openRoute) { route in
            if !session.readsBook(route) { path.append(route) }
        }
        .environment(\.openZoomed) { route in
            if session.readsBook(route) { return }
            zoomed.insert(route)
            path.append(route)
        }
        .environment(\.zoomSpace, zoom)
        .onChange(of: path) { _, open in
            // A screen closed: it no longer grows out of anything.
            zoomed.formIntersection(open)
        }
    }
}

struct RouteView: View {
    let route: Route
    /// Set when the screen grows out of the card that opened it.
    var zoom: Namespace.ID? = nil
    /// The conversation stepped to from this one: going back shrinks into
    /// its card, not the first one's.
    @State private var stepped: String?

    var body: some View {
        screen
            .modifier(ZoomDestination(route: stepped.map { Route.conversation($0) } ?? route, space: zoom))
            // A list keeps the tab bar; what a list opens has the screen.
            .toolbar(route.isList ? .automatic : .hidden, for: .tabBar)
    }

    @ViewBuilder
    private var screen: some View {
        switch route {
        case .folder(let path): FolderView(path: path)
        case .document(let path): DocumentScreen(path: path).id(path)
        case .place(let path, let key): DocumentScreen(path: path, reveal: key ?? "").id("\(path)#\(key ?? "")")
        case .conversation(let id):
            ConversationView(id: id, onShown: { stepped = $0 })
        case .today: TodayView()
        case .chats(let path): ChatsView(path: path)
        case .project(let name): ProjectScreen(name: name)
        }
    }
}

import SwiftUI

@main
struct MarbleApp: App {
    @State private var session = DriveSession()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session)
                .tint(Palette.accentInk)
        }
    }
}

/// Three tabs: the drive, the agents in it, and search.
struct RootView: View {
    enum Tabs: Hashable { case drive, agents, search }

    @Environment(DriveSession.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab: Tabs = .drive
    @State private var drivePath: [Route] = []
    @State private var agentsPath: [Route] = []
    @State private var searchPath: [Route] = []
    @State private var started = false

    private var startScreen: String { UserDefaults.standard.string(forKey: "MarbleScreen") ?? "" }

    var body: some View {
        Group {
            if session.phase == .ready && startScreen != "signin" {
                tabs
            } else {
                SignInView()
            }
        }
        .onOpenURL { url in open(url) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, session.phase == .ready { Task { await session.refreshAgents() } }
        }
    }

    private var tabs: some View {
        TabView(selection: $tab) {
            Tab("Drive", systemImage: "square.grid.2x2", value: Tabs.drive) {
                NavigationStack(path: $drivePath) {
                    DriveHomeView()
                        .navigationDestination(for: Route.self) { RouteView(route: $0) }
                }
                .environment(\.openRoute) { drivePath.append($0) }
            }
            Tab("Agents", systemImage: "bubble.left.and.text.bubble.right", value: Tabs.agents) {
                NavigationStack(path: $agentsPath) {
                    AgentsView()
                        .navigationDestination(for: Route.self) { RouteView(route: $0) }
                }
                .environment(\.openRoute) { agentsPath.append($0) }
            }
            .badge(session.asks.count)
            Tab(value: Tabs.search, role: .search) {
                NavigationStack(path: $searchPath) {
                    SearchView()
                        .navigationDestination(for: Route.self) { RouteView(route: $0) }
                }
                .environment(\.openRoute) { searchPath.append($0) }
            }
        }
        .tabBarMinimizeBehavior(.onScrollDown)
        .task {
            guard !started else { return }
            started = true
            await session.refresh()
            goToStartScreen()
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
        switch kind {
        case "folder": drivePath = [.folder(arg)]
        case "doc", "web": if let path = doc(arg) { drivePath = [.document(path)] }
        case "agents": tab = .agents
        case "chat":
            tab = .agents
            agentsPath = [.conversation(arg)]
        case "search": tab = .search
        default: break
        }
    }

    /// A drive link (…/a/Some/Page) opens that page.
    private func open(_ url: URL) {
        guard url.path.hasPrefix("/a/") else { return }
        let raw = String(url.path.dropFirst(3))
        let path = raw.removingPercentEncoding ?? raw
        tab = .drive
        drivePath.append(.document(path))
    }
}

struct RouteView: View {
    let route: Route

    var body: some View {
        switch route {
        case .folder(let path): FolderView(path: path)
        case .document(let path): DocumentScreen(path: path).id(path)
        case .conversation(let id): ConversationView(id: id)
        }
    }
}

import SwiftUI

/// Where the app opens: the day, whoever waits for an answer, the way into
/// every app, and how the projects stand, drawn by the agent that compiles
/// them. The pages beside it go further into each.
struct HomeView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openTab) private var openTab
    @State private var settings = false
    @State private var composing = false

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: Space.group) {
                    if let answer = session.dayAnswer, answer.day != nil {
                        TodayCard(answer: answer)
                    }
                    if !waiting.isEmpty { needsYou }
                    if !session.apps.isEmpty { AppGrid(apps: session.apps).id("apps") }
                    ProjectsGlance().id("projects")
                }
                .padding(.horizontal, Space.page)
                .padding(.top, PaperTop.reach)
                .padding(.bottom, Space.group)
                .frame(maxWidth: Space.measure)
                .frame(maxWidth: .infinity)
            }
            .task {
                // CI's pictures of the lower half (`-MarbleScreen home:projects`).
                let screen = UserDefaults.standard.string(forKey: "MarbleScreen") ?? ""
                guard screen.hasPrefix("home:") else { return }
                try? await Task.sleep(for: .seconds(4))
                proxy.scrollTo(String(screen.dropFirst(5)), anchor: .top)
            }
        }
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .overlay { if !session.loadedOnce { ProgressView() } }
        .navigationTitle("Home")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { composing = true } label: { Image(systemName: "square.and.pencil") }
                    .accessibilityLabel("New conversation")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button { settings = true } label: { Image(systemName: "person.crop.circle") }
                    .accessibilityLabel("Account")
            }
        }
        .sheet(isPresented: $settings) { SettingsView() }
        .sheet(isPresented: $composing) {
            Composer(target: nil, targetName: nil) { id in
                composing = false
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.medium, .large])
        }
        .refreshable {
            await session.refresh()
            if let client = session.client { await session.projects.catchUp(with: client) }
        }
    }

    // MARK: an answer waited for

    private var waiting: [Conversation] {
        let asked = Set(session.asks.map(\.conversation))
        return session.conversations.filter { asked.contains($0.id) || $0.state == .asking }
    }

    private var needsYou: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            HomeHeading(text: "Waiting for your answer")
            VStack(spacing: 0) {
                ForEach(Array(waiting.prefix(3).enumerated()), id: \.element.id) { i, conversation in
                    if i > 0 { Divider().overlay(Palette.line).padding(.leading, Space.l) }
                    Button { openRoute(.conversation(conversation.id)) } label: {
                        HStack(spacing: Space.m) {
                            VStack(alignment: .leading, spacing: Space.hair) {
                                Text(conversation.displayTitle)
                                    .font(.rowTitle)
                                    .foregroundStyle(Palette.ink)
                                    .lineLimit(1)
                                Text(question(conversation))
                                    .font(.rowDetail)
                                    .foregroundStyle(Palette.muted)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                            }
                            Spacer(minLength: Space.s)
                            Image(systemName: "chevron.right")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(Palette.faint)
                                .accessibilityHidden(true)
                        }
                        .padding(.horizontal, Space.l)
                        .padding(.vertical, Space.m)
                        .contentShape(.rect)
                    }
                    .buttonStyle(RowPress())
                    .accessibilityIdentifier("waiting-\(conversation.id)")
                }
                if waiting.count > 3 {
                    Divider().overlay(Palette.line).padding(.leading, Space.l)
                    Button { openTab(.agents) } label: {
                        Text("\(waiting.count - 3) more in Agents")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.accentInk)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(.rect)
                    }
                    .buttonStyle(RowPress())
                }
            }
            .clipShape(.rect(cornerRadius: Radius.card, style: .continuous))
            .surface()
        }
    }

    private func question(_ conversation: Conversation) -> String {
        guard let ask = session.asks.first(where: { $0.conversation == conversation.id }) else { return "It has a question for you." }
        return ask.questions.first?.text ?? ask.summary
    }
}

/// A heading on Home, lined up with the cards' own edge.
struct HomeHeading: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.sectionTitle)
            .foregroundStyle(Palette.ink)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - The apps

/// Every app the drive's Apps button has, in the same order, each by its own
/// mark and name.
struct AppGrid: View {
    let apps: [DriveApp]
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openTab) private var openTab
    /// Five across at the usual type size, fewer as the names grow.
    @ScaledMetric(relativeTo: .caption) private var cell: CGFloat = 66

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: cell), spacing: Space.xs, alignment: .top)], alignment: .leading, spacing: Space.l) {
            ForEach(apps) { app in
                Button { open(app) } label: {
                    VStack(spacing: Space.s - 2) {
                        AppMark(app: app)
                        Text(app.label)
                            .font(.caption)
                            .foregroundStyle(Palette.ink)
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                    }
                    .frame(maxWidth: .infinity, minHeight: 64)
                    .contentShape(.rect)
                }
                .buttonStyle(CardPress())
                .accessibilityLabel(app.label)
                .accessibilityIdentifier("app-\(app.label)")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Apps")
        .task(id: apps) { await AppMarks.shared.want(apps.compactMap(\.icon)) }
    }

    private func open(_ app: DriveApp) {
        switch app.door(day: session.dayAnswer) {
        case .tab(let tab): openTab(tab)
        case .screen(let route): openRoute(route)
        }
    }
}

// MARK: - The projects

/// How the projects stand: the sentence and the picture an agent drew of them.
/// A press in the picture opens that project here; the Projects page has the
/// work itself.
struct ProjectsGlance: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openTab) private var openTab

    var body: some View {
        let compiler = session.projects
        VStack(alignment: .leading, spacing: Space.m) {
            VStack(alignment: .leading, spacing: Space.xs) {
                Button { openTab(.projects) } label: {
                    HStack(spacing: Space.xs + 2) {
                        HomeHeading(text: "Projects")
                        Image(systemName: "chevron.right")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(Palette.faint)
                            .accessibilityHidden(true)
                        Spacer(minLength: 0)
                    }
                    .frame(minHeight: 32)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens the Projects page")
                .accessibilityIdentifier("home-projects")
                ProjectsStatus()
            }
            if let board = compiler.board {
                Text(board.headline)
                    .font(.body)
                    .foregroundStyle(Palette.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let visual = board.visual {
                    LiveCard(html: visual, answer: { open($0, on: board) }, navigates: true)
                        .surface()
                } else {
                    ProjectList(projects: board.projects)
                }
            } else {
                let floor = ProjectFloor.build(session.conversations, asks: session.asks, now: Date())
                if !floor.isEmpty { ProjectList(projects: floor) }
            }
        }
        .animation(Motion.settle, value: compiler.board)
        .task {
            // Not tied to the view: a compile outlives the page.
            guard let client = session.client else { return }
            Task { await compiler.refresh(with: client) }
        }
    }

    /// A press in the picture: `project:<name>` opens that project.
    private func open(_ answer: String, on board: ProjectsBoard) {
        guard let name = board.project(answered: answer) else { return }
        openRoute(.project(name))
    }
}

extension ProjectsBoard {
    /// The project a press in the picture names (`project:<name>`), when the
    /// board has it.
    func project(answered answer: String) -> String? {
        guard answer.hasPrefix("project:") else { return nil }
        let name = String(answer.dropFirst("project:".count)).trimmingCharacters(in: .whitespaces)
        return projects.contains { $0.name == name } ? name : nil
    }
}

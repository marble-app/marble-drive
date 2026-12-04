import SwiftUI

/// What the owner has to do, project by project: a board an agent on the
/// drive compiles (ProjectsCompiler), drawn fresh each time, and opened one
/// project at a time. Before the first board comes back, the projects the
/// phone can see on its own (ProjectFloor).
struct ProjectsView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute

    private var compiler: ProjectsCompiler { session.projects }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Space.l) {
                status
                if let board = compiler.board {
                    Text(board.headline)
                        .font(.title2.weight(.semibold))
                        .tracking(Tracking.title)
                        .foregroundStyle(Palette.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let visual = board.visual {
                        LiveCard(html: visual, answer: { open($0, on: board) }, navigates: true)
                            .surface()
                    }
                    ProjectList(projects: board.projects)
                } else {
                    let floor = ProjectFloor.build(session.conversations, asks: session.asks, now: Date())
                    if !floor.isEmpty {
                        Text("While the board is made: what your agents are on")
                            .font(.subheadline)
                            .foregroundStyle(Palette.muted)
                            .padding(.top, Space.xs)
                        ProjectList(projects: floor)
                    } else if !compiler.isCompiling {
                        Quiet(title: "Nothing on the board yet", detail: "Pull down to compile your projects.", symbol: "checklist")
                            .padding(.top, Space.group)
                    }
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.top, PaperTop.reach)
            .padding(.bottom, Space.group)
            .frame(maxWidth: Space.measure, alignment: .leading)
            .frame(maxWidth: .infinity)
            .animation(Motion.settle, value: compiler.board)
        }
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .navigationTitle("Projects")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { compile() } label: {
                    if compiler.isCompiling { ProgressView() } else { Image(systemName: "arrow.clockwise") }
                }
                .disabled(compiler.isCompiling)
                .accessibilityLabel(compiler.isCompiling ? "Compiling" : "Compile again")
            }
        }
        .refreshable { compile() }
        .task {
            guard let client = session.client else { return }
            if session.projectsConversation?.running == true {
                Task { await compiler.resume(session.projectsConversation, with: client) }
            } else if compiler.needsCompile() {
                compile()
            }
        }
    }

    /// A compile outlives the tab: it belongs to the session, not this view.
    private func compile() {
        guard let client = session.client else { return }
        Task { await compiler.compile(with: client) }
    }

    /// A press in the picture: `project:<name>` opens that project.
    private func open(_ answer: String, on board: ProjectsBoard) {
        guard answer.hasPrefix("project:") else { return }
        let name = String(answer.dropFirst("project:".count)).trimmingCharacters(in: .whitespaces)
        if board.projects.contains(where: { $0.name == name }) { openRoute(.project(name)) }
    }

    // MARK: the status line

    @ViewBuilder
    private var status: some View {
        switch compiler.phase {
        case .compiling(let since):
            HStack(spacing: Space.s) {
                ProgressView().controlSize(.small)
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(compilingLine(since: since, now: context.date))
                        .font(.subheadline)
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                }
            }
            .accessibilityElement(children: .combine)
        case .failed(let why):
            VStack(alignment: .leading, spacing: Space.xs) {
                Text(why)
                    .font(.subheadline)
                    .foregroundStyle(Palette.caution)
                    .fixedSize(horizontal: false, vertical: true)
                if let id = compiler.conversationId {
                    Button("Open the conversation") { openRoute(.conversation(id)) }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.accentInk)
                        .buttonStyle(.plain)
                }
            }
        case .idle:
            if let board = compiler.board {
                TimelineView(.periodic(from: .now, by: 60)) { context in
                    Text(context.date.timeIntervalSince(board.compiledAt) < 60 ? "Made just now" : "Made \(Ago.long(board.compiledAt))")
                        .font(.subheadline)
                        .foregroundStyle(Palette.faint)
                }
            }
        }
    }

    private func compilingLine(since: Date, now: Date) -> String {
        let doing = session.projectsConversation?.activity ?? session.projectsConversation?.lastStep
        let elapsed = Elapsed.short(now.timeIntervalSince(since))
        return [doing ?? "Putting your projects together", elapsed].joined(separator: " · ")
    }
}

// MARK: - The projects, one row each

struct ProjectList: View {
    let projects: [Project]
    @Environment(\.openRoute) private var openRoute

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(projects.enumerated()), id: \.element.id) { i, project in
                if i > 0 { Divider().overlay(Palette.line).padding(.leading, Space.l + 4) }
                Button { openRoute(.project(project.name)) } label: { ProjectRow(project: project) }
                    .buttonStyle(RowPress())
                    .accessibilityIdentifier("project-\(project.name)")
            }
        }
        .clipShape(.rect(cornerRadius: Radius.card, style: .continuous))
        .surface()
    }
}

/// A project in one line: its folder's colour, its name and where it
/// stands, the next thing to do, and how far along it is.
struct ProjectRow: View {
    let project: Project

    var body: some View {
        let tint = ProjectLook.tint(project)
        HStack(alignment: .center, spacing: Space.m) {
            Capsule()
                .fill(tint)
                .frame(width: 4)
                .padding(.vertical, 2)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                    Text(project.name)
                        .font(.rowTitle)
                        .foregroundStyle(Palette.ink)
                        .lineLimit(2)
                    Spacer(minLength: Space.s)
                    Text(project.state.label)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(ProjectLook.color(project.state, tint: tint))
                }
                if let next = project.next {
                    Text(next)
                        .font(.subheadline)
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                }
            }
            if let progress = project.progress {
                ProgressRing(value: progress, tint: tint)
                    .frame(width: 28, height: 28)
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
                .accessibilityHidden(true)
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.l)
        .padding(.vertical, Space.m)
        .frame(minHeight: 56)
        .contentShape(.rect)
    }
}

/// How far along, as a ring in the project's colour.
struct ProgressRing: View {
    let value: Double
    let tint: Color

    var body: some View {
        ZStack {
            Circle().stroke(Palette.line, lineWidth: 3)
            Circle()
                .trim(from: 0, to: max(0.001, value))
                .stroke(tint, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .accessibilityElement()
        .accessibilityLabel("\(Int((value * 100).rounded())) percent done")
    }
}

/// The colours a project and its items wear.
enum ProjectLook {
    @MainActor
    static func tint(_ project: Project) -> Color {
        project.folder.map { DriveColors.folder($0) } ?? Palette.accentInk
    }

    static func color(_ state: ProjectState, tint: Color) -> Color {
        switch state {
        case .needsYou: return Palette.caution
        case .moving: return tint
        case .waiting: return Palette.muted
        case .stalled: return Palette.danger
        case .done: return Palette.faint
        }
    }

    static func symbol(_ status: ItemStatus) -> String {
        switch status {
        case .waiting: return "exclamationmark.circle.fill"
        case .todo: return "circle"
        case .doing: return "circle.dotted.circle"
        case .done: return "checkmark.circle.fill"
        }
    }

    static func color(_ status: ItemStatus, tint: Color) -> Color {
        switch status {
        case .waiting: return Palette.caution
        case .todo: return Palette.muted
        case .doing: return tint
        case .done: return Palette.faint
        }
    }

    /// "2027-04-08" as "Apr 8"; anything else as it was written.
    static func due(_ raw: String) -> String {
        let read = DateFormatter()
        read.locale = Locale(identifier: "en_US_POSIX")
        read.dateFormat = "yyyy-MM-dd"
        guard let date = read.date(from: raw) else { return raw }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }
}

// MARK: - A project

/// One project opened: where it stands, the next thing, its items by state
/// (each opening in place to what it involves and where it leads), and the
/// agents at work in its folder.
struct ProjectScreen: View {
    let name: String
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var opened: Set<String> = []
    @State private var showsDone = false
    /// The project as it was when the screen opened.
    @State private var kept: Project?

    private var project: Project? {
        Self.shown(name, board: session.projects.board, floor: ProjectFloor.build(session.conversations, asks: session.asks, now: Date()), kept: kept)
    }

    /// The project a screen shows: the board's, else the floor's, else the
    /// one it was opened on. A board that lands while a floor project is
    /// open, or that renames it, never empties the screen being read.
    static func shown(_ name: String, board: ProjectsBoard?, floor: [Project], kept: Project?) -> Project? {
        board?.projects.first { $0.name == name } ?? floor.first { $0.name == name } ?? kept
    }

    var body: some View {
        Group {
            if let project {
                content(project)
            } else {
                Quiet(title: "Not on the board any more", detail: "The last compile left this project out.", symbol: "checklist")
            }
        }
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .navigationTitle(name)
        .onAppear { if kept == nil { kept = project } }
    }

    private func content(_ project: Project) -> some View {
        let tint = ProjectLook.tint(project)
        return ScrollView {
            VStack(alignment: .leading, spacing: Space.xl) {
                header(project, tint: tint)
                if let next = project.next {
                    VStack(alignment: .leading, spacing: Space.xs) {
                        Text("Next")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(tint)
                        Text(next)
                            .font(.body.weight(.medium))
                            .foregroundStyle(Palette.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(Space.l)
                    .background(DriveColors.wash(tint, amount: 0.12), in: .rect(cornerRadius: Radius.card, style: .continuous))
                    .accessibilityElement(children: .combine)
                }
                ForEach(ItemStatus.allCases, id: \.self) { status in
                    let items = project.items.filter { $0.status == status }
                    if !items.isEmpty { group(status, items, tint: tint) }
                }
                agents(project)
            }
            .padding(.horizontal, Space.page)
            .padding(.top, PaperTop.reach)
            .padding(.bottom, Space.group)
            .frame(maxWidth: Space.measure, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
    }

    private func header(_ project: Project, tint: Color) -> some View {
        VStack(alignment: .leading, spacing: Space.s) {
            HStack(spacing: Space.s) {
                if let folder = project.folder {
                    DriveGlyph(kind: .folder, size: 13, color: DriveColors.folder(folder))
                    Text(folder.replacingOccurrences(of: "/", with: " › "))
                        .font(.footnote)
                        .foregroundStyle(tint)
                        .lineLimit(1)
                    Text("·").font(.footnote).foregroundStyle(Palette.faint)
                }
                Text(project.state.label)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(ProjectLook.color(project.state, tint: tint))
            }
            if let progress = project.progress {
                ProgressView(value: progress)
                    .tint(tint)
                    .accessibilityLabel("\(Int((progress * 100).rounded())) percent done")
            }
            if !project.summary.isEmpty {
                Text(project.summary)
                    .font(.body)
                    .foregroundStyle(Palette.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    @ViewBuilder
    private func group(_ status: ItemStatus, _ items: [ProjectItem], tint: Color) -> some View {
        VStack(alignment: .leading, spacing: Space.s) {
            if status == .done {
                Button {
                    withAnimation(Motion.settle) { showsDone.toggle() }
                } label: {
                    HStack(spacing: Space.xs) {
                        Text("\(items.count) done")
                        Image(systemName: "chevron.down")
                            .font(.caption.weight(.semibold))
                            .rotationEffect(.degrees(showsDone ? 180 : 0))
                    }
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.muted)
                    .frame(minHeight: 44)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(showsDone ? "Hide \(items.count) done" : "Show \(items.count) done")
            } else {
                Text(status.label)
                    .font(.sectionTitle)
                    .foregroundStyle(Palette.ink)
                    .accessibilityAddTraits(.isHeader)
            }
            if status != .done || showsDone {
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                        if i > 0 { Divider().overlay(Palette.line).padding(.leading, 44) }
                        ItemRow(item: item, tint: tint, open: opened.contains(item.title)) {
                            withAnimation(Motion.settle) {
                                if opened.contains(item.title) { opened.remove(item.title) } else { opened.insert(item.title) }
                            }
                        } go: { route in
                            openRoute(route)
                        }
                    }
                }
                .surface()
            }
        }
    }

    @ViewBuilder
    private func agents(_ project: Project) -> some View {
        let working = project.folder.map { folder in
            session.conversations.filter { ($0.target ?? "").hasPrefix(folder + "/") }.prefix(6).map { $0 }
        } ?? []
        if !working.isEmpty {
            VStack(alignment: .leading, spacing: Space.s) {
                Text("Agents on this")
                    .font(.sectionTitle)
                    .foregroundStyle(Palette.ink)
                    .accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(Array(working.enumerated()), id: \.element.id) { i, talk in
                        if i > 0 { Divider().overlay(Palette.line).padding(.leading, 44) }
                        Button { openRoute(.conversation(talk.id)) } label: {
                            HStack(spacing: Space.m) {
                                StatusDot(state: talk.state, size: 9)
                                    .frame(width: 20)
                                Text(talk.displayTitle)
                                    .font(.rowTitle)
                                    .foregroundStyle(Palette.ink)
                                    .lineLimit(1)
                                Spacer(minLength: Space.s)
                                Text(Ago.short(talk.updatedAt))
                                    .font(.age)
                                    .foregroundStyle(Palette.faint)
                            }
                            .padding(.horizontal, Space.l)
                            .frame(minHeight: 52)
                            .contentShape(.rect)
                        }
                        .buttonStyle(RowPress())
                    }
                }
                .surface()
            }
        }
    }
}

/// One thing to do. A press opens it in place, to what it involves and an
/// Open button for its page or conversation.
struct ItemRow: View {
    let item: ProjectItem
    let tint: Color
    let open: Bool
    var toggle: () -> Void
    var go: (Route) -> Void
    @Environment(DriveSession.self) private var session

    private var link: ProjectLink? { ProjectLink.parse(item.link) }
    private var opens: Bool { item.detail != nil || link != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            Button(action: toggle) {
                HStack(alignment: .firstTextBaseline, spacing: Space.m) {
                    Image(systemName: ProjectLook.symbol(item.status))
                        .foregroundStyle(ProjectLook.color(item.status, tint: tint))
                        .frame(width: 20)
                        .accessibilityHidden(true)
                    Text(item.title)
                        .font(.rowTitle)
                        .foregroundStyle(item.status == .done ? Palette.muted : Palette.ink)
                        .strikethrough(item.status == .done, color: Palette.faint)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: Space.s)
                    if let due = item.due {
                        Text(ProjectLook.due(due))
                            .font(.age)
                            .foregroundStyle(Palette.faint)
                    }
                    if opens {
                        Image(systemName: "chevron.down")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.faint)
                            .rotationEffect(.degrees(open ? 180 : 0))
                            .accessibilityHidden(true)
                    }
                }
                .frame(minHeight: 28)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(!opens)
            .accessibilityIdentifier("item-\(item.title)")
            .accessibilityValue(item.status.label)
            .accessibilityHint(opens ? (open ? "Closes it" : "Opens it") : "")

            if open {
                VStack(alignment: .leading, spacing: Space.s) {
                    if let detail = item.detail {
                        Text(detail)
                            .font(.subheadline)
                            .foregroundStyle(Palette.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let link {
                        Button(label(link)) { go(link.route) }
                            .font(.subheadline.weight(.medium))
                            .buttonStyle(.bordered)
                            .buttonBorderShape(.capsule)
                            .tint(tint)
                    }
                }
                .padding(.leading, 20 + Space.m)
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .padding(.horizontal, Space.l)
        .padding(.vertical, Space.m)
    }

    private func label(_ link: ProjectLink) -> String {
        switch link {
        case .document(let path):
            let name = session.documents.first { $0.path == path }?.displayName ?? path.split(separator: "/").last.map(String.init) ?? path
            return "Open \(name)"
        case .conversation:
            return "Open the conversation"
        }
    }
}

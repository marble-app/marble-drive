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
            // Not tied to the view: a compile outlives the tab.
            guard let client = session.client else { return }
            Task { await compiler.refresh(with: client) }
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

/// A project in one line, in its own colour: where it stands as an icon, its
/// name and that state in words, the next thing to do, and how far along it is.
struct ProjectRow: View {
    let project: Project

    var body: some View {
        let tint = ProjectLook.tint(project)
        let stateColor = ProjectLook.color(project.state, tint: tint)
        HStack(alignment: .center, spacing: Space.m) {
            Image(systemName: ProjectLook.symbol(project.state))
                .font(.system(size: 20))
                .foregroundStyle(stateColor)
                .frame(width: 24)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                    Text(project.name)
                        .font(.rowTitle)
                        .foregroundStyle(Palette.ink)
                        .lineLimit(2)
                    Spacer(minLength: Space.s)
                    Text(project.state.label)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(project.state == .needsYou ? Palette.ink : Palette.muted)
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
        if let hex = project.color, let own = DriveColors.tint(hex) { return own }
        return project.folder.map { DriveColors.folder($0) } ?? Palette.accentInk
    }

    /// Colour says which project, and the icon and the word say how it
    /// stands. What needs you has no colour of its own: when most of the
    /// board does, one colour for it makes nothing stand out.
    static func color(_ state: ProjectState, tint: Color) -> Color {
        switch state {
        case .needsYou, .moving: return tint
        case .waiting, .stalled: return Palette.muted
        case .done: return Palette.faint
        }
    }

    /// The icon a state wears beside its colour, as the board's picture draws it.
    static func symbol(_ state: ProjectState) -> String {
        switch state {
        case .needsYou: return "exclamationmark.circle.fill"
        case .moving: return "arrow.forward.circle.fill"
        case .waiting: return "hourglass.circle.fill"
        case .stalled: return "pause.circle.fill"
        case .done: return "checkmark.circle.fill"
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
        case .waiting, .doing: return tint
        case .todo: return Palette.muted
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

/// One project opened: where it stands, the next thing, its items by state,
/// and the agents at work in its folder. Each item can be acted on: its ring
/// ticks it, a swipe ticks it or takes it off the board, and a press opens it
/// in place to its detail and what can be done with it (open its page or
/// conversation, start an agent on it). What the owner does is kept on the
/// phone beside the board (ItemMark) and told to the next compile.
struct ProjectScreen: View {
    let name: String
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var opened: Set<String> = []
    @State private var showsDone = false
    /// The project as it was when the screen opened.
    @State private var kept: Project?
    /// The item an agent is being asked about.
    @State private var asking: AskAbout?
    /// What was just taken off the board, for a few seconds, to put back.
    @State private var takenOff: TakenOff?

    private var compiler: ProjectsCompiler { session.projects }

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
        .sheet(item: $asking) { ask in
            Composer(target: ask.target, targetName: ask.targetName, initial: ask.prompt) { id in
                asking = nil
                compiler.started(id, on: ask.item, in: ask.project)
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.medium, .large])
        }
    }

    /// `base` is the project as the board has it; what shows is the project
    /// as the owner left it.
    private func content(_ base: Project) -> some View {
        let project = compiler.shown(base)
        let tint = ProjectLook.tint(project)
        let was = Dictionary(base.items.map { ($0.title, $0.status) }, uniquingKeysWith: { first, _ in first })
        return List {
            Section {
                header(project, tint: tint)
                if let next = project.next { nextStep(next, tint: tint) }
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: Space.xs, leading: 0, bottom: Space.s, trailing: 0))
            ForEach(ItemStatus.allCases, id: \.self) { status in
                let items = project.items.filter { $0.status == status }
                if !items.isEmpty { group(status, items, in: project, was: was, tint: tint) }
            }
            if project.items.isEmpty {
                Section {
                    Text("Nothing left to do here. A new compile may bring more.")
                        .font(.subheadline)
                        .foregroundStyle(Palette.muted)
                }
            }
            agents(project)
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .contentMargins(.top, PaperTop.reach, for: .scrollContent)
        .animation(Motion.settle, value: compiler.marks)
        .safeAreaInset(edge: .bottom) {
            if let takenOff { undo(takenOff) }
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
                Label(project.state.label, systemImage: ProjectLook.symbol(project.state))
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
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func nextStep(_ next: String, tint: Color) -> some View {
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

    // MARK: the items

    @ViewBuilder
    private func group(_ status: ItemStatus, _ items: [ProjectItem], in project: Project, was: [String: ItemStatus], tint: Color) -> some View {
        Section {
            if status != .done || showsDone {
                ForEach(items, id: \.title) { item in
                    row(item, in: project, was: was[item.title] ?? item.status, tint: tint)
                }
            }
        } header: {
            if status == .done {
                HStack {
                    Button {
                        withAnimation(Motion.settle) { showsDone.toggle() }
                    } label: {
                        HStack(spacing: Space.xs) {
                            Image(systemName: ProjectLook.symbol(ItemStatus.done))
                                .foregroundStyle(ProjectLook.color(ItemStatus.done, tint: tint))
                            Text("\(items.count) done")
                            Image(systemName: "chevron.down")
                                .font(.caption.weight(.semibold))
                                .rotationEffect(.degrees(showsDone ? 180 : 0))
                        }
                        .foregroundStyle(Palette.muted)
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(showsDone ? "Hide \(items.count) done" : "Show \(items.count) done")
                    Spacer(minLength: Space.s)
                    if showsDone {
                        Button("Clear") { clearDone(in: project) }
                            .buttonStyle(.borderless)
                            .foregroundStyle(Palette.accentInk)
                            .accessibilityLabel("Take the done items off the board")
                    }
                }
                .font(.subheadline.weight(.medium))
                .textCase(nil)
            } else {
                HStack(spacing: Space.s) {
                    Image(systemName: ProjectLook.symbol(status))
                        .foregroundStyle(ProjectLook.color(status, tint: tint))
                    Text(status.label)
                        .foregroundStyle(Palette.ink)
                    Text("\(items.count)")
                        .foregroundStyle(Palette.faint)
                }
                .font(.sectionTitle)
                .textCase(nil)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
            }
        }
    }

    private func row(_ item: ProjectItem, in project: Project, was: ItemStatus, tint: Color) -> some View {
        let done = item.status == .done
        return ItemRow(
            item: item,
            tint: tint,
            open: opened.contains(item.title),
            toggle: { withAnimation(Motion.settle) { opened.formSymmetricDifference([item.title]) } },
            tick: { tick(item, in: project, was: was) },
            ask: { ask(item, in: project) },
            go: { openRoute($0) }
        )
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            Button(done ? "Not done" : "Done", systemImage: done ? "arrow.uturn.backward" : "checkmark") {
                tick(item, in: project, was: was)
            }
            .tint(done ? Palette.muted : Palette.accentInk)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button("Remove", systemImage: "trash", role: .destructive) { remove(item, in: project) }
            if !done {
                Button("Ask an agent", systemImage: "bubble.left.and.text.bubble.right") { ask(item, in: project) }
                    .tint(Palette.accentInk)
            }
        }
        .contextMenu {
            Button(done ? "Not done" : "Mark done", systemImage: done ? "arrow.uturn.backward" : "checkmark.circle") {
                tick(item, in: project, was: was)
            }
            ForEach(ItemRow.ways(item, documents: session.documents), id: \.self) { way in
                Button(way.label, systemImage: way.symbol) { openRoute(way.route) }
            }
            if !done {
                Button("Ask an agent", systemImage: "bubble.left.and.text.bubble.right") { ask(item, in: project) }
            }
            Button("Copy", systemImage: "doc.on.doc") {
                UIPasteboard.general.string = [item.title, item.detail].compactMap { $0 }.joined(separator: "\n")
            }
            Button("Remove from the board", systemImage: "trash", role: .destructive) { remove(item, in: project) }
        }
    }

    private func tick(_ item: ProjectItem, in project: Project, was: ItemStatus) {
        compiler.tick(item.title, in: project.name, done: item.status != .done, was: was)
    }

    private func remove(_ item: ProjectItem, in project: Project) {
        compiler.remove(item.title, in: project.name)
        opened.remove(item.title)
        show(TakenOff(project: project.name, titles: [item.title]))
    }

    private func clearDone(in project: Project) {
        let titles = project.items.filter { $0.status == .done }.map(\.title)
        guard !titles.isEmpty else { return }
        compiler.clearDone(in: project)
        show(TakenOff(project: project.name, titles: titles))
    }

    private func ask(_ item: ProjectItem, in project: Project) {
        var target: String?
        var targetName: String?
        if case .document(let path)? = ProjectLink.parse(item.link) {
            target = path
            targetName = session.documents.first { $0.path == path }?.displayName ?? path.split(separator: "/").last.map(String.init)
        }
        asking = AskAbout(project: project.name, item: item.title, target: target, targetName: targetName, prompt: AskAbout.prompt(item, in: project))
    }

    // MARK: putting back what was taken off

    private func show(_ off: TakenOff) {
        withAnimation(Motion.settle) { takenOff = off }
        Task {
            try? await Task.sleep(for: .seconds(5))
            if takenOff == off { withAnimation(Motion.settle) { takenOff = nil } }
        }
    }

    private func undo(_ off: TakenOff) -> some View {
        HStack(spacing: Space.m) {
            Text(off.titles.count == 1 ? "Took “\(off.titles[0])” off the board" : "Took \(off.titles.count) done items off the board")
                .font(.subheadline)
                .foregroundStyle(Palette.ink)
                .lineLimit(1)
            Spacer(minLength: Space.s)
            Button("Undo") {
                for title in off.titles { compiler.remove(title, in: off.project, false) }
                withAnimation(Motion.settle) { takenOff = nil }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.accentInk)
            .frame(minHeight: 44)
        }
        .padding(.horizontal, Space.l)
        .glassEffect(.regular, in: .capsule)
        .padding(.horizontal, Space.page)
        .padding(.bottom, Space.s)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }

    // MARK: the agents in its folder

    @ViewBuilder
    private func agents(_ project: Project) -> some View {
        let working = project.folder.map { folder in
            session.conversations.filter { ($0.target ?? "").hasPrefix(folder + "/") }.prefix(6).map { $0 }
        } ?? []
        if !working.isEmpty {
            Section {
                ForEach(working) { talk in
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
                        .frame(minHeight: 36)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.borderless)
                }
            } header: {
                Text("Agents on this")
                    .font(.sectionTitle)
                    .foregroundStyle(Palette.ink)
                    .textCase(nil)
                    .accessibilityAddTraits(.isHeader)
            }
        }
    }
}

/// An item an agent is about to be asked about: the composer opens on a
/// draft the owner can change, about its page when it has one.
struct AskAbout: Identifiable {
    let project: String
    let item: String
    let target: String?
    let targetName: String?
    let prompt: String

    var id: String { ItemMark.key(project, item) }

    static func prompt(_ item: ProjectItem, in project: Project) -> String {
        var parts = ["Help me with this, from my \(project.name) project: \(item.title)."]
        if let detail = item.detail { parts.append(detail) }
        if let due = item.due { parts.append("It is due \(ProjectLook.due(due)).") }
        if case .conversation(let id)? = ProjectLink.parse(item.link) { parts.append("An earlier conversation about it is chat:\(id).") }
        return parts.joined(separator: "\n\n")
    }
}

/// Items just taken off a project's board.
struct TakenOff: Equatable {
    let project: String
    let titles: [String]
    let id = UUID()
}

/// One thing to do. Its ring ticks it; a press on its words opens it in
/// place to what it involves and what can be done with it.
struct ItemRow: View {
    let item: ProjectItem
    let tint: Color
    let open: Bool
    var toggle: () -> Void
    var tick: () -> Void
    var ask: () -> Void
    var go: (Route) -> Void
    @Environment(DriveSession.self) private var session

    private var done: Bool { item.status == .done }

    /// Where an item leads, as buttons: its page, its conversation, and the
    /// conversation started on it from the phone.
    struct Way: Hashable {
        let label: String
        let symbol: String
        let route: Route
    }

    static func ways(_ item: ProjectItem, documents: [DriveItem]) -> [Way] {
        var out: [Way] = []
        switch ProjectLink.parse(item.link) {
        case .document(let path)?:
            let name = documents.first { $0.path == path }?.displayName ?? path.split(separator: "/").last.map(String.init) ?? path
            out.append(Way(label: "Open \(name)", symbol: "doc.text", route: .document(path)))
        case .conversation(let id)?:
            out.append(Way(label: "Open the conversation", symbol: "bubble.left.and.text.bubble.right", route: .conversation(id)))
        case nil:
            break
        }
        if let started = item.started, item.link != "chat:\(started)" {
            out.append(Way(label: "Open the agent you started", symbol: "bubble.left.and.text.bubble.right", route: .conversation(started)))
        }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            HStack(alignment: .center, spacing: Space.xs) {
                Button(action: tick) {
                    Image(systemName: ProjectLook.symbol(item.status))
                        .font(.system(size: 21, weight: .regular))
                        .foregroundStyle(ProjectLook.color(item.status, tint: tint))
                        .contentTransition(.symbolEffect(.replace))
                        .frame(width: 36, height: 40)
                        .contentShape(.rect)
                }
                .buttonStyle(.borderless)
                .sensoryFeedback(.selection, trigger: done)
                .accessibilityIdentifier("tick-\(item.title)")
                .accessibilityLabel(done ? "Mark not done" : "Mark done")
                .accessibilityValue(item.status.label)

                Button(action: toggle) {
                    HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                        Text(item.title)
                            .font(.rowTitle)
                            .foregroundStyle(done ? Palette.muted : Palette.ink)
                            .strikethrough(done, color: Palette.faint)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: Space.s)
                        if let due = item.due {
                            Text(ProjectLook.due(due))
                                .font(.age)
                                .foregroundStyle(Palette.faint)
                        }
                        Image(systemName: "chevron.down")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.faint)
                            .rotationEffect(.degrees(open ? 180 : 0))
                            .accessibilityHidden(true)
                    }
                    .frame(minHeight: 40)
                    .contentShape(.rect)
                }
                .buttonStyle(.borderless)
                .accessibilityIdentifier("item-\(item.title)")
                .accessibilityValue(item.status.label)
                .accessibilityHint(open ? "Closes it" : "Opens what you can do with it")
            }

            if open {
                panel
                    .padding(.leading, 36 + Space.xs)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .padding(.vertical, Space.hair)
    }

    /// What it involves, and what can be done with it.
    private var panel: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            if let detail = item.detail {
                Text(detail)
                    .font(.subheadline)
                    .foregroundStyle(Palette.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            FlowLayout(spacing: Space.s) {
                ForEach(Self.ways(item, documents: session.documents), id: \.self) { way in
                    Button { go(way.route) } label: { Label(way.label, systemImage: way.symbol) }
                        .buttonStyle(.bordered)
                        .tint(tint)
                }
                if !done {
                    Button(action: ask) { Label("Ask an agent", systemImage: "bubble.left.and.text.bubble.right") }
                        .buttonStyle(.bordered)
                        .tint(tint)
                }
                Button(action: tick) {
                    Label(done ? "Not done" : "Done", systemImage: done ? "arrow.uturn.backward" : "checkmark")
                }
                .buttonStyle(.bordered)
                .tint(Palette.muted)
            }
            .font(.subheadline.weight(.medium))
            .buttonBorderShape(.capsule)
        }
        .padding(.bottom, Space.xs)
    }
}

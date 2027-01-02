import SwiftUI

// The Projects page: the work itself. Home has the picture of where the
// projects stand; here each is opened up to what is going on in it, what comes
// next, and the first things to do, which tick and open in place.

/// A project on the Projects page. Its head opens the whole of it.
struct ProjectOpened: View {
    /// How many things to do show before the project has to be opened.
    static let first = 3

    let base: Project
    let ask: (AskAbout) -> Void
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var opened: Set<String> = []
    /// The things shown, held while the page is read, so that one just ticked
    /// stays under the finger to be unticked instead of leaving at once.
    @State private var held: [String] = []

    private var compiler: ProjectsCompiler { session.projects }

    /// What is left to do, the things that wait on you before the rest.
    static func left(_ project: Project) -> [ProjectItem] {
        let order: [ItemStatus] = [.waiting, .doing, .todo]
        return order.flatMap { status in project.items.filter { $0.status == status } }
    }

    var body: some View {
        let project = compiler.shown(base)
        let tint = ProjectLook.tint(project)
        let left = Self.left(project)
        let shown = held.compactMap { title in project.items.first { $0.title == title } }
        VStack(alignment: .leading, spacing: 0) {
            Button { openRoute(.project(project.name)) } label: { head(project, tint: tint) }
                .buttonStyle(RowPress())
                .accessibilityIdentifier("project-\(project.name)")
            ForEach(shown, id: \.title) { item in
                Divider().overlay(Palette.line).padding(.leading, Space.l)
                ItemRow(
                    item: item,
                    tint: tint,
                    open: opened.contains(item.title),
                    toggle: { withAnimation(Motion.settle) { opened.formSymmetricDifference([item.title]) } },
                    tick: { tick(item, in: project) },
                    ask: { ask(AskAbout.about(item, in: project, documents: session.documents)) },
                    go: { openRoute($0) }
                )
                .padding(.leading, Space.s + 2)
                .padding(.trailing, Space.l)
                .padding(.vertical, Space.hair)
            }
            let more = left.filter { !held.contains($0.title) }.count
            if more > 0 {
                Divider().overlay(Palette.line).padding(.leading, Space.l)
                Button { openRoute(.project(project.name)) } label: {
                    Text("\(more) more to do")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(tint)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .padding(.horizontal, Space.l)
                        .contentShape(.rect)
                }
                .buttonStyle(RowPress())
                .accessibilityIdentifier("more-\(project.name)")
            }
        }
        .clipShape(.rect(cornerRadius: Radius.card, style: .continuous))
        .surface()
        .onChange(of: base, initial: true) { _, now in
            held = Self.left(compiler.shown(now)).prefix(Self.first).map(\.title)
        }
    }

    private func head(_ project: Project, tint: Color) -> some View {
        HStack(alignment: .top, spacing: Space.m) {
            VStack(alignment: .leading, spacing: Space.xs) {
                Text(project.name)
                    .font(.sectionTitle)
                    .foregroundStyle(tint)
                    .multilineTextAlignment(.leading)
                Label(project.state.label, systemImage: ProjectLook.symbol(project.state))
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Palette.muted)
                if !project.summary.isEmpty {
                    Text(project.summary)
                        .font(.subheadline)
                        .foregroundStyle(Palette.ink)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, Space.xs)
                }
            }
            Spacer(minLength: 0)
            if let progress = project.progress {
                ProgressRing(value: progress, tint: tint)
                    .frame(width: 28, height: 28)
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
                .padding(.top, Space.xs)
                .accessibilityHidden(true)
        }
        .padding(Space.l)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
    }

    private func tick(_ item: ProjectItem, in project: Project) {
        let was = base.items.first { $0.title == item.title }?.status ?? item.status
        withAnimation(Motion.colour) {
            compiler.tick(item.title, in: project.name, done: item.status != .done, was: was)
        }
    }
}

/// How fresh the board is, or how the compile under way is going.
struct ProjectsStatus: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute

    private var compiler: ProjectsCompiler { session.projects }

    var body: some View {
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

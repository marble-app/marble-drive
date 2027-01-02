import SwiftUI

/// The agents in the drive, today first. Today's are in four sections by what
/// each needs from you (a question waiting, work under way, work finished and
/// not yet read, the rest); every earlier day is put away in a stack below.
///
/// The same agents in the same order at three distances: one to a screen
/// (a flick is one agent), a grid of tiles, or a list of rows. A pinch moves
/// between them, as in Photos, and keeps the agent under the fingers in view;
/// the toolbar's menu picks one too, and the choice is kept.
struct AgentsView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.tabsSwipe) private var tabsSwipe
    @AppStorage("agents.density") private var densityRaw = AgentDensity.grid.rawValue
    @State private var composing = false
    /// Earlier days opened in place, and how many days are offered.
    @State private var openDays: Set<Date> = []
    @State private var daysShown = 7
    @State private var now = Date()
    @State private var frames = AgentFrames()
    /// The pinch as it happens, for a little give before the switch.
    @State private var pinch: CGFloat = 1
    @State private var pinchAnchor: UnitPoint = .center
    /// The page at the top, one at a time: set to bring one into view.
    @State private var page: String?
    /// The tab's size: its width for how many tiles fit across, and both
    /// for the agent mid-screen.
    @State private var width: CGFloat = 390
    @State private var height: CGFloat = 700
    /// The agent to bring into view once the next density has laid out:
    /// where you were, so a change of view keeps your place.
    @State private var placing: String?

    /// Tiles across: two on a phone, more on an iPad.
    private var columns: Int {
        let room = min(width, 1100) - 2 * Space.page + Space.m
        return max(2, min(5, Int(room / (158 + Space.m))))
    }

    /// What to scroll to for an agent: in the grid, the row it is in, since a
    /// row is what the tab lays out.
    private func anchor(_ id: String, _ feed: AgentFeed) -> String {
        guard density == .grid else { return id }
        let lists = feed.sections.map(\.conversations) + shown(feed).filter { openDays.contains($0.id) }.map(\.conversations)
        for list in lists {
            if let i = list.firstIndex(where: { $0.id == id }) { return list[i - i % columns].id }
        }
        return id
    }

    private var density: AgentDensity { AgentDensity(rawValue: densityRaw) ?? .grid }

    private func asks(_ id: String) -> [Ask] { session.asks.filter { $0.conversation == id } }

    private func shown(_ feed: AgentFeed) -> [EarlierDay] { Array(feed.earlier.prefix(daysShown)) }

    /// Every agent showing, in order: what stepping between conversations walks.
    private func order(_ feed: AgentFeed) -> [String] {
        feed.order + shown(feed).filter { openDays.contains($0.id) }.flatMap { $0.conversations.map(\.id) }
    }

    private var offersNotices: Bool { Notifier.shared.status == .notDetermined && !session.isDemo }

    var body: some View {
        let feed = AgentFeed.build(session.conversations, asks: session.asks, now: now)
        ScrollViewReader { proxy in
            Group {
                switch density {
                case .list: list(feed)
                case .grid, .one: scroll(feed)
                }
            }
            .coordinateSpace(.named(AgentFrames.space))
            .scaleEffect(give, anchor: pinchAnchor)
            .simultaneousGesture(zoom)
            // Stepping between conversations: the agent shown is in view
            // here when the conversation shrinks back into it.
            .onChange(of: session.agentFocus) { _, id in
                guard let id else { return }
                // A page is placed by the position the paging keeps, which
                // knows where the bars leave the top of the view.
                // Without animation: the card has to be in place before the
                // conversation shrinks back into it.
                if density == .one {
                    page = id
                    return
                }
                let target = anchor(id, feed)
                proxy.scrollTo(target, anchor: .center)
                // Again once the large title has folded away, which moves
                // the top of the view the first scroll aimed at.
                Task {
                    try? await Task.sleep(for: .milliseconds(350))
                    proxy.scrollTo(target, anchor: .center)
                }
            }
            .onGeometryChange(for: CGSize.self) { $0.size } action: {
                width = $0.width
                height = $0.height
            }
            // A new density, by pinch or from the menu: open it where you were.
            .onChange(of: densityRaw) { _, _ in
                guard let id = placing else { return }
                placing = nil
                Task {
                    // Once the new density has laid itself out.
                    try? await Task.sleep(for: .milliseconds(60))
                    place(id, proxy, feed)
                }
            }
        }
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .overlay {
            if session.loadedOnce && session.conversations.isEmpty && session.asks.isEmpty {
                Quiet(title: "No agents yet", detail: "Ask about any page, or start a conversation here.", symbol: "bubble.left.and.text.bubble.right")
            }
        }
        .navigationTitle("Agents")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker("View", selection: Binding(get: { density }, set: { next in
                        guard next != density else { return }
                        placing = here
                        withAnimation(Motion.crossfade) { densityRaw = next.rawValue }
                    })) {
                        ForEach(AgentDensity.allCases) { d in
                            Label(d.label, systemImage: d.symbol).tag(d)
                        }
                    }
                    .pickerStyle(.inline)
                } label: {
                    Image(systemName: density.symbol)
                }
                .accessibilityLabel("View: \(density.label)")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button { composing = true } label: { Image(systemName: "square.and.pencil") }
                    .accessibilityLabel("New conversation")
            }
        }
        .sensoryFeedback(.selection, trigger: densityRaw)
        .refreshable {
            now = Date()
            await session.refreshAgents()
        }
        .task {
            await session.loadSetup()
            // `-MarbleOpenDays YES` opens the earlier days, for the screenshots.
            if session.isDemo, UserDefaults.standard.bool(forKey: "MarbleOpenDays") {
                openDays = Set(AgentFeed.build(session.conversations, asks: session.asks, now: now).earlier.map(\.id))
            }
        }
        // The day turns while the app is open, and a list read in the
        // morning is not yesterday's.
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(120))
                now = Date()
            }
        }
        .onChange(of: session.conversations) { _, _ in now = Date() }
        .onChange(of: order(feed), initial: true) { _, next in
            if session.agentOrder != next { session.agentOrder = next }
        }
        .sheet(isPresented: $composing) {
            Composer(target: nil, targetName: nil) { id in
                composing = false
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.medium, .large])
        }
    }

    // MARK: pinch

    /// A little give while pinching, so the fingers feel the screen answer
    /// before it changes.
    private var give: CGFloat { 1 + max(-0.05, min(0.05, (pinch - 1) * 0.12)) }

    /// Where you are: the page showing one at a time, else the agent
    /// mid-screen (or the first one showing).
    private var here: String? {
        density == .one ? page : frames.agent(at: CGPoint(x: width * 0.25, y: height * 0.45))
    }

    /// Brings an agent into view in the density showing.
    private func place(_ id: String, _ proxy: ScrollViewProxy, _ feed: AgentFeed) {
        if density == .one { page = id } else { proxy.scrollTo(anchor(id, feed), anchor: .center) }
    }

    private var zoom: some Gesture {
        MagnifyGesture(minimumScaleDelta: 0.01)
            .onChanged { value in
                if pinch == 1 { pinchAnchor = value.startAnchor }
                pinch = value.magnification
            }
            .onEnded { value in
                let next = value.magnification > 1.25 ? density.closer : (value.magnification < 0.8 ? density.further : nil)
                // The agent under the fingers is where the next view opens.
                if next != nil { placing = frames.agent(at: value.startLocation) }
                withAnimation(Motion.room) {
                    pinch = 1
                    if let next { densityRaw = next.rawValue }
                }
            }
    }

    // MARK: the grid and one at a time

    private func scroll(_ feed: AgentFeed) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Space.m) {
                if offersNotices {
                    NoticesOffer()
                        .padding(Space.l)
                        .surface()
                }
                if feed.sections.isEmpty && !feed.earlier.isEmpty { nothingToday }
                ForEach(feed.sections) { group in
                    Section {
                        items(group.conversations, named: group.section.title)
                    } header: {
                        if density == .grid { SectionHeading(title: group.section.title, count: group.conversations.count) }
                    }
                }
                earlier(feed)
            }
            .scrollTargetLayout()
            .padding(.horizontal, Space.page)
            // Clear of the paper's fade at rest: a heading brings its own room.
            .padding(.top, density == .one ? PaperTop.reach : Space.xs)
            .padding(.bottom, Space.group)
            .frame(maxWidth: density == .one ? Space.measure : 1100)
            .frame(maxWidth: .infinity)
            .animation(Motion.settle, value: feed.order)
        }
        .modifier(OneByOne(on: density == .one, page: $page))
        .transition(.opacity)
    }

    /// One section's agents, at the current density.
    @ViewBuilder
    private func items(_ list: [Conversation], named section: String) -> some View {
        if density == .one {
            ForEach(Array(list.enumerated()), id: \.element.id) { i, conversation in
                AgentPage(conversation: conversation, asks: asks(conversation.id), label: "\(section) · \(i + 1) of \(list.count)")
                    // A page is the screen, less a sliver of the next one,
                    // which says there is more.
                    .containerRelativeFrame(.vertical) { length, _ in max(320, length - Space.l) }
                    .contextMenu { AgentMenu(conversation: conversation) }
                    .agentFrame(conversation.id, in: frames)
                    .id(conversation.id)
            }
        } else {
            // Rows, each a child of the stack, so the tab can scroll to any
            // agent before it has been drawn.
            let across = columns
            ForEach(Array(stride(from: 0, to: list.count, by: across)), id: \.self) { start in
                let row = Array(list[start..<min(start + across, list.count)])
                HStack(alignment: .top, spacing: Space.m) {
                    ForEach(row) { conversation in
                        AgentTile(conversation: conversation, asks: asks(conversation.id))
                            .agentFrame(conversation.id, in: frames)
                    }
                    ForEach(0..<(across - row.count), id: \.self) { _ in
                        Color.clear.frame(maxWidth: .infinity, maxHeight: 1)
                    }
                }
                .id(row[0].id)
            }
        }
    }

    private var nothingToday: some View {
        Text("Nothing yet today.")
            .font(.subheadline)
            .foregroundStyle(Palette.muted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, Space.m)
    }

    /// Earlier days: each put away in a stack, or opened in place.
    @ViewBuilder
    private func earlier(_ feed: AgentFeed) -> some View {
        if !feed.earlier.isEmpty {
            if density == .grid {
                SectionHeading(title: "Earlier")
            } else {
                Text("Earlier")
                    .font(.sectionTitle)
                    .foregroundStyle(Palette.ink)
                    .padding(.top, Space.l)
                    .accessibilityAddTraits(.isHeader)
            }
            ForEach(shown(feed)) { day in
                let title = AgentDay.title(day.id, now: now)
                if openDays.contains(day.id) {
                    Section {
                        items(day.conversations, named: title)
                    } header: {
                        SectionHeading(title: title, count: day.conversations.count) { close(day.id) }
                    }
                } else {
                    DayStack(day: day, title: title) { openDay(day.id) }
                        .padding(.bottom, Space.s)
                }
            }
            if feed.earlier.count > daysShown {
                Button {
                    withAnimation(Motion.settle) { daysShown += 7 }
                } label: {
                    Text("Show older days")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.accentInk)
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func openDay(_ id: Date) {
        withAnimation(Motion.room) { _ = openDays.insert(id) }
    }

    private func close(_ id: Date) {
        withAnimation(Motion.room) { _ = openDays.remove(id) }
    }

    // MARK: the list

    private func list(_ feed: AgentFeed) -> some View {
        List {
            if offersNotices {
                Section { NoticesOffer() }
            }
            if feed.sections.isEmpty && !feed.earlier.isEmpty {
                Section { nothingToday }
            }
            ForEach(feed.sections) { group in
                Section {
                    ForEach(group.conversations) { row($0) }
                } header: {
                    listHeading(group.section.title, count: group.conversations.count)
                }
            }
            ForEach(shown(feed)) { day in
                let title = AgentDay.title(day.id, now: now)
                if openDays.contains(day.id) {
                    Section {
                        ForEach(day.conversations) { row($0) }
                    } header: {
                        listHeading(title, count: day.conversations.count) { close(day.id) }
                    }
                } else {
                    Section {
                        DayStack(day: day, title: title) { openDay(day.id) }
                            .listRowInsets(EdgeInsets())
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden, edges: .all)
                    } header: {
                        if day.id == shown(feed).first?.id { listHeading("Earlier") }
                    }
                    .listSectionSeparator(.hidden, edges: .all)
                }
            }
            if feed.earlier.count > daysShown {
                Section {
                    Button("Show older days") { withAnimation(Motion.settle) { daysShown += 7 } }
                        .foregroundStyle(Palette.accentInk)
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .contentMargins(.top, Space.xs, for: .scrollContent)
        .transition(.opacity)
    }

    private func listHeading(_ title: String, count: Int? = nil, close: (() -> Void)? = nil) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.s) {
            Text(title)
                .font(.headline)
                .foregroundStyle(Palette.ink)
                .textCase(nil)
            if let count {
                Text("\(count)")
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(Palette.faint)
            }
            Spacer(minLength: 0)
            if let close {
                Button("Show less", action: close)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Palette.accentInk)
                    .textCase(nil)
                    .buttonStyle(.borderless)
            }
        }
        .accessibilityAddTraits(.isHeader)
    }

    private func row(_ conversation: Conversation) -> some View {
        NavigationLink(value: Route.conversation(conversation.id)) {
            AgentRow(conversation: conversation, asks: asks(conversation.id))
        }
        .agentFrame(conversation.id, in: frames)
        .id(conversation.id)
        // Archive is shown by a swipe and done by a press: a long swipe
        // never archives, and there is no unarchive. Where a sideways swipe
        // moves between the app's pages, both are in the row's menu only.
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if !tabsSwipe, conversation.state != .working && conversation.state != .asking {
                Button("Archive", systemImage: "archivebox") { session.archive(conversation.id) }
                    .tint(Palette.accentInk)
            }
        }
        .swipeActions(edge: .leading) {
            if !tabsSwipe, conversation.needsReview == true {
                Button("Mark as read", systemImage: "checkmark.circle") { session.markRead(conversation.id) }
                    .tint(Palette.accentInk)
            }
        }
        .contextMenu { AgentMenu(conversation: conversation) }
    }
}

/// One agent per flick, landing square on the next.
private struct OneByOne: ViewModifier {
    let on: Bool
    @Binding var page: String?

    func body(content: Content) -> some View {
        if on {
            content
                .scrollTargetBehavior(.viewAligned(limitBehavior: .alwaysByOne))
                .scrollPosition(id: $page, anchor: .top)
        } else {
            content
        }
    }
}

/// Where an agent's work is: the folder's mark in its colour, and the last
/// two steps of the path. Work that is not in a folder is the drive's.
struct WorkPlace: View {
    let path: String?
    let accent: Color
    var glyph: CGFloat = 14
    var font: Font = .footnote.weight(.medium)

    /// "Acme › Orchard": the last two steps of the folder a page is in, or the
    /// page's own name when it is the drive's.
    static func words(_ path: String?) -> String {
        guard let path, !path.isEmpty else { return "Drive" }
        if DriveColors.system.contains(path) { return path == "drive" ? "Drive" : path }
        let parts = path.split(separator: "/").map { $0.replacingOccurrences(of: ".mrbl", with: "") }
        return parts.suffix(2).joined(separator: " › ")
    }

    var body: some View {
        HStack(spacing: 5) {
            DriveGlyph(kind: path?.contains("/") == true ? .folder : .doc, size: glyph, color: accent)
            Text(Self.words(path))
                .font(font)
                .foregroundStyle(accent)
                .lineLimit(1)
        }
    }
}

/// How a conversation stands, in a line: what it is doing now and for how
/// long, that it waits on you, or when it finished.
struct StatusLine: View {
    let conversation: Conversation
    var asking = false
    var said = false

    var body: some View {
        HStack(spacing: 7) {
            switch asking ? Conversation.State.asking : conversation.state {
            case .working:
                ProgressView().controlSize(.mini)
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(working(at: context.date))
                        .foregroundStyle(Palette.muted)
                }
            case .asking:
                StatusDot(state: .asking)
                Text("Waiting for you").foregroundStyle(Palette.caution)
            case .failed:
                StatusDot(state: .failed)
                Text("Stopped with an error").foregroundStyle(Palette.danger)
            case .unread:
                StatusDot(state: .unread)
                Text("Finished \(Ago.short(conversation.updatedAt)) · New").foregroundStyle(Palette.ink)
            case .idle:
                Text(conversation.updatedAt.map { "Finished \(Ago.short($0))" } ?? "Finished").foregroundStyle(Palette.muted)
            }
            if let account = conversation.accountUsedLabel, account.lowercased() != "personal" {
                Text("· \(account)").foregroundStyle(Palette.faint)
            }
        }
        .font(.footnote)
        .lineLimit(1)
    }

    private func working(at now: Date) -> String {
        let doing = conversation.activity ?? conversation.lastStep ?? "Working"
        guard let start = conversation.turnStartedAt else { return doing }
        return "\(Elapsed.short(now.timeIntervalSince(start))) · \(doing)"
    }
}

enum Elapsed {
    /// "42s", "3m 05s", "1h 12m".
    static func short(_ seconds: TimeInterval) -> String {
        let s = max(0, Int(seconds))
        if s < 60 { return "\(s)s" }
        if s < 3600 { return String(format: "%dm %02ds", s / 60, s % 60) }
        return "\(s / 3600)h \((s % 3600) / 60)m"
    }
}

/// An agent's question or request, answered in place. A consequential answer
/// is a button, never a gesture.
struct AskCard: View {
    let ask: Ask
    /// Off inside a card that already names the conversation.
    var showsHead = true
    /// The colour of the folder the work is in, for the answers.
    var tint: Color? = nil
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var sending: String?
    @State private var note = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if showsHead {
            HStack(spacing: 8) {
                StatusDot(state: .asking)
                Text(ask.title ?? "An agent")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                Spacer()
                Text(Ago.short(ask.since))
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(Palette.faint)
            }
            }
            if ask.kind == "question", !ask.questions.isEmpty {
                ForEach(ask.questions, id: \.text) { question in
                    Text(question.text)
                        .font(.body)
                        .foregroundStyle(Palette.ink)
                    VStack(spacing: 8) {
                        ForEach(question.options, id: \.label) { option in
                            Button {
                                answer(option.label, question: question)
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(option.label).font(.subheadline.weight(.semibold))
                                    if let detail = option.detail {
                                        Text(detail).font(.caption).foregroundStyle(Palette.muted).multilineTextAlignment(.leading)
                                    }
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.horizontal, Space.m + 2)
                                .padding(.vertical, Space.m)
                                .surface(Palette.card, radius: Radius.field)
                                .overlay {
                                    if sending == option.label { ProgressView().frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, Space.m) }
                                }
                                .contentShape(.rect(cornerRadius: Radius.field, style: .continuous))
                            }
                            .buttonStyle(CardPress())
                            .foregroundStyle(Palette.ink)
                            .disabled(sending != nil)
                        }
                    }
                }
            } else {
                Text(ask.summary)
                    .font(.callout.monospaced())
                    .foregroundStyle(Palette.ink)
                    .lineLimit(4)
                    .padding(Space.m)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.paper2, in: .rect(cornerRadius: Radius.control, style: .continuous))
                HStack(spacing: 10) {
                    Button(role: .destructive) {
                        respond("deny", .object(["behavior": .string("deny"), "message": .string("Not now.")]))
                    } label: {
                        Text("Deny").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    Button {
                        respond("allow", .object(["behavior": .string("allow")]))
                    } label: {
                        Text("Allow").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(tint ?? Palette.accentInk)
                }
                .controlSize(.large)
                .disabled(sending != nil)
            }
            if showsHead, let target = ask.target {
                Button {
                    openRoute(.document(target))
                } label: {
                    Label(target.split(separator: "/").last.map(String.init) ?? target, systemImage: "doc.text")
                        .font(.caption)
                }
                .buttonStyle(.borderless)
                .tint(Palette.muted)
            }
        }
    }

    private func answer(_ label: String, question: AskQuestion) {
        var input = ask.request["input"]?.object ?? [:]
        var answers = input["answers"]?.object ?? [:]
        answers[question.text] = .string(label)
        input["answers"] = .object(answers)
        sending = label
        respond(label, .object(["behavior": .string("allow"), "updatedInput": .object(input)]))
    }

    private func respond(_ label: String, _ response: JSONValue) {
        sending = label
        Task {
            do {
                try await session.client?.answer(ask, response: response)
            } catch {
                sending = nil
                return
            }
            await session.refreshAgents()
        }
    }
}

/// Write to an agent: about a page, or about anything. The same composer as
/// a conversation's, with the model and effort the drive starts on.
struct Composer: View {
    let target: String?
    let targetName: String?
    /// Words the composer opens with, for the owner to change before sending.
    var initial: String = ""
    /// A chat is about no page: it asks, and nothing is to be changed.
    var chat = false
    let started: (String) -> Void

    @Environment(DriveSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var draft = ""
    @State private var attachments: [Attachment] = []
    @State private var picks = AgentPicks()
    @State private var sending = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                if let target, let targetName {
                    HStack(spacing: 6) {
                        DriveGlyph(kind: .doc, size: 16, color: DriveColors.accent(for: target))
                        Text(targetName)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.muted)
                    }
                }
                Spacer(minLength: 0)
                if let error {
                    Text(error).font(.footnote).foregroundStyle(Palette.danger)
                }
                ChatComposer(
                    draft: $draft,
                    attachments: $attachments,
                    placeholder: chat ? "Ask anything" : target == nil ? "What should an agent do?" : "What should change on this page?",
                    picks: picks,
                    pick: { picks = $0 },
                    sending: sending,
                    focus: $focused,
                    send: send
                )
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)
            .padding(.bottom, 10)
            .background(Palette.paper.ignoresSafeArea())
            .navigationTitle(chat ? "New chat" : target == nil ? "New conversation" : "Ask an agent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { dismiss() }
                }
            }
        }
        .onAppear {
            if draft.isEmpty { draft = initial }
            focused = true
        }
        .task { if session.setup.providers.isEmpty { await session.loadSetup() } }
    }

    private func send() {
        guard let client = session.client else { return }
        let words = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let blocks = attachments.compactMap(\.uploaded).enumerated().map { $0.element.block(index: $0.offset + 1) }
        let prompt = (blocks + [words]).filter { !$0.isEmpty }.joined(separator: "\n\n")
        guard !prompt.isEmpty else { return }
        sending = true
        error = nil
        var chosen = picks
        let provider = session.setup.provider(chosen.provider)
        chosen.provider = provider?.id
        chosen.model = chosen.model ?? session.setup.startingModel(provider)
        chosen.effort = chosen.effort ?? session.setup.startingEffort(provider)
        Task {
            do {
                let id = try await client.startConversation(prompt: prompt, target: target, picks: chosen)
                started(id)
            } catch {
                self.error = error.localizedDescription
                sending = false
            }
        }
    }
}

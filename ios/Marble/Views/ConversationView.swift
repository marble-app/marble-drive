import SwiftUI

/// One conversation, and a way to the next: the screen below, and a swipe
/// on its reply capsule that steps to the next or previous agent in the
/// Agents tab's order, the content sliding the way the finger went. The tab
/// scrolls to the agent shown underneath, so going back zooms into its card.
struct ConversationView: View {
    let id: String
    var compact = false
    /// Told which conversation is showing, after a step.
    var onShown: (String) -> Void = { _ in }

    @Environment(DriveSession.self) private var session
    @State private var current: String?
    @State private var edge: Edge = .trailing
    /// The tab's order as it stood when this opened. Reading a conversation
    /// moves it from Ready to Done there; the steps keep to the order you saw.
    @State private var order: [String] = []

    var body: some View {
        let showing = current ?? id
        ZStack {
            ConversationScreen(id: showing, compact: compact, step: compact ? nil : { move($0, from: showing) })
                .id(showing)
                .transition(.push(from: edge))
        }
        .sensoryFeedback(.selection, trigger: current)
        .onAppear { if order.isEmpty { order = session.agentOrder } }
    }

    /// The order to step in: the one seen when this opened. Where the tab
    /// had none yet (opened from a notice before the list came), the first
    /// one it has.
    static func stepOrder(seen: inout [String], live: [String], from: String) -> [String] {
        if seen.isEmpty { seen = live }
        return seen.contains(from) ? seen : live
    }

    private func move(_ step: Int, from: String) {
        let steps = Self.stepOrder(seen: &order, live: session.agentOrder, from: from)
        guard let next = AgentFeed.neighbour(in: steps, of: from, step: step) else { return }
        edge = step > 0 ? .trailing : .leading
        withAnimation(Motion.room) { current = next }
        session.agentFocus = next
        onShown(next)
    }
}

/// One conversation with an agent, built around the widget it drew. A turn
/// reads: what you asked, the work folded into one line (the words it said on
/// the way, and its steps when asked for), the answer it ended on, then the
/// widget, last. The newest widget is the screen's hero, and the screen opens
/// on it; scrolling up is the history. The composer waits folded into a
/// capsule at the foot, which says how a running turn stands and stops it.
struct ConversationScreen: View {
    let id: String
    var compact = false
    /// Steps to the next (1) or previous (-1) agent; nil where there is no order.
    var step: ((Int) -> Void)? = nil

    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.dismiss) private var dismiss
    @State private var events: [TranscriptEvent] = []
    @State private var streaming: [String: String] = [:]
    @State private var meta: Conversation?
    @State private var draft = ""
    @State private var attachments: [Attachment] = []
    @State private var sending = false
    @FocusState private var focused: Bool
    /// Every tool step as a line in a turn's work, as the drive's "Technical steps" shows them.
    @AppStorage("conversation.steps") private var showSteps = false
    /// The full composer, opened from the capsule.
    @State private var composing = false
    /// How tall the hero is, and the screen it is read on: a hero taller
    /// than the screen opens at its top, not its foot.
    @State private var heroHeight: CGFloat = 0
    @State private var viewport: CGFloat = 0
    /// Turns whose work has been unfolded.
    @State private var unfolded: Set<String> = []
    /// Bumped to bring the newest words into view while cards finish
    /// measuring themselves; the person scrolling stops it.
    @State private var settle = 0
    @State private var reading = false

    private var conversation: Conversation? { session.conversations.first { $0.id == id } ?? meta }
    private var runningTurn: String? {
        guard conversation?.state == .working || conversation?.state == .asking else { return nil }
        return events.last(where: { $0.type == "turn.started" })?.turn
    }
    private var asks: [Ask] { session.asks.filter { $0.conversation == id } }
    private var turns: [TurnBlock] { TurnBlock.read(events, streaming: streaming) }
    private var place: String? { session.glances[id]?.place ?? conversation?.target }
    private var accent: Color? { DriveColors.hasColour(place) ? DriveColors.accent(for: place) : nil }
    private var picks: AgentPicks {
        AgentPicks(provider: conversation?.provider, model: conversation?.model, effort: conversation?.effort, account: conversation?.account)
    }

    var body: some View {
        let blocks = turns
        let live = runningTurn
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 22) {
                    ForEach(blocks) { turn in
                        TurnView(
                            turn: turn,
                            live: turn.id == live,
                            hero: turn.id == blocks.last?.id,
                            showSteps: showSteps,
                            accent: accent,
                            open: Binding(get: { unfolded.contains(turn.id) }, set: { on in if on { unfolded.insert(turn.id) } else { unfolded.remove(turn.id) } }),
                            answer: { reply($0) },
                            draft: { draft = $0; focused = true },
                            openPage: { openRoute(.document($0)) },
                            heroHeight: { heroHeight = $0 }
                        )
                        .id(turn.id)
                    }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, Space.page)
                .padding(.top, Space.m)
                .padding(.bottom, Space.l)
                .frame(maxWidth: Space.measure)
                // Never shorter than the screen, and sat at its foot: a short
                // conversation is laid out with its widget just above the
                // capsule, not aligned there by the scroll view, which does
                // not re-align it when the widget grows as it loads.
                .frame(maxWidth: .infinity, minHeight: viewport, alignment: .bottom)
            }
            .defaultScrollAnchor(.bottom)
            // Cards measure themselves after they load; the hero stays in view
            // while they grow, its foot at the foot of the screen unless it is
            // taller than the screen.
            .defaultScrollAnchor(heroIsTall ? nil : .bottom, for: .sizeChanges)
            .scrollDismissesKeyboard(.interactively)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { viewport = $0 }
            .onChange(of: events.count) { _, _ in
                guard Self.landsOnNews(reading: reading, heroIsTall: heroIsTall) else { return }
                withAnimation(Motion.settle) { land(proxy) }
            }
            .onChange(of: settle) { _, _ in if !reading { land(proxy) } }
            // Once the hero turns out taller than the screen, open on its top.
            .onChange(of: heroIsTall) { _, _ in if !reading { land(proxy) } }
            .onScrollPhaseChange { _, phase in
                guard phase == .interacting else { return }
                reading = true
                // Reading the history folds an empty composer back to its capsule.
                if composing, !focused, draft.isEmpty, attachments.isEmpty { withAnimation(Motion.settle) { composing = false } }
            }
            .onChange(of: streaming) { _, _ in if !reading { land(proxy) } }
            // The keyboard put away with nothing written: back to the capsule.
            .onChange(of: focused) { _, now in
                if !now, composing, draft.isEmpty, attachments.isEmpty { withAnimation(Motion.settle) { composing = false } }
            }
        }
        .background(Palette.paper.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if !asks.isEmpty {
                    StatusDock(asks: asks, accent: accent)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
                if composerOpen {
                    ChatComposer(
                        draft: $draft,
                        attachments: $attachments,
                        placeholder: "Reply",
                        picks: picks,
                        pick: { choose($0) },
                        running: live != nil,
                        sending: sending,
                        focus: $focused,
                        send: { reply(draft) },
                        stop: { stop(live) }
                    )
                    .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .bottom)))
                } else {
                    ReplyCapsule(
                        conversation: conversation,
                        startedAt: blocks.first { $0.id == live }?.startedAt ?? conversation?.turnStartedAt,
                        running: live != nil,
                        open: openComposer,
                        stop: { stop(live) },
                        step: step
                    )
                    .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .bottom)))
                }
            }
            .padding(.horizontal, Space.m)
            .padding(.bottom, Space.xs)
            .frame(maxWidth: Space.measure)
            .animation(Motion.settle, value: live)
            .animation(Motion.settle, value: asks.count)
            .animation(Motion.settle, value: composerOpen)
        }
        .navigationTitle(conversation?.displayTitle ?? "Conversation")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // One menu: the page the agent works on, and how much of its
            // work to show. The bar keeps the title room to be read.
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    if let target = conversation?.target, !compact, !DriveColors.system.contains(target) {
                        Button {
                            openRoute(.document(target))
                        } label: {
                            Label("Open \(ChangedPages.name(target))", systemImage: "doc.text")
                        }
                    }
                    Toggle(isOn: Binding(get: { showSteps }, set: { on in withAnimation(Motion.settle) { showSteps = on } })) {
                        Label("Show each step", systemImage: "list.bullet")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                }
                .accessibilityLabel("Conversation options")
            }
            if compact {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .task(id: id) { await follow() }
        .task { if session.setup.providers.isEmpty { await session.loadSetup() } }
        .onAppear {
            session.markRead(id)
            Notifier.shared.onScreen = id
            Notifier.shared.cleared(thread: "chat:\(id)")
        }
        .onDisappear { if Notifier.shared.onScreen == id { Notifier.shared.onScreen = nil } }
        .onChange(of: conversation?.needsReview) { _, now in if now == true { session.markRead(id) } }
    }

    // MARK: where it opens

    /// Whether news from the agent brings the screen back to its widget.
    static func landsOnNews(reading: Bool, heroIsTall: Bool) -> Bool {
        !(reading && heroIsTall)
    }

    private var heroIsTall: Bool { turns.last?.drawing != nil && heroHeight > 0 && viewport > 0 && heroHeight > viewport - 120 }

    /// The hero in view: its foot at the foot of the screen, or its top at
    /// the top when it is taller than the screen; with no widget, the end.
    private func land(_ proxy: ScrollViewProxy) {
        if heroIsTall {
            proxy.scrollTo("hero", anchor: .top)
        } else {
            proxy.scrollTo("end", anchor: .bottom)
        }
    }

    // MARK: writing

    /// The composer is open while asked for, or while anything is written.
    private var composerOpen: Bool { composing || focused || !draft.isEmpty || !attachments.isEmpty }

    private func openComposer() {
        withAnimation(Motion.settle) { composing = true }
        focused = true
    }

    private func stop(_ turn: String?) {
        guard let turn else { return }
        Task { try? await session.client?.cancel(turn: turn) }
    }

    /// A new model, effort or login: for the next turn on, filed at once.
    private func choose(_ next: AgentPicks) {
        var fields: [String: JSONValue] = [:]
        if next.model != picks.model, let model = next.model { fields["model"] = .string(model) }
        if next.effort != picks.effort, let effort = next.effort { fields["effort"] = .string(effort) }
        if next.account != picks.account { fields["account"] = next.account.map { JSONValue.string($0) } ?? .null }
        guard !fields.isEmpty else { return }
        if meta?.id == id {
            if let model = fields["model"]?.string { meta?.model = model }
            if let effort = fields["effort"]?.string { meta?.effort = effort }
            if let account = fields["account"] { meta?.account = account.string }
        }
        Task { await session.patch(id, fields) }
    }

    /// Sends a reply: what was written and the pictures with it, or an
    /// answer pressed in a card.
    private func reply(_ words: String) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        let pictures = attachments.compactMap(\.uploaded)
        let blocks = pictures.enumerated().map { $0.element.block(index: $0.offset + 1) }
        let prompt = (blocks + [text]).filter { !$0.isEmpty }.joined(separator: "\n\n")
        guard !prompt.isEmpty, !sending, let client = session.client else { return }
        draft = ""
        attachments = []
        sending = true
        reading = false
        focused = false
        withAnimation(Motion.settle) { composing = false }
        events.append(TranscriptEvent(type: "user", turn: nil, seq: nil, fields: ["text": .string(prompt)]))
        Task {
            try? await client.send(prompt, in: id, target: conversation?.target)
            sending = false
            await session.refreshAgents()
        }
    }

    // MARK: following

    private func follow() async {
        guard let client = session.client else { return }
        if let transcript = try? await client.transcript(id) {
            events = transcript.events
            meta = transcript.meta
        }
        reading = false
        Task {
            for wait in [80, 400, 900, 1600] {
                try? await Task.sleep(for: .milliseconds(wait))
                settle += 1
            }
        }
        let after = events.compactMap(\.seq).max() ?? 0
        guard !client.isDemo else { return }
        while !Task.isCancelled {
            let since = events.compactMap(\.seq).max() ?? after
            do {
                for try await message in client.events("/agent/events?conversation=\(id)&after=\(since)") {
                    guard let data = message.data.data(using: .utf8), let event = try? JSONDecoder().decode(TranscriptEvent.self, from: data) else { continue }
                    absorb(event)
                }
            } catch {}
            try? await Task.sleep(for: .seconds(3))
        }
    }

    private func absorb(_ event: TranscriptEvent) {
        if event.type == "text.delta" {
            let turn = event.turn ?? "live"
            streaming[turn, default: ""] += event.text ?? ""
            return
        }
        if let seq = event.seq, events.contains(where: { $0.seq == seq }) { return }
        if event.type == "user", let text = event.text, let local = events.lastIndex(where: { $0.seq == nil && $0.type == "user" && $0.text == text }) {
            events.remove(at: local)
        }
        if event.type == "text" || event.type.hasPrefix("turn.") { streaming[event.turn ?? "live"] = nil }
        events.append(event)
    }

    static func step(_ event: TranscriptEvent) -> String {
        let name = event.body["name"]?.string ?? "a tool"
        let input = event.body["input"]
        let detail = input?["note"]?.string ?? input?["path"]?.string ?? input?["file_path"]?.string ?? input?["command"]?.string ?? input?["query"]?.string ?? input?["pattern"]?.string
        let verb: String
        switch name.lowercased() {
        case let n where n.contains("read"): verb = "Read"
        case let n where n.contains("apply_ops") || n.contains("edit") || n.contains("write"): verb = "Edited"
        case let n where n.contains("bash"): verb = "Ran"
        case let n where n.contains("grep") || n.contains("search") || n.contains("glob"): verb = "Searched"
        case let n where n.contains("fetch") || n.contains("web"): verb = "Looked up"
        default: verb = name.replacingOccurrences(of: "mcp__", with: "").replacingOccurrences(of: "_", with: " ").capitalized
        }
        guard let detail, !detail.isEmpty else { return verb }
        let short = detail.count > 70 ? String(detail.prefix(70)) + "…" : detail
        return "\(verb) · \(short)"
    }
}

// MARK: - A turn

/// One turn, read for a person: the message that started it, the work done
/// on the way, the widget it drew, and the words it ended on.
struct TurnBlock: Identifiable, Equatable {
    enum Outcome: Equatable { case running, done, failed(String), stopped }

    struct Item: Identifiable, Equatable {
        enum Kind: Equatable { case said, step }
        let id: String
        let kind: Kind
        let text: String
    }

    let id: String
    var prompt: SentMessage?
    var items: [Item] = []
    var drawing: String?
    var changed: [String] = []
    var outcome: Outcome = .running
    var startedAt: Date?
    var endedAt: Date?
    var streaming: String?

    /// The words it ended on: its last, once the turn is over.
    var final: Item? {
        guard outcome != .running else { return nil }
        return items.last { $0.kind == .said }
    }

    /// What it said and did on the way to its answer.
    func work(steps: Bool) -> [Item] {
        let last = final?.id
        return items.filter { ($0.kind == .said && $0.id != last) || ($0.kind == .step && steps) }
    }

    var spoken: Int { items.filter { $0.kind == .said }.count - (final == nil ? 0 : 1) }
    var stepCount: Int { items.filter { $0.kind == .step }.count }

    /// The record, folded into turns.
    static func read(_ events: [TranscriptEvent], streaming: [String: String]) -> [TurnBlock] {
        var out: [TurnBlock] = []
        var at: [String: Int] = [:]
        func index(_ event: TranscriptEvent) -> Int {
            if let turn = event.turn {
                if let i = at[turn] { return i }
                out.append(TurnBlock(id: turn))
                at[turn] = out.count - 1
                return out.count - 1
            }
            if out.isEmpty { out.append(TurnBlock(id: "before-\(event.id)")) }
            return out.count - 1
        }
        for event in events {
            switch event.type {
            case "user":
                let said = SentMessage.parse(event.text ?? "")
                if event.turn == nil {
                    // Written here and not yet stored: a turn of its own.
                    out.append(TurnBlock(id: "local-\(event.id)", prompt: said))
                    continue
                }
                let i = index(event)
                if out[i].prompt == nil { out[i].prompt = said } else { out[i].items.append(Item(id: event.id, kind: .said, text: said.text)) }
            case "text":
                guard let text = event.text, !text.isEmpty else { continue }
                out[index(event)].items.append(Item(id: event.id, kind: .said, text: text))
            case "tool.call":
                out[index(event)].items.append(Item(id: event.id, kind: .step, text: ConversationScreen.step(event)))
            case "progress.drawn":
                if let html = event.body["html"]?.string, !html.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { out[index(event)].drawing = html }
            case "ops.applied", "document.changed":
                let i = index(event)
                if let path = event.body["path"]?.string, !out[i].changed.contains(path) { out[i].changed.append(path) }
            case "turn.started":
                out[index(event)].startedAt = event.at
            case "turn.completed":
                let i = index(event)
                out[i].outcome = .done
                out[i].endedAt = event.at
            case "turn.failed":
                let i = index(event)
                out[i].outcome = .failed(event.body["error"]?.string ?? "Stopped with an error")
                out[i].endedAt = event.at
            case "turn.cancelled", "turn.interrupted":
                let i = index(event)
                out[i].outcome = .stopped
                out[i].endedAt = event.at
            case "turn.removed":
                if let turn = event.turn, let i = at[turn] {
                    out.remove(at: i)
                    at = Dictionary(uniqueKeysWithValues: out.enumerated().map { ($0.element.id, $0.offset) })
                }
            default:
                break
            }
        }
        for (turn, text) in streaming where !text.isEmpty {
            if let i = at[turn] { out[i].streaming = text } else { out.append(TurnBlock(id: turn, streaming: text)) }
        }
        return out
    }
}

/// A turn on screen.
struct TurnView: View {
    let turn: TurnBlock
    let live: Bool
    /// The newest turn: its widget is the screen's hero.
    var hero = false
    let showSteps: Bool
    let accent: Color?
    @Binding var open: Bool
    var answer: (String) -> Void
    var draft: (String) -> Void
    var openPage: (String) -> Void
    var heroHeight: (CGFloat) -> Void = { _ in }

    private var settled: Bool { !live && turn.outcome != .running }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let prompt = turn.prompt { YouSaid(message: prompt) }
            if live || !turn.work(steps: showSteps).isEmpty || (turn.final == nil && turn.streaming != nil) {
                WorkFold(turn: turn, live: live, showSteps: showSteps, open: $open)
            }
            if let final = turn.final, !live {
                AgentText(text: final.text, answer: answer, draft: draft)
                    .textSelection(.enabled)
            }
            if settled, !turn.changed.isEmpty {
                ChangedPages(paths: turn.changed, open: openPage)
            }
            switch turn.outcome {
            case .failed(let why):
                Label(why, systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(Palette.danger)
            case .stopped:
                Label("Stopped", systemImage: "stop.circle")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
            default:
                EmptyView()
            }
            // The widget comes last: the work made visible, under the words
            // that explain it. The newest is the hero, live while it runs.
            if let drawing = turn.drawing {
                if hero {
                    LiveCard(html: drawing, flush: true, accent: accent, answer: answer, draft: draft)
                        .padding(Space.l)
                        .surface(accent.map { DriveColors.wash($0) } ?? Palette.card)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { heroHeight($0) }
                        .id("hero")
                        .padding(.top, Space.xs)
                } else {
                    LiveCard(html: drawing, flush: true, accent: accent, answer: answer, draft: draft)
                        .padding(Space.l - 2)
                        .surface()
                }
            }
        }
        .animation(Motion.settle, value: turn.outcome)
    }
}

/// What you wrote, on the right, with any pictures above it.
struct YouSaid: View {
    let message: SentMessage

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if !message.images.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(message.images, id: \.self) { url in SentImage(url: url) }
                    }
                }
                .defaultScrollAnchor(.trailing)
                .frame(height: 120)
            }
            if message.pasted > 0 {
                Label(message.pasted == 1 ? "Pasted text" : "\(message.pasted) pasted texts", systemImage: "doc.plaintext")
                    .font(.caption)
                    .foregroundStyle(Palette.muted)
            }
            if !message.text.isEmpty {
                Text(message.text)
                    .font(.body)
                    .foregroundStyle(Palette.ink)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Palette.accentSoft, in: .rect(cornerRadius: 18, style: .continuous))
                    .textSelection(.enabled)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 48)
    }
}

/// The work of a turn in one line: how long it took and how much it said on
/// the way. Unfolded, the words it said before its answer, and its steps
/// when they are shown. While the turn runs, its newest words show under the
/// line, a few at a time.
struct WorkFold: View {
    let turn: TurnBlock
    let live: Bool
    let showSteps: Bool
    @Binding var open: Bool

    private var items: [TurnBlock.Item] { turn.work(steps: showSteps) }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                withAnimation(Motion.settle) { open.toggle() }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "chevron.right")
                        .font(.caption2.weight(.bold))
                        .rotationEffect(.degrees(open ? 90 : 0))
                    if live {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            Text(summary(now: context.date))
                        }
                    } else {
                        Text(summary(now: Date()))
                    }
                    Spacer(minLength: 0)
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(Palette.muted)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint(open ? "Folds the work away" : "Shows what the agent said on the way")

            if open {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(items) { item in
                        switch item.kind {
                        case .said:
                            AgentText(text: item.text)
                                .opacity(0.8)
                        case .step:
                            Label(item.text, systemImage: "circle.fill")
                                .labelStyle(StepLabel())
                        }
                    }
                    if live, let streaming = turn.streaming {
                        AgentText(text: streaming, streaming: true)
                            .opacity(0.8)
                    }
                }
                .padding(.leading, 14)
                .overlay(alignment: .leading) {
                    Rectangle().fill(Palette.line).frame(width: 2)
                }
                .transition(.opacity)
            } else if live, let latest = turn.streaming ?? items.last(where: { $0.kind == .said })?.text {
                Text(latest.previewMarkdown)
                    .font(.subheadline)
                    .foregroundStyle(Palette.muted)
                    .lineLimit(3)
                    .padding(.leading, 14)
                    .transition(.opacity)
            }
        }
    }

    private func summary(now: Date) -> String {
        var parts: [String] = []
        if live {
            parts.append(turn.startedAt.map { "Working for \(Elapsed.short(now.timeIntervalSince($0)))" } ?? "Working")
        } else if let start = turn.startedAt, let end = turn.endedAt {
            parts.append("Worked for \(Elapsed.short(end.timeIntervalSince(start)))")
        } else {
            parts.append("The work")
        }
        let said = turn.spoken
        if said > 0 { parts.append(said == 1 ? "1 update" : "\(said) updates") }
        if showSteps, turn.stepCount > 0 { parts.append(turn.stepCount == 1 ? "1 step" : "\(turn.stepCount) steps") }
        return parts.joined(separator: " · ")
    }
}

struct StepLabel: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            Circle().fill(Palette.faint).frame(width: 4, height: 4)
            configuration.title
                .font(.footnote)
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
        }
    }
}

/// The pages a turn changed, each a way to it.
struct ChangedPages: View {
    let paths: [String]
    let open: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(paths, id: \.self) { path in
                Button {
                    open(path.hasSuffix(".mrbl") ? String(path.dropLast(5)) : path)
                } label: {
                    HStack(spacing: 6) {
                        DriveGlyph(kind: .doc, size: 15, color: DriveColors.accent(for: path))
                        Text("Changed \(Self.name(path))")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(Palette.ink)
                        Image(systemName: "chevron.right")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Palette.faint)
                    }
                }
                .buttonStyle(.plain)
            }
        }
    }

    static func name(_ path: String) -> String {
        (path.split(separator: "/").last.map(String.init) ?? path).replacingOccurrences(of: ".mrbl", with: "")
    }
}

// MARK: - The foot of the screen

/// A question or a permission waiting on you, at the foot of the
/// conversation above the reply capsule, answered in place.
struct StatusDock: View {
    let asks: [Ask]
    let accent: Color?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                ForEach(asks) { ask in AskCard(ask: ask, showsHead: false, tint: accent) }
            }
            .padding(14)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(maxHeight: 340)
        .fixedSize(horizontal: false, vertical: true)
        .glassEffect(.regular, in: .rect(cornerRadius: Radius.float))
    }
}

extension String {
    /// An agent's reply as Markdown: paragraphs, emphasis, code and links.
    var agentMarkdown: AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        return (try? AttributedString(markdown: self, options: options)) ?? AttributedString(self)
    }
}

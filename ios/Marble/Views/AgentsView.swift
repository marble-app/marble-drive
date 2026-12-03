import SwiftUI

/// The agents at work in the drive, as cards: each conversation drawn as the
/// widget its newest turn drew, in the colour of the folder it works in, so
/// an Ai2 agent reads as Ai2's pink and work on the drive at large as the
/// drive's blue. The cards are ordered by what is ready for you: a question
/// waiting first, then work finished and not yet read, then work under way,
/// then everything earlier.
struct AgentsView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var composing = false
    @State private var earlierShown = 12

    private var waiting: Set<String> { Set(session.asks.map(\.conversation)) }
    private func newest(_ list: [Conversation]) -> [Conversation] {
        list.sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }
    /// Conversations with a question or a permission waiting on you.
    private var needsYou: [Conversation] {
        let ids = waiting
        var out = newest(session.conversations.filter { ids.contains($0.id) })
        // An ask whose conversation the list has not caught up with yet.
        for ask in session.asks where !out.contains(where: { $0.id == ask.conversation }) {
            out.append(Conversation(id: ask.conversation, title: ask.title, target: ask.target, status: "running", running: true, activity: nil, asking: true, needsReview: false, updatedAt: ask.since))
        }
        return out
    }
    private var ready: [Conversation] {
        newest(session.conversations.filter { !waiting.contains($0.id) && ($0.state == .unread || $0.state == .failed) })
    }
    private var working: [Conversation] {
        newest(session.conversations.filter { !waiting.contains($0.id) && ($0.state == .working || $0.state == .asking) })
    }
    private var earlier: [Conversation] {
        newest(session.conversations.filter { !waiting.contains($0.id) && $0.state == .idle })
    }

    /// The feed's order and each card's state, so a change animates.
    private var feedOrder: [String] {
        var shown: [Conversation] = needsYou
        shown += ready
        shown += working
        shown += earlier.prefix(earlierShown)
        return shown.map { "\($0.id):\($0.state)" }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: Space.m) {
                if Notifier.shared.status == .notDetermined && !session.isDemo {
                    NoticesOffer()
                        .padding(Space.l)
                        .surface()
                }
                group("Needs you", needsYou)
                group("Ready to read", ready)
                group("Working", working)
                group("Earlier", Array(earlier.prefix(earlierShown)))
                if earlier.count > earlierShown {
                    Button {
                        withAnimation(Motion.settle) { earlierShown += 20 }
                    } label: {
                        Text("Show earlier conversations")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.accentInk)
                            .frame(maxWidth: .infinity)
                            .frame(minHeight: 44)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.top, Space.xs)
            .padding(.bottom, Space.group)
            .frame(maxWidth: Space.measure)
            .frame(maxWidth: .infinity)
            // A card that finishes moves to Ready to read by settling there,
            // and one that arrives fades in where it belongs.
            .animation(Motion.settle, value: feedOrder)
        }
        .background(Palette.paper.ignoresSafeArea())
        .overlay {
            if session.loadedOnce && session.conversations.isEmpty && session.asks.isEmpty {
                Quiet(title: "No agents yet", detail: "Ask about any page, or start a conversation here.", symbol: "bubble.left.and.text.bubble.right")
            }
        }
        .navigationTitle("Agents")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { composing = true } label: { Image(systemName: "square.and.pencil") }
                    .accessibilityLabel("New conversation")
            }
        }
        .refreshable { await session.refreshAgents() }
        .task { await session.loadSetup() }
        .sheet(isPresented: $composing) {
            Composer(target: nil, targetName: nil) { id in
                composing = false
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.medium, .large])
        }
    }

    @ViewBuilder
    private func group(_ title: String, _ list: [Conversation]) -> some View {
        if !list.isEmpty {
            Text(title)
                .font(.sectionTitle)
                .foregroundStyle(Palette.ink)
                .padding(.top, Space.l)
                .padding(.bottom, Space.hair)
                .accessibilityAddTraits(.isHeader)
            ForEach(list) { conversation in
                AgentCard(conversation: conversation, asks: session.asks.filter { $0.conversation == conversation.id })
                    .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .top)))
            }
        }
    }
}

/// One conversation as a card. Its head says where the work is (the
/// folder's mark in the folder's colour) and what it is called; its body is
/// the widget its newest turn drew, or a question to answer, or the last
/// thing it said; its foot says how it stands. The card sits on a wash of
/// the folder's colour, the way the Drive page's folders do.
struct AgentCard: View {
    let conversation: Conversation
    var asks: [Ask] = []

    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openZoomed) private var openZoomed

    private var glance: CardGlance? { session.glances[conversation.id] }
    private var place: String? { glance?.place ?? conversation.target }
    private var accent: Color { DriveColors.accent(for: place) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { open() } label: { head }
                .buttonStyle(.plain)
            content
            Button { open() } label: { foot }
                .buttonStyle(.plain)
        }
        .surface(DriveColors.wash(accent))
        .zoomSource(.conversation(conversation.id))
        .contextMenu { menu }
        .task(id: conversation.updatedAt) { session.wantGlance(conversation) }
        .accessibilityElement(children: .contain)
    }

    private func open() {
        openZoomed(.conversation(conversation.id))
    }

    private var head: some View {
        VStack(alignment: .leading, spacing: Space.xs + 2) {
            HStack(spacing: 6) {
                WorkPlace(path: place, accent: accent)
                Spacer(minLength: Space.s)
                Text(Ago.short(conversation.updatedAt))
                    .font(.age)
                    .foregroundStyle(Palette.faint)
            }
            Text(conversation.displayTitle)
                .font(.headline)
                .foregroundStyle(Palette.ink)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
        }
        .padding(.horizontal, Space.l)
        .padding(.top, Space.l)
        .padding(.bottom, Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
    }

    @ViewBuilder
    private var content: some View {
        if !asks.isEmpty {
            VStack(alignment: .leading, spacing: Space.m) {
                ForEach(asks) { ask in AskCard(ask: ask, showsHead: false, tint: accent) }
            }
            .padding(.horizontal, Space.l)
            .padding(.vertical, Space.xs)
        } else if let drawing = glance?.drawing {
            LiveCard(html: drawing, flush: true, accent: DriveColors.hasColour(place) ? accent : nil, answer: { reply($0) })
                .padding(.horizontal, Space.l)
                .padding(.vertical, Space.xs)
        } else if let said = glance?.said ?? conversation.lastStep {
            Text(said.previewMarkdown)
                .font(.subheadline)
                .foregroundStyle(Palette.muted)
                .lineLimit(4)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Space.l)
        }
    }

    private var foot: some View {
        HStack(spacing: 8) {
            StatusLine(conversation: conversation, asking: !asks.isEmpty, said: glance?.said != nil && glance?.drawing != nil)
            Spacer(minLength: 6)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
        }
        .padding(.horizontal, Space.l)
        .padding(.top, Space.m)
        .padding(.bottom, Space.l)
        .contentShape(.rect)
    }

    @ViewBuilder
    private var menu: some View {
        Button("Open", systemImage: "bubble.left.and.text.bubble.right") { open() }
        if let target = conversation.target, !DriveColors.system.contains(target) {
            Button("Open the page", systemImage: "doc.text") { openRoute(.document(target)) }
        }
        if conversation.needsReview == true {
            Button("Mark as read", systemImage: "checkmark.circle") { session.markRead(conversation.id) }
        }
        if conversation.state != .working && conversation.state != .asking {
            Button("Archive", systemImage: "archivebox") {
                Task {
                    try? await session.client?.archive(conversation.id)
                    await session.refreshAgents()
                }
            }
        }
    }

    /// A press on one of the widget's answers is the next message.
    private func reply(_ text: String) {
        guard let client = session.client else { return }
        Task {
            try? await client.send(text, in: conversation.id, target: conversation.target)
            await session.refreshAgents()
        }
    }
}

/// Where an agent's work is: the folder's mark in its colour, and the last
/// two steps of the path. Work that is not in a folder is the drive's.
struct WorkPlace: View {
    let path: String?
    let accent: Color

    private var words: String {
        guard let path, !path.isEmpty else { return "Drive" }
        if DriveColors.system.contains(path) { return path == "drive" ? "Drive" : path }
        let parts = path.split(separator: "/").map { $0.replacingOccurrences(of: ".mrbl", with: "") }
        return parts.suffix(2).joined(separator: " › ")
    }

    var body: some View {
        HStack(spacing: 5) {
            if let path, path.contains("/") {
                DriveGlyph(kind: .folder, size: 14, color: accent)
            } else {
                DriveGlyph(kind: .doc, size: 14, color: accent)
            }
            Text(words)
                .font(.footnote.weight(.medium))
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
                    placeholder: target == nil ? "What should an agent do?" : "What should change on this page?",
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
            .navigationTitle(target == nil ? "New conversation" : "Ask an agent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { dismiss() }
                }
            }
        }
        .onAppear { focused = true }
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

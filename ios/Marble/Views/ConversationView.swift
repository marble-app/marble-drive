import SwiftUI

/// One conversation with an agent: what you asked, what it said, and a field
/// to write the next thing. Each turn's work shows as the live card the drive
/// draws for it, the way the drive's chat shows simple progress; the steps
/// behind it are one switch away.
struct ConversationView: View {
    let id: String
    var compact = false

    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.dismiss) private var dismiss
    @State private var events: [TranscriptEvent] = []
    @State private var streaming: [String: String] = [:]
    @State private var meta: Conversation?
    @State private var draft = ""
    @State private var sending = false
    @FocusState private var focused: Bool
    /// Every tool step as a line, as the drive's "Technical steps" shows them.
    @AppStorage("conversation.steps") private var showSteps = false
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

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(lines) { line in
                        LineView(line: line, drawing: drawings[line.text], answer: { reply($0) }, draft: { draft = $0; focused = true })
                            .id(line.id)
                    }
                    ForEach(asks) { ask in
                        AskCard(ask: ask)
                            .padding(14)
                            .background(Palette.card, in: .rect(cornerRadius: 14))
                            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.line, lineWidth: 0.5))
                    }
                    if let turn = runningTurn, asks.isEmpty {
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small)
                            Text(conversation?.activity ?? "Working")
                                .font(.footnote)
                                .foregroundStyle(Palette.muted)
                                .lineLimit(1)
                                .opacity(drawings[turn] == nil ? 1 : 0)
                            Spacer()
                            Button("Stop") {
                                Task { try? await session.client?.cancel(turn: turn) }
                            }
                            .font(.footnote.weight(.semibold))
                            .buttonStyle(.bordered)
                            .buttonBorderShape(.capsule)
                            .controlSize(.small)
                        }
                        .id("working")
                    }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 12)
            }
            .defaultScrollAnchor(.bottom)
            // Cards measure themselves after they load; the newest words stay
            // in view while they grow.
            .defaultScrollAnchor(.bottom, for: .sizeChanges)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: events.count) { _, _ in withAnimation(.smooth) { proxy.scrollTo("end", anchor: .bottom) } }
            .onChange(of: settle) { _, _ in if !reading { proxy.scrollTo("end", anchor: .bottom) } }
            .onScrollPhaseChange { _, phase in if phase == .interacting { reading = true } }
            .onChange(of: streaming) { _, _ in proxy.scrollTo("end", anchor: .bottom) }
        }
        .background(Palette.paper.ignoresSafeArea())
        .safeAreaInset(edge: .bottom) { composer }
        .navigationTitle(conversation?.displayTitle ?? "Conversation")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let target = conversation?.target, !compact {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        openRoute(.document(target))
                    } label: {
                        Image(systemName: "doc.text")
                    }
                    .accessibilityLabel("Open the page")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    withAnimation(.smooth) { showSteps.toggle() }
                } label: {
                    Image(systemName: showSteps ? "list.bullet.rectangle.fill" : "list.bullet.rectangle")
                }
                .accessibilityLabel(showSteps ? "Hide the technical steps" : "Show the technical steps")
            }
            if compact {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .task(id: id) { await follow() }
    }

    // MARK: lines

    struct Line: Identifiable, Hashable {
        /// `drawing` is a turn's live card; its text is the turn.
        enum Kind: Hashable { case you, agent, streaming, step, drawing, changed, ended(String) }
        let id: String
        let kind: Kind
        let text: String
    }

    /// Each turn's newest drawing of its progress.
    private var drawings: [String: String] {
        var out: [String: String] = [:]
        for event in events where event.type == "progress.drawn" {
            if let turn = event.turn, let html = event.body["html"]?.string, !html.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { out[turn] = html }
        }
        return out
    }

    /// The record, folded for reading: a turn's work is its live card, where
    /// it first showed (or every step as a line, when asked for), and text
    /// still arriving shows as it comes.
    private var lines: [Line] {
        var out: [Line] = []
        var carded = Set<String>()
        let drawn = drawings
        for event in events {
            if let turn = event.turn, drawn[turn] != nil, !carded.contains(turn), event.type == "tool.call" || event.type == "progress.drawn" {
                carded.insert(turn)
                out.append(Line(id: "card-\(turn)", kind: .drawing, text: turn))
            }
            switch event.type {
            case "user":
                out.append(Line(id: event.id, kind: .you, text: event.text ?? ""))
            case "text":
                if let text = event.text, !text.isEmpty { out.append(Line(id: event.id, kind: .agent, text: text)) }
            case "tool.call":
                if showSteps { out.append(Line(id: event.id, kind: .step, text: Self.step(event))) }
            case "ops.applied", "document.changed":
                if out.last?.kind != .changed { out.append(Line(id: event.id, kind: .changed, text: "Changed the page")) }
            case "turn.failed":
                out.append(Line(id: event.id, kind: .ended("failed"), text: event.body["error"]?.string ?? "Stopped with an error"))
            case "turn.cancelled":
                out.append(Line(id: event.id, kind: .ended("cancelled"), text: "Stopped"))
            default:
                break
            }
        }
        for (turn, text) in streaming where !text.isEmpty {
            out.append(Line(id: "live-\(turn)", kind: .streaming, text: text))
        }
        return out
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

    struct LineView: View {
        let line: Line
        var drawing: String?
        var answer: (String) -> Void
        var draft: (String) -> Void

        var body: some View {
            switch line.kind {
            case .you:
                HStack {
                    Spacer(minLength: 48)
                    Text(line.text)
                        .font(.body)
                        .foregroundStyle(Palette.ink)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(Palette.accentSoft, in: .rect(cornerRadius: 18))
                        .textSelection(.enabled)
                }
            case .agent:
                AgentText(text: line.text, answer: answer, draft: draft)
            case .streaming:
                AgentText(text: line.text, streaming: true)
            case .drawing:
                if let drawing {
                    LiveCard(html: drawing, flush: true, answer: answer, draft: draft)
                        .padding(14)
                        .background(Palette.card, in: .rect(cornerRadius: 16))
                        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Palette.line, lineWidth: 0.5))
                }
            case .step:
                Label(line.text, systemImage: "circle.fill")
                    .labelStyle(StepLabel())
            case .changed:
                Label(line.text, systemImage: "pencil.line")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Palette.accentInk)
            case .ended(let how):
                Label(line.text, systemImage: how == "failed" ? "exclamationmark.triangle" : "stop.circle")
                    .font(.footnote)
                    .foregroundStyle(how == "failed" ? Palette.danger : Palette.muted)
            }
        }
    }

    struct StepLabel: LabelStyle {
        func makeBody(configuration: Configuration) -> some View {
            HStack(spacing: 8) {
                Circle().fill(Palette.line).frame(width: 5, height: 5)
                configuration.title
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
                    .lineLimit(1)
            }
        }
    }

    // MARK: writing

    private var composer: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("Reply", text: $draft, axis: .vertical)
                .lineLimit(1...6)
                .focused($focused)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            Button {
                send()
            } label: {
                Image(systemName: "arrow.up")
                    .font(.body.weight(.semibold))
                    .frame(width: 34, height: 34)
                    .foregroundStyle(Palette.paper)
                    .background(canSend ? Palette.ink : Palette.faint, in: .circle)
            }
            .disabled(!canSend)
            .padding(.trailing, 8)
            .padding(.bottom, 7)
            .accessibilityLabel("Send")
        }
        .glassEffect(.regular, in: .rect(cornerRadius: 24))
        .padding(.horizontal, 12)
        .padding(.bottom, 6)
    }

    private var canSend: Bool { !sending && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private func send() {
        reply(draft)
    }

    /// Sends a reply: what was written, or an answer pressed in a card.
    private func reply(_ words: String) {
        let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !sending, let client = session.client else { return }
        draft = ""
        sending = true
        events.append(TranscriptEvent(type: "user", turn: nil, seq: nil, fields: ["text": .string(text)]))
        Task {
            try? await client.send(text, in: id, target: conversation?.target)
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
}

extension String {
    /// An agent's reply as Markdown: paragraphs, emphasis, code and links.
    var agentMarkdown: AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        return (try? AttributedString(markdown: self, options: options)) ?? AttributedString(self)
    }
}

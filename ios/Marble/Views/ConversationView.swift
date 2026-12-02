import SwiftUI

/// One conversation with an agent: what you asked, what it said, the steps it
/// took in between as quiet lines, and a field to write the next thing.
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
                        LineView(line: line)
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
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: events.count) { _, _ in withAnimation(.smooth) { proxy.scrollTo("end", anchor: .bottom) } }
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
        enum Kind: Hashable { case you, agent, step, changed, ended(String) }
        let id: String
        let kind: Kind
        let text: String
    }

    /// The record, folded for reading: tool calls become one-line steps, and
    /// text still arriving shows as it comes.
    private var lines: [Line] {
        var out: [Line] = []
        for event in events {
            switch event.type {
            case "user":
                out.append(Line(id: event.id, kind: .you, text: event.text ?? ""))
            case "text":
                if let text = event.text, !text.isEmpty { out.append(Line(id: event.id, kind: .agent, text: text)) }
            case "tool.call":
                out.append(Line(id: event.id, kind: .step, text: Self.step(event)))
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
            out.append(Line(id: "live-\(turn)", kind: .agent, text: text))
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
                Text(line.text.agentMarkdown)
                    .font(.body)
                    .foregroundStyle(Palette.ink)
                    .lineSpacing(3)
                    .tint(Palette.accentInk)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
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
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, let client = session.client else { return }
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

import SwiftUI

/// The agents at work in the drive, ordered by how much each needs you:
/// questions waiting first, then the ones working, then the rest by when they
/// last spoke.
struct AgentsView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var composing = false

    private var working: [Conversation] { session.conversations.filter { $0.state == .working } }
    private var asking: [Conversation] {
        let waiting = Set(session.asks.map(\.conversation))
        return session.conversations.filter { $0.state == .asking && !waiting.contains($0.id) }
    }
    private var rest: [Conversation] {
        session.conversations
            .filter { $0.state != .working && $0.state != .asking }
            .sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }

    var body: some View {
        List {
            if Notifier.shared.status == .notDetermined && !session.isDemo {
                Section { NoticesOffer() }
            }
            if !session.asks.isEmpty {
                Section("Needs you") {
                    ForEach(session.asks) { ask in
                        AskCard(ask: ask)
                            .listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
                    }
                }
            }
            if !working.isEmpty || !asking.isEmpty {
                Section("Working") {
                    ForEach(asking + working) { conversation in
                        ConversationRow(conversation: conversation)
                    }
                }
            }
            if !rest.isEmpty {
                Section("Recent") {
                    ForEach(rest) { conversation in
                        ConversationRow(conversation: conversation)
                            .swipeActions {
                                Button("Archive", systemImage: "archivebox") {
                                    Task {
                                        try? await session.client?.archive(conversation.id)
                                        await session.refreshAgents()
                                    }
                                }
                                .tint(Palette.accentInk)
                            }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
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
        .sheet(isPresented: $composing) {
            Composer(target: nil, targetName: nil) { id in
                composing = false
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.height(320), .large])
        }
    }
}

struct ConversationRow: View {
    let conversation: Conversation

    var body: some View {
        NavigationLink(value: Route.conversation(conversation.id)) {
            HStack(alignment: .top, spacing: 12) {
                StatusDot(state: conversation.state)
                    .padding(.top, 7)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(conversation.displayTitle)
                            .font(.body.weight(.medium))
                            .foregroundStyle(Palette.ink)
                            .lineLimit(1)
                        Spacer(minLength: 6)
                        Text(Ago.short(conversation.updatedAt))
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(Palette.faint)
                    }
                    if let line = line {
                        Text(line.previewMarkdown)
                            .font(.subheadline)
                            .foregroundStyle(Palette.muted)
                            .lineLimit(2)
                    }
                    if let doc = conversation.targetName {
                        Label(doc, systemImage: "doc.text")
                            .font(.caption)
                            .foregroundStyle(Palette.faint)
                            .labelStyle(.titleAndIcon)
                    }
                }
            }
            .padding(.vertical, 3)
        }
    }

    private var line: String? {
        switch conversation.state {
        case .working, .asking: return conversation.activity ?? conversation.lastStep ?? "Working"
        case .failed: return "Stopped with an error"
        default: return conversation.lastStep ?? conversation.activity
        }
    }
}

/// An agent's question or request, answered in place. A consequential answer
/// is a button, never a gesture.
struct AskCard: View {
    let ask: Ask
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var sending: String?
    @State private var note = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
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
                                .padding(.horizontal, 12)
                                .padding(.vertical, 10)
                                .background(Palette.accentSoft, in: .rect(cornerRadius: 10))
                                .overlay {
                                    if sending == option.label { ProgressView().frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, 12) }
                                }
                            }
                            .buttonStyle(.plain)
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
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Palette.paper2, in: .rect(cornerRadius: 8))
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
                    .tint(Palette.accentInk)
                }
                .controlSize(.large)
                .disabled(sending != nil)
            }
            if let target = ask.target {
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

/// Write to an agent: about a page, or about anything.
struct Composer: View {
    let target: String?
    let targetName: String?
    let started: (String) -> Void

    @Environment(DriveSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var sending = false
    @State private var error: String?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 12) {
                if let targetName {
                    Label(targetName, systemImage: "doc.text")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Palette.muted)
                }
                TextField(target == nil ? "What should an agent do?" : "What should change on this page?", text: $text, axis: .vertical)
                    .font(.body)
                    .lineLimit(3...12)
                    .focused($focused)
                if let error {
                    Text(error).font(.footnote).foregroundStyle(Palette.danger)
                }
                Spacer(minLength: 0)
            }
            .padding(20)
            .navigationTitle(target == nil ? "New Conversation" : "Ask an Agent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if sending {
                        ProgressView()
                    } else {
                        Button("Send") { send() }
                            .fontWeight(.semibold)
                            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
            }
        }
        .onAppear { focused = true }
    }

    private func send() {
        guard let client = session.client else { return }
        sending = true
        error = nil
        let prompt = text
        Task {
            do {
                let id = try await client.startConversation(prompt: prompt, target: target)
                started(id)
            } catch {
                self.error = error.localizedDescription
                sending = false
            }
        }
    }
}

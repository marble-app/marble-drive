import SwiftUI

/// The drive's Chat page, drawn for the phone: the chats begun there, newest
/// first, and the bar that starts another. A chat is a conversation about no
/// page in particular, so it opens as any conversation does.
struct ChatsView: View {
    /// The Chat page's own path, which is what makes a conversation a chat.
    let path: String
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var composing = false
    @State private var shown = 40

    var body: some View {
        let chats = Conversation.chats(session.conversations, on: path)
        List {
            ForEach(chats.prefix(shown)) { chat in
                NavigationLink(value: Route.conversation(chat.id)) { row(chat) }
                    .listRowBackground(Palette.paper)
                    .contextMenu { AgentMenu(conversation: chat) }
            }
            if chats.count > shown {
                Button("Show older chats") { shown += 40 }
                    .foregroundStyle(Palette.accentInk)
                    .listRowBackground(Palette.paper)
            }
        }
        .listStyle(.plain)
        .listSectionSeparator(.hidden, edges: .top)
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .overlay {
            if chats.isEmpty, session.loadedOnce { Quiet(title: "No chats yet", symbol: "bubble.left") }
        }
        .navigationTitle("Chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { openRoute(.place(path, nil)) } label: { Image(systemName: "safari") }
                    .accessibilityLabel("Open the web page")
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            Button { composing = true } label: {
                HStack(spacing: Space.m) {
                    Image(systemName: "text.bubble")
                        .font(.system(size: 17, weight: .medium))
                        .foregroundStyle(Palette.accentInk)
                    Text("Ask anything")
                        .foregroundStyle(Palette.muted)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, Space.l)
                .frame(height: 52)
                .contentShape(.capsule)
            }
            .buttonStyle(.plain)
            .glassEffect(.regular.interactive(), in: .capsule)
            .padding(.horizontal, Space.page)
            .padding(.bottom, Space.xs)
        }
        .refreshable { await session.refreshAgents() }
        .sheet(isPresented: $composing) {
            Composer(target: path, targetName: nil, chat: true) { id in
                composing = false
                Task { await session.refreshAgents() }
                openRoute(.conversation(id))
            }
            .presentationDetents([.medium, .large])
        }
    }

    private func row(_ chat: Conversation) -> some View {
        HStack(spacing: Space.m) {
            Text(chat.displayTitle)
                .font(.rowTitle)
                .foregroundStyle(Palette.ink)
                .lineLimit(2)
            Spacer(minLength: Space.s)
            if chat.state != .idle { StatusDot(state: chat.state) }
            Text(Ago.short(chat.updatedAt))
                .font(.age)
                .foregroundStyle(Palette.faint)
        }
        .padding(.vertical, Space.xs)
        .accessibilityElement(children: .combine)
    }
}

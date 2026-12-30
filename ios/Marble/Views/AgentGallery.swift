import SwiftUI

// The pieces the Agents tab is drawn with, one per density: a page (one
// agent to a screen), a tile (the grid), a row (the list); and a day put away
// as a stack. Each wears the colour of the folder its agent works in.

/// Where a conversation's work is, and the colour it wears there.
@MainActor
struct AgentLook {
    let place: String?
    let accent: Color
    /// Whether the place has a colour of its own, to hand on to its widget.
    let coloured: Bool

    init(_ conversation: Conversation, _ glance: CardGlance?) {
        place = glance?.place ?? conversation.target
        accent = DriveColors.accent(for: place)
        coloured = DriveColors.hasColour(place)
    }
}

// MARK: - One agent to a screen

/// A conversation as a whole screen: where it is and what it is called, its
/// widget as large as the screen allows, and how it stands at the foot, near
/// the thumb, with its place in its section.
struct AgentPage: View {
    let conversation: Conversation
    var asks: [Ask] = []
    /// Its section and where in it: "Working · 2 of 3".
    var label: String? = nil
    /// Drawn as a long press's preview: nothing in it is pressed.
    var preview = false

    @Environment(DriveSession.self) private var session
    @Environment(\.openZoomed) private var openZoomed

    var body: some View {
        let glance = session.glances[conversation.id]
        let look = AgentLook(conversation, glance)
        VStack(alignment: .leading, spacing: 0) {
            Button { open() } label: { head(look) }
                .buttonStyle(.plain)
            content(glance, look)
                .padding(.horizontal, Space.l)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            Button { open() } label: { foot(glance) }
                .buttonStyle(.plain)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .surface(DriveColors.wash(look.accent))
        .contentShape(.rect(cornerRadius: Radius.card))
        .zoomSource(.conversation(conversation.id))
        .allowsHitTesting(!preview)
        .task(id: conversation.updatedAt) { session.wantGlance(conversation) }
        .accessibilityElement(children: .contain)
    }

    private func open() { openZoomed(.conversation(conversation.id)) }

    private func head(_ look: AgentLook) -> some View {
        VStack(alignment: .leading, spacing: Space.xs + 2) {
            HStack(spacing: 6) {
                WorkPlace(path: look.place, accent: look.accent)
                Spacer(minLength: Space.s)
                Text(Ago.short(conversation.updatedAt))
                    .font(.age)
                    .foregroundStyle(Palette.faint)
            }
            Text(conversation.displayTitle)
                .font(.title3.weight(.semibold))
                .tracking(Tracking.title)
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
    private func content(_ glance: CardGlance?, _ look: AgentLook) -> some View {
        if !asks.isEmpty {
            VStack(alignment: .leading, spacing: Space.m) {
                ForEach(asks) { ask in AskCard(ask: ask, showsHead: false, tint: look.accent) }
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .clipped()
        } else if let drawing = glance?.drawing {
            // The widget first; what the agent said fills whatever room it
            // leaves, so a short widget does not leave half a page blank.
            GeometryReader { area in
                VStack(alignment: .leading, spacing: Space.m) {
                    LiveCard(html: drawing, flush: true, accent: look.coloured ? look.accent : nil, maxHeight: glance?.said == nil ? area.size.height : area.size.height * 0.78, clips: true, interactive: !preview, answer: { reply($0) })
                    if let said = glance?.said {
                        Text(said.previewMarkdown)
                            .font(.callout)
                            .foregroundStyle(Palette.ink.opacity(0.8))
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                            .clipped()
                            .mask(Fade())
                    }
                }
                .frame(width: area.size.width, height: area.size.height, alignment: .top)
            }
        } else if let said = glance?.said ?? conversation.lastStep {
            Text(said.previewMarkdown)
                .font(.body)
                .foregroundStyle(Palette.ink.opacity(0.85))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .clipped()
                .mask(Fade())
        }
    }

    private func foot(_ glance: CardGlance?) -> some View {
        HStack(spacing: 8) {
            StatusLine(conversation: conversation, asking: !asks.isEmpty, said: glance?.said != nil && glance?.drawing != nil)
            Spacer(minLength: 6)
            if let label {
                Text(label)
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(Palette.faint)
                    .lineLimit(1)
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
        }
        .padding(.horizontal, Space.l)
        .padding(.top, Space.m)
        .padding(.bottom, Space.l)
        .contentShape(.rect)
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

/// A soft edge at the foot of something cut short.
struct Fade: View {
    var length: CGFloat = 48

    var body: some View {
        VStack(spacing: 0) {
            Rectangle()
            LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
                .frame(height: length)
        }
    }
}

// MARK: - The grid

/// A conversation as a tile, every tile the same height: where and what at
/// the top, its widget drawn at the tile's width in smaller type and faded
/// where it is cut, how it stands at the foot. The tile is one button; held,
/// it shows the agent large.
struct AgentTile: View {
    let conversation: Conversation
    var asks: [Ask] = []

    static let height: CGFloat = 252
    /// The scale a tile draws its widget at.
    static let drawn: CGFloat = 0.8

    @Environment(DriveSession.self) private var session
    @Environment(\.openZoomed) private var openZoomed

    var body: some View {
        let glance = session.glances[conversation.id]
        let look = AgentLook(conversation, glance)
        Button {
            openZoomed(.conversation(conversation.id))
        } label: {
            VStack(alignment: .leading, spacing: Space.s) {
                HStack(spacing: 4) {
                    WorkPlace(path: look.place, accent: look.accent, glyph: 12, font: .caption.weight(.medium))
                    Spacer(minLength: 4)
                    Text(Ago.short(conversation.updatedAt))
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(Palette.faint)
                }
                Text(conversation.displayTitle)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                preview(glance, look)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                TileStatus(conversation: conversation, asking: !asks.isEmpty)
            }
            .padding(Space.m)
            .frame(height: Self.height, alignment: .top)
            .frame(maxWidth: .infinity)
            .surface(DriveColors.wash(look.accent))
            .contentShape(.rect(cornerRadius: Radius.card))
        }
        .buttonStyle(CardPress())
        .zoomSource(.conversation(conversation.id))
        .contextMenu {
            AgentMenu(conversation: conversation)
        } preview: {
            AgentPage(conversation: conversation, asks: asks, preview: true)
                .frame(width: 360, height: 520)
                .environment(session)
        }
        .task(id: conversation.updatedAt) { session.wantGlance(conversation) }
    }

    @ViewBuilder
    private func preview(_ glance: CardGlance?, _ look: AgentLook) -> some View {
        if let ask = asks.first {
            VStack(alignment: .leading, spacing: 6) {
                Text(ask.questions.first?.text ?? ask.summary)
                    .font(.footnote)
                    .foregroundStyle(Palette.ink)
                    .multilineTextAlignment(.leading)
                // The answers it offers, to be pressed in the conversation.
                ForEach(ask.questions.first?.options.prefix(3).map(\.label) ?? [], id: \.self) { option in
                    Text(option)
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Palette.ink)
                        .lineLimit(1)
                        .padding(.horizontal, Space.s)
                        .padding(.vertical, 5)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Palette.card, in: .rect(cornerRadius: Radius.control, style: .continuous))
                }
                if ask.questions.isEmpty {
                    Text("Allow or deny")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Palette.caution)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .clipped()
            .mask(Fade(length: 28))
        } else if let drawing = glance?.drawing {
            // Laid out a quarter wider than the tile and drawn back down to
            // it, so the widget keeps its own layout and still reads.
            GeometryReader { area in
                LiveCard(html: drawing, flush: true, accent: look.coloured ? look.accent : nil, maxHeight: area.size.height / Self.drawn, clips: true, fontSize: 12, interactive: false)
                    .frame(width: area.size.width / Self.drawn)
                    .scaleEffect(Self.drawn, anchor: .topLeading)
            }
        } else if let said = glance?.said ?? conversation.lastStep {
            Text(said.previewMarkdown)
                .font(.footnote)
                .foregroundStyle(Palette.muted)
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .clipped()
                .mask(Fade(length: 28))
        } else {
            Color.clear
        }
    }
}

/// How a conversation stands, in two words, for a tile or a row.
struct TileStatus: View {
    let conversation: Conversation
    var asking = false

    var body: some View {
        HStack(spacing: 5) {
            switch asking ? Conversation.State.asking : conversation.state {
            case .working:
                ProgressView().controlSize(.mini)
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(conversation.turnStartedAt.map { "Working · \(Elapsed.short(context.date.timeIntervalSince($0)))" } ?? "Working")
                        .foregroundStyle(Palette.muted)
                }
            case .asking:
                StatusDot(state: .asking, size: 7)
                Text("Needs you").foregroundStyle(Palette.caution)
            case .failed:
                StatusDot(state: .failed, size: 7)
                Text("Stopped with an error").foregroundStyle(Palette.danger)
            case .unread:
                StatusDot(state: .unread, size: 7)
                Text("New").foregroundStyle(Palette.ink)
            case .idle:
                Text("Done").foregroundStyle(Palette.faint)
            }
        }
        .font(.caption)
        .lineLimit(1)
    }
}

// MARK: - The list

/// A conversation as a row: its folder's mark, its title, where it is and
/// how it stands, and when.
struct AgentRow: View {
    let conversation: Conversation
    var asks: [Ask] = []

    @Environment(DriveSession.self) private var session

    var body: some View {
        let look = AgentLook(conversation, session.glances[conversation.id])
        HStack(spacing: Space.m) {
            DriveGlyph(kind: look.place?.contains("/") == true ? .folder : .doc, size: 18, color: look.accent)
                .frame(width: 30, height: 30)
                .background(DriveColors.wash(look.accent, amount: 0.14), in: .rect(cornerRadius: Radius.control, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(conversation.displayTitle)
                    .font(.rowTitle)
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                HStack(spacing: 5) {
                    Text(WorkPlace.words(look.place))
                        .foregroundStyle(look.accent)
                        .lineLimit(1)
                        .layoutPriority(-1)
                    Text("·").foregroundStyle(Palette.faint)
                    TileStatus(conversation: conversation, asking: !asks.isEmpty)
                }
                .font(.footnote)
            }
            Spacer(minLength: 4)
            Text(Ago.short(conversation.updatedAt))
                .font(.age)
                .foregroundStyle(Palette.faint)
        }
        .padding(.vertical, 2)
        .task(id: conversation.updatedAt) { session.wantGlance(conversation) }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Earlier days

/// A day put away, the way Notification Center piles one app's notices: a
/// card saying which day, how many and how many are new, with the edges of
/// the rest peeking under it. Pressed, it opens in place.
struct DayStack: View {
    let day: EarlierDay
    let title: String
    let open: () -> Void

    @Environment(DriveSession.self) private var session

    private var counts: String {
        let n = day.conversations.count
        var words = n == 1 ? "1 conversation" : "\(n) conversations"
        if day.unread > 0 { words += " · \(day.unread) new" }
        return words
    }

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: Space.xs + 2) {
                HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(Palette.ink)
                    Spacer(minLength: Space.s)
                    if day.unread > 0 { StatusDot(state: .unread, size: 7) }
                    Text(counts)
                        .font(.footnote)
                        .foregroundStyle(day.unread > 0 ? Palette.ink : Palette.muted)
                    Image(systemName: "chevron.down")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(Palette.faint)
                }
                if let newest = day.conversations.first {
                    let look = AgentLook(newest, session.glances[newest.id])
                    HStack(spacing: 6) {
                        DriveGlyph(kind: look.place?.contains("/") == true ? .folder : .doc, size: 13, color: look.accent)
                        Text(newest.displayTitle)
                            .font(.subheadline)
                            .foregroundStyle(Palette.muted)
                            .lineLimit(1)
                    }
                }
            }
            .padding(Space.l)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background { Pile(depth: min(2, day.conversations.count - 1)) }
            .padding(.bottom, CGFloat(min(2, day.conversations.count - 1)) * 6)
            .contentShape(.rect)
        }
        .buttonStyle(CardPress())
        .accessibilityHint("Shows that day's conversations")
    }

    /// The card and the edges of the ones under it.
    private struct Pile: View {
        let depth: Int

        var body: some View {
            ZStack(alignment: .top) {
                ForEach((0..<max(0, depth)).reversed(), id: \.self) { i in
                    let step = CGFloat(i + 1)
                    RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                        .fill(Palette.card)
                        .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.line, lineWidth: 0.5))
                        .padding(.horizontal, 10 * step)
                        .offset(y: 6 * step)
                        .opacity(1 - 0.25 * Double(step))
                }
                RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
                    .fill(Palette.card)
                    .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.line, lineWidth: 0.5))
            }
        }
    }
}

// MARK: - Headings

/// What heads a group: its name and how many are in it. It scrolls with
/// the group; nothing pins under the bar (PaperTop).
struct SectionHeading: View {
    let title: String
    var count: Int? = nil
    var close: (() -> Void)? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Space.s) {
            Text(title)
                .font(.sectionTitle)
                .foregroundStyle(Palette.ink)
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
                    .buttonStyle(.borderless)
            }
        }
        .padding(.top, Space.m)
        .padding(.bottom, Space.s)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.paper)
        .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - What a long press offers

struct AgentMenu: View {
    let conversation: Conversation

    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openZoomed) private var openZoomed

    var body: some View {
        Button("Open", systemImage: "bubble.left.and.text.bubble.right") { openZoomed(.conversation(conversation.id)) }
        if let target = conversation.target, !DriveColors.system.contains(target) {
            Button("Open the page", systemImage: "doc.text") { openRoute(.document(target)) }
        }
        if conversation.needsReview == true {
            Button("Mark as read", systemImage: "checkmark.circle") { session.markRead(conversation.id) }
        }
        if conversation.state != .working && conversation.state != .asking {
            Button("Archive", systemImage: "archivebox") { session.archive(conversation.id) }
        }
    }
}

// MARK: - Where each agent is on screen

/// Where each agent shown sits in the tab, for finding the one under a
/// pinch. Not observed: writing it never redraws the tab.
final class AgentFrames {
    static let space = "agents"
    private var frames: [String: CGRect] = [:]

    func set(_ id: String, _ rect: CGRect) { frames[id] = rect }
    func drop(_ id: String) { frames[id] = nil }

    /// The agent under a point, else the first one showing.
    func agent(at point: CGPoint) -> String? {
        if let hit = frames.first(where: { $0.value.contains(point) }) { return hit.key }
        return frames
            .filter { $0.value.maxY > 0 }
            .min { ($0.value.minY, $0.value.minX) < ($1.value.minY, $1.value.minX) }?
            .key
    }
}

extension View {
    /// Keeps where this agent sits, for a pinch to find it.
    func agentFrame(_ id: String, in frames: AgentFrames) -> some View {
        onGeometryChange(for: CGRect.self) { $0.frame(in: .named(AgentFrames.space)) } action: { frames.set(id, $0) }
            .onDisappear { frames.drop(id) }
    }
}

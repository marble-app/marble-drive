import AppIntents
import SwiftUI
import WidgetKit

// The agents at work, drawn for the Home Screen, the Lock Screen and the
// Dynamic Island. Shared by the widget extension (which shows them) and the
// app (which shows them in its gallery of them, for CI's pictures).
//
// What each one shows is the same three things at different sizes: where the
// work is and how it stands (a dot in the folder's colour; the caution colour
// when it waits on you), what it is called, and its drawing's glance (what is
// happening now, a bar when the work counts, a few of its rows). Nothing here
// moves on its own except the clock of a running turn, which the system
// keeps; nothing pulses.

extension AgentGlance {
    var tintColor: Color { tint.map { Color(light: $0, dark: tintDark ?? $0) } ?? Palette.accentInk }
}

extension AgentActivityAttributes {
    var tintColor: Color { tint.map { Color(light: $0, dark: tintDark ?? $0) } ?? Palette.accentInk }
    var link: URL { URL(string: "marble://chat/\(conversation)")! }
}

// MARK: - Parts

/// How a conversation stands, as a dot: the folder's colour while it works,
/// caution when it waits on you, danger when it failed, a ring when there is
/// something new to read.
struct PhaseMark: View {
    let phase: AgentGlance.Phase
    var tint: Color = Palette.accentInk
    var size: CGFloat = 8

    var body: some View {
        Group {
            switch phase {
            case .working: Circle().fill(tint).widgetAccentable()
            case .asking: Circle().fill(Palette.caution)
            case .failed: Circle().fill(Palette.danger)
            case .unread: Circle().strokeBorder(tint, lineWidth: max(1.5, size / 5)).widgetAccentable()
            case .done: Circle().fill(tint.opacity(0.35)).widgetAccentable()
            case .stopped, .idle: Circle().strokeBorder(Palette.faint, lineWidth: max(1.5, size / 5))
            }
        }
        .frame(width: size, height: size)
    }
}

/// A row of the drawing: a mark for how it stands, and its words.
struct GlanceRowMark: View {
    let state: String
    let tint: Color

    var body: some View {
        Group {
            switch state {
            case "done": Image(systemName: "checkmark.circle.fill").foregroundStyle(tint).widgetAccentable()
            case "now": Image(systemName: "smallcircle.filled.circle").foregroundStyle(tint).widgetAccentable()
            case "failed": Image(systemName: "xmark.circle.fill").foregroundStyle(Palette.danger)
            default: Image(systemName: "circle").foregroundStyle(Palette.faint)
            }
        }
        .font(.system(size: 11, weight: .semibold))
        .frame(width: 13)
    }
}

struct GlanceRows: View {
    let rows: [GlanceDrawing.Row]
    let tint: Color
    var limit = 3
    var font: Font = .caption

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(Self.window(rows, limit: limit).enumerated()), id: \.offset) { _, row in
                HStack(spacing: 6) {
                    GlanceRowMark(state: row.s ?? "next", tint: tint)
                    Text(row.t)
                        .font(font)
                        .foregroundStyle(row.s == "next" ? Palette.muted : Palette.ink)
                        .lineLimit(1)
                }
            }
        }
    }
}

extension GlanceRows {
    /// The rows that fit, around the one under way: what is happening now,
    /// what was done just before it and, when there is room, what comes next.
    /// The first rows are usually long done.
    static func window(_ rows: [GlanceDrawing.Row], limit: Int) -> [GlanceDrawing.Row] {
        guard rows.count > limit, limit > 0 else { return rows }
        guard let at = rows.firstIndex(where: { $0.s == "now" }) ?? rows.firstIndex(where: { ($0.s ?? "next") == "next" }) else {
            return Array(rows.suffix(limit))
        }
        let after = at + 1 < rows.count && limit > 1 ? 1 : 0
        let start = max(0, min(at - (limit - 1) + after, rows.count - limit))
        return Array(rows[start..<(start + limit)])
    }
}

/// How long the turn has run, kept by the system so it moves with the app closed.
struct RunningClock: View {
    let since: Date
    var font: Font = .caption.monospacedDigit()

    var body: some View {
        Text(timerInterval: since...Date.distantFuture, countsDown: false)
            .font(font)
            .multilineTextAlignment(.trailing)
    }
}

/// Where the work is: the folder's mark in its colour, and the last two parts.
struct GlancePlace: View {
    let place: String?
    let tint: Color
    var font: Font = .caption2.weight(.medium)

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: place == nil ? "doc.fill" : "folder.fill")
                .font(.system(size: 9, weight: .semibold))
                .widgetAccentable()
            Text(place ?? "Drive").lineLimit(1)
        }
        .font(font)
        .foregroundStyle(tint)
    }
}

/// The foot of a widget: how the conversation stands, in a line.
struct GlanceStanding: View {
    let agent: AgentGlance
    var lines = 2

    var body: some View {
        switch agent.phase {
        case .asking:
            VStack(alignment: .leading, spacing: 2) {
                Text("Needs you")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Palette.caution)
                if let question = agent.question {
                    Text(question)
                        .font(.caption)
                        .foregroundStyle(Palette.ink)
                        .lineLimit(lines)
                }
            }
        case .working:
            VStack(alignment: .leading, spacing: 5) {
                if let fraction = agent.drawing?.fraction {
                    ProgressView(value: fraction)
                        .tint(agent.tintColor)
                        .widgetAccentable()
                }
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(agent.drawing?.count ?? agent.drawing?.now ?? agent.now ?? "Working")
                        .font(.caption)
                        .foregroundStyle(Palette.muted)
                        .lineLimit(agent.drawing?.fraction == nil ? lines : 1)
                    Spacer(minLength: 4)
                    if let started = agent.started {
                        RunningClock(since: started)
                            .foregroundStyle(Palette.muted)
                            .frame(maxWidth: 52, alignment: .trailing)
                    }
                }
            }
        case .unread:
            Text("Finished · ready to read").font(.caption).foregroundStyle(Palette.ink)
        case .failed:
            Text("Stopped with an error").font(.caption).foregroundStyle(Palette.danger)
        case .done, .stopped, .idle:
            if let updated = agent.updated {
                Text("Finished \(updated, format: .relative(presentation: .named))").font(.caption).foregroundStyle(Palette.muted)
            } else {
                Text("Finished").font(.caption).foregroundStyle(Palette.muted)
            }
        }
    }
}

/// One sentence where there is nothing at all.
struct GlanceQuiet: View {
    var signedIn = true

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: "bubble.left.and.text.bubble.right")
                .font(.title3)
                .foregroundStyle(Palette.faint)
            Text(signedIn ? "No agents at work" : "Sign in to your drive in Marble")
                .font(.caption)
                .foregroundStyle(Palette.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Home Screen

/// Small: the one agent that matters most now.
struct AgentSmallView: View {
    let agent: AgentGlance?
    var signedIn = true

    var body: some View {
        if let agent {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 6) {
                    PhaseMark(phase: agent.phase, tint: agent.tintColor)
                    GlancePlace(place: agent.place, tint: agent.tintColor)
                }
                Spacer(minLength: 6)
                Text(agent.title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                GlanceStanding(agent: agent)
            }
            // A link's label centres its lines; a widget's words start at the left.
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        } else {
            GlanceQuiet(signedIn: signedIn)
        }
    }
}

/// Medium: that agent with its drawing's rows beside it, or the next agents.
struct AgentMediumView: View {
    let agents: [AgentGlance]
    var signedIn = true

    var body: some View {
        if let first = agents.first {
            HStack(alignment: .top, spacing: 16) {
                Link(destination: first.link) {
                    AgentSmallView(agent: first)
                }
                if let rows = first.drawing?.rows, !rows.isEmpty, first.phase != .asking {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(first.drawing?.title ?? "Now")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Palette.ink)
                            .lineLimit(1)
                        GlanceRows(rows: rows, tint: first.tintColor, limit: 4)
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                } else if agents.count > 1 {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(agents.dropFirst().prefix(3)) { agent in
                            Link(destination: agent.link) { AgentLine(agent: agent).multilineTextAlignment(.leading) }
                        }
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                }
            }
        } else {
            GlanceQuiet(signedIn: signedIn)
        }
    }
}

/// One agent in a line: its dot, its name, how it stands.
struct AgentLine: View {
    let agent: AgentGlance

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 7) {
            PhaseMark(phase: agent.phase, tint: agent.tintColor, size: 7)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
            VStack(alignment: .leading, spacing: 1) {
                Text(agent.title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                Text(agent.phase == .asking ? "Needs you" : agent.drawing?.count ?? agent.now ?? (agent.phase == .unread ? "Ready to read" : "Finished"))
                    .font(.caption2)
                    .foregroundStyle(agent.phase == .asking ? Palette.caution : Palette.muted)
                    .lineLimit(1)
            }
        }
    }
}

/// Large: up to three agents, each with its glance.
struct AgentLargeView: View {
    let agents: [AgentGlance]
    var signedIn = true

    var body: some View {
        if agents.isEmpty {
            GlanceQuiet(signedIn: signedIn)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(agents.prefix(3).enumerated()), id: \.element.id) { index, agent in
                    if index > 0 {
                        Rectangle().fill(Palette.line).frame(height: 0.5).padding(.vertical, 10)
                    }
                    Link(destination: agent.link) {
                        AgentBlock(agent: agent, rows: agents.count == 1 ? 5 : 2)
                            .multilineTextAlignment(.leading)
                    }
                }
                Spacer(minLength: 0)
            }
        }
    }
}

/// An agent as a block in the large widget.
struct AgentBlock: View {
    let agent: AgentGlance
    var rows = 2

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 6) {
                PhaseMark(phase: agent.phase, tint: agent.tintColor)
                GlancePlace(place: agent.place, tint: agent.tintColor)
                Spacer(minLength: 4)
                if agent.phase == .working, let started = agent.started {
                    RunningClock(since: started)
                        .foregroundStyle(Palette.muted)
                        .frame(maxWidth: 52, alignment: .trailing)
                }
            }
            Text(agent.title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Palette.ink)
                .lineLimit(1)
            if agent.phase == .asking {
                GlanceStanding(agent: agent)
            } else if agent.phase == .working {
                if let now = agent.drawing?.now ?? agent.now {
                    Text(now).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
                }
                if let fraction = agent.drawing?.fraction {
                    HStack(spacing: 8) {
                        ProgressView(value: fraction).tint(agent.tintColor).widgetAccentable()
                        Text(agent.drawing?.count ?? "").font(.caption2.monospacedDigit()).foregroundStyle(Palette.muted)
                    }
                }
                if let list = agent.drawing?.rows, !list.isEmpty {
                    GlanceRows(rows: list, tint: agent.tintColor, limit: rows)
                }
            } else {
                GlanceStanding(agent: agent, lines: 1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Lock Screen widgets

struct AgentRectangularView: View {
    let agent: AgentGlance?

    var body: some View {
        if let agent {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 5) {
                    PhaseMark(phase: agent.phase, tint: .primary, size: 6)
                    Text(agent.title).font(.headline).lineLimit(1)
                }
                if agent.phase == .asking {
                    Text("Needs you · \(agent.question ?? "a question")").font(.caption).lineLimit(2)
                } else if agent.phase == .working, let fraction = agent.drawing?.fraction {
                    ProgressView(value: fraction)
                    Text(agent.drawing?.now ?? agent.now ?? agent.drawing?.count ?? "").font(.caption).lineLimit(1)
                } else {
                    Text(agent.phase == .working ? (agent.drawing?.now ?? agent.now ?? "Working") : agent.phase == .unread ? "Finished · ready to read" : "Finished")
                        .font(.caption)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            Text("No agents at work").font(.caption)
        }
    }
}

struct AgentCircularView: View {
    let agent: AgentGlance?

    var body: some View {
        if let agent, agent.phase == .working, let fraction = agent.drawing?.fraction, let done = agent.drawing?.done {
            Gauge(value: fraction) {
                EmptyView()
            } currentValueLabel: {
                Text("\(done)")
            }
            .gaugeStyle(.accessoryCircularCapacity)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: symbol)
                    .font(.system(size: 17, weight: .semibold))
            }
        }
    }

    private var symbol: String {
        switch agent?.phase {
        case .asking: return "questionmark.bubble"
        case .working: return "bubble.left.and.text.bubble.right"
        case .unread: return "checkmark.bubble"
        default: return "bubble"
        }
    }
}

struct AgentInlineView: View {
    let agent: AgentGlance?

    var body: some View {
        if let agent {
            Label {
                Text("\(agent.title) · \(agent.phase == .asking ? "needs you" : agent.drawing?.count ?? (agent.isLive ? "working" : "done"))")
            } icon: {
                Image(systemName: agent.phase == .asking ? "questionmark.bubble" : "bubble.left.and.text.bubble.right")
            }
        } else {
            Text("No agents at work")
        }
    }
}

// MARK: - Live Activity

/// The Lock Screen's card for an agent at work.
struct AgentActivityView: View {
    let attributes: AgentActivityAttributes
    let state: AgentActivityAttributes.ContentState

    private var tint: Color { attributes.tintColor }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 6) {
                PhaseMark(phase: state.phase, tint: tint)
                GlancePlace(place: attributes.place, tint: tint, font: .caption.weight(.medium))
                Spacer(minLength: 6)
                ActivityStanding(state: state)
            }
            Text(attributes.title)
                .font(.headline)
                .foregroundStyle(Palette.ink)
                .lineLimit(1)
            if state.phase == .asking {
                Text(state.question ?? "It has a question for you.")
                    .font(.subheadline)
                    .foregroundStyle(Palette.ink)
                    .lineLimit(2)
                Text("Open to answer")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Palette.caution)
            } else {
                if let glance = state.glance {
                    ActivityGlance(glance: glance, tint: tint, rows: glance.fraction == nil ? 3 : 2)
                }
                HStack(alignment: .center, spacing: 10) {
                    Text(state.glance?.now ?? state.now ?? (state.isLive ? "Working" : ""))
                        .font(.caption)
                        .foregroundStyle(Palette.muted)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if state.isLive, let turn = state.turn {
                        Button(intent: StopAgentIntent(turn: turn)) {
                            Label("Stop", systemImage: "stop.fill")
                                .font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                        .controlSize(.small)
                        .tint(Palette.ink)
                    }
                }
            }
        }
        .padding(16)
    }
}

/// A drawing's glance on the lock screen and in the expanded island.
struct ActivityGlance: View {
    let glance: GlanceDrawing
    let tint: Color
    var rows = 2

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            if glance.title != nil || glance.count != nil {
                HStack(alignment: .firstTextBaseline) {
                    Text(glance.title ?? "")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Palette.ink)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if let count = glance.count {
                        Text(count).font(.caption.monospacedDigit()).foregroundStyle(Palette.muted)
                    }
                }
            }
            if let fraction = glance.fraction {
                ProgressView(value: fraction).tint(tint)
            }
            if let list = glance.rows, !list.isEmpty {
                GlanceRows(rows: list, tint: tint, limit: rows)
            }
        }
    }
}

/// How the turn stands, at the top right: its clock, or that it waits on you,
/// or how it ended.
struct ActivityStanding: View {
    let state: AgentActivityAttributes.ContentState

    var body: some View {
        switch state.phase {
        case .asking:
            Text("Needs you").font(.caption.weight(.semibold)).foregroundStyle(Palette.caution)
        case .working:
            if let started = state.started {
                RunningClock(since: started)
                    .foregroundStyle(Palette.muted)
                    .frame(maxWidth: 56, alignment: .trailing)
            }
        case .failed:
            Text("Stopped with an error").font(.caption).foregroundStyle(Palette.danger)
        case .stopped:
            Text("Stopped").font(.caption).foregroundStyle(Palette.muted)
        default:
            Text("Finished").font(.caption.weight(.medium)).foregroundStyle(Palette.muted)
        }
    }
}

// MARK: - Dynamic Island

/// The island's left: the dot, or the work's count as a ring.
struct IslandLeading: View {
    let attributes: AgentActivityAttributes
    let state: AgentActivityAttributes.ContentState

    var body: some View {
        if state.phase == .working, let fraction = state.glance?.fraction {
            GlanceRing(fraction: fraction, tint: attributes.tintColor)
                .frame(width: 18, height: 18)
        } else {
            PhaseMark(phase: state.phase, tint: attributes.tintColor, size: 10)
        }
    }
}

/// How far the work has come, as a ring: drawn here, so it reads the same in
/// the island, on a widget and in the app.
struct GlanceRing: View {
    let fraction: Double
    let tint: Color
    var line: CGFloat = 3

    var body: some View {
        ZStack {
            Circle().stroke(tint.opacity(0.25), lineWidth: line)
            Circle()
                .trim(from: 0, to: max(0.02, fraction))
                .stroke(tint, style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .widgetAccentable()
        }
        .padding(line / 2)
    }
}

/// The island's right: the clock, "3/4", or a question mark in caution.
struct IslandTrailing: View {
    let state: AgentActivityAttributes.ContentState

    var body: some View {
        switch state.phase {
        case .asking:
            Image(systemName: "questionmark.bubble.fill").foregroundStyle(Palette.caution)
        case .working:
            if let glance = state.glance, let done = glance.done, let of = glance.of {
                Text("\(done)/\(of)").font(.caption.weight(.semibold).monospacedDigit())
            } else if let started = state.started {
                RunningClock(since: started, font: .caption.weight(.semibold).monospacedDigit())
                    .frame(maxWidth: 44)
            }
        case .failed:
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Palette.danger)
        default:
            Image(systemName: "checkmark").font(.caption.weight(.bold))
        }
    }
}

/// The island opened: the title, the glance, what is happening, and Stop.
struct IslandExpanded: View {
    let attributes: AgentActivityAttributes
    let state: AgentActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if state.phase == .asking {
                Text(state.question ?? "It has a question for you.")
                    .font(.subheadline)
                    .lineLimit(2)
                Text("Open to answer").font(.caption.weight(.medium)).foregroundStyle(Palette.caution)
            } else {
                if let glance = state.glance {
                    ActivityGlance(glance: glance, tint: attributes.tintColor, rows: 2)
                }
                HStack(spacing: 10) {
                    Text(state.glance?.now ?? state.now ?? "")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if state.isLive, let turn = state.turn {
                        Button(intent: StopAgentIntent(turn: turn)) {
                            Image(systemName: "stop.fill").font(.caption.weight(.bold))
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.circle)
                        .controlSize(.small)
                        .accessibilityLabel("Stop the agent")
                    }
                }
            }
        }
    }
}

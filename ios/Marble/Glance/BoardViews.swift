import AppIntents
import SwiftUI
import WidgetKit

// The boards' blocks, drawn natively for the Lock Screen, the Dynamic Island
// and the Home Screen (Board.swift says what a board is). Each block is a
// few lines of type in the drive's colours; the only motion is what the
// system keeps (a running clock, a countdown), and nothing pulses.
//
// A board's blocks stack top to bottom. The drive has already fitted them to
// each surface's room by estimate; BoardStack checks again with the real
// type and drops blocks from the end rather than clip one in half.

extension BoardAgent {
    /// The agent's folder colour, as the app last wrote it for the widgets.
    var tint: Color {
        if let pair = BoardStore.tint(id) { return Color(light: pair.light, dark: pair.dark) }
        return Palette.accentInk
    }
}

/// What a block is drawn in, and when "now" is (a widget's entry date).
struct BoardContext {
    var board: Board
    var surface: BoardSurface
    var date: Date = .now
    /// Whether blocks may be links: a small widget takes only one tap.
    var links = true
    /// Whether a Live Activity is drawing: its own Stop is offered.
    var activity = false
    /// Drawn in one of two columns, half the surface's width.
    var column = false

    /// A small widget or a column: titles wrap, tallies stack, rows take two
    /// lines. The drive measures the same way (by width under 200 points).
    var narrow: Bool { surface == .small || column }
}

// MARK: - The stack

/// A board's blocks, top to bottom, as many as fit.
struct BoardStack: View {
    let blocks: [GlanceBlock]
    let context: BoardContext
    /// For the tests: every block, however tall, to measure the drive's estimates.
    var strict = false

    var body: some View {
        if strict || blocks.count <= 1 {
            column(blocks)
        } else {
            // The first that fits: all of them, then one fewer, and so on.
            ViewThatFits(in: .vertical) {
                column(blocks)
                column(Array(blocks.prefix(max(1, blocks.count - 1))))
                column(Array(blocks.prefix(max(1, blocks.count - 2))))
                column(Array(blocks.prefix(max(1, blocks.count - 3))))
                column(Array(blocks.prefix(1)))
            }
        }
    }

    private func column(_ list: [GlanceBlock]) -> some View {
        VStack(alignment: .leading, spacing: context.surface.gap) {
            ForEach(Array(Self.trimmed(list).enumerated()), id: \.offset) { _, block in
                BlockView(block: block, context: context, strict: strict)
            }
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    /// The blocks less any section name left with nothing of its section under it.
    static func trimmed(_ list: [GlanceBlock]) -> [GlanceBlock] {
        list.enumerated().filter { i, block in
            block.k != "label" || (i + 1 < list.count && list[i + 1].k != "label")
        }.map(\.element)
    }
}

/// One block.
struct BlockView: View {
    let block: GlanceBlock
    let context: BoardContext
    var strict = false

    private var board: Board { context.board }

    var body: some View {
        switch block.k {
        case "head": HeadBlock(text: block.text ?? board.head ?? "", sub: block.sub, narrow: context.narrow)
        case "label": Text(block.text ?? "").font(.caption.weight(.semibold)).foregroundStyle(Palette.muted).lineLimit(1)
        case "note": Text(block.text ?? "").font(.caption).foregroundStyle(Palette.muted).lineLimit(context.narrow ? 2 : 1)
        case "tally": TallyBlock(of: block.of ?? ["ask", "work", "new"], counts: board.counts, narrow: context.narrow)
        case "hero": if let agent = board.agent(block.id) { linked(agent) { HeroBlock(agent: agent, rows: block.rows ?? 0, context: context) } }
        case "ask": if let agent = board.agent(block.id) { linked(agent) { AskBlock(agent: agent, lines: context.surface == .island ? 1 : context.narrow ? 3 : 2, narrow: context.narrow) } }
        case "rows": RowsBlock(agents: (block.ids ?? []).compactMap { board.agent($0) }, show: block.show ?? "bar", context: context)
        case "rings": RingsBlock(agents: (block.ids ?? []).compactMap { board.agent($0) }, context: context)
        case "chips": ChipsBlock(agents: (block.ids ?? []).compactMap { board.agent($0) }, more: block.more ?? 0, context: context)
        case "steps": if let agent = board.agent(block.id), let rows = agent.g?.rows { GlanceRows(rows: rows, tint: agent.tint, limit: block.rows ?? 3) }
        case "cols":
            HStack(alignment: .top, spacing: 14) {
                BoardStack(blocks: block.a ?? [], context: columned, strict: strict)
                BoardStack(blocks: block.b ?? [], context: columned, strict: strict)
            }
        case "next": NextBlock(block: block, context: context)
        case "hours": HoursBlock(items: block.items ?? [], context: context)
        case "sky": SkyBlock(block: block, narrow: context.narrow)
        case "todo": TodoBlock(items: block.items ?? [], context: context)
        case "proj": ProjectsBlock(items: block.items ?? [], narrow: context.narrow)
        case "ahead": AheadBlock(items: block.items ?? [])
        case "news": NewsBlock(kicker: block.kicker, text: block.text ?? "")
        default: EmptyView()
        }
    }

    private var columned: BoardContext {
        var c = context
        c.column = true
        return c
    }

    @ViewBuilder
    private func linked<Content: View>(_ agent: BoardAgent, @ViewBuilder _ content: () -> Content) -> some View {
        if context.links {
            Link(destination: agent.link) { content().multilineTextAlignment(.leading) }
        } else {
            content()
        }
    }
}

// MARK: - The agents' blocks

struct HeadBlock: View {
    let text: String
    var sub: String?
    var narrow = false

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text)
                .font(narrow ? .subheadline.weight(.semibold) : .headline)
                .foregroundStyle(Palette.ink)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
            if let sub, !sub.isEmpty {
                Text(sub)
                    .font(.caption)
                    .foregroundStyle(Palette.muted)
                    .lineLimit(narrow ? 2 : 1)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The counts as numerals: needs you, working, to read, done.
struct TallyBlock: View {
    let of: [String]
    let counts: BoardCounts
    var narrow = false

    static func label(_ kind: String, _ n: Int) -> String {
        switch kind {
        case "ask": return n == 1 ? "needs you" : "need you"
        case "work": return "working"
        case "new": return "to read"
        default: return "done"
        }
    }

    static func color(_ kind: String, _ n: Int) -> Color {
        guard n > 0 else { return Palette.faint }
        switch kind {
        case "ask": return Palette.caution
        case "new": return Palette.accentInk
        default: return Palette.ink
        }
    }

    var body: some View {
        if narrow {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(of, id: \.self) { kind in
                    let n = counts.count(kind)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("\(n)")
                            .font(.title3.weight(.semibold).monospacedDigit())
                            .foregroundStyle(Self.color(kind, n))
                            .widgetAccentable(kind == "ask")
                        Text(Self.label(kind, n)).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
                    }
                    .frame(height: 22)
                }
            }
        } else {
            HStack(alignment: .top, spacing: 18) {
                ForEach(of, id: \.self) { kind in
                    let n = counts.count(kind)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("\(n)")
                            .font(.title2.weight(.semibold).monospacedDigit())
                            .foregroundStyle(Self.color(kind, n))
                            .widgetAccentable(kind == "ask")
                        Text(Self.label(kind, n)).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1)
                    }
                }
            }
        }
    }
}

/// One agent large: where, its title, how far, its steps, its line.
struct HeroBlock: View {
    let agent: BoardAgent
    var rows = 0
    let context: BoardContext

    private var narrow: Bool { context.narrow }
    private var roomy: Bool { !narrow && (context.surface == .lock || context.surface == .large || context.surface == .island) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                PhaseMark(phase: agent.phase, tint: agent.tint, size: 7)
                GlancePlace(place: agent.p, tint: agent.tint)
                    .layoutPriority(-1)
                if agent.ph == "work", let started = agent.started, !narrow {
                    // How long it has run, marked so it never reads as the time of day.
                    Image(systemName: "timer").font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.faint)
                    RunningClock(since: started, font: .caption2.monospacedDigit())
                        .foregroundStyle(Palette.muted)
                        .frame(maxWidth: 46, alignment: .leading)
                }
                Spacer(minLength: 0)
            }
            .frame(height: 18)
            Text(agent.t)
                .font(roomy ? .headline : .subheadline.weight(.semibold))
                .foregroundStyle(Palette.ink)
                // A question takes the room on a small widget: its title gets one line.
                .lineLimit(narrow && agent.ph != "ask" ? 2 : 1)
                .fixedSize(horizontal: false, vertical: true)
            if agent.ph == "ask" {
                Text(agent.q ?? "It has a question for you.")
                    .font(.caption)
                    .foregroundStyle(Palette.ink)
                    .lineLimit(narrow ? 3 : 2)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Open to answer").font(.caption.weight(.medium)).foregroundStyle(Palette.caution)
            } else {
                if let fraction = agent.g?.fraction {
                    HStack(spacing: 8) {
                        ProgressView(value: fraction).tint(agent.tint).widgetAccentable()
                        Text(agent.g?.count ?? "").font(.caption.monospacedDigit()).foregroundStyle(Palette.muted).fixedSize()
                    }
                    .frame(height: 16)
                }
                if rows > 0, let list = agent.g?.rows, !list.isEmpty {
                    GlanceRows(rows: list, tint: agent.tint, limit: rows)
                        .padding(.top, 1)
                }
                if context.activity, !narrow, agent.ph == "work", let turn = agent.turn {
                    // Stop, on the Lock Screen: the composer's stop button, without opening the app.
                    HStack(spacing: 10) {
                        Text(statusLine ?? "").font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
                        Spacer(minLength: 6)
                        Button(intent: StopAgentIntent(turn: turn)) {
                            Label("Stop", systemImage: "stop.fill").font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                        .controlSize(.small)
                        .tint(Palette.ink)
                        .accessibilityLabel("Stop \(agent.short)")
                    }
                } else if let line = statusLine {
                    Text(line)
                        .font(.caption)
                        .foregroundStyle(agent.ph == "fail" ? Palette.danger : Palette.muted)
                        // Narrow, two lines, unless the bar already says how far.
                        .lineLimit(narrow && agent.g?.fraction == nil ? 2 : 1)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var statusLine: String? {
        switch agent.ph {
        case "work": return agent.g?.now ?? agent.now ?? (narrow ? nil : "Working")
        case "new": return agent.now.map { "Finished · \($0)" } ?? "Finished · ready to read"
        case "fail": return "Stopped with an error"
        case "stop": return "Stopped"
        default: return agent.now ?? "Finished"
        }
    }
}

/// A question waiting on the person.
struct AskBlock: View {
    let agent: BoardAgent
    /// Lines of the question: one in the island, three on a small widget.
    var lines = 2
    /// On a small widget or in a column the mark sits beside the title, so
    /// the words have the card's width.
    var narrow = false

    private var mark: some View {
        Image(systemName: "questionmark.bubble.fill")
            .font(.system(size: narrow ? 12 : 15, weight: .semibold))
            .foregroundStyle(Palette.caution)
            .widgetAccentable()
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 5) {
                if narrow { mark }
                Text(agent.t)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
            }
            Text(agent.q ?? "It has a question for you.")
                .font(.footnote)
                .foregroundStyle(Palette.ink)
                .lineLimit(lines)
                .fixedSize(horizontal: false, vertical: true)
            Text("Open to answer")
                .font(.caption.weight(.medium))
                .foregroundStyle(Palette.caution)
                .lineLimit(1)
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 9) {
            if !narrow {
                mark.frame(width: 18).padding(.top, 1)
            }
            words
            Spacer(minLength: 0)
        }
        .padding(8)
        .background(Palette.caution.opacity(0.12), in: .rect(cornerRadius: 12, style: .continuous))
    }
}

/// How an agent stands, in a word or two, at the end of its row.
struct AgentStanding: View {
    let agent: BoardAgent

    var body: some View {
        switch agent.ph {
        case "ask":
            Text("Needs you").font(.caption.weight(.semibold)).foregroundStyle(Palette.caution)
        case "work":
            if let fraction = agent.g?.fraction {
                HStack(spacing: 5) {
                    ProgressView(value: fraction).tint(agent.tint).frame(width: 44).widgetAccentable()
                    Text(agent.g?.count.map { $0.replacingOccurrences(of: " of ", with: "/") } ?? "").font(.caption2.monospacedDigit()).foregroundStyle(Palette.muted)
                }
            } else if let started = agent.started {
                RunningClock(since: started, font: .caption2.monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .frame(width: 46, alignment: .trailing)
            } else {
                Text("Working").font(.caption2).foregroundStyle(Palette.muted)
            }
        case "new": Text("New").font(.caption.weight(.medium)).foregroundStyle(Palette.accentInk)
        case "fail": Text("Error").font(.caption.weight(.medium)).foregroundStyle(Palette.danger)
        case "stop": Text("Stopped").font(.caption2).foregroundStyle(Palette.faint)
        default: Text("Done").font(.caption2).foregroundStyle(Palette.faint)
        }
    }
}

/// An agent a line.
struct RowsBlock: View {
    let agents: [BoardAgent]
    var show = "bar"
    let context: BoardContext

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(agents) { agent in
                if context.links {
                    Link(destination: agent.link) { row(agent).multilineTextAlignment(.leading) }
                } else {
                    row(agent)
                }
            }
        }
    }

    @ViewBuilder
    private func row(_ agent: BoardAgent) -> some View {
        if context.narrow {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                PhaseMark(phase: agent.phase, tint: agent.tint, size: 7)
                    .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
                VStack(alignment: .leading, spacing: 1) {
                    Text(agent.short).font(.caption.weight(.semibold)).foregroundStyle(Palette.ink).lineLimit(1)
                    AgentStanding(agent: agent).lineLimit(1)
                }
            }
            .frame(height: 32, alignment: .leading)
        } else {
            HStack(spacing: 7) {
                PhaseMark(phase: agent.phase, tint: agent.tint, size: 7)
                Text(show == "now" ? agent.short : agent.t)
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                    .layoutPriority(1)
                if show == "now", let line = agent.ph == "ask" ? agent.q : agent.now {
                    Text(line).font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
                }
                Spacer(minLength: 4)
                AgentStanding(agent: agent).lineLimit(1).fixedSize()
            }
            .frame(height: 20)
        }
    }
}

/// A ring of progress per agent, its short name under it.
struct RingsBlock: View {
    let agents: [BoardAgent]
    let context: BoardContext

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            ForEach(agents) { agent in
                if context.links {
                    Link(destination: agent.link) { cell(agent) }
                } else {
                    cell(agent)
                }
            }
            Spacer(minLength: 0)
        }
    }

    private func cell(_ agent: BoardAgent) -> some View {
        VStack(spacing: 4) {
            ZStack {
                if let fraction = agent.g?.fraction {
                    GlanceRing(fraction: fraction, tint: agent.tint, line: 3.5)
                    Text("\(agent.g?.done ?? 0)").font(.system(size: 11, weight: .semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                } else {
                    Circle().stroke(agent.tint.opacity(agent.ph == "ask" ? 0 : 0.28), lineWidth: 3.5).padding(1.75)
                    if agent.ph == "ask" {
                        Circle().fill(Palette.caution.opacity(0.18))
                        Image(systemName: "questionmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Palette.caution)
                    } else {
                        PhaseMark(phase: agent.phase, tint: agent.tint, size: 9)
                    }
                }
            }
            .frame(width: 30, height: 30)
            Text(agent.short)
                .font(.caption2)
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
                .frame(width: 56)
        }
    }
}

/// An agent a chip, in one line.
struct ChipsBlock: View {
    let agents: [BoardAgent]
    var more = 0
    let context: BoardContext

    var body: some View {
        HStack(spacing: 6) {
            ForEach(agents) { agent in
                if context.links {
                    Link(destination: agent.link) { chip(agent) }
                } else {
                    chip(agent)
                }
            }
            if more > 0 {
                Text("+\(more)")
                    .font(.caption.weight(.medium).monospacedDigit())
                    .foregroundStyle(Palette.muted)
                    .padding(.horizontal, 8)
                    .frame(height: 24)
                    .background(Palette.ink.opacity(0.06), in: .capsule)
            }
            Spacer(minLength: 0)
        }
        .frame(height: 24)
    }

    private func chip(_ agent: BoardAgent) -> some View {
        HStack(spacing: 5) {
            PhaseMark(phase: agent.phase, tint: agent.tint, size: 6)
            Text(agent.short).font(.caption.weight(.medium)).foregroundStyle(Palette.ink).lineLimit(1)
            if agent.ph == "work", let count = agent.g?.count {
                Text(count.replacingOccurrences(of: " of ", with: "/")).font(.caption2.monospacedDigit()).foregroundStyle(Palette.muted)
            }
        }
        .padding(.horizontal, 8)
        .frame(height: 24)
        .background(agent.ph == "ask" ? Palette.caution.opacity(0.14) : Palette.ink.opacity(0.06), in: .capsule)
    }
}

// MARK: - The drive's blocks

/// The next thing on the calendar and how long until it.
struct NextBlock: View {
    let block: GlanceBlock
    let context: BoardContext

    /// "in 25 min", "in 2 hr 10 min": worked out for the widget's entry
    /// (the timeline has one every five minutes), so no seconds tick.
    static func until(_ at: Date, from now: Date) -> String {
        let minutes = Int((at.timeIntervalSince(now) / 60).rounded())
        if minutes <= 0 { return "now" }
        if minutes < 10 { return "in \(minutes) min" }
        if minutes < 60 { return "in \(Int((Double(minutes) / 5).rounded()) * 5) min" }
        let h = minutes / 60, m = (minutes % 60) / 5 * 5
        return m == 0 ? "in \(h) hr" : "in \(h) hr \(m) min"
    }

    var body: some View {
        let at = block.at.map { Date(timeIntervalSince1970: $0) }
        VStack(alignment: .leading, spacing: 2) {
            if let at {
                let soon = at.timeIntervalSince(context.date) < 3 * 3600
                HStack(spacing: 4) {
                    // Narrow, one of the two: how soon when it is soon, else when.
                    if !context.narrow || !soon {
                        Text(at, format: .dateTime.hour().minute())
                            .font(.caption2.weight(.semibold).monospacedDigit())
                            .foregroundStyle(Palette.accentInk)
                            .widgetAccentable()
                    }
                    if !context.narrow || soon {
                        Text(context.narrow ? Self.until(at, from: context.date).capitalizedFirst : "· \(Self.until(at, from: context.date))")
                            .font(.caption2.weight(context.narrow ? .semibold : .regular))
                            .foregroundStyle(context.narrow ? Palette.accentInk : Palette.muted)
                            .lineLimit(1)
                    }
                }
            }
            Text(block.t ?? "")
                .font(context.narrow ? .subheadline.weight(.semibold) : .headline)
                .foregroundStyle(Palette.ink)
                .lineLimit(context.narrow ? 2 : 1)
                .fixedSize(horizontal: false, vertical: true)
            if let place = block.`where`, !place.isEmpty {
                Text(place).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
            }
        }
    }
}

extension String {
    /// "in 25 min" → "In 25 min".
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}

/// What is left of the day: a time and a name each; what has passed is left off.
struct HoursBlock: View {
    let items: [BoardItem]
    let context: BoardContext

    var body: some View {
        let left = items.filter { ($0.at ?? .infinity) >= context.date.timeIntervalSince1970 - 5 * 60 }
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(left.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    if let at = item.at {
                        Text(Date(timeIntervalSince1970: at), format: .dateTime.hour().minute())
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(Palette.muted)
                            .frame(width: 58, alignment: .leading)
                    }
                    Text(item.t ?? "").font(.footnote).foregroundStyle(Palette.ink).lineLimit(1)
                }
                .frame(height: 18)
            }
        }
    }
}

/// The weather: now, or tomorrow.
struct SkyBlock: View {
    let block: GlanceBlock
    var narrow = false

    static func symbol(_ sky: String?) -> String {
        let s = (sky ?? "").lowercased()
        if s.contains("thunder") || s.contains("storm") { return "cloud.bolt.rain.fill" }
        if s.contains("snow") || s.contains("sleet") { return "cloud.snow.fill" }
        if s.contains("rain") || s.contains("shower") || s.contains("drizzle") { return "cloud.rain.fill" }
        if s.contains("fog") || s.contains("mist") || s.contains("haze") { return "cloud.fog.fill" }
        if s.contains("wind") { return "wind" }
        if s.contains("partly") || s.contains("part") { return s.contains("night") ? "cloud.moon.fill" : "cloud.sun.fill" }
        if s.contains("cloud") || s.contains("overcast") { return "cloud.fill" }
        if s.contains("night") { return "moon.stars.fill" }
        return "sun.max.fill"
    }

    private func degrees(_ v: Double?) -> String { v.map { "\(Int($0.rounded()))°" } ?? "–" }

    var body: some View {
        let tomorrow = block.show == "tomorrow" ? block.tomorrow : nil
        let sky = tomorrow?.sky ?? block.sky
        let label = tomorrow?.label ?? block.label ?? ""
        let rain = tomorrow?.rain ?? block.rain
        let rainy = (rain ?? 0) >= 30
        let temps = "H \(degrees(tomorrow?.hi ?? block.hi))  L \(degrees(tomorrow?.lo ?? block.lo))"
        // The big number: now when the drive's reading is fresh, else the
        // day's high (or tomorrow's), with a word saying which.
        let big = tomorrow != nil ? degrees(tomorrow?.hi) : block.now != nil ? degrees(block.now) : degrees(block.hi)
        let which: String? = tomorrow != nil ? "tomorrow" : block.now == nil ? "high" : nil
        let line = [tomorrow == nil ? (block.now == nil ? "High" : nil) : "Tomorrow", label.isEmpty ? nil : label, temps, rainy ? "rain \(Int(rain!))%" : nil].compactMap { $0 }.joined(separator: " · ")
        if narrow {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: Self.symbol(sky)).symbolRenderingMode(.hierarchical).foregroundStyle(Palette.accentInk).font(.system(size: 18, weight: .semibold))
                    Text(big).font(.title2.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                    if let which {
                        Text(which).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
                    }
                }
                .frame(height: 28)
                Text(rainy ? "\(temps) · \(Int(rain!))%" : temps).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
            }
        } else {
            HStack(spacing: 8) {
                Image(systemName: Self.symbol(sky)).symbolRenderingMode(.hierarchical).foregroundStyle(Palette.accentInk).font(.system(size: 17, weight: .semibold)).frame(width: 22)
                Text(big).font(.title3.weight(.semibold).monospacedDigit()).foregroundStyle(Palette.ink)
                Text(line).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
            }
            .frame(height: 25)
        }
    }
}

/// Things to do, each ticked from the widget.
struct TodoBlock: View {
    let items: [BoardItem]
    let context: BoardContext

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .top, spacing: 7) {
                    if let id = item.id {
                        Button(intent: TickDayRowIntent(row: id, done: !(item.done ?? false))) {
                            mark(item.done ?? false)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(item.done == true ? "Mark not done" : "Mark done")
                    } else {
                        mark(item.done ?? false)
                    }
                    Text(item.t ?? "")
                        .font(context.narrow ? .caption : .footnote)
                        .foregroundStyle(item.done == true ? Palette.faint : Palette.ink)
                        .strikethrough(item.done == true, color: Palette.faint)
                        .lineLimit(context.narrow ? 2 : 1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(minHeight: context.narrow ? 0 : 22, alignment: .topLeading)
            }
        }
    }

    private func mark(_ done: Bool) -> some View {
        Image(systemName: done ? "checkmark.circle.fill" : "circle")
            .font(.system(size: 14, weight: .regular))
            .foregroundStyle(done ? Palette.accentInk : Palette.faint)
            .widgetAccentable()
            .frame(width: 16, height: 16)
            .padding(.top, 1)
    }
}

/// Projects, each with how far along.
struct ProjectsBlock: View {
    let items: [BoardItem]
    var narrow = false

    private func word(_ state: String?) -> String {
        switch state {
        case "needs-you": return "Needs you"
        case "waiting": return "Waiting"
        case "stalled": return "Stalled"
        case "done": return "Done"
        default: return "Moving"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(item.t ?? "").font(.caption.weight(.semibold)).foregroundStyle(Palette.ink).lineLimit(1)
                        Spacer(minLength: 4)
                        Text(word(item.state)).font(.caption2).foregroundStyle(item.state == "needs-you" ? Palette.caution : Palette.muted).fixedSize()
                    }
                    if let f = item.f {
                        ProgressView(value: f).tint(Palette.accentInk).scaleEffect(x: 1, y: 0.7, anchor: .center).widgetAccentable()
                    }
                }
                .frame(height: 22)
            }
        }
    }
}

/// Dates coming up.
struct AheadBlock: View {
    let items: [BoardItem]

    private func day(_ date: String?) -> String {
        guard let date else { return "" }
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.timeZone = .current
        guard let d = f.date(from: date) else { return date }
        return d.formatted(.dateTime.weekday(.abbreviated).day())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(day(item.date)).font(.caption.monospacedDigit()).foregroundStyle(Palette.muted).frame(width: 52, alignment: .leading)
                    Text(item.t ?? "").font(.caption).foregroundStyle(Palette.ink).lineLimit(1)
                }
                .frame(height: 16)
            }
        }
    }
}

/// One line off the day's front page.
struct NewsBlock: View {
    var kicker: String?
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            if let kicker, !kicker.isEmpty {
                Text(kicker).font(.caption2.weight(.semibold)).foregroundStyle(Palette.accentInk).lineLimit(1)
            }
            Text(text).font(.footnote).foregroundStyle(Palette.ink).lineLimit(2).fixedSize(horizontal: false, vertical: true)
        }
    }
}

// MARK: - Surfaces

/// A board on a Home Screen widget, or in the gallery at a widget's size.
struct BoardWidgetBody: View {
    let board: Board
    let surface: BoardSurface
    var date: Date = .now

    var body: some View {
        let blocks = board.blocks(for: surface)
        VStack(alignment: .leading, spacing: 0) {
            if blocks.isEmpty {
                BoardQuiet(kind: board.kind)
            } else {
                BoardStack(blocks: blocks, context: BoardContext(board: board, surface: surface, date: date, links: surface != .small))
                Spacer(minLength: 0)
            }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// One sentence where a board has nothing.
struct BoardQuiet: View {
    var kind = "agents"
    var signedIn = true

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: kind == "drive" ? "calendar" : "bubble.left.and.text.bubble.right")
                .font(.title3)
                .foregroundStyle(Palette.faint)
            Text(!signedIn ? "Sign in to your drive in Marble" : kind == "drive" ? "Open Marble once to show your day here" : "No agents at work")
                .font(.caption)
                .foregroundStyle(Palette.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// The Lock Screen's card for every agent at once.
struct BoardActivityView: View {
    let board: Board

    var body: some View {
        let blocks = board.blocks(for: .lock)
        Group {
            if blocks.isEmpty {
                Text(board.head ?? "No agents at work").font(.headline).foregroundStyle(Palette.ink)
            } else {
                BoardStack(blocks: blocks, context: BoardContext(board: board, surface: .lock, activity: true))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }
}

// MARK: - The Dynamic Island

/// The island's left: one agent's ring, a question in caution, or how many are at work.
struct BoardIslandLeading: View {
    let board: Board

    var body: some View {
        let n = board.counts
        if n.ask > 0 {
            Image(systemName: "questionmark.bubble.fill").foregroundStyle(Palette.caution)
        } else if let lead = board.lead, lead.ph == "work", n.work == 1, let fraction = lead.g?.fraction {
            GlanceRing(fraction: fraction, tint: lead.tint).frame(width: 18, height: 18)
        } else if n.work > 0 {
            ZStack {
                Circle().stroke(Palette.accentInk.opacity(0.35), lineWidth: 2.5)
                Text("\(n.work)").font(.system(size: 11, weight: .bold).monospacedDigit())
            }
            .frame(width: 20, height: 20)
        } else {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(Palette.accentInk)
        }
    }
}

/// The island's right: the one agent's count or clock, else how many wait on you or are new.
struct BoardIslandTrailing: View {
    let board: Board

    var body: some View {
        let n = board.counts
        if n.ask > 0 {
            Text(n.ask == 1 ? "Needs you" : "\(n.ask) need you").font(.caption.weight(.semibold)).foregroundStyle(Palette.caution)
        } else if n.work == 1, let lead = board.lead, lead.ph == "work" {
            if let g = lead.g, let done = g.done, let of = g.of {
                Text("\(done)/\(of)").font(.caption.weight(.semibold).monospacedDigit())
            } else if let started = lead.started {
                RunningClock(since: started, font: .caption.weight(.semibold).monospacedDigit()).frame(maxWidth: 44)
            }
        } else if n.work > 1 {
            // The agent in front, as its ring: there is no room for its name.
            if let lead = board.lead, lead.ph == "work", let fraction = lead.g?.fraction {
                GlanceRing(fraction: fraction, tint: lead.tint).frame(width: 18, height: 18)
            } else {
                Text(n.toRead > 0 ? "+\(n.toRead) new" : "\(n.work) at work").font(.caption.weight(.medium))
            }
        } else {
            Text(n.toRead > 0 ? "\(n.toRead) to read" : "Done").font(.caption.weight(.medium))
        }
    }
}

// MARK: - The Lock Screen's widgets and the agents' accessories

struct BoardRectangularView: View {
    let board: Board

    var body: some View {
        let n = board.counts
        VStack(alignment: .leading, spacing: 1) {
            if let lead = board.lead {
                HStack(spacing: 4) {
                    PhaseMark(phase: lead.phase, tint: .primary, size: 6)
                    Text(lead.short).font(.headline).lineLimit(1)
                }
                if lead.ph == "ask" {
                    Text(lead.q ?? "It has a question for you.").font(.caption).lineLimit(2)
                } else if lead.ph == "work", let fraction = lead.g?.fraction {
                    ProgressView(value: fraction)
                    Text(lead.g?.now ?? lead.now ?? "").font(.caption).lineLimit(1)
                } else {
                    Text(lead.g?.now ?? lead.now ?? (lead.ph == "new" ? "Ready to read" : "Finished")).font(.caption).lineLimit(1)
                    Text(Self.counts(n)).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                }
            } else {
                Text("No agents at work").font(.caption)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func counts(_ n: BoardCounts) -> String {
        var parts: [String] = []
        if n.ask > 0 { parts.append(n.ask == 1 ? "1 needs you" : "\(n.ask) need you") }
        if n.work > 0 { parts.append("\(n.work) working") }
        if n.toRead > 0 { parts.append("\(n.toRead) to read") }
        return parts.isEmpty ? "All finished" : parts.joined(separator: " · ")
    }
}

struct BoardCircularView: View {
    let board: Board

    var body: some View {
        let n = board.counts
        let fractions = board.list.filter { $0.ph == "work" }.compactMap { $0.g?.fraction }
        if n.ask > 0 {
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Image(systemName: "questionmark.bubble").font(.system(size: 14, weight: .semibold))
                    Text("\(n.ask)").font(.system(size: 12, weight: .bold).monospacedDigit())
                }
            }
        } else if n.work > 0 {
            Gauge(value: fractions.isEmpty ? 0 : fractions.reduce(0, +) / Double(fractions.count)) {
                EmptyView()
            } currentValueLabel: {
                Text("\(n.work)")
            }
            .gaugeStyle(.accessoryCircularCapacity)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: n.toRead > 0 ? "checkmark.bubble" : "bubble").font(.system(size: 17, weight: .semibold))
            }
        }
    }
}

struct BoardInlineView: View {
    let board: Board

    var body: some View {
        let n = board.counts
        Label {
            Text(BoardRectangularView.counts(n))
        } icon: {
            Image(systemName: n.ask > 0 ? "questionmark.bubble" : "bubble.left.and.text.bubble.right")
        }
    }
}

// MARK: - The drive's accessories

struct DriveRectangularView: View {
    let board: Board
    var date: Date = .now

    var body: some View {
        let next = board.firstBlock("next")
        let sky = board.firstBlock("sky")
        VStack(alignment: .leading, spacing: 1) {
            Text(board.head ?? "Today").font(.headline).lineLimit(1)
            if let next, let at = next.at {
                Text("\(Date(timeIntervalSince1970: at), format: .dateTime.hour().minute()) · \(next.t ?? "")")
                    .font(.caption).lineLimit(1)
            }
            if board.counts.ask > 0 {
                Text(board.counts.ask == 1 ? "An agent needs you" : "\(board.counts.ask) agents need you").font(.caption).lineLimit(1)
            } else if let sky, let now = sky.now {
                Text("\(Int(now.rounded()))° · \(sky.label ?? "")").font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct DriveInlineView: View {
    let board: Board

    var body: some View {
        let next = board.firstBlock("next")
        if let next, let at = next.at {
            Label {
                Text("\(Date(timeIntervalSince1970: at), format: .dateTime.hour().minute()) \(next.t ?? "")")
            } icon: {
                Image(systemName: "calendar")
            }
        } else {
            Text(board.head ?? "Today")
        }
    }
}

// MARK: - Ticking a row from the widget

/// Ticks a row of the day's page from the Drive widget: the same op the
/// page's own check files, through the drive's `/drive/day/tick`. The widget
/// shows the tick at once; the drive's board catches up on its next look.
struct TickDayRowIntent: AppIntent {
    static var title: LocalizedStringResource = "Tick a row of the day"
    static var description = IntentDescription("Marks one of the day’s things done, or not done.")
    static var isDiscoverable = false

    @Parameter(title: "Row")
    var row: String

    @Parameter(title: "Done")
    var done: Bool

    init() {}

    init(row: String, done: Bool) {
        self.row = row
        self.done = done
    }

    func perform() async throws -> some IntentResult {
        if var board = BoardStore.read("drive") {
            func tick(_ blocks: [GlanceBlock]?) -> [GlanceBlock]? {
                blocks?.map { block in
                    var b = block
                    b.items = b.items?.map { item in
                        var i = item
                        if i.id == row { i.done = done }
                        return i
                    }
                    b.a = tick(b.a)
                    b.b = tick(b.b)
                    return b
                }
            }
            board.small = tick(board.small)
            board.medium = tick(board.medium)
            board.large = tick(board.large)
            BoardStore.write(board)
        }
        try await DriveAccess.post("/drive/day/tick", json: ["id": row, "done": done])
        return .result()
    }
}

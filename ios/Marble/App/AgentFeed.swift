import Foundation

// How the Agents tab orders and folds the conversations it shows: today's in
// four sections by what each needs from you, and every earlier day put away
// in a stack of its own. Pure, so the tests can hold the clock.

/// How close the Agents tab is to its agents: one to a screen, a grid of
/// tiles, or a list of rows. A pinch moves one step either way.
enum AgentDensity: String, CaseIterable, Identifiable {
    case one, grid, list

    var id: String { rawValue }

    /// One step closer: fewer agents, each larger.
    var closer: AgentDensity? {
        switch self {
        case .list: return .grid
        case .grid: return .one
        case .one: return nil
        }
    }

    /// One step further out: more agents, each smaller.
    var further: AgentDensity? {
        switch self {
        case .one: return .grid
        case .grid: return .list
        case .list: return nil
        }
    }

    var label: String {
        switch self {
        case .one: return "One at a time"
        case .grid: return "Grid"
        case .list: return "List"
        }
    }

    var symbol: String {
        switch self {
        case .one: return "rectangle.portrait"
        case .grid: return "square.grid.2x2"
        case .list: return "list.bullet"
        }
    }
}

/// What a conversation needs from you, in the order the tab shows them.
enum AgentSection: String, CaseIterable, Identifiable {
    case needsYou, working, ready, done

    var id: String { rawValue }

    var title: String {
        switch self {
        case .needsYou: return "Needs you"
        case .working: return "Working"
        case .ready: return "Ready to read"
        case .done: return "Done"
        }
    }
}

/// The agents' day: it turns at 4 a.m., so a late night's work is still
/// tonight's until morning.
enum AgentDay {
    static let rollover: TimeInterval = 4 * 3600

    /// 4 a.m. on the day a moment belongs to.
    static func start(of date: Date, calendar: Calendar = .current) -> Date {
        let shifted = date.addingTimeInterval(-rollover)
        return calendar.date(bySettingHour: Int(rollover / 3600), minute: 0, second: 0, of: shifted) ?? calendar.startOfDay(for: shifted)
    }

    /// "Yesterday", a weekday within the week, else "Nov 20".
    static func title(_ start: Date, now: Date, calendar: Calendar = .current) -> String {
        guard start > .distantPast else { return "Undated" }
        let today = calendar.startOfDay(for: self.start(of: now, calendar: calendar))
        let day = calendar.startOfDay(for: start)
        let back = calendar.dateComponents([.day], from: day, to: today).day ?? 0
        var style = Date.FormatStyle(calendar: calendar, timeZone: calendar.timeZone)
        if back == 1 { return "Yesterday" }
        if back > 1 && back < 7 {
            style = style.weekday(.wide)
        } else {
            style = style.month(.abbreviated).day()
        }
        return start.formatted(style)
    }
}

/// One of today's sections and the conversations in it, newest first.
struct AgentGroup: Identifiable, Equatable {
    let section: AgentSection
    let conversations: [Conversation]
    var id: AgentSection { section }
}

/// A day before today: its conversations, newest first, and how many are
/// finished and not yet read.
struct EarlierDay: Identifiable, Equatable {
    /// 4 a.m. on that day; `.distantPast` for conversations with no date.
    let id: Date
    let conversations: [Conversation]
    var unread: Int
}

struct AgentFeed: Equatable {
    /// Today's sections that have anything in them, in order.
    var sections: [AgentGroup] = []
    /// Earlier days, newest first.
    var earlier: [EarlierDay] = []
    /// Today's conversations in the order they are shown.
    var order: [String] = []

    static func build(_ conversations: [Conversation], asks: [Ask], now: Date, calendar: Calendar = .current) -> AgentFeed {
        let waiting = Set(asks.map(\.conversation))
        var all = conversations
        // An ask whose conversation the list has not caught up with yet.
        for ask in asks where !all.contains(where: { $0.id == ask.conversation }) {
            all.append(Conversation(id: ask.conversation, title: ask.title, target: ask.target, status: "running", running: true, activity: nil, asking: true, needsReview: false, updatedAt: ask.since))
        }
        func section(_ c: Conversation) -> AgentSection {
            if waiting.contains(c.id) { return .needsYou }
            switch c.state {
            case .asking: return .needsYou
            case .working: return .working
            case .unread, .failed: return .ready
            case .idle: return .done
            }
        }
        let todayStart = AgentDay.start(of: now, calendar: calendar)
        var today: [AgentSection: [Conversation]] = [:]
        var days: [Date: [Conversation]] = [:]
        for c in all {
            let s = section(c)
            let live = s == .needsYou || s == .working
            if live || (c.updatedAt.map { $0 >= todayStart } ?? false) {
                today[s, default: []].append(c)
            } else {
                let day = c.updatedAt.map { AgentDay.start(of: $0, calendar: calendar) } ?? .distantPast
                days[day, default: []].append(c)
            }
        }
        var feed = AgentFeed()
        for s in AgentSection.allCases {
            guard let list = today[s], !list.isEmpty else { continue }
            feed.sections.append(AgentGroup(section: s, conversations: newest(list)))
        }
        feed.order = feed.sections.flatMap { $0.conversations.map(\.id) }
        feed.earlier = days.keys.sorted(by: >).map { day in
            let list = newest(days[day] ?? [])
            return EarlierDay(id: day, conversations: list, unread: list.filter { $0.state == .unread || $0.state == .failed }.count)
        }
        return feed
    }

    /// The conversation `step` places along from `id`, or nil past either end.
    static func neighbour(in order: [String], of id: String, step: Int) -> String? {
        guard let i = order.firstIndex(of: id), order.indices.contains(i + step) else { return nil }
        return order[i + step]
    }

    func neighbour(of id: String, step: Int) -> String? {
        Self.neighbour(in: order, of: id, step: step)
    }

    private static func newest(_ list: [Conversation]) -> [Conversation] {
        list.sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }
}

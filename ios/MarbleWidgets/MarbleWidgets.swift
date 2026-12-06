import ActivityKit
import SwiftUI
import WidgetKit

// Marble's widgets: the agents on the Home Screen and the Lock Screen, the
// drive's day on the Home Screen, every agent at once as one Live Activity
// on the Lock Screen and in the Dynamic Island, and the followed team's game
// as another. What they draw is in Marble/Glance, shared with the app.

@main
struct MarbleWidgets: WidgetBundle {
    var body: some Widget {
        AgentsWidget()
        DriveWidget()
        AgentsBoardLiveActivity()
        GameLiveActivity()
        // Kept so an activity a build before this one started still draws
        // until the app ends it.
        AgentLiveActivity()
    }
}

// MARK: - The agents, on the Home Screen and the Lock Screen

struct BoardEntry: TimelineEntry {
    let date: Date
    let board: Board
    var signedIn = true
}

/// The agents' board, as the app last wrote it whenever it saw the agents
/// change. When that copy is more than two minutes old the widget asks the
/// drive itself, and when the drive has no board to give (a drive from
/// before boards), it makes one from the agents. It looks again every five
/// minutes while an agent works and every half hour when none does; iOS
/// keeps its own budget around both.
struct AgentsProvider: TimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        BoardEntry(date: .now, board: .fallback(.sample))
    }

    func getSnapshot(in context: Context, completion: @escaping (BoardEntry) -> Void) {
        let saved = BoardStore.read("agents")
        completion(BoardEntry(date: .now, board: context.isPreview || saved == nil ? .fallback(.sample) : saved!))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<BoardEntry>) -> Void) {
        Task {
            var board = BoardStore.read("agents")
            var signedIn = SharedDrive.read() != nil || board != nil
            if Date().timeIntervalSince1970 - (board?.at ?? 0) > 120 {
                if let fresh = await BoardFetch.board("agents") {
                    board = fresh
                    BoardStore.write(fresh)
                } else if let snapshot = await GlanceFetch.agents(previous: GlanceStore.read()) {
                    GlanceStore.write(snapshot)
                    board = .fallback(snapshot)
                    BoardStore.write(board!)
                } else if board == nil, let saved = GlanceStore.read() {
                    board = .fallback(saved)
                    signedIn = saved.signedIn
                }
            }
            let shown = board ?? .fallback(.empty)
            let next = Date().addingTimeInterval(shown.isLive ? 5 * 60 : 30 * 60)
            completion(Timeline(entries: [BoardEntry(date: .now, board: shown, signedIn: signedIn)], policy: .after(next)))
        }
    }
}

struct AgentsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BoardStore.agentsKind, provider: AgentsProvider()) { entry in
            AgentsWidgetView(entry: entry)
                .containerBackground(for: .widget) { Palette.paper }
        }
        .configurationDisplayName("Agents")
        .description("Every agent at once: who needs you, what is under way, what is ready to read.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

struct AgentsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BoardEntry

    var body: some View {
        let board = entry.board
        Group {
            if !entry.signedIn && board.list.isEmpty {
                BoardQuiet(kind: "agents", signedIn: false)
            } else {
                switch family {
                case .systemMedium: BoardWidgetBody(board: board, surface: .medium, date: entry.date)
                case .systemLarge: BoardWidgetBody(board: board, surface: .large, date: entry.date)
                case .accessoryRectangular: BoardRectangularView(board: board)
                case .accessoryCircular: BoardCircularView(board: board)
                case .accessoryInline: BoardInlineView(board: board)
                default: BoardWidgetBody(board: board, surface: .small, date: entry.date)
                }
            }
        }
        .widgetURL(board.link)
    }
}

// MARK: - The drive's day, on the Home Screen

/// The drive's board. The drive designs it for the hour (a model's design
/// when it has one, its rules' until then) and says how long it holds; the
/// timeline steps through the day's hours inside that, so "next" turns to
/// the next thing as each one starts without asking the drive again.
struct DriveProvider: TimelineProvider {
    func placeholder(in context: Context) -> BoardEntry {
        BoardEntry(date: .now, board: Board(kind: "drive", at: Date().timeIntervalSince1970, head: "Your day", small: [], medium: [], large: []))
    }

    func getSnapshot(in context: Context, completion: @escaping (BoardEntry) -> Void) {
        completion(BoardEntry(date: .now, board: BoardStore.read("drive") ?? placeholder(in: context).board))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<BoardEntry>) -> Void) {
        Task {
            var board = BoardStore.read("drive")
            let now = Date()
            // Older than fifteen minutes, or past what it was made for: ask again.
            if board == nil || now.timeIntervalSince1970 - (board?.at ?? 0) > 15 * 60 || now.timeIntervalSince1970 >= (board?.until ?? 0) {
                if let fresh = await BoardFetch.board("drive", wait: 8_000, timeout: 14) {
                    board = fresh
                    BoardStore.write(fresh)
                }
            }
            guard let board else {
                completion(Timeline(entries: [BoardEntry(date: now, board: placeholder(in: context).board, signedIn: SharedDrive.read() != nil)], policy: .after(now.addingTimeInterval(30 * 60))))
                return
            }
            completion(Timeline(entries: Self.entries(board, from: now), policy: .after(Self.refresh(board, from: now))))
        }
    }

    /// An entry now and one as each thing on the calendar starts, up to its `until`.
    static func entries(_ board: Board, from now: Date) -> [BoardEntry] {
        board.timelineDates(from: now).map { BoardEntry(date: $0, board: board) }
    }

    static func refresh(_ board: Board, from now: Date) -> Date {
        let until = board.until.map { Date(timeIntervalSince1970: $0) } ?? now.addingTimeInterval(30 * 60)
        return min(max(until, now.addingTimeInterval(5 * 60)), now.addingTimeInterval(30 * 60))
    }
}

struct DriveWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: BoardStore.driveKind, provider: DriveProvider()) { entry in
            DriveWidgetView(entry: entry)
                .containerBackground(for: .widget) { Palette.paper }
        }
        .configurationDisplayName("Your day")
        .description("What matters now: the next thing on your calendar, what is left to do, the weather, and any agent that needs you.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

struct DriveWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: BoardEntry

    var body: some View {
        let board = entry.board
        Group {
            if !entry.signedIn {
                BoardQuiet(kind: "drive", signedIn: false)
            } else {
                switch family {
                case .systemMedium: BoardWidgetBody(board: board, surface: .medium, date: entry.date)
                case .systemLarge: BoardWidgetBody(board: board, surface: .large, date: entry.date)
                case .accessoryRectangular: DriveRectangularView(board: board, date: entry.date)
                case .accessoryInline: DriveInlineView(board: board)
                default: BoardWidgetBody(board: board, surface: .small, date: entry.date)
                }
            }
        }
        .widgetURL(board.link)
    }
}

// MARK: - Every agent, live

struct AgentsBoardLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AgentsBoardAttributes.self) { context in
            BoardActivityView(board: context.state.board)
                .activityBackgroundTint(Palette.card)
                .activitySystemActionForegroundColor(Palette.ink)
                .widgetURL(context.state.board.link)
        } dynamicIsland: { context in
            let board = context.state.board
            return DynamicIsland {
                // Beside the camera there is room for a mark and a word or two.
                DynamicIslandExpandedRegion(.leading) {
                    BoardIslandLeading(board: board)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    BoardIslandTrailing(board: board)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(BoardRectangularView.counts(board.counts))
                        .font(.caption.weight(.medium))
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    BoardStack(blocks: board.blocks(for: .island), context: BoardContext(board: board, surface: .island, activity: true))
                        .padding(.horizontal, 4)
                }
            } compactLeading: {
                BoardIslandLeading(board: board)
            } compactTrailing: {
                BoardIslandTrailing(board: board)
            } minimal: {
                BoardIslandLeading(board: board)
            }
            .widgetURL(board.link)
            .keylineTint(board.counts.ask > 0 ? Palette.caution : Palette.accentInk)
        }
    }
}

// MARK: - The followed team's game, live

struct GameLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GameActivityAttributes.self) { context in
            GameLockView(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(GameColor.night)
                .activitySystemActionForegroundColor(.white)
                .widgetURL(context.attributes.link)
        } dynamicIsland: { context in
            let attributes = context.attributes
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    GameIslandSide(attributes: attributes, state: state, side: "away", size: 34)
                        .padding(.leading, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    GameIslandSide(attributes: attributes, state: state, side: "home", size: 34)
                        .padding(.trailing, 6)
                }
                DynamicIslandExpandedRegion(.center) {
                    GameStatus(attributes: attributes, state: state)
                        .foregroundStyle(.white)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    GameIslandExpandedBottom(attributes: attributes, state: state)
                        .padding(.horizontal, 6)
                }
            } compactLeading: {
                GameIslandSide(attributes: attributes, state: state, side: "away")
            } compactTrailing: {
                GameIslandSide(attributes: attributes, state: state, side: "home")
            } minimal: {
                GameIslandMinimal(attributes: attributes, state: state)
            }
            .widgetURL(attributes.link)
            .keylineTint(attributes.team(attributes.followedSide)?.tint ?? .white)
        }
    }
}

// MARK: - One agent, live (before the board)

struct AgentLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AgentActivityAttributes.self) { context in
            AgentActivityView(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(Palette.card)
                .activitySystemActionForegroundColor(Palette.ink)
                .widgetURL(context.attributes.link)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        IslandLeading(attributes: context.attributes, state: context.state)
                        GlancePlace(place: context.attributes.place, tint: context.attributes.tintColor)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    ActivityStanding(state: context.state)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(context.attributes.title)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    IslandExpanded(attributes: context.attributes, state: context.state)
                        .padding(.horizontal, 4)
                }
            } compactLeading: {
                IslandLeading(attributes: context.attributes, state: context.state)
            } compactTrailing: {
                IslandTrailing(state: context.state)
            } minimal: {
                IslandLeading(attributes: context.attributes, state: context.state)
            }
            .widgetURL(context.attributes.link)
            .keylineTint(context.attributes.tintColor)
        }
    }
}

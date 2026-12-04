import ActivityKit
import SwiftUI
import WidgetKit

// Marble's widgets: the agents at work on the Home Screen and the Lock
// Screen, and each agent's Live Activity on the Lock Screen and in the
// Dynamic Island. What they draw is in Marble/Glance, shared with the app.

@main
struct MarbleWidgets: WidgetBundle {
    var body: some Widget {
        AgentsWidget()
        AgentLiveActivity()
    }
}

// MARK: - The agents, on the Home Screen and the Lock Screen

struct AgentsEntry: TimelineEntry {
    let date: Date
    let snapshot: AgentsSnapshot
}

/// The app writes the agents for the widget whenever it sees them change.
/// When its copy is more than two minutes old, the widget asks the drive
/// itself. It looks again every five minutes while an agent works and every
/// half hour when none does; iOS keeps its own budget around both.
struct AgentsProvider: TimelineProvider {
    func placeholder(in context: Context) -> AgentsEntry {
        AgentsEntry(date: .now, snapshot: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (AgentsEntry) -> Void) {
        let saved = GlanceStore.read()
        completion(AgentsEntry(date: .now, snapshot: context.isPreview || saved == nil ? .sample : saved!))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AgentsEntry>) -> Void) {
        Task {
            let saved = GlanceStore.read()
            var snapshot = saved ?? .empty
            if Date().timeIntervalSince1970 - snapshot.at > 120, let fresh = await GlanceFetch.agents(previous: saved) {
                snapshot = fresh
                GlanceStore.write(fresh)
            }
            let working = snapshot.agents.contains { $0.isLive }
            let next = Date().addingTimeInterval(working ? 5 * 60 : 30 * 60)
            completion(Timeline(entries: [AgentsEntry(date: .now, snapshot: snapshot)], policy: .after(next)))
        }
    }
}

struct AgentsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: SharedDrive.widgetKind, provider: AgentsProvider()) { entry in
            AgentsWidgetView(entry: entry)
                .containerBackground(for: .widget) { Palette.paper }
        }
        .configurationDisplayName("Agents")
        .description("What your agents are doing, and which one needs you.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

struct AgentsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: AgentsEntry

    var body: some View {
        let agents = entry.snapshot.agents
        let signedIn = entry.snapshot.signedIn || !agents.isEmpty
        Group {
            switch family {
            case .systemMedium: AgentMediumView(agents: agents, signedIn: signedIn)
            case .systemLarge: AgentLargeView(agents: agents, signedIn: signedIn)
            case .accessoryRectangular: AgentRectangularView(agent: agents.first)
            case .accessoryCircular: AgentCircularView(agent: agents.first)
            case .accessoryInline: AgentInlineView(agent: agents.first)
            default: AgentSmallView(agent: agents.first, signedIn: signedIn)
            }
        }
        .widgetURL(agents.first?.link ?? URL(string: "marble://agents")!)
    }
}

// MARK: - One agent, live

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

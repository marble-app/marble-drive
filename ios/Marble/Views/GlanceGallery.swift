import SwiftUI
import WidgetKit

/// The widgets and the Live Activity, drawn in the app at their real sizes
/// from the sample drive's agents (`-MarbleScreen glance`). The Simulator's
/// Home Screen and Lock Screen cannot be photographed from a script, so this
/// is how CI shows what they look like, in both schemes.
struct GlanceGallery: View {
    /// The Home Screen's widgets, or the Lock Screen's and the island
    /// (`-MarbleScreen glance:lock`): one screen's worth each, for a picture.
    var lock = false
    @Environment(DriveSession.self) private var session
    @State private var agents: [AgentGlance] = AgentsSnapshot.sample.agents

    private var first: AgentGlance { agents.first { $0.phase == .working } ?? agents[0] }
    private var asking: AgentGlance? { agents.first { $0.phase == .asking } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if lock { lockScreen } else { homeScreen }
            }
            .padding(Space.page)
        }
        .background(Palette.well.ignoresSafeArea())
        .task {
            // The sample drive's own agents, once its cards have been read.
            await session.refresh()
            for conversation in session.conversations { session.wantGlance(conversation) }
            try? await Task.sleep(for: .milliseconds(900))
            let read = LiveAgents.glances(session)
            if !read.isEmpty { agents = read }
        }
    }

    @ViewBuilder
    private var homeScreen: some View {
                label("Home Screen")
                HStack(spacing: 14) {
                    tile(width: 165, height: 165) { AgentSmallView(agent: first) }
                    tile(width: 165, height: 165) { AgentSmallView(agent: asking) }
                }
                tile(width: 344, height: 165) { AgentMediumView(agents: [first] + agents.filter { $0.id != first.id }) }
                tile(width: 344, height: 360) { AgentLargeView(agents: agents) }
    }

    @ViewBuilder
    private var lockScreen: some View {
                label("Lock Screen")
                AgentActivityView(attributes: first.activityAttributes, state: first.activityState)
                    .frame(width: 360)
                    .background(Palette.card, in: .rect(cornerRadius: 24, style: .continuous))
                if let asking {
                    AgentActivityView(attributes: asking.activityAttributes, state: asking.activityState)
                        .frame(width: 360)
                        .background(Palette.card, in: .rect(cornerRadius: 24, style: .continuous))
                }
                HStack(spacing: 14) {
                    AgentRectangularView(agent: first)
                        .frame(width: 160, height: 72)
                        .padding(8)
                        .background(.black.opacity(0.06), in: .rect(cornerRadius: 14, style: .continuous))
                    AgentCircularView(agent: first)
                        .frame(width: 64, height: 64)
                    AgentCircularView(agent: asking)
                        .frame(width: 64, height: 64)
                }
                AgentInlineView(agent: first).font(.subheadline)

                label("Dynamic Island")
                HStack(spacing: 0) {
                    IslandLeading(attributes: first.activityAttributes, state: first.activityState)
                        .frame(width: 24, height: 24)
                    Spacer()
                    IslandTrailing(state: first.activityState)
                }
                .padding(.horizontal, 14)
                .frame(width: 250, height: 37)
                .background(.black, in: .capsule)
                .environment(\.colorScheme, .dark)
                .frame(maxWidth: .infinity)
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        HStack(spacing: 6) {
                            IslandLeading(attributes: first.activityAttributes, state: first.activityState)
                                .frame(width: 18, height: 18)
                            GlancePlace(place: first.place, tint: first.tintColor)
                        }
                        Spacer()
                        ActivityStanding(state: first.activityState)
                    }
                    Text(first.title).font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity)
                    IslandExpanded(attributes: first.activityAttributes, state: first.activityState)
                }
                .padding(18)
                .frame(width: 370)
                .background(.black, in: .rect(cornerRadius: 44, style: .continuous))
                .environment(\.colorScheme, .dark)
                .frame(maxWidth: .infinity)
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.sectionTitle).foregroundStyle(Palette.ink).padding(.top, Space.s)
    }

    private func tile<Content: View>(width: CGFloat, height: CGFloat, @ViewBuilder content: () -> Content) -> some View {
        content()
            .padding(16)
            .frame(width: width, height: height)
            .background(Palette.paper, in: .rect(cornerRadius: 22, style: .continuous))
            .shadow(color: .black.opacity(0.08), radius: 8, y: 2)
    }
}

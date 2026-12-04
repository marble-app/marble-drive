import ActivityKit
import SwiftUI
import UIKit
import WidgetKit

/// Keeps the widgets and the Lock Screen in step with the agents the app
/// sees.
///
/// Every time the lists change (the drive's feed said something, a card read
/// its newest turn), the agents are written for the widgets, most pressing
/// first, and the widgets are asked to redraw when anything in them changed.
/// Each agent at work gets a Live Activity, three at most: started while the
/// app is open (iOS lets an app start one only then), updated whenever the
/// app hears news, and ended with how the turn ended, left on the Lock
/// Screen for a quarter of an hour. Each activity's push token goes to the
/// drive, which keeps it current with the app closed once it has an APNs
/// key (server/live-activities.js); without one, the activity's clock still
/// runs and its state catches up the next time the app looks.
@MainActor
final class LiveAgents {
    static let shared = LiveAgents()
    /// Settings › Agents at work on the Lock Screen.
    static let enabledKey = "live.activities"
    static let most = 3

    private var pending: Task<Void, Never>?
    private var watched: Set<String> = []

    var enabled: Bool { UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? true }

    /// The lists changed: catch up once for a burst.
    func changed(_ session: DriveSession) {
        pending?.cancel()
        pending = Task { [weak session] in
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled, let session else { return }
            await self.sync(session)
        }
    }

    func sync(_ session: DriveSession) async {
        let agents = Self.glances(session)
        let snapshot = AgentsSnapshot(at: Date().timeIntervalSince1970, signedIn: session.phase == .ready, agents: agents)
        if GlanceStore.write(snapshot) { WidgetCenter.shared.reloadTimelines(ofKind: SharedDrive.widgetKind) }
        await activities(agents, client: session.client)
    }

    /// Signed out: the widgets forget the drive and the Lock Screen is cleared.
    func signedOut() {
        GlanceStore.write(.empty)
        WidgetCenter.shared.reloadAllTimelines()
        SharedDrive.clear()
        Task {
            for activity in Activity<AgentActivityAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    // MARK: what the widgets show

    /// The conversations as the widgets draw them, most pressing first.
    static func glances(_ session: DriveSession) -> [AgentGlance] {
        let asks = Dictionary(grouping: session.asks, by: \.conversation)
        let list = session.conversations.map { c -> AgentGlance in
            let card = session.glances[c.id]
            let path = card?.place ?? c.target
            let place = path.flatMap { DriveColors.system.contains($0) ? nil : $0 }
            let tint = UIColor(DriveColors.accent(for: place))
            let question = asks[c.id]?.first.map { $0.questions.first?.text ?? $0.summary }
            let phase: AgentGlance.Phase
            if question != nil || c.state == .asking {
                phase = .asking
            } else {
                switch c.state {
                case .working: phase = .working
                case .failed: phase = .failed
                case .unread: phase = .unread
                default: phase = c.status == "cancelled" || c.status == "interrupted" ? .stopped : .idle
                }
            }
            let live = phase == .working || phase == .asking
            return AgentGlance(
                id: c.id,
                title: c.displayTitle,
                place: GlanceFetch.place(place),
                tint: tint.hexValue(),
                tintDark: tint.hexValue(dark: true),
                phase: phase,
                now: c.activity ?? c.lastStep,
                question: question,
                startedAt: live ? (c.turnStartedAt ?? card?.startedAt)?.timeIntervalSince1970 : nil,
                updatedAt: c.updatedAt?.timeIntervalSince1970,
                turn: card?.turn ?? c.glanceTurn,
                drawing: card?.drawn ?? c.glance
            )
        }
        return Array(AgentsSnapshot.ranked(list).prefix(8))
    }

    // MARK: the Lock Screen

    private func activities(_ agents: [AgentGlance], client: DriveClient?) async {
        let allowed = enabled && ActivityAuthorizationInfo().areActivitiesEnabled && client != nil && client?.isDemo == false
        let live = allowed ? Array(agents.filter(\.isLive).prefix(Self.most)) : []
        let current = Activity<AgentActivityAttributes>.activities.filter { $0.activityState == .active || $0.activityState == .stale }

        for agent in live {
            let state = agent.activityState
            if let activity = current.first(where: { $0.attributes.conversation == agent.id }) {
                watch(activity, client: client)
                if activity.content.state != state {
                    await activity.update(ActivityContent(state: state, staleDate: Date().addingTimeInterval(15 * 60)))
                }
            } else if UIApplication.shared.applicationState == .active {
                start(agent, client: client)
            }
        }

        for activity in current where !live.contains(where: { $0.id == activity.attributes.conversation }) {
            var state = activity.content.state
            if let last = agents.first(where: { $0.id == activity.attributes.conversation }) {
                state = last.activityState
                if last.isLive { state.state = "stopped" }
                state.glance = last.drawing ?? activity.content.state.glance
            } else {
                state.state = "done"
            }
            state.question = nil
            // Turned off in Settings: gone at once. A turn that ended stays a while.
            let policy: ActivityUIDismissalPolicy = allowed ? .after(Date().addingTimeInterval(15 * 60)) : .immediate
            await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: policy)
        }
    }

    private func start(_ agent: AgentGlance, client: DriveClient?) {
        let content = ActivityContent(state: agent.activityState, staleDate: Date().addingTimeInterval(15 * 60))
        do {
            // A token, so the drive can keep it current with the app closed.
            let activity = try Activity.request(attributes: agent.activityAttributes, content: content, pushType: .token)
            watch(activity, client: client)
        } catch {
            // An app signed without push (a free Apple ID) still gets one,
            // kept current while it runs.
            _ = try? Activity.request(attributes: agent.activityAttributes, content: content, pushType: nil)
        }
    }

    /// Hands the activity's token to the drive, now and whenever Apple changes it.
    private func watch(_ activity: Activity<AgentActivityAttributes>, client: DriveClient?) {
        guard !watched.contains(activity.id), let client else { return }
        watched.insert(activity.id)
        let conversation = activity.attributes.conversation
        let turn = activity.content.state.turn
        Task {
            #if DEBUG
            let sandbox = true
            #else
            let sandbox = false
            #endif
            for await token in activity.pushTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                try? await client.registerLiveActivity(token: hex, conversation: conversation, turn: turn, sandbox: sandbox)
            }
        }
    }
}

import ActivityKit
import SwiftUI
import UIKit
import WidgetKit

/// Keeps the widgets and the Lock Screen in step with the agents the app
/// sees.
///
/// Every time the lists change (the drive's feed said something, a card read
/// its newest turn), the app asks the drive for the agents' board (Board.swift;
/// the drive composes it, and a model designs it when the work changes
/// shape) and writes it for the widgets, with each agent's folder colour,
/// redrawing them when anything in it changed. A drive that composes no
/// boards gets one made here from the same agents.
///
/// All the agents share one Live Activity: started while the app is open (or
/// by the drive's push, once it has an APNs key and the phone's start token),
/// updated whenever the board changes, and, once nothing works or waits on
/// you, left on the Lock Screen with what finished for a quarter of an hour.
/// Its push token goes to the drive, which keeps it current with the app
/// closed (server/glance-keeper.js); without an APNs key the activity's
/// clocks still run and its state catches up the next time the app looks.
@MainActor
final class LiveAgents {
    static let shared = LiveAgents()
    /// Settings › Agents at work on the Lock Screen.
    static let enabledKey = "live.activities"
    /// How long finished work stays on the Lock Screen.
    static let linger: TimeInterval = 15 * 60

    private var pending: Task<Void, Never>?
    private var watched: Set<String> = []
    private var listening: Task<Void, Never>?
    private var projectsSent: Date?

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
        GlanceStore.write(snapshot)
        BoardStore.writeTints(Self.tints(session))
        let client = session.client
        if let client { listen(client) }

        let board = await board(snapshot, client: client)
        if BoardStore.write(board) { WidgetCenter.shared.reloadTimelines(ofKind: BoardStore.agentsKind) }
        await activity(board, client: client)
        if let client { await sendProjects(session.projects.board, client: client) }
    }

    /// The drive's board, or one made here when the drive has none to give.
    private func board(_ snapshot: AgentsSnapshot, client: DriveClient?) async -> Board {
        guard let client else { return .fallback(snapshot) }
        if let board = try? await client.glanceBoard("agents") { return board }
        return .fallback(snapshot)
    }

    /// Signed out: the widgets forget the drive and the Lock Screen is cleared.
    func signedOut() {
        GlanceStore.write(.empty)
        BoardStore.clear()
        WidgetCenter.shared.reloadAllTimelines()
        SharedDrive.clear()
        listening?.cancel()
        listening = nil
        Task {
            for activity in Activity<AgentsBoardAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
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

    /// Each recent conversation's folder colour, light and dark, for the
    /// board's agents: the drive names them by id and knows no colours.
    static func tints(_ session: DriveSession) -> [String: [UInt32]] {
        let since = Date().addingTimeInterval(-36 * 3600)
        var out: [String: [UInt32]] = [:]
        for c in session.conversations where c.running == true || (c.updatedAt ?? .distantPast) > since {
            let path = session.glances[c.id]?.place ?? c.target
            let place = path.flatMap { DriveColors.system.contains($0) ? nil : $0 }
            let tint = UIColor(DriveColors.accent(for: place))
            out[c.id] = [tint.hexValue(), tint.hexValue(dark: true)]
            if out.count >= 60 { break }
        }
        return out
    }

    // MARK: the Lock Screen

    private func activity(_ board: Board, client: DriveClient?) async {
        // The one-per-agent activities an earlier build started.
        for old in Activity<AgentActivityAttributes>.activities {
            await old.end(nil, dismissalPolicy: .immediate)
        }
        let allowed = enabled && ActivityAuthorizationInfo().areActivitiesEnabled && client != nil && client?.isDemo == false
        let current = Activity<AgentsBoardAttributes>.activities.filter { $0.activityState == .active || $0.activityState == .stale }
        // One for every agent: any second one goes.
        for extra in current.dropFirst() {
            await extra.end(nil, dismissalPolicy: .immediate)
        }
        guard allowed else {
            for activity in current { await activity.end(nil, dismissalPolicy: .immediate) }
            return
        }
        let content = ActivityContent(state: board.activityState, staleDate: Date().addingTimeInterval(Self.linger))
        if let activity = current.first {
            watch(activity, client: client)
            if board.isLive {
                if activity.content.state != board.activityState { await activity.update(content) }
            } else {
                // Nothing works or waits: what finished stays a while, then goes.
                await activity.end(ActivityContent(state: board.activityState, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(Self.linger)))
            }
        } else if board.isLive, UIApplication.shared.applicationState == .active {
            start(content: content, client: client)
        }
    }

    private func start(content: ActivityContent<AgentsBoardAttributes.ContentState>, client: DriveClient?) {
        let attributes = AgentsBoardAttributes(drive: "Marble")
        do {
            // A token, so the drive can keep it current with the app closed.
            let activity = try Activity.request(attributes: attributes, content: content, pushType: .token)
            watch(activity, client: client)
        } catch {
            // An app signed without push (a free Apple ID) still gets one,
            // kept current while it runs.
            _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
        }
    }

    private nonisolated static var sandbox: Bool {
        #if DEBUG
        return true
        #else
        return false
        #endif
    }

    /// Hands the activity's token to the drive, now and whenever Apple changes it.
    private func watch(_ activity: Activity<AgentsBoardAttributes>, client: DriveClient?) {
        guard !watched.contains(activity.id), let client else { return }
        watched.insert(activity.id)
        Task {
            for await token in activity.pushTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                try? await client.registerBoardActivity(token: hex, start: false, sandbox: Self.sandbox)
            }
        }
    }

    /// Once per sign-in: the token that lets the drive start the board's
    /// activity by push, and every activity the system starts that way, so
    /// its own token reaches the drive too.
    private func listen(_ client: DriveClient) {
        guard listening == nil, !client.isDemo else { return }
        Task {
            for await token in Activity<AgentsBoardAttributes>.pushToStartTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                try? await client.registerBoardActivity(token: hex, start: true, sandbox: Self.sandbox)
            }
        }
        listening = Task { [weak self] in
            for await activity in Activity<AgentsBoardAttributes>.activityUpdates {
                self?.watch(activity, client: client)
            }
        }
    }

    // MARK: the drive's board

    /// The projects the Projects tab last compiled, for the drive's board,
    /// whenever a new compile is in.
    private func sendProjects(_ board: ProjectsBoard?, client: DriveClient) async {
        guard let board, !client.isDemo, board.compiledAt != projectsSent else { return }
        projectsSent = board.compiledAt
        let items = board.projects.prefix(12).map { p -> [String: JSONValue] in
            var item: [String: JSONValue] = ["t": .string(p.name), "state": .string(p.state.rawValue)]
            if let f = p.progress { item["f"] = .number(f) }
            if let next = p.next { item["next"] = .string(next) }
            return item
        }
        try? await client.sendProjects(Array(items))
        WidgetCenter.shared.reloadTimelines(ofKind: BoardStore.driveKind)
    }
}

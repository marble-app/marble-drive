import ActivityKit
import Foundation

/// Every agent at once, as one Live Activity: on the Lock Screen and in the
/// Dynamic Island while any agent works or waits on the person, and for a
/// while after the last one finishes.
///
/// Its state is the agents' board as the drive composes it (Board.swift),
/// trimmed to what the Lock Screen and the island draw. The drive pushes it
/// key for key (server/glance-keeper.js, live-activities.js `updateBoard`),
/// and can start it by push (`startBoard`, attributes-type
/// "AgentsBoardAttributes"), so the type's name and its one attribute are
/// part of what the two agree on.
struct AgentsBoardAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var board: Board
    }

    /// The drive's name, for the system's own words about the activity.
    var drive: String
}

extension Board {
    var activityState: AgentsBoardAttributes.ContentState { .init(board: forLock) }
}

import ActivityKit
import AppIntents
import Foundation

/// An agent at work, as a Live Activity: on the Lock Screen and in the
/// Dynamic Island while its turn runs, and for a while after it ends.
///
/// The state is what the drive pushes once it has an APNs key
/// (server/live-activities.js `contentState`), key for key, so the app and
/// the drive can each move the same activity. Times are Unix seconds.
struct AgentActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// working, asking, done, failed or stopped.
        var state: String
        /// The chat's own line: what the agent is doing now.
        var now: String?
        var startedAt: Double?
        /// The newest drawing's glance.
        var glance: GlanceDrawing?
        var question: String?
        /// The running turn, which Stop stops.
        var turn: String?
    }

    var conversation: String
    var title: String
    var place: String?
    var tint: UInt32?
    var tintDark: UInt32?
}

extension AgentActivityAttributes.ContentState {
    var phase: AgentGlance.Phase {
        switch state {
        case "asking": return .asking
        case "done": return .done
        case "failed": return .failed
        case "stopped": return .stopped
        default: return .working
        }
    }

    var started: Date? { startedAt.map { Date(timeIntervalSince1970: $0) } }
    var isLive: Bool { state == "working" || state == "asking" }
}

extension AgentGlance {
    /// The glance as a Live Activity's state.
    var activityState: AgentActivityAttributes.ContentState {
        let state: String
        switch phase {
        case .asking: state = "asking"
        case .working: state = "working"
        case .failed: state = "failed"
        case .stopped: state = "stopped"
        default: state = "done"
        }
        return .init(state: state, now: now, startedAt: startedAt, glance: drawing, question: question, turn: turn)
    }

    var activityAttributes: AgentActivityAttributes {
        AgentActivityAttributes(conversation: id, title: title, place: place, tint: tint, tintDark: tintDark)
    }
}

/// How the extension and the intents reach the drive. The widgets read the
/// shared keychain copy; the app sets this at launch to its own sign-in, so an
/// intent that runs in the app works whether or not the copy could be made.
enum DriveAccess {
    nonisolated(unsafe) static var credentials: () -> (origin: URL, secret: String)? = { SharedDrive.read() }

    static func post(_ path: String, json: [String: Any] = [:]) async throws {
        guard let drive = credentials() else { throw URLError(.userAuthenticationRequired) }
        var request = URLRequest(url: URL(string: path, relativeTo: drive.origin)!.absoluteURL)
        request.httpMethod = "POST"
        request.setValue("Bearer \(drive.secret)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: json)
        let (_, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw URLError(.badServerResponse) }
    }
}

/// Stop, on the Lock Screen and in the Dynamic Island: the same as the
/// composer's stop button, without opening the app.
struct StopAgentIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Stop the agent"
    static var description = IntentDescription("Stops what the agent is doing now.")
    static var isDiscoverable = false

    @Parameter(title: "Turn")
    var turn: String

    init() {}

    init(turn: String) {
        self.turn = turn
    }

    func perform() async throws -> some IntentResult {
        try await DriveAccess.post("/agent/turns/\(turn)/cancel")
        return .result()
    }
}

import Foundation
import OSLog
import WebKit

let log = Logger(subsystem: "app.marbledrive.Marble", category: "app")

/// Everything the app asks of a drive. The live client talks to a Marble
/// host; the demo client answers from the app's own bundle, so the app can be
/// shown and photographed with no drive at all.
@MainActor
protocol DriveClient: AnyObject {
    var origin: URL { get }
    var isDemo: Bool { get }

    func signIn() async throws
    func prepareWebSession() async
    func pageURL(_ path: String) -> URL
    func configure(_ configuration: WKWebViewConfiguration)

    func tree(folder: String) async throws -> DriveItem
    func documents() async throws -> [DriveItem]

    func conversations() async throws -> [Conversation]
    func transcript(_ id: String) async throws -> Transcript
    func asks() async throws -> [Ask]
    func startConversation(prompt: String, target: String?, picks: AgentPicks) async throws -> String
    /// A new, empty conversation on the drive's own agent.
    func createConversation() async throws -> String
    /// A message in a conversation. `brief` rides in the prompt the agent
    /// reads but never shows in the chat (the host caps it at 4,000
    /// characters). Returns the turn it started, when the drive says.
    @discardableResult
    func send(_ prompt: String, in conversation: String, target: String?, brief: String?) async throws -> String?
    /// Change a conversation: its model, effort or account, or mark it read.
    func patch(conversation: String, _ fields: [String: JSONValue]) async throws
    /// A conversation's newest turn only, for its card.
    func lastTurn(_ id: String) async throws -> Transcript
    /// The agents this drive runs, what it starts them on, and the Claude logins.
    func providers() async throws -> [AgentProvider]
    func agentSettings() async throws -> AgentSettings
    func accounts() async throws -> [ClaudeAccount]
    /// An image kept for an agent to read, and the bytes of one kept already.
    func upload(image: Data, type: String, name: String) async throws -> UploadedImage
    func imageData(_ url: String) async throws -> Data
    /// Where the drive is on its computer, so a file an agent edits can be named in it.
    func workspace() async throws -> String?
    /// The folder the person's work is in, when it has one of its own.
    func workFolder() async throws -> String?
    /// The colours the Drive page gives its folders.
    func driveTints() async throws -> [String: String]
    func answer(_ ask: Ask, response: JSONValue) async throws
    func cancel(turn: String) async throws
    func archive(_ conversation: String) async throws

    /// Server-sent events at a path, one at a time, until cancelled.
    func events(_ pathAndQuery: String) -> AsyncThrowingStream<ServerEvent, Error>

    /// The day's page, read for Today.
    func day() async throws -> DayAnswer
    /// Tick or untick one of the day's rows: the same edit its check makes on the page.
    func tick(dayRow id: String, done: Bool) async throws
    /// What the drive has told this phone since `since` (epoch ms).
    func notices(since: Double) async throws -> NoticeList
    /// Where to push to this phone, and what it wants to hear.
    func registerDevice(token: String, sandbox: Bool, kinds: [String: Bool], name: String) async throws -> DeviceAnswer
    func unregisterDevice(token: String) async throws
    /// A Live Activity started for a conversation, and the token Apple gave it.
    func registerLiveActivity(token: String, conversation: String, turn: String?, sandbox: Bool) async throws
    /// The phone's boards (server/glance-keeper.js): "agents" or "drive".
    func glanceBoard(_ kind: String) async throws -> Board
    /// The agents' Live Activity's push token, or (`start`) the token that lets the drive start one.
    func registerBoardActivity(token: String, start: Bool, sandbox: Bool) async throws
    /// The projects the Projects tab compiled, for the drive's board.
    func sendProjects(_ items: [[String: JSONValue]]) async throws
    /// The team the drive follows and its game (server/game-watch.js).
    func game() async throws -> GameAnswer
    /// Follow a team's games, or none (`nil`).
    func follow(team: String?) async throws
    /// A game's Live Activity's push token, or (`start`) the token that lets the drive start one.
    func registerGameActivity(token: String, event: String?, start: Bool, sandbox: Bool) async throws
}

extension DriveClient {
    func send(_ prompt: String, in conversation: String, target: String?) async throws {
        try await send(prompt, in: conversation, target: target, brief: nil)
    }
}

/// What a new conversation runs on. Anything nil is the drive's own choice.
struct AgentPicks: Equatable {
    var provider: String?
    var model: String?
    var effort: String?
    var account: String?
}

struct ServerEvent: Sendable {
    var id: String?
    var event: String
    var data: String
}

enum DriveError: LocalizedError {
    case wrongSecret
    case closed
    case needsPasskey
    case unreachable(String)
    case status(Int, String)

    var errorDescription: String? {
        switch self {
        case .wrongSecret: return "That passphrase doesn’t open this drive."
        case .closed: return "This drive is closed. Open it on the computer that runs it."
        case .needsPasskey: return "Away from its computer, this drive opens with a passkey. Use Sign in with a passkey."
        case .unreachable(let why): return "Can’t reach the drive. \(why)"
        case .status(let code, let message): return message.isEmpty ? "The drive answered \(code)." : message
        }
    }
}

extension String {
    /// A drive path as it goes in a URL: each segment encoded, slashes kept.
    var drivePathEncoded: String {
        split(separator: "/", omittingEmptySubsequences: false)
            .map { String($0).addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/?#"))) ?? String($0) }
            .joined(separator: "/")
    }
}

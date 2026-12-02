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
    func startConversation(prompt: String, target: String?) async throws -> String
    func send(_ prompt: String, in conversation: String, target: String?) async throws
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
}

struct ServerEvent: Sendable {
    var id: String?
    var event: String
    var data: String
}

enum DriveError: LocalizedError {
    case wrongSecret
    case closed
    case unreachable(String)
    case status(Int, String)

    var errorDescription: String? {
        switch self {
        case .wrongSecret: return "That passphrase doesn’t open this drive."
        case .closed: return "This drive is closed. Open it on the computer that runs it."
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

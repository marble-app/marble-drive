import Foundation
import Observation

/// The Projects tab's board, and the compile that makes it.
///
/// A compile is one turn in a conversation this phone keeps for it on the
/// drive. The visible message is short and the instructions ride in its brief
/// (ProjectsBrief). The agent's reply is read into a board, kept on disk per
/// drive, and shown at once on the next visit. The conversation stays the same
/// across compiles, so the agent sees the pictures it drew before and draws a
/// new one.
@MainActor
@Observable
final class ProjectsCompiler {
    enum Phase: Equatable {
        case idle
        case compiling(since: Date)
        case failed(String)
    }

    /// How a turn ended, read off its events.
    enum TurnOutcome: Equatable {
        case reply(String)
        case failed(String)
    }

    /// Older than this, the board is compiled again when the tab appears.
    static let staleAfter: TimeInterval = 6 * 3600
    static let ended: Set<String> = ["turn.completed", "turn.failed", "turn.error", "turn.cancelled", "turn.interrupted", "turn.removed"]

    let drive: String
    var board: ProjectsBoard?
    var phase: Phase = .idle
    private(set) var conversationId: String?

    @ObservationIgnored var pollEvery: Duration = .seconds(3)
    /// How long a compile is watched before the phone stops waiting. The
    /// turn goes on on the drive, and the next visit picks it up.
    @ObservationIgnored var giveUpAfter: TimeInterval = 600
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let defaults: UserDefaults

    init(drive: String, folder: URL? = nil, defaults: UserDefaults = .standard) {
        self.drive = drive
        self.defaults = defaults
        let base = folder ?? (FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory).appendingPathComponent("Projects")
        let name = drive.replacingOccurrences(of: "[^A-Za-z0-9]+", with: "_", options: .regularExpression)
        file = base.appendingPathComponent((name.isEmpty ? "drive" : name) + ".json")
        conversationId = defaults.string(forKey: Self.key(drive))
        if let data = try? Data(contentsOf: file) {
            board = try? JSONDecoder().decode(ProjectsBoard.self, from: data)
        }
    }

    var isCompiling: Bool {
        if case .compiling = phase { return true }
        return false
    }

    func needsCompile(now: Date = Date()) -> Bool {
        guard !isCompiling else { return false }
        guard let board else { return true }
        return now.timeIntervalSince(board.compiledAt) > Self.staleAfter
    }

    // MARK: compiling

    func compile(with client: DriveClient) async {
        guard !isCompiling else { return }
        let started = Date()
        phase = .compiling(since: started)
        do {
            var id = try await conversation(with: client)
            var turn: String?
            do {
                turn = try await client.send(ProjectsBrief.prompt, in: id, target: nil, brief: ProjectsBrief.text)
            } catch DriveError.status(404, _) {
                // The kept conversation is gone from the drive: start another.
                forgetConversation()
                id = try await conversation(with: client)
                turn = try await client.send(ProjectsBrief.prompt, in: id, target: nil, brief: ProjectsBrief.text)
            }
            await watch(turn: turn, in: id, after: started, with: client)
        } catch {
            phase = .failed("Couldn’t ask the drive. \(error.localizedDescription)")
        }
    }

    /// The app was closed while a compile ran: watch it again.
    func resume(_ running: Conversation?, with client: DriveClient) async {
        guard !isCompiling, let running, running.id == conversationId, running.running == true else { return }
        let since = running.turnStartedAt ?? Date()
        phase = .compiling(since: since)
        await watch(turn: nil, in: running.id, after: since.addingTimeInterval(-60), with: client)
    }

    private func watch(turn: String?, in id: String, after: Date, with client: DriveClient) async {
        let watching = Date()
        while !Task.isCancelled {
            if Date().timeIntervalSince(watching) > giveUpAfter {
                phase = .failed("Still compiling after ten minutes. It goes on on your drive; look again later.")
                return
            }
            try? await Task.sleep(for: pollEvery)
            guard let last = try? await client.lastTurn(id) else { continue }
            switch Self.outcome(of: last, turn: turn, after: turn == nil ? after : nil) {
            case nil:
                continue
            case .failed(let why):
                phase = .failed("The compile didn’t finish. \(why)")
                return
            case .reply(let text):
                if let board = ProjectsBoard.parse(text, at: Date(), conversation: id) {
                    self.board = board
                    save()
                    phase = .idle
                } else {
                    phase = .failed("The agent answered, but not as a board.")
                }
                return
            }
        }
        if isCompiling { phase = .idle }
    }

    /// How a turn ended: its reply (every text it wrote), or why it stopped;
    /// nil while it is still going. With no turn named, the newest turn
    /// (started after `after`, when given).
    static func outcome(of transcript: Transcript, turn: String?, after: Date? = nil) -> TurnOutcome? {
        var named = turn
        if named == nil {
            let since = (after?.timeIntervalSince1970 ?? 0) * 1000
            named = transcript.events.last { event in
                event.turn != nil && (after == nil || time(of: event) >= since)
            }?.turn
        }
        guard let named else { return nil }
        let events = transcript.events.filter { $0.turn == named }
        guard let end = events.last(where: { ended.contains($0.type) }) else { return nil }
        if end.type == "turn.completed" {
            return .reply(events.filter { $0.type == "text" }.compactMap(\.text).joined(separator: "\n\n"))
        }
        let why = end.body["error"]?.string ?? end.body["message"]?.string
        return .failed(why ?? (end.type == "turn.cancelled" ? "It was stopped." : "It ended early."))
    }

    private static func time(of event: TranscriptEvent) -> Double {
        if case .number(let ms)? = event.body["t"] { return ms }
        return 0
    }

    // MARK: the conversation, and the board on disk

    private static func key(_ drive: String) -> String { "projects.conversation.\(drive)" }

    /// Every conversation a compile has run in, on any drive: their notices
    /// are not news.
    static var knownConversations: Set<String> {
        Set(UserDefaults.standard.stringArray(forKey: "projects.conversations") ?? [])
    }

    private func conversation(with client: DriveClient) async throws -> String {
        if let conversationId { return conversationId }
        let id = try await client.createConversation()
        try? await client.patch(conversation: id, ["title": .string("Projects")])
        conversationId = id
        defaults.set(id, forKey: Self.key(drive))
        UserDefaults.standard.set(Array(Self.knownConversations.union([id])), forKey: "projects.conversations")
        return id
    }

    private func forgetConversation() {
        conversationId = nil
        defaults.removeObject(forKey: Self.key(drive))
    }

    private func save() {
        guard let board else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(board).write(to: file, options: .atomic)
        } catch {
            log.error("projects: the board was not kept: \(error.localizedDescription, privacy: .public)")
        }
    }
}

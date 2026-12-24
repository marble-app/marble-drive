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
    /// After a compile is sent, the tab appearing sends no other for this
    /// long, whatever came of it; a pull or the button always compiles.
    static let retryAfter: TimeInterval = 30 * 60
    /// A mark no board has had a word about for this long is let go.
    static let marksKeptFor: TimeInterval = 30 * 24 * 3600
    static let ended: Set<String> = ["turn.completed", "turn.failed", "turn.error", "turn.cancelled", "turn.interrupted", "turn.removed"]

    let drive: String
    var board: ProjectsBoard?
    /// What the owner did to the board's items on this phone, by
    /// ItemMark.key: laid over every board, and told to the next compile.
    var marks: [String: ItemMark] = [:]
    var phase: Phase = .idle
    private(set) var conversationId: String?
    /// When this phone last sent a compile to this drive.
    private(set) var lastAttemptAt: Date?

    @ObservationIgnored var pollEvery: Duration = .seconds(3)
    /// How long a compile is watched before the phone stops waiting. The
    /// turn goes on on the drive, and the next visit picks it up.
    @ObservationIgnored var giveUpAfter: TimeInterval = 600
    @ObservationIgnored private let file: URL
    @ObservationIgnored private let marksFile: URL
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var refreshing = false

    init(drive: String, folder: URL? = nil, defaults: UserDefaults = .standard) {
        self.drive = drive
        self.defaults = defaults
        let base = folder ?? (FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory).appendingPathComponent("Projects")
        let name = drive.replacingOccurrences(of: "[^A-Za-z0-9]+", with: "_", options: .regularExpression)
        file = base.appendingPathComponent((name.isEmpty ? "drive" : name) + ".json")
        marksFile = base.appendingPathComponent((name.isEmpty ? "drive" : name) + ".marks.json")
        conversationId = defaults.string(forKey: Self.key(drive))
        lastAttemptAt = defaults.object(forKey: Self.attemptKey(drive)) as? Date
        if let data = try? Data(contentsOf: file) {
            board = try? JSONDecoder().decode(ProjectsBoard.self, from: data)
        }
        if let data = try? Data(contentsOf: marksFile), let kept = try? JSONDecoder().decode([String: ItemMark].self, from: data) {
            marks = kept.filter { Date().timeIntervalSince($0.value.at) < Self.marksKeptFor }
        }
    }

    var isCompiling: Bool {
        if case .compiling = phase { return true }
        return false
    }

    func needsCompile(now: Date = Date()) -> Bool {
        guard !isCompiling else { return false }
        if let tried = lastAttemptAt, now.timeIntervalSince(tried) < Self.retryAfter { return false }
        guard let board else { return true }
        return now.timeIntervalSince(board.compiledAt) > Self.staleAfter
    }

    // MARK: compiling

    /// What the tab does when it appears: catch up with the drive, then
    /// compile if the board is stale.
    func refresh(with client: DriveClient) async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        await catchUp(with: client)
        if needsCompile() { await compile(with: client) }
    }

    /// What the last compile did while no one watched (the app was closed,
    /// suspended, or gave up waiting): a turn still going is watched again,
    /// and one that ended since the board was made is read.
    func catchUp(with client: DriveClient) async {
        guard !isCompiling, let id = conversationId else { return }
        guard let last = try? await client.lastTurn(id), !isCompiling,
              let named = Self.newestTurn(in: last, after: nil), named != board?.turn else { return }
        let events = last.events.filter { $0.turn == named }
        guard let end = events.last(where: { Self.ended.contains($0.type) }) else {
            let started = events.first.flatMap(Self.date(of:)) ?? Date()
            phase = .compiling(since: started)
            await watch(turn: named, in: id, after: started, with: client)
            return
        }
        let endedAt = Self.date(of: end) ?? Date()
        // A board kept before boards knew their turn: only a later turn is news.
        if let board, board.turn == nil, endedAt <= board.compiledAt { return }
        guard let outcome = Self.outcome(of: last, turn: named) else { return }
        // The owner can write in this conversation too ("redraw it with
        // icons"): a board in the answer is taken, and anything else is
        // no news, not a failed compile.
        let asked = events.first { $0.type == "user" }?.text?.trimmingCharacters(in: .whitespacesAndNewlines)
        settle(outcome, turn: named, in: id, at: endedAt, quiet: asked != nil && asked != ProjectsBrief.prompt)
    }

    func compile(with client: DriveClient) async {
        guard !isCompiling else { return }
        let started = Date()
        phase = .compiling(since: started)
        lastAttemptAt = started
        defaults.set(started, forKey: Self.attemptKey(drive))
        do {
            var id = try await conversation(with: client)
            var turn: String?
            do {
                turn = try await client.send(ProjectsBrief.prompt, in: id, target: nil, brief: ProjectsBrief.withMarks(marks))
            } catch DriveError.status(404, _) {
                // The kept conversation is gone from the drive: start another.
                forgetConversation()
                id = try await conversation(with: client)
                turn = try await client.send(ProjectsBrief.prompt, in: id, target: nil, brief: ProjectsBrief.withMarks(marks))
            }
            await watch(turn: turn, in: id, after: started, with: client)
        } catch {
            phase = .failed("Couldn’t ask the drive. \(error.localizedDescription)")
        }
    }

    /// Polls a turn to its end. Time is counted in polls, so a phone
    /// asleep in a pocket does not use up the ten minutes, and the last
    /// look always comes before giving up.
    private func watch(turn: String?, in id: String, after: Date, with client: DriveClient) async {
        let step = Double(pollEvery.components.seconds) + Double(pollEvery.components.attoseconds) / 1e18
        var watched: TimeInterval = 0
        var named = turn
        while !Task.isCancelled {
            try? await Task.sleep(for: pollEvery)
            watched += step
            if let last = try? await client.lastTurn(id) {
                named = named ?? Self.newestTurn(in: last, after: after)
                if let named, let outcome = Self.outcome(of: last, turn: named) {
                    settle(outcome, turn: named, in: id, at: Date())
                    return
                }
            }
            if watched > giveUpAfter {
                phase = .failed("Still compiling after ten minutes. It goes on on your drive; look again later.")
                return
            }
        }
        if isCompiling { phase = .idle }
    }

    private func settle(_ outcome: TurnOutcome, turn: String, in id: String, at: Date, quiet: Bool = false) {
        switch outcome {
        case .failed(let why):
            phase = quiet ? .idle : .failed("The compile didn’t finish. \(why)")
        case .reply(let text):
            if var made = ProjectsBoard.parse(text, at: at, conversation: id) {
                made.turn = turn
                board = made
                save()
                keepMarks(for: made)
                phase = .idle
            } else if quiet {
                // Remember the turn was read, so it is not read again.
                board?.turn = turn
                save()
                phase = .idle
            } else {
                phase = .failed("The agent answered, but not as a board.")
            }
        }
    }

    // MARK: what the owner does to items

    /// A project as the owner left it on this phone.
    func shown(_ project: Project) -> Project { project.marked(marks) }

    /// Tick an item done, or untick it. `was` is the status the board gave it.
    func tick(_ title: String, in project: String, done: Bool, was: ItemStatus) {
        mark(project, title) { mark in
            if done { mark.status = .done }
            else if was == .done { mark.status = .todo }
            else { mark.status = mark.chat != nil ? .doing : nil }
        }
    }

    /// Take an item off the board, or put it back.
    func remove(_ title: String, in project: String, _ removed: Bool = true) {
        mark(project, title) { $0.removed = removed }
    }

    /// Take every item the owner sees as done off the board.
    func clearDone(in project: Project) {
        for item in project.items where item.status == .done {
            mark(project.name, item.title) { $0.removed = true }
        }
    }

    /// An agent was started on an item from the phone: it is under way, and
    /// it leads to that conversation.
    func started(_ conversation: String, on title: String, in project: String) {
        mark(project, title) { mark in
            mark.chat = conversation
            if mark.status != .done { mark.status = .doing }
        }
    }

    private func mark(_ project: String, _ title: String, _ change: (inout ItemMark) -> Void) {
        let key = ItemMark.key(project, title)
        var mark = marks[key] ?? ItemMark(at: Date())
        change(&mark)
        mark.at = Date()
        marks[key] = mark.isEmpty ? nil : mark
        saveMarks()
    }

    /// A new board has heard about every mark: those for items it no longer
    /// lists have done their work, and go.
    private func keepMarks(for board: ProjectsBoard) {
        let listed = Set(board.projects.flatMap { project in project.items.map { ItemMark.key(project.name, $0.title) } })
        let kept = marks.filter { listed.contains($0.key) }
        guard kept.count != marks.count else { return }
        marks = kept
        saveMarks()
    }

    /// How a turn ended: its reply (every text it wrote), or why it stopped;
    /// nil while it is still going. With no turn named, the newest turn
    /// (started after `after`, when given).
    static func outcome(of transcript: Transcript, turn: String?, after: Date? = nil) -> TurnOutcome? {
        guard let named = turn ?? newestTurn(in: transcript, after: after) else { return nil }
        let events = transcript.events.filter { $0.turn == named }
        guard let end = events.last(where: { ended.contains($0.type) }) else { return nil }
        if end.type == "turn.completed" {
            return .reply(events.filter { $0.type == "text" }.compactMap(\.text).joined(separator: "\n\n"))
        }
        let why = end.body["error"]?.string ?? end.body["message"]?.string
        return .failed(why ?? (end.type == "turn.cancelled" ? "It was stopped." : "It ended early."))
    }

    /// The newest turn in a transcript (started after `after`, when given).
    static func newestTurn(in transcript: Transcript, after: Date?) -> String? {
        let since = (after?.timeIntervalSince1970 ?? 0) * 1000
        return transcript.events.last { event in
            event.turn != nil && (after == nil || time(of: event) >= since)
        }?.turn
    }

    private static func time(of event: TranscriptEvent) -> Double {
        if case .number(let ms)? = event.body["t"] { return ms }
        return 0
    }

    private static func date(of event: TranscriptEvent) -> Date? {
        let ms = time(of: event)
        return ms > 0 ? Date(timeIntervalSince1970: ms / 1000) : nil
    }

    // MARK: the conversation, and the board on disk

    private static func key(_ drive: String) -> String { "projects.conversation.\(drive)" }
    private static func attemptKey(_ drive: String) -> String { "projects.attempt.\(drive)" }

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

    private func saveMarks() {
        do {
            try FileManager.default.createDirectory(at: marksFile.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(marks).write(to: marksFile, options: .atomic)
        } catch {
            log.error("projects: the marks were not kept: \(error.localizedDescription, privacy: .public)")
        }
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

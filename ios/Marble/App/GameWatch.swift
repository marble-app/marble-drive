import ActivityKit
import SwiftUI
import UIKit

/// What the drive says about the team it follows (GET /drive/glance/game,
/// server/game-watch.js).
struct GameAnswer: Decodable {
    struct Team: Decodable, Hashable, Identifiable {
        let abbr: String
        let name: String
        var id: String { abbr }
    }

    /// Where the pictures are: the two logos by abbreviation, and every
    /// rostered player's face by ESPN's id.
    struct Assets: Decodable {
        let logos: [String: String]
        let people: [String: String]
    }

    struct Game: Decodable {
        let attributes: GameActivityAttributes
        let state: GameState
        let assets: Assets?
        /// From half an hour before kickoff until an hour and a half after the final.
        let live: Bool
    }

    let follow: String?
    let teams: [Team]
    let game: Game?
    /// Whether the drive can push (it has an APNs key).
    let pushing: Bool?
}

/// Keeps the followed team's game on the Lock Screen.
///
/// While the app is open it asks the drive for the game: every five minutes
/// when none is on, every ten seconds while one is. When a game is on it
/// fetches the pictures the activity draws (both logos first, then every
/// player's face, kept in the app group by `GameArt`), starts the game's Live
/// Activity and gives the drive its push token, so the drive moves it play
/// by play with the app closed (server/game-watch.js). The token that lets
/// the drive start the activity by push goes to the drive too. Without an
/// APNs key on the drive the activity moves only while the app is open.
@MainActor
final class GameWatch {
    static let shared = GameWatch()
    /// Settings › Games on the Lock Screen.
    static let enabledKey = "live.games"

    private var loop: Task<Void, Never>?
    private var watched: Set<String> = []
    private var listening: Task<Void, Never>?
    private var startTokens: Task<Void, Never>?
    private var facesFetched: Set<String> = []
    private(set) var last: GameAnswer?

    var enabled: Bool { UserDefaults.standard.object(forKey: Self.enabledKey) as? Bool ?? true }

    /// The app came to the front, or signed in: look now, and keep looking
    /// while it stays there.
    func wake(_ session: DriveSession) {
        loop?.cancel()
        loop = Task { [weak self, weak session] in
            while !Task.isCancelled {
                guard let self, let session else { return }
                let on = await self.sync(session)
                try? await Task.sleep(for: .seconds(on ? 10 : 300))
            }
        }
    }

    /// The app went to the background: the drive's pushes take over.
    func sleep() {
        loop?.cancel()
        loop = nil
    }

    /// One look: the drive's game, its pictures, and the Lock Screen.
    /// True while a game is on.
    @discardableResult
    func sync(_ session: DriveSession) async -> Bool {
        guard let client = session.client, !client.isDemo else { return false }
        listen(client)
        guard let answer = try? await client.game() else { return false }
        last = answer
        guard answer.follow != nil, let game = answer.game else {
            await endAll()
            return false
        }
        await keepArt(game)
        await activity(game, client: client)
        return game.live && game.state.phase != "post"
    }

    /// Signed out: the game leaves the Lock Screen.
    func signedOut() {
        sleep()
        listening?.cancel()
        listening = nil
        startTokens?.cancel()
        startTokens = nil
        Task { await endAll() }
    }

    // MARK: the pictures

    private func keepArt(_ game: GameAnswer.Game) async {
        guard let assets = game.assets else { return }
        let league = game.attributes.league
        let logos: [(URL, URL)] = assets.logos.compactMap { entry -> (URL, URL)? in
            let (abbr, link) = entry
            guard let file = GameArt.logoFile(league, abbr), let url = URL(string: link),
                  !FileManager.default.fileExists(atPath: file.path) else { return nil }
            return (url, file)
        }
        // The logos before the activity starts, so it opens wearing them.
        if !logos.isEmpty { await Self.fetch(logos, side: 120) }
        let event = game.attributes.event
        guard !facesFetched.contains(event) else { return }
        facesFetched.insert(event)
        let faces: [(URL, URL)] = assets.people.compactMap { entry -> (URL, URL)? in
            let (id, link) = entry
            guard let file = GameArt.faceFile(id), let url = URL(string: link),
                  !FileManager.default.fileExists(atPath: file.path) else { return nil }
            return (url, file)
        }
        guard !faces.isEmpty else { return }
        Task.detached(priority: .utility) { await Self.fetch(faces, side: 96) }
    }

    /// Fetches pictures six at a time and keeps each one small.
    nonisolated static func fetch(_ list: [(URL, URL)], side: CGFloat) async {
        var start = 0
        while start < list.count {
            let batch = Array(list[start..<min(start + 6, list.count)])
            start += 6
            await withTaskGroup(of: Void.self) { group in
                for (url, file) in batch {
                    group.addTask {
                        guard let got = try? await URLSession.shared.data(from: url),
                              (got.1 as? HTTPURLResponse)?.statusCode == 200 else { return }
                        GameArt.keep(got.0, at: file, side: side)
                    }
                }
            }
        }
    }

    // MARK: the Lock Screen

    private func activity(_ game: GameAnswer.Game, client: DriveClient) async {
        let event = game.attributes.event
        let all = Activity<GameActivityAttributes>.activities
        // Another game's (last week's, a team no longer followed) goes.
        for other in all where other.attributes.event != event {
            await other.end(nil, dismissalPolicy: .immediate)
        }
        let mine = all.filter { $0.attributes.event == event && ($0.activityState == .active || $0.activityState == .stale) }
        for extra in mine.dropFirst() {
            await extra.end(nil, dismissalPolicy: .immediate)
        }
        guard enabled, ActivityAuthorizationInfo().areActivitiesEnabled else {
            for activity in mine { await activity.end(nil, dismissalPolicy: .immediate) }
            return
        }
        let content = ActivityContent(state: game.state, staleDate: Date().addingTimeInterval(20 * 60))
        if let current = mine.first {
            watch(current, client: client)
            if game.state.phase == "post" {
                // The final stays an hour, then goes.
                await current.end(ActivityContent(state: game.state, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(60 * 60)))
            } else if current.content.state != game.state {
                await current.update(content)
            }
        } else if game.live, game.state.phase != "post", UIApplication.shared.applicationState == .active {
            do {
                // A token, so the drive can move it with the app closed.
                let started = try Activity.request(attributes: game.attributes, content: content, pushType: .token)
                watch(started, client: client)
            } catch {
                // An app signed without push still gets one, moved while it runs.
                _ = try? Activity.request(attributes: game.attributes, content: content, pushType: nil)
            }
        }
    }

    private func endAll() async {
        for activity in Activity<GameActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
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
    private func watch(_ activity: Activity<GameActivityAttributes>, client: DriveClient) {
        guard !watched.contains(activity.id) else { return }
        watched.insert(activity.id)
        let event = activity.attributes.event
        Task {
            for await token in activity.pushTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                try? await client.registerGameActivity(token: hex, event: event, start: false, sandbox: Self.sandbox)
            }
        }
    }

    /// Once per sign-in: the token that lets the drive start a game's
    /// activity by push, and every activity the system starts that way, so
    /// its own token reaches the drive too.
    private func listen(_ client: DriveClient) {
        guard listening == nil else { return }
        startTokens = Task {
            for await token in Activity<GameActivityAttributes>.pushToStartTokenUpdates {
                let hex = token.map { String(format: "%02x", $0) }.joined()
                try? await client.registerGameActivity(token: hex, event: nil, start: true, sandbox: Self.sandbox)
            }
        }
        listening = Task { [weak self] in
            for await activity in Activity<GameActivityAttributes>.activityUpdates {
                self?.watch(activity, client: client)
            }
        }
    }
}

/// Which team's games show on the Lock Screen, set on the drive so its
/// pushes follow the same team.
struct GameSettings: View {
    @Environment(DriveSession.self) private var session
    @AppStorage(GameWatch.enabledKey) private var on = true
    @State private var teams: [GameAnswer.Team] = []
    @State private var team = ""
    /// The team the drive has, so only a person's choice is sent.
    @State private var saved = ""
    @State private var loaded = false
    @State private var pushing = true

    var body: some View {
        Section {
            Picker("Team", selection: $team) {
                Text("None").tag("")
                ForEach(teams.sorted(by: { $0.name < $1.name })) { t in
                    Text(t.name).tag(t.abbr)
                }
            }
            .disabled(!loaded)
            .onChange(of: team) { _, new in
                guard loaded, new != saved, let client = session.client else { return }
                saved = new
                Task {
                    try? await client.follow(team: new.isEmpty ? nil : new)
                    await GameWatch.shared.sync(session)
                }
            }
            if !team.isEmpty {
                Toggle("Show games on the Lock Screen", isOn: $on)
                    .onChange(of: on) { _, _ in Task { await GameWatch.shared.sync(session) } }
            }
        } header: {
            Text("Games")
        } footer: {
            Text(footer)
        }
        .task {
            guard let client = session.client, let answer = try? await client.game() else { return }
            teams = answer.teams
            saved = answer.follow ?? ""
            team = saved
            pushing = answer.pushing ?? false
            loaded = true
        }
    }

    private var footer: String {
        let what = "From half an hour before kickoff, the game shows on the Lock Screen and in the Dynamic Island: the score, the ball on the field, and each play with the faces of who made it."
        return pushing ? what : what + " It moves only while Marble is open until the drive has an Apple push key."
    }
}

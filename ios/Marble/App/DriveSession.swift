import Foundation
import Observation
import Security
import SwiftUI

/// Who the app is signed in to, and the drive's lists that several screens
/// share: every document (for Recents and Search) and the agents at work.
@MainActor
@Observable
final class DriveSession {
    enum Phase: Equatable { case signedOut, signingIn, ready }

    var phase: Phase = .signedOut
    var client: DriveClient?
    var address: String = "" {
        didSet { if address != oldValue { projects = Self.compiler(for: address) } }
    }
    static let demoAddress = "Demo drive"

    /// A drive's Projects compiler. The sample drive's conversations live in
    /// memory, so its board and compile do too, and each launch starts clean.
    static func compiler(for address: String) -> ProjectsCompiler {
        guard address == demoAddress else { return ProjectsCompiler(drive: address) }
        let suite = "app.marbledrive.projects-demo"
        let defaults = UserDefaults(suiteName: suite) ?? .standard
        defaults.removePersistentDomain(forName: suite)
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("ProjectsDemo-\(UUID().uuidString)")
        return ProjectsCompiler(drive: address, folder: folder, defaults: defaults)
    }
    /// The Projects tab's board, kept per drive.
    var projects = ProjectsCompiler(drive: "")
    /// The conversation the board is compiled in, kept out of `conversations`
    /// (and so out of Agents and its order) and here for the tab's status.
    var projectsConversation: Conversation?
    var error: String?
    /// The drive opens only with a passkey away from its computer (its
    /// owner's "Only a passkey" switch), so signing in leads with one and the
    /// passphrase steps back.
    var passkeyFirst = false

    var documents: [DriveItem] = []
    var conversations: [Conversation] = []
    var asks: [Ask] = []
    /// The drive's apps, in the order its Apps button has them, for Home.
    var apps: [DriveApp] = []
    var loadedOnce = false
    /// The day's page, for Today and its card on Home.
    var dayAnswer: DayAnswer?
    /// What the composer offers: the agents, their models and efforts, the logins.
    var setup = AgentSetup()
    /// Each conversation's card: its newest turn, read when the card shows.
    var glances: [String: CardGlance] = [:]
    /// The agents the Agents tab shows, in its order: what stepping from
    /// one conversation to the next walks.
    var agentOrder: [String] = []
    /// The conversation stepped to, for the Agents tab to bring into view.
    var agentFocus: String?
    /// Where the drive sits on its computer, for naming the files agents edit.
    @ObservationIgnored var workspaceRoot: String?
    @ObservationIgnored private var glanceStamp: [String: Date] = [:]
    @ObservationIgnored private var glanceWaiting: [String] = []
    @ObservationIgnored private var glanceBusy = 0
    @ObservationIgnored private var glanceStale: [String: Task<Void, Never>] = [:]

    /// Pages kept warm, so going back to one is instant.
    @ObservationIgnored let engines = EngineCache()
    @ObservationIgnored private var watcher: Task<Void, Never>?

    /// The drive's books and papers (Marble/Reading).
    let reading = ReadingStore()

    var isDemo: Bool { client?.isDemo ?? false }

    init() {
        defer { Notifier.shared.session = self }
        if UserDefaults.standard.bool(forKey: "MarbleDemo") {
            client = DemoDriveClient()
            phase = .ready
            address = Self.demoAddress
            projects = Self.compiler(for: address)
            DriveTints.shared.use(drive: address)
            reading.use(client, address: address)
            return
        }
        if let saved = Keychain.read(), let origin = URL(string: saved.address) {
            address = saved.address
            projects = Self.compiler(for: address)
            DriveTints.shared.use(drive: saved.address)
            client = adopt(LiveDriveClient(origin: origin, secret: saved.secret))
            reading.use(client, address: address)
            // The widgets read their own copy, so they can ask the drive too.
            SharedDrive.save(address: saved.address, secret: saved.secret)
            phase = .ready
            Task { await client?.prepareWebSession() }
        }
    }

    // MARK: signing in and out

    /// "pc-dora.marbledrive.app", "https://…" or "192.168.1.20:4401" all work.
    static func origin(from typed: String) -> URL? {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        if !text.contains("://") {
            let local = text.hasPrefix("localhost") || text.hasPrefix("127.") || text.hasPrefix("192.168.") || text.hasPrefix("10.") || text.hasSuffix(".local") || text.range(of: #":\d+$"#, options: .regularExpression) != nil
            text = (local ? "http://" : "https://") + text
        }
        guard var parts = URLComponents(string: text), parts.host != nil else { return nil }
        parts.path = ""
        parts.query = nil
        parts.fragment = nil
        return parts.url
    }

    func signIn(address typed: String, secret: String) async {
        error = nil
        guard let origin = Self.origin(from: typed) else {
            error = "That isn’t a drive address."
            return
        }
        phase = .signingIn
        let client = LiveDriveClient(origin: origin, secret: secret)
        do {
            try await client.signIn()
            Keychain.save(address: origin.absoluteString, secret: secret)
            SharedDrive.save(address: origin.absoluteString, secret: secret)
            address = origin.absoluteString
            DriveTints.shared.use(drive: address)
            self.client = adopt(client)
            reading.use(self.client, address: address)
            phase = .ready
            await refresh()
            await Notifier.shared.registerWithDrive()
        } catch {
            if case DriveError.needsPasskey = error { passkeyFirst = true }
            self.error = error.localizedDescription
            phase = .signedOut
        }
    }

    /// Listen for the drive turning this client away, so a passphrase the
    /// drive stopped taking signs the app out instead of leaving it empty.
    private func adopt(_ live: LiveDriveClient) -> LiveDriveClient {
        live.onRefused = { [weak self, weak live] refusal in
            guard let self, let live else { return }
            self.refused(refusal, by: live)
        }
        return live
    }

    /// The drive refused the saved passphrase or key. Sign out, keep the
    /// address, and say what opens the drive now. Only the client in use
    /// counts: an answer still on its way to one signed out earlier does not
    /// sign out the next.
    func refused(_ refusal: DriveError, by live: LiveDriveClient) {
        guard phase == .ready, let current = client as? LiveDriveClient, current === live else { return }
        let kept = address
        signOut()
        address = kept
        if case .needsPasskey = refusal { passkeyFirst = true }
        error = Self.refusedMessage(refusal)
    }

    static func refusedMessage(_ refusal: DriveError) -> String {
        if case .needsPasskey = refusal {
            return "Away from its computer, your drive now opens only with a passkey. Sign in with your passkey to carry on."
        }
        return "Your drive didn’t accept the saved sign-in. Sign in again."
    }

    /// Ask the drive at a typed address whether it opens only with a passkey
    /// from here, so the sign-in leads with the way that works.
    func lookUp(address typed: String) async {
        guard let origin = Self.origin(from: typed), origin.host?.contains(".") == true || origin.port != nil else { return }
        if let only = await PasskeySignIn.passkeyOnly(at: origin), !Task.isCancelled {
            passkeyFirst = only
        }
    }

    /// Sign in with a passkey: the drive's page in the system's sheet, then
    /// the one-time code it hands back traded for this app's key
    /// (PasskeySignIn). `authenticate` opens the sheet and returns the URL it
    /// came back on.
    func signInWithPasskey(address typed: String, authenticate: @MainActor (URL) async throws -> URL) async {
        error = nil
        guard let origin = Self.origin(from: typed) else {
            error = "That isn’t a drive address."
            return
        }
        phase = .signingIn
        let verifier = PasskeySignIn.makeVerifier()
        do {
            let answer = try await authenticate(PasskeySignIn.startURL(origin: origin, challenge: PasskeySignIn.challenge(for: verifier)))
            let code = try PasskeySignIn.code(from: answer)
            let key = try await PasskeySignIn.redeem(origin: origin, code: code, verifier: verifier)
            await signIn(address: origin.absoluteString, secret: key)
        } catch {
            if !PasskeySignIn.isCancel(error) { self.error = error.localizedDescription }
            phase = .signedOut
        }
    }

    func openDemo() {
        client = DemoDriveClient()
        address = Self.demoAddress
        DriveTints.shared.use(drive: address)
        reading.use(client, address: address)
        phase = .ready
        Task { await refresh() }
    }

    func signOut() {
        Notifier.shared.forget(client: client)
        LiveAgents.shared.signedOut()
        GameWatch.shared.signedOut()
        watcher?.cancel()
        watcher = nil
        Keychain.clear()
        engines.clear()
        client = nil
        reading.use(nil, address: "")
        documents = []
        conversations = []
        projectsConversation = nil
        asks = []
        dayAnswer = nil
        apps = []
        setup = AgentSetup()
        glances = [:]
        glanceStamp = [:]
        glanceWaiting = []
        workspaceRoot = nil
        DriveTints.shared.forget()
        loadedOnce = false
        phase = .signedOut
    }

    // MARK: shared lists

    func refresh() async {
        guard let client else { return }
        async let docs = client.documents()
        async let talk = client.conversations()
        async let waiting = client.asks()
        async let today = client.day()
        async let pages = client.apps()
        if let answer = try? await today { dayAnswer = answer }
        if let list = try? await pages, list != apps { apps = list }
        if let list = try? await docs { documents = list.filter { $0.kind == .doc }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) } }
        if let list = try? await talk { take(list) }
        if let list = try? await waiting { asks = list; Notifier.shared.badge(list.count) }
        loadedOnce = true
        Task { await reading.refresh(documents: documents) }
        LiveAgents.shared.changed(self)
        GameWatch.shared.wake(self)
        watch()
        await refreshTints()
        if !client.isDemo { await Notifier.shared.caughtUp(with: client) }
    }

    /// The Drive page's folder colours, read again every ten minutes at most.
    func refreshTints(force: Bool = false) async {
        guard let client else { return }
        if !force, Date().timeIntervalSince(DriveTints.shared.checkedAt) < 600 { return }
        let before = DriveTints.shared.tints
        if let tints = try? await client.driveTints() { DriveTints.shared.update(tints) }
        // The Lock Screen and the widgets wear the colours too.
        if DriveTints.shared.tints != before { LiveAgents.shared.changed(self) }
    }

    /// The agents, models, efforts and logins the composer offers.
    func loadSetup() async {
        guard let client else { return }
        async let providers = client.providers()
        async let settings = client.agentSettings()
        async let accounts = client.accounts()
        async let root = client.workspace()
        var next = setup
        if let list = try? await providers, !list.isEmpty { next.providers = list.filter { $0.signedIn != false || $0.isDefault } }
        if let found = try? await settings { next.settings = .init(models: found.models, efforts: found.efforts) }
        if let list = try? await accounts { next.accounts = list.filter { $0.present } }
        if let path = try? await root { workspaceRoot = path }
        if next != setup { setup = next }
    }

    /// Change a conversation and say so at once; the drive's answer follows.
    func patch(_ id: String, _ fields: [String: JSONValue]) async {
        if let i = conversations.firstIndex(where: { $0.id == id }) {
            if let model = fields["model"]?.string { conversations[i].model = model }
            if let effort = fields["effort"]?.string { conversations[i].effort = effort }
            if let account = fields["account"] { conversations[i].account = account.string }
        }
        try? await client?.patch(conversation: id, fields)
    }

    /// Put a finished conversation away; the list follows.
    func archive(_ id: String) {
        Task {
            try? await client?.archive(id)
            await refreshAgents()
        }
    }

    /// A conversation opened is a conversation read.
    func markRead(_ id: String) {
        guard let c = conversations.first(where: { $0.id == id }), c.needsReview == true else { return }
        Task {
            try? await client?.patch(conversation: id, ["reviewed": .bool(true)])
            await refreshAgents()
        }
    }

    // MARK: cards

    /// Asks for a conversation's newest turn, for its card, unless the card
    /// already shows the turn the list says is newest. Two at a time: a
    /// phone holds a few connections to the drive and the streams use some.
    func wantGlance(_ conversation: Conversation, force: Bool = false) {
        let stamp = conversation.updatedAt ?? .distantPast
        if !force, glances[conversation.id] != nil, let had = glanceStamp[conversation.id], had >= stamp { return }
        glanceStamp[conversation.id] = stamp
        if !glanceWaiting.contains(conversation.id) { glanceWaiting.append(conversation.id) }
        pumpGlances()
    }

    private func pumpGlances() {
        while glanceBusy < 2, !glanceWaiting.isEmpty {
            let id = glanceWaiting.removeFirst()
            glanceBusy += 1
            Task { [weak self] in
                guard let self else { return }
                if let turn = try? await self.client?.lastTurn(id) {
                    let target = turn.meta?.target ?? self.conversations.first { $0.id == id }?.target
                    let next = CardGlance.of(turn.events, target: target, root: self.workspaceRoot)
                    if self.glances[id] != next {
                        self.glances[id] = next
                        LiveAgents.shared.changed(self)
                    }
                }
                self.glanceBusy -= 1
                self.pumpGlances()
            }
        }
    }

    /// Something happened in a conversation: its card is read again shortly,
    /// once for a burst.
    private func glanceChanged(_ id: String) {
        guard glances[id] != nil else { return }
        glanceStale[id]?.cancel()
        glanceStale[id] = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(1500))
            guard !Task.isCancelled, let self, let c = self.conversations.first(where: { $0.id == id }) else { return }
            self.glanceStale[id] = nil
            self.wantGlance(c, force: true)
        }
    }

    func refreshDay() async {
        guard let client else { return }
        if let answer = try? await client.day() { dayAnswer = answer }
    }

    /// Tick a row on the day's page: shown at once, put back if the drive says no.
    func tick(_ row: DayRow, done: Bool) async {
        guard let id = row.rowId, let client else { return }
        dayAnswer?.day?.setDone(id, done)
        do {
            try await client.tick(dayRow: id, done: done)
        } catch {
            dayAnswer?.day?.setDone(id, !done)
            log.error("today: the tick did not land: \(error.localizedDescription, privacy: .public)")
        }
    }

    func refreshAgents() async {
        guard let client else { return }
        if let list = try? await client.conversations() { take(list) }
        if let list = try? await client.asks() { asks = list; Notifier.shared.badge(list.count) }
        LiveAgents.shared.changed(self)
    }

    /// The drive's agent feed says when anything about a conversation changes;
    /// the lists are read again a moment later, so a burst is one read.
    private func watch() {
        guard watcher == nil, let client, !client.isDemo else { return }
        watcher = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    var pending: Task<Void, Never>?
                    for try await event in client.events("/agent/events?all=1") {
                        // A notice: a banner for what is not on screen, and
                        // the day's card read again when the day is ready.
                        if event.event == "notice", let notice = try? JSONDecoder().decode(Notice.self, from: Data(event.data.utf8)) {
                            await Notifier.shared.heard(notice)
                            if notice.kind == "today" { await self?.refreshDay() }
                            continue
                        }
                        // An ask answered anywhere: its notification comes down.
                        if event.event == "ask.resolved", let body = try? JSONDecoder().decode(JSONValue.self, from: Data(event.data.utf8)), let requestId = body["requestId"]?.string {
                            Notifier.shared.retract(requestId: requestId)
                        }
                        if let body = try? JSONDecoder().decode(JSONValue.self, from: Data(event.data.utf8)),
                           let id = body["id"]?.string ?? body["conversation"]?.string {
                            self?.glanceChanged(id)
                        }
                        pending?.cancel()
                        pending = Task { [weak self] in
                            try? await Task.sleep(for: .milliseconds(400))
                            guard !Task.isCancelled else { return }
                            await self?.refreshAgents()
                        }
                    }
                } catch {}
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }

    /// The drive's conversations, less the archived and the board's own.
    private func take(_ list: [Conversation]) {
        let parts = Self.split(list.filter { $0.archived != true }, projects: projects.conversationId)
        conversations = parts.shown
        projectsConversation = parts.projects
    }

    /// The board's conversation, apart from the rest. A question it asks
    /// still reaches Agents through the asks, so it can be answered.
    static func split(_ list: [Conversation], projects id: String?) -> (shown: [Conversation], projects: Conversation?) {
        guard let id else { return (list, nil) }
        return (list.filter { $0.id != id }, list.first { $0.id == id })
    }

    /// A book opens over the whole app, wherever it was opened from; true
    /// when the route was one, and is open.
    func readsBook(_ route: Route) -> Bool {
        guard case .document(let path) = route else { return false }
        return reading.open(path, title: documents.first { $0.path == path }?.displayName)
    }

    func conversations(on path: String) -> [Conversation] {
        conversations.filter { $0.target == path }
    }

    var working: [Conversation] { conversations.filter { $0.state == .working || $0.state == .asking } }
}

// MARK: - Keychain

/// The drive's address and passphrase, kept in the Keychain and nowhere else.
enum Keychain {
    private static let service = "app.marbledrive.Marble.drive"

    struct Saved { let address: String; let secret: String }

    static func save(address: String, secret: String) {
        clear()
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: address,
            kSecValueData as String: Data(secret.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    static func read() -> Saved? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecReturnAttributes as String: true,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let item = result as? [String: Any],
              let address = item[kSecAttrAccount as String] as? String,
              let data = item[kSecValueData as String] as? Data,
              let secret = String(data: data, encoding: .utf8) else { return nil }
        return Saved(address: address, secret: secret)
    }

    static func clear() {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(query as CFDictionary)
    }
}

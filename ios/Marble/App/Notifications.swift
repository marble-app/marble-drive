import BackgroundTasks
import SwiftUI
import UIKit
import UserNotifications

// What the drive tells this phone, and how it reaches it.
//
// The drive keeps a list of notices (an agent finished, an agent needs you, a
// scheduled run changed a page, the day's page is ready) and says each one on
// its agents' feed as it happens. Three ways bring one to the phone:
//
//   1. Apple's push, when the drive has an APNs key: it arrives with the app
//      closed, and is the only way that is prompt.
//   2. The feed, while the app is open: a notice for anything not on screen
//      shows as a banner.
//   3. Background refresh, when iOS lets the app look (every so often, at
//      its own pace): notices since the last look are posted from here.
//
// When the drive pushes and took this phone's token, 2 and 3 post nothing,
// so a notice is never said twice.

enum NoticeKind: String, CaseIterable, Identifiable {
    case reply, ask, scheduled, today

    var id: String { rawValue }

    var label: String {
        switch self {
        case .reply: return "An agent finishes"
        case .ask: return "An agent needs your answer or OK"
        case .scheduled: return "A scheduled run changes a page"
        case .today: return "Your day’s page is ready"
        }
    }
}

@MainActor
@Observable
final class Notifier: NSObject {
    static let shared = Notifier()
    static let refreshTask = "app.marbledrive.Marble.notices"

    /// What iOS lets the app do.
    var status: UNAuthorizationStatus = .notDetermined
    /// Which notices this phone wants. All of them, until one is turned off.
    var kinds: [String: Bool]
    /// The drive can push to phones (it has an APNs key).
    var pushing = false
    /// The drive took this phone's token.
    var registered = false
    /// A tapped notice, for the tabs to follow.
    var pendingRoute: NoticeRoute?
    /// The conversation on screen, whose notices would only interrupt.
    var onScreen: String?

    @ObservationIgnored weak var session: DriveSession?
    @ObservationIgnored private(set) var token: String?

    /// The newest notice this phone has heard of, in epoch ms.
    var lastSeen: Double {
        get { UserDefaults.standard.double(forKey: "MarbleNoticesSeen") }
        set { UserDefaults.standard.set(newValue, forKey: "MarbleNoticesSeen") }
    }

    private var center: UNUserNotificationCenter { .current() }

    override init() {
        let saved = UserDefaults.standard.dictionary(forKey: "MarbleNoticeKinds") as? [String: Bool] ?? [:]
        kinds = Dictionary(uniqueKeysWithValues: NoticeKind.allCases.map { ($0.rawValue, saved[$0.rawValue] ?? true) })
        super.init()
    }

    var allowed: Bool { status == .authorized || status == .provisional || status == .ephemeral }

    func wants(_ kind: String) -> Bool { kinds[kind] ?? true }

    /// At launch, before anything can be tapped.
    func setUp() {
        center.delegate = self
        // A permission can be answered from the notification itself. Allow
        // asks for Face ID first; Deny never needs it.
        let allow = UNNotificationAction(identifier: "allow", title: "Allow", options: [.authenticationRequired], icon: UNNotificationActionIcon(systemImageName: "checkmark"))
        let deny = UNNotificationAction(identifier: "deny", title: "Deny", options: [.destructive], icon: UNNotificationActionIcon(systemImageName: "xmark"))
        center.setNotificationCategories([
            UNNotificationCategory(identifier: "permission", actions: [allow, deny], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: "question", actions: [], intentIdentifiers: [], options: []),
        ])
        Task { await readStatus() }
    }

    func readStatus() async {
        status = await center.notificationSettings().authorizationStatus
        if allowed { UIApplication.shared.registerForRemoteNotifications() }
    }

    /// Asked once, when the person turns notices on.
    func requestPermission() async {
        _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
        await readStatus()
    }

    func set(_ kind: NoticeKind, on: Bool) {
        kinds[kind.rawValue] = on
        UserDefaults.standard.set(kinds, forKey: "MarbleNoticeKinds")
        Task { await registerWithDrive() }
    }

    // MARK: Apple's push

    func didRegister(_ deviceToken: Data) {
        token = deviceToken.map { String(format: "%02x", $0) }.joined()
        Task { await registerWithDrive() }
    }

    /// Tells the drive where to push and what this phone wants to hear.
    func registerWithDrive() async {
        guard let token, let client = session?.client, !client.isDemo else { return }
        #if DEBUG
        let sandbox = true
        #else
        let sandbox = false
        #endif
        do {
            let answer = try await client.registerDevice(token: token, sandbox: sandbox, kinds: kinds, name: UIDevice.current.name)
            pushing = answer.pushing
            registered = true
        } catch {
            registered = false
            log.error("notices: the drive did not take this phone's token: \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Signing out: the drive should stop pushing to this phone.
    func forget(client: DriveClient?) {
        if let token, let client, !client.isDemo {
            Task { try? await client.unregisterDevice(token: token) }
        }
        registered = false
        pushing = false
        lastSeen = 0
    }

    private var pushCarries: Bool { pushing && registered }

    // MARK: notices the app hears itself

    /// A notice from the drive's feed, heard while the app is open.
    func heard(_ notice: Notice) async {
        lastSeen = max(lastSeen, notice.at)
        guard !pushCarries else { return }
        await post(notice)
    }

    /// The app came forward: what happened while it was away is on its
    /// screens already, so nothing is posted, only remembered as seen.
    func caughtUp(with client: DriveClient) async {
        guard let list = try? await client.notices(since: lastSeen) else { return }
        pushing = list.pushing
        if let newest = list.notices.map(\.at).max() { lastSeen = max(lastSeen, newest) }
    }

    /// iOS let the app look in the background: post what is new.
    func lookInBackground(with client: DriveClient) async {
        guard let list = try? await client.notices(since: lastSeen) else { return }
        pushing = list.pushing
        // A first look on a new phone posts nothing: old news is not news.
        let first = lastSeen == 0
        for notice in list.notices {
            lastSeen = max(lastSeen, notice.at)
            if !first && !pushCarries && !notice.retracted { await post(notice) }
        }
    }

    /// A board finished compiling is not news; a question it asks is.
    static func quiet(_ notice: Notice, compiles: Set<String>) -> Bool {
        guard notice.kind != "ask", let id = notice.route?.conversation else { return false }
        return compiles.contains(id)
    }

    private func post(_ notice: Notice) async {
        guard allowed, wants(notice.kind) else { return }
        if Self.quiet(notice, compiles: ProjectsCompiler.knownConversations) { return }
        let content = UNMutableNotificationContent()
        content.title = notice.title
        if let subtitle = notice.subtitle { content.subtitle = subtitle }
        content.body = notice.body
        content.sound = .default
        content.threadIdentifier = notice.thread ?? notice.kind
        if notice.kind == "ask" { content.interruptionLevel = .timeSensitive }
        if let category = notice.category { content.categoryIdentifier = category }
        var info = notice.route?.userInfo ?? [:]
        if let ask = notice.ask { info["ask"] = ask.userInfo }
        content.userInfo = info
        try? await center.add(UNNotificationRequest(identifier: notice.id, content: content, trigger: nil))
    }

    // MARK: answering from the notification

    /// Allow or Deny pressed on a permission notice: the same answer the
    /// Allow and Deny buttons in Agents send. If the ask was already
    /// answered, or its turn has ended, a notification says so.
    func answer(_ action: String, to ask: NoticeAsk) async {
        guard let client = session?.client ?? Self.savedClient() else { return }
        let request = Ask(conversation: ask.conversation, turn: ask.turn, requestId: ask.requestId, request: .null, title: nil, target: nil, lead: nil)
        let response: JSONValue = action == "allow"
            ? .object(["behavior": .string("allow")])
            : .object(["behavior": .string("deny"), "message": .string("Not now.")])
        do {
            try await client.answer(request, response: response)
            await session?.refreshAgents()
        } catch {
            let content = UNMutableNotificationContent()
            content.title = action == "allow" ? "Couldn’t allow it" : "Couldn’t deny it"
            content.body = "\(error.localizedDescription) Open the conversation to see where it stands."
            content.threadIdentifier = "chat:\(ask.conversation)"
            content.userInfo = NoticeRoute(conversation: ask.conversation).userInfo
            try? await center.add(UNNotificationRequest(identifier: "answer-\(ask.requestId)", content: content, trigger: nil))
        }
    }

    /// An ask answered somewhere (here, on the web, or by its turn ending):
    /// its notice comes off the lock screen.
    func retract(requestId: String? = nil, noticeId: String? = nil) {
        Task {
            let delivered = await center.deliveredNotifications()
            let ids = delivered.filter { item in
                let info = item.request.content.userInfo
                if let noticeId, item.request.identifier == noticeId || ((info["notice"] as? [String: Any])?["id"] as? String) == noticeId { return true }
                if let requestId, NoticeAsk(userInfo: info)?.requestId == requestId { return true }
                return false
            }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// The drive this phone signed in to, for work done with no screen up.
    static func savedClient() -> DriveClient? {
        guard let saved = Keychain.read(), let origin = URL(string: saved.address) else { return nil }
        return LiveDriveClient(origin: origin, secret: saved.secret)
    }

    /// Once something is open, its notices have been read.
    func cleared(thread: String) {
        Task {
            let delivered = await center.deliveredNotifications()
            let ids = delivered.filter { $0.request.content.threadIdentifier == thread }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// The app's icon says how many questions wait on you.
    func badge(_ count: Int) {
        guard allowed else { return }
        center.setBadgeCount(count)
    }

    // MARK: background refresh

    static func scheduleLook() {
        let request = BGAppRefreshTaskRequest(identifier: refreshTask)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    /// What the app does when iOS wakes it to look. Signed in or not, it asks
    /// for the next look before it goes.
    static func backgroundLook() async {
        scheduleLook()
        guard let client = savedClient() else { return }
        await shared.readStatus()
        await shared.lookInBackground(with: client)
        // The widgets and the Lock Screen catch up while iOS lets the app look.
        if let session = shared.session, session.phase == .ready {
            await session.refreshAgents()
            await LiveAgents.shared.sync(session)
            await GameWatch.shared.sync(session)
        }
    }
}

extension Notifier: UNUserNotificationCenterDelegate {
    /// A notice arriving while the app is open: shown, unless it is about the
    /// conversation already on screen.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let route = NoticeRoute(userInfo: notification.request.content.userInfo)
        let showing = await MainActor.run { Notifier.shared.onScreen }
        if let conversation = route?.conversation, conversation == showing, route?.path == nil { return [] }
        return [.banner, .list, .sound]
    }

    /// A notice tapped: go where it points. Allow or Deny: answer, and stay put.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        let action = response.actionIdentifier
        if action == "allow" || action == "deny", let ask = NoticeAsk(userInfo: info) {
            await Notifier.shared.answer(action, to: ask)
            return
        }
        guard action != UNNotificationDismissActionIdentifier else { return }
        let route = NoticeRoute(userInfo: info)
        await MainActor.run { Notifier.shared.pendingRoute = route }
    }
}

/// The app's delegate, for what SwiftUI has no word for: the push token, and
/// the notification centre's delegate set before a tap can launch the app.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Notifier.shared.setUp()
        // Stop on the Lock Screen runs here, in the app: it signs in the way the app does.
        DriveAccess.credentials = {
            guard let saved = Keychain.read(), let origin = URL(string: saved.address) else { return SharedDrive.read() }
            return (origin, saved.secret)
        }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Notifier.shared.didRegister(deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        log.error("notices: no push token: \(error.localizedDescription, privacy: .public)")
    }

    /// A silent push from the drive: an ask was answered, take its notice down.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
        guard let retract = userInfo["retract"] as? [String: Any] else { return .noData }
        Notifier.shared.retract(requestId: retract["requestId"] as? String, noticeId: retract["id"] as? String)
        // Removal runs on its own task; give it a moment before iOS suspends the app.
        try? await Task.sleep(for: .milliseconds(500))
        return .newData
    }
}

// MARK: - Turning notices on

/// One line at the top of Agents until the person decides: what notices are
/// for, and the switch.
struct NoticesOffer: View {
    @State private var notifier = Notifier.shared

    var body: some View {
        if notifier.status == .notDetermined {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: "bell")
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(Palette.accentInk)
                    .frame(width: 34, height: 34)
                    .background(Palette.accentSoft, in: .rect(cornerRadius: 8))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Hear when an agent is done")
                        .font(.body.weight(.medium))
                        .foregroundStyle(Palette.ink)
                    Text("And when one needs you, or your day is ready.")
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                }
                Spacer(minLength: 8)
                Button("Turn on") { Task { await notifier.requestPermission() } }
                    .buttonStyle(.borderedProminent)
                    .tint(Palette.accentInk)
                    .font(.subheadline.weight(.semibold))
            }
            .padding(.vertical, 4)
        }
    }
}

/// The Notifications part of the Account sheet.
struct NoticesSettings: View {
    @State private var notifier = Notifier.shared
    @Environment(DriveSession.self) private var session
    @Environment(\.openURL) private var openURL

    var body: some View {
        Section {
            switch notifier.status {
            case .notDetermined:
                Button("Turn on notifications") { Task { await notifier.requestPermission() } }
            case .denied:
                Button("Allow in Settings") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            default:
                ForEach(NoticeKind.allCases) { kind in
                    Toggle(kind.label, isOn: Binding(get: { notifier.wants(kind.rawValue) }, set: { notifier.set(kind, on: $0) }))
                }
            }
        } header: {
            Text("Notify me when")
        } footer: {
            Text(footer)
        }
        .tint(Palette.accentInk)
    }

    private var footer: String {
        if session.isDemo { return "The sample drive sends no notifications." }
        if notifier.status == .denied { return "Notifications for Marble are off in Settings." }
        if notifier.pushing && notifier.registered { return "Your drive sends these to this iPhone, even when Marble is closed." }
        return "Your drive can’t reach this iPhone while Marble is closed until it has an Apple push key. Until then these come while Marble is open, and when iOS lets it check in the background."
    }
}

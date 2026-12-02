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
    var address: String = ""
    var error: String?

    var documents: [DriveItem] = []
    var conversations: [Conversation] = []
    var asks: [Ask] = []
    var loadedOnce = false

    /// Pages kept warm, so going back to one is instant.
    @ObservationIgnored let engines = EngineCache()
    @ObservationIgnored private var watcher: Task<Void, Never>?

    var isDemo: Bool { client?.isDemo ?? false }

    init() {
        if UserDefaults.standard.bool(forKey: "MarbleDemo") {
            client = DemoDriveClient()
            phase = .ready
            address = "Demo drive"
            return
        }
        if let saved = Keychain.read(), let origin = URL(string: saved.address) {
            address = saved.address
            client = LiveDriveClient(origin: origin, secret: saved.secret)
            phase = .ready
            Task { await client?.prepareWebSession() }
        }
    }

    // MARK: signing in and out

    /// "pc-bryan.marbledrive.app", "https://…" or "192.168.1.20:4401" all work.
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
            address = origin.absoluteString
            self.client = client
            phase = .ready
            await refresh()
        } catch {
            self.error = error.localizedDescription
            phase = .signedOut
        }
    }

    func openDemo() {
        client = DemoDriveClient()
        address = "Demo drive"
        phase = .ready
        Task { await refresh() }
    }

    func signOut() {
        watcher?.cancel()
        Keychain.clear()
        engines.clear()
        client = nil
        documents = []
        conversations = []
        asks = []
        loadedOnce = false
        phase = .signedOut
    }

    // MARK: shared lists

    func refresh() async {
        guard let client else { return }
        async let docs = client.documents()
        async let talk = client.conversations()
        async let waiting = client.asks()
        if let list = try? await docs { documents = list.filter { $0.kind == .doc }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) } }
        if let list = try? await talk { conversations = list.filter { $0.archived != true } }
        if let list = try? await waiting { asks = list }
        loadedOnce = true
        watch()
    }

    func refreshAgents() async {
        guard let client else { return }
        if let list = try? await client.conversations() { conversations = list.filter { $0.archived != true } }
        if let list = try? await client.asks() { asks = list }
    }

    /// The drive's agent feed says when anything about a conversation changes;
    /// the lists are read again a moment later, so a burst is one read.
    private func watch() {
        guard watcher == nil, let client, !client.isDemo else { return }
        watcher = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    var pending: Task<Void, Never>?
                    for try await _ in client.events("/agent/events?all=1") {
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

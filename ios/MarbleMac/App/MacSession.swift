import Foundation
import Observation
import SwiftUI

/// Which drive this Mac opens, and whether it is signed in.
///
/// A Mac keeps no copy of the drive. It opens every page from the PC, the
/// way the web and the iPhone app do (Marble for Mac, decision 4), with the
/// same drive client the iPhone app uses. Launched with `-MarbleDemo YES` it
/// opens the sample drive from its own bundle instead, so CI can photograph
/// it with no drive at all.
@MainActor
@Observable
final class MacSession {
    enum Phase: Equatable {
        case starting
        case signedOut
        case signingIn
        case ready
    }

    private(set) var phase: Phase = .starting
    private(set) var client: DriveClient?
    private(set) var address = ""
    var error: String?

    var isDemo: Bool { client?.isDemo ?? false }

    init() {
        if UserDefaults.standard.bool(forKey: "MarbleDemo") {
            client = DemoDriveClient()
            address = "Sample drive"
            phase = .ready
            return
        }
        guard let saved = MacKeychain.read(), let origin = Self.origin(from: saved.address) else {
            phase = .signedOut
            return
        }
        address = saved.address
        let client = LiveDriveClient(origin: origin, secret: saved.secret)
        self.client = client
        phase = .ready
        Task { await self.reconnect(client) }
    }

    /// At launch the saved key is used at once, and checked behind it. A drive
    /// that can't be reached leaves the window up (it says so per page); a
    /// drive that no longer takes the key signs this Mac out.
    private func reconnect(_ client: LiveDriveClient) async {
        do {
            try await client.signIn()
        } catch DriveError.unreachable(_) {
            return
        } catch {
            self.error = error.localizedDescription
            signOut()
        }
    }

    // MARK: signing in and out

    /// "name.marbledrive.app", "https://…" or "192.168.1.20:4401" all work.
    static func origin(from typed: String) -> URL? {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        if !text.contains("://") {
            let local = text.hasPrefix("localhost") || text.hasPrefix("127.") || text.hasPrefix("192.168.") || text.hasPrefix("10.")
                || text.hasSuffix(".local") || text.range(of: #":\d+$"#, options: .regularExpression) != nil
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
            MacKeychain.save(address: origin.absoluteString, secret: secret)
            address = origin.absoluteString
            self.client = client
            phase = .ready
        } catch {
            self.error = error.localizedDescription
            phase = .signedOut
        }
    }

    /// The drive's own page in the system's sign-in sheet, where a passkey
    /// works as it does in Safari, then the one-time code it hands back traded
    /// for this Mac's key (PasskeySignIn). `authenticate` opens the sheet and
    /// returns the URL it came back on.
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

    func signOut() {
        MacKeychain.clear()
        client = nil
        phase = .signedOut
    }
}

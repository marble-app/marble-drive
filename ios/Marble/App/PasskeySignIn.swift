import AuthenticationServices
import CryptoKit
import Foundation
#if canImport(UIKit)
import UIKit
#endif

/// Signing the app in with a passkey, through the drive's own page.
///
/// The app cannot hold a passkey for the drive itself (that needs an
/// associated domain the drive's address doesn't carry), so it opens the
/// drive's `/gate/app` in the system's sign-in sheet, where Face ID and the
/// owner's iCloud Keychain work as they do in Safari. Once the owner allows
/// the app there, the sheet comes back on `marble-drive://signed-in?code=…`
/// with a one-time code, and the app trades the code and the verifier it kept
/// (RFC 7636, S256) for a key at `/gate/app/key`. The key then stands where
/// the passphrase did: the bearer on every request, and the secret the live
/// page's cookie is asked for with. The drive lists it on its Passkeys page,
/// with a Sign out.
enum PasskeySignIn {
    static let scheme = "marble-drive"

    enum Failure: LocalizedError {
        case cancelled
        case refused(String)

        var errorDescription: String? {
            switch self {
            case .cancelled: return nil
            case .refused(let why): return why
            }
        }
    }

    /// 32 random bytes, base64url: the secret half the app keeps.
    static func makeVerifier() -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        return base64url(Data(bytes))
    }

    /// What the drive is shown: the verifier's SHA-256, base64url.
    static func challenge(for verifier: String) -> String {
        base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
    }

    #if os(iOS)
    static func startURL(origin: URL, challenge: String, name: String = UIDevice.current.model) -> URL {
        startURL(origin: origin, challenge: challenge, deviceName: name)
    }
    #else
    /// On a Mac (Marble for Mac shares this file), the name it is listed by
    /// on the drive's Passkeys page.
    static func startURL(origin: URL, challenge: String, name: String = Host.current().localizedName ?? "Mac") -> URL {
        startURL(origin: origin, challenge: challenge, deviceName: name)
    }
    #endif

    private static func startURL(origin: URL, challenge: String, deviceName name: String) -> URL {
        var parts = URLComponents(url: origin, resolvingAgainstBaseURL: false)!
        parts.path = "/gate/app"
        parts.queryItems = [URLQueryItem(name: "challenge", value: challenge), URLQueryItem(name: "name", value: name)]
        return parts.url!
    }

    /// The code from the sheet's answer, or why there isn't one.
    static func code(from callback: URL) throws -> String {
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let code = items.first(where: { $0.name == "code" })?.value, !code.isEmpty { return code }
        if items.first(where: { $0.name == "error" })?.value == "cancelled" { throw Failure.cancelled }
        throw Failure.refused("The drive didn’t sign the app in. Try again.")
    }

    /// Trade the code and verifier for the app's key.
    static func redeem(origin: URL, code: String, verifier: String) async throws -> String {
        var request = URLRequest(url: URL(string: "/gate/app/key", relativeTo: origin)!.absoluteURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: ["code": code, "verifier": verifier])
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw DriveError.unreachable(error.localizedDescription)
        }
        let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        if let http = response as? HTTPURLResponse, http.statusCode == 200, let key = body?["key"] as? String, key.hasPrefix("mdk_") {
            return key
        }
        let said = (body?["error"] as? String) ?? ""
        throw Failure.refused(said.isEmpty ? "The drive didn’t sign the app in. Try again." : sentence(said))
    }

    /// Does the drive at this address open only with a passkey from here
    /// (its owner's "Only a passkey" switch)? Asked with nothing signed in:
    /// the drive's refusal says so. Nil when it can't be told: no answer, or
    /// not a drive. `configuration` is for tests.
    static func passkeyOnly(at origin: URL, configuration: URLSessionConfiguration = .ephemeral) async -> Bool? {
        guard let url = URL(string: "/docs?tree=1&folder=&files=0", relativeTo: origin)?.absoluteURL else { return nil }
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 10
        configuration.httpShouldSetCookies = false
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        guard let answer = try? await session.data(for: request), let http = answer.1 as? HTTPURLResponse else { return nil }
        guard http.statusCode == 401 else { return nil }
        let body = (try? JSONSerialization.jsonObject(with: answer.0)) as? [String: Any]
        return body?["passkey"] as? Bool == true
    }

    static func base64url(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// The drive's errors are lower-case clauses; the app shows sentences.
    static func sentence(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        guard let first = trimmed.first else { return trimmed }
        let body = first.uppercased() + trimmed.dropFirst()
        return [".", "?", "!"].contains(where: body.hasSuffix) ? body : body + "."
    }

    /// The sheet closed without signing in: not an error to show.
    static func isCancel(_ error: Error) -> Bool {
        if case Failure.cancelled = error { return true }
        if let sheet = error as? ASWebAuthenticationSessionError, sheet.code == .canceledLogin { return true }
        return false
    }
}

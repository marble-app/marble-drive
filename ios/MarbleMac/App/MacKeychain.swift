import Foundation
import Security

/// The drive's address and the key this Mac signs in with, kept in the
/// Keychain and nowhere else. The key is the passphrase at home, or the app
/// key a passkey sign-in gave this Mac, which the drive lists on its Passkeys
/// page with a Sign out. It is the login keychain's item, not the data
/// protection keychain's, which needs a signing team the app may not have yet.
enum MacKeychain {
    private static let service = "app.marbledrive.Marble.drive"

    struct Saved {
        let address: String
        let secret: String
    }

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

import AuthenticationServices
import SwiftUI

/// Signing this Mac in to a drive: its address, then a passkey, or the
/// passphrase at home where the drive still takes it.
struct MacSignInView: View {
    @Environment(MacSession.self) private var session
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    @State private var address = ""
    @State private var secret = ""
    @FocusState private var field: Field?

    enum Field { case address, secret }

    private var busy: Bool { session.phase == .signingIn }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Open your drive")
                    .font(.system(size: 22, weight: .semibold))
                Text("Use the address you open your drive at. Away from home it opens with a passkey; at home the passphrase works too.")
                    .font(.system(size: 13))
                    .foregroundStyle(MacPalette.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: 10) {
                TextField("name.marbledrive.app", text: $address)
                    .textFieldStyle(.roundedBorder)
                    .focused($field, equals: .address)
                    .onSubmit(signInWithPasskey)
                Button(action: signInWithPasskey) {
                    Text("Sign in with a passkey").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .keyboardShortcut(.defaultAction)
                .disabled(address.isEmpty || busy)
            }

            Divider()

            VStack(alignment: .leading, spacing: 10) {
                SecureField("Passphrase", text: $secret)
                    .textFieldStyle(.roundedBorder)
                    .focused($field, equals: .secret)
                    .onSubmit(signIn)
                Button(action: signIn) {
                    Text("Sign in with the passphrase").frame(maxWidth: .infinity)
                }
                .controlSize(.large)
                .disabled(address.isEmpty || secret.isEmpty || busy)
            }

            if let error = session.error {
                Text(error)
                    .font(.system(size: 13))
                    .foregroundStyle(MacPalette.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if busy {
                ProgressView().controlSize(.small)
            }
        }
        .padding(32)
        .frame(width: 400)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(MacPalette.paper2)
        .onAppear {
            if address.isEmpty { address = session.address }
            field = .address
        }
    }

    private func signIn() {
        guard !address.isEmpty, !secret.isEmpty else { return }
        Task { await session.signIn(address: address, secret: secret) }
    }

    private func signInWithPasskey() {
        guard !address.isEmpty else {
            field = .address
            return
        }
        let sheet = webAuthenticationSession
        Task {
            await session.signInWithPasskey(address: address) { url in
                try await sheet.authenticate(using: url, callbackURLScheme: PasskeySignIn.scheme, preferredBrowserSession: .ephemeral)
            }
        }
    }
}

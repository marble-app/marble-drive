import AuthenticationServices
import SwiftUI

@main
struct ReaderApp: App {
    @State private var session = Session()

    init() { Fonts.register() }

    var body: some Scene {
        WindowGroup {
            Group {
                switch session.phase {
                case .ready: LibraryView()
                case .signedOut, .signingIn: SignInView()
                }
            }
            .environment(session)
            .tint(Palette.accentInk)
        }
    }
}

/// Sign in with the drive's address and a passkey or its passphrase, as the
/// Marble app does.
struct SignInView: View {
    @Environment(Session.self) private var session
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    @State private var address = ""
    @State private var secret = ""
    @State private var usePassphrase = false
    @State private var asking: Task<Void, Never>?
    @FocusState private var field: Field?

    enum Field { case address, secret }

    private var busy: Bool { session.phase == .signingIn }
    private var leadPasskey: Bool { session.passkeyFirst && !usePassphrase }
    private var hasAddress: Bool { !address.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Reader")
                        .font(.custom("Literata-SemiBold", size: 34, relativeTo: .largeTitle))
                        .foregroundStyle(Palette.ink)
                    Text("The books and papers in your drive’s Reading folder, on this phone, with nothing on the page but the words.")
                        .font(.body)
                        .foregroundStyle(Palette.muted)
                }
                .padding(.top, 48)

                VStack(spacing: 0) {
                    TextField("Drive address", text: $address)
                        .textContentType(.URL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($field, equals: .address)
                        .submitLabel(leadPasskey ? .go : .next)
                        .onSubmit { if leadPasskey { passkey() } else { field = .secret } }
                        .padding(.vertical, 14)
                        .accessibilityIdentifier("signin-address")
                    if !leadPasskey {
                        Divider().overlay(Palette.line)
                        SecureField("Passphrase", text: $secret)
                            .textContentType(.password)
                            .focused($field, equals: .secret)
                            .submitLabel(.go)
                            .onSubmit(passphrase)
                            .padding(.vertical, 14)
                            .accessibilityIdentifier("signin-secret")
                    }
                }
                .padding(.horizontal, 16)
                .background(Palette.card, in: .rect(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Palette.line))
                .onChange(of: address) { _, typed in
                    asking?.cancel()
                    asking = Task {
                        try? await Task.sleep(for: .milliseconds(600))
                        guard !Task.isCancelled else { return }
                        await session.checkPasskey(typed)
                    }
                }

                if let error = session.error {
                    Text(error).font(.footnote).foregroundStyle(Palette.danger)
                }

                VStack(spacing: 10) {
                    if leadPasskey {
                        primary(busy ? "Signing in…" : "Sign in with a passkey", symbol: "person.badge.key", action: passkey)
                            .disabled(busy || !hasAddress)
                        Button("Use the passphrase instead") { usePassphrase = true; field = .secret }
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(Palette.accentInk)
                    } else {
                        primary(busy ? "Signing in…" : "Sign in", symbol: nil, action: passphrase)
                            .disabled(busy || !hasAddress || secret.isEmpty)
                        Button(action: passkey) {
                            Label("Sign in with a passkey", systemImage: "person.badge.key")
                                .font(.subheadline.weight(.medium))
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .foregroundStyle(Palette.ink)
                        .disabled(busy || !hasAddress)
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("The address is the one you open your drive at. If Marble is signed in on this phone, Reader uses the same sign-in and skips this page.")
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                    Button("Look around a sample shelf first") { session.openDemo() }
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Palette.accentInk)
                        .accessibilityIdentifier("signin-sample")
                }
            }
            .padding(.horizontal, 24)
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
        }
        .background(Palette.paper)
        .scrollDismissesKeyboard(.interactively)
    }

    private func primary(_ title: String, symbol: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView().tint(Palette.paper) } else if let symbol { Image(systemName: symbol) }
                Text(title)
            }
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity, minHeight: 50)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.roundedRectangle(radius: 14))
        .tint(Palette.ink)
        .foregroundStyle(Palette.paper)
    }

    private func passphrase() {
        guard !busy else { return }
        Task { await session.signIn(address: address, secret: secret) }
    }

    private func passkey() {
        guard !busy, hasAddress else { return }
        let sheet = webAuthenticationSession
        Task {
            await session.signInWithPasskey(address: address) { url in
                try await sheet.authenticate(using: url, callbackURLScheme: PasskeySignIn.scheme, preferredBrowserSession: .ephemeral)
            }
        }
    }
}

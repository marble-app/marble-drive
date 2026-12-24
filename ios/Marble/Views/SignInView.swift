import AuthenticationServices
import SwiftUI

/// The marble: a disc with one ribbon through it, the drive's mark, drawn.
struct MarbleMark: View {
    var disc = Color(light: 0xEAF5FF, dark: 0x9DC0DC)
    var ground = Color(light: 0x728DA5, dark: 0x16181A)

    var body: some View {
        GeometryReader { geo in
            let s = min(geo.size.width, geo.size.height) / 32
            ZStack {
                RoundedRectangle(cornerRadius: 7.5 * s, style: .continuous).fill(ground)
                Circle().fill(disc).frame(width: 18 * s, height: 18 * s)
                Ribbon()
                    .fill(ground)
                    .frame(width: 32 * s, height: 32 * s)
                    .mask(Circle().frame(width: 18 * s, height: 18 * s))
            }
            .frame(width: 32 * s, height: 32 * s)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    /// The ribbon's band in the mark's 32-unit square, run past the disc so the
    /// circle cuts its ends.
    struct Ribbon: Shape {
        func path(in rect: CGRect) -> Path {
            let k = rect.width / 32
            func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.minX + x * k, y: rect.minY + y * k) }
            var path = Path()
            path.move(to: p(4.2, 21.8))
            path.addLine(to: p(6.9, 17.8))
            path.addCurve(to: p(22.8, 9.7), control1: p(10.7, 12.2), control2: p(19, 15.4))
            path.addLine(to: p(25.6, 5.5))
            path.addLine(to: p(28.5, 11.0))
            path.addLine(to: p(25.1, 14.2))
            path.addCurve(to: p(9.2, 22.3), control1: p(21.3, 19.8), control2: p(13, 16.6))
            path.addLine(to: p(6.5, 26.4))
            path.closeSubpath()
            return path
        }
    }
}

/// Signing in to a drive: its address, and its passphrase or a passkey.
struct SignInView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.webAuthenticationSession) private var webAuthenticationSession
    @State private var address = ""
    @State private var secret = ""
    /// The passphrase, asked for anyway where the drive leads with a passkey.
    @State private var usePassphrase = false
    @FocusState private var field: Field?

    /// The drive opens only with a passkey from here: lead with it.
    private var leadPasskey: Bool { session.passkeyFirst && !usePassphrase }

    enum Field { case address, secret }

    var body: some View {
        ScrollView {
            VStack(spacing: 28) {
                VStack(spacing: 14) {
                    MarbleMark()
                        .frame(width: 84, height: 84)
                        .shadow(color: .black.opacity(0.12), radius: 14, y: 6)
                    Text("Marble")
                        .font(.system(.largeTitle, weight: .semibold))
                        .tracking(Tracking.display)
                        .foregroundStyle(Palette.ink)
                    Text("Your drive, with every page as an app on your iPhone.")
                        .font(.body)
                        .foregroundStyle(Palette.muted)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 56)

                VStack(spacing: 0) {
                    TextField("name.marbledrive.app", text: $address)
                        .textContentType(.URL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(leadPasskey ? .go : .next)
                        .focused($field, equals: .address)
                        .onSubmit { if leadPasskey { signInWithPasskey() } else { field = .secret } }
                        .padding(.horizontal, 16)
                        .frame(height: 52)
                    if !leadPasskey {
                        Rectangle().fill(Palette.line).frame(height: 0.5).padding(.leading, 16)
                        SecureField("Passphrase", text: $secret)
                            .textContentType(.password)
                            .submitLabel(.go)
                            .focused($field, equals: .secret)
                            .onSubmit(signIn)
                            .padding(.horizontal, 16)
                            .frame(height: 52)
                    }
                }
                .background(Palette.card, in: .rect(cornerRadius: Radius.card, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.line, lineWidth: 0.5))

                VStack(spacing: 12) {
                    if leadPasskey {
                        Button(action: signInWithPasskey) {
                            Group {
                                if session.phase == .signingIn {
                                    ProgressView().tint(Palette.paper)
                                } else {
                                    Label("Sign in with a passkey", systemImage: "person.badge.key").fontWeight(.semibold)
                                }
                            }
                            // The ink pill is light in dark mode: the label wears the paper.
                            .foregroundStyle(address.isEmpty ? Palette.muted : Palette.paper)
                            .frame(maxWidth: .infinity)
                            .frame(height: 30)
                        }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                        .controlSize(.large)
                        .tint(Palette.ink)
                        .disabled(address.isEmpty || session.phase == .signingIn)

                        Button("Use the passphrase") {
                            usePassphrase = true
                            field = .secret
                        }
                        .font(.footnote.weight(.medium))
                        .tint(Palette.accentInk)
                    } else {
                        Button(action: signIn) {
                            Group {
                                if session.phase == .signingIn { ProgressView().tint(Palette.paper) } else { Text("Sign in").fontWeight(.semibold) }
                            }
                            .foregroundStyle(address.isEmpty || secret.isEmpty ? Palette.muted : Palette.paper)
                            .frame(maxWidth: .infinity)
                            .frame(height: 30)
                        }
                        .buttonStyle(.borderedProminent)
                        .buttonBorderShape(.capsule)
                        .controlSize(.large)
                        .tint(Palette.ink)
                        .disabled(address.isEmpty || secret.isEmpty || session.phase == .signingIn)

                        Button(action: signInWithPasskey) {
                            Label("Sign in with a passkey", systemImage: "person.badge.key")
                                .fontWeight(.medium)
                                .frame(maxWidth: .infinity)
                                .frame(height: 30)
                        }
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                        .controlSize(.large)
                        .tint(Palette.ink)
                        .disabled(address.isEmpty || session.phase == .signingIn)
                    }

                    if let error = session.error {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(Palette.danger)
                            .multilineTextAlignment(.center)
                    }
                }

                VStack(spacing: 6) {
                    Text(leadPasskey
                         ? "Away from its computer, your drive opens with the passkey you added on its Passkeys page."
                         : "Use the address you open your drive at, with its passphrase or a passkey you added on its Passkeys page.")
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                        .multilineTextAlignment(.center)
                    Button("Look around a sample drive") { session.openDemo() }
                        .font(.footnote.weight(.medium))
                        .tint(Palette.accentInk)
                }
                .padding(.top, 8)
            }
            .padding(.horizontal, 24)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Palette.paper.ignoresSafeArea())
        .onAppear {
            if address.isEmpty, !session.isDemo { address = session.address }
            // CI's picture of a drive that opens only with a passkey.
            if UserDefaults.standard.string(forKey: "MarbleScreen") == "signin:passkey" {
                address = "ana.marbledrive.app"
                session.passkeyFirst = true
            }
        }
        // Ask the drive, once the address stops changing, which way opens it.
        .task(id: address) {
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled, !address.isEmpty, UserDefaults.standard.string(forKey: "MarbleScreen") != "signin:passkey" else { return }
            await session.lookUp(address: address)
        }
    }

    private func signIn() {
        guard !address.isEmpty, !secret.isEmpty else { return }
        field = nil
        Task { await session.signIn(address: address, secret: secret) }
    }

    private func signInWithPasskey() {
        guard !address.isEmpty else {
            field = .address
            return
        }
        field = nil
        let sheet = webAuthenticationSession
        Task {
            await session.signInWithPasskey(address: address) { url in
                try await sheet.authenticate(using: url, callbackURLScheme: PasskeySignIn.scheme, preferredBrowserSession: .ephemeral)
            }
        }
    }
}

struct SettingsView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var confirming = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 14) {
                        MarbleMark().frame(width: 44, height: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(session.isDemo ? "Sample drive" : "Your drive").font(.headline)
                            Text(session.address).font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
                        }
                    }
                    .padding(.vertical, 4)
                }
                NoticesSettings()
                LockScreenSettings()
                GameSettings()
                Section {
                    LabeledContent("Pages", value: "\(session.documents.count)")
                    LabeledContent("Agents working", value: "\(session.working.count)")
                }
                Section {
                    Text("Each page opens as an app drawn for the iPhone. The web page runs underneath it, so anything you change in one is changed in the other, and saved the same way. Switch to the web page with the compass at the top of any page.")
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                }
                Section {
                    Button(session.isDemo ? "Leave the sample drive" : "Sign out", role: .destructive) { confirming = true }
                }
                Section {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .confirmationDialog("Sign out of this drive?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) {
                    dismiss()
                    session.signOut()
                }
            } message: {
                Text("Your pages stay on the drive. You’ll need the passphrase to sign in again.")
            }
        }
    }
}

/// Whether agents at work show on the Lock Screen and in the Dynamic Island.
struct LockScreenSettings: View {
    @Environment(DriveSession.self) private var session
    @AppStorage(LiveAgents.enabledKey) private var on = true

    var body: some View {
        Section {
            Toggle("Agents at work on the Lock Screen", isOn: $on)
                .onChange(of: on) { _, _ in LiveAgents.shared.changed(session) }
        } footer: {
            Text("Each agent at work shows on the Lock Screen and in the Dynamic Island with its live progress, and stays a quarter of an hour after it finishes. Add the Agents widget from the Home Screen to keep them in sight there too.")
        }
    }
}

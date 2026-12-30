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

/// Sign in with the drive's address and passphrase, the same two things the
/// Marble app asks for.
struct SignInView: View {
    @Environment(Session.self) private var session
    @State private var address = ""
    @State private var secret = ""
    @FocusState private var field: Field?

    enum Field { case address, secret }

    private var busy: Bool { session.phase == .signingIn }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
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
                        .submitLabel(.next)
                        .onSubmit { field = .secret }
                        .padding(.vertical, 14)
                        .accessibilityIdentifier("signin-address")
                    Divider().overlay(Palette.line)
                    SecureField("Passphrase", text: $secret)
                        .textContentType(.password)
                        .focused($field, equals: .secret)
                        .submitLabel(.go)
                        .onSubmit(signIn)
                        .padding(.vertical, 14)
                        .accessibilityIdentifier("signin-secret")
                }
                .padding(.horizontal, 16)
                .background(Palette.card, in: .rect(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Palette.line))

                if let error = session.error {
                    Text(error).font(.footnote).foregroundStyle(Palette.danger)
                }

                Button(action: signIn) {
                    HStack {
                        if busy { ProgressView().tint(.white) }
                        Text(busy ? "Signing in…" : "Sign in")
                    }
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.roundedRectangle(radius: 14))
                .tint(Palette.ink)
                .foregroundStyle(Palette.paper)
                .disabled(busy || address.trimmingCharacters(in: .whitespaces).isEmpty || secret.isEmpty)

                VStack(alignment: .leading, spacing: 6) {
                    Text("The address is the one you open your drive at, like pc.marbledrive.app. The passphrase is the drive’s secret, the same one the Marble app takes.")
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

    private func signIn() {
        guard !busy else { return }
        Task { await session.signIn(address: address, secret: secret) }
    }
}

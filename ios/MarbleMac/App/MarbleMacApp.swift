import SwiftUI

/// Marble for Mac: a window onto the drive on the PC.
///
/// The PC keeps the drive, saves every edit and runs every agent. This app
/// opens pages from it in WebKit, in a frame built the way Apple builds its
/// own Mac apps (Notes and Sketches/Drive and Sharing/Marble for Mac).
@main
struct MarbleMacApp: App {
    @State private var session = MacSession()

    var body: some Scene {
        WindowGroup("Marble", id: "drive") {
            RootView()
                .environment(session)
                .frame(minWidth: 720, minHeight: 460)
                .tint(MacPalette.accentInk)
        }
        .windowToolbarStyle(.unified)
        .commands {
            SidebarCommands()
            CommandGroup(replacing: .newItem) {}
        }

        Settings {
            MacSettingsView()
                .environment(session)
                .tint(MacPalette.accentInk)
        }
    }
}

/// Sign-in until there is a drive, then the drive.
struct RootView: View {
    @Environment(MacSession.self) private var session

    var body: some View {
        switch session.phase {
        case .starting:
            Color.clear
        case .signedOut, .signingIn:
            MacSignInView()
        case .ready:
            if let client = session.client {
                MainWindow(client: client)
                    .id(ObjectIdentifier(client))
            } else {
                MacSignInView()
            }
        }
    }
}

/// Settings › Account: which drive this Mac opens, and signing out.
struct MacSettingsView: View {
    @Environment(MacSession.self) private var session

    var body: some View {
        Form {
            Section("Drive") {
                LabeledContent("Address", value: session.address.isEmpty ? "Not signed in" : session.address)
                if session.phase == .ready, !session.isDemo {
                    Button("Sign out") { session.signOut() }
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 440)
        .padding(.vertical, 8)
    }
}

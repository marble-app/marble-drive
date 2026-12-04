import SwiftUI

/// One window: the drive in the sidebar, and the page you opened beside it.
/// The page remembers itself per window, so a window comes back on the page
/// it showed.
struct MainWindow: View {
    let client: DriveClient
    @SceneStorage("page") private var path: String?
    @State private var title = ""
    @State private var reloads = 0

    var body: some View {
        NavigationSplitView {
            DriveSidebar(client: client, selection: $path)
                .navigationSplitViewColumnWidth(min: 200, ideal: 250, max: 420)
        } detail: {
            if let path {
                PageView(client: client, path: path, title: $title) { next in
                    self.path = next
                }
                .id("\(path)#\(reloads)")
                .navigationTitle(title.isEmpty ? Self.name(of: path) : title)
                .navigationSubtitle(Self.folder(of: path))
                .toolbar {
                    ToolbarItem(placement: .primaryAction) {
                        Button {
                            reloads += 1
                        } label: {
                            Label("Reload", systemImage: "arrow.clockwise")
                        }
                        .help("Load this page again from your drive (⌘R)")
                        .keyboardShortcut("r", modifiers: .command)
                    }
                }
            } else {
                ContentUnavailableView(
                    "Pick a page",
                    systemImage: "sidebar.left",
                    description: Text("Your drive is in the sidebar. A page opens here, straight from your PC.")
                )
                .navigationTitle("Marble")
            }
        }
        .onChange(of: path) { _, _ in title = "" }
        .onAppear {
            // `-MarblePage <path>` opens a page at launch, for CI's photographs.
            if path == nil, let first = UserDefaults.standard.string(forKey: "MarblePage") { path = first }
        }
    }

    static func name(of path: String) -> String {
        let last = path.split(separator: "/").last.map(String.init) ?? path
        return last.replacingOccurrences(of: ".mrbl", with: "")
    }

    static func folder(of path: String) -> String {
        let parts = path.split(separator: "/").dropLast()
        return parts.isEmpty ? "Drive" : parts.joined(separator: " › ")
    }
}

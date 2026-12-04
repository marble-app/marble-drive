import SwiftUI

/// The drive as a tree, for getting around. Folders read their contents from
/// the PC when they are first opened; the Drive page stays the home of the
/// drive, and this is the way to it and to everything else.
struct DriveSidebar: View {
    let client: DriveClient
    @Binding var selection: String?
    @State private var root: DriveItem?
    @State private var error: String?

    var body: some View {
        List(selection: $selection) {
            if let root {
                Section("Drive") {
                    ForEach(root.children ?? []) { item in
                        SidebarNode(item: item, client: client)
                    }
                }
            } else if let error {
                Text(error)
                    .font(.system(size: 12))
                    .foregroundStyle(MacPalette.muted)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Try again") { Task { await load() } }
            } else {
                ProgressView().controlSize(.small)
            }
        }
        .listStyle(.sidebar)
        .task { await load() }
    }

    private func load() async {
        do {
            root = try await client.tree(folder: "")
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One row of the tree: a page you can open, or a folder that opens in place.
private struct SidebarNode: View {
    let item: DriveItem
    let client: DriveClient
    @State private var expanded = false
    @State private var children: [DriveItem]?

    var body: some View {
        switch item.kind {
        case .folder:
            DisclosureGroup(isExpanded: $expanded) {
                if let children {
                    ForEach(children) { child in
                        SidebarNode(item: child, client: client)
                    }
                } else {
                    ProgressView().controlSize(.small)
                }
            } label: {
                Label(item.displayName, systemImage: "folder")
            }
            .onChange(of: expanded) { _, open in
                if open, children == nil { Task { await load() } }
            }
        case .doc:
            Label(item.displayName, systemImage: "doc.text")
                .tag(item.path)
        case .file:
            Label(item.displayName, systemImage: "doc")
                .foregroundStyle(MacPalette.muted)
        }
    }

    private func load() async {
        let folder = (try? await client.tree(folder: item.path))?.children ?? []
        children = folder.sorted { a, b in
            if (a.kind == .folder) != (b.kind == .folder) { return a.kind == .folder }
            return a.displayName.localizedStandardCompare(b.displayName) == .orderedAscending
        }
    }
}

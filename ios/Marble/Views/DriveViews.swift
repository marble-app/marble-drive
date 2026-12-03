import SwiftUI

/// The drive's front: what you opened last, what agents are doing in it now,
/// and its folders.
struct DriveHomeView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var root: DriveItem?
    @State private var settings = false

    private var folders: [DriveItem] { (root?.children ?? []).filter { $0.kind == .folder }.sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending } }
    private var looseDocs: [DriveItem] { (root?.children ?? []).filter { $0.kind == .doc }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) } }

    var body: some View {
        List {
            if let answer = session.dayAnswer, answer.day != nil {
                Section {
                    TodayCard(answer: answer)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }
            }

            if !session.working.isEmpty {
                Section {
                    ForEach(session.working) { conversation in
                        Button {
                            if let target = conversation.target, !DriveColors.system.contains(target) { openRoute(.document(target)) } else { openRoute(.conversation(conversation.id)) }
                        } label: {
                            WorkingRow(conversation: conversation)
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    SectionTitle("Agents at work")
                }
            }

            if !session.documents.isEmpty {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        LazyHStack(spacing: 12) {
                            ForEach(session.documents.prefix(12)) { doc in
                                Button { openRoute(.document(doc.path)) } label: { DocCard(item: doc) }
                                    .buttonStyle(TilePress())
                                    .contextMenu { DocMenu(item: doc) }
                            }
                        }
                        .padding(.horizontal, 20)
                        .scrollTargetLayout()
                    }
                    .scrollTargetBehavior(.viewAligned)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                } header: {
                    SectionTitle("Recent")
                }
            }

            if !folders.isEmpty {
                Section {
                    ForEach(folders) { folder in
                        NavigationLink(value: Route.folder(folder.path)) { FolderRow(item: folder) }
                    }
                } header: {
                    SectionTitle("Folders")
                }
            }

            if !looseDocs.isEmpty {
                Section {
                    ForEach(looseDocs) { doc in
                        NavigationLink(value: Route.document(doc.path)) { DocRow(item: doc, showPlace: false) }
                            .contextMenu { DocMenu(item: doc) }
                    }
                } header: {
                    SectionTitle("In Drive")
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .overlay {
            if session.loadedOnce, session.documents.isEmpty, root?.children?.isEmpty ?? true {
                Quiet(title: "This drive is empty", detail: "Pages you make on the web show up here.", symbol: "square.grid.2x2")
            } else if !session.loadedOnce {
                ProgressView()
            }
        }
        .navigationTitle("Drive")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { settings = true } label: { Image(systemName: "person.crop.circle") }
                    .accessibilityLabel("Account")
            }
        }
        .sheet(isPresented: $settings) { SettingsView() }
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        async let lists: Void = session.refresh()
        if let tree = try? await session.client?.tree(folder: "") { root = tree }
        await lists
    }
}

/// A section header in the drive's voice: a label in ink, not small caps.
struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.title3.weight(.semibold))
            .foregroundStyle(Palette.ink)
            .textCase(nil)
            .padding(.leading, -4)
    }
}

/// A document in the Recent shelf: a small page with its name set on it.
struct DocCard: View {
    let item: DriveItem

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 12)
                    .fill(Palette.card)
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.line, lineWidth: 0.5))
                    .shadow(color: .black.opacity(0.05), radius: 6, y: 2)
                VStack(alignment: .leading, spacing: 6) {
                    DriveGlyph(kind: .doc, size: 18, color: DriveColors.docInk)
                    Text(item.displayName)
                        .font(.system(.subheadline, design: .serif, weight: .semibold))
                        .foregroundStyle(Palette.ink)
                        .lineLimit(4)
                        .multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(0..<3, id: \.self) { i in
                            Capsule().fill(Palette.line).frame(width: [92, 70, 84][i], height: 3)
                        }
                    }
                }
                .padding(12)
            }
            .frame(width: 132, height: 160)
            VStack(alignment: .leading, spacing: 1) {
                PlaceLine(path: item.path, text: item.place, font: .caption)
                Text(Ago.long(item.modified))
                    .font(.caption2)
                    .foregroundStyle(Palette.faint)
                    .lineLimit(1)
            }
            .frame(width: 132, alignment: .leading)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }
}

struct WorkingRow: View {
    let conversation: Conversation
    @Environment(DriveSession.self) private var session

    var body: some View {
        let place = session.glances[conversation.id]?.place ?? conversation.target
        HStack(spacing: 12) {
            StatusDot(state: conversation.state, size: 9)
            VStack(alignment: .leading, spacing: 2) {
                WorkPlace(path: place, accent: DriveColors.accent(for: place))
                Text(conversation.displayTitle)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                Text(conversation.state == .asking ? "Waiting for your answer" : (conversation.activity ?? conversation.displayTitle))
                    .font(.subheadline)
                    .foregroundStyle(conversation.state == .asking ? Palette.caution : Palette.muted)
                    .lineLimit(1)
            }
            Spacer()
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
        }
        .contentShape(.rect)
    }
}

/// What a long press on a document offers.
struct DocMenu: View {
    let item: DriveItem
    @Environment(DriveSession.self) private var session

    var body: some View {
        if let client = session.client, !client.isDemo {
            ShareLink(item: client.pageURL(item.path)) { Label("Share Link", systemImage: "square.and.arrow.up") }
            Button("Copy Link", systemImage: "link") { UIPasteboard.general.url = client.pageURL(item.path) }
            Button("Open in Safari", systemImage: "safari") { UIApplication.shared.open(client.pageURL(item.path)) }
        }
    }
}

/// A folder: its folders first, then its documents, newest first.
struct FolderView: View {
    let path: String
    @Environment(DriveSession.self) private var session
    @State private var folder: DriveItem?
    @State private var error: String?

    private var title: String { path.split(separator: "/").last.map(String.init) ?? "Drive" }
    private var folders: [DriveItem] { (folder?.children ?? []).filter { $0.kind == .folder }.sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending } }
    private var docs: [DriveItem] { (folder?.children ?? []).filter { $0.kind == .doc }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) } }

    var body: some View {
        List {
            if !folders.isEmpty {
                Section {
                    ForEach(folders) { item in
                        NavigationLink(value: Route.folder(item.path)) { FolderRow(item: item) }
                    }
                }
            }
            if !docs.isEmpty {
                Section {
                    ForEach(docs) { item in
                        NavigationLink(value: Route.document(item.path)) { DocRow(item: item, showPlace: false) }
                            .contextMenu { DocMenu(item: item) }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .overlay {
            if let error {
                Quiet(title: "Couldn’t open this folder", detail: error, symbol: "folder.badge.questionmark")
            } else if folder == nil {
                ProgressView()
            } else if folders.isEmpty && docs.isEmpty {
                Quiet(title: "Nothing in this folder yet", symbol: "folder")
            }
        }
        .navigationTitle(title)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            folder = try await session.client?.tree(folder: path)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Every document in the drive, by its name or where it is.
struct SearchView: View {
    @Environment(DriveSession.self) private var session
    @State private var query = ""

    private var results: [DriveItem] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return Array(session.documents.prefix(20)) }
        let words = q.split(separator: " ")
        return session.documents.filter { item in
            let hay = (item.displayName + " " + item.path).lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
    }

    var body: some View {
        List {
            Section {
                ForEach(results) { item in
                    NavigationLink(value: Route.document(item.path)) { DocRow(item: item) }
                }
            } header: {
                if query.isEmpty { SectionTitle("Recent") }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .overlay {
            if !query.isEmpty && results.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .navigationTitle("Search")
        .searchable(text: $query, prompt: "Pages in your drive")
        .task { if session.documents.isEmpty { await session.refresh() } }
    }
}

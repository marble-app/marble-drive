import SwiftUI

/// The drive's front, in the order a morning asks for it: the day, what
/// agents are doing (a question waiting first), what changed last, then the
/// folders. Each part is said once and only when it has something in it.
struct DriveHomeView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @Environment(\.openZoomed) private var openZoomed
    @State private var root: DriveItem?
    @State private var settings = false

    private var folders: [DriveItem] { (root?.children ?? []).filter { $0.kind == .folder }.sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending } }
    private var looseDocs: [DriveItem] { (root?.children ?? []).filter { $0.kind == .doc }.sorted { ($0.modified ?? .distantPast) > ($1.modified ?? .distantPast) } }

    var body: some View {
        ScrollViewReader { proxy in
        List {
            if let answer = session.dayAnswer, answer.day != nil {
                Section {
                    TodayCard(answer: answer)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }
            }

            if let library = session.reading.library {
                ReadingSection(library: library)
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
                        LazyHStack(spacing: Space.m) {
                            ForEach(session.documents.prefix(12)) { doc in
                                Button { openZoomed(.document(doc.path)) } label: { DocTile(item: doc) }
                                    .buttonStyle(CardPress())
                                    .zoomSource(.document(doc.path))
                                    .contextMenu { DocMenu(item: doc) }
                            }
                        }
                        .padding(.horizontal, Space.page)
                        .padding(.vertical, Space.xs)
                        .scrollTargetLayout()
                    }
                    .scrollTargetBehavior(.viewAligned)
                    .scrollClipDisabled()
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                    .id("recent")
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
                        DocLink(item: doc)
                            .contextMenu { DocMenu(item: doc) }
                    }
                } header: {
                    SectionTitle("In Drive")
                }
            }
        }
        .listStyle(.insetGrouped)
        .listSectionSpacing(.custom(Space.xl))
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
        .animation(Motion.settle, value: session.working.map { "\($0.id):\($0.state)" })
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
        .task {
            await load()
            // CI's picture of the lower half (`-MarbleScreen drive:recent`).
            if UserDefaults.standard.string(forKey: "MarbleScreen") == "drive:recent" {
                try? await Task.sleep(for: .milliseconds(400))
                proxy.scrollTo("recent", anchor: .top)
            }
        }
        }
    }

    private func load() async {
        async let lists: Void = session.refresh()
        // Work kept in a folder of its own is what the Drive shows; the apps and
        // system pages beside it are not the person's files.
        let work = (try? await session.client?.workFolder()) ?? ""
        if let tree = try? await session.client?.tree(folder: work) { root = tree }
        await lists
        // The page opened last is the one most likely opened next: start it
        // now, so it is drawn by the time its card has finished opening.
        // Books and shelves are drawn without their page.
        if let next = session.documents.first, session.reading.kind(of: next.path) == nil, let client = session.client {
            _ = session.engines.engine(for: next.path, client: client)
        }
    }
}

/// A section header in the drive's voice: a label in ink, not small caps,
/// lined up with the words of the rows under it.
struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(text)
            .font(.sectionTitle)
            .foregroundStyle(Palette.ink)
            .textCase(nil)
            .padding(.leading, -4)
            .padding(.bottom, Space.xs)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A document in the Recent shelf: its mark, its name in full, and where it
/// is and when it changed. Nothing stands in for words it does not have.
struct DocTile: View {
    let item: DriveItem

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                DriveGlyph(kind: .doc, size: 20, color: DriveColors.docInk)
                Spacer(minLength: Space.s)
                Text(Ago.short(item.modified))
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Palette.faint)
            }
            Spacer(minLength: Space.m)
            Text(item.displayName)
                .font(.callout.weight(.semibold))
                .foregroundStyle(Palette.ink)
                .lineLimit(3)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            PlaceLine(path: item.path, text: item.place, font: .caption)
                .padding(.top, Space.xs)
        }
        .padding(Space.m + 2)
        .frame(width: 150, height: 136, alignment: .topLeading)
        .surface()
        .contentShape(.rect(cornerRadius: Radius.card, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

struct WorkingRow: View {
    let conversation: Conversation
    @Environment(DriveSession.self) private var session

    var body: some View {
        let place = session.glances[conversation.id]?.place ?? conversation.target
        HStack(spacing: Space.m) {
            StatusDot(state: conversation.state, size: 9)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: Space.hair) {
                Text(conversation.displayTitle)
                    .font(.rowTitle)
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                Text(conversation.state == .asking ? "Waiting for your answer" : (conversation.activity ?? conversation.displayTitle))
                    .font(.rowDetail)
                    .foregroundStyle(conversation.state == .asking ? Palette.caution : Palette.muted)
                    .lineLimit(1)
                WorkPlace(path: place, accent: DriveColors.accent(for: place))
                    .padding(.top, Space.hair)
            }
            Spacer(minLength: Space.s)
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Palette.faint)
        }
        .padding(.vertical, Space.xs)
        .contentShape(.rect)
    }
}

/// A document in a list. A book opens over the list; a page is pushed on it.
struct DocLink: View {
    let item: DriveItem
    @Environment(DriveSession.self) private var session

    var body: some View {
        if session.reading.kind(of: item.path) == .book {
            Button { session.reading.open(item.path, title: item.displayName) } label: { DocRow(item: item, showPlace: false).contentShape(.rect) }
                .buttonStyle(.plain)
        } else {
            NavigationLink(value: Route.document(item.path)) { DocRow(item: item, showPlace: false) }
        }
    }
}

/// What a long press on a document offers.
struct DocMenu: View {
    let item: DriveItem
    @Environment(DriveSession.self) private var session

    var body: some View {
        if let client = session.client, !client.isDemo {
            ShareLink(item: client.pageURL(item.path)) { Label("Share link", systemImage: "square.and.arrow.up") }
            Button("Copy link", systemImage: "link") { UIPasteboard.general.url = client.pageURL(item.path) }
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
                        DocLink(item: item)
                            .contextMenu { DocMenu(item: item) }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.paper.ignoresSafeArea())
        .paperTop()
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

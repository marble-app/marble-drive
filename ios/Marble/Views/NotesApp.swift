import SwiftUI

/// A notes app (the drive's note starter, and every note made from it),
/// drawn the way Notes is: a list of the notes with search, and a page to
/// write in. On an iPhone a note opens over the list; on an iPad the list
/// is a sidebar beside the open note.
///
/// The list is the page's own notes read back (a note's first line is its
/// name). Opening a note presses its row in the page's rail, so the page
/// files which note is open the way it always does; making and deleting
/// one press the page's own buttons. Typing goes to the open note through
/// the native text view, keystroke by keystroke, and the page's formatting
/// bar rides above the keyboard.
struct NotesApp: View {
    let node: PageNode
    let engine: PageEngine
    var openInPage: (String?) -> Void

    @Environment(\.docTheme) private var theme
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var query = ""
    /// The note open over the list (iPhone).
    @State private var reading: String?
    /// A note was asked for and the page has not opened it yet.
    @State private var making: Set<String>?

    private var notes: [NoteRow] { node.notes ?? [] }
    private var shown: [NoteRow] {
        let words = query.lowercased().split(separator: " ").map(String.init)
        guard !words.isEmpty else { return notes }
        return notes.filter { note in
            let hay = (note.x ?? "\(note.t) \(note.s ?? "")").lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
    }

    var body: some View {
        Group {
            if sizeClass == .regular {
                HStack(spacing: 0) {
                    list
                        .frame(width: 330)
                    Rectangle().fill(theme.line).frame(width: 0.5).ignoresSafeArea()
                    NoteSheet(node: node, engine: engine, key: node.cur, pushed: false, openInPage: openInPage)
                }
            } else {
                list
                    .navigationDestination(item: $reading) { key in
                        NoteSheet(node: node, engine: engine, key: key, pushed: true, openInPage: openInPage)
                            .background(theme.paper.ignoresSafeArea())
                            .environment(\.docTheme, theme)
                            .tint(theme.accent)
                    }
            }
        }
        .task {
            // The sample drive can open its note by itself, for CI's pictures.
            if sizeClass != .regular, reading == nil, UserDefaults.standard.bool(forKey: "MarbleOpenNote") { reading = node.cur }
        }
        .onChange(of: node.cur) { _, now in
            // The note the page made is open: write in it.
            guard let before = making, let now, !before.contains(now) else { return }
            making = nil
            if sizeClass != .regular { reading = now }
            focus(now)
        }
    }

    private var list: some View {
        let pinned = shown.filter { $0.p == true }
        let rest = shown.filter { $0.p != true }
        return List {
            if !pinned.isEmpty {
                Section {
                    ForEach(pinned) { note in row(note) }
                } header: {
                    Label("Pinned", systemImage: "pin.fill")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(theme.muted)
                        .textCase(nil)
                }
            }
            Section {
                ForEach(rest) { note in row(note) }
            } header: {
                if !pinned.isEmpty {
                    Text("Notes")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(theme.muted)
                        .textCase(nil)
                }
            } footer: {
                Text(count)
                    .font(.footnote)
                    .foregroundStyle(theme.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 6)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(theme.paper.ignoresSafeArea())
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search")
        .overlay {
            if !query.isEmpty && shown.isEmpty {
                ContentUnavailableView.search(text: query)
            }
        }
        .toolbar {
            if node.add != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(action: newNote) { Image(systemName: "square.and.pencil") }
                        .accessibilityLabel("New note")
                }
            }
        }
    }

    private func row(_ note: NoteRow) -> some View {
        Button {
            open(note.key)
        } label: {
            NoteLine(note: note, query: query, current: sizeClass == .regular && note.key == node.cur)
        }
        .buttonStyle(.plain)
        .listRowBackground(sizeClass == .regular && note.key == node.cur ? theme.accent.opacity(0.14) : theme.card)
        .swipeActions(edge: .trailing) {
            if notes.count > 1 {
                Button(role: .destructive) { delete(note.key) } label: { Label("Delete", systemImage: "trash") }
            }
        }
        .contextMenu {
            Button("Open", systemImage: "note.text") { open(note.key) }
            Button("Show in the page", systemImage: "safari") { openInPage(note.key) }
            if notes.count > 1 {
                Button("Delete", systemImage: "trash", role: .destructive) { delete(note.key) }
            }
        }
    }

    private var count: String {
        if !query.isEmpty { return shown.count == 1 ? "1 note found" : "\(shown.count) notes found" }
        return notes.count == 1 ? "1 note" : "\(notes.count) notes"
    }

    private func open(_ key: String) {
        if key != node.cur { Task { await engine.act(key, "open-note") } }
        if sizeClass != .regular { reading = key }
    }

    private func newNote() {
        guard let add = node.add else { return }
        making = Set(notes.map(\.key))
        query = ""
        engine.press(add)
    }

    private func delete(_ key: String) {
        if reading == key { reading = nil }
        Task { await engine.act(key, "drop-note") }
    }

    private func focus(_ key: String) {
        Task {
            // Once the note's lines are drawn.
            try? await Task.sleep(for: .milliseconds(450))
            NotificationCenter.default.post(name: .marbleFocusSurface, object: engine, userInfo: ["host": key])
        }
    }
}

/// A note in the list: its name, then the words that follow it.
private struct NoteLine: View {
    let note: NoteRow
    let query: String
    var current = false
    @Environment(\.docTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: Space.hair + 1) {
            Text(note.title)
                .font(.doc(.body, weight: .medium))
                .foregroundStyle(note.t.isEmpty ? theme.muted : theme.ink)
                .lineLimit(1)
            Text(snippet)
                .font(.subheadline)
                .foregroundStyle(theme.muted)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 4)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(current ? .isSelected : [])
    }

    /// The words after the name; when searching, the stretch that matched.
    private var snippet: String {
        let rest = note.s ?? ""
        let word = query.lowercased().split(separator: " ").first.map(String.init) ?? ""
        if !word.isEmpty, let all = note.x, let hit = all.lowercased().range(of: word) {
            let at = all.distance(from: all.startIndex, to: hit.lowerBound)
            let start = all.index(all.startIndex, offsetBy: max(0, at - 30))
            let cut = all[start...].prefix(160)
            return (at > 30 ? "…" : "") + cut.trimmingCharacters(in: .whitespaces)
        }
        return rest.isEmpty ? "No more words" : rest
    }
}

/// The open note, as a page to write in. Until the page has opened the note
/// asked for, the shape of its lines.
struct NoteSheet: View {
    let node: PageNode
    let engine: PageEngine
    let key: String?
    /// Opened over the list (iPhone) rather than beside it (iPad).
    var pushed = true
    var openInPage: (String?) -> Void

    @Environment(\.docTheme) private var theme
    @Environment(\.dismiss) private var dismiss

    private var ready: Bool { key != nil && key == node.cur }
    private var note: NoteRow? { node.notes?.first { $0.key == key } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if ready, let flow = node.flow {
                    FlowBlock(node: flow, engine: engine, depth: 0, openInPage: openInPage)
                        .environment(\.pageTools, node.tools)
                } else if ready, let c = node.c, !c.isEmpty {
                    Blocks(nodes: c, engine: engine, depth: 0, openInPage: openInPage)
                } else if key == nil {
                    Quiet(title: "No note open", detail: "Choose a note from the list.", symbol: "note.text")
                        .frame(maxWidth: .infinity, minHeight: 300)
                } else {
                    Loading()
                }
            }
            .padding(.horizontal, Space.page + 4)
            .padding(.top, Space.s)
            .padding(.bottom, 160)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(theme.paper.ignoresSafeArea())
        .modifier(PushedTitle(pushed: pushed))
        .toolbar {
            if let key {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Section {
                            Button("Undo", systemImage: "arrow.uturn.backward") { engine.undo() }
                            Button("Redo", systemImage: "arrow.uturn.forward") { engine.redo() }
                        }
                        Button("Show in the page", systemImage: "safari") { openInPage(key) }
                        if (node.notes?.count ?? 0) > 1 {
                            Button("Delete note", systemImage: "trash", role: .destructive) {
                                Task { await engine.act(key, "drop-note") }
                                if pushed { dismiss() }
                            }
                        }
                    } label: {
                        Image(systemName: "ellipsis")
                    }
                    .accessibilityLabel("Note actions")
                }
            }
        }
        .task(id: key) {
            // A note opened from a link or a notification, not the list.
            if let key, key != node.cur { await engine.act(key, "open-note") }
        }
        .accessibilityLabel(note?.title ?? "Note")
    }
}

/// A note opened over the list has a bar of its own with no title, as in
/// Notes; one beside the list leaves the document's bar alone.
private struct PushedTitle: ViewModifier {
    let pushed: Bool
    func body(content: Content) -> some View {
        if pushed {
            content
                .navigationTitle("")
                .navigationBarTitleDisplayMode(.inline)
        } else {
            content
        }
    }
}

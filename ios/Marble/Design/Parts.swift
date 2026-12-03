import SwiftUI

// Small parts the screens share.

/// An agent's state as one dot: the accent while it works, the caution
/// colour when it waits on you, red when it failed, a ring when there is
/// something new to read. Still at rest; nothing pulses.
struct StatusDot: View {
    let state: Conversation.State
    var size: CGFloat = 8

    var body: some View {
        Group {
            switch state {
            case .working: Circle().fill(Palette.accentInk)
            case .asking: Circle().fill(Palette.caution)
            case .failed: Circle().fill(Palette.danger)
            case .unread: Circle().strokeBorder(Palette.accentInk, lineWidth: 1.5)
            case .idle: Circle().strokeBorder(Palette.line, lineWidth: 1.5)
            }
        }
        .frame(width: size, height: size)
        .accessibilityLabel(label)
    }

    private var label: String {
        switch state {
        case .working: return "Working"
        case .asking: return "Waiting for you"
        case .failed: return "Failed"
        case .unread: return "New"
        case .idle: return "Done"
        }
    }
}

/// One sentence in the middle of an empty screen.
struct Quiet: View {
    let title: String
    var detail: String? = nil
    var symbol: String? = nil

    var body: some View {
        ContentUnavailableView {
            if let symbol { Label(title, systemImage: symbol) } else { Text(title) }
        } description: {
            if let detail { Text(detail) }
        }
    }
}

/// The glyph a document gets in lists: by what its name says it is.
enum DocSymbol {
    static func of(_ item: DriveItem) -> String {
        let name = item.displayName.lowercased() + " " + item.path.lowercased()
        let table: [(String, String)] = [
            ("calendar", "calendar"), ("mail", "envelope"), ("board", "rectangle.split.3x1"), ("garden", "leaf"),
            ("trip", "airplane"), ("travel", "airplane"), ("kyoto", "airplane"), ("grocer", "cart"), ("pizza", "fork.knife"),
            ("recipe", "fork.knife"), ("wishlist", "gift"), ("reading", "book"), ("notes", "note.text"), ("note", "note.text"),
            ("paper", "doc.richtext"), ("proposal", "doc.richtext"), ("deck", "rectangle.on.rectangle"), ("slides", "rectangle.on.rectangle"),
            ("chat", "bubble.left.and.bubble.right"), ("agents", "person.2"), ("console", "gauge.with.dots.needle.33percent"),
            ("design", "paintpalette"), ("timeline", "calendar.day.timeline.left"), ("project", "square.stack.3d.up"),
            ("days", "sun.horizon"), ("today", "sun.horizon"), ("drive", "square.grid.2x2"), ("sheet", "tablecells"), ("budget", "chart.bar"),
        ]
        for (word, symbol) in table where name.contains(word) { return symbol }
        return "doc.text"
    }
}

/// A row in a drive list: the drive's mark for it, its name, where it is,
/// when it changed. A document wears the drive's blue; where it sits is said
/// with its folder's colour, as the Drive page says it.
struct DocRow: View {
    let item: DriveItem
    var showPlace = true

    var body: some View {
        HStack(spacing: 12) {
            DriveGlyph(kind: .doc, size: 20, color: DriveColors.docInk)
                .frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.displayName)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                if showPlace {
                    PlaceLine(path: item.path, text: item.place)
                }
            }
            Spacer(minLength: 8)
            Text(Ago.short(item.modified))
                .font(.footnote.monospacedDigit())
                .foregroundStyle(Palette.faint)
        }
        .padding(.vertical, 2)
        .contentShape(.rect)
    }
}

/// Where something is: its folder's mark in the folder's colour, then the path.
struct PlaceLine: View {
    let path: String
    let text: String
    var font: Font = .footnote

    var body: some View {
        HStack(spacing: 5) {
            let folder = (path as NSString).deletingLastPathComponent
            if !folder.isEmpty {
                DriveGlyph(kind: .folder, size: 13, color: DriveColors.folder(folder))
            }
            Text(text)
                .font(font)
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
        }
    }
}

/// A folder row: the filled folder in the folder's own colour.
struct FolderRow: View {
    let item: DriveItem

    var body: some View {
        HStack(spacing: 12) {
            DriveGlyph(kind: .folder, size: 22, color: DriveColors.folder(item.path))
                .frame(width: 28, height: 28)
            Text(item.displayName)
                .font(.body.weight(.medium))
                .foregroundStyle(Palette.ink)
            Spacer()
        }
        .contentShape(.rect)
    }
}

/// Where a screen can be sent: a folder, a document, a conversation, Today.
enum Route: Hashable {
    case folder(String)
    case document(String)
    /// A document's live page, scrolled to one of its parts.
    case place(String, String?)
    case conversation(String)
    case today
}

private struct OpenRouteKey: EnvironmentKey {
    static let defaultValue: (Route) -> Void = { _ in }
}

extension EnvironmentValues {
    /// Pushes a screen on the current tab's stack.
    var openRoute: (Route) -> Void {
        get { self[OpenRouteKey.self] }
        set { self[OpenRouteKey.self] = newValue }
    }
}

/// Symbols for a button the page labels in words.
enum ActionSymbol {
    static func of(_ label: String) -> String? {
        let l = label.lowercased()
        let table: [(String, String)] = [
            ("add", "plus"), ("new", "plus"), ("delete", "trash"), ("remove", "trash"), ("edit", "pencil"), ("share", "square.and.arrow.up"),
            ("search", "magnifyingglass"), ("find", "magnifyingglass"), ("close", "xmark"), ("settings", "gearshape"), ("refresh", "arrow.clockwise"),
            ("update", "arrow.clockwise"), ("check", "checkmark"), ("done", "checkmark"), ("undo", "arrow.uturn.backward"), ("redo", "arrow.uturn.forward"),
            ("copy", "doc.on.doc"), ("download", "arrow.down.circle"), ("upload", "arrow.up.circle"), ("send", "arrow.up"), ("play", "play.fill"),
            ("run", "play.fill"), ("pause", "pause.fill"), ("stop", "stop.fill"), ("filter", "line.3.horizontal.decrease"), ("sort", "arrow.up.arrow.down"),
            ("next", "chevron.right"), ("previous", "chevron.left"), ("back", "chevron.left"), ("more", "ellipsis"), ("menu", "ellipsis"),
            ("pin", "pin"), ("star", "star"), ("save", "square.and.arrow.down"), ("print", "printer"), ("open", "arrow.up.forward.square"),
        ]
        for (word, symbol) in table where l.hasPrefix(word) || l.contains(" \(word)") { return symbol }
        return nil
    }
}

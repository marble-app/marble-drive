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
        HStack(spacing: Space.m) {
            DriveGlyph(kind: .doc, size: 20, color: DriveColors.docInk)
                .frame(width: 28, height: 28)
            VStack(alignment: .leading, spacing: Space.hair) {
                Text(item.displayName)
                    .font(.rowTitle)
                    .foregroundStyle(Palette.ink)
                    .lineLimit(1)
                if showPlace {
                    PlaceLine(path: item.path, text: item.place)
                }
            }
            Spacer(minLength: Space.s)
            Text(Ago.short(item.modified))
                .font(.age)
                .foregroundStyle(Palette.faint)
        }
        .padding(.vertical, showPlace ? Space.hair : Space.xs)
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
        HStack(spacing: Space.m) {
            DriveGlyph(kind: .folder, size: 22, color: DriveColors.folder(item.path))
                .frame(width: 28, height: 28)
            Text(item.displayName)
                .font(.rowTitle)
                .foregroundStyle(Palette.ink)
            Spacer()
        }
        .padding(.vertical, Space.xs)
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
    /// The chats begun on the drive's Chat page, by that page's path.
    case chats(String)
    /// A project on the Projects board, by name.
    case project(String)

    /// A screen that lists things, and so keeps the tab bar.
    var isList: Bool {
        switch self {
        case .folder, .project: return true
        default: return false
        }
    }
}

private struct OpenRouteKey: EnvironmentKey {
    static let defaultValue: (Route) -> Void = { _ in }
}

private struct OpenZoomedKey: EnvironmentKey {
    static let defaultValue: (Route) -> Void = { _ in }
}

private struct ZoomSpaceKey: EnvironmentKey {
    static let defaultValue: Namespace.ID? = nil
}

private struct ChromeScrollKey: EnvironmentKey {
    static let defaultValue: (Bool) -> Void = { _ in }
}

private struct HeadingScrollKey: EnvironmentKey {
    static let defaultValue: (Bool) -> Void = { _ in }
}

extension EnvironmentValues {
    /// Pushes a screen on the current tab's stack.
    var openRoute: (Route) -> Void {
        get { self[OpenRouteKey.self] }
        set { self[OpenRouteKey.self] = newValue }
    }

    /// Pushes a screen that grows out of the card pressed to open it, and
    /// shrinks back into it on the way back (`zoomSource`).
    var openZoomed: (Route) -> Void {
        get { self[OpenZoomedKey.self] }
        set { self[OpenZoomedKey.self] = newValue }
    }

    var zoomSpace: Namespace.ID? {
        get { self[ZoomSpaceKey.self] }
        set { self[ZoomSpaceKey.self] = newValue }
    }

    /// Told when the person reads down a screen (true) or turns back up
    /// (false), so the chrome at its foot can fold out of the way.
    var chromeScroll: (Bool) -> Void {
        get { self[ChromeScrollKey.self] }
        set { self[ChromeScrollKey.self] = newValue }
    }

    /// Told when a screen's own heading has scrolled under the bar (true)
    /// or come back (false), so the bar can take the title over from it.
    var headingScroll: (Bool) -> Void {
        get { self[HeadingScrollKey.self] }
        set { self[HeadingScrollKey.self] = newValue }
    }
}

/// A card a screen grows out of. Only a card: a row pushes as a row does,
/// because a hundred things zooming would be furniture flying, and one card
/// opening into its own screen is the room changing.
struct ZoomSource: ViewModifier {
    let route: Route
    var radius: CGFloat = Radius.card
    @Environment(\.zoomSpace) private var space

    func body(content: Content) -> some View {
        if let space {
            content.matchedTransitionSource(id: route, in: space) { source in
                source.clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
            }
        } else {
            content
        }
    }
}

/// The screen end of `ZoomSource`.
struct ZoomDestination: ViewModifier {
    let route: Route
    let space: Namespace.ID?

    func body(content: Content) -> some View {
        if let space {
            content.navigationTransition(.zoom(sourceID: route, in: space))
        } else {
            content
        }
    }
}

extension View {
    func zoomSource(_ route: Route, radius: CGFloat = Radius.card) -> some View {
        modifier(ZoomSource(route: route, radius: radius))
    }
}

/// The top of a tab is one surface: a single row (the title, small, between
/// the glass buttons) on paper that runs from the screen's edge to the foot
/// of the bar and then fades into the page. What scrolls up goes under the
/// paper rather than showing through it, with no rule and nothing pinned
/// beneath. The title stays in the row: iOS 26 draws a large title under
/// anything laid over the top, so a large one would be covered.
struct PaperTop: ViewModifier {
    /// How tall the fade from paper to clear is.
    static let fade: CGFloat = 20
    /// How far below the bar the fade reaches; the rest of it lies in the
    /// bar's own empty foot. Content at rest starts below this.
    static let reach: CGFloat = 12

    @State private var inset: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .navigationBarTitleDisplayMode(.inline)
            .scrollEdgeEffectHidden(true, for: .top)
            .onGeometryChange(for: CGFloat.self) { $0.safeAreaInsets.top } action: { inset = $0 }
            .overlay(alignment: .top) {
                let height = max(1, inset + Self.reach)
                LinearGradient(stops: [
                    .init(color: Palette.paper, location: 0),
                    .init(color: Palette.paper, location: max(0, inset - (Self.fade - Self.reach)) / height),
                    .init(color: Palette.paper.opacity(0), location: 1),
                ], startPoint: .top, endPoint: .bottom)
                .frame(height: height)
                .ignoresSafeArea(edges: .top)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
    }
}

extension View {
    /// The calm top every tab wears (PaperTop).
    func paperTop() -> some View { modifier(PaperTop()) }
}

/// A row answers a press in colour, on the way down, and never pops.
struct RowPress: ButtonStyle {
    @Environment(\.docTheme) private var theme
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? theme.ink.opacity(0.06) : .clear)
            .animation(Motion.press, value: configuration.isPressed)
    }
}

/// A card is shaped like a thing you can press, so it gives a little, and
/// darkens a shade with it.
struct CardPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .brightness(configuration.isPressed ? -0.02 : 0)
            .animation(configuration.isPressed ? Motion.press : Motion.settle, value: configuration.isPressed)
    }
}

/// Symbols for a button the page labels in words.
enum ActionSymbol {
    static func of(_ label: String) -> String? {
        let l = label.lowercased()
        let table: [(String, String)] = [
            ("add", "plus"), ("new", "plus"), ("delete", "trash"), ("remove", "trash"), ("edit", "pencil"), ("share", "square.and.arrow.up"),
            ("search", "magnifyingglass"), ("find", "magnifyingglass"), ("close", "xmark"), ("settings", "gearshape"), ("refresh", "arrow.clockwise"),
            ("update", "arrow.clockwise"), ("done", "checkmark"), ("undo", "arrow.uturn.backward"), ("redo", "arrow.uturn.forward"),
            ("copy", "doc.on.doc"), ("download", "arrow.down.circle"), ("upload", "arrow.up.circle"), ("send", "arrow.up"), ("play", "play.fill"),
            ("run", "play.fill"), ("pause", "pause.fill"), ("stop", "stop.fill"), ("filter", "line.3.horizontal.decrease"), ("sort", "arrow.up.arrow.down"),
            ("next", "chevron.right"), ("previous", "chevron.left"), ("back", "chevron.left"), ("more", "ellipsis"), ("menu", "ellipsis"),
            ("pin", "pin"), ("star", "star"), ("save", "square.and.arrow.down"), ("print", "printer"), ("open", "arrow.up.forward.square"),
        ]
        // "Check" ticks something off; "Check the price" looks something up.
        if l == "check" || l.hasPrefix("check off") { return "checkmark" }
        // Whole words: "Address" adds nothing, "Notes on running" runs nothing.
        // And what it does comes first: "Find the new label" finds. The last
        // word counts as well in a label of two ("Load more").
        let said = l.split { !$0.isLetter }.map(String.init)
        let words = Set(said.count <= 2 ? said : Array(said.prefix(1)))
        for (word, symbol) in table where words.contains(word) { return symbol }
        return nil
    }
}

import Foundation

/// One of the drive's apps (`GET /drive/settings`): a page its person runs the
/// drive with, and the mark the page wears in a browser's tab.
struct DriveApp: Decodable, Identifiable, Hashable {
    let path: String
    let name: String
    /// The page's own icon as a `data:` address, when it has one.
    let icon: String?
    /// A drawing the web names for a page with no mark of its own.
    let glyph: String?

    var id: String { path }

    enum CodingKeys: String, CodingKey { case path, name, icon, glyph }

    init(path: String, name: String, icon: String? = nil, glyph: String? = nil) {
        self.path = path
        self.name = name
        self.icon = icon
        self.glyph = glyph
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        path = try c.decode(String.self, forKey: .path)
        name = (try? c.decode(String.self, forKey: .name)) ?? path.split(separator: "/").last.map(String.init) ?? path
        icon = try? c.decode(String.self, forKey: .icon)
        glyph = try? c.decode(String.self, forKey: .glyph)
    }

    /// Where an app opens on the phone. The ones the phone draws itself open
    /// there; any other is its page.
    enum Door: Equatable {
        case tab(RootTab)
        case screen(Route)
    }

    func door(day: DayAnswer?) -> Door {
        if path == day?.path || path == day?.day?.path { return .screen(.today) }
        switch own {
        case "drive": return .tab(.drive)
        case "Agents": return .tab(.agents)
        case "Projects": return .tab(.projects)
        case "Chat": return .screen(.chats(path))
        default: return .screen(.document(path))
        }
    }

    /// What it is called here. The web calls its Chat page Home, which on the
    /// phone is the page this is listed on.
    var label: String { own == "Chat" && name == "Home" ? "Chat" : name }

    /// The page's name when it is one the drive came with, at the top or in
    /// the folder apps are kept in. A person's own "Trips/Projects" is theirs.
    private var own: String? {
        let parts = path.split(separator: "/").map(String.init)
        if parts.count == 1 { return parts[0] }
        return parts.count == 2 && ["Apps", "System"].contains(parts[0]) ? parts[1] : nil
    }

    /// The system's symbol while a mark is drawn, or when there is none.
    var symbol: String {
        switch (own ?? "", glyph ?? "") {
        case ("Chat", _), (_, "chat"): return "bubble.left"
        case ("Agents", _), (_, "agents"): return "sparkles"
        case ("Projects", _), (_, "projects"): return "square.stack.3d.up"
        case (_, "home"): return "house"
        case (_, "day"): return "sun.max"
        case (_, "machines"): return "desktopcomputer"
        case (_, "automations"): return "clock.arrow.2.circlepath"
        case (_, "board"): return "scribble"
        case (_, "console"): return "terminal"
        case (_, "folder"): return "folder"
        default: return "doc.text"
        }
    }
}

extension Conversation {
    /// The chats begun on the Chat page at `path`, newest first, without the
    /// runs the drive starts there by itself.
    static func chats(_ all: [Conversation], on path: String) -> [Conversation] {
        all.filter { $0.target == path && !($0.title ?? "").hasPrefix("Kept alive") }
            .sorted { ($0.updatedAt ?? .distantPast) > ($1.updatedAt ?? .distantPast) }
    }
}

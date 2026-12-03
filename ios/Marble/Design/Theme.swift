import SwiftUI
import UIKit

// The drive's Design System, as the app wears it. The frame is Apple's own
// (navigation bars, tab bar, sheets, the system's materials and symbols); the
// colours are the drive's: near-black ink and one dusty blue, on white, the
// paper Apple's own apps put content on, so the blue and the ink read crisp
// on a phone. The drive's warm greys stay for what is set off from the page
// (a well, a code block, a chip), and its blue soft is a step deeper so a
// bubble still shows on white. Dark is the drive's paper, unlit. A document
// brings its own paper and accent, and the screen it is drawn on takes them,
// so the frame and the page read as one.

enum Palette {
    static let paper = Color(light: 0xFFFFFF, dark: 0x16181A)
    static let paper2 = Color(light: 0xF3F1EA, dark: 0x1E2124)
    static let paper3 = Color(light: 0xECEAE1, dark: 0x262A2E)
    static let well = Color(light: 0xEFECE3, dark: 0x101214)
    static let card = Color(light: 0xFFFFFF, dark: 0x1C1F22)
    static let ink = Color(light: 0x111111, dark: 0xE8E6E1)
    static let muted = Color(light: 0x5A5A5A, dark: 0xA3A7AB)
    static let faint = Color(light: 0x8A8A8A, dark: 0x71767A)
    static let line = Color(light: 0xE6E2D8, dark: 0x272C30)
    static let accent = Color(light: 0x9BB6CF, dark: 0x7FA8C9)
    static let accentSoft = Color(light: 0xE8EEF3, dark: 0x1D2932)
    static let accentInk = Color(light: 0x738698, dark: 0x9DC0DC)
    static let danger = Color(light: 0xB4533E, dark: 0xE08A74)
    static let caution = Color(light: 0xA07A2C, dark: 0xD9B25E)

    /// The drive's folder family: one muted colour per realm.
    static func realm(_ folder: String) -> Color {
        let name = folder.split(separator: "/").first.map { String($0).lowercased() } ?? ""
        switch name {
        case "research", "reading": return Color(light: 0x5E8A6A, dark: 0x8FBF9C)
        case "fun", "life", "home": return Color(light: 0xB0694C, dark: 0xD9997E)
        case "travel", "trips": return Color(light: 0x4F7EA8, dark: 0x8DB6DA)
        case "notes and sketches", "marble": return Color(light: 0x6D7783, dark: 0xA8B2BD)
        case "ai2", "ucsd", "msr", "portfolio": return Color(light: 0x8A7A4E, dark: 0xCDB884)
        default: return accentInk
        }
    }
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }

    /// "#rgb", "#rrggbb" or "#rrggbbaa", as the page's tokens are written.
    init?(css: String?) {
        guard let ui = UIColor(css: css) else { return nil }
        self.init(uiColor: ui)
    }
}

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }

    convenience init?(css: String?) {
        guard var s = css?.trimmingCharacters(in: .whitespaces), s.hasPrefix("#") else { return nil }
        s.removeFirst()
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        guard s.count == 6 || s.count == 8, let value = UInt64(s, radix: 16) else { return nil }
        if s.count == 8 {
            self.init(red: CGFloat((value >> 24) & 0xFF) / 255, green: CGFloat((value >> 16) & 0xFF) / 255, blue: CGFloat((value >> 8) & 0xFF) / 255, alpha: CGFloat(value & 0xFF) / 255)
        } else {
            self.init(hex: UInt32(value))
        }
    }

    var luminance: CGFloat {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
}

/// A document's own look, read off its live page.
struct DocTheme: Equatable {
    var paper: Color
    var card: Color
    var ink: Color
    var muted: Color
    var line: Color
    var accent: Color
    var serif: Bool
    var dark: Bool

    static let drive = DocTheme(paper: Palette.paper, card: Palette.card, ink: Palette.ink, muted: Palette.muted, line: Palette.line, accent: Palette.accentInk, serif: false, dark: false)

    init(paper: Color, card: Color, ink: Color, muted: Color, line: Color, accent: Color, serif: Bool, dark: Bool) {
        self.paper = paper
        self.card = card
        self.ink = ink
        self.muted = muted
        self.line = line
        self.accent = accent
        self.serif = serif
        self.dark = dark
    }

    init(_ tokens: PageTokens?) {
        let paperUI = UIColor(css: tokens?.paper)
        let dark = (paperUI?.luminance ?? 1) < 0.4
        let inkColour: Color = Color(css: tokens?.ink) ?? (dark ? Color(light: 0xE8E6E1, dark: 0xE8E6E1) : Color(light: 0x111111, dark: 0x111111))
        paper = paperUI.map { Color(uiColor: $0) } ?? Palette.paper
        // A card is one step off the paper, toward the light in light and
        // away from it in dark, when the page names none.
        card = Color(css: tokens?.card) ?? (dark ? Color.white.opacity(0.06) : Color.white)
        ink = inkColour
        muted = Color(css: tokens?.muted) ?? inkColour.opacity(0.62)
        line = Color(css: tokens?.line) ?? inkColour.opacity(0.12)
        accent = Color(css: tokens?.accent) ?? Palette.accentInk
        serif = tokens?.font == "serif"
        self.dark = dark
    }

    var scheme: ColorScheme { dark ? .dark : .light }
}

private struct DocThemeKey: EnvironmentKey {
    static let defaultValue = DocTheme.drive
}

extension EnvironmentValues {
    var docTheme: DocTheme {
        get { self[DocThemeKey.self] }
        set { self[DocThemeKey.self] = newValue }
    }
}

// MARK: - Type

extension Font {
    /// A document's reading text: the system serif (New York) for a page set
    /// in a serif, the system sans otherwise. Both follow Dynamic Type.
    static func doc(_ style: Font.TextStyle, serif: Bool, weight: Font.Weight = .regular) -> Font {
        .system(style, design: serif ? .serif : .default, weight: weight)
    }
}

// MARK: - Time

enum Ago {
    static func short(_ date: Date?) -> String {
        guard let date else { return "" }
        let seconds = Date().timeIntervalSince(date)
        if seconds < 45 { return "now" }
        if seconds < 3600 { return "\(Int(seconds / 60))m" }
        if seconds < 86400 { return "\(Int(seconds / 3600))h" }
        if seconds < 86400 * 7 { return "\(Int(seconds / 86400))d" }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }

    static func long(_ date: Date?) -> String {
        guard let date else { return "" }
        return date.formatted(.relative(presentation: .named, unitsStyle: .wide))
    }
}

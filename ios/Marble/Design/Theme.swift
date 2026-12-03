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
//
// One face: the system sans, everywhere, pages included. A page set in a
// serif on the web still reads in the sans here, because on a phone the
// app is one surface and two faces made every screen look like a different
// app. Weight and size carry the hierarchy, as they do in Apple's own apps.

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
    var dark: Bool

    static let drive = DocTheme(paper: Palette.paper, card: Palette.card, ink: Palette.ink, muted: Palette.muted, line: Palette.line, accent: Palette.accentInk, dark: false)

    init(paper: Color, card: Color, ink: Color, muted: Color, line: Color, accent: Color, dark: Bool) {
        self.paper = paper
        self.card = card
        self.ink = ink
        self.muted = muted
        self.line = line
        self.accent = accent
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

// Five sizes do all the work, each a Dynamic Type style so the reader's text
// size moves them together. Weights are three, as on the web: regular for
// context, medium for anything that names a thing, semibold for a heading or
// the chosen one. Bold is for the navigation bar's large title alone.

extension Font {
    /// A document's text in a Dynamic Type style: always the system sans.
    static func doc(_ style: Font.TextStyle, weight: Font.Weight = .regular) -> Font {
        .system(style, weight: weight)
    }

    /// A screen's own big title where the bar does not draw it (a day's
    /// title, a story screen): large, semibold, set tight.
    static let display = Font.system(.largeTitle, weight: .semibold)
    /// What heads a group of rows on a screen: "Recent", "Needs you".
    static let sectionTitle = Font.system(.title3, weight: .semibold)
    /// What a row is called.
    static let rowTitle = Font.system(.body, weight: .medium)
    /// A line under a row's name, or a card's.
    static let rowDetail = Font.system(.subheadline)
    /// Where a thing is and when it changed.
    static let meta = Font.system(.footnote)
    /// Ages in a column: tabular, so the right edge stays straight.
    static let age = Font.system(.footnote).monospacedDigit()
}

/// Tightening for type set large, as the system does for its own titles.
enum Tracking {
    static let display: CGFloat = -0.6
    static let title: CGFloat = -0.3
}

// MARK: - Space

// One scale, in points. A screen's content sits 16 from its edges, the same
// margin the navigation bar's large title keeps, so the title and the first
// word under it line up. Rows pad 12 tall; cards 16 in; groups are 28 apart
// and what is inside one 12 apart, so what belongs together reads together.

enum Space {
    static let hair: CGFloat = 2
    static let xs: CGFloat = 4
    static let s: CGFloat = 8
    static let m: CGFloat = 12
    static let l: CGFloat = 16
    static let xl: CGFloat = 20
    static let group: CGFloat = 28
    /// From a screen's edge to its content.
    static let page: CGFloat = 16
    /// The widest a column of reading gets on an iPad.
    static let measure: CGFloat = 720
    /// What a bar floating at the foot of a screen leaves under the content.
    static let underBar: CGFloat = 96
}

// MARK: - Shape

// Corners say what a thing is: 8 a small control, 12 a field or an answer,
// 16 a card, 22 a bar or sheet that floats, a capsule a pill. Always
// continuous, the squircle iOS draws its own corners with.

enum Radius {
    static let control: CGFloat = 8
    static let field: CGFloat = 12
    static let card: CGFloat = 16
    static let float: CGFloat = 22
}

extension Shape where Self == RoundedRectangle {
    static func marble(_ radius: CGFloat) -> RoundedRectangle { RoundedRectangle(cornerRadius: radius, style: .continuous) }
}

/// A card on the page: the card colour, a hairline all the way round, the
/// card's corner. One weight and one colour, never a coloured edge.
struct Surface: ViewModifier {
    var fill: Color = Palette.card
    var line: Color = Palette.line
    var radius: CGFloat = Radius.card

    func body(content: Content) -> some View {
        content
            .background(fill, in: .marble(radius))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(line, lineWidth: 0.5))
    }
}

extension View {
    func surface(_ fill: Color = Palette.card, line: Color = Palette.line, radius: CGFloat = Radius.card) -> some View {
        modifier(Surface(fill: fill, line: line, radius: radius))
    }
}

// MARK: - Motion

// The web's three curves and its clocks, as springs where a thing settles.
// A press answers in 100 ms, in colour; colour changes take 200; what
// arrives or folds settles on one critically damped spring (response .34),
// so nothing overshoots; one state of a screen becoming the next takes the
// room's longer spring. Every spring is interruptible: a new target starts
// from where the thing is and how fast it is moving.

enum Motion {
    /// The instant a press registers.
    static let press = Animation.easeOut(duration: 0.1)
    /// Colour, a tint, a fade.
    static let colour = Animation.timingCurve(0.22, 0.61, 0.36, 1, duration: 0.2)
    /// What arrives, folds, opens or moves into place.
    static let settle = Animation.spring(response: 0.34, dampingFraction: 1)
    /// One state of the screen becoming the next.
    static let room = Animation.spring(response: 0.52, dampingFraction: 1)
    /// A view switch: the big regions crossfade.
    static let crossfade = Animation.easeInOut(duration: 0.15)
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

import SwiftUI
import UIKit

/// How a book is set. Every field but the last three is kept on the book's
/// own body in the drive (`data-size`, `data-face`, …), in the web reader's
/// words, so the iPad and the web open the book as the phone left it.
struct ReadingPrefs: Equatable {
    var size = 0            // a step, -2…5, as the web reader counts them
    var face = "serif"      // serif news garamond source crimson alegreya lora sans
    var theme = "auto"      // auto light paper dark
    var flow = "paged"      // paged scroll
    var spacing = 1         // 0 tight, 1 normal, 2 loose
    // On this phone only.
    var turn = "slide"      // slide curl
    var showWhere = false   // a quiet line under the page
    var keepAwake = true

    static let sizes = -2...5

    init() {}

    init(book: Book) {
        size = Int(book.setting("size") ?? "") ?? 0
        face = book.setting("face").flatMap { Face.named($0) == nil ? nil : $0 } ?? "serif"
        theme = ["auto", "light", "paper", "dark"].contains(book.setting("theme") ?? "") ? book.setting("theme")! : "auto"
        flow = book.setting("flow") == "scroll" ? "scroll" : "paged"
        spacing = Int(book.setting("spacing") ?? "") ?? 1
        loadLocal()
    }

    /// What the file holds, as its body attributes.
    var fileAttributes: [String: String] {
        ["data-size": String(size), "data-face": face, "data-theme": theme, "data-flow": flow, "data-spacing": String(spacing)]
    }

    mutating func loadLocal() {
        let d = UserDefaults.standard
        turn = d.string(forKey: "reader.turn") ?? "slide"
        showWhere = d.bool(forKey: "reader.showWhere")
        keepAwake = d.object(forKey: "reader.keepAwake") as? Bool ?? true
    }

    func saveLocal() {
        let d = UserDefaults.standard
        d.set(turn, forKey: "reader.turn")
        d.set(showWhere, forKey: "reader.showWhere")
        d.set(keepAwake, forKey: "reader.keepAwake")
    }

    /// The reading size in points: 17 on a phone, as the web sets it, and a
    /// step per size; each face carries its own step so their lowercase
    /// stands as tall as the others'.
    func pointSize(wide: Bool) -> CGFloat {
        let base: CGFloat = wide ? 19 : 17
        let steps: [Int: CGFloat] = [-2: 0.82, -1: 0.91, 0: 1, 1: 1.1, 2: 1.21, 3: 1.33, 4: 1.48, 5: 1.64]
        return (base * (steps[size] ?? 1) * (Face.named(face)?.step ?? 1)).rounded(toPlaces: 2)
    }

    var lineHeight: CGFloat { [0: 1.42, 1: 1.6, 2: 1.85][spacing] ?? 1.6 }
}

extension CGFloat {
    func rounded(toPlaces p: Int) -> CGFloat { let m = pow(10, CGFloat(p)); return (self * m).rounded() / m }
}

/// The reading faces. They come with the app, the same eight the web reader
/// carries in every book.
struct Face: Identifiable {
    let id: String
    let name: String
    let family: String   // the PostScript prefix
    let step: CGFloat

    static let all: [Face] = [
        Face(id: "serif", name: "Literata", family: "Literata", step: 0.96),
        Face(id: "news", name: "Newsreader", family: "Newsreader", step: 1.05),
        Face(id: "garamond", name: "Garamond", family: "EBGaramond", step: 1.14),
        Face(id: "source", name: "Source Serif", family: "SourceSerif4", step: 0.99),
        Face(id: "crimson", name: "Crimson", family: "CrimsonPro", step: 1.12),
        Face(id: "alegreya", name: "Alegreya", family: "Alegreya", step: 1.06),
        Face(id: "lora", name: "Lora", family: "Lora", step: 0.95),
        Face(id: "sans", name: "Figtree", family: "Figtree", step: 0.97),
    ]

    static func named(_ id: String) -> Face? { all.first { $0.id == id } }

    func font(_ size: CGFloat, bold: Bool = false, italic: Bool = false) -> UIFont {
        // Source Serif's files keep Adobe's own style names.
        let adobe = family == "SourceSerif4"
        let style = bold ? (italic ? (adobe ? "SemiboldIt" : "SemiBoldItalic") : (adobe ? "Semibold" : "SemiBold")) : (italic ? (adobe ? "It" : "Italic") : "Regular")
        if let f = UIFont(name: "\(family)-\(style)", size: size) { return f }
        var traits: UIFontDescriptor.SymbolicTraits = []
        if bold { traits.insert(.traitBold) }
        if italic { traits.insert(.traitItalic) }
        let base = UIFont.systemFont(ofSize: size).fontDescriptor.withDesign(id == "sans" ? .default : .serif) ?? UIFont.systemFont(ofSize: size).fontDescriptor
        return UIFont(descriptor: base.withSymbolicTraits(traits) ?? base, size: size)
    }
}

/// The page's colours. White, the drive's paper for long evenings, and the
/// drive's unlit dark, as the web reader has them.
struct PageTheme: Equatable {
    let page: UIColor
    let ink: UIColor
    let muted: UIColor
    let faint: UIColor
    let line: UIColor
    let mark: UIColor
    let accent: UIColor
    let select: UIColor
    let dark: Bool

    static let white = PageTheme(page: UIColor(hex: 0xFFFFFF), ink: UIColor(hex: 0x1B1B1A), muted: UIColor(hex: 0x5A5A5A), faint: UIColor(hex: 0x8A8A8A), line: UIColor(hex: 0xE6E2D8), mark: UIColor(hex: 0xF8EBB5), accent: UIColor(hex: 0x738698), select: UIColor(hex: 0x9BB6CF, alpha: 0.45), dark: false)
    static let paper = PageTheme(page: UIColor(hex: 0xF6EFE0), ink: UIColor(hex: 0x2F2A22), muted: UIColor(hex: 0x6B6152), faint: UIColor(hex: 0x8F8574), line: UIColor(hex: 0xE4D9C3), mark: UIColor(hex: 0xECD98F), accent: UIColor(hex: 0x738698), select: UIColor(hex: 0x9BB6CF, alpha: 0.45), dark: false)
    static let night = PageTheme(page: UIColor(hex: 0x16181A), ink: UIColor(hex: 0xDCD9D3), muted: UIColor(hex: 0xA3A7AB), faint: UIColor(hex: 0x71767A), line: UIColor(hex: 0x272C30), mark: UIColor(hex: 0x4A4026), accent: UIColor(hex: 0x9DC0DC), select: UIColor(hex: 0x7FA8C9, alpha: 0.38), dark: true)

    static func named(_ name: String, system dark: Bool) -> PageTheme {
        switch name {
        case "light": return .white
        case "paper": return .paper
        case "dark": return .night
        default: return dark ? .night : .white
        }
    }

    var scheme: ColorScheme { dark ? .dark : .light }
}

/// The frame's own colours, the drive's Design System's.
enum Palette {
    static let paper = Color(light: 0xFFFFFF, dark: 0x16181A)
    static let paper2 = Color(light: 0xF3F1EA, dark: 0x1E2124)
    static let card = Color(light: 0xFFFFFF, dark: 0x1C1F22)
    static let ink = Color(light: 0x111111, dark: 0xE8E6E1)
    static let muted = Color(light: 0x5A5A5A, dark: 0xA3A7AB)
    static let faint = Color(light: 0x8A8A8A, dark: 0x71767A)
    static let line = Color(light: 0xE6E2D8, dark: 0x272C30)
    static let accentInk = Color(light: 0x738698, dark: 0x9DC0DC)
    static let danger = Color(light: 0xB4533E, dark: 0xE08A74)
}

extension Color {
    init(light: UInt32, dark: UInt32) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

/// The fonts in the app's bundle, made known to the system once.
enum Fonts {
    static func register() {
        let urls = (Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: nil) ?? [])
            + (Bundle.main.urls(forResourcesWithExtension: "ttf", subdirectory: "Fonts") ?? [])
        guard !urls.isEmpty else { return }
        CTFontManagerRegisterFontURLs(urls as CFArray, .process, true, nil)
    }
}

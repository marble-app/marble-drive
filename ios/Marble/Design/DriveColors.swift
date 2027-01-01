import Observation
import SwiftUI
import UIKit

// The drive's colours for its folders and documents, as its own Drive page
// draws them (drive.mrbl): a folder wears the tint chosen for it from the row
// menu (the longest matching path in #folder-tints wins, so a colour on
// Research/Field beats one on Research), else its realm's colour (Research is
// green three levels deep), else plain grey. A document keeps the drive's
// own blue, whatever folder it is in. After dark, a folder is never darker
// than a mid tone, its hue kept (the grid's oklch(max(l, .62)) rule), so a
// folder tinted near black does not vanish into the paper.
//
// The same colour marks an agent's work: a conversation editing a page in
// Acme wears Acme's pink, one in the drive at large the drive's blue.

@MainActor
@Observable
final class DriveTints {
    static let shared = DriveTints()

    /// A folder's path and the tint chosen for it, `#rrggbb`.
    private(set) var tints: [String: String] = [:]
    @ObservationIgnored var checkedAt: Date = .distantPast
    @ObservationIgnored private var key = "drive.tints"

    init() {}

    /// Which drive the tints are for: each keeps its own.
    func use(drive: String) {
        key = "drive.tints." + drive
        tints = (UserDefaults.standard.dictionary(forKey: key) as? [String: String]) ?? [:]
        checkedAt = .distantPast
    }

    func update(_ next: [String: String]) {
        checkedAt = Date()
        guard next != tints else { return }
        tints = next
        UserDefaults.standard.set(next, forKey: key)
    }

    func forget() {
        tints = [:]
        checkedAt = .distantPast
    }

    /// The tint on this path or the nearest folder above it.
    func tint(for path: String) -> String? {
        var best: String?
        var length = -1
        for (folder, hex) in tints where path == folder || path.hasPrefix(folder + "/") {
            if folder.count > length {
                best = hex
                length = folder.count
            }
        }
        return best
    }

    /// The tints the Drive page keeps, read off its source: the rows of its
    /// hidden `#folder-tints` list. The first row for a path is the one the
    /// page uses. Nil when the page is not a Marble page at all (a tunnel's
    /// error, a drive waking up): that says nothing about the tints.
    nonisolated static func parse(_ source: String) -> [String: String]? {
        guard source.contains("data-marble") else { return nil }
        guard let open = source.range(of: "id=\"folder-tints\"") else { return [:] }
        let tail = source[open.upperBound...]
        let end = tail.range(of: "</ul>")?.lowerBound ?? tail.endIndex
        let list = String(tail[..<end])
        var out: [String: String] = [:]
        let tag = try? NSRegularExpression(pattern: "<[a-z]+\\b[^>]*>", options: [.caseInsensitive])
        let ns = list as NSString
        for match in tag?.matches(in: list, range: NSRange(location: 0, length: ns.length)) ?? [] {
            let element = ns.substring(with: match.range)
            guard let path = attribute("data-path", in: element), let hex = attribute("data-tint", in: element) else { continue }
            let tidy = hex.trimmingCharacters(in: .whitespaces).lowercased()
            guard tidy.range(of: "^#[0-9a-f]{6}$", options: .regularExpression) != nil, !path.isEmpty, out[path] == nil else { continue }
            out[path] = tidy
        }
        return out
    }

    nonisolated private static func attribute(_ name: String, in element: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "\(name)=\"([^\"]*)\"") else { return nil }
        let ns = element as NSString
        guard let m = regex.firstMatch(in: element, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return decodeEntities(ns.substring(with: m.range(at: 1)))
    }

    nonisolated static func decodeEntities(_ s: String) -> String {
        guard s.contains("&") else { return s }
        var out = s
        let named = ["&amp;": "&", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&lt;": "<", "&gt;": ">", "&rsquo;": "’", "&nbsp;": " "]
        for (k, v) in named { out = out.replacingOccurrences(of: k, with: v) }
        return out
    }
}

enum DriveColors {
    /// The drive's own blue: every document, and work that belongs to no folder.
    static let docInk = Color(light: 0x738698, dark: 0x9DC0DC)
    /// A folder no one has coloured.
    static let plainFolder = Color(light: 0x5A5A5A, dark: 0xA3A7AB)

    /// Top-level folders that wear an identity until someone tints them.
    static let realms: [String: (light: UInt32, dark: UInt32)] = [
        "Research": (0x2F6F5B, 0x6FBFA2),
        "Fun": (0xC45C3E, 0xE08A6A),
        "Bryan's Days": (0x6F8F7D, 0x8FB09A),
        "Marble": (0x7E91A3, 0x9BB0C0),
        "Travel": (0x3D6B8A, 0x7AA0B8),
    ]

    /// Pages that are the drive itself, not work in a folder.
    static let system: Set<String> = ["drive", "Agents", "Chat", "Board", "Console", "Design System", "Design Don'ts", "Projects"]

    /// Whether a page is one of those: at the drive's top, or in the Apps or
    /// System folder there once they are sorted (server/own-pages.js).
    static func isSystem(_ path: String) -> Bool { system.contains(ownName(path)) }

    static func ownName(_ path: String) -> String {
        for folder in ["Apps/", "System/"] where path.hasPrefix(folder) { return String(path.dropFirst(folder.count)) }
        return path
    }

    /// A folder's colour: its tint, its realm's, or grey.
    @MainActor
    static func folder(_ path: String) -> Color {
        if let hex = DriveTints.shared.tint(for: path), let ui = UIColor(css: hex) { return lifted(ui) }
        if let realm = realm(path) { return realm }
        return plainFolder
    }

    /// The colour of work in a place: the folder's own when it has one,
    /// the drive's blue otherwise.
    @MainActor
    static func accent(for path: String?) -> Color {
        guard let path, !path.isEmpty, !isSystem(path) else { return docInk }
        if let hex = DriveTints.shared.tint(for: path), let ui = UIColor(css: hex) { return lifted(ui) }
        if let realm = realm(path) { return realm }
        return docInk
    }

    /// Whether a place has a colour of its own (a tint or a realm).
    @MainActor
    static func hasColour(_ path: String?) -> Bool {
        guard let path, !path.isEmpty, !isSystem(path) else { return false }
        return DriveTints.shared.tint(for: path) != nil || realm(path) != nil
    }

    private static func realm(_ path: String) -> Color? {
        // The first folder, or the one under it where work has a folder of its own.
        guard let pair = path.split(separator: "/").prefix(2).lazy.compactMap({ realms[String($0)] }).first else { return nil }
        return lifted(light: UIColor(hex: pair.light), dark: UIColor(hex: pair.dark))
    }

    /// One colour in light, lifted to a mid tone at least after dark.
    static func lifted(_ ui: UIColor) -> Color {
        lifted(light: ui, dark: ui)
    }

    static func lifted(light: UIColor, dark: UIColor) -> Color {
        let up = dark.oklabLifted(to: 0.62)
        return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? up : light })
    }

    /// The soft wash a card in this colour sits on: the drive's realm paper,
    /// a few parts of the colour in the card.
    static func wash(_ accent: Color, amount: CGFloat = 0.07) -> Color {
        Color(uiColor: UIColor { traits in
            let a = UIColor(accent).resolvedColor(with: traits)
            let card = UIColor(Palette.card).resolvedColor(with: traits)
            return a.mixed(into: card, traits.userInterfaceStyle == .dark ? amount * 1.4 : amount)
        })
    }
}

extension UIColor {
    /// This colour with its OKLab lightness raised to at least `minimum`,
    /// hue and chroma kept: CSS's oklch(from c max(l, minimum) c h).
    func oklabLifted(to minimum: CGFloat) -> UIColor {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, alpha: CGFloat = 0
        guard getRed(&r, green: &g, blue: &b, alpha: &alpha) else { return self }
        func linear(_ x: CGFloat) -> Double { let v = Double(x); return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        let lr = linear(r), lg = linear(g), lb = linear(b)
        let l = cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
        let m = cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
        let s = cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
        let lightness = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
        let a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
        let bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
        guard lightness < Double(minimum) else { return self }
        let L = Double(minimum)
        let l2 = L + 0.3963377774 * a + 0.2158037573 * bb
        let m2 = L - 0.1055613458 * a - 0.0638541728 * bb
        let s2 = L - 0.0894841775 * a - 1.2914855480 * bb
        let l3 = l2 * l2 * l2, m3 = m2 * m2 * m2, s3 = s2 * s2 * s2
        func gamma(_ x: Double) -> CGFloat {
            let v = x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1 / 2.4) - 0.055
            return CGFloat(min(1, max(0, v)))
        }
        return UIColor(
            red: gamma(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
            green: gamma(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
            blue: gamma(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3),
            alpha: alpha
        )
    }

    /// `#rrggbb`, for a page that wants the colour as CSS.
    var cssHex: String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        getRed(&r, green: &g, blue: &b, alpha: &a)
        return String(format: "#%02x%02x%02x", Int(round(min(1, max(0, r)) * 255)), Int(round(min(1, max(0, g)) * 255)), Int(round(min(1, max(0, b)) * 255)))
    }
}

/// The Drive page's own marks: a document is a small window, a folder the
/// filled folder, drawn on its 16-point grid.
struct DriveGlyph: View {
    enum Kind { case doc, folder }

    let kind: Kind
    var size: CGFloat = 18
    let color: Color

    var body: some View {
        Canvas { context, canvas in
            let s = canvas.width / 16
            switch kind {
            case .doc:
                let frame = CGRect(x: 2.2 * s, y: 2.7 * s, width: 11.6 * s, height: 10.6 * s)
                context.stroke(Path(roundedRect: frame, cornerRadius: 2.1 * s), with: .color(color), lineWidth: 1.3 * s)
                var bar = Path()
                bar.move(to: CGPoint(x: 2.2 * s, y: 6.2 * s))
                bar.addLine(to: CGPoint(x: 13.8 * s, y: 6.2 * s))
                context.stroke(bar, with: .color(color), lineWidth: 1.3 * s)
                context.fill(Path(ellipseIn: CGRect(x: 3.82 * s, y: 3.67 * s, width: 1.56 * s, height: 1.56 * s)), with: .color(color))
            case .folder:
                context.fill(Self.folder(scale: s), with: .color(color))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    /// The folder: a tab on the left, the body below it, every corner round.
    static func folder(scale s: CGFloat) -> Path {
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * s, y: y * s) }
        var path = Path()
        path.move(to: p(2.4, 3.404))
        path.addArc(tangent1End: p(6.096, 3.404), tangent2End: p(6.096, 5.702), radius: 0.9 * s)
        path.addArc(tangent1End: p(6.096, 5.702), tangent2End: p(14.5, 5.702), radius: 0.8 * s)
        path.addArc(tangent1End: p(14.5, 5.702), tangent2End: p(14.5, 12.596), radius: 1.15 * s)
        path.addArc(tangent1End: p(14.5, 12.596), tangent2End: p(1.5, 12.596), radius: 1.15 * s)
        path.addArc(tangent1End: p(1.5, 12.596), tangent2End: p(1.5, 3.404), radius: 1.15 * s)
        path.addArc(tangent1End: p(1.5, 3.404), tangent2End: p(6.096, 3.404), radius: 0.9 * s)
        path.closeSubpath()
        return path
    }
}

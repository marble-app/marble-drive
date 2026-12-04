import SwiftUI
import UIKit

// The drive's colours, as the app and its widgets wear them (Theme.swift
// says why). Kept apart from the rest of the theme so the widget extension
// can share them without the app's page engine.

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

extension UIColor {
    /// The colour as 0xRRGGBB, in the given scheme.
    func hexValue(dark: Bool = false) -> UInt32 {
        let resolved = resolvedColor(with: UITraitCollection(userInterfaceStyle: dark ? .dark : .light))
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        resolved.getRed(&r, green: &g, blue: &b, alpha: &a)
        func byte(_ v: CGFloat) -> UInt32 { UInt32(max(0, min(255, (v * 255).rounded()))) }
        return (byte(r) << 16) | (byte(g) << 8) | byte(b)
    }
}

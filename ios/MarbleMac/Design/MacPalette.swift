import AppKit
import SwiftUI

// The drive's colours on a Mac: the same values as the iPhone's Palette.swift,
// resolved by AppKit's appearance instead of UIKit's traits. The frame stays
// mostly the system's own (sidebar, toolbar, sheets); these are for the few
// places Marble draws itself, and for the accent.

enum MacPalette {
    static let paper = Color(light: 0xFFFFFF, dark: 0x16181A)
    static let paper2 = Color(light: 0xF3F1EA, dark: 0x1E2124)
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
        self.init(nsColor: NSColor(name: nil) { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return NSColor(hex: isDark ? dark : light)
        })
    }
}

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: alpha
        )
    }
}

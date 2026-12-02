import Foundation
import SwiftUI

// The tree native.js posts: what is on a live page, in the terms the app
// draws with. Field names are short because the tree crosses the bridge on
// every change; they are spelled out here.

struct PageTree: Decodable {
    let title: String
    let path: String?
    let tokens: PageTokens
    let canUndo: Bool?
    let canRedo: Bool?
    let nodes: [PageNode]
    let truncated: Bool?
}

struct PageTokens: Decodable, Equatable {
    let paper: String?
    let card: String?
    let ink: String?
    let muted: String?
    let line: String?
    let accent: String?
    let font: String?
    let dark: Bool?
}

final class PageNode: Decodable, Identifiable {
    /// text, section, group, list, cards, board, choose, button, check,
    /// toggle, field, menu, slider, img, island, table, details, bar, rule
    let k: String
    let key: String
    var id: String { key }

    // words
    let t: String?
    let h: Int?
    let level: Int?
    let eyebrow: Bool?
    let small: Bool?
    let muted: Bool?
    let italic: Bool?
    let quote: Bool?
    let mono: Bool?
    let serif: Bool?
    let center: Bool?
    /// The element that takes typing, when this text can be written in.
    let edit: String?
    let raw: String?
    let ph: String?

    // containers
    let c: [PageNode]?
    let items: [PageItem]?
    let layout: String?
    let sortable: Bool?
    let adder: String?
    let ordered: Bool?
    let edge: String?

    // controls
    let opts: [PageOption]?
    let look: Bool?
    let on: Bool?
    let radio: Bool?
    let plainLabel: Bool?
    let run: Bool?
    let adds: Bool?
    let prominent: Bool?
    let off: Bool?
    let href: String?
    let val: String?
    let sel: String?
    let num: Double?
    let min: Double?
    let max: Double?
    let step: Double?
    let type: String?
    let multi: Bool?

    // media
    let src: String?
    let alt: String?
    let ar: Double?
    let iw: Double?
    let ih: Double?

    // tables and disclosures
    let head: [String]?
    let rows: [PageRow]?
    let open: Bool?
    let toggle: String?

    var isHeading: Bool { (h ?? 0) > 0 }
}

struct PageItem: Decodable, Identifiable {
    let key: String
    var id: String { key }
    // a list's line
    let t: String?
    let edit: String?
    let raw: String?
    // a card's parts
    let title: String?
    let sub: String?
    let meta: [String]?
    let value: String?
    let chips: [String]?
    let img: PageImage?
    let check: PageNode?
    let titleEdit: String?
    let titleRaw: String?
    let removable: Bool?
    let press: Bool?
    let tint: String?
    let c: [PageNode]?
}

struct PageImage: Decodable {
    let src: String
    let ar: Double?
}

struct PageOption: Decodable, Identifiable {
    let key: String?
    let t: String
    let on: Bool?
    let v: String?
    var id: String { key ?? v ?? t }
}

struct PageRow: Decodable, Identifiable {
    let key: String
    let cells: [PageCell]
    var id: String { key }
}

struct PageCell: Decodable, Identifiable {
    let t: String
    let key: String
    let edit: String?
    let raw: String?
    var id: String { key }
}

// MARK: - Words with their marks

extension String {
    /// The Markdown native.js writes, as text SwiftUI draws: bold, italic,
    /// code, struck and links kept, line breaks kept.
    var marbleAttributed: AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
        return (try? AttributedString(markdown: self, options: options)) ?? AttributedString(self)
    }

    /// The same words with the marks taken out, for a field or a label.
    var marblePlain: String {
        String(marbleAttributed.characters)
    }
}

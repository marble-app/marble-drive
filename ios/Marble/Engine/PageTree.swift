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
    /// toggle, field, menu, slider, img, island, table, details, bar, rule,
    /// flow, tools, dpml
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
    /// What a field's number is counted in, set beside it on the page
    /// ("BPM", "s"), drawn inside the field's end.
    let unit: String?
    /// A hint the page sets under a control ("Empty is now").
    let note: String?
    /// The control must not be left empty.
    let req: Bool?
    /// A group of controls drawn as a form.
    let form: Bool?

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

    // a writing surface (k "flow") and a formatting bar (k "tools")
    let parts: [FlowPart]?
    /// What a button says it does when its face is a letter or a symbol.
    let name: String?

    // a notes app (k "notes"): its notes, the open one, the button that
    // makes one, the open note's surface and its formatting bar
    let notes: [NoteRow]?
    let cur: String?
    let add: String?
    let flow: PageNode?
    let tools: PageNode?

    /// A part of the page written in DPML (k "dpml"): the tree tree.mjs
    /// reads from it, as JSON, which PatternKit draws natively.
    let dpml: String?

    var isHeading: Bool { (h ?? 0) > 0 }
}

/// A note in a notes app: its name (its first line), the words after it,
/// all its words for search, and whether it is the open one.
struct NoteRow: Decodable, Identifiable, Hashable {
    let key: String
    let t: String
    let s: String?
    let x: String?
    let on: Bool?
    /// Pinned in the page's rail.
    let p: Bool?
    var id: String { key }

    var title: String { t.isEmpty ? "New note" : t }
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

/// One line of a writing surface, or an island in it (a stamp, a panel, a
/// picture), which carries the parts it is made of.
struct FlowPart: Decodable, Identifiable {
    /// The line's key, and its place among the surface's lines.
    let b: String?
    let i: Int?
    /// Its words, and the marks on them as ranges of those words.
    let raw: String?
    let sp: [FlowSpan]?
    /// What kind of line it is.
    let h: Int?
    let quote: Bool?
    let code: Bool?
    let list: String?
    let n: Int?
    let indent: Int?
    let done: Bool?
    let muted: Bool?
    let center: Bool?
    /// An island.
    let key: String?
    let embed: [PageNode]?

    var id: String { b ?? key ?? "line-\(i ?? -1)" }
    var isLine: Bool { embed == nil }

    enum CodingKeys: String, CodingKey {
        case b, i, raw, sp, h, quote, code, list, n, done, muted, center, key, embed
        case indent = "in"
    }
}

/// A mark on a run of a line's words: b bold, i italic, u underline, s
/// struck, c code, m marked, x a tag the page keeps whole, a a link to h.
struct FlowSpan: Decodable {
    let s: Int
    let e: Int
    let m: String
    let h: String?
}

/// Where the page's caret is after a keystroke.
struct FlowCaret: Decodable {
    let k: String?
    let i: Int
    let o: Int
}

/// The page's answer to a keystroke: the surface as it now is.
struct FlowAnswer: Decodable {
    let flow: PageNode?
    let caret: FlowCaret?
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

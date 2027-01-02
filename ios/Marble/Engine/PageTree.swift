import Foundation
import SwiftUI

// The tree native.js posts: what is on a live page, in the terms the app
// draws with. Field names are short because the tree crosses the bridge on
// every change; they are spelled out here.

struct PageTree: Decodable {
    let title: String
    let path: String?
    let tokens: PageTokens
    /// "page" when the document asks to open as its live page, not as lists.
    let opens: String?
    let canUndo: Bool?
    let canRedo: Bool?
    let nodes: [PageNode]
    let truncated: Bool?
    /// The page's named parts, when it has enough of them to want a list.
    let contents: [PageJump]?
    /// What the page laid over itself when something was pressed here: a menu,
    /// a dialog, a panel. Drawn as a sheet.
    let over: PageOver?
}

struct PageOver: Decodable, Identifiable {
    let key: String
    /// Counts openings: the same panel opens many times.
    let n: Int
    var id: String { "\(key)#\(n)" }
    let t: String
    let nodes: [PageNode]
}

extension PageTree {
    /// Reads what the page posts. A field of a kind this app doesn't know
    /// costs the page that field, or the part that can't do without it, and
    /// never the whole screen. `dropped` says what was left out.
    static func reading(_ data: Data) throws -> (tree: PageTree, dropped: [String]) {
        var source = data
        var dropped: [String] = []
        while true {
            do { return (try JSONDecoder().decode(PageTree.self, from: source), dropped) } catch let error as DecodingError {
                guard dropped.count < 60, let path = path(of: error), !path.isEmpty,
                      var json = try? JSONSerialization.jsonObject(with: source) else { throw error }
                // A part whose own need went with the field is the next
                // error, at the part, so it goes in its turn.
                dropped.append(Self.said(path))
                json = Self.without(json, path[...])
                source = try JSONSerialization.data(withJSONObject: json)
            }
        }
    }

    private static func path(of error: DecodingError) -> [CodingKey]? {
        switch error {
        case .typeMismatch(_, let at), .valueNotFound(_, let at), .keyNotFound(_, let at), .dataCorrupted(let at): at.codingPath
        @unknown default: nil
        }
    }

    private static func said(_ path: [CodingKey]) -> String {
        path.map { $0.intValue.map(String.init) ?? $0.stringValue }.joined(separator: ".")
    }

    /// The same JSON with nothing at the path. A list keeps its other parts
    /// where they were counted from the front.
    private static func without(_ json: Any, _ path: ArraySlice<CodingKey>) -> Any {
        guard let key = path.first else { return json }
        let rest = path.dropFirst()
        if let i = key.intValue, var list = json as? [Any], list.indices.contains(i) {
            if rest.isEmpty { list.remove(at: i) } else { list[i] = without(list[i], rest) }
            return list
        }
        if var fields = json as? [String: Any], let value = fields[key.stringValue] {
            fields[key.stringValue] = rest.isEmpty ? nil : without(value, rest)
            return fields
        }
        return json
    }
}

/// A place on the page to go to: a section's name and its key.
struct PageJump: Decodable, Identifiable {
    let t: String
    let key: String
    var id: String { key }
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
    /// flow, tools, lanes, matrix, meter, plane, dpml, line, chips, stats, month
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
    /// The page draws a line through it.
    let struck: Bool?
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
    /// A group the page draws no box around.
    let plain: Bool?
    /// The next of several alike that stand open: a hairline goes before it.
    let apart: Bool?
    /// The page lets this whole part be taken out.
    let removable: Bool?
    /// What the page sets at the far end of a section's heading: a count, a
    /// button, a switch.
    let side: [PageNode]?
    /// A line (k "line"): its last part stands at the far end.
    let far: Bool?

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
    /// The picture a button wears.
    let img: PageImage?
    /// An island the app shows as the page's own live drawing on purpose (a
    /// month, a crossword): a tap on it is a tap on the page, `said` is every
    /// word in it, and `holds` the controls it has.
    let live: Bool?
    let said: String?
    let holds: [String]?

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

    // a figure: lanes (k "lanes"), a grid of cells (k "matrix"), a fill in
    // a track (k "meter") or marks on two axes (k "plane"). See
    // Figures.swift for what each field means on screen.
    /// Lanes: "x" for rows across a shared axis, "y" for day columns down
    /// an hour scale.
    let axis: String?
    /// Lanes: how long the page drew the axis, in its pixels.
    let len: Double?
    /// Lanes: the step a carried mark snaps to, as a share of the axis.
    let snap: Double?
    /// Lanes: where now is on the axis.
    let now: Double?
    /// Lanes: the window of the axis the page had scrolled to.
    let view: FigureSpan?
    let ticks: [FigureTick]?
    let back: [FigureBack]?
    let lanes: [LaneRow]?
    /// Lanes: what the column of names is headed.
    let ht: String?
    /// Lanes: one track on its own, with no names.
    let strip: Bool?
    /// Matrix: its rows of cells, its column headings, how many columns,
    /// and how big the page drew a cell.
    let grid: [MatrixRow]?
    let cols: [String]?
    let n: Int?
    let cell: Double?
    /// Meter: its value as a share of the track, where the fill starts
    /// when it is set off from a middle line, and its colours.
    let v: Double?
    let a: Double?
    let tint: String?
    let track: String?
    /// Plane: its marks, the words at its edges, its regions.
    let marks: [PlaneMark]?
    let labels: [PlaneLabel]?
    let regions: [PlaneRegion]?

    /// A calendar's month (k "month"). See Month.swift.
    let month: MonthSheet?

    // a deck (k "deck"): the same question asked of many cards, dealt one at
    // a time to swipe. `t` is the question. See Deck.swift.
    /// What one card is called ("step").
    let noun: String?
    /// What one group of cards is called ("workflow").
    let gnoun: String?
    /// Every card has its answer buttons drawn on the page.
    let ready: Bool?
    let choices: [DeckChoice]?
    /// Which answer each swipe gives: "right", "left", "up", "down".
    let swipe: [String: String]?
    /// Sprint lengths, in cards.
    let ramp: [Int]?
    /// The answer buttons left to right, by value, when the page sets it.
    let order: [String]?
    let groups: [DeckGroup]?
    let cards: [DeckCard]?

    var isHeading: Bool { (h ?? 0) > 0 }
}

// MARK: - A deck

/// One answer a deck's cards can take, as the page's button says it.
struct DeckChoice: Decodable, Hashable {
    let v: String
    let t: String
}

/// Cards that share what they are judged against (a workflow, a photo),
/// with the group's note when the page keeps one.
struct DeckGroup: Decodable, Hashable {
    let key: String
    let t: String
    /// The note's element, its words, and what it says when empty.
    let nk: String?
    let nt: String?
    let ph: String?
}

/// A line under a card's title; `q` when the page sets it as a quote.
struct DeckLine: Decodable, Hashable {
    let t: String
    let q: Bool?
}

/// One card: its group (an index into the deck's groups), its words, and
/// its answer on the page.
struct DeckCard: Decodable, Hashable, Identifiable {
    let key: String
    let g: Int
    let t: String
    let s: [DeckLine]?
    let v: String?
    /// The context lines this card is matched to, by their numbers.
    let p: [String]?
    /// This card's own answers, when they differ from the deck's (each card
    /// asks its own question), and the element that says how to answer it.
    let ch: [DeckChoice]?
    let hk: String?
    var id: String { key }
}

// MARK: - A month

/// One month as the page shows it: whole weeks of days, what falls on them,
/// and the page's own buttons that turn it.
struct MonthSheet: Decodable {
    /// Its year and month, 0 when the page doesn't say.
    let y: Int?
    let m: Int?
    /// The names of the week's days, as the page orders them.
    let dow: [String]?
    /// Seven to a week. One with no number is a gap.
    let days: [MonthDay]
    let items: [MonthItem]?
    let washes: [MonthWash]?
    /// The page does something when a day is pressed anywhere on it.
    let tap: Bool?
    /// The page starts something new where a day is pressed twice.
    let new: Bool?
    let prev: String?
    let next: String?
    let today: String?
    /// The page's own button for choosing another month.
    let pick: String?
}

struct MonthDay: Decodable {
    let key: String
    let n: Int
    /// Its date, when the page says it: "2027-01-31".
    let d: String?
    /// A day of the month before or after.
    let out: Bool?
    let now: Bool?
    let on: Bool?
    /// What a press on the day, or on its number, presses on the page.
    let press: String?
    let add: String?
    /// The page's "3 more", and how many that is.
    let more: String?
    let hid: Int?
    /// The colour the page gives the day.
    let c: String?
}

/// Something on one day, or on several: `a` and `b` count days from the
/// month's first.
struct MonthItem: Decodable, Identifiable {
    let key: String
    let t: String
    let s: String?
    let p: String?
    let a: Int
    let b: Int
    let c: String?
    let struck: Bool?
    /// Drawn in outline: not yet answered, not yet sure.
    let open: Bool?
    let press: Bool?
    var id: String { key }
}

/// A tint behind a run of days, with its name.
struct MonthWash: Decodable {
    let a: Int
    let b: Int
    let c: String
    let t: String?
}

// MARK: - Figures

struct FigureSpan: Decodable, Equatable {
    let a: Double
    let b: Double
}

/// A division of a figure's axis: its words, and whether it is a coarse
/// one (a week, lv 0) or a fine one (a day, lv 1).
struct FigureTick: Decodable, Identifiable {
    let a: Double
    let b: Double
    let t: String
    let s: String?
    let lv: Int?
    let on: Bool?
    var id: String { "\(lv ?? 0):\(a):\(t)" }
}

/// A line or a band drawn the whole height of a figure: now, a deadline,
/// the start of each week, a weekend, days off.
struct FigureBack: Decodable, Identifiable {
    let k: String
    let a: Double
    let b: Double
    let c: String?
    let dash: Bool?
    let hatch: Bool?
    let now: Bool?
    let grid: Bool?
    let t: String?
    var id: String { "\(k):\(a):\(b):\(c ?? "")" }
}

/// A mark placed along an axis: a bar from a to b, a milestone (ms) or a
/// point (pt) at a, a band behind a row, a line.
struct FigureMark: Decodable, Identifiable {
    let key: String
    let k: String
    let a: Double
    let b: Double
    let c: String?
    let hatch: Bool?
    let dash: Bool?
    let slim: Bool?
    /// Its name, and what is said after it (a time, a count).
    let t: String?
    let s: String?
    let tip: String?
    /// A line that marks now.
    let now: Bool?
    /// How far along it is, and what colour that is drawn in.
    let p: Double?
    let pc: String?
    let press: Bool?
    /// The page lets a hand carry it, and pull its ends.
    let move: Bool?
    let ends: Bool?
    var id: String { key }
}

struct FigureAct: Decodable, Identifiable {
    let key: String
    let t: String
    let menu: Bool?
    let hid: Bool?
    var id: String { key }
}

struct FigureCheck: Decodable {
    let key: String
    let on: Bool?
    let mixed: Bool?
}

struct FigureFold: Decodable {
    let key: String
    let open: Bool?
}

/// One row of lanes: its name and the words after it, its tick, its fold,
/// the button its name sits in, its buttons, how deep it sits, and what it
/// places on the axis. A row that heads others (a week) is `g`.
struct LaneRow: Decodable, Identifiable {
    let key: String
    let id_: String?
    let t: String?
    let s: String?
    let check: FigureCheck?
    let fold: FigureFold?
    let open: String?
    let acts: [FigureAct]?
    let depth: Int?
    let marks: [FigureMark]?
    let rules: [FigureMark]?
    let g: Bool?
    let done: Bool?
    /// Where now is along this row alone (today's column of a week).
    let now: Double?
    /// The page's own name for the row where it has one, so a row keeps its
    /// place on screen while the page redraws it.
    var id: String { id_ ?? key }

    enum CodingKeys: String, CodingKey {
        case key, t, s, check, fold, open, acts, depth, marks, rules, g, done, now
        case id_ = "id"
    }
}

struct MatrixRow: Decodable, Identifiable {
    let t: String?
    let cells: [MatrixCell]
    var id: String { (t ?? "") + ":" + (cells.first?.key ?? "") }
}

struct MatrixCell: Decodable, Identifiable {
    /// The column it sits in.
    let i: Int
    let key: String
    let c: String?
    let t: String?
    let tip: String?
    let on: Bool?
    let press: Bool?
    let round: Bool?
    var id: String { key }
}

/// A mark on two axes, its centre and its size as shares of the plane.
struct PlaneMark: Decodable, Identifiable {
    let key: String
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let c: String?
    let t: String?
    let tip: String?
    let round: Bool?
    let press: Bool?
    var id: String { key }
}

struct PlaneLabel: Decodable, Identifiable {
    let t: String
    let x: Double
    let y: Double
    var id: String { "\(t):\(x):\(y)" }
}

struct PlaneRegion: Decodable, Identifiable {
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let c: String?
    let t: String?
    var id: String { "\(x):\(y):\(w):\(h)" }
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
    let struck: Bool?
    let titleEdit: String?
    let titleRaw: String?
    let titlePh: String?
    /// The line under the name, where the page lets it be written in.
    let subEdit: String?
    let subRaw: String?
    let subPh: String?
    let removable: Bool?
    let press: Bool?
    let tint: String?
    let c: [PageNode]?
    /// What a row can do besides open, when that is all it holds more.
    let acts: [PageAct]?
    /// The page's own button that takes this out.
    let rm: String?
    /// The element to take out, where it is not the one a press lands on.
    let rk: String?
    // a chip's
    let href: String?
    let on: Bool?

    var canRemove: Bool { removable == true || rm != nil }
}

/// A button a row carries.
struct PageAct: Decodable, Identifiable {
    let key: String
    let t: String
    let href: String?
    let run: Bool?
    var id: String { key }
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
    /// The page's own picture, photographed when its file can't be read here.
    let key: String?
    let src: String
    let ar: Double?
    /// How wide the page draws it, when it is small: an icon, not a picture.
    let w: Double?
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
    /// The controls set in the cell.
    let c: [PageNode]?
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

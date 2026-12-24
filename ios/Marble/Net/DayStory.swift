import Foundation
import SwiftUI

// The day read as a story (native.js `readStory`, the day page's own
// data-story* marks): its components in the order the day reads in, each cut
// into the units the story never splits. The app packs them into screens.

struct DayStoryTree: Decodable {
    let date: String
    var read: String? = nil
    var title: String? = nil
    var dateLine: String? = nil
    var edition: String? = nil
    var ear: String? = nil
    var greeting: String? = nil
    var summary: String? = nil
    var colophon: String? = nil
    var htmlAttrs: [String: String]? = nil
    var bodyAttrs: [String: String]? = nil
    var mainAttrs: [String: String]? = nil
    var sections: [StorySection] = []
    var styleSig: String? = nil
    var style: String? = nil
    var sprites: String? = nil
}

struct StorySection: Decodable {
    let comp: String
    let key: String
    var seq: Int? = nil
    var mode: String = "unit"
    var pack: Int? = nil
    var label: String? = nil
    var cat: String? = nil
    var units: [StoryUnit] = []
}

/// The smallest thing a story never splits: a row, a paper, a story from
/// the news, or a whole component.
struct StoryUnit: Decodable, Identifiable, Equatable {
    let kind: String
    let key: String
    var id: String { key }

    var group: String? = nil
    var label: String? = nil
    var own: Bool? = nil
    var chars: Int? = nil

    // a row
    var title: String? = nil
    var why: String? = nil
    var note: String? = nil
    var noteKey: String? = nil
    var noteEdit: Bool? = nil
    var chk: String? = nil
    var done: Bool? = nil
    var pinned: Bool? = nil
    var source: String? = nil
    var acts: [StoryAct]? = nil
    /// A row read from the drive's summary rather than the live page, ticked
    /// through the drive (`POST /drive/day/tick`).
    var rowId: String? = nil

    // a paper or a story
    var url: String? = nil
    var authors: [String]? = nil
    var more: Int? = nil
    var abstract: String? = nil
    var meta: String? = nil
    var img: String? = nil

    // a whole component
    var comp: String? = nil
    var html: String? = nil
    var text: String? = nil
    var push: StoryPush? = nil
    var art: StoryArt? = nil

    /// From the live page, so its controls can be pressed.
    var live: Bool { key.hasPrefix("m:") || key.hasPrefix("n") }
}

struct StoryAct: Decodable, Hashable {
    let key: String
    let name: String
    var t: String? = nil
}

struct StoryPush: Decodable, Equatable {
    let title: String
    var body: String = ""
    var bodyKey: String? = nil
    var bodyEdit: Bool? = nil
}

struct StoryArt: Decodable, Equatable {
    var img: String? = nil
    var credit: String? = nil
    var swatches: [String]? = nil
    var name: String? = nil
}

/// One screen of the story.
struct StoryScreen: Identifiable, Equatable {
    enum Kind: Equatable { case cover, units, end }

    let id: String
    let kind: Kind
    var label = ""
    var cat: String?
    var comp: String?
    /// The component's key in the page, for opening it there.
    var place: String?
    var units: [StoryUnit] = []
    var own = false

    /// The day as screens: the cover, then each component in the day's
    /// order, rows packed a few to a screen and never two groups on one, a
    /// long row or a paper worth meeting alone on a screen of its own, every
    /// whole component on its own, then the end. The same estimate the day's
    /// build makes (`storyShare`): a short row is a fifth of a screen, a row
    /// someone has to read is a whole one.
    static func pack(_ sections: [StorySection]) -> [StoryScreen] {
        var out = [StoryScreen(id: "cover", kind: .cover)]
        for section in sections {
            let label = section.label ?? section.comp.capitalized
            if section.mode != "items" {
                for unit in section.units {
                    out.append(StoryScreen(id: "s-\(unit.key)", kind: .units, label: label, cat: section.cat, comp: section.comp, place: section.key, units: [unit], own: true))
                }
                continue
            }
            let pack = max(1, section.pack ?? 3)
            var open: StoryScreen?
            var used = 0.0
            func close() {
                if let screen = open { out.append(screen) }
                open = nil
                used = 0
            }
            for unit in section.units {
                let group = unit.group ?? section.comp
                let alone = unit.own == true
                let share = alone ? 1 : Self.share(unit.chars ?? ((unit.title?.count ?? 0) + (unit.why?.count ?? 0)))
                if let screen = open, screen.comp == group, !alone, !screen.own, screen.units.count < pack, used + share <= 1.0001 {
                    open?.units.append(unit)
                    used += share
                    continue
                }
                close()
                open = StoryScreen(id: "s-\(unit.key)", kind: .units, label: unit.label ?? label, cat: section.cat, comp: group, place: section.key, units: [unit], own: alone)
                used = share
            }
            close()
        }
        out.append(StoryScreen(id: "end", kind: .end))
        return out
    }

    static func share(_ chars: Int) -> Double {
        chars < 80 ? 0.2 : chars < 200 ? 0.25 : chars < 450 ? 0.5 : 1
    }

    /// A story from the drive's reading of the day, for before the live page
    /// is open (or a drive that cannot open it): the same order, the same
    /// parts the summary carries.
    static func sections(from day: Day) -> [StorySection] {
        var out: [StorySection] = []
        func rows(_ list: [DayRow], comp: String) -> [StoryUnit] {
            list.map { row in
                StoryUnit(kind: "row", key: "brief-\(comp)-\(row.id)", group: comp, chars: row.title.count + (row.why?.count ?? 0), title: row.title, why: row.why, done: row.done, source: row.source, rowId: row.rowId)
            }
        }
        if !day.focus.isEmpty { out.append(StorySection(comp: "focus", key: "focus", mode: "items", pack: 3, label: "Today, sharply", units: rows(day.focus, comp: "focus"))) }
        if let push = day.push {
            out.append(StorySection(comp: "push", key: "push", label: "Push one thing forward", units: [StoryUnit(kind: "whole", key: "brief-push", comp: "push", push: StoryPush(title: push.title, body: push.body ?? ""))]))
        }
        if day.brief?.weather != nil {
            out.append(StorySection(comp: "weather", key: "weather", label: "Sky", units: [StoryUnit(kind: "whole", key: "brief-weather", comp: "weather")]))
        }
        if !day.todos.isEmpty { out.append(StorySection(comp: "todos", key: "todos", mode: "items", pack: 5, label: "To-dos", units: rows(day.todos, comp: "todos"))) }
        if let front = day.brief?.front, !front.isEmpty {
            let units = front.enumerated().map { i, story in
                StoryUnit(kind: "news", key: "brief-front-\(i)", group: "front", label: story.kicker, chars: story.head.count + (story.dek?.count ?? 0), title: story.head, why: story.dek, url: story.url)
            }
            out.append(StorySection(comp: "front", key: "front", mode: "items", pack: 3, label: "Front page", units: units))
        }
        if let papers = day.brief?.papers, !papers.isEmpty {
            let units = papers.enumerated().map { i, paper in
                StoryUnit(kind: "paper", key: "brief-paper-\(i)", group: "papers", chars: paper.title.count + (paper.why?.count ?? 0), title: paper.title, why: paper.why, url: paper.url, authors: paper.authors, more: paper.more)
            }
            out.append(StorySection(comp: "papers", key: "papers", mode: "items", pack: 3, label: "Papers", units: units))
        }
        if let ahead = day.brief?.ahead, !ahead.isEmpty {
            out.append(StorySection(comp: "dates", key: "dates", label: "The road ahead", units: [StoryUnit(kind: "whole", key: "brief-dates", comp: "dates")]))
        }
        return out
    }
}

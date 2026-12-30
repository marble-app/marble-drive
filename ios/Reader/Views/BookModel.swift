import SwiftUI
import UIKit

/// One open book: the book, how it is set, where the reader is, and the ops
/// that keep the drive's copy the same (place, type, highlights).
@MainActor
@Observable
final class BookModel {
    let item: ShelfItem
    let session: Session
    var book: Book?
    var prefs = ReadingPrefs()
    var place = BookPlace(chapter: 0, page: 0, pages: 1, blockId: nil, inChapter: 0)
    var failed: String?
    var chrome = false
    var note: Footnote?

    struct Footnote: Identifiable { let id: String; let text: String }

    @ObservationIgnored weak var engine: BookEngine?
    /// Body attributes changed since the book was read, merged into every copy kept.
    @ObservationIgnored private var bodyChanges: [String: String] = [:]
    @ObservationIgnored private var lastAt: String?
    @ObservationIgnored private var atTimer: Task<Void, Never>?

    init(item: ShelfItem, session: Session) {
        self.item = item
        self.session = session
    }

    func load() async {
        guard book == nil else { return }
        do {
            let got = try await session.document(item.path, fresh: true)
            guard let b = Book(source: got.text) else {
                failed = "This page isn’t a book the reader can set."
                return
            }
            prefs = ReadingPrefs(book: b)
            // For the screenshots CI takes.
            if let t = UserDefaults.standard.string(forKey: "reader.forceTheme") { prefs.theme = t }
            if let f = UserDefaults.standard.string(forKey: "reader.forceFace") { prefs.face = f }
            if let f = UserDefaults.standard.string(forKey: "reader.forceFlow") { prefs.flow = f }
            lastAt = b.at
            book = b
            session.remember(b, path: item.path)
        } catch {
            failed = (error as? LocalizedError)?.errorDescription ?? "The book couldn’t be read."
        }
    }

    // MARK: where you are

    /// The exact words this phone was left at, while the book's own place is
    /// still the one this phone wrote; read further elsewhere, that place wins.
    var startOffset: Int? {
        guard let at = book?.at, let mark = session.marks[item.path], mark.at == at else { return nil }
        return mark.offset
    }

    func moved(_ p: BookPlace) {
        place = p
        guard let book, p.chapter < book.chapters.count else { return }
        let words = Double(book.wordsBefore(p.chapter)) + Double(book.chapters[p.chapter].words) * p.inChapter
        session.remember(book, path: item.path, fraction: min(1, words / Double(book.totalWords)), chapter: book.chapters[p.chapter].name, at: p.blockId, offset: p.offset)
        atTimer?.cancel()
        guard let id = p.blockId, id != lastAt else { return }
        // Written once you have stopped on a page, not for every page flicked past.
        atTimer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled, let self else { return }
            self.writePlace(id)
        }
    }

    private func writePlace(_ id: String) {
        guard id != lastAt else { return }
        lastAt = id
        setBody(["data-at": id])
    }

    /// Leaving the book: the place goes down now, whatever the timer.
    func leave() {
        atTimer?.cancel()
        if let id = place.blockId { writePlace(id) }
    }

    var chapter: Book.Chapter? {
        guard let book, place.chapter < book.chapters.count else { return nil }
        return book.chapters[place.chapter]
    }

    var fraction: Double {
        guard let book, let chapter else { return 0 }
        return min(1, (Double(book.wordsBefore(place.chapter)) + Double(chapter.words) * place.inChapter) / Double(book.totalWords))
    }

    /// Minutes left in this chapter, at 240 words a minute.
    var minutesLeft: Int {
        guard let chapter else { return 0 }
        return max(1, Int((Double(chapter.words) * (1 - place.inChapter) / 240).rounded(.up)))
    }

    var whereLine: String {
        let left = minutesLeft
        if prefs.flow == "scroll" || place.pages <= 1 { return left <= 1 ? "Under a minute left in the chapter" : "\(left) min left in the chapter" }
        return "\(place.page + 1) of \(place.pages) · \(left) min left"
    }

    /// Go to a point in the whole book, as a fraction of its words.
    func jump(to fraction: Double) {
        guard let book else { return }
        var target = fraction * Double(book.totalWords)
        for (c, chapter) in book.chapters.enumerated() {
            if target <= Double(chapter.words) || c == book.chapters.count - 1 {
                var b = 0
                for (i, block) in chapter.blocks.enumerated() {
                    let w = Double(block.node.plainText.split(separator: " ").count)
                    if target < w { b = i; break }
                    target -= w
                    b = i
                }
                go(chapter: c, block: b)
                return
            }
            target -= Double(chapter.words)
        }
    }

    /// The chapter a fraction of the book falls in, for the scrubber's label.
    func chapterName(at fraction: Double) -> String {
        guard let book else { return "" }
        var target = fraction * Double(book.totalWords)
        for chapter in book.chapters {
            if target <= Double(chapter.words) { return chapter.name }
            target -= Double(chapter.words)
        }
        return book.chapters.last?.name ?? ""
    }

    func go(chapter c: Int, block b: Int = 0) {
        engine?.go(chapter: c, block: b)
    }

    // MARK: type and colour

    func set(_ new: ReadingPrefs) {
        let old = prefs
        prefs = new
        new.saveLocal()
        let changed = new.fileAttributes.filter { old.fileAttributes[$0.key] != $0.value }
        setBody(changed)
    }

    private func setBody(_ attrs: [String: String]) {
        guard let book, !attrs.isEmpty else { return }
        for (k, v) in attrs { bodyChanges[k] = v }
        session.keep(item.path, text: book.replacing(body: bodyChanges))
        let ops: [[String: Any]] = attrs.keys.sorted().map { ["type": "setAttr", "id": book.bodyId, "name": $0, "value": attrs[$0]!] }
        session.file(ops: ops, on: item.path)
    }

    // MARK: highlights and notes

    func highlight(chapter c: Int, range: NSRange, set: SetChapter) {
        guard let book = engine?.book ?? book, c < book.chapters.count else { return }
        apply(Marker.highlight(range, in: set, chapter: book.chapters[c], book: book), to: book)
    }

    func removeHighlight(_ group: String, chapter c: Int) {
        guard let book = engine?.book ?? book, c < book.chapters.count else { return }
        apply(Marker.remove(group, chapter: book.chapters[c], book: book), to: book)
    }

    private func apply(_ changes: [Marker.Change], to book: Book) {
        guard !changes.isEmpty, changes.allSatisfy({ $0.block.id != nil }) else { return }
        let text = book.replacing(inners: changes.map { ($0.block.node, $0.html) }, body: bodyChanges)
        guard let next = Book(source: text) else { return }
        session.keep(item.path, text: text)
        session.file(ops: changes.map { ["type": "setInner", "id": $0.block.id!, "html": $0.html] }, on: item.path)
        self.book = next
        engine?.update(book: next, keepLayout: true)
        UISelectionFeedbackGenerator().selectionChanged()
    }

    func showNote(_ id: String) {
        guard let book, let node = book.root.first({ $0.attrs["id"] == id }) else { return }
        note = Footnote(id: id, text: node.plainText.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    // MARK: search

    struct Hit: Identifiable {
        let id: String
        let chapter: Int
        let block: Int
        let before: String
        let match: String
        let after: String
    }

    func search(_ query: String) -> [Hit] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard let book, q.count >= 2 else { return [] }
        var hits: [Hit] = []
        for (c, chapter) in book.chapters.enumerated() {
            for (b, block) in chapter.blocks.enumerated() {
                let text = block.node.plainText
                var from = text.startIndex
                while let r = text.range(of: q, options: [.caseInsensitive, .diacriticInsensitive], range: from..<text.endIndex) {
                    let lead = text[(text.index(r.lowerBound, offsetBy: -40, limitedBy: text.startIndex) ?? text.startIndex)..<r.lowerBound]
                    let tail = text[r.upperBound..<(text.index(r.upperBound, offsetBy: 60, limitedBy: text.endIndex) ?? text.endIndex)]
                    hits.append(Hit(id: "\(c)-\(b)-\(hits.count)", chapter: c, block: b, before: (lead.startIndex > text.startIndex ? "…" : "") + String(lead), match: String(text[r]), after: String(tail) + (tail.endIndex < text.endIndex ? "…" : "")))
                    if hits.count >= 200 { return hits }
                    from = r.upperBound
                }
            }
        }
        return hits
    }
}

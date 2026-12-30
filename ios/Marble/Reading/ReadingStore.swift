import Foundation
import Observation
import UIKit

/// Something on the shelf: a book (a reader document) or a paper (a PDF).
struct ShelfItem: Identifiable, Hashable {
    enum Kind: Hashable { case book, paper }
    let kind: Kind
    /// A book's document path, or a paper's file path.
    let path: String
    var title: String
    var author: String
    var coverURI: String?
    var coverBlob: String?
    var detail: String = ""
    /// A paper's page, as the drive keeps it.
    var page: Int?
    var pages: Int?
    var status: String?
    /// Where a paper's place and notes are kept: its reader's document and row.
    var readerDoc: String?
    var rowId: String?
    var id: String { path }
}

/// What the phone remembers of each book between openings.
struct ReadingMark: Codable {
    var fraction: Double
    var chapter: String
    var opened: Date
    /// A book: the block written to its file, and the exact character shown.
    var at: String?
    var offset: Int?
    /// A paper: its page, and how far down that page, 0…1.
    var page: Int?
    var into: Double?
}

/// A book you mean to read, as the Library lists it.
struct WantedBook: Identifiable, Hashable, Codable {
    let id: String
    var title: String
    var author: String
}

/// The drive's books and papers on this phone: the shelves, each document's
/// own copy, where you are in each, and the changes still on their way back.
/// One per signed-in drive, held by DriveSession.
@MainActor
@Observable
final class ReadingStore {
    /// What a document in the drive is, to a reader.
    enum Kind: String, Codable { case book, library, papers }

    /// The page to open its web version of, once the book has closed.
    @ObservationIgnored var webNext: String?
    /// The book or paper open over everything else.
    var opened: ShelfItem?
    /// How a book or paper opens for a screenshot: with its bars, a sheet up,
    /// another colour. Empty in use.
    @ObservationIgnored var opening = Opening()
    struct Opening {
        var chrome = false
        var sheet: BookScreen.Sheet?
        var theme: String?, face: String?, flow: String?
        var page: Int?, mode: String?
    }

    private(set) var drive: ReadingDrive?
    private(set) var store: LocalStore?
    var error: String?
    var books: [ShelfItem] = []
    var papers: [ShelfItem] = []
    var want: [WantedBook] = []
    var loading = false
    var loadedOnce = false
    var offline = false
    /// The drive's Library page, and the folder it stands in.
    private(set) var library: String?
    private var root: String { library.map { ($0 as NSString).deletingLastPathComponent } ?? "" }
    /// Documents known to be books, or a page that lists them.
    private(set) var kinds: [String: Kind] = [:]
    var marks: [String: ReadingMark] = [:]
    var covers: [String: UIImage] = [:]
    /// Ops that have not reached the drive yet.
    var waiting = 0

    /// Whose shelves these are. Nil when signed out.
    func use(_ client: DriveClient?, address: String) {
        drive = client as? ReadingDrive
        opened = nil
        error = nil
        (books, papers, want, marks, covers, kinds) = ([], [], [], [:], [:], [:])
        (library, offline, loadedOnce, waiting) = (nil, false, false, 0)
        guard let drive else { store = nil; return }
        // The sample drive starts clean at every launch.
        store = drive.isDemo ? LocalStore(folder: FileManager.default.temporaryDirectory.appendingPathComponent("ReadingDemo-\(UUID().uuidString)")) : LocalStore(drive: address)
        waiting = store?.outbox.count ?? 0
        loadCachedShelf()
    }

    // MARK: opening

    func kind(of path: String) -> Kind? { kinds[path] }

    /// A document turned out to be a book, or a page that lists them.
    func learn(_ path: String, _ kind: Kind) {
        guard kinds[path] != kind, !unreadable.contains(path) else { return }
        kinds[path] = kind
        if kind == .library, library == nil { library = path }
        saveShelf()
    }

    /// It would not open as a book after all: its web page will do.
    func forget(_ path: String) { unreadable.insert(path); kinds[path] = nil; saveShelf() }
    @ObservationIgnored private var unreadable = Set<String>()

    /// Open a book over whatever is on screen. False when it isn't one.
    @discardableResult
    func open(_ path: String, title: String? = nil) -> Bool {
        guard kinds[path] == .book else { return false }
        opened = books.first { $0.path == path } ?? ShelfItem(kind: .book, path: path, title: title ?? (path as NSString).lastPathComponent, author: "")
        return true
    }

    /// Give changes a moment to reach the drive, before its web page is read.
    func settle() async {
        await flush()
        for _ in 0..<10 where waiting > 0 && !offline { try? await Task.sleep(for: .milliseconds(200)) }
    }

    // MARK: the shelves

    private var shelfFile: URL? { store?.root.appendingPathComponent("shelf.json") }
    private var marksFile: URL? { store?.root.appendingPathComponent("marks.json") }

    private func loadCachedShelf() {
        if let file = marksFile, let data = try? Data(contentsOf: file), let m = try? JSONDecoder().decode([String: ReadingMark].self, from: data) { marks = m }
        guard let file = shelfFile, let data = try? Data(contentsOf: file),
              let saved = try? JSONDecoder().decode(SavedShelf.self, from: data) else { return }
        books = saved.books.map(\.item)
        papers = saved.papers.map(\.item)
        want = saved.want
        kinds = saved.kinds
        library = saved.library
        Task { await loadCovers() }
    }

    private func saveShelf() {
        guard let file = shelfFile else { return }
        let saved = SavedShelf(books: books.map(SavedItem.init), papers: papers.map(SavedItem.init), want: want, kinds: kinds, library: library)
        try? JSONEncoder().encode(saved).write(to: file, options: .atomic)
    }

    private func saveMarks() {
        guard let file = marksFile else { return }
        try? JSONEncoder().encode(marks).write(to: file, options: .atomic)
    }

    /// Read the shelves off the drive: the Library's books and its list of
    /// what to read next, the papers' own page, and every PDF in the folder
    /// the Library stands in. A drive with no Library has no shelves.
    func refresh(documents: [DriveItem]) async {
        guard let mine = drive, !loading else { return }
        loading = true
        defer { loading = false; loadedOnce = true }
        await flush()
        offline = false
        // The Library: the one known, or a document of that name that lists books.
        var candidates = documents.filter { $0.displayName == "Library" || ($0.path as NSString).lastPathComponent == "Library" }.map(\.path)
        if let library { candidates.removeAll { $0 == library }; candidates.insert(library, at: 0) }
        for path in candidates {
            guard let text = try? await document(path, fresh: true).text else { continue }
            let read = await Task.detached { (Shelves.isLibrary(text), Shelves.books(in: text), Shelves.want(in: text)) }.value
            guard mine === drive else { return }
            guard read.0 else { continue }
            library = path
            kinds[path] = .library
            books = read.1
            want = read.2.items
            for book in books { kinds[book.path] = .book }
            break
        }
        guard library != nil else { return }
        await refreshPapers()
        saveShelf()
        await loadCovers()
        await keepBooks()
    }

    private func refreshPapers() async {
        guard let drive, !root.isEmpty else { return }
        let sources = Set(books.map(\.detail))
        do {
            let all = try await drive.readingFiles(in: root).flat
            offline = false
            let pdfs = all.filter { $0.kind == "file" && ($0.ext ?? "").lowercased() == "pdf" }
            let pdfFolders = Set(pdfs.map { ($0.path as NSString).deletingLastPathComponent })
            var found: [ShelfItem] = []
            for doc in all where doc.kind == "doc" && kinds[doc.path] != .book && kinds[doc.path] != .library && pdfFolders.contains((doc.path as NSString).deletingLastPathComponent) {
                guard let text = try? await document(doc.path, fresh: true).text, text.contains("class=\"paper\"") else { continue }
                let rows = await Task.detached { Shelves.papers(in: text, doc: doc.path) }.value
                guard !rows.isEmpty else { continue }
                kinds[doc.path] = .papers
                found += rows
            }
            for pdf in pdfs where !sources.contains(pdf.path) && !found.contains(where: { $0.path == pdf.path }) {
                let name = ((pdf.name ?? pdf.path) as NSString).deletingPathExtension
                found.append(ShelfItem(kind: .paper, path: pdf.path, title: Shelves.title(fromFile: name), author: ""))
            }
            guard drive === self.drive else { return }
            papers = found
        } catch {
            if case DriveError.unreachable = error { offline = true } else { self.error = error.localizedDescription }
        }
    }

    // MARK: what to read next

    func addWanted(title: String, author: String) {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines), author = author.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, let library, let kept = store?.source(library)?.text else { return }
        guard let list = Shelves.want(in: kept).list else { error = "The Library has no list to add this to."; return }
        let made = Shelves.wantRow(title: title, author: author)
        want.append(WantedBook(id: made.id, title: title, author: author))
        keep(library, text: Shelves.adding(made.html, to: list, in: kept))
        saveShelf()
        file(ops: [["type": "insert", "parentId": list, "beforeId": NSNull(), "html": made.html]], on: library)
    }

    func removeWanted(_ book: WantedBook) {
        guard let library, let kept = store?.source(library)?.text else { return }
        want.removeAll { $0.id == book.id }
        keep(library, text: Shelves.removing(book.id, from: kept))
        saveShelf()
        file(ops: [["type": "remove", "id": book.id]], on: library)
    }

    private func loadCovers() async {
        for item in books where covers[item.path] == nil {
            if let uri = item.coverURI, let image = Images.image(dataURI: uri) { covers[item.path] = image; continue }
            if let sha = item.coverBlob {
                var data = store?.file("blob-" + sha)
                if data == nil { data = try? await drive?.blob(sha) }
                if let data, let image = UIImage(data: data) {
                    store?.save(file: "blob-" + sha, data: data)
                    covers[item.path] = image
                }
            }
        }
    }

    /// Each book on the shelf, kept on the phone, with the place it was left
    /// at anywhere: read on in the web, and the phone offers that page.
    private func keepBooks() async {
        guard let store, let mine = drive else { return }
        for item in books where opened?.path != item.path {
            let had = store.source(item.path)?.copy.version
            guard let got = try? await document(item.path, fresh: true) else { continue }
            if had == got.version, marks[item.path] != nil { continue }
            let text = got.text
            let read = await Task.detached { () -> (at: String?, start: (fraction: Double, chapter: String)?)? in
                Book(source: text).map { ($0.at, $0.start) }
            }.value
            guard mine === drive, opened?.path != item.path, let read, let start = read.start, marks[item.path]?.at != read.at || marks[item.path] == nil else { continue }
            marks[item.path] = ReadingMark(fraction: start.fraction, chapter: start.chapter, opened: marks[item.path]?.opened ?? .distantPast, at: read.at)
            saveMarks()
        }
    }

    /// The papers, kept on the phone so they open anywhere. They are large,
    /// so they are asked for when the shelves are looked at, not at launch.
    func prefetch() async {
        guard let store else { return }
        for item in papers where store.file(item.path) == nil {
            _ = try? await file(item.path)
        }
    }

    // MARK: documents and files

    /// A document, from the phone when its copy is current, else from the drive.
    func document(_ path: String, fresh: Bool = false) async throws -> (text: String, version: Int) {
        guard let drive, let store else { throw DriveError.unreachable("Not signed in.") }
        if let kept = store.source(path), !kept.copy.stale {
            if !fresh { return (kept.text, kept.copy.version) }
            do {
                let changed = try await drive.changed(path, since: kept.copy.version)
                if !changed { return (kept.text, kept.copy.version) }
            } catch {
                // Away from the drive: the phone's copy is the book.
                return (kept.text, kept.copy.version)
            }
        }
        do {
            let got = try await drive.source(of: path)
            store.save(path, text: got.text, copy: .init(version: got.version, stale: false, saved: Date()))
            return got
        } catch {
            if let kept = store.source(path) { return (kept.text, kept.copy.version) }
            throw error
        }
    }

    func file(_ path: String) async throws -> URL {
        guard let drive, let store else { throw DriveError.unreachable("Not signed in.") }
        if store.file(path) != nil { return store.fileURL(path) }
        let data = try await drive.fileData(path)
        store.save(file: path, data: data)
        return store.fileURL(path)
    }

    /// The phone's copy, changed the way the ops will change the drive's.
    func keep(_ path: String, text: String) {
        guard let store else { return }
        let copy = store.source(path)?.copy ?? .init(version: 0, stale: true, saved: Date())
        store.save(path, text: text, copy: copy)
    }

    func remember(_ book: Book, path: String, fraction: Double? = nil, chapter: String? = nil, at: String? = nil, offset: Int? = nil) {
        var mark = marks[path] ?? ReadingMark(fraction: 0, chapter: "", opened: .distantPast)
        if let fraction { mark.fraction = fraction; mark.opened = Date() }
        if let chapter { mark.chapter = chapter }
        if let at { mark.at = at; mark.offset = offset }
        if fraction == nil, let start = book.start { mark.fraction = start.fraction; mark.chapter = start.chapter }
        marks[path] = mark
        saveMarks()
    }

    func remember(paper path: String, page: Int, pages: Int, into: Double = 0) {
        marks[path] = ReadingMark(fraction: pages > 1 ? Double(page) / Double(pages - 1) : 1, chapter: "Page \(page + 1) of \(pages)", opened: Date(), page: page, into: into)
        if let i = papers.firstIndex(where: { $0.path == path }) { papers[i].page = page + 1; papers[i].pages = pages }
        saveMarks()
    }

    /// What to pick up again: the last thing opened, or else a book the
    /// drive says was being read somewhere else.
    var continueItem: ShelfItem? {
        let all = books + papers
        if let recent = all.filter({ (marks[$0.path]?.opened ?? .distantPast) > .distantPast }).max(by: { marks[$0.path]!.opened < marks[$1.path]!.opened }) { return recent }
        return books.first { (marks[$0.path]?.fraction ?? 0) > 0.001 && (marks[$0.path]?.fraction ?? 0) < 0.99 }
    }

    /// A paper's page goes to its row on the paper reader's page: in the
    /// phone's copy at once, and to the drive.
    func file(page: Int, row: String, on doc: String) {
        if let kept = store?.source(doc)?.text { keep(doc, text: Shelves.setting("data-at", to: String(page), on: row, in: kept)) }
        file(ops: [["type": "setAttr", "id": row, "name": "data-at", "value": String(page), "look": true]], on: doc)
    }

    // MARK: filing ops

    /// File ops on a document: kept on the phone at once, sent when the
    /// drive can be reached, in order, each batch once.
    func file(ops: [[String: Any]], on doc: String) {
        guard let store, !ops.isEmpty, let data = try? JSONSerialization.data(withJSONObject: ops) else { return }
        let base = store.source(doc)?.copy.version
        var box = store.outbox
        box.append(.init(doc: doc, batch: "rd-" + UUID().uuidString.lowercased(), ops: data, base: base))
        store.outbox = box
        waiting = box.count
        Task { await flush() }
    }

    private var flushing = false

    func flush() async {
        guard let drive, let store, !flushing else { return }
        flushing = true
        defer { flushing = false; waiting = store.outbox.count }
        while let next = store.outbox.first {
            let ops = (try? JSONSerialization.jsonObject(with: next.ops) as? [[String: Any]]) ?? []
            do {
                let v = try await drive.file(ops: ops, on: next.doc, base: next.base, batch: next.batch)
                if var kept = store.source(next.doc) {
                    // Someone else filed between our copy and this batch: read it again next time.
                    if let v, let base = next.base, v != base + 1 { kept.copy.stale = true }
                    if let v { kept.copy.version = v }
                    store.save(next.doc, text: kept.text, copy: kept.copy)
                }
                var box = store.outbox
                box.removeFirst()
                store.outbox = box
            } catch let failure as DriveError where failure.isFinal {
                var box = store.outbox
                box.removeFirst()
                store.outbox = box
                if var kept = store.source(next.doc) { kept.copy.stale = true; store.save(next.doc, text: kept.text, copy: kept.copy) }
                error = "A change didn’t save: \(failure.errorDescription ?? "the drive refused it")."
            } catch {
                if case DriveError.unreachable = error { offline = true }
                return
            }
        }
    }
}

private struct SavedShelf: Codable {
    let books: [SavedItem]
    let papers: [SavedItem]
    let want: [WantedBook]
    let kinds: [String: ReadingStore.Kind]
    let library: String?
}
private struct SavedItem: Codable {
    let kind: String, path: String, title: String, author: String, coverURI: String?, coverBlob: String?, detail: String, page: Int?, pages: Int?, status: String?, readerDoc: String?, rowId: String?
    init(_ i: ShelfItem) {
        kind = i.kind == .book ? "book" : "paper"; path = i.path; title = i.title; author = i.author; coverURI = i.coverURI; coverBlob = i.coverBlob
        detail = i.detail; page = i.page; pages = i.pages; status = i.status; readerDoc = i.readerDoc; rowId = i.rowId
    }
    var item: ShelfItem {
        ShelfItem(kind: kind == "book" ? .book : .paper, path: path, title: title, author: author, coverURI: coverURI, coverBlob: coverBlob, detail: detail, page: page, pages: pages, status: status, readerDoc: readerDoc, rowId: rowId)
    }
}

/// Reading the shelves out of the drive's own pages.
enum Shelves {
    /// `li.book` cards on a Library page.
    static func books(in text: String) -> [ShelfItem] {
        let root = HTMLParser(text).parse()
        return root.all { $0.tag == "li" && $0.hasClass("book") }.compactMap { li in
            guard let doc = li.attrs["data-doc"] else { return nil }
            let img = li.first { $0.tag == "img" }
            var item = ShelfItem(kind: .book, path: doc, title: li.first { $0.hasClass("t") }?.plainText ?? (doc as NSString).lastPathComponent, author: li.first { $0.hasClass("by") }?.plainText ?? "")
            if let sha = img?.attrs["data-marble-blob"] { item.coverBlob = sha } else if let src = img?.attrs["src"], src.count > 200 { item.coverURI = src }
            item.detail = li.attrs["data-source"] ?? ""
            return item
        }
    }

    /// A Library keeps a shelf of books, even an empty one.
    static func isLibrary(_ text: String) -> Bool {
        HTMLParser(text).parse().first { $0.hasClass("shelf") || ($0.tag == "li" && $0.hasClass("book") && $0.attrs["data-doc"] != nil) } != nil
    }

    // MARK: what to read next

    private static func wantList(_ root: HNode) -> HNode? {
        root.first { ($0.tag == "ol" || $0.tag == "ul") && $0.hasClass("want") && $0.id != nil }
    }

    /// The Library's list of what to read next, and the id of the list.
    static func want(in text: String) -> (list: String?, items: [WantedBook]) {
        guard let list = wantList(HTMLParser(text).parse()) else { return (nil, []) }
        let items = list.all { $0.tag == "li" }.compactMap { li -> WantedBook? in
            guard let id = li.id else { return nil }
            func words(_ c: String) -> String { li.first { $0.hasClass(c) }?.plainText.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
            let title = words("wt")
            return title.isEmpty ? nil : WantedBook(id: id, title: title, author: words("wa"))
        }
        return (list.id, items)
    }

    /// A row as the Library's own page makes one.
    static func wantRow(title: String, author: String) -> (id: String, html: String) {
        func id() -> String { "wr" + String(UUID().uuidString.lowercased().replacingOccurrences(of: "-", with: "").prefix(8)) }
        func safe(_ s: String) -> String { s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;") }
        let row = id()
        return (row, "<li data-marble-id=\"\(row)\"><div data-marble-id=\"\(id())\"><p class=\"wt\" data-marble-id=\"\(id())\" data-marble-editable data-placeholder=\"Title\">\(safe(title))</p><p class=\"wa\" data-marble-id=\"\(id())\" data-marble-editable data-placeholder=\"Author\">\(safe(author))</p></div></li>")
    }

    /// The page's text with this put last in a list; the rest stays as it is.
    static func adding(_ html: String, to list: String, in text: String) -> String {
        guard let node = HTMLParser(text).parse().first({ $0.id == list }) else { return text }
        var bytes = Array(text.utf8)
        bytes.insert(contentsOf: Array(html.utf8), at: node.innerEnd)
        return String(decoding: bytes, as: UTF8.self)
    }

    static func removing(_ id: String, from text: String) -> String {
        guard let node = HTMLParser(text).parse().first({ $0.id == id }) else { return text }
        var bytes = Array(text.utf8)
        bytes.removeSubrange(node.start..<node.end)
        return String(decoding: bytes, as: UTF8.self)
    }

    /// `li.paper` rows on a paper reader's page (Paper Reader).
    static func papers(in text: String, doc: String) -> [ShelfItem] {
        let root = HTMLParser(text).parse()
        return root.all { $0.tag == "li" && $0.hasClass("paper") }.compactMap { li in
            guard let file = li.attrs["data-file"] else { return nil }
            let title = li.first { $0.attrs["data-marble-field"] == "title" && !$0.plainText.isEmpty }?.plainText ?? title(fromFile: ((file as NSString).lastPathComponent as NSString).deletingPathExtension)
            var item = ShelfItem(kind: .paper, path: file, title: title, author: shortAuthors(li.attrs["data-by"] ?? ""))
            item.detail = [li.attrs["data-year"], li.attrs["data-venue"].map(shortVenue)].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
            item.page = Int(li.attrs["data-at"] ?? "")
            item.pages = Int(li.attrs["data-pages"] ?? "")
            item.status = li.attrs["data-status"]
            item.readerDoc = doc
            item.rowId = li.id
            return item
        }
    }

    /// The page's text with one attribute set on the element with this id;
    /// everything else stays as it is, to the byte.
    static func setting(_ name: String, to value: String, on id: String, in text: String) -> String {
        guard let mark = text.range(of: " data-marble-id=\"\(id)\""),
              let open = text.range(of: "<", options: .backwards, range: text.startIndex..<mark.lowerBound) else { return text }
        var end = mark.upperBound, quoted = false
        while end < text.endIndex, quoted || text[end] != ">" {
            if text[end] == "\"" { quoted.toggle() }
            end = text.index(after: end)
        }
        let tag = open.lowerBound..<end
        if let had = text.range(of: " \(name)=\"[^\"]*\"", options: .regularExpression, range: tag) {
            return text.replacingCharacters(in: had, with: " \(name)=\"\(value)\"")
        }
        return text.replacingCharacters(in: mark, with: "\(text[mark]) \(name)=\"\(value)\"")
    }

    static func title(fromFile name: String) -> String {
        let words = name.replacingOccurrences(of: "_", with: " ").replacingOccurrences(of: "-", with: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    static func shortAuthors(_ by: String) -> String {
        let names = by.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard let first = names.first else { return "" }
        let last = first.split(separator: " ").last.map(String.init) ?? first
        return names.count > 2 ? "\(last) et al." : names.count == 2 ? "\(last) and \(names[1].split(separator: " ").last ?? "")" : first
    }

    static func shortVenue(_ v: String) -> String {
        if let r = v.range(of: #"\b(CHI|UIST|CSCW|DIS|IUI|TOCHI|Onward!|PLDI|OOPSLA|ICSE|VIS)\b"#, options: .regularExpression) { return String(v[r]) }
        return v.count > 40 ? String(v.prefix(38)) + "…" : v
    }
}

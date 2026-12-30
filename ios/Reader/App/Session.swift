import Foundation
import Observation
import Security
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

@MainActor
@Observable
final class Session {
    enum Phase { case signedOut, signingIn, ready }

    var phase: Phase = .signedOut
    var drive: ReaderDrive?
    var store: LocalStore?
    var error: String?
    var books: [ShelfItem] = []
    var papers: [ShelfItem] = []
    var loading = false
    var offline = false
    /// The folder the shelves come from.
    var root: String = UserDefaults.standard.string(forKey: "reader.root") ?? "Reading"
    var marks: [String: ReadingMark] = [:]
    var covers: [String: UIImage] = [:]
    /// Ops that have not reached the drive yet.
    var waiting = 0
    var usesMarbleSignIn = false

    init() {
        if let data = UserDefaults.standard.data(forKey: "reader.marks"), let m = try? JSONDecoder().decode([String: ReadingMark].self, from: data) { marks = m }
        if UserDefaults.standard.bool(forKey: "ReaderDemo") {
            use(DemoDrive())
            return
        }
        let marble = UserDefaults.standard.bool(forKey: "reader.ignoreMarble") ? nil : Keychain.readMarble()
        if let saved = Keychain.read() ?? marble, let origin = URL(string: saved.address) {
            usesMarbleSignIn = Keychain.read() == nil
            use(LiveDrive(origin: origin, secret: saved.secret))
        }
    }

    private func use(_ drive: ReaderDrive) {
        if let live = drive as? LiveDrive {
            live.onRefused = { [weak self] in Task { @MainActor in self?.refused() } }
        }
        self.drive = drive
        store = LocalStore(drive: drive.address)
        phase = .ready
        loadCachedShelf()
    }

    // MARK: signing in

    nonisolated static func origin(from typed: String) -> URL? {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty { return nil }
        if !text.contains("://") {
            let local = text.hasPrefix("localhost") || text.hasPrefix("127.") || text.hasPrefix("192.168.") || text.hasPrefix("10.") || text.hasSuffix(".local") || text.range(of: #":\d+$"#, options: .regularExpression) != nil
            text = (local ? "http://" : "https://") + text
        }
        guard var parts = URLComponents(string: text), parts.host != nil else { return nil }
        parts.path = ""
        parts.query = nil
        return parts.url
    }

    func signIn(address: String, secret: String) async {
        error = nil
        guard let origin = Self.origin(from: address) else { error = "That isn’t a drive address."; return }
        phase = .signingIn
        let live = LiveDrive(origin: origin, secret: secret)
        do {
            try await live.check()
            Keychain.save(address: origin.absoluteString, secret: secret)
            UserDefaults.standard.set(false, forKey: "reader.ignoreMarble")
            usesMarbleSignIn = false
            use(live)
            await refresh()
        } catch {
            self.error = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            phase = .signedOut
        }
    }

    /// The drive opens only with a passkey away from its computer: sign-in leads with one.
    var passkeyFirst = false

    func checkPasskey(_ typed: String) async {
        guard let origin = Self.origin(from: typed) else { return }
        if let only = await PasskeySignIn.passkeyOnly(at: origin), !Task.isCancelled { passkeyFirst = only }
    }

    /// The drive's page in the system's sign-in sheet, then the one-time code
    /// it hands back traded for this app's key, which then stands where the
    /// passphrase would.
    func signInWithPasskey(address typed: String, authenticate: @MainActor (URL) async throws -> URL) async {
        error = nil
        guard let origin = Self.origin(from: typed) else { error = "That isn’t a drive address."; return }
        phase = .signingIn
        let verifier = PasskeySignIn.makeVerifier()
        do {
            let answer = try await authenticate(PasskeySignIn.startURL(origin: origin, challenge: PasskeySignIn.challenge(for: verifier)))
            let code = try PasskeySignIn.code(from: answer)
            let key = try await PasskeySignIn.redeem(origin: origin, code: code, verifier: verifier)
            await signIn(address: origin.absoluteString, secret: key)
        } catch {
            if !PasskeySignIn.isCancel(error) { self.error = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription }
            phase = .signedOut
        }
    }

    func openDemo() { use(DemoDrive()); Task { await refresh() } }

    func signOut() {
        Keychain.clear()
        if usesMarbleSignIn { UserDefaults.standard.set(true, forKey: "reader.ignoreMarble") }
        drive = nil
        store = nil
        books = []
        papers = []
        phase = .signedOut
    }

    private func refused() {
        guard phase == .ready else { return }
        signOut()
        error = "Your drive didn’t accept the saved sign-in. Sign in again."
    }

    // MARK: the shelves

    private func loadCachedShelf() {
        guard let store, let data = try? Data(contentsOf: store.root.appendingPathComponent("shelf.json")),
              let saved = try? JSONDecoder().decode(SavedShelf.self, from: data) else { return }
        books = saved.books.map(\.item)
        papers = saved.papers.map(\.item)
    }

    private func saveShelf() {
        guard let store else { return }
        let saved = SavedShelf(books: books.map(SavedItem.init), papers: papers.map(SavedItem.init))
        try? JSONEncoder().encode(saved).write(to: store.root.appendingPathComponent("shelf.json"), options: .atomic)
    }

    /// Read the shelves off the drive: the Library's books, the papers'
    /// reader rows, and every PDF in the reading folder.
    func refresh() async {
        guard let drive, !loading else { return }
        loading = true
        defer { loading = false }
        await flush()
        do {
            let tree = try await drive.tree(folder: root)
            offline = false
            let all = tree.flat
            var bookItems: [ShelfItem] = []
            var paperItems: [ShelfItem] = []
            var sources = Set<String>()
            for doc in all where doc.kind == "doc" && (doc.name ?? "").lowercased().contains("library") {
                guard let text = try? await document(doc.path, fresh: true).text else { continue }
                for item in Shelves.books(in: text) where !bookItems.contains(where: { $0.path == item.path }) {
                    bookItems.append(item)
                    if let s = item.detail.isEmpty ? nil : item.detail { sources.insert(s) }
                }
            }
            let pdfs = all.filter { $0.kind == "file" && ($0.ext ?? "").lowercased() == "pdf" }
            let pdfFolders = Set(pdfs.map { ($0.path as NSString).deletingLastPathComponent })
            for doc in all where doc.kind == "doc" && pdfFolders.contains((doc.path as NSString).deletingLastPathComponent) && !(doc.name ?? "").lowercased().contains("library") {
                guard let text = try? await document(doc.path, fresh: true).text, text.contains("class=\"paper\"") else { continue }
                paperItems += Shelves.papers(in: text, doc: doc.path)
            }
            for pdf in pdfs where !sources.contains(pdf.path) && !paperItems.contains(where: { $0.path == pdf.path }) {
                let name = ((pdf.name ?? pdf.path) as NSString).deletingPathExtension
                paperItems.append(ShelfItem(kind: .paper, path: pdf.path, title: Shelves.title(fromFile: name), author: ""))
            }
            for i in bookItems.indices { bookItems[i].detail = "" }
            books = bookItems
            papers = paperItems
            saveShelf()
            await loadCovers()
            Task { await prefetch() }
        } catch {
            if case DriveFailure.unreachable = error { offline = true } else { self.error = (error as? LocalizedError)?.errorDescription }
        }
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

    /// Everything on the shelves, kept on the phone so it opens anywhere.
    private func prefetch() async {
        guard let store else { return }
        for item in books where store.source(item.path) == nil {
            if let (text, _) = try? await document(item.path), let book = Book(source: text) { remember(book, path: item.path) }
        }
        for item in papers where store.file(item.path) == nil {
            _ = try? await file(item.path)
        }
    }

    // MARK: documents and files

    /// A document, from the phone when its copy is current, else from the drive.
    func document(_ path: String, fresh: Bool = false) async throws -> (text: String, version: Int) {
        guard let drive, let store else { throw DriveFailure.unreachable("Not signed in.") }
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
            let got = try await drive.source(path)
            store.save(path, text: got.text, copy: .init(version: got.version, stale: false, saved: Date()))
            return got
        } catch {
            if let kept = store.source(path) { return (kept.text, kept.copy.version) }
            throw error
        }
    }

    func file(_ path: String) async throws -> URL {
        guard let drive, let store else { throw DriveFailure.unreachable("Not signed in.") }
        if store.file(path) != nil { return store.fileURL(path) }
        let data = try await drive.file(path)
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
        if fraction == nil, let at = book.locate(book.at) {
            mark.fraction = Double(book.wordsBefore(at.chapter)) / Double(book.totalWords)
            mark.chapter = book.chapters[at.chapter].name
        }
        marks[path] = mark
        if let data = try? JSONEncoder().encode(marks) { UserDefaults.standard.set(data, forKey: "reader.marks") }
    }

    func remember(paper path: String, page: Int, pages: Int, into: Double = 0) {
        marks[path] = ReadingMark(fraction: pages > 1 ? Double(page) / Double(pages - 1) : 1, chapter: "Page \(page + 1) of \(pages)", opened: Date(), page: page, into: into)
        if let i = papers.firstIndex(where: { $0.path == path }) { papers[i].page = page + 1; papers[i].pages = pages }
        if let data = try? JSONEncoder().encode(marks) { UserDefaults.standard.set(data, forKey: "reader.marks") }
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
                let v = try await drive.post(next.doc, ops: ops, base: next.base, batch: next.batch)
                if var kept = store.source(next.doc) {
                    // Someone else filed between our copy and this batch: read it again next time.
                    if let v, let base = next.base, v != base + 1 { kept.copy.stale = true }
                    if let v { kept.copy.version = v }
                    store.save(next.doc, text: kept.text, copy: kept.copy)
                }
                var box = store.outbox
                box.removeFirst()
                store.outbox = box
            } catch let failure as DriveFailure where failure.isFinal {
                var box = store.outbox
                box.removeFirst()
                store.outbox = box
                if var kept = store.source(next.doc) { kept.copy.stale = true; store.save(next.doc, text: kept.text, copy: kept.copy) }
                error = "A change didn’t save: \(failure.errorDescription ?? "the drive refused it")."
            } catch {
                offline = true
                return
            }
        }
    }
}

private struct SavedShelf: Codable { let books: [SavedItem]; let papers: [SavedItem] }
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

/// The sign-in, in the Keychain. The Marble app's own, when it is on this
/// phone signed by the same team, is read as well.
enum Keychain {
    private static let service = "app.marbledrive.Reader.drive"

    static func save(address: String, secret: String) {
        clear()
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: address, kSecValueData as String: Data(secret.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock]
        SecItemAdd(q as CFDictionary, nil)
    }

    static func read() -> (address: String, secret: String)? {
        read([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service])
    }

    /// The copy the Marble app keeps for its widgets.
    static func readMarble() -> (address: String, secret: String)? {
        guard let prefix = Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String, prefix.count > 2, !prefix.contains("$") else { return nil }
        return read([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.marbledrive.Marble.shared", kSecAttrAccessGroup as String: prefix + "app.marbledrive.Marble.shared"])
    }

    private static func read(_ base: [String: Any]) -> (address: String, secret: String)? {
        var q = base
        q[kSecReturnAttributes as String] = true
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess, let item = result as? [String: Any],
              let address = item[kSecAttrAccount as String] as? String, let data = item[kSecValueData as String] as? Data else { return nil }
        return (address, String(decoding: data, as: UTF8.self))
    }

    static func clear() {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service] as CFDictionary)
    }
}

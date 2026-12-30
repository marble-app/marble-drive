import UIKit
import XCTest
@testable import Marble

/// The sample shelf is in the app's bundle (Marble/Resources/Fixtures/Reading).
private func sample(_ name: String, _ ext: String) throws -> URL {
    try XCTUnwrap(Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "Fixtures/Reading"), "\(name).\(ext) is not in the app")
}

private func walden() throws -> (String, Book) {
    let text = try String(contentsOf: sample("Walden", "mrbl"), encoding: .utf8)
    return (text, try XCTUnwrap(Book(source: text)))
}

final class BookTests: XCTestCase {
    func testReadsTheSampleBook() throws {
        let (_, book) = try walden()
        XCTAssertEqual(book.title, "Walden")
        XCTAssertGreaterThanOrEqual(book.chapters.count, 4, "the cover and three chapters")
        XCTAssertEqual(book.chapters[1].kicker, "Chapter 1")
        XCTAssertEqual(book.chapters[1].title, "Where I Lived, and What I Lived For")
        XCTAssertEqual(book.at, "c02-3")
        let at = try XCTUnwrap(book.locate("c02-3"))
        XCTAssertEqual(book.chapters[at.chapter].id, "c02")
        XCTAssertGreaterThan(book.totalWords, 3000)
        XCTAssertEqual(book.highlights.count, 1)
        XCTAssertEqual(book.highlights.first?.text, "A written word is the choicest of relics.")
        // Verse keeps its own kind.
        XCTAssertTrue(book.chapters[1].blocks.contains { $0.quoteClass == "lines" })
    }

    func testBodyAttributesChangeAndKeepTheRest() throws {
        let (_, book) = try walden()
        let text = book.replacing(body: ["data-at": "c01-2", "data-face": "garamond"])
        let next = try XCTUnwrap(Book(source: text))
        XCTAssertEqual(next.at, "c01-2")
        XCTAssertEqual(next.setting("face"), "garamond")
        XCTAssertEqual(next.bodyId, "rd")
        XCTAssertEqual(next.setting("library"), "Reading/Library")
        XCTAssertEqual(next.chapters.count, book.chapters.count)
        let prefs = ReadingPrefs(book: next)
        XCTAssertEqual(prefs.face, "garamond")
    }

    func testTypesetsEveryChapter() throws {
        let (_, book) = try walden()
        let setter = Typesetter(book: book, prefs: ReadingPrefs(), theme: .white, page: CGSize(width: 340, height: 700), paged: true, wide: false)
        for c in book.chapters.indices {
            let set = setter.set(c)
            XCTAssertEqual(set.blocks.count, book.chapters[c].blocks.count, "chapter \(c)")
            if c > 0 { XCTAssertGreaterThan(set.text.length, 1000, "chapter \(c)") }
        }
        // The highlight is drawn as a mark.
        let at = try XCTUnwrap(book.locate("c02-6"))
        let set = setter.set(at.chapter)
        var marked = ""
        set.text.enumerateAttribute(.readerMark, in: NSRange(location: 0, length: set.text.length)) { v, r, _ in
            if (v as? String) == "hwalden1" { marked += (set.text.string as NSString).substring(with: r) }
        }
        XCTAssertEqual(marked, "A written word is the choicest of relics.")
    }

    func testAHighlightGoesOnAndComesOffCleanly() throws {
        let (_, book) = try walden()
        let place = try XCTUnwrap(book.locate("c01-2"))
        let chapter = book.chapters[place.chapter]
        let setter = Typesetter(book: book, prefs: ReadingPrefs(), theme: .white, page: CGSize(width: 340, height: 700), paged: true, wide: false)
        let set = setter.set(place.chapter)
        let block = set.blocks[place.block]
        let words = (set.text.string as NSString).substring(with: block)
        let target = (words as NSString).range(of: "I never got my fingers burned")
        XCTAssertNotEqual(target.location, NSNotFound)
        let range = NSRange(location: block.location + target.location, length: target.length)

        let changes = BookMarker.highlight(range, in: set, chapter: chapter, book: book, group: "htest001")
        XCTAssertEqual(changes.count, 1)
        XCTAssertTrue(changes[0].html.contains("<mark class=\"hl\" data-marble-id=\"htest001\" data-g=\"htest001\">I never got my fingers burned</mark>"), changes[0].html)
        let marked = try XCTUnwrap(Book(source: book.replacing(inners: changes.map { ($0.block.node, $0.html) })))
        XCTAssertEqual(marked.highlights.count, 2)
        XCTAssertEqual(marked.highlights.first { $0.id == "htest001" }?.text, "I never got my fingers burned")

        let off = BookMarker.remove("htest001", chapter: marked.chapters[place.chapter], book: marked)
        XCTAssertEqual(off.count, 1)
        XCTAssertEqual(off[0].html, changes[0].before, "taking a highlight off gives back the paragraph as it was")
    }

    func testAHighlightAcrossTwoParagraphs() throws {
        let (_, book) = try walden()
        let place = try XCTUnwrap(book.locate("c01-6"))
        let set = Typesetter(book: book, prefs: ReadingPrefs(), theme: .white, page: CGSize(width: 340, height: 700), paged: true, wide: false).set(place.chapter)
        let a = set.blocks[place.block], b = set.blocks[place.block + 1]
        let range = NSRange(location: a.location + a.length - 30, length: b.location - (a.location + a.length - 30) + 20)
        let changes = BookMarker.highlight(range, in: set, chapter: book.chapters[place.chapter], book: book, group: "htest002")
        XCTAssertEqual(changes.count, 2)
        let marked = try XCTUnwrap(Book(source: book.replacing(inners: changes.map { ($0.block.node, $0.html) })))
        XCTAssertEqual(marked.highlights.filter { $0.id == "htest002" }.count, 1, "one highlight, two marks")
    }
}

final class ShelfTests: XCTestCase {
    func testReadsTheShelves() throws {
        let library = try String(contentsOf: sample("Library", "mrbl"), encoding: .utf8)
        let books = Shelves.books(in: library)
        XCTAssertEqual(books.map(\.path), ["Reading/Books/Walden"])
        XCTAssertNotNil(books.first?.coverURI)

        let reader = try String(contentsOf: sample("Paper Reader", "mrbl"), encoding: .utf8)
        let papers = Shelves.papers(in: reader, doc: "Reading/Papers/Paper Reader")
        XCTAssertEqual(papers.count, 1)
        XCTAssertEqual(papers.first?.path, "Reading/Papers/Darwin.pdf")
        XCTAssertEqual(papers.first?.title, "On the Origin of Species: Introduction")
        XCTAssertEqual(papers.first?.rowId, "pp-darwin")
        XCTAssertEqual(papers.first?.page, 1)
    }

    func testAPapersPageGoesInItsRowOnly() throws {
        let text = try String(contentsOf: sample("Paper Reader", "mrbl"), encoding: .utf8)
        let row = try XCTUnwrap(Shelves.papers(in: text, doc: "d").first?.rowId)
        let once = Shelves.setting("data-at", to: "3", on: row, in: text)
        XCTAssertEqual(Shelves.papers(in: once, doc: "d").first?.page, 3)
        let twice = Shelves.setting("data-at", to: "12", on: row, in: once)
        XCTAssertEqual(Shelves.papers(in: twice, doc: "d").first?.page, 12)
        XCTAssertEqual(Shelves.setting("data-at", to: "3", on: row, in: twice), once)
        XCTAssertEqual(Shelves.setting("data-at", to: "3", on: "nobody", in: text), text)
    }

    func testWantToReadGoesInTheListAndComesOut() throws {
        let text = try String(contentsOf: sample("Library", "mrbl"), encoding: .utf8)
        XCTAssertTrue(Shelves.isLibrary(text))
        let before = Shelves.want(in: text)
        XCTAssertEqual(before.list, "want")
        XCTAssertEqual(before.items.map(\.title), ["Middlemarch"])
        XCTAssertEqual(before.items.first?.author, "George Eliot")
        let row = Shelves.wantRow(title: "Pride & Prejudice", author: "Jane Austen")
        let after = Shelves.adding(row.html, to: "want", in: text)
        XCTAssertEqual(Shelves.want(in: after).items.map(\.title), ["Middlemarch", "Pride & Prejudice"])
        XCTAssertEqual(Shelves.want(in: after).items.last?.id, row.id)
        XCTAssertEqual(Shelves.books(in: after), Shelves.books(in: text))
        XCTAssertEqual(Shelves.removing(row.id, from: after), text)
    }
}

/// The shelves as the app finds them in a drive: the sample one.
@MainActor
final class ReadingStoreTests: XCTestCase {
    private func shelves() async throws -> (ReadingStore, DemoDriveClient) {
        let client = DemoDriveClient(), store = ReadingStore()
        store.use(client, address: "Demo drive")
        await store.refresh(documents: try await client.documents())
        return (store, client)
    }

    func testFindsTheLibraryAndWhatItLists() async throws {
        let (store, _) = try await shelves()
        XCTAssertEqual(store.library, "Reading/Library")
        XCTAssertEqual(store.books.map(\.path), ["Reading/Books/Walden"])
        XCTAssertEqual(store.papers.map(\.path), ["Reading/Papers/Darwin.pdf"])
        XCTAssertEqual(store.want.map(\.title), ["Middlemarch"])
        XCTAssertEqual(store.kind(of: "Reading/Books/Walden"), .book)
        XCTAssertEqual(store.kind(of: "Reading/Library"), .library)
        XCTAssertEqual(store.kind(of: "Reading/Papers/Paper Reader"), .papers)
        XCTAssertNil(store.kind(of: "Home/Groceries"))
        XCTAssertNil(store.error)
        // Never opened here, but left partway elsewhere: offered to pick up.
        XCTAssertEqual(store.continueItem?.title, "Walden")
        XCTAssertGreaterThan(store.marks["Reading/Books/Walden"]?.fraction ?? 0, 0.1)
    }

    func testOnlyABookOpensOverTheApp() async throws {
        let (store, _) = try await shelves()
        XCTAssertFalse(store.open("Reading/Library"))
        XCTAssertNil(store.opened)
        XCTAssertTrue(store.open("Reading/Books/Walden"))
        XCTAssertEqual(store.opened?.title, "Walden")
        store.forget("Reading/Books/Walden")
        XCTAssertFalse(store.open("Reading/Books/Walden"), "a book that can't be set opens as its page")
    }

    func testAWantedBookStaysAfterReadingTheShelvesAgain() async throws {
        let (store, client) = try await shelves()
        store.addWanted(title: " Emma ", author: "Jane Austen")
        store.addWanted(title: "  ", author: "Nobody")
        XCTAssertEqual(store.want.map(\.title), ["Middlemarch", "Emma"])
        await store.refresh(documents: try await client.documents())
        XCTAssertEqual(store.want.map(\.title), ["Middlemarch", "Emma"])
        store.removeWanted(try XCTUnwrap(store.want.first))
        await store.refresh(documents: try await client.documents())
        XCTAssertEqual(store.want.map(\.title), ["Emma"])
        XCTAssertEqual(store.waiting, 0)
    }

    func testSigningOutEmptiesTheShelves() async throws {
        let (store, _) = try await shelves()
        store.use(nil, address: "")
        XCTAssertTrue(store.books.isEmpty && store.papers.isEmpty && store.want.isEmpty)
        XCTAssertNil(store.library)
        XCTAssertNil(store.kind(of: "Reading/Books/Walden"))
    }
}

final class ReflowTests: XCTestCase {
    func testCutsTheSamplePaper() throws {
        let paper = try XCTUnwrap(ReflowedPaper(url: sample("Darwin", "pdf")))
        paper.study()
        XCTAssertNotNil(paper.hint, "the sample is set in two columns")
        let h = Double(paper.h) / Double(Reflow.S)
        XCTAssertGreaterThan(h, 7)
        XCTAssertLessThan(h, 16)
        var words = 0, figures = 0
        for i in 0..<paper.pageCount {
            for piece in paper.pieces(i) {
                switch piece {
                case .word: words += 1
                case .figure: figures += 1
                case .breakLine: break
                }
            }
        }
        print("reflow: pages \(paper.pageCount) h \(h) words \(words) figures \(figures)")
        XCTAssertGreaterThan(words, 1500)
        XCTAssertGreaterThanOrEqual(figures, 1)
        let laid = Reflow.layout(paper.pieces(1), h: paper.h, width: 353, zoom: paper.zoom(for: 17))
        XCTAssertGreaterThan(laid.height, 800)
        XCTAssertTrue(laid.placed.allSatisfy { $0.frame.maxX <= 353.5 }, "nothing runs past the column")
    }
}

/// Closing and opening again, or setting the pages again, must not lose the place.
@MainActor
final class PlaceTests: XCTestCase {
    func testEveryScreenOpensAgainWhereItWas() throws {
        let (_, book) = try walden()
        let size = CGSize(width: 340, height: 700)
        let setter = Typesetter(book: book, prefs: ReadingPrefs(), theme: .white, page: size, paged: true, wide: false)
        var checked = 0, inside = 0
        for c in book.chapters.indices {
            let pages = ChapterPages(set: setter.set(c), column: size, columns: 1)
            for s in 0..<pages.screens {
                let shown = pages.characters(onScreen: s)
                XCTAssertEqual(pages.screen(for: shown.location), s, "chapter \(c) screen \(s), by its first character")
                let start = pages.set.blocks[pages.block(onScreen: s)].location
                if NSLocationInRange(start, shown) { XCTAssertEqual(pages.screen(for: start), s); checked += 1 } else { inside += 1 }
            }
        }
        print("places: \(checked) screens named by a block, \(inside) inside one paragraph")
        XCTAssertGreaterThan(checked, 10)
    }

    private func engine(_ book: Book, block id: String, offset: Int? = nil) -> (BookEngine, UIWindow) {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        let engine = BookEngine(book: book, prefs: ReadingPrefs(), theme: .white, start: book.locate(id), offset: offset)
        window.rootViewController = engine
        window.isHidden = false
        window.layoutIfNeeded()
        return (engine, window)
    }

    func testOpeningAgainAndAgainStaysOnThePage() throws {
        let (_, book) = try walden()
        var id = "c02-3", offset: Int?
        var first: BookPlace?
        for _ in 0..<4 {
            let (e, w) = engine(book, block: id, offset: offset)
            let p = e.place
            XCTAssertEqual(p.chapter, 2)
            if let first { XCTAssertEqual(p.page, first.page) } else { first = p }
            // Without the phone's own exact place, as after reading on another device.
            let (other, w2) = engine(book, block: try XCTUnwrap(p.blockId))
            XCTAssertEqual(other.place.page, p.page)
            id = try XCTUnwrap(p.blockId)
            offset = p.offset
            w.isHidden = true
            w2.isHidden = true
        }
    }

    func testAnotherSizeAndBackKeepsThePage() throws {
        let (_, book) = try walden()
        let (e, w) = engine(book, block: "c02-3")
        let before = e.place
        var big = ReadingPrefs()
        big.size = 4
        e.update(prefs: big, theme: .white)
        XCTAssertGreaterThan(e.place.pages, before.pages)
        e.update(prefs: ReadingPrefs(), theme: .white)
        XCTAssertEqual(e.place.page, before.page)
        w.frame = CGRect(x: 0, y: 0, width: 402, height: 700)
        w.layoutIfNeeded()
        w.frame = CGRect(x: 0, y: 0, width: 402, height: 874)
        w.layoutIfNeeded()
        XCTAssertEqual(e.place.page, before.page)
        w.isHidden = true
    }

    func testAPaperOpensAtItsPage() async throws {
        let paper = try XCTUnwrap(ReflowedPaper(url: sample("Darwin", "pdf")))
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 402, height: 874))
        let host = UIViewController()
        window.rootViewController = host
        window.isHidden = false
        let view = ReflowView(frame: window.bounds)
        host.view.addSubview(view)
        let arrived = expectation(description: "at the page")
        arrived.assertForOverFulfill = false
        var got: (Int, Double)?
        view.onPage = { got = ($0, $1); arrived.fulfill() }
        window.layoutIfNeeded()
        view.layoutIfNeeded()
        view.load(paper, at: 2, into: 0.4)
        await fulfillment(of: [arrived], timeout: 60)
        XCTAssertEqual(got?.0, 2)
        XCTAssertEqual(got?.1 ?? 0, 0.4, accuracy: 0.02)
        // Bigger words, the same place.
        view.style(size: 22, ink: .black, page: .white, dark: false)
        XCTAssertEqual(view.currentPlace().page, 2)
        XCTAssertEqual(view.currentPlace().into, 0.4, accuracy: 0.03)
        // On to a page that may still be waiting to be cut.
        let next = expectation(description: "at the next page")
        next.assertForOverFulfill = false
        view.onPage = { p, _ in if p == 3 { next.fulfill() } }
        view.go(to: 3)
        await fulfillment(of: [next], timeout: 60)
        XCTAssertEqual(view.currentPlace().page, 3)
        window.isHidden = true
    }
}

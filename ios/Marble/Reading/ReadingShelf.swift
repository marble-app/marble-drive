import SwiftUI
import UIKit

/// The drive's Library, and its page of papers, drawn as shelves: what you
/// were reading, the books, the papers, and what you mean to read next.
/// DocumentScreen shows it in place of the page, which is one tap away.
struct ReadingShelf: View {
    let kind: ReadingStore.Kind
    /// The document these shelves are: a page of papers shows only its own.
    let path: String

    @Environment(DriveSession.self) private var session
    @Environment(\.chromeScroll) private var chromeScroll
    @State private var adding = false
    @State private var newTitle = ""
    @State private var newAuthor = ""

    private var reading: ReadingStore { session.reading }
    private var books: [ShelfItem] { kind == .library ? reading.books : [] }
    private var papers: [ShelfItem] { kind == .library ? reading.papers : reading.papers.filter { $0.readerDoc == path } }
    private var wanted: [WantedBook] { kind == .library ? reading.want : [] }
    private var bare: Bool { books.isEmpty && papers.isEmpty && wanted.isEmpty }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 30) {
                status
                if kind == .library, let item = reading.continueItem {
                    ContinueCard(item: item, mark: reading.marks[item.path], cover: reading.covers[item.path]) { reading.opened = item }
                }
                if !books.isEmpty {
                    section("Books") {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 104, maximum: 150), spacing: 18, alignment: .top)], alignment: .leading, spacing: 24) {
                            ForEach(books) { item in
                                Button { reading.opened = item } label: {
                                    BookTile(item: item, cover: reading.covers[item.path], fraction: reading.marks[item.path]?.fraction)
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("book-\(item.title)")
                            }
                        }
                    }
                }
                if !papers.isEmpty {
                    if kind == .library { section("Papers") { paperRows } } else { paperRows }
                }
                if kind == .library, !bare {
                    section("Want to read") { wantRows }
                }
                if bare {
                    if reading.loadedOnce {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Nothing to read yet").font(.headline).foregroundStyle(Palette.ink)
                            Text(kind == .library ? "Books you make readable, and PDFs in the same folder as this page, show up here." : "Papers added to this page show up here.")
                                .font(.subheadline).foregroundStyle(Palette.muted)
                        }
                        .padding(.top, 40)
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
                    }
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.top, Space.s)
            .padding(.bottom, 40)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Palette.paper.ignoresSafeArea())
        .onScrollGeometryChange(for: CGFloat.self) { $0.contentOffset.y + $0.contentInsets.top } action: { old, new in
            // The ask bar steps aside while you look down the shelves.
            if new < 40 { chromeScroll(false) }
            else if new - old > 8 { chromeScroll(true) }
            else if old - new > 8 { chromeScroll(false) }
        }
        .refreshable { await reading.refresh(documents: session.documents) }
        .task {
            await reading.refresh(documents: session.documents)
            await reading.prefetch()
        }
        .alert("Want to read", isPresented: $adding) {
            TextField("Title", text: $newTitle)
            TextField("Author", text: $newAuthor)
            Button("Cancel", role: .cancel) {}
            Button("Add") { reading.addWanted(title: newTitle, author: newAuthor) }
        }
    }

    private var paperRows: some View {
        VStack(spacing: 0) {
            ForEach(papers) { item in
                Button { reading.opened = item } label: { ShelfPaperRow(item: item) }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("paper-\(item.title)")
                if item.id != papers.last?.id { Divider().overlay(Palette.line) }
            }
        }
    }

    private var wantRows: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(wanted) { book in
                HStack(spacing: Space.m) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(book.title).font(.body.weight(.medium)).foregroundStyle(Palette.ink)
                        if !book.author.isEmpty { Text(book.author).font(.footnote).foregroundStyle(Palette.muted) }
                    }
                    Spacer(minLength: Space.s)
                    Menu {
                        Button("Remove from the list", systemImage: "trash", role: .destructive) { withAnimation(Motion.settle) { reading.removeWanted(book) } }
                    } label: {
                        Image(systemName: "ellipsis").foregroundStyle(Palette.faint).frame(width: 44, height: 44).contentShape(.rect)
                    }
                    .accessibilityLabel("More for \(book.title)")
                    .padding(.trailing, -12)
                }
                .padding(.vertical, 6)
                .accessibilityElement(children: .contain)
                Divider().overlay(Palette.line)
            }
            Button {
                newTitle = ""
                newAuthor = ""
                adding = true
            } label: {
                Label("Add a book", systemImage: "plus").font(.body).foregroundStyle(Palette.accentInk).frame(minHeight: 48).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("want-add")
        }
    }

    private var statusLines: [(text: String, danger: Bool)] {
        var lines: [(text: String, danger: Bool)] = []
        if reading.offline { lines.append(("Away from your drive. Reading what’s kept on this phone.", false)) }
        if reading.waiting > 0 { lines.append(("\(reading.waiting) \(reading.waiting == 1 ? "change" : "changes") waiting to reach your drive.", false)) }
        if let error = reading.error { lines.append((error, true)) }
        return lines
    }

    @ViewBuilder private var status: some View {
        let lines = statusLines
        if !lines.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(lines, id: \.text) { line in
                    Text(line.text).font(.footnote).foregroundStyle(line.danger ? Palette.danger : Palette.muted)
                }
            }
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(Palette.ink)
            content()
        }
    }
}

/// The book or paper open over the app.
struct ReadingCover: View {
    let item: ShelfItem
    let reading: ReadingStore

    var body: some View {
        if item.kind == .book {
            BookScreen(model: BookModel(item: item, reading: reading))
        } else {
            PaperScreen(model: PaperModel(item: item, reading: reading))
        }
    }
}

/// The front of the drive: the book you are in, and the way to the rest.
struct ReadingSection: View {
    let library: String
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute

    var body: some View {
        let reading = session.reading
        Section {
            if let item = reading.continueItem {
                ContinueCard(item: item, mark: reading.marks[item.path], cover: reading.covers[item.path], inList: true) { reading.opened = item }
                    .listRowInsets(EdgeInsets())
                    .listRowSeparator(.hidden)
            } else {
                Button { openRoute(.document(library)) } label: {
                    HStack {
                        Text("Library").font(.rowTitle).foregroundStyle(Palette.ink)
                        Spacer(minLength: Space.s)
                        Text("\(reading.books.count) \(reading.books.count == 1 ? "book" : "books"), \(reading.papers.count) \(reading.papers.count == 1 ? "paper" : "papers")").font(.rowDetail).foregroundStyle(Palette.muted)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.faint)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        } header: {
            HStack(alignment: .firstTextBaseline) {
                SectionTitle(reading.continueItem == nil ? "Reading" : "Continue reading")
                Spacer()
                if reading.continueItem != nil {
                    Button("Library") { openRoute(.document(library)) }
                        .font(.subheadline)
                        .foregroundStyle(Palette.accentInk)
                        .textCase(nil)
                        .accessibilityIdentifier("reading-library")
                }
            }
        }
    }
}

/// What you were reading, to open again in one tap.
struct ContinueCard: View {
    let item: ShelfItem
    let mark: ReadingMark?
    let cover: UIImage?
    /// A row under a heading that says what it is for, not a card of its own.
    var inList = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 16) {
                if item.kind == .book {
                    Cover(title: item.title, author: item.author, image: cover).frame(width: 64, height: 96)
                } else {
                    PaperMark().frame(width: 64, height: 84)
                }
                VStack(alignment: .leading, spacing: 4) {
                    if !inList { Text("Continue").font(.caption.weight(.medium)).foregroundStyle(Palette.accentInk) }
                    Text(item.title).font(.headline).foregroundStyle(Palette.ink).lineLimit(2).multilineTextAlignment(.leading)
                    if let mark, !mark.chapter.isEmpty {
                        Text(mark.chapter).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
                    }
                    if let f = mark?.fraction, item.kind == .book {
                        ProgressLine(fraction: f).padding(.top, 6)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.faint)
            }
            .padding(14)
            .background {
                if !inList {
                    RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.card)
                        .stroke(Palette.line)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("continue")
    }
}

struct ProgressLine: View {
    let fraction: Double
    var body: some View {
        HStack(spacing: 8) {
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Palette.line)
                    Capsule().fill(Palette.accentInk).frame(width: max(3, g.size.width * min(1, fraction)))
                }
            }
            .frame(height: 3)
            Text("\(Int((fraction * 100).rounded()))%").font(.caption2.monospacedDigit()).foregroundStyle(Palette.faint)
        }
    }
}

struct BookTile: View {
    let item: ShelfItem
    let cover: UIImage?
    let fraction: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Cover(title: item.title, author: item.author, image: cover)
                .aspectRatio(2 / 3, contentMode: .fit)
            Text(item.title).font(.footnote.weight(.medium)).foregroundStyle(Palette.ink).lineLimit(2)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.author).lineLimit(1)
                if let f = fraction, f > 0.001 {
                    Text(f > 0.985 ? "Read" : "\(Int((f * 100).rounded()))%").monospacedDigit()
                }
            }
            .font(.caption2)
            .foregroundStyle(Palette.muted)
        }
    }
}

/// A book's cover; a plain one set in type when the book has none.
struct Cover: View {
    let title: String
    let author: String
    let image: UIImage?

    var body: some View {
        let _ = ReadingFonts.ready
        Group {
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: .fill)
            } else {
                ZStack(alignment: .topLeading) {
                    Palette.paper2
                    VStack(alignment: .leading, spacing: 6) {
                        Text(title).font(.custom("Literata-SemiBold", size: 14, relativeTo: .footnote)).foregroundStyle(Palette.ink).lineLimit(5)
                        Spacer(minLength: 0)
                        Text(author).font(.custom("Literata-Regular", size: 10, relativeTo: .caption2)).foregroundStyle(Palette.muted).lineLimit(2)
                    }
                    .padding(10)
                }
            }
        }
        .clipShape(.rect(cornerRadius: 6, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 6, style: .continuous).stroke(Palette.line, lineWidth: 0.5))
        .accessibilityHidden(true)
    }
}

/// A paper, drawn as a page with a few lines on it.
struct PaperMark: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 4, style: .continuous)
            .fill(Palette.card)
            .overlay(RoundedRectangle(cornerRadius: 4, style: .continuous).stroke(Palette.line))
            .overlay(alignment: .topLeading) {
                VStack(alignment: .leading, spacing: 4) {
                    Capsule().fill(Palette.faint.opacity(0.6)).frame(width: 34, height: 3)
                    ForEach(0..<6, id: \.self) { i in
                        HStack(spacing: 4) {
                            Capsule().fill(Palette.line).frame(width: 20, height: 2)
                            Capsule().fill(Palette.line).frame(width: i == 5 ? 10 : 20, height: 2)
                        }
                    }
                }
                .padding(9)
            }
            .accessibilityHidden(true)
    }
}

struct ShelfPaperRow: View {
    let item: ShelfItem

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.title).font(.body.weight(.medium)).foregroundStyle(Palette.ink).lineLimit(3).multilineTextAlignment(.leading)
                let by = [item.author, item.detail].filter { !$0.isEmpty }.joined(separator: " · ")
                if !by.isEmpty { Text(by).font(.footnote).foregroundStyle(Palette.muted).lineLimit(1) }
            }
            Spacer(minLength: 8)
            if let page = item.page, page > 1 {
                Text(item.pages.map { "p. \(page) of \($0)" } ?? "p. \(page)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(Palette.faint)
                    .padding(.top, 3)
            } else if let pages = item.pages {
                Text("\(pages) pages").font(.caption.monospacedDigit()).foregroundStyle(Palette.faint).padding(.top, 3)
            }
        }
        .padding(.vertical, 12)
        .contentShape(.rect)
    }
}

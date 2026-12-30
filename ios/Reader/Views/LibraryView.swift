import SwiftUI
import UIKit

/// The shelves: what you were reading, the books, the papers.
struct LibraryView: View {
    @Environment(Session.self) private var session
    @Environment(\.horizontalSizeClass) private var width
    @State private var open: ShelfItem?
    @State private var openSheet: BookScreen.Sheet?
    @State private var openChrome = false
    @State private var shown = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 30) {
                    status
                    if let item = session.continueItem {
                        ContinueCard(item: item, mark: session.marks[item.path], cover: session.covers[item.path]) { show(item) }
                    }
                    if !session.books.isEmpty {
                        section("Books") {
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 104, maximum: 150), spacing: 18, alignment: .top)], alignment: .leading, spacing: 24) {
                                ForEach(session.books) { item in
                                    Button { show(item) } label: {
                                        BookTile(item: item, cover: session.covers[item.path], fraction: session.marks[item.path]?.fraction)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityIdentifier("book-\(item.title)")
                                }
                            }
                        }
                    }
                    if !session.papers.isEmpty {
                        section("Papers") {
                            VStack(spacing: 0) {
                                ForEach(session.papers) { item in
                                    Button { show(item) } label: { PaperRow(item: item) }
                                        .buttonStyle(.plain)
                                        .accessibilityIdentifier("paper-\(item.title)")
                                    if item.id != session.papers.last?.id { Divider().overlay(Palette.line) }
                                }
                            }
                        }
                    }
                    if session.books.isEmpty && session.papers.isEmpty && !session.loading {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Nothing to read yet").font(.headline).foregroundStyle(Palette.ink)
                            Text("Books you make readable in your drive’s Library, and PDFs in its \(session.root) folder, show up here.")
                                .font(.subheadline).foregroundStyle(Palette.muted)
                        }
                        .padding(.top, 40)
                    }
                }
                // In line with the title at every width.
                .scenePadding(.horizontal)
                .padding(.horizontal, width == .regular ? 4 : 0)
                .padding(.top, 8)
                .padding(.bottom, 40)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(Palette.paper)
            .navigationTitle("Reading")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { AccountMenu() }
            }
            .refreshable { await session.refresh() }
        }
        .task {
            await session.refresh()
            openForScreenshot()
        }
        .fullScreenCover(item: $open) { item in
            if item.kind == .book {
                let model = BookModel(item: item, session: session)
                BookScreen(model: model, startSheet: openSheet, startChrome: openChrome)
            } else {
                PaperScreen(model: PaperModel(item: item, session: session))
            }
        }
    }

    private func show(_ item: ShelfItem) {
        openSheet = nil
        openChrome = false
        open = item
    }

    /// For the screenshots CI takes: `-ReaderScreen book|chrome|type|contents|paper|paper-chrome`.
    private func openForScreenshot() {
        guard !shown, let screen = UserDefaults.standard.string(forKey: "ReaderScreen") else { return }
        shown = true
        if screen.hasPrefix("paper"), let p = session.papers.first { open = p; return }
        guard let b = session.books.first else { return }
        openSheet = screen == "type" ? .type : screen == "contents" ? .contents : nil
        openChrome = screen == "chrome"
        if screen != "library" { open = b }
    }

    private var statusLines: [(text: String, danger: Bool)] {
        var lines: [(text: String, danger: Bool)] = []
        if session.offline { lines.append(("Away from your drive. Reading what’s kept on this phone.", false)) }
        if session.waiting > 0 { lines.append(("\(session.waiting) \(session.waiting == 1 ? "change" : "changes") waiting to reach your drive.", false)) }
        if let error = session.error { lines.append((error, true)) }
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

/// What you were reading, to open again in one tap.
struct ContinueCard: View {
    let item: ShelfItem
    let mark: ReadingMark?
    let cover: UIImage?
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
                    Text("Continue").font(.caption.weight(.medium)).foregroundStyle(Palette.accentInk)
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
            .background(Palette.card, in: .rect(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Palette.line))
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

struct PaperRow: View {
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

struct AccountMenu: View {
    @Environment(Session.self) private var session

    var body: some View {
        Menu {
            if let drive = session.drive {
                Section(drive.isDemo ? "A sample shelf, on this phone only" : (URL(string: drive.address)?.host ?? drive.address)) {
                    Button { Task { await session.refresh() } } label: { Label("Check the drive again", systemImage: "arrow.clockwise") }
                    Button(role: drive.isDemo ? nil : .destructive) { session.signOut() } label: {
                        Label(drive.isDemo ? "Sign in to your drive" : "Sign out", systemImage: drive.isDemo ? "person.crop.circle" : "rectangle.portrait.and.arrow.right")
                    }
                }
            }
        } label: {
            Image(systemName: "person.crop.circle").font(.system(size: 19))
        }
        .accessibilityLabel("Drive")
        .tint(Palette.ink)
    }
}

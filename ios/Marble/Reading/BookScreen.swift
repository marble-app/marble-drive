import SwiftUI
import UIKit

/// A book, open. By default nothing but the page: no bars, no clock, no home
/// line. A tap in the middle brings the bars back; the edges turn pages.
struct BookScreen: View {
    @State var model: BookModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var system
    @State private var sheet: Sheet?
    @State private var scrub: Double?

    enum Sheet: String, Identifiable { case type, contents; var id: String { rawValue } }

    private var theme: PageTheme { PageTheme.named(model.prefs.theme, system: system == .dark) }

    var body: some View {
        ZStack {
            Color(theme.page).ignoresSafeArea()
            if let book = model.book {
                BookPage(model: model, book: book, prefs: model.prefs, theme: theme)
                    .ignoresSafeArea()
                if model.prefs.flow == "scroll" { TopStrip(color: theme.page) }
                if model.prefs.showWhere && !model.chrome { folio }
                if model.chrome { bars(book).transition(.opacity) }
            } else if let failed = model.failed {
                VStack(spacing: 14) {
                    Text(failed).font(.body).foregroundStyle(Color(theme.muted)).multilineTextAlignment(.center)
                    Button("Show the web page") { model.reading.forget(model.item.path); showWebPage() }.buttonStyle(.bordered)
                    Button("Close") { dismiss() }.tint(Color(theme.muted))
                }
                .padding(32)
            } else {
                ProgressView().tint(Color(theme.faint))
            }
        }
        .statusBarHidden(!model.chrome)
        .persistentSystemOverlays(model.chrome ? .automatic : .hidden)
        .animation(.easeOut(duration: 0.18), value: model.chrome)
        .environment(\.colorScheme, theme.scheme)
        .task {
            await model.load()
            let opening = model.reading.opening
            if opening.chrome || opening.sheet != nil { model.chrome = true }
            sheet = opening.sheet
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = model.prefs.keepAwake }
        .onChange(of: model.prefs.keepAwake) { _, on in UIApplication.shared.isIdleTimerDisabled = on }
        .onDisappear {
            model.leave()
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .sheet(item: $sheet) { which in
            Group {
                switch which {
                case .type: TypeSheet(prefs: Binding(get: { model.prefs }, set: { model.set($0) }))
                case .contents: ContentsSheet(model: model) { sheet = nil }
                }
            }
            .environment(\.colorScheme, theme.scheme)
        }
        .sheet(item: $model.note) { note in
            FootnoteSheet(note: note, prefs: model.prefs, theme: theme)
        }
    }

    /// The book's own web page, once this place has reached the drive.
    private func showWebPage() {
        model.leave()
        model.reading.webNext = model.item.path
        Task {
            await model.reading.settle()
            dismiss()
        }
    }

    // MARK: the quiet line

    private var folio: some View {
        VStack {
            Spacer()
            Text(model.whereLine)
                .font(.system(size: 11).monospacedDigit())
                .foregroundStyle(Color(theme.faint))
                .padding(.bottom, 8)
                .allowsHitTesting(false)
        }
    }

    // MARK: the bars

    private func bars(_ book: Book) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                barButton("xmark", "Close the book") { model.leave(); dismiss() }
                    .accessibilityIdentifier("reading-close")
                Spacer(minLength: 8)
                Text(book.title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color(theme.ink))
                    .lineLimit(1)
                Spacer(minLength: 8)
                barButton("safari", "Show the web page") { showWebPage() }
                    .accessibilityIdentifier("reading-web")
                barButton("list.bullet", "Contents") { sheet = .contents }
                    .accessibilityIdentifier("reading-contents")
                barButton("textformat.size", "Type and colour") { sheet = .type }
                    .accessibilityIdentifier("reading-type")
            }
            .padding(.horizontal, 6)
            .frame(height: 50)
            .glassEffect(.regular, in: .capsule)
            .padding(.horizontal, 12)
            .padding(.top, 4)

            Spacer()

            VStack(spacing: 6) {
                HStack {
                    Text(scrub.map { model.chapterName(at: $0) } ?? model.chapter?.name ?? "")
                        .lineLimit(1)
                    Spacer(minLength: 12)
                    Text(scrub.map { "\(Int(($0 * 100).rounded()))%" } ?? (model.minutesLeft <= 1 ? "Under a minute left" : "\(model.minutesLeft) min left"))
                        .monospacedDigit()
                        .foregroundStyle(Color(theme.muted))
                }
                .font(.footnote)
                .foregroundStyle(Color(theme.ink))
                Slider(value: Binding(get: { scrub ?? model.fraction }, set: { scrub = $0 }), in: 0...1) { editing in
                    if !editing, let to = scrub {
                        model.jump(to: to)
                        scrub = nil
                    }
                }
                .tint(Color(theme.accent))
                .accessibilityLabel("Place in the book")
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .glassEffect(.regular, in: .rect(cornerRadius: 22, style: .continuous))
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }

    private func barButton(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 17, weight: .medium))
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .foregroundStyle(Color(theme.ink))
        .accessibilityLabel(label)
    }
}

/// The page's own colour behind the camera and clock, so words that scroll
/// stop below them and don't run round the camera.
struct TopStrip: View {
    let color: UIColor
    var body: some View {
        VStack(spacing: 0) {
            Color.clear.frame(height: 0).background(Color(color), ignoresSafeAreaEdges: .top)
            Spacer(minLength: 0)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The page engine, in SwiftUI.
struct BookPage: UIViewControllerRepresentable {
    let model: BookModel
    let book: Book
    let prefs: ReadingPrefs
    let theme: PageTheme

    func makeUIViewController(context: Context) -> BookEngine {
        let engine = BookEngine(book: book, prefs: prefs, theme: theme, start: book.locate(book.at), offset: model.startOffset)
        let model = self.model
        engine.onChrome = { [weak model] in model?.chrome.toggle() }
        engine.onHideChrome = { [weak model] in if model?.chrome == true { model?.chrome = false } }
        engine.onMove = { [weak model] in model?.moved($0) }
        engine.onHighlight = { [weak model] c, r, s in model?.highlight(chapter: c, range: r, set: s) }
        engine.onRemoveHighlight = { [weak model] g, c in model?.removeHighlight(g, chapter: c) }
        engine.onNote = { [weak model] in model?.showNote($0) }
        model.engine = engine
        return engine
    }

    func updateUIViewController(_ engine: BookEngine, context: Context) {
        if engine.prefs != prefs || engine.theme != theme { engine.update(prefs: prefs, theme: theme) }
    }
}

/// A footnote, read where you are.
struct FootnoteSheet: View {
    let note: BookModel.Footnote
    let prefs: ReadingPrefs
    let theme: PageTheme

    var body: some View {
        ScrollView {
            Text(note.text)
                .font(Font(Face.named(prefs.face)?.font(prefs.pointSize(wide: false) * 0.94) ?? .systemFont(ofSize: 16)))
                .lineSpacing(5)
                .foregroundStyle(Color(theme.ink))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(24)
        }
        .presentationDetents([.fraction(0.3), .medium])
        .presentationDragIndicator(.visible)
        .environment(\.colorScheme, theme.scheme)
    }
}

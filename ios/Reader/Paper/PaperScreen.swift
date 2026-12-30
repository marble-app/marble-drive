import PDFKit
import SwiftUI
import UIKit

/// One open paper: its PDF, re-wrapped or as printed, and its page, which
/// goes back to the paper's row in the drive's paper reader.
@MainActor
@Observable
final class PaperModel {
    let item: ShelfItem
    let session: Session
    var paper: ReflowedPaper?
    var pdf: PDFDocument?
    var failed: String?
    var chrome = false
    var page = 0
    var pages = 1
    /// How far down the page, 0…1, when the words are set to the screen.
    @ObservationIgnored var into: Double = 0
    /// "reflow" sets the words to the screen; "page" shows the printed page.
    var mode = UserDefaults.standard.string(forKey: "reader.paper.mode") ?? "reflow" {
        didSet { UserDefaults.standard.set(mode, forKey: "reader.paper.mode") }
    }
    var size = UserDefaults.standard.object(forKey: "reader.paper.size") as? Int ?? 0 {
        didSet { UserDefaults.standard.set(size, forKey: "reader.paper.size") }
    }
    var theme = UserDefaults.standard.string(forKey: "reader.paper.theme") ?? "auto" {
        didSet { UserDefaults.standard.set(theme, forKey: "reader.paper.theme") }
    }

    @ObservationIgnored weak var reflow: ReflowView?
    @ObservationIgnored weak var pdfView: PDFView?
    @ObservationIgnored private var written: Int?
    @ObservationIgnored private var timer: Task<Void, Never>?

    init(item: ShelfItem, session: Session) {
        self.item = item
        self.session = session
        page = max(0, (item.page ?? 1) - 1)
        written = item.page
        if let mark = session.marks[item.path], mark.page == page { into = mark.into ?? 0 }
        // For the screenshots CI takes.
        let shot = UserDefaults.standard.integer(forKey: "reader.paper.startPage")
        if shot > 0 { page = shot - 1; into = 0 }
    }

    func load() async {
        guard pdf == nil else { return }
        do {
            let url = try await session.file(item.path)
            guard let doc = PDFDocument(url: url), let cut = ReflowedPaper(url: url) else {
                failed = "This PDF couldn’t be opened."
                return
            }
            pages = doc.pageCount
            page = min(page, max(0, pages - 1))
            pdf = doc
            paper = cut
        } catch {
            failed = (error as? LocalizedError)?.errorDescription ?? "The paper couldn’t be read."
        }
    }

    var pointSize: CGFloat {
        let steps: [Int: CGFloat] = [-2: 0.82, -1: 0.91, 0: 1, 1: 1.1, 2: 1.21, 3: 1.33, 4: 1.48, 5: 1.64]
        return 17 * (steps[size] ?? 1)
    }

    func moved(_ p: Int, into: Double = 0) {
        page = p
        self.into = into
        session.remember(paper: item.path, page: p, pages: pages, into: into)
        timer?.cancel()
        timer = Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard !Task.isCancelled else { return }
            self?.writePage()
        }
    }

    /// The page goes to the paper's row, as the paper reader on the web keeps it.
    func writePage() {
        timer?.cancel()
        let at = page + 1
        guard at != (written ?? 1), let doc = item.readerDoc, let row = item.rowId else { return }
        written = at
        session.file(page: at, row: row, on: doc)
    }

    func go(_ p: Int) {
        let p = max(0, min(p, pages - 1))
        moved(p)
        if mode == "page", let view = pdfView, let target = pdf?.page(at: p) { view.go(to: target) }
        else { reflow?.go(to: p) }
    }
}

struct PaperScreen: View {
    @State var model: PaperModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var system
    @State private var typeSheet = false
    @State private var scrub: Double?

    private var theme: PageTheme { PageTheme.named(model.theme, system: system == .dark) }

    var body: some View {
        ZStack {
            Color(theme.page).ignoresSafeArea()
            if let paper = model.paper, let pdf = model.pdf {
                Group {
                    if model.mode == "page" {
                        PrintedPage(model: model, pdf: pdf, theme: theme)
                    } else {
                        ReflowPage(model: model, paper: paper, theme: theme)
                    }
                }
                .ignoresSafeArea()
                TopStrip(color: theme.page)
                if model.chrome { bars.transition(.opacity) }
            } else if let failed = model.failed {
                VStack(spacing: 14) {
                    Text(failed).foregroundStyle(Color(theme.muted)).multilineTextAlignment(.center)
                    Button("Back to the library") { dismiss() }.buttonStyle(.bordered)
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
            if UserDefaults.standard.string(forKey: "ReaderScreen") == "paper-chrome" { model.chrome = true }
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear {
            model.writePage()
            UIApplication.shared.isIdleTimerDisabled = false
        }
        .sheet(isPresented: $typeSheet) {
            PaperTypeSheet(model: model).environment(\.colorScheme, theme.scheme)
        }
    }

    private var bars: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                button("chevron.left", "Library") { model.writePage(); dismiss() }
                Spacer(minLength: 8)
                Text(model.item.title)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(Color(theme.ink))
                    .lineLimit(1)
                Spacer(minLength: 8)
                button(model.mode == "page" ? "text.justify.left" : "doc", model.mode == "page" ? "Set the words to this screen" : "Show the printed page") {
                    let keep = model.page
                    model.mode = model.mode == "page" ? "reflow" : "page"
                    model.page = keep
                }
                .accessibilityIdentifier("paper-mode")
                button("textformat.size", "Size and colour") { typeSheet = true }
            }
            .padding(.horizontal, 6)
            .frame(height: 50)
            .glassEffect(.regular, in: .capsule)
            .padding(.horizontal, 12)
            .padding(.top, 4)

            Spacer()

            VStack(spacing: 6) {
                HStack {
                    Text("Page \((scrub.map { Int(($0 * Double(model.pages - 1)).rounded()) } ?? model.page) + 1) of \(model.pages)")
                        .monospacedDigit()
                    Spacer()
                    Text(model.item.author).lineLimit(1).foregroundStyle(Color(theme.muted))
                }
                .font(.footnote)
                .foregroundStyle(Color(theme.ink))
                if model.pages > 1 {
                    Slider(value: Binding(get: { scrub ?? Double(model.page) / Double(max(1, model.pages - 1)) }, set: { scrub = $0 }), in: 0...1) { editing in
                        if !editing, let to = scrub {
                            model.go(Int((to * Double(model.pages - 1)).rounded()))
                            scrub = nil
                        }
                    }
                    .tint(Color(theme.accent))
                    .accessibilityLabel("Page")
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .glassEffect(.regular, in: .rect(cornerRadius: 22, style: .continuous))
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }

    private func button(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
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

/// The paper re-wrapped to the screen.
struct ReflowPage: UIViewRepresentable {
    let model: PaperModel
    let paper: ReflowedPaper
    let theme: PageTheme

    func makeUIView(context: Context) -> ReflowView {
        let view = ReflowView(frame: .zero)
        let model = self.model
        view.onTap = { [weak model] zone in
            guard let model else { return }
            if zone == 0 { model.chrome.toggle() } else if model.chrome { model.chrome = false }
        }
        view.onScrollStart = { [weak model] in if model?.chrome == true { model?.chrome = false } }
        view.onPage = { [weak model] p, into in model?.moved(p, into: into) }
        view.style(size: model.pointSize, ink: theme.ink, page: theme.page, dark: theme.dark)
        view.load(paper, at: model.page, into: model.into)
        model.reflow = view
        return view
    }

    func updateUIView(_ view: ReflowView, context: Context) {
        view.style(size: model.pointSize, ink: theme.ink, page: theme.page, dark: theme.dark)
    }
}

/// The printed page, as the PDF has it.
struct PrintedPage: UIViewRepresentable {
    let model: PaperModel
    let pdf: PDFDocument
    let theme: PageTheme

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> PDFView {
        let view = PrintedView()
        view.document = pdf
        view.displayMode = .singlePageContinuous
        view.displayDirection = .vertical
        view.autoScales = true
        view.pageShadowsEnabled = false
        view.backgroundColor = theme.page
        view.start = pdf.page(at: model.page)
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.changed(_:)), name: .PDFViewPageChanged, object: view)
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped(_:)))
        tap.cancelsTouchesInView = false
        view.addGestureRecognizer(tap)
        model.pdfView = view
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        view.backgroundColor = theme.page
    }

    final class Coordinator: NSObject {
        weak var model: PaperModel?
        init(model: PaperModel) { self.model = model }

        @MainActor @objc func changed(_ note: Notification) {
            guard let view = note.object as? PrintedView, view.start == nil, let page = view.currentPage, let doc = view.document else { return }
            let i = doc.index(for: page)
            guard model?.page != i else { return }
            model?.chrome = false
            model?.moved(i)
        }

        @MainActor @objc func tapped(_ g: UITapGestureRecognizer) {
            guard let view = g.view else { return }
            let x = g.location(in: view).x
            if x > view.bounds.width * 0.28 && x < view.bounds.width * 0.72 { model?.chrome.toggle() }
        }
    }
}

/// A PDF view that opens at a page: it can only go there once it has a size.
final class PrintedView: PDFView {
    var start: PDFPage?

    override func layoutSubviews() {
        super.layoutSubviews()
        guard start != nil, bounds.width > 10 else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, let page = self.start else { return }
            if let doc = self.document, doc.index(for: page) > 0 { self.go(to: page) }
            self.start = nil
        }
    }
}

struct PaperTypeSheet: View {
    @Bindable var model: PaperModel

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack(spacing: 0) {
                Button { if model.size > -2 { model.size -= 1 } } label: {
                    Text("A").font(.system(size: 15, design: .serif)).frame(maxWidth: .infinity, minHeight: 44)
                }
                .disabled(model.size <= -2)
                .accessibilityLabel("Smaller text")
                HStack(spacing: 6) {
                    ForEach(-2...5, id: \.self) { s in
                        Circle().fill(s <= model.size ? Palette.ink : Palette.line).frame(width: 5, height: 5)
                    }
                }
                Button { if model.size < 5 { model.size += 1 } } label: {
                    Text("A").font(.system(size: 24, design: .serif)).frame(maxWidth: .infinity, minHeight: 44)
                }
                .disabled(model.size >= 5)
                .accessibilityLabel("Larger text")
            }
            .foregroundStyle(Palette.ink)
            .background(Palette.paper2, in: .rect(cornerRadius: 14, style: .continuous))
            .opacity(model.mode == "page" ? 0.4 : 1)
            .disabled(model.mode == "page")

            Picker("Colour", selection: $model.theme) {
                Text("Match phone").tag("auto")
                Text("White").tag("light")
                Text("Paper").tag("paper")
                Text("Dark").tag("dark")
            }
            .pickerStyle(.segmented)

            Picker("Show", selection: $model.mode) {
                Text("Fit to screen").tag("reflow")
                Text("Printed page").tag("page")
            }
            .pickerStyle(.segmented)

            Text(model.mode == "page" ? "The page as printed. Pinch to zoom." : "The paper’s own words, set again in one column. Figures stay whole.")
                .font(.footnote)
                .foregroundStyle(Palette.muted)
        }
        .padding(22)
        .presentationDetents([.height(280)])
        .presentationDragIndicator(.visible)
    }
}

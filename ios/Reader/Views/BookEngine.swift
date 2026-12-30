import UIKit

/// Where the reader is in a book.
struct BookPlace: Equatable {
    var chapter: Int
    var page: Int
    var pages: Int
    /// The block at the top of the page, for the file's `data-at`.
    var blockId: String?
    /// The first character on the page, counted in the chapter: exact on this phone.
    var offset = 0
    /// How far through the chapter, 0…1.
    var inChapter: Double
}

/// One chapter's pages: its text laid out into a column per page.
final class ChapterPages {
    private(set) var set: SetChapter
    let storage: NSTextStorage
    let manager = NSLayoutManager()
    private(set) var containers: [NSTextContainer] = []
    let columns: Int

    init(set: SetChapter, column: CGSize, columns: Int) {
        self.set = set
        self.columns = columns
        storage = NSTextStorage(attributedString: set.text)
        manager.usesFontLeading = false
        storage.addLayoutManager(manager)
        var guardCount = 0
        while guardCount < 4000 {
            guardCount += 1
            let c = NSTextContainer(size: column)
            c.lineFragmentPadding = 0
            manager.addTextContainer(c)
            containers.append(c)
            let glyphs = manager.glyphRange(for: c)
            if NSMaxRange(glyphs) >= manager.numberOfGlyphs { break }
        }
        // A last column with nothing in it is not a page.
        while containers.count > 1, manager.glyphRange(for: containers[containers.count - 1]).length == 0 {
            manager.removeTextContainer(at: containers.count - 1)
            containers.removeLast()
        }
    }

    /// The same words newly set (a highlight added): the layout stays.
    func replace(set: SetChapter) {
        self.set = set
        storage.setAttributedString(set.text)
    }

    /// Screens: a page on a phone, two side by side on a wide iPad.
    var screens: Int { (containers.count + columns - 1) / columns }

    func containers(onScreen s: Int) -> [NSTextContainer] {
        let a = s * columns
        return Array(containers[min(a, containers.count)..<min(a + columns, containers.count)])
    }

    func characters(onScreen s: Int) -> NSRange {
        let cs = containers(onScreen: s)
        guard let first = cs.first, let last = cs.last else { return NSRange(location: 0, length: 0) }
        let a = manager.characterRange(forGlyphRange: manager.glyphRange(for: first), actualGlyphRange: nil)
        let b = manager.characterRange(forGlyphRange: manager.glyphRange(for: last), actualGlyphRange: nil)
        return NSRange(location: a.location, length: NSMaxRange(b) - a.location)
    }

    /// The block that names a screen: the first one that starts on it, so that
    /// opening the book at that block comes back to this screen. A screen inside
    /// one long paragraph has none, and is named by the paragraph.
    func block(onScreen s: Int) -> Int {
        let range = characters(onScreen: s)
        return set.blocks.firstIndex { NSLocationInRange($0.location, range) } ?? set.block(at: range.location) ?? 0
    }

    func screen(for offset: Int) -> Int {
        guard offset > 0 else { return 0 }
        let glyph = manager.glyphIndexForCharacter(at: min(offset, max(0, storage.length - 1)))
        for (i, c) in containers.enumerated() where NSLocationInRange(glyph, manager.glyphRange(for: c)) { return i / columns }
        return max(0, screens - 1)
    }
}

/// One screen of a chapter: its column or two, each a text view on the
/// chapter's shared layout.
final class PageScreen: UIViewController {
    let chapter: Int
    let index: Int
    let pages: ChapterPages
    var textViews: [UITextView] = []
    weak var engine: BookEngine?

    init(chapter: Int, index: Int, pages: ChapterPages, engine: BookEngine) {
        self.chapter = chapter
        self.index = index
        self.pages = pages
        self.engine = engine
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let engine else { return }
        view.backgroundColor = engine.theme.page
        for (k, container) in pages.containers(onScreen: index).enumerated() {
            let tv = UITextView(frame: engine.columnFrame(k), textContainer: container)
            tv.isEditable = false
            tv.isSelectable = true
            tv.isScrollEnabled = false
            tv.backgroundColor = .clear
            tv.textContainerInset = .zero
            tv.delegate = engine
            tv.tintColor = engine.theme.accent
            tv.dataDetectorTypes = []
            tv.accessibilityIdentifier = "reader-page"
            view.addSubview(tv)
            textViews.append(tv)
        }
    }
}

/// The book on the screen: pages that turn, or one long scroll. Nothing else
/// is drawn here; the bars are the SwiftUI screen's, over it.
final class BookEngine: UIViewController, UIPageViewControllerDataSource, UIPageViewControllerDelegate, UITextViewDelegate, UIGestureRecognizerDelegate, UIEditMenuInteractionDelegate {
    private(set) var book: Book
    private(set) var prefs: ReadingPrefs
    private(set) var theme: PageTheme

    var onChrome: () -> Void = {}
    var onHideChrome: () -> Void = {}
    var onMove: (BookPlace) -> Void = { _ in }
    var onHighlight: (_ chapter: Int, _ range: NSRange, _ set: SetChapter) -> Void = { _, _, _ in }
    var onRemoveHighlight: (_ group: String, _ chapter: Int) -> Void = { _, _ in }
    var onNote: (String) -> Void = { _ in }

    private var pagesCache: [Int: ChapterPages] = [:]
    private var pager: UIPageViewController?
    private var scroller: UITextView?
    private var scrollStarts: [Int] = []
    private var scrollSets: [SetChapter] = []
    private var laidFor: CGSize = .zero
    private(set) var place = BookPlace(chapter: 0, page: 0, pages: 1, blockId: nil, inChapter: 0)
    private var pendingStart: (chapter: Int, offset: Int)?
    /// The words asked for or opened at. Setting the pages again (another size,
    /// a turned iPad) keeps these on the screen, not whatever began the last page.
    private var anchor: (chapter: Int, offset: Int)?
    private lazy var menu = UIEditMenuInteraction(delegate: self)
    private var menuGroup: (group: String, chapter: Int, text: String)?

    init(book: Book, prefs: ReadingPrefs, theme: PageTheme, start: (chapter: Int, block: Int)?, offset: Int? = nil) {
        self.book = book
        self.prefs = prefs
        self.theme = theme
        super.init(nibName: nil, bundle: nil)
        if let start { pendingStart = (start.chapter, offset ?? (-start.block - 1)) }
    }

    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = theme.page
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
        tap.delegate = self
        tap.cancelsTouchesInView = false
        view.addGestureRecognizer(tap)
        view.addInteraction(menu)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard view.bounds.width > 10, view.bounds.size != laidFor else { return }
        let keep = currentOffset()
        laidFor = view.bounds.size
        rebuild(at: pendingStart.map { resolve($0) } ?? keep)
        pendingStart = nil
    }

    // MARK: settings and content

    func update(book: Book, keepLayout: Bool) {
        let keep = currentOffset()
        self.book = book
        if keepLayout, pager != nil {
            // Same words, same metrics: give each laid-out chapter its new text in place.
            for (c, pages) in pagesCache {
                pages.replace(set: typesetter().set(c))
            }
            refreshVisible()
            return
        }
        if keepLayout, let tv = scroller {
            let offset = tv.contentOffset
            buildScroll()
            tv.layoutIfNeeded()
            tv.contentOffset = offset
            return
        }
        rebuild(at: keep)
    }

    func update(prefs: ReadingPrefs, theme: PageTheme) {
        let keep = currentOffset()
        let relayout = prefs.size != self.prefs.size || prefs.face != self.prefs.face || prefs.spacing != self.prefs.spacing || prefs.flow != self.prefs.flow || prefs.turn != self.prefs.turn || theme != self.theme
        self.prefs = prefs
        self.theme = theme
        view.backgroundColor = theme.page
        if relayout { rebuild(at: keep) }
    }

    private var paged: Bool { prefs.flow != "scroll" }
    private var wide: Bool { view.bounds.width >= 600 }

    private func typesetter() -> Typesetter {
        Typesetter(book: book, prefs: prefs, theme: theme, page: columnSize, paged: paged, wide: wide)
    }

    // MARK: geometry

    private var safe: UIEdgeInsets { view.window?.safeAreaInsets ?? view.safeAreaInsets }
    private var columns: Int {
        let b = view.bounds
        return b.width > b.height * 1.08 && b.width >= 900 ? 2 : 1
    }
    private var textRect: CGRect {
        let b = view.bounds
        let side = b.width < 600 ? 26 : b.width * 0.08
        let top = safe.top + (b.width < 600 ? 26 : 48)
        let bottom = safe.bottom + (b.width < 600 ? 34 : 52)
        return CGRect(x: max(side, safe.left + 20), y: top, width: b.width - 2 * max(side, safe.left + 20), height: b.height - top - bottom)
    }
    private var gutter: CGFloat { 64 }
    var columnSize: CGSize {
        let r = textRect
        let fs = prefs.pointSize(wide: wide)
        if columns == 2 { return CGSize(width: min((r.width - gutter) / 2, 30 * fs), height: r.height) }
        return CGSize(width: min(r.width, 33 * fs), height: r.height)
    }

    func columnFrame(_ k: Int) -> CGRect {
        let r = textRect, c = columnSize
        let total = columns == 2 ? 2 * c.width + gutter : c.width
        let x0 = r.minX + (r.width - total) / 2
        return CGRect(x: x0 + CGFloat(k) * (c.width + gutter), y: r.minY, width: c.width, height: c.height)
    }

    // MARK: building

    private func rebuild(at start: (chapter: Int, offset: Int)) {
        pagesCache = [:]
        pager?.willMove(toParent: nil)
        pager?.view.removeFromSuperview()
        pager?.removeFromParent()
        pager = nil
        scroller?.removeFromSuperview()
        scroller = nil
        guard view.bounds.width > 10 else { pendingStart = start; return }
        anchor = start
        if paged {
            let curl = prefs.turn == "curl"
            let pv = UIPageViewController(transitionStyle: curl ? .pageCurl : .scroll, navigationOrientation: .horizontal, options: curl ? [.spineLocation: NSNumber(value: UIPageViewController.SpineLocation.min.rawValue)] : [.interPageSpacing: NSNumber(value: 0)])
            pv.dataSource = self
            pv.delegate = self
            pv.isDoubleSided = false
            addChild(pv)
            pv.view.frame = view.bounds
            pv.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            pv.view.backgroundColor = theme.page
            view.insertSubview(pv.view, at: 0)
            pv.didMove(toParent: self)
            // Turning by a tap is ours (the edges turn, the middle shows the bars).
            for g in pv.gestureRecognizers where g is UITapGestureRecognizer { g.isEnabled = false }
            pager = pv
            let c = max(0, min(start.chapter, book.chapters.count - 1))
            let pages = layout(c)
            let s = pages.screen(for: start.offset)
            pv.setViewControllers([screen(c, s, pages)], direction: .forward, animated: false)
            report()
        } else {
            buildScroll()
            scrollTo(start)
        }
    }

    private func buildScroll() {
        scroller?.removeFromSuperview()
        let tv = UITextView(usingTextLayoutManager: true)
        tv.frame = view.bounds
        tv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        tv.isEditable = false
        tv.isSelectable = true
        tv.backgroundColor = theme.page
        tv.tintColor = theme.accent
        tv.delegate = self
        tv.contentInsetAdjustmentBehavior = .never
        let r = textRect, c = columnSize
        let side = (view.bounds.width - c.width) / 2
        tv.textContainerInset = UIEdgeInsets(top: r.minY, left: side, bottom: safe.bottom + 80, right: side)
        tv.textContainer.lineFragmentPadding = 0
        tv.showsVerticalScrollIndicator = false
        tv.accessibilityIdentifier = "reader-scroll"
        let ts = typesetter()
        let all = NSMutableAttributedString()
        scrollStarts = []
        scrollSets = []
        for c in book.chapters.indices {
            if all.length > 0 { all.append(NSAttributedString(string: "\n", attributes: [.font: UIFont.systemFont(ofSize: 17)])) }
            scrollStarts.append(all.length)
            let set = ts.set(c)
            scrollSets.append(set)
            all.append(set.text)
        }
        tv.attributedText = all
        view.insertSubview(tv, at: 0)
        scroller = tv
    }

    private func layout(_ c: Int) -> ChapterPages {
        if let hit = pagesCache[c] { return hit }
        let pages = ChapterPages(set: typesetter().set(c), column: columnSize, columns: columns)
        pagesCache[c] = pages
        // Only the chapters near the one being read are kept laid out.
        for k in pagesCache.keys where abs(k - c) > 1 { pagesCache.removeValue(forKey: k) }
        return pages
    }

    /// The new text is in the shared storage already; the views only redraw.
    private func refreshVisible() {
        guard let pv = pager else { return }
        for case let screen as PageScreen in pv.viewControllers ?? [] {
            screen.textViews.forEach { $0.setNeedsDisplay() }
        }
    }

    private final class Held { weak var screen: PageScreen? ; init(_ s: PageScreen) { screen = s } }
    private var held: [String: Held] = [:]

    /// One controller per screen of a laid-out chapter: a text container can
    /// sit in one text view only.
    private func screen(_ c: Int, _ i: Int, _ pages: ChapterPages) -> PageScreen {
        let key = "\(ObjectIdentifier(pages).hashValue)-\(i)"
        if let s = held[key]?.screen { return s }
        let s = PageScreen(chapter: c, index: i, pages: pages, engine: self)
        held = held.filter { $0.value.screen != nil }
        held[key] = Held(s)
        return s
    }

    // MARK: where we are

    /// `offset < 0` names a block: -(block + 1).
    private func resolve(_ start: (chapter: Int, offset: Int)) -> (chapter: Int, offset: Int) {
        guard start.offset < 0 else { return start }
        let block = -start.offset - 1
        let set = paged ? layout(start.chapter).set : typesetter().set(start.chapter)
        let range = block < set.blocks.count ? set.blocks[block] : NSRange(location: 0, length: 0)
        return (start.chapter, range.location)
    }

    private func currentOffset() -> (chapter: Int, offset: Int) {
        if let pv = pager, let screen = pv.viewControllers?.first as? PageScreen {
            let shown = screen.pages.characters(onScreen: screen.index)
            if let anchor, anchor.chapter == screen.chapter, NSLocationInRange(anchor.offset, shown) { return anchor }
            return (screen.chapter, shown.location)
        }
        if let tv = scroller, let pos = tv.closestPosition(to: CGPoint(x: tv.bounds.midX, y: tv.contentOffset.y + textRect.minY + 4)) {
            let offset = tv.offset(from: tv.beginningOfDocument, to: pos)
            let c = max(0, (scrollStarts.lastIndex { $0 <= offset }) ?? 0)
            return (c, offset - scrollStarts[c])
        }
        return (place.chapter, 0)
    }

    private func report() {
        let now = currentOffset()
        let set: SetChapter? = paged ? pagesCache[now.chapter]?.set : (now.chapter < scrollSets.count ? scrollSets[now.chapter] : nil)
        guard let set else { return }
        var b = set.block(at: now.offset) ?? 0
        if let screen = pager?.viewControllers?.first as? PageScreen { b = screen.pages.block(onScreen: screen.index) }
        let blocks = book.chapters[now.chapter].blocks
        while b > 0, blocks[b].id == nil { b -= 1 }
        var p = place
        p.chapter = now.chapter
        p.offset = now.offset
        p.blockId = blocks.isEmpty ? nil : blocks[min(b, blocks.count - 1)].id ?? book.chapters[now.chapter].id
        if let pv = pager, let screen = pv.viewControllers?.first as? PageScreen {
            p.page = screen.index
            p.pages = screen.pages.screens
            p.inChapter = screen.pages.screens > 1 ? Double(screen.index) / Double(screen.pages.screens - 1) : 1
        } else {
            p.page = 0
            p.pages = 1
            p.inChapter = set.text.length > 0 ? Double(now.offset) / Double(set.text.length) : 0
        }
        place = p
        onMove(p)
    }

    func go(chapter: Int, block: Int = 0) {
        rebuildIfNeeded()
        let start = resolve((chapter, -block - 1))
        anchor = start
        if paged, let pv = pager {
            let pages = layout(start.chapter)
            let current = pv.viewControllers?.first as? PageScreen
            let forward = (current?.chapter ?? 0, current?.index ?? 0) < (start.chapter, pages.screen(for: start.offset))
            pv.setViewControllers([screen(start.chapter, pages.screen(for: start.offset), pages)], direction: forward ? .forward : .reverse, animated: false)
            report()
        } else {
            scrollTo(start)
        }
    }

    private func rebuildIfNeeded() {
        if pager == nil && scroller == nil { rebuild(at: (0, 0)) }
    }

    private func scrollTo(_ start: (chapter: Int, offset: Int)) {
        guard let tv = scroller, start.chapter < scrollStarts.count else { return }
        let offset = scrollStarts[start.chapter] + max(0, start.offset)
        tv.layoutIfNeeded()
        if let tlm = tv.textLayoutManager, let tcm = tlm.textContentManager,
           let loc = tcm.location(tcm.documentRange.location, offsetBy: min(offset + 200, (tv.attributedText?.length ?? 0))),
           let range = NSTextRange(location: tcm.documentRange.location, end: loc) {
            tlm.ensureLayout(for: range)
        }
        if start.chapter == 0 && start.offset <= 0 {
            tv.setContentOffset(.zero, animated: false)
        } else if let pos = tv.position(from: tv.beginningOfDocument, offset: offset), let r = tv.textRange(from: pos, to: pos) {
            let rect = tv.firstRect(for: r)
            if rect.minY.isFinite {
                let most = max(0, tv.contentSize.height - tv.bounds.height)
                tv.setContentOffset(CGPoint(x: 0, y: max(0, min(rect.minY - textRect.minY, most))), animated: false)
            }
        }
        DispatchQueue.main.async { self.report() }
    }

    // MARK: turning

    func pageViewController(_ pv: UIPageViewController, viewControllerBefore vc: UIViewController) -> UIViewController? {
        guard let s = vc as? PageScreen else { return nil }
        if s.index > 0 { return screen(s.chapter, s.index - 1, s.pages) }
        guard s.chapter > 0 else { return nil }
        let pages = layout(s.chapter - 1)
        return screen(s.chapter - 1, pages.screens - 1, pages)
    }

    func pageViewController(_ pv: UIPageViewController, viewControllerAfter vc: UIViewController) -> UIViewController? {
        guard let s = vc as? PageScreen else { return nil }
        if s.index + 1 < s.pages.screens { return screen(s.chapter, s.index + 1, s.pages) }
        guard s.chapter + 1 < book.chapters.count else { return nil }
        return screen(s.chapter + 1, 0, layout(s.chapter + 1))
    }

    func pageViewController(_ pv: UIPageViewController, willTransitionTo pending: [UIViewController]) {
        onHideChrome()
    }

    func pageViewController(_ pv: UIPageViewController, didFinishAnimating finished: Bool, previousViewControllers: [UIViewController], transitionCompleted completed: Bool) {
        if completed { report() }
    }

    func turn(_ forward: Bool) {
        guard let pv = pager, let current = pv.viewControllers?.first else { return }
        let next = forward ? pageViewController(pv, viewControllerAfter: current) : pageViewController(pv, viewControllerBefore: current)
        guard let next else { return }
        onHideChrome()
        let animated = !UIAccessibility.isReduceMotionEnabled
        pv.setViewControllers([next], direction: forward ? .forward : .reverse, animated: animated) { [weak self] _ in self?.report() }
        if !animated { report() }
    }

    // MARK: scroll

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { onHideChrome() }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { report() }
    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) { if !decelerate { report() } }

    // MARK: taps

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    private func textView(at point: CGPoint) -> UITextView? {
        if let tv = scroller { return tv }
        guard let screen = pager?.viewControllers?.first as? PageScreen else { return nil }
        return screen.textViews.first { $0.frame.insetBy(dx: -20, dy: -10).contains(screen.view.convert(point, from: view)) }
    }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let point = g.location(in: view)
        let all: [UITextView] = scroller.map { [$0] } ?? ((pager?.viewControllers?.first as? PageScreen)?.textViews ?? [])
        // A tap with words chosen puts the choice down; it turns nothing.
        if let chosen = all.first(where: { $0.selectedRange.length > 0 }) {
            chosen.selectedTextRange = nil
            return
        }
        if let tv = textView(at: point) {
            let p = g.location(in: tv)
            if let r = tv.characterRange(at: p) {
                let offset = tv.offset(from: tv.beginningOfDocument, to: r.start)
                if offset < tv.textStorage.length {
                    let attrs = tv.textStorage.attributes(at: offset, effectiveRange: nil)
                    if let note = attrs[.readerNote] as? String { onNote(note); return }
                    if let group = attrs[.readerMark] as? String, !group.isEmpty {
                        let (c, _) = chapterAndLocal(offset)
                        let text = markedText(group, in: tv.textStorage)
                        menuGroup = (group, c, text)
                        menu.presentEditMenu(with: UIEditMenuConfiguration(identifier: nil, sourcePoint: point))
                        return
                    }
                }
            }
        }
        let w = view.bounds.width
        if paged, point.x < w * 0.28 { turn(false) }
        else if paged, point.x > w * 0.72 { turn(true) }
        else { onChrome() }
    }

    private func markedText(_ group: String, in storage: NSAttributedString) -> String {
        var out: [String] = []
        storage.enumerateAttribute(.readerMark, in: NSRange(location: 0, length: storage.length)) { v, r, _ in
            if (v as? String) == group { out.append((storage.string as NSString).substring(with: r)) }
        }
        return out.joined(separator: " ")
    }

    private func chapterAndLocal(_ offset: Int) -> (Int, Int) {
        if scroller != nil {
            let c = max(0, (scrollStarts.lastIndex { $0 <= offset }) ?? 0)
            return (c, offset - scrollStarts[c])
        }
        let c = (pager?.viewControllers?.first as? PageScreen)?.chapter ?? place.chapter
        return (c, offset)
    }

    func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration, suggestedActions: [UIMenuElement]) -> UIMenu? {
        guard let hit = menuGroup else { return nil }
        return UIMenu(children: [
            UIAction(title: "Remove highlight", image: UIImage(systemName: "highlighter"), attributes: .destructive) { [weak self] _ in self?.onRemoveHighlight(hit.group, hit.chapter) },
            UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { _ in UIPasteboard.general.string = hit.text },
        ])
    }

    // MARK: choosing words

    func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
        let highlight = UIAction(title: "Highlight", image: UIImage(systemName: "highlighter")) { [weak self] _ in
            guard let self else { return }
            let (c, local) = self.chapterAndLocal(range.location)
            let set: SetChapter? = self.scroller != nil ? self.scrollSets[c] : self.pagesCache[c]?.set
            guard let set else { return }
            let length = min(range.length, set.text.length - local)
            textView.selectedTextRange = nil
            self.onHighlight(c, NSRange(location: local, length: max(0, length)), set)
        }
        return UIMenu(children: [highlight] + suggestedActions)
    }
}

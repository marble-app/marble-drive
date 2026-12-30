import UIKit

/// Draws a re-wrapped paper: each PDF page becomes one run of the column,
/// drawn in tiles as it scrolls by, words in the page's ink colour.
final class ReflowView: UIScrollView, UIScrollViewDelegate {
    var onTap: (_ zone: Int) -> Void = { _ in }   // -1 back, 0 middle, 1 forward
    var onPage: (_ page: Int, _ into: Double) -> Void = { _, _ in }
    var onScrollStart: () -> Void = {}

    private(set) var paper: ReflowedPaper?
    private let art = PageArt()
    private var views: [ReflowPageView] = []
    private var heights: [Int: CGFloat] = [:]
    private var placed: [Int: [Reflow.Placed]] = [:]
    private var size: CGFloat = 17
    private var ink = UIColor.black
    private var page = UIColor.white
    private var dimFigures = false
    private var laidWidth: CGFloat = 0
    /// The place asked for: a page, and how far down it.
    private var target = 0
    private var into: Double = 0
    /// Still on the way there: the pages it needs may not be cut yet.
    private var settling = false
    private var cut = 0
    private var work: Task<Void, Never>?
    private(set) var ready = false
    private let spinner = UIActivityIndicatorView(style: .medium)

    override init(frame: CGRect) {
        super.init(frame: frame)
        delegate = self
        alwaysBounceVertical = true
        contentInsetAdjustmentBehavior = .never
        showsVerticalScrollIndicator = false
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
        addGestureRecognizer(tap)
        addSubview(spinner)
    }

    required init?(coder: NSCoder) { fatalError() }

    func load(_ paper: ReflowedPaper, at page: Int, into: Double = 0) {
        self.paper = paper
        self.into = into
        settling = true
        cut = 0
        target = max(0, min(page, paper.pageCount - 1))
        spinner.startAnimating()
        work?.cancel()
        work = Task { [weak self] in
            await Task.detached(priority: .userInitiated) { paper.study() }.value
            guard let self else { return }
            // Pages are cut in order, so nothing above where you are moves.
            for i in 0..<paper.pageCount {
                if Task.isCancelled { return }
                _ = await Task.detached(priority: i <= self.target + 1 ? .userInitiated : .utility) { paper.pieces(i) }.value
                self.cutDone(i)
            }
        }
    }

    func style(size: CGFloat, ink: UIColor, page: UIColor, dark: Bool) {
        let relayout = size != self.size
        self.size = size
        self.ink = ink
        self.page = page
        dimFigures = dark
        backgroundColor = page
        if relayout { relayoutAll() } else { views.forEach { $0.restyle(ink: ink, dim: dark) } }
    }

    private var column: CGRect {
        let w = bounds.width
        let margin: CGFloat = w < 600 ? 20 : 48
        let width = min(w - 2 * margin, size * 34)
        return CGRect(x: (w - width) / 2, y: 0, width: width, height: 0)
    }

    private var top: CGFloat { (window?.safeAreaInsets.top ?? 44) + 24 }

    override func layoutSubviews() {
        super.layoutSubviews()
        spinner.center = CGPoint(x: bounds.midX, y: contentOffset.y + bounds.midY)
        if bounds.width != laidWidth, bounds.width > 10 { laidWidth = bounds.width; relayoutAll() }
    }

    private func cutDone(_ i: Int) {
        guard let paper else { return }
        cut = i + 1
        if i >= target, !ready { ready = true; spinner.stopAnimating() }
        guard laidWidth > 0 else { return }
        lay(i, paper)
        stack()
        settle()
    }

    private func lay(_ i: Int, _ paper: ReflowedPaper) {
        let pieces = paper.pieces(i)
        let r = Reflow.layout(pieces, h: paper.h, width: column.width, zoom: paper.zoom(for: size))
        placed[i] = r.placed
        heights[i] = r.height
    }

    private func relayoutAll() {
        guard let paper, laidWidth > 0 else { return }
        if !settling { (target, into) = currentPlace() }
        for i in 0..<cut { lay(i, paper) }
        views.forEach { $0.removeFromSuperview() }
        views = []
        stack()
        settling = true
        settle()
    }

    /// Put the cut pages one under the other.
    private func stack() {
        guard let paper else { return }
        var y = top
        let col = column
        for i in 0..<paper.pageCount {
            guard let h = heights[i], let p = placed[i] else { break }
            let frame = CGRect(x: col.minX, y: y, width: col.width, height: max(1, h))
            if i < views.count {
                if views[i].frame != frame { views[i].frame = frame }
            } else {
                let v = ReflowPageView(frame: frame, index: i, paper: paper, placed: p, art: art, ink: ink, dim: dimFigures)
                v.accessibilityIdentifier = "reflow-page-\(i)"
                insertSubview(v, belowSubview: spinner)
                views.append(v)
            }
            y += h + size * 2.2
        }
        contentSize = CGSize(width: bounds.width, height: y + (window?.safeAreaInsets.bottom ?? 0) + 40)
    }

    func currentPage() -> Int {
        let probe = contentOffset.y + top + 20
        return views.last(where: { $0.frame.minY <= probe })?.index ?? target
    }

    func currentPlace() -> (page: Int, into: Double) {
        let p = currentPage()
        guard p < views.count else { return (target, into) }
        let f = views[p].frame
        return (p, Double(max(0, min(1, (contentOffset.y + top - f.minY) / f.height))))
    }

    func go(to page: Int) {
        target = page
        into = 0
        settling = true
        settle()
    }

    /// Scroll to the place asked for. Until enough is cut below it to fill the
    /// screen it can't stand at the top, so each new page tries again.
    private func settle() {
        guard settling, let paper, target < views.count else { return }
        let f = views[target].frame
        let want = max(0, f.minY - top + CGFloat(into) * f.height)
        let most = max(0, contentSize.height - bounds.height)
        setContentOffset(CGPoint(x: 0, y: min(want, most)), animated: false)
        guard want <= most || cut == paper.pageCount else { return }
        settling = false
        report()
    }

    private func report() {
        guard ready, !settling else { return }
        let now = currentPlace()
        onPage(now.page, now.into)
    }

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) { settling = false; onScrollStart() }
    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { report() }
    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) { if !decelerate { report() } }
    func scrollViewDidEndScrollingAnimation(_ scrollView: UIScrollView) { report() }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let x = g.location(in: self).x, w = bounds.width
        if x < w * 0.28 { screenful(-1) } else if x > w * 0.72 { screenful(1) } else { onTap(0) }
    }

    /// A screen on or back, keeping two lines from the last screen.
    func screenful(_ dir: CGFloat) {
        settling = false
        let step = bounds.height - (window?.safeAreaInsets.top ?? 0) - (window?.safeAreaInsets.bottom ?? 0) - size * 3
        let y = max(0, min(contentOffset.y + dir * step, contentSize.height - bounds.height))
        setContentOffset(CGPoint(x: 0, y: y), animated: !UIAccessibility.isReduceMotionEnabled)
        onTap(dir > 0 ? 1 : -1)
    }
}

/// The pictures words are cut from: each page in grey at the screen's
/// resolution, kept for a few pages; figures in colour, kept apart.
final class PageArt: @unchecked Sendable {
    private let masks = NSCache<NSNumber, CGImage>()
    private let figures = NSCache<NSString, CGImage>()
    private let lock = NSLock()
    let resolution: CGFloat

    init() {
        masks.countLimit = 4
        figures.countLimit = 40
        resolution = UIScreen.main.scale
    }

    /// Page `i` as a mask: white where the page has ink.
    func mask(_ paper: ReflowedPaper, _ i: Int, zoom: CGFloat) -> (image: CGImage, scale: CGFloat)? {
        let scale = (zoom * resolution).rounded(.up)
        let key = NSNumber(value: i * 1000 + Int(scale))
        lock.lock()
        defer { lock.unlock() }
        if let got = masks.object(forKey: key) { return (got, scale) }
        guard let page = paper.page(i) else { return nil }
        var g = Reflow.gray(page, scale: scale)
        for k in g.px.indices { g.px[k] = 255 &- g.px[k] }
        guard let provider = CGDataProvider(data: Data(g.px) as CFData),
              let image = CGImage(width: g.w, height: g.h, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: g.w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return nil }
        masks.setObject(image, forKey: key)
        return (image, scale)
    }

    /// A figure, in colour, at the size it is drawn.
    func figure(_ paper: ReflowedPaper, _ i: Int, source: CGRect, size: CGSize) -> CGImage? {
        let key = "\(i)-\(Int(source.minX))-\(Int(source.minY))-\(Int(size.width))" as NSString
        if let got = figures.object(forKey: key) { return got }
        guard let page = paper.page(i) else { return nil }
        let s = CGFloat(Reflow.S)
        let box = page.getBoxRect(.cropBox)
        let rotate = page.rotationAngle % 180 != 0
        let pageSize = rotate ? CGSize(width: box.height, height: box.width) : box.size
        let pts = CGRect(x: source.minX / s - 1, y: source.minY / s - 1, width: source.width / s + 2, height: source.height / s + 2)
        let k = size.width / (source.width / s) * resolution
        let w = max(1, Int(pts.width * k)), h = max(1, Int(pts.height * k))
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.setFillColor(UIColor.white.cgColor)
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.interpolationQuality = .high
        // Page points, top-left origin, to this picture.
        ctx.scaleBy(x: k, y: k)
        ctx.translateBy(x: -pts.minX, y: -(pageSize.height - pts.maxY))
        ctx.concatenate(page.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: pageSize), rotate: 0, preserveAspectRatio: true))
        ctx.drawPDFPage(page)
        guard let image = ctx.makeImage() else { return nil }
        figures.setObject(image, forKey: key)
        return image
    }
}

/// Fades would make every tile flash in; these come in at once.
final class QuickTiledLayer: CATiledLayer {
    override class func fadeDuration() -> CFTimeInterval { 0 }
}

/// One PDF page's share of the column.
final class ReflowPageView: UIView {
    override class var layerClass: AnyClass { QuickTiledLayer.self }

    let index: Int
    private let paper: ReflowedPaper
    private let placed: [Reflow.Placed]
    private let art: PageArt
    private let zoom: CGFloat
    private let lock = NSLock()
    private var ink: CGColor
    private var dim: Bool

    init(frame: CGRect, index: Int, paper: ReflowedPaper, placed: [Reflow.Placed], art: PageArt, ink: UIColor, dim: Bool) {
        self.index = index
        self.paper = paper
        self.placed = placed
        self.art = art
        self.zoom = placed.first(where: { !$0.figure })?.scale ?? 1
        self.ink = ink.cgColor
        self.dim = dim
        super.init(frame: frame)
        isOpaque = false
        backgroundColor = .clear
        let tiled = layer as! CATiledLayer
        let s = UIScreen.main.scale
        tiled.tileSize = CGSize(width: 512 * s, height: 512 * s)
        tiled.levelsOfDetail = 1
        isAccessibilityElement = false
    }

    required init?(coder: NSCoder) { fatalError() }

    func restyle(ink: UIColor, dim: Bool) {
        lock.lock()
        self.ink = ink.cgColor
        self.dim = dim
        lock.unlock()
        setNeedsDisplay()
    }

    override func draw(_ rect: CGRect) {
        guard let ctx = UIGraphicsGetCurrentContext() else { return }
        lock.lock()
        let ink = self.ink, dim = self.dim
        lock.unlock()
        let hits = placed.filter { $0.frame.intersects(rect.insetBy(dx: -2, dy: -2)) }
        guard !hits.isEmpty else { return }
        let words = hits.filter { !$0.figure }
        if !words.isEmpty, let mask = art.mask(paper, index, zoom: zoom) {
            let k = mask.scale / CGFloat(Reflow.S)
            for p in words {
                let src = CGRect(x: p.source.minX * k - 1, y: p.source.minY * k - 1, width: p.source.width * k + 2, height: p.source.height * k + 2).integral
                guard let crop = mask.image.cropping(to: src) else { continue }
                // The cut, padded a pixel, back in the column's points.
                let u = p.scale / CGFloat(Reflow.S) / k
                let f = CGRect(x: p.frame.minX + (src.minX - p.source.minX * k) * u, y: p.frame.minY + (src.minY - p.source.minY * k) * u, width: src.width * u, height: src.height * u)
                ctx.saveGState()
                ctx.translateBy(x: f.minX, y: f.maxY)
                ctx.scaleBy(x: 1, y: -1)
                let r = CGRect(origin: .zero, size: f.size)
                ctx.clip(to: r, mask: crop)
                ctx.setFillColor(ink)
                ctx.fill(r)
                ctx.restoreGState()
            }
        }
        for p in hits where p.figure {
            guard let image = art.figure(paper, index, source: p.source, size: p.size) else { continue }
            let pad = p.scale
            let f = p.frame.insetBy(dx: -pad, dy: -pad)
            ctx.saveGState()
            ctx.translateBy(x: f.minX, y: f.maxY)
            ctx.scaleBy(x: 1, y: -1)
            if dim { ctx.setAlpha(0.88) }
            ctx.draw(image, in: CGRect(origin: .zero, size: f.size))
            ctx.restoreGState()
        }
    }
}

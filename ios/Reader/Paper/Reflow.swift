import CoreGraphics
import Foundation
import PDFKit

/// Re-wrapping a paper's page to the phone's width. Nothing is read as text:
/// each word stays the ink the PDF drew, cut out and set again in one column,
/// so equations, small caps and odd fonts come through as printed. Figures
/// are kept whole.
///
/// Two passes. The column cutter works on a grey picture of the page at one
/// pixel a point: it drops the running head and foot, finds the gutter, and
/// cuts the page into strips (full width, left column, right column) in
/// reading order. The word cutter works on each strip at three pixels a
/// point: lines, words, figures, and where paragraphs break.
enum Reflow {
    /// Pixels a point for word cutting.
    static let S = 3

    struct Gray {
        let w: Int
        let h: Int
        var px: [UInt8]
        subscript(x: Int, y: Int) -> UInt8 { px[y * w + x] }
    }

    /// A page drawn in grey at `scale` pixels a point, white under it.
    static func gray(_ page: CGPDFPage, scale: CGFloat) -> Gray {
        let box = page.getBoxRect(.cropBox)
        let rotate = page.rotationAngle % 180 != 0
        let size = rotate ? CGSize(width: box.height, height: box.width) : box.size
        let w = max(1, Int((size.width * scale).rounded())), h = max(1, Int((size.height * scale).rounded()))
        var px = [UInt8](repeating: 255, count: w * h)
        px.withUnsafeMutableBytes { buf in
            guard let ctx = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return }
            ctx.setFillColor(gray: 1, alpha: 1)
            ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
            ctx.interpolationQuality = .high
            ctx.scaleBy(x: scale, y: scale)
            ctx.concatenate(page.getDrawingTransform(.cropBox, rect: CGRect(origin: .zero, size: size), rotate: 0, preserveAspectRatio: true))
            ctx.drawPDFPage(page)
        }
        // CG's rows run bottom up in memory only when flipped; a bitmap context
        // writes row 0 at the top of `data`, which is what we read.
        return Gray(w: w, h: h, px: px)
    }

    // MARK: runs

    /// Runs of true, joining runs whose gap is at most `join` falses.
    static func runs(_ v: [Bool], join: Int) -> [(Int, Int)] {
        var out: [(Int, Int)] = []
        var s = -1, last = -1
        for (i, b) in v.enumerated() where b {
            if s < 0 { s = i } else if i - last > join + 1 { out.append((s, last + 1)); s = i }
            last = i
        }
        if s >= 0 { out.append((s, last + 1)) }
        return out
    }

    // MARK: columns

    struct Strip {
        enum Kind { case full, left, right }
        let kind: Kind
        let x0: Int, y0: Int, x1: Int, y1: Int
    }

    /// A boolean picture: ink where the grey is under `below`.
    struct Ink {
        let w: Int
        let h: Int
        var on: [Bool]
        init(_ g: Gray, below: UInt8) { w = g.w; h = g.h; on = g.px.map { $0 < below } }
        init(w: Int, h: Int, on: [Bool]) { self.w = w; self.h = h; self.on = on }
        subscript(x: Int, y: Int) -> Bool { on[y * w + x] }
        func rowAny(_ y: Int, _ l: Int, _ r: Int) -> Bool {
            var x = l
            while x < r { if on[y * w + x] { return true }; x += 1 }
            return false
        }
        func colAny(_ x: Int, _ a: Int, _ b: Int) -> Bool {
            var y = a
            while y < b { if on[y * w + x] { return true }; y += 1 }
            return false
        }
        func rowCount(_ y: Int, _ l: Int, _ r: Int) -> Int {
            var n = 0, x = l
            while x < r { if on[y * w + x] { n += 1 }; x += 1 }
            return n
        }
        /// The part `[x0, x1) × [y0, y1)` as its own picture.
        func crop(_ x0: Int, _ y0: Int, _ x1: Int, _ y1: Int) -> Ink {
            let cw = max(0, x1 - x0), ch = max(0, y1 - y0)
            var out = [Bool](repeating: false, count: cw * ch)
            for y in 0..<ch {
                let src = (y0 + y) * w + x0
                for x in 0..<cw { out[y * cw + x] = on[src + x] }
            }
            return Ink(w: cw, h: ch, on: out)
        }
    }

    /// Cut a page (grey, one pixel a point) into strips in reading order.
    /// Returns nil for an empty page; `gutter` is where the columns part.
    static func columns(_ g: Gray, first: Bool, share: Double = 0.25, hint: Int? = nil) -> (strips: [Strip], gutter: Int)? {
        let H = g.h, W = g.w
        var ink = Ink(g, below: 200)
        let rows = (0..<H).map { ink.rowAny($0, 0, W) }
        var bands = runs(rows, join: 5)
        guard !bands.isEmpty else { return nil }
        // The running head and foot: a thin band at the edge, set apart.
        while bands.count > 1, Double(bands[0].1) < Double(H) * 0.105, bands[0].1 - bands[0].0 <= 16, bands[1].0 - bands[0].1 >= 8, !first { bands.removeFirst() }
        while bands.count > 1, Double(bands[bands.count - 1].0) > Double(H) * 0.90, bands[bands.count - 1].1 - bands[bands.count - 1].0 <= 16, bands[bands.count - 1].0 - bands[bands.count - 2].1 >= 8 { bands.removeLast() }
        let top = bands[0].0, bot = bands[bands.count - 1].1
        // A stamp up the left margin (arXiv's), set apart from the text.
        if first {
            let cs = runs((0..<W).map { ink.colAny($0, top, bot) }, join: 1)
            if cs.count > 1, Double(cs[0].1) < Double(W) * 0.09, cs[0].1 - cs[0].0 <= 30 {
                for y in 0..<H { for x in 0..<cs[0].1 { ink.on[y * W + x] = false } }
            }
        }
        // Only the text block counts from here.
        for y in 0..<H where y < top || y >= bot { for x in 0..<W { ink.on[y * W + x] = false } }
        let m = ink
        guard let x0 = (0..<W).first(where: { m.colAny($0, top, bot) }), let xl = (0..<W).last(where: { m.colAny($0, top, bot) }) else { return nil }
        let x1 = xl + 1
        // The gutter: the emptiest 8-point band near the middle.
        let mid = (x0 + x1) / 2
        var best: (Int, Int, Int)?
        let lo = Int(Double(mid) - Double(W) * 0.08), hi = Int(Double(mid) + Double(W) * 0.08) - 8
        if lo < hi {
            for x in max(0, lo)..<min(W - 8, hi) {
                var s = 0
                for y in top..<bot where m.rowAny(y, x, x + 8) { s += 1 }
                let key = (s, abs(x + 4 - mid))
                if best == nil || key.0 < best!.0 || (key.0 == best!.0 && key.1 < best!.1) { best = (key.0, key.1, x) }
            }
        }
        let gx = min(max(0, hint ?? best?.2 ?? mid), W - 8)
        // Each row: blank, across the gutter (F), or in a column (T).
        enum L { case b, f, t }
        let lab: [L] = (0..<H).map { y in
            if !m.rowAny(y, 0, W) { return .b }
            return m.rowAny(y, gx, gx + 8) ? .f : .t
        }
        var lines: [(a: Int, b: Int, k: L)] = []
        var y = 0
        while y < H {
            if lab[y] == .b { y += 1; continue }
            let s = y
            var f = 0
            while y < H, lab[y] != .b { if lab[y] == .f { f += 1 }; y += 1 }
            lines.append((s, y, Double(f) >= max(1, Double(y - s) * 0.12) ? .f : .t))
        }
        func ext(_ a: Int, _ b: Int, _ l: Int, _ r: Int) -> (Int, Int)? {
            guard let p = (l..<r).first(where: { m.colAny($0, a, b) }), let q = (l..<r).last(where: { m.colAny($0, a, b) }) else { return nil }
            return (p, q + 1)
        }
        var blocks: [(a: Int, b: Int, k: L)] = []
        for line in lines {
            if let last = blocks.last, last.k == line.k { blocks[blocks.count - 1].b = line.b } else { blocks.append(line) }
        }
        let two = blocks.indices.filter { i in
            let b = blocks[i]
            return b.k == .t && b.b - b.a >= 60 && ext(b.a, b.b, 0, gx) != nil && ext(b.a, b.b, gx + 8, W) != nil
        }
        if Double(two.reduce(0) { $0 + blocks[$1].b - blocks[$1].a }) < share * Double(bot - top) {
            return ([Strip(kind: .full, x0: x0, y0: top, x1: x1, y1: bot)], gx)
        }
        // One line overhanging the gutter, in the run of a column, is the column's.
        if blocks.count > 2 {
            for i in 1..<(blocks.count - 1) {
                let p = blocks[i - 1], b = blocks[i], n = blocks[i + 1]
                if b.k == .f, b.b - b.a <= 16, p.k == .t, n.k == .t, b.a - p.b < 7, n.a - b.b < 7 { blocks[i].k = .t }
            }
        }
        // Column runs too short to be columns join the full-width ones round them.
        for i in blocks.indices where blocks[i].k == .t && !two.contains(i) && blocks[i].b - blocks[i].a < 40 { blocks[i].k = .f }
        var out: [(a: Int, b: Int, k: L)] = []
        for b in blocks {
            if let last = out.last, last.k == b.k { out[out.count - 1].b = b.b } else { out.append(b) }
        }
        var strips: [Strip] = []
        for b in out {
            if b.k == .f {
                if let e = ext(b.a, b.b, 0, W) { strips.append(Strip(kind: .full, x0: e.0, y0: b.a, x1: e.1, y1: b.b)) }
            } else {
                for (l, r, kind) in [(0, gx + 4, Strip.Kind.left), (gx + 4, W, Strip.Kind.right)] {
                    guard let e = ext(b.a, b.b, l, r) else { continue }
                    let ys = (b.a..<b.b).filter { m.rowAny($0, l, r) }
                    if let f = ys.first, let z = ys.last { strips.append(Strip(kind: kind, x0: e.0, y0: f, x1: e.1, y1: z + 1)) }
                }
            }
        }
        return (strips, gx)
    }

    // MARK: lines and words

    static func lines(_ ink: Ink) -> [(Int, Int)] {
        let r = runs((0..<ink.h).map { ink.rowAny($0, 0, ink.w) }, join: 0)
        var out: [(Int, Int)] = []
        // Dots and accents join the line they sit on.
        for (a, b) in r {
            if let last = out.last, (b - a <= 2 * S || last.1 - last.0 <= 2 * S), a - last.1 <= 2 * S, b - last.0 <= 13 * S {
                out[out.count - 1].1 = b
            } else { out.append((a, b)) }
        }
        return out
    }

    /// The body text's line height: the median of the ordinary lines.
    static func bodyHeight(_ heights: [Int]) -> Int {
        let hs = heights.filter { $0 >= 5 * S && $0 <= 16 * S }.sorted()
        return hs.isEmpty ? 9 * S : hs[hs.count / 2]
    }

    /// Two or more lines whose descenders touch: cut at the thinnest rows.
    static func splitTall(_ ink: Ink, _ a: Int, _ b: Int, _ h: Int) -> [(Int, Int)] {
        let n = Int((Double(b - a) / (Double(h) * 1.18)).rounded())
        if n < 2 || n > 40 { return [(a, b)] }
        let prof = (a..<b).map { ink.rowCount($0, 0, ink.w) }
        let nz = prof.filter { $0 > 0 }.sorted()
        let med = nz.isEmpty ? 1 : nz[nz.count / 2]
        var cuts = [a]
        let step = Double(b - a) / Double(n)
        for k in 1..<n {
            let c = Int(Double(k) * step), w = Int(Double(h) * 0.3)
            let lo = max(1, c - w), hi = min(b - a - 1, c + w)
            guard lo < hi else { return [(a, b)] }
            var j = lo
            for i in lo..<hi where prof[i] < prof[j] { j = i }
            if Double(prof[j]) > 0.10 * Double(max(1, med)) { return [(a, b)] }
            cuts.append(a + j)
        }
        cuts.append(b)
        return (0..<n).map { (cuts[$0], cuts[$0 + 1]) }
    }

    /// The row under the letters: the steepest fall in ink in the lower part.
    static func baseline(_ ink: Ink, _ a: Int, _ b: Int) -> Int {
        let n = b - a
        if n < 8 { return b }
        var p = (a..<b).map { ink.rowCount($0, 0, ink.w) }
        p += [0, 0, 0]
        var best: (Int, Int)?
        for y in (n * 2 / 5)..<n where y >= 1 {
            let fall = p[y - 1] + p[y] - p[y + 1] - p[y + 2]
            if best == nil || fall > best!.0 { best = (fall, y + 1) }
        }
        return a + (best?.1 ?? n)
    }

    enum Piece {
        enum Why { case soft, para, gap }
        case breakLine(Why)
        case figure(CGRect)
        /// A word: its ink, its baseline, whether it ends in a hyphen that
        /// joins it to the next, and the space before it on its line.
        case word(CGRect, base: Int, hyphen: Bool, gap: Int)
    }

    /// One strip's pieces, in pixels of the page at `S` pixels a point.
    static func pieces(_ page: Ink, strip: Strip, h: Int) -> [Piece] {
        let x0 = strip.x0 * S, y0 = strip.y0 * S, x1 = min(page.w, strip.x1 * S), y1 = min(page.h, strip.y1 * S)
        guard x1 > x0, y1 > y0 else { return [] }
        let sub = page.crop(x0, y0, x1, y1)
        let W = x1 - x0
        var ls: [(Int, Int)] = []
        for (a, b) in lines(sub) { ls += Double(b - a) > 1.7 * Double(h) ? splitTall(sub, a, b, h) : [(a, b)] }

        struct Item { var a, b, l, r, lh: Int; var ws: [(Int, Int)]; var fig: Bool; var first = false }
        let hd = Double(h)
        var items: [Item] = []
        for (a, b) in ls {
            let cols = (0..<W).map { sub.colAny($0, a, b) }
            guard let ql = cols.firstIndex(of: true), let qr = cols.lastIndex(of: true) else { continue }
            let lh = b - a, lhd = Double(lh)
            let join = Int(max(3, lhd > 1.4 * hd ? 0.24 * min(lhd, 2 * hd) : 0.17 * hd))
            let ws = runs(cols, join: join)
            var big = 0
            if ws.count > 1 { for i in 0..<(ws.count - 1) { big = max(big, ws[i + 1].0 - ws[i].1) } }
            let w = qr + 1 - ql
            var count = 0
            for y in a..<b { count += sub.rowCount(y, ql, qr + 1) }
            let dens = Double(count) / Double(max(1, lh * w))
            let fig = lhd > 2.3 * hd || (lhd > 1.75 * hd && dens < 0.12) || Double(big) > 2.6 * max(hd, min(lhd, 2 * hd)) || (lhd < 0.25 * hd && Double(w) > 6 * hd) || dens > 0.6
            items.append(Item(a: a, b: b, l: ql, r: qr + 1, lh: lh, ws: ws, fig: fig))
        }
        var gaps: [Int] = []
        if items.count > 1 { for i in 0..<(items.count - 1) where !items[i].fig && !items[i + 1].fig { gaps.append(items[i + 1].a - items[i].b) } }
        gaps.sort()
        let g0 = gaps.isEmpty ? 0.3 * hd : min(Double(gaps[gaps.count / 2]), 0.6 * hd)

        // Pieces of one figure join.
        var groups: [Item] = []
        for it in items {
            if let g = groups.last, g.fig, it.fig, Double(it.a - g.b) < 3 * hd {
                groups[groups.count - 1].b = it.b
                groups[groups.count - 1].l = min(g.l, it.l)
                groups[groups.count - 1].r = max(g.r, it.r)
            } else { groups.append(it) }
        }
        // What sits narrow between two parts of a figure is the figure's.
        var i = 0
        while i < groups.count {
            if groups[i].fig {
                var j = i + 1
                while j < groups.count, !groups[j].fig, Double(groups[j].r - groups[j].l) < 0.7 * Double(W), Double(groups[j].b - groups[i].b) < 6 * hd { j += 1 }
                if j < groups.count, j >= i + 1, groups[j].fig, Double(groups[j].a - groups[i].b) < 6 * hd, Double(groups[j].b - groups[j].a + groups[i].b - groups[i].a) > 4 * hd {
                    var merged = groups[i]
                    merged.b = groups[j].b
                    merged.l = groups[i...j].map(\.l).min()!
                    merged.r = groups[i...j].map(\.r).max()!
                    groups.replaceSubrange(i...j, with: [merged])
                    continue
                }
            }
            i += 1
        }

        var out: [Piece] = []
        var prev: Item?
        var started = false
        for gi in groups.indices {
            var it = groups[gi]
            if it.fig {
                out.append(.figure(CGRect(x: x0 + it.l, y: y0 + it.a, width: it.r - it.l, height: it.b - it.a)))
                prev = nil
                started = true
                continue
            }
            let next: Item? = gi + 1 < groups.count && !groups[gi + 1].fig ? groups[gi + 1] : nil
            var why: Piece.Why?
            if let p = prev {
                let gap = Double(it.a - p.b)
                let firstWord = Double(it.ws[0].1 - it.ws[0].0)
                let rightGap = Double(W - p.r)
                if gap > g0 + 0.45 * hd { why = .gap }
                else if abs(Double(it.lh - p.lh)) > 0.6 * hd, Double(max(it.lh, p.lh)) > 1.45 * hd { why = .gap }
                else if rightGap > firstWord + 1.0 * hd, rightGap > 1.2 * hd { why = .para }
                else if Double(it.l - p.l) > 0.5 * hd, !p.first, !(next.map { abs(Double($0.l - it.l)) < 0.4 * hd } ?? false) { why = .para }
                else if Double(p.l - it.l) > 0.5 * hd, !p.first || Double(p.l - it.l) > 2.5 * hd { why = .para }
            } else {
                why = started ? .gap : .soft
            }
            it.first = why != nil
            if let why { out.append(.breakLine(why)) }
            let base = baseline(sub, it.a, it.b)
            // A hyphen at the end of the line: a short, thin dash above the baseline.
            var hyphen = false
            if let w = it.ws.last, why != .gap {
                let cs = runs((w.0..<w.1).map { sub.colAny($0, it.a, it.b) }, join: 0)
                if cs.count > 1, let c = cs.last {
                    let rr = (it.a..<it.b).filter { sub.rowAny($0, w.0 + c.0, w.0 + c.1) }
                    if let f = rr.first, let l = rr.last {
                        let tall = Double(l - f + 1), wide = Double(c.1 - c.0)
                        hyphen = tall <= 0.2 * hd && wide >= 0.12 * hd && wide <= 0.6 * hd && Double(l) < Double(base) - 0.1 * hd
                    }
                }
            }
            for (k, w) in it.ws.enumerated() {
                out.append(.word(CGRect(x: x0 + w.0, y: y0 + it.a, width: w.1 - w.0, height: it.b - it.a), base: y0 + base, hyphen: hyphen && k == it.ws.count - 1, gap: k > 0 ? w.0 - it.ws[k - 1].1 : 0))
            }
            groups[gi] = it
            prev = it
            started = true
        }
        return out
    }

    // MARK: setting

    /// Where one piece of ink goes: from `source` (page pixels at `S` a
    /// point) to `origin` (points in the column) at `scale` points a point.
    struct Placed {
        let source: CGRect
        let origin: CGPoint
        let scale: CGFloat
        let figure: Bool
        var size: CGSize { CGSize(width: source.width / CGFloat(S) * scale, height: source.height / CGFloat(S) * scale) }
        var frame: CGRect { CGRect(origin: origin, size: size) }
    }

    /// Set the pieces in a column `width` points wide, `zoom` points to the
    /// page's point. Returns the placements and the column's height.
    static func layout(_ pieces: [Piece], h: Int, width: CGFloat, zoom: CGFloat) -> (placed: [Placed], height: CGFloat) {
        let s = CGFloat(S), hf = CGFloat(h)
        let W = width * s / zoom
        var x: CGFloat = 0, y: CGFloat = 0
        var out: [Placed] = []
        var line: [(CGRect, CGFloat, Int)] = []
        var first = true, join = false
        func flush() {
            guard !line.isEmpty else { return }
            var up = line.map { CGFloat($0.2) - $0.0.minY }.max()!
            let dn = line.map { $0.0.maxY - CGFloat($0.2) }.max()!
            up = max(up, 0.8 * hf)
            y += up
            for (r, px, base) in line {
                out.append(Placed(source: r, origin: CGPoint(x: px * zoom / s, y: (y - (CGFloat(base) - r.minY)) * zoom / s), scale: zoom, figure: false))
            }
            y += max(0.7 * hf, dn + 0.2 * hf)
            line = []
            x = 0
        }
        for p in pieces {
            switch p {
            case .breakLine(let why):
                flush()
                if !first { y += (why == .soft ? 0 : why == .para ? 0.45 : 0.8) * hf }
                join = false
            case .figure(let r):
                flush()
                let z = min(width * s / r.width, zoom)
                y += 0.4 * hf
                let w = r.width * z / s
                out.append(Placed(source: r, origin: CGPoint(x: w < width * 0.98 ? (width - w) / 2 : 0, y: y * zoom / s), scale: z, figure: true))
                y += r.height * z / zoom + 0.7 * hf
                join = false
            case .word(let r, let base, let hyphen, let g):
                var gap: CGFloat = 0
                if !line.isEmpty && !join {
                    gap = g > 0 ? min(max(CGFloat(g), 0.18 * hf), 0.36 * hf) : 0.3 * hf
                }
                if !line.isEmpty && x + gap + r.width > W { flush(); gap = 0 }
                line.append((r, x + gap, base))
                x += gap + r.width
                join = hyphen
            }
            first = false
        }
        flush()
        return (out, y * zoom / s)
    }
}

/// A paper, re-wrapped page by page, its pages cut once and kept.
final class ReflowedPaper: @unchecked Sendable {
    let document: CGPDFDocument
    let pageCount: Int
    private(set) var share = 0.25
    private(set) var hint: Int?
    /// The body text's line height, in pixels at `Reflow.S` a point.
    private(set) var h = 9 * Reflow.S
    private var cut: [Int: [Reflow.Piece]] = [:]
    private let lock = NSLock()

    init?(url: URL) {
        guard let doc = CGPDFDocument(url as CFURL), doc.numberOfPages > 0 else { return nil }
        document = doc
        pageCount = doc.numberOfPages
    }

    /// Page `i`, counting from 0.
    func page(_ i: Int) -> CGPDFPage? { document.page(at: i + 1) }

    /// Look at the paper as a whole: is it set in two columns, and how tall
    /// is its body text. Run once, off the main thread.
    func study() {
        let n = min(pageCount, 8)
        var gutters: [Int] = []
        for i in 0..<n {
            guard let p = page(i), let r = Reflow.columns(Reflow.gray(p, scale: 1), first: i == 0, share: 0.4) else { continue }
            if r.strips.count > 1 { gutters.append(r.gutter) }
        }
        if 2 * gutters.count > n {
            share = 0.1
            hint = gutters.sorted()[gutters.count / 2]
        }
        var heights: [Int] = []
        for i in (pageCount > 1 ? 1 : 0)..<min(pageCount, 6) {
            guard let p = page(i), let r = Reflow.columns(Reflow.gray(p, scale: 1), first: i == 0, share: share, hint: hint) else { continue }
            let ink = Reflow.Ink(Reflow.gray(p, scale: CGFloat(Reflow.S)), below: 170)
            for s in r.strips {
                let sub = ink.crop(s.x0 * Reflow.S, s.y0 * Reflow.S, min(ink.w, s.x1 * Reflow.S), min(ink.h, s.y1 * Reflow.S))
                heights += Reflow.lines(sub).map { $0.1 - $0.0 }
            }
        }
        h = Reflow.bodyHeight(heights)
    }

    /// The points a page's point is set at, for body text of `size` points.
    func zoom(for size: CGFloat) -> CGFloat {
        size / (CGFloat(h) / CGFloat(Reflow.S) / 0.92)
    }

    func pieces(_ i: Int) -> [Reflow.Piece] {
        lock.lock()
        if let got = cut[i] { lock.unlock(); return got }
        lock.unlock()
        guard let p = page(i) else { return [] }
        var out: [Reflow.Piece] = []
        if let r = Reflow.columns(Reflow.gray(p, scale: 1), first: i == 0, share: share, hint: hint) {
            let ink = Reflow.Ink(Reflow.gray(p, scale: CGFloat(Reflow.S)), below: 170)
            for s in r.strips { out += Reflow.pieces(ink, strip: s, h: h) }
        }
        lock.lock()
        cut[i] = out
        lock.unlock()
        return out
    }
}

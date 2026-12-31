import Foundation
import UIKit

/// Highlights, as the web reader writes them: the chosen words of each
/// paragraph wrapped in `<mark class="hl" data-marble-id data-g>`, one mark per
/// run of text, sharing a group id, and the paragraph's new inner HTML filed
/// as a `setInner` op with the old one as the way back.
enum BookMarker {
    struct Change {
        let block: Book.Block
        let html: String
        let before: String
    }

    /// New, random, eight-letter ids, as the drive mints them.
    static func newId() -> String {
        let letters = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        return "h" + String((0..<7).map { _ in letters.randomElement()! })
    }

    /// The marks a selection makes, block by block. `range` is in the set
    /// chapter's string.
    static func highlight(_ range: NSRange, in set: SetChapter, chapter: Book.Chapter, book: Book, group: String = newId()) -> [Change] {
        var byNode: [ObjectIdentifier: (node: HNode, from: Int, to: Int)] = [:]
        var order: [ObjectIdentifier] = []
        for span in set.spans where !span.folded {
            let hit = NSIntersectionRange(span.set, range)
            guard hit.length > 0 else { continue }
            // Words already marked or a footnote's sign stay as they are.
            if inside(span.node, tags: ["mark"], cls: "hl") || inside(span.node, tags: ["a"], cls: "fnref") { continue }
            let a = span.from + (hit.location - span.set.location)
            let b = a + hit.length
            let key = ObjectIdentifier(span.node)
            if let had = byNode[key] { byNode[key] = (span.node, min(had.from, a), max(had.to, b)) }
            else { byNode[key] = (span.node, a, b); order.append(key) }
        }
        var changes: [Change] = []
        var first = true
        for (b, block) in chapter.blocks.enumerated() {
            let host = block.node
            let runs = order.compactMap { byNode[$0] }.filter { isDescendant($0.node, of: host) }
            guard !runs.isEmpty, host.id != nil, NSIntersectionRange(set.blocks[b], range).length > 0 else { continue }
            var inserts: [(at: Int, text: String)] = []
            for run in runs {
                let mapped = Entities.decodeMapped(book.bytes, run.node.innerStart, run.node.innerEnd)
                let text = mapped.text as NSString
                var a = run.from, e = min(run.to, text.length)
                // Leave out spaces at the ends, as a browser's mark would.
                while a < e, isSpace(text.character(at: a)) { a += 1 }
                while e > a, isSpace(text.character(at: e - 1)) { e -= 1 }
                guard e > a else { continue }
                let id = first ? group : newId()
                first = false
                inserts.append((mapped.at[a], "<mark class=\"hl\" data-marble-id=\"\(id)\" data-g=\"\(group)\">"))
                inserts.append((mapped.at[e], "</mark>"))
            }
            guard !inserts.isEmpty else { continue }
            let before = book.inner(host)
            var inner = Array(book.bytes[host.innerStart..<host.innerEnd])
            // Last first, so the offsets before stay true; an end before a start at one place.
            for ins in inserts.enumerated().sorted(by: { $0.element.at != $1.element.at ? $0.element.at > $1.element.at : $0.offset > $1.offset }) {
                inner.insert(contentsOf: Array(ins.element.text.utf8), at: ins.element.at - host.innerStart)
            }
            changes.append(Change(block: block, html: String(decoding: inner, as: UTF8.self), before: before))
        }
        return changes
    }

    /// A highlight taken out: its marks unwrapped, words kept.
    static func remove(_ group: String, chapter: Book.Chapter, book: Book) -> [Change] {
        var changes: [Change] = []
        for block in chapter.blocks {
            let marks = block.node.all { $0.tag == "mark" && $0.hasClass("hl") && ($0.attrs["data-g"] ?? $0.id) == group }
            guard !marks.isEmpty, block.id != nil else { continue }
            let host = block.node
            var cuts: [Range<Int>] = []
            for m in marks {
                cuts.append(m.start..<m.innerStart)
                if m.end > m.innerEnd { cuts.append(m.innerEnd..<m.end) }
            }
            var inner = Array(book.bytes[host.innerStart..<host.innerEnd])
            for cut in cuts.sorted(by: { $0.lowerBound > $1.lowerBound }) {
                inner.removeSubrange((cut.lowerBound - host.innerStart)..<(cut.upperBound - host.innerStart))
            }
            changes.append(Change(block: block, html: String(decoding: inner, as: UTF8.self), before: book.inner(host)))
        }
        return changes
    }

    private static func isSpace(_ c: unichar) -> Bool { c == 0x20 || c == 0x0A || c == 0x09 || c == 0x0D || c == 0x0C }

    private static func inside(_ node: HNode, tags: Set<String>, cls: String) -> Bool {
        var p = node.parent
        while let n = p {
            if tags.contains(n.tag), n.hasClass(cls) { return true }
            p = n.parent
        }
        return false
    }

    private static func isDescendant(_ node: HNode, of host: HNode) -> Bool {
        var p: HNode? = node
        while let n = p {
            if n === host { return true }
            p = n.parent
        }
        return false
    }
}

/// The line drawings some books carry (a portrait, a signature): SVG paths,
/// drawn into a picture in the page's ink.
enum SVGDrawing {
    static func image(_ host: HNode, width: CGFloat, color: UIColor) -> UIImage? {
        guard let svg = host.tag == "svg" ? host : host.first({ $0.tag == "svg" }) else { return nil }
        let box = (svg.attrs["viewbox"] ?? svg.attrs["viewBox"] ?? "").split(whereSeparator: { $0 == " " || $0 == "," }).compactMap { Double($0) }
        guard box.count == 4, box[2] > 0, box[3] > 0 else { return nil }
        let scale = width / CGFloat(box[2])
        let size = CGSize(width: width, height: (CGFloat(box[3]) * scale).rounded(.up))
        let isFace = svg.hasClass("face")
        let paths = svg.all { $0.tag == "path" }
        guard !paths.isEmpty else { return nil }
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            let g = ctx.cgContext
            g.translateBy(x: -CGFloat(box[0]) * scale, y: -CGFloat(box[1]) * scale)
            g.scaleBy(x: scale, y: scale)
            color.setFill()
            color.setStroke()
            for p in paths {
                guard let d = p.attrs["d"] else { continue }
                let path = SVGPath.parse(d)
                if isFace && !p.hasClass("ink") {
                    g.addPath(path)
                    g.setLineWidth(1.8)
                    g.setLineCap(.round)
                    g.setLineJoin(.round)
                    g.strokePath()
                } else {
                    g.addPath(path)
                    g.fillPath()
                }
            }
        }.withRenderingMode(.alwaysOriginal)
    }
}

/// SVG path data: M L H V C S Q T Z, upper and lower case.
enum SVGPath {
    static func parse(_ d: String) -> CGPath {
        let path = CGMutablePath()
        var tokens: [Substring] = []
        var numbers = d[...]
        // Split into commands and numbers ("-1.5.5" is two numbers).
        var i = numbers.startIndex
        var current = ""
        func push() { if !current.isEmpty { tokens.append(Substring(current)); current = "" } }
        while i < numbers.endIndex {
            let c = numbers[i]
            if c.isLetter && c != "e" && c != "E" { push(); tokens.append(Substring(String(c))) }
            else if c == "-" && !(current.last == "e" || current.last == "E") { push(); current = "-" }
            else if c == "." && current.contains(".") { push(); current = "." }
            else if c == " " || c == "," || c == "\n" || c == "\t" { push() }
            else { current.append(c) }
            i = numbers.index(after: i)
        }
        push()
        numbers = ""
        var k = 0
        var cmd: Character = "M"
        var pt = CGPoint.zero, start = CGPoint.zero, lastControl: CGPoint?
        var lastQuad: CGPoint?
        func num() -> CGFloat? {
            guard k < tokens.count, let v = Double(tokens[k]) else { return nil }
            k += 1
            return CGFloat(v)
        }
        while k < tokens.count {
            if let ch = tokens[k].first, ch.isLetter { cmd = ch; k += 1 }
            let rel = cmd.isLowercase
            func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { rel ? CGPoint(x: pt.x + x, y: pt.y + y) : CGPoint(x: x, y: y) }
            switch cmd.uppercased().first! {
            case "M":
                guard let x = num(), let y = num() else { k += 1; continue }
                pt = p(x, y); start = pt; path.move(to: pt)
                cmd = rel ? "l" : "L"
                lastControl = nil; lastQuad = nil
            case "L":
                guard let x = num(), let y = num() else { k += 1; continue }
                pt = p(x, y); path.addLine(to: pt); lastControl = nil; lastQuad = nil
            case "H":
                guard let x = num() else { k += 1; continue }
                pt = CGPoint(x: rel ? pt.x + x : x, y: pt.y); path.addLine(to: pt); lastControl = nil; lastQuad = nil
            case "V":
                guard let y = num() else { k += 1; continue }
                pt = CGPoint(x: pt.x, y: rel ? pt.y + y : y); path.addLine(to: pt); lastControl = nil; lastQuad = nil
            case "C":
                guard let a = num(), let b = num(), let c = num(), let d = num(), let e = num(), let f = num() else { k += 1; continue }
                let c1 = p(a, b), c2 = p(c, d), to = p(e, f)
                path.addCurve(to: to, control1: c1, control2: c2); pt = to; lastControl = c2; lastQuad = nil
            case "S":
                guard let c = num(), let d = num(), let e = num(), let f = num() else { k += 1; continue }
                let c1 = lastControl.map { CGPoint(x: 2 * pt.x - $0.x, y: 2 * pt.y - $0.y) } ?? pt
                let c2 = p(c, d), to = p(e, f)
                path.addCurve(to: to, control1: c1, control2: c2); pt = to; lastControl = c2; lastQuad = nil
            case "Q":
                guard let a = num(), let b = num(), let e = num(), let f = num() else { k += 1; continue }
                let c1 = p(a, b), to = p(e, f)
                path.addQuadCurve(to: to, control: c1); pt = to; lastQuad = c1; lastControl = nil
            case "T":
                guard let e = num(), let f = num() else { k += 1; continue }
                let c1 = lastQuad.map { CGPoint(x: 2 * pt.x - $0.x, y: 2 * pt.y - $0.y) } ?? pt
                let to = p(e, f)
                path.addQuadCurve(to: to, control: c1); pt = to; lastQuad = c1; lastControl = nil
            case "Z":
                path.closeSubpath(); pt = start; lastControl = nil; lastQuad = nil
                if k < tokens.count, let ch = tokens[k].first, !ch.isLetter { cmd = rel ? "l" : "L" }
            default:
                k += 1
            }
        }
        return path
    }
}

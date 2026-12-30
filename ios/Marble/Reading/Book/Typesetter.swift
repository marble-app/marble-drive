import UIKit

extension NSAttributedString.Key {
    /// On every character of a block: the block's index in its chapter.
    static let readerBlock = NSAttributedString.Key("reader.block")
    /// On highlighted words: the highlight's group id.
    static let readerMark = NSAttributedString.Key("reader.mark")
    /// On a footnote's mark: the footnote's id (`fn-3`).
    static let readerNote = NSAttributedString.Key("reader.note")
}

/// A stretch of set text that came from one run of the file's text: where it
/// lies in the set string and where it starts in the run's decoded words.
struct TextSpan {
    let set: NSRange
    let node: HNode
    let from: Int
    /// A run of spaces set as one: the span covers one character only.
    let folded: Bool
}

/// A chapter set as one string, with where each block and each run of the
/// file's text lies in it.
struct SetChapter {
    let text: NSAttributedString
    let blocks: [NSRange]
    let spans: [TextSpan]

    func block(at offset: Int) -> Int? {
        blocks.firstIndex { NSLocationInRange(offset, $0) || ($0.length == 0 && $0.location == offset) }
    }
}

/// Turns a book's chapter into type for the page.
struct Typesetter {
    let book: Book
    let prefs: ReadingPrefs
    let theme: PageTheme
    /// The page the text is set for, so pictures and chapter openings fit it.
    let page: CGSize
    let paged: Bool
    let wide: Bool

    private var face: Face { Face.named(prefs.face) ?? Face.all[0] }
    private var fs: CGFloat { prefs.pointSize(wide: wide) }

    func set(_ index: Int) -> SetChapter {
        let chapter = book.chapters[index]
        let out = NSMutableAttributedString()
        var ranges: [NSRange] = []
        var spans: [TextSpan] = []
        let pen = book.pen(for: chapter).map { theme.dark ? $0.1 : $0.0 } ?? theme.accent
        for (b, block) in chapter.blocks.enumerated() {
            let blockStart = out.length
            let style = paragraphStyle(block, chapter: chapter, first: b == 0)
            var base = attributes(for: block)
            base[.paragraphStyle] = style
            base[.readerBlock] = b
            switch block.kind {
            case .rule:
                out.append(NSAttributedString(string: "•", attributes: base.merging([.foregroundColor: theme.faint]) { $1 }))
            case .figure, .cover:
                if let img = block.node.first({ $0.tag == "img" }), let image = Images.image(img) {
                    out.append(attachment(image, cover: block.kind == .cover, attributes: base))
                } else {
                    out.append(NSAttributedString(string: " ", attributes: base))
                }
            case .drawing(let isFace):
                let width: CGFloat = isFace ? min(11 * fs, page.width * 0.6) : drawingWidth(block.node)
                if let image = SVGDrawing.image(block.node, width: width, color: pen) {
                    out.append(attachment(image, cover: false, attributes: base))
                } else {
                    out.append(NSAttributedString(string: " ", attributes: base))
                }
            case .item(let n, _):
                if !n.isEmpty { out.append(NSAttributedString(string: n + "\t", attributes: base.merging([.foregroundColor: theme.muted]) { $1 })) }
                inline(block.node, into: out, base: base, spans: &spans)
            default:
                inline(block.node, into: out, base: base, spans: &spans)
            }
            trimTrailingSpace(out, from: blockStart, spans: &spans)
            ranges.append(NSRange(location: blockStart, length: out.length - blockStart))
            // The paragraph's end carries its own style, so its spacing holds.
            if b < chapter.blocks.count - 1 {
                var end = base
                end.removeValue(forKey: .readerMark)
                out.append(NSAttributedString(string: "\n", attributes: end))
            }
        }
        return SetChapter(text: out, blocks: ranges, spans: spans)
    }

    // MARK: blocks

    private func attributes(for block: Book.Block) -> [NSAttributedString.Key: Any] {
        var a: [NSAttributedString.Key: Any] = [.foregroundColor: theme.ink, .font: face.font(fs)]
        switch block.kind {
        case .kicker: a[.font] = ui(13, .semibold); a[.foregroundColor] = theme.muted
        case .title: a[.font] = face.font((fs * 1.75).rounded())
        case .role: a[.font] = ui(max(13, fs * 0.74), .regular); a[.foregroundColor] = theme.muted
        case .h3: a[.font] = ui((fs * 0.82).rounded(), .semibold); a[.foregroundColor] = theme.muted
        case .h4: a[.font] = face.font(fs, bold: true)
        case .quote:
            a[.font] = block.quoteClass == "code" ? UIFont.monospacedSystemFont(ofSize: fs * 0.76, weight: .regular) : face.font(fs * 0.94)
        case .caption: a[.font] = ui(12.5, .regular); a[.foregroundColor] = theme.muted
        case .footnote: a[.font] = face.font(fs * 0.9)
        case .coverNote: a[.font] = face.font(fs, italic: true); a[.foregroundColor] = theme.muted
        default: break
        }
        return a
    }

    private func ui(_ size: CGFloat, _ weight: UIFont.Weight) -> UIFont { UIFont.systemFont(ofSize: size, weight: weight) }

    private func paragraphStyle(_ block: Book.Block, chapter: Book.Chapter, first: Bool) -> NSParagraphStyle {
        let p = NSMutableParagraphStyle()
        let line = fs * prefs.lineHeight
        let font = face.font(fs)
        p.lineSpacing = max(0, line - font.lineHeight)
        p.hyphenationFactor = 0.9
        p.alignment = .justified
        let em = fs
        // A chapter opens a way down the page, as a book sets it.
        let opening = paged ? page.height * 0.14 : em * 3.2
        switch block.kind {
        case .para:
            if chapter.isLetter {
                p.firstLineHeadIndent = 0
                p.paragraphSpacingBefore = block.flush ? 0 : line * 0.6
                p.alignment = .natural
            } else {
                p.firstLineHeadIndent = block.flush ? 0 : em * 1.5
            }
        case .kicker:
            p.alignment = .center
            p.paragraphSpacingBefore = first ? opening : em
            p.paragraphSpacing = 10
            p.lineSpacing = 0
        case .title:
            p.alignment = .center
            p.paragraphSpacingBefore = first ? opening : em * 0.4
            p.paragraphSpacing = chapter.isLetter ? em * 0.5 : em * 2.2
            p.lineSpacing = 2
            p.hyphenationFactor = 0
        case .role:
            p.alignment = .center
            p.lineSpacing = 2
            p.hyphenationFactor = 0
            p.paragraphSpacing = 0
        case .h3:
            p.alignment = .center
            p.paragraphSpacingBefore = em * 1.6
            p.paragraphSpacing = em * 0.6
            p.hyphenationFactor = 0
        case .h4:
            p.alignment = .natural
            p.paragraphSpacingBefore = em * 1.2
            p.paragraphSpacing = em * 0.4
            p.hyphenationFactor = 0
        case .rule:
            p.alignment = .center
            p.paragraphSpacingBefore = line * 0.5
            p.paragraphSpacing = line * 0.5
        case .quote:
            p.alignment = .natural
            p.headIndent = em * 1.4
            p.firstLineHeadIndent = em * 1.4
            p.tailIndent = -em * 1.4
            p.paragraphSpacingBefore = line * 0.25
            p.paragraphSpacing = line * 0.25
            if block.quoteClass == "lines" { p.headIndent = em * 2.4; p.paragraphSpacingBefore = 0; p.paragraphSpacing = 0 }
            if block.quoteClass == "code" { p.hyphenationFactor = 0 }
        case .figure, .cover:
            p.alignment = .center
            p.paragraphSpacingBefore = block.kind == .cover ? 0 : line * 0.6
            p.paragraphSpacing = line * 0.2
            p.lineSpacing = 0
        case .drawing(let isFace):
            p.alignment = isFace ? .center : .natural
            p.paragraphSpacingBefore = isFace ? (first ? (paged ? page.height * 0.04 : em) : em) : line * 0.5
            p.paragraphSpacing = isFace ? em * 0.8 : 0
            p.lineSpacing = 0
        case .caption:
            p.alignment = .center
            p.lineSpacing = 2
            p.paragraphSpacing = line * 0.6
            p.hyphenationFactor = 0
        case .footnote:
            p.alignment = .natural
            p.paragraphSpacing = em * 0.8
        case .verse:
            p.alignment = .natural
            p.hyphenationFactor = 0
            p.paragraphSpacingBefore = line * 0.6
        case .item(_, let sub):
            let indent = em * (sub ? 3.1 : 1.9)
            p.alignment = .natural
            p.headIndent = indent
            p.firstLineHeadIndent = sub ? em * 1.9 : 0
            p.tabStops = [NSTextTab(textAlignment: .left, location: indent)]
            p.defaultTabInterval = indent
            p.paragraphSpacingBefore = line * 0.4
        case .coverNote:
            p.alignment = .center
            p.paragraphSpacingBefore = paged ? page.height * 0.3 : em * 2
        }
        return p
    }

    private func drawingWidth(_ node: HNode) -> CGFloat {
        let style = node.first { $0.tag == "svg" }?.attrs["style"] ?? ""
        if let r = style.range(of: #"width:\s*([0-9.]+)em"#, options: .regularExpression) {
            let s = style[r].filter { "0123456789.".contains($0) }
            if let v = Double(s) { return min(page.width * 0.6, CGFloat(v) * fs * 1.25) }
        }
        return min(page.width * 0.4, fs * 6)
    }

    private func attachment(_ image: UIImage, cover: Bool, attributes: [NSAttributedString.Key: Any]) -> NSAttributedString {
        let a = NSTextAttachment()
        a.image = image
        let maxW = page.width
        let maxH = cover ? page.height * 0.92 : min(512, page.height * 0.62)
        let s = image.size
        let k = min(1, maxW / max(1, s.width), maxH / max(1, s.height))
        let scale = cover ? min(maxW / max(1, s.width), maxH / max(1, s.height)) : k
        a.bounds = CGRect(x: 0, y: 0, width: (s.width * scale).rounded(.down), height: (s.height * scale).rounded(.down))
        let out = NSMutableAttributedString(attachment: a)
        out.addAttributes(attributes, range: NSRange(location: 0, length: out.length))
        return out
    }

    // MARK: words

    /// The inline content of a block, with HTML's whitespace folded, its marks,
    /// emphasis and footnote references, and where each run came from.
    private func inline(_ node: HNode, into out: NSMutableAttributedString, base: [NSAttributedString.Key: Any], spans: inout [TextSpan]) {
        let blockStart = out.length
        func lastIsSpace() -> Bool {
            guard out.length > blockStart else { return true }
            let last = (out.string as NSString).character(at: out.length - 1)
            return last == 0x20 || last == 0x2028
        }
        func walk(_ n: HNode, _ attrs: [NSAttributedString.Key: Any], italic: Bool, bold: Bool) {
            if n.isText {
                let ns = n.text as NSString
                var i = 0
                let len = ns.length
                while i < len {
                    let c = ns.character(at: i)
                    if isSpace(c) {
                        var j = i
                        while j < len, isSpace(ns.character(at: j)) { j += 1 }
                        if !lastIsSpace() {
                            spans.append(TextSpan(set: NSRange(location: out.length, length: 1), node: n, from: i, folded: true))
                            out.append(NSAttributedString(string: " ", attributes: attrs))
                        }
                        i = j
                    } else {
                        var j = i
                        while j < len, !isSpace(ns.character(at: j)) { j += 1 }
                        let piece = ns.substring(with: NSRange(location: i, length: j - i))
                        spans.append(TextSpan(set: NSRange(location: out.length, length: j - i), node: n, from: i, folded: false))
                        out.append(NSAttributedString(string: piece, attributes: attrs))
                        i = j
                    }
                }
                return
            }
            var a = attrs
            var it = italic, bd = bold
            switch n.tag {
            case "em", "i", "cite": it.toggle()
            case "strong", "b": bd = true
            case "br":
                out.append(NSAttributedString(string: "\u{2028}", attributes: attrs))
                return
            case "img", "svg", "script", "style", "template":
                return
            case "u": a[.underlineStyle] = NSUnderlineStyle.single.rawValue
            case "code": a[.font] = UIFont.monospacedSystemFont(ofSize: fs * 0.86, weight: .regular)
            case "sup":
                a[.baselineOffset] = fs * 0.33
                a[.font] = face.font(fs * 0.7, bold: bd, italic: it)
            case "sub":
                a[.baselineOffset] = -fs * 0.15
                a[.font] = face.font(fs * 0.7, bold: bd, italic: it)
            case "mark":
                if n.hasClass("hl") {
                    a[.backgroundColor] = theme.mark
                    a[.readerMark] = n.attrs["data-g"] ?? n.id ?? ""
                }
            case "a":
                if n.hasClass("fnref") {
                    a[.readerNote] = String((n.attrs["href"] ?? "").drop { $0 == "#" })
                    a[.foregroundColor] = theme.accent
                    a[.baselineOffset] = fs * 0.33
                    a[.font] = face.font(fs * 0.75, bold: true)
                }
            default: break
            }
            if (it != italic || bd != bold), let font = a[.font] as? UIFont {
                if isFaceFont(font) { a[.font] = face.font(font.pointSize, bold: bd, italic: it) }
                else {
                    var traits: UIFontDescriptor.SymbolicTraits = []
                    if bd { traits.insert(.traitBold) }
                    if it { traits.insert(.traitItalic) }
                    if let d = font.fontDescriptor.withSymbolicTraits(traits) { a[.font] = UIFont(descriptor: d, size: font.pointSize) }
                }
            }
            for child in n.children { walk(child, a, italic: it, bold: bd) }
        }
        walk(node, base, italic: false, bold: false)
    }

    /// The book's face, rather than the system's sans or mono.
    private func isFaceFont(_ font: UIFont) -> Bool { !font.fontName.hasPrefix(".") }

    private func isSpace(_ c: unichar) -> Bool { c == 0x20 || c == 0x0A || c == 0x09 || c == 0x0D || c == 0x0C }

    private func trimTrailingSpace(_ out: NSMutableAttributedString, from start: Int, spans: inout [TextSpan]) {
        guard out.length > start, (out.string as NSString).character(at: out.length - 1) == 0x20 else { return }
        out.deleteCharacters(in: NSRange(location: out.length - 1, length: 1))
        if let last = spans.last, last.set.location == out.length { spans.removeLast() }
    }
}

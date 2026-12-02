import UIKit

// A writing surface's lines as one string a text view edits, and the way back
// from a place in that string to a line of the page and an offset in its
// words. native.js counts offsets in UTF-16 units, as NSString does, so every
// length here is an NSString length.

/// Where a line sits in the text view's string.
struct FlowLine: Equatable {
    /// The line's key on the page; nil for a line the app has just made and
    /// the page has not named yet.
    var key: String?
    /// The line's place among the surface's lines, which finds a line with
    /// no key yet.
    var index: Int
    /// Where the line starts in the string, marker included.
    var start: Int
    /// The marker drawn before its words (a bullet, a number, a tick).
    var marker: Int
    /// Its words.
    var length: Int
    /// The kind of marker, for a tick that is pressed.
    var check = false

    var textStart: Int { start + marker }
    var end: Int { start + marker + length }
}

/// A place on the page, as native.js reads it: a line and an offset in it.
struct FlowRef: Equatable {
    var key: String?
    var index: Int
    var offset: Int

    var bridged: [String: Any] {
        var out: [String: Any] = ["i": index, "o": offset]
        if let key { out["k"] = key }
        return out
    }
}

struct FlowLayout: Equatable {
    var lines: [FlowLine]
    /// The index of this run's first line among the surface's lines.
    var base: Int

    struct Spot: Equatable {
        var line: Int
        var offset: Int
        /// The place is inside the line's marker, before its words.
        var inMarker: Bool
    }

    /// The line a place in the string falls in, and the offset in its words.
    func locate(_ at: Int) -> Spot {
        guard !lines.isEmpty else { return Spot(line: 0, offset: 0, inMarker: false) }
        for (n, line) in lines.enumerated() where at <= line.end {
            if at < line.textStart { return Spot(line: n, offset: 0, inMarker: at > line.start || line.marker > 0) }
            return Spot(line: n, offset: at - line.textStart, inMarker: false)
        }
        let last = lines.count - 1
        return Spot(line: last, offset: lines[last].length, inMarker: false)
    }

    func ref(_ spot: Spot) -> FlowRef {
        let line = lines[max(0, min(spot.line, lines.count - 1))]
        return FlowRef(key: line.key, index: line.index, offset: spot.offset)
    }

    func ref(at: Int) -> FlowRef { ref(locate(at)) }

    /// A page place back in the string: by key, else by index.
    func offset(of ref: FlowRef) -> Int? {
        let line = lines.first(where: { ref.key != nil && $0.key == ref.key }) ?? lines.first(where: { $0.index == ref.index })
        guard let line else { return nil }
        return line.textStart + max(0, min(ref.offset, line.length))
    }

    /// Keeps the lines in step with an edit the text view made itself: the
    /// words in `range` became `text`. A line split by a return is new and
    /// has no key until the page names it.
    mutating func apply(_ range: NSRange, _ text: String) {
        guard !lines.isEmpty else { return }
        let a = locate(range.location)
        let b = locate(range.location + range.length)
        let pieces = text.components(separatedBy: "\n").map { ($0 as NSString).length }
        let tail = lines[b.line].length - b.offset
        var made: [FlowLine] = []
        var first = lines[a.line]
        first.length = a.offset + pieces[0] + (pieces.count == 1 ? tail : 0)
        made.append(first)
        if pieces.count > 1 {
            for n in 1..<pieces.count {
                let last = n == pieces.count - 1
                made.append(FlowLine(key: nil, index: 0, start: 0, marker: 0, length: pieces[n] + (last ? tail : 0)))
            }
        }
        lines.replaceSubrange(a.line...b.line, with: made)
        reflow()
    }

    /// Starts and indexes from the lengths.
    mutating func reflow() {
        var at = 0
        for n in lines.indices {
            lines[n].start = at
            lines[n].index = base + n
            at = lines[n].end + 1
        }
    }
}

// MARK: - Drawing the words

/// The attributed string for a run of lines, in the page's own look.
enum FlowText {
    struct Look: Equatable {
        var ink: UIColor
        var muted: UIColor
        var accent: UIColor
        var line: UIColor
        var serif: Bool
    }

    static func signature(_ parts: [FlowPart]) -> String {
        parts.map { p in
            let marks = (p.sp ?? []).map { "\($0.s)-\($0.e)\($0.m)\($0.h ?? "")" }.joined(separator: ",")
            return [p.b ?? "", p.raw ?? "", "\(p.h ?? 0)", p.list ?? "", "\(p.n ?? 0)", "\(p.indent ?? 0)", p.done == true ? "x" : "", p.quote == true ? "q" : "", p.code == true ? "c" : "", marks].joined(separator: "|")
        }.joined(separator: "\n")
    }

    static func marker(_ part: FlowPart) -> String {
        switch part.list {
        case "bullet":
            switch (part.indent ?? 0) % 3 {
            case 1: return "\u{25E6}\t"
            case 2: return "\u{25AA}\t"
            default: return "\u{2022}\t"
            }
        case "number": return "\(part.n ?? 1).\t"
        case "check": return "\u{FFFC}\t"
        default: return ""
        }
    }

    static func font(_ part: FlowPart, serif: Bool) -> UIFont {
        if part.code == true { return UIFontMetrics(forTextStyle: .callout).scaledFont(for: .monospacedSystemFont(ofSize: 15, weight: .regular)) }
        let style: UIFont.TextStyle
        var traits: UIFontDescriptor.SymbolicTraits = []
        switch part.h ?? 0 {
        case 1: style = .title1; traits = .traitBold
        case 2: style = .title2; traits = .traitBold
        case 3: style = .title3; traits = .traitBold
        case 4: style = .headline
        case 5, 6: style = .subheadline; traits = .traitBold
        default: style = .body
        }
        var descriptor = UIFontDescriptor.preferredFontDescriptor(withTextStyle: style)
        if serif, let d = descriptor.withDesign(.serif) { descriptor = d }
        if part.quote == true { traits.insert(.traitItalic) }
        if !traits.isEmpty, let d = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(traits)) { descriptor = d }
        return UIFont(descriptor: descriptor, size: 0)
    }

    static func with(_ font: UIFont, _ traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        guard let d = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(traits)) else { return font }
        return UIFont(descriptor: d, size: font.pointSize)
    }

    /// What a line's words look like before any marks.
    static func attributes(_ part: FlowPart, look: Look) -> [NSAttributedString.Key: Any] {
        let font = font(part, serif: look.serif)
        let style = NSMutableParagraphStyle()
        let step: CGFloat = 24
        let level = CGFloat(part.indent ?? 0)
        let quote: CGFloat = part.quote == true ? 16 : 0
        var gutter: CGFloat = 0
        if part.list != nil {
            let number = ("\(part.n ?? 1)." as NSString).size(withAttributes: [.font: font]).width
            gutter = part.list == "number" ? max(24, ceil(number) + 8) : 24
        }
        style.firstLineHeadIndent = level * step + quote
        style.headIndent = level * step + quote + gutter
        style.tabStops = [NSTextTab(textAlignment: .natural, location: level * step + quote + gutter)]
        style.defaultTabInterval = step
        style.lineSpacing = (part.h ?? 0) > 0 ? 1 : (look.serif ? 5 : 3)
        style.paragraphSpacingBefore = (part.h ?? 0) > 0 && (part.h ?? 0) <= 3 ? 10 : 0
        style.paragraphSpacing = 4
        if part.center == true { style.alignment = .center }
        var out: [NSAttributedString.Key: Any] = [.font: font, .paragraphStyle: style, .foregroundColor: part.muted == true || part.quote == true ? look.muted : look.ink]
        if part.done == true {
            out[.foregroundColor] = look.muted
            out[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
            out[.strikethroughColor] = look.muted
        }
        return out
    }

    /// The run's string and its lines.
    static func build(_ parts: [FlowPart], base: Int, look: Look) -> (NSAttributedString, FlowLayout) {
        let out = NSMutableAttributedString()
        var lines: [FlowLine] = []
        for (n, part) in parts.enumerated() {
            let attrs = attributes(part, look: look)
            if n > 0 { out.append(NSAttributedString(string: "\n", attributes: attributes(parts[n - 1], look: look))) }
            let start = out.length
            let mark = marker(part)
            if part.list == "check" {
                let font = attrs[.font] as? UIFont ?? .preferredFont(forTextStyle: .body)
                let size = round(font.pointSize * 1.05)
                let symbol = UIImage(systemName: part.done == true ? "checkmark.circle.fill" : "circle", withConfiguration: UIImage.SymbolConfiguration(pointSize: size, weight: .regular))?
                    .withTintColor(part.done == true ? look.accent : look.muted, renderingMode: .alwaysOriginal)
                let attachment = NSTextAttachment(image: symbol ?? UIImage())
                attachment.bounds = CGRect(x: 0, y: (font.capHeight - size) / 2, width: size, height: size)
                let tick = NSMutableAttributedString(attributedString: NSAttributedString(attachment: attachment))
                tick.addAttributes(attrs, range: NSRange(location: 0, length: tick.length))
                tick.append(NSAttributedString(string: "\t", attributes: attrs))
                out.append(tick)
            } else if !mark.isEmpty {
                var markAttrs = attrs
                markAttrs[.foregroundColor] = look.muted
                markAttrs.removeValue(forKey: .strikethroughStyle)
                out.append(NSAttributedString(string: mark, attributes: markAttrs))
            }
            let markerLength = out.length - start
            let raw = part.raw ?? ""
            let words = NSMutableAttributedString(string: raw, attributes: attrs)
            let length = words.length
            for span in part.sp ?? [] {
                let s = max(0, min(span.s, length))
                let e = max(s, min(span.e, length))
                guard e > s else { continue }
                let range = NSRange(location: s, length: e - s)
                let base = attrs[.font] as? UIFont ?? .preferredFont(forTextStyle: .body)
                var traits: UIFontDescriptor.SymbolicTraits = []
                if span.m.contains("b") { traits.insert(.traitBold) }
                if span.m.contains("i") { traits.insert(.traitItalic) }
                if span.m.contains("c") {
                    words.addAttribute(.font, value: UIFont.monospacedSystemFont(ofSize: base.pointSize * 0.9, weight: traits.contains(.traitBold) ? .semibold : .regular), range: range)
                    words.addAttribute(.backgroundColor, value: look.line, range: range)
                } else if !traits.isEmpty {
                    words.addAttribute(.font, value: with(base, traits), range: range)
                }
                if span.m.contains("s") { words.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: range) }
                if span.m.contains("u") { words.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue, range: range) }
                if span.m.contains("m") { words.addAttribute(.backgroundColor, value: look.accent.withAlphaComponent(0.22), range: range) }
                if span.m.contains("x") { words.addAttribute(.backgroundColor, value: look.accent.withAlphaComponent(0.14), range: range) }
                if span.m.contains("a") {
                    if let h = span.h, let url = URL(string: h) { words.addAttribute(.link, value: url, range: range) }
                    words.addAttribute(.underlineStyle, value: NSUnderlineStyle.single.rawValue, range: range)
                }
            }
            out.append(words)
            lines.append(FlowLine(key: part.b, index: part.i ?? (base + n), start: start, marker: markerLength, length: length, check: part.list == "check"))
        }
        var layout = FlowLayout(lines: lines, base: base)
        layout.reflow()
        return (out, layout)
    }

    /// The one edit that turns `old` into `new`: the shortest middle that
    /// differs. Used when the text view changed without saying where.
    static func difference(_ old: NSString, _ new: NSString) -> (NSRange, String) {
        var p = 0
        let lo = old.length, ln = new.length
        while p < lo, p < ln, old.character(at: p) == new.character(at: p) { p += 1 }
        var s = 0
        while s < lo - p, s < ln - p, old.character(at: lo - 1 - s) == new.character(at: ln - 1 - s) { s += 1 }
        return (NSRange(location: p, length: lo - p - s), new.substring(with: NSRange(location: p, length: ln - p - s)))
    }
}

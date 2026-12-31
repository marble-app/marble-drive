import Foundation

/// One element or run of text in a Marble document.
///
/// The reader keeps where each element sits in the file's bytes, so a
/// paragraph's inner HTML can be changed (a highlight added) and handed back
/// to the drive as a `setInner` op without touching anything else in it.
final class HNode {
    /// The tag, lower case; "" for a run of text.
    let tag: String
    var attrs: [String: String]
    var children: [HNode] = []
    weak var parent: HNode?
    /// Decoded text, for a run of text.
    var text: String = ""
    /// Byte offsets in the source: the start tag's `<`, the first byte after
    /// it, the end tag's `<`, and the first byte after the end tag. A run of
    /// text has `start == innerStart` and `innerEnd == end`.
    var start = 0, innerStart = 0, innerEnd = 0, end = 0

    init(tag: String, attrs: [String: String] = [:]) {
        self.tag = tag
        self.attrs = attrs
    }

    var isText: Bool { tag.isEmpty }
    var id: String? { attrs["data-marble-id"] }
    var classes: Set<String> { Set((attrs["class"] ?? "").split(separator: " ").map(String.init)) }
    func hasClass(_ name: String) -> Bool { classes.contains(name) }

    /// Every descendant, depth first, this node included.
    func walk(_ visit: (HNode) -> Void) {
        visit(self)
        for child in children { child.walk(visit) }
    }

    func first(_ match: (HNode) -> Bool) -> HNode? {
        if match(self) { return self }
        for child in children { if let found = child.first(match) { return found } }
        return nil
    }

    func all(_ match: (HNode) -> Bool) -> [HNode] {
        var out: [HNode] = []
        walk { if match($0) { out.append($0) } }
        return out
    }

    /// The words inside, as a browser would show them: whitespace folded.
    var plainText: String {
        var parts: [String] = []
        walk { if $0.isText { parts.append($0.text) } }
        return parts.joined().split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }
}

/// A forgiving reader of HTML, in bytes.
struct HTMLParser {
    static let voids: Set<String> = ["br", "hr", "img", "meta", "link", "input", "source", "area", "base", "col", "embed", "param", "track", "wbr"]
    static let rawText: Set<String> = ["script", "style", "textarea", "title"]

    let bytes: [UInt8]

    init(_ source: String) { bytes = Array(source.utf8) }
    init(bytes: [UInt8]) { self.bytes = bytes }

    func parse() -> HNode {
        let root = HNode(tag: "#root")
        root.end = bytes.count
        root.innerEnd = bytes.count
        var stack: [HNode] = [root]
        var i = 0
        let n = bytes.count

        func append(_ node: HNode) {
            node.parent = stack.last
            stack.last!.children.append(node)
        }

        while i < n {
            if bytes[i] == 0x3C, i + 1 < n {  // <
                let next = bytes[i + 1]
                if next == 0x21 {  // <!
                    if i + 3 < n, bytes[i + 2] == 0x2D, bytes[i + 3] == 0x2D {
                        i = find([0x2D, 0x2D, 0x3E], from: i + 4).map { $0 + 3 } ?? n
                    } else {
                        i = (find([0x3E], from: i) ?? n - 1) + 1
                    }
                    continue
                }
                if next == 0x3F {  // <?
                    i = (find([0x3E], from: i) ?? n - 1) + 1
                    continue
                }
                if next == 0x2F {  // </
                    var j = i + 2
                    let nameStart = j
                    while j < n, isNameByte(bytes[j]) { j += 1 }
                    let name = lower(nameStart, j)
                    let close = (find([0x3E], from: j) ?? n - 1) + 1
                    if let k = stack.lastIndex(where: { $0.tag == name }), k > 0 {
                        while stack.count > k + 1 {
                            let open = stack.removeLast()
                            open.innerEnd = i
                            open.end = i
                        }
                        let node = stack.removeLast()
                        node.innerEnd = i
                        node.end = close
                    }
                    i = close
                    continue
                }
                if isLetter(next) {
                    var j = i + 1
                    let nameStart = j
                    while j < n, isNameByte(bytes[j]) { j += 1 }
                    let name = lower(nameStart, j)
                    var attrs: [String: String] = [:]
                    var selfClosing = false
                    while j < n {
                        while j < n, isSpace(bytes[j]) { j += 1 }
                        if j >= n { break }
                        if bytes[j] == 0x3E { j += 1; break }
                        if bytes[j] == 0x2F, j + 1 < n, bytes[j + 1] == 0x3E { selfClosing = true; j += 2; break }
                        if bytes[j] == 0x2F { j += 1; continue }
                        let a = j
                        while j < n, !isSpace(bytes[j]), bytes[j] != 0x3D, bytes[j] != 0x3E, !(bytes[j] == 0x2F && j + 1 < n && bytes[j + 1] == 0x3E) { j += 1 }
                        let key = lower(a, j)
                        while j < n, isSpace(bytes[j]) { j += 1 }
                        var value = ""
                        if j < n, bytes[j] == 0x3D {
                            j += 1
                            while j < n, isSpace(bytes[j]) { j += 1 }
                            if j < n, bytes[j] == 0x22 || bytes[j] == 0x27 {
                                let q = bytes[j]
                                let v = j + 1
                                var e = v
                                while e < n, bytes[e] != q { e += 1 }
                                value = Entities.decode(bytes, v, e)
                                j = min(n, e + 1)
                            } else {
                                let v = j
                                while j < n, !isSpace(bytes[j]), bytes[j] != 0x3E { j += 1 }
                                value = Entities.decode(bytes, v, j)
                            }
                        }
                        if !key.isEmpty, attrs[key] == nil { attrs[key] = value }
                    }
                    // A new paragraph or item closes the one still open.
                    if name == "p" || name == "li", let top = stack.last, top.tag == name, stack.count > 1 {
                        top.innerEnd = i
                        top.end = i
                        stack.removeLast()
                    }
                    let node = HNode(tag: name, attrs: attrs)
                    node.start = i
                    node.innerStart = j
                    append(node)
                    if selfClosing || Self.voids.contains(name) {
                        node.innerEnd = j
                        node.end = j
                    } else if Self.rawText.contains(name) {
                        let closeTag = Array("</\(name)".utf8)
                        let e = findCaseless(closeTag, from: j) ?? n
                        let t = HNode(tag: "")
                        t.text = String(decoding: bytes[j..<e], as: UTF8.self)
                        t.start = j; t.innerStart = j; t.innerEnd = e; t.end = e
                        t.parent = node
                        node.children.append(t)
                        node.innerEnd = e
                        node.end = min(n, (find([0x3E], from: e) ?? n - 1) + 1)
                    } else {
                        stack.append(node)
                    }
                    i = node.end > j ? node.end : j
                    continue
                }
            }
            // A run of text, to the next tag.
            var j = i + 1
            while j < n, bytes[j] != 0x3C { j += 1 }
            let t = HNode(tag: "")
            t.text = Entities.decode(bytes, i, j)
            t.start = i; t.innerStart = i; t.innerEnd = j; t.end = j
            append(t)
            i = j
        }
        while stack.count > 1 {
            let open = stack.removeLast()
            open.innerEnd = n
            open.end = n
        }
        return root
    }

    private func find(_ needle: [UInt8], from: Int) -> Int? {
        let n = bytes.count, m = needle.count
        guard m > 0, from <= n - m else { return nil }
        var i = from
        while i <= n - m {
            if bytes[i] == needle[0] {
                var k = 1
                while k < m, bytes[i + k] == needle[k] { k += 1 }
                if k == m { return i }
            }
            i += 1
        }
        return nil
    }

    private func findCaseless(_ needle: [UInt8], from: Int) -> Int? {
        let n = bytes.count, m = needle.count
        guard m > 0, from <= n - m else { return nil }
        var i = from
        while i <= n - m {
            var k = 0
            while k < m, lowerByte(bytes[i + k]) == needle[k] { k += 1 }
            if k == m { return i }
            i += 1
        }
        return nil
    }

    private func lowerByte(_ b: UInt8) -> UInt8 { (b >= 0x41 && b <= 0x5A) ? b + 32 : b }
    private func lower(_ a: Int, _ b: Int) -> String { String(decoding: bytes[a..<b].map(lowerByte), as: UTF8.self) }
    private func isSpace(_ b: UInt8) -> Bool { b == 0x20 || b == 0x0A || b == 0x09 || b == 0x0D || b == 0x0C }
    private func isLetter(_ b: UInt8) -> Bool { (b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A) }
    private func isNameByte(_ b: UInt8) -> Bool { isLetter(b) || (b >= 0x30 && b <= 0x39) || b == 0x2D || b == 0x5F || b == 0x3A }
}

/// Character references, as a browser reads them.
enum Entities {
    static let named: [String: String] = [
        "amp": "&", "lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": "\u{00A0}",
        "mdash": "—", "ndash": "–", "hellip": "…", "rsquo": "’", "lsquo": "‘", "rdquo": "”",
        "ldquo": "“", "copy": "©", "reg": "®", "trade": "™", "shy": "\u{00AD}", "thinsp": "\u{2009}",
        "ensp": "\u{2002}", "emsp": "\u{2003}", "middot": "·", "bull": "•", "times": "×", "minus": "−",
        "laquo": "«", "raquo": "»", "deg": "°", "frac12": "½", "eacute": "é", "aelig": "æ", "AElig": "Æ",
    ]

    /// The decoded text of `bytes[a..<b]`.
    static func decode(_ bytes: [UInt8], _ a: Int, _ b: Int) -> String {
        decodeMapped(bytes, a, b).text
    }

    /// The decoded text, and for each of its UTF-16 units the byte it starts at
    /// (one entry more, for the end), so a place in the words is a place in the file.
    static func decodeMapped(_ bytes: [UInt8], _ a: Int, _ b: Int) -> (text: String, at: [Int]) {
        var out = ""
        var at: [Int] = []
        var i = a
        // Plain stretches are copied whole; only `&` needs a closer look.
        var runStart = i
        func flush(_ upTo: Int) {
            guard upTo > runStart else { return }
            let s = String(decoding: bytes[runStart..<upTo], as: UTF8.self)
            var byte = runStart
            for scalar in s.unicodeScalars {
                let width = String(scalar).utf8.count
                for _ in 0..<String(scalar).utf16.count { at.append(byte) }
                byte += width
            }
            out += s
        }
        while i < b {
            if bytes[i] == 0x26 {  // &
                var j = i + 1
                while j < b, j - i < 12, bytes[j] != 0x3B, bytes[j] != 0x26, bytes[j] != 0x20 { j += 1 }
                if j < b, bytes[j] == 0x3B {
                    let name = String(decoding: bytes[(i + 1)..<j], as: UTF8.self)
                    var value: String?
                    if name.hasPrefix("#x") || name.hasPrefix("#X") {
                        if let code = UInt32(name.dropFirst(2), radix: 16), let s = Unicode.Scalar(code) { value = String(Character(s)) }
                    } else if name.hasPrefix("#") {
                        if let code = UInt32(name.dropFirst()), let s = Unicode.Scalar(code) { value = String(Character(s)) }
                    } else {
                        value = named[name]
                    }
                    if let value {
                        flush(i)
                        for _ in 0..<value.utf16.count { at.append(i) }
                        out += value
                        i = j + 1
                        runStart = i
                        continue
                    }
                }
            }
            i += 1
        }
        flush(b)
        at.append(b)
        return (out, at)
    }

    /// Text made safe to put back between tags.
    static func escape(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }
}

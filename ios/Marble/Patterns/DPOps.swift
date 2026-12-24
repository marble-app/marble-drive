import Foundation

/// A Marble op: the only way anything changes, on the web or here. The JSON is
/// exactly what `window.marble.op` takes, so a phone and a page file the same
/// bytes for the same gesture.
enum DPOp: Equatable {
    case setText(id: String, text: String)
    /// Words that keep their bold, italics, links and code: the element's
    /// inner markup, as `marble.op` takes it.
    case setInner(id: String, html: String)
    case setAttr(id: String, name: String, value: String?)
    case insert(parentID: String, beforeID: String?, html: String)
    case move(id: String, parentID: String, beforeID: String?)
    case remove(id: String)

    var json: [String: Any] {
        switch self {
        case let .setText(id, text): return ["type": "setText", "id": id, "text": text]
        case let .setInner(id, html): return ["type": "setInner", "id": id, "html": html]
        case let .setAttr(id, name, value): return ["type": "setAttr", "id": id, "name": name, "value": value ?? NSNull()]
        case let .insert(parent, before, html): return ["type": "insert", "parentId": parent, "beforeId": before ?? NSNull(), "html": html]
        case let .move(id, parent, before): return ["type": "move", "id": id, "parentId": parent, "beforeId": before ?? NSNull()]
        case let .remove(id): return ["type": "remove", "id": id]
        }
    }

    var jsonString: String {
        guard let data = try? JSONSerialization.data(withJSONObject: json, options: [.sortedKeys, .withoutEscapingSlashes]) else { return "" }
        return String(decoding: data, as: UTF8.self)
    }

    /// Read an op back from Marble's JSON (another device's edit, or a test).
    init?(json: [String: Any]) {
        let s = { (k: String) -> String? in json[k] as? String }
        switch s("type") {
        case "setText": guard let id = s("id") else { return nil }; self = .setText(id: id, text: s("text") ?? "")
        case "setInner": guard let id = s("id") else { return nil }; self = .setInner(id: id, html: s("html") ?? "")
        case "setAttr": guard let id = s("id"), let name = s("name") else { return nil }; self = .setAttr(id: id, name: name, value: s("value"))
        case "insert": guard let p = s("parentId"), let html = s("html") else { return nil }; self = .insert(parentID: p, beforeID: s("beforeId"), html: html)
        case "move": guard let id = s("id"), let p = s("parentId") else { return nil }; self = .move(id: id, parentID: p, beforeID: s("beforeId"))
        case "remove": guard let id = s("id") else { return nil }; self = .remove(id: id)
        default: return nil
        }
    }
}

/// Where filed ops go. In the Marble app this is the page's bridge while the
/// page runs, or the drive's op endpoint when it does not; a test logs them.
protocol DPOpSink: AnyObject {
    /// `look` is Marble's flag for a change that only moves where someone is
    /// looking: the open record, the current tab.
    func file(_ ops: [DPOp], look: Bool)
}

final class DPLogSink: DPOpSink {
    private(set) var filed: [(op: DPOp, look: Bool)] = []
    var echo = true

    func file(_ ops: [DPOp], look: Bool) {
        for op in ops {
            filed.append((op, look))
            if echo { print("dpml op\(look ? " (look)" : "") \(op.jsonString)") }
        }
    }
}

// MARK: the little HTML an insert carries

/// The markup ops carry is DPML the kit wrote: a dp-item with attributes and
/// field elements. This reads that much HTML, and writes it, and no more.
struct DPElement {
    var tag: String
    var attrs: [(String, String)] = []
    var children: [DPElement] = []
    var text: String = ""
    /// Its inner markup as the source wrote it (read), or to write instead of
    /// `text` and `children` (words with bold, italics, links or code).
    var inner: String? = nil

    func attr(_ name: String) -> String? { attrs.first { $0.0 == name }?.1 }
}

enum DPHTML {
    static func escapeText(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    static func escapeAttr(_ s: String) -> String {
        escapeText(s).replacingOccurrences(of: "\"", with: "&quot;")
    }

    static func unescape(_ s: String) -> String {
        s.replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&nbsp;", with: "\u{a0}").replacingOccurrences(of: "&amp;", with: "&")
    }

    static func write(_ e: DPElement) -> String {
        let attrs = e.attrs.map { $0.1.isEmpty ? " \($0.0)" : " \($0.0)=\"\(escapeAttr($0.1))\"" }.joined()
        if e.tag == "img" { return "<img\(attrs)>" }
        if let inner = e.inner { return "<\(e.tag)\(attrs)>\(inner)</\(e.tag)>" }
        return "<\(e.tag)\(attrs)>\(escapeText(e.text))\(e.children.map(write).joined())</\(e.tag)>"
    }

    private static let void: Set<String> = ["img", "br", "hr", "input", "meta", "link"]

    /// Parse a fragment into elements. Text directly inside an element is
    /// kept as its `text`; that is all a field element holds.
    static func parse(_ html: String) -> [DPElement] {
        let s = Array(html.unicodeScalars)
        var i = 0
        var stack: [DPElement] = [DPElement(tag: "#root")]
        // Where each open element's inner markup starts in the source.
        var starts: [Int] = [0]

        func closeTop(at end: Int) {
            var done = stack.removeLast()
            let from = starts.removeLast()
            if from <= end { done.inner = String(String.UnicodeScalarView(s[from..<end])) }
            stack[stack.count - 1].children.append(done)
        }

        while i < s.count {
            if s[i] == "<" {
                if i + 1 < s.count, s[i + 1] == "/" {
                    var j = i + 2
                    var name = ""
                    while j < s.count, s[j] != ">" { name.unicodeScalars.append(s[j]); j += 1 }
                    name = name.trimmingCharacters(in: .whitespaces).lowercased()
                    if let at = stack.lastIndex(where: { $0.tag == name }), at > 0 {
                        while stack.count > at { closeTop(at: i) }
                    }
                    i = j + 1
                    continue
                }
                if i + 3 < s.count, s[i + 1] == "!" {
                    while i < s.count, s[i] != ">" { i += 1 }
                    i += 1
                    continue
                }
                var j = i + 1
                var name = ""
                while j < s.count, !CharacterSet.whitespacesAndNewlines.contains(s[j]), s[j] != ">", s[j] != "/" { name.unicodeScalars.append(s[j]); j += 1 }
                var el = DPElement(tag: name.lowercased())
                // attributes
                while j < s.count, s[j] != ">" {
                    while j < s.count, CharacterSet.whitespacesAndNewlines.contains(s[j]) || s[j] == "/" { j += 1 }
                    if j >= s.count || s[j] == ">" { break }
                    var an = ""
                    while j < s.count, !CharacterSet.whitespacesAndNewlines.contains(s[j]), s[j] != "=", s[j] != ">", s[j] != "/" { an.unicodeScalars.append(s[j]); j += 1 }
                    var av = ""
                    if j < s.count, s[j] == "=" {
                        j += 1
                        if j < s.count, s[j] == "\"" || s[j] == "'" {
                            let quote = s[j]; j += 1
                            while j < s.count, s[j] != quote { av.unicodeScalars.append(s[j]); j += 1 }
                            j += 1
                        } else {
                            while j < s.count, !CharacterSet.whitespacesAndNewlines.contains(s[j]), s[j] != ">" { av.unicodeScalars.append(s[j]); j += 1 }
                        }
                    }
                    if !an.isEmpty { el.attrs.append((an.lowercased(), unescape(av))) }
                }
                i = j + 1
                if void.contains(el.tag) {
                    stack[stack.count - 1].children.append(el)
                } else {
                    stack.append(el)
                    starts.append(min(i, s.count))
                }
            } else {
                var j = i
                var t = ""
                while j < s.count, s[j] != "<" { t.unicodeScalars.append(s[j]); j += 1 }
                stack[stack.count - 1].text += unescape(t)
                i = j
            }
        }
        while stack.count > 1 { closeTop(at: s.count) }
        return stack[0].children
    }
}

// MARK: words with bold, italics, links and code

/// An inline element around a run of words: b, strong, i, em, code, or a
/// link with its href.
struct DPInlineTag: Equatable {
    let name: String
    var href: String? = nil
}

/// A run of words and the inline elements around it, outermost first.
struct DPInlineRun: Equatable {
    var text: String
    var tags: [DPInlineTag] = []

    var bold: Bool { tags.contains { $0.name == "b" || $0.name == "strong" } }
    var italic: Bool { tags.contains { $0.name == "i" || $0.name == "em" } }
    var code: Bool { tags.contains { $0.name == "code" } }
    var href: String? { tags.last { $0.name == "a" }?.href }
}

/// The words a long-text field or a document block may hold (SPEC §10:
/// b, i, a and code). tree.mjs reads them as plain words; the reader adds
/// each such element's inner markup as `html`, and this reads it into runs,
/// writes runs back, and carries an edit of the plain words over to the runs
/// so the markup of what was not edited is kept.
enum DPInline {
    static let tags: Set<String> = ["b", "strong", "i", "em", "a", "code"]

    /// Runs, with white space collapsed and trimmed as words() in tree.mjs
    /// does, so their words are exactly the record's words. Elements other
    /// than the inline ones give their words and nothing else.
    static func runs(_ html: String) -> [DPInlineRun] {
        var out: [DPInlineRun] = []
        var open: [DPInlineTag] = []
        // A collapsed space waits for the next word, with the elements it was in.
        var pending: [DPInlineTag]? = nil
        func push(_ t: String, _ tags: [DPInlineTag]) {
            if let last = out.indices.last, out[last].tags == tags { out[last].text += t } else { out.append(DPInlineRun(text: t, tags: tags)) }
        }
        func add(_ raw: String) {
            for ch in DPHTML.unescape(raw) {
                if ch.isWhitespace { if !out.isEmpty, pending == nil { pending = open }; continue }
                if let tags = pending { push(" ", tags); pending = nil }
                push(String(ch), open)
            }
        }
        let s = Array(html.unicodeScalars)
        var i = 0
        var text = ""
        while i < s.count {
            if s[i] == "<" {
                add(text); text = ""
                var j = i + 1
                let closing = j < s.count && s[j] == "/"
                if closing { j += 1 }
                var name = ""
                while j < s.count, !CharacterSet.whitespacesAndNewlines.contains(s[j]), s[j] != ">", s[j] != "/" { name.unicodeScalars.append(s[j]); j += 1 }
                var rest = ""
                while j < s.count, s[j] != ">" { rest.unicodeScalars.append(s[j]); j += 1 }
                i = j + 1
                name = name.lowercased()
                guard tags.contains(name) else { continue }
                if closing {
                    if let at = open.lastIndex(where: { $0.name == name }) { open.removeSubrange(at...) }
                } else {
                    var href: String? = nil
                    if name == "a", let m = rest.range(of: #"href\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#, options: .regularExpression) {
                        var v = String(rest[m]); v = String(v[v.index(after: v.firstIndex(of: "=")!)...]).trimmingCharacters(in: .whitespaces)
                        if v.hasPrefix("\"") || v.hasPrefix("'") { v = String(v.dropFirst().dropLast()) }
                        href = DPHTML.unescape(v)
                    }
                    open.append(DPInlineTag(name: name, href: href))
                }
            } else {
                text.unicodeScalars.append(s[i]); i += 1
            }
        }
        add(text)
        return out
    }

    static func plain(_ runs: [DPInlineRun]) -> String { runs.map(\.text).joined() }

    static func hasMarkup(_ runs: [DPInlineRun]) -> Bool { runs.contains { !$0.tags.isEmpty } }

    /// The runs as inner markup: each element opened where its run starts and
    /// closed where the last run inside it ends.
    static func html(_ runs: [DPInlineRun]) -> String {
        var out = ""
        var open: [DPInlineTag] = []
        for r in runs where !r.text.isEmpty {
            var keep = 0
            while keep < open.count, keep < r.tags.count, open[keep] == r.tags[keep] { keep += 1 }
            for t in open[keep...].reversed() { out += "</\(t.name)>" }
            open.removeSubrange(keep...)
            for t in r.tags[keep...] {
                out += t.name == "a" ? "<a href=\"\(DPHTML.escapeAttr(t.href ?? ""))\">" : "<\(t.name)>"
                open.append(t)
            }
            out += DPHTML.escapeText(r.text)
        }
        for t in open.reversed() { out += "</\(t.name)>" }
        return out
    }

    /// The same words, written the way `runs` reads them.
    static func normalized(_ html: String) -> String { Self.html(runs(html)) }

    /// The runs after the person changed the plain words to `text`. What is
    /// the same before and after the change keeps its markup; the words typed
    /// take the markup of the run they were typed inside, and none where they
    /// cross from one run into another.
    static func edit(_ runs: [DPInlineRun], to text: String) -> [DPInlineRun] {
        let old = Array(plain(runs)), new = Array(text)
        if old == new { return runs }
        var p = 0
        while p < old.count, p < new.count, old[p] == new[p] { p += 1 }
        var q = 0
        while q < old.count - p, q < new.count - p, old[old.count - 1 - q] == new[new.count - 1 - q] { q += 1 }
        let cut = old.count - q
        let typed = String(new[p..<(new.count - q)])
        // Where each run sits in the old words.
        var spans: [(start: Int, end: Int, run: DPInlineRun)] = []
        var at = 0
        for r in runs { let n = r.text.count; spans.append((at, at + n, r)); at += n }
        // The run the change sits inside: words replaced within one run, or
        // typed strictly inside one. Letters typed onto the end of a run carry
        // on its bold or italics (a link or code ends where it ended); other
        // words typed between two runs are plain.
        let inside = spans.first { sp in p < cut ? (sp.start <= p && cut <= sp.end) : (sp.start < p && p < sp.end) }
        var typedTags = inside?.run.tags ?? []
        if inside == nil, p == cut, typed.first.map({ $0.isLetter || $0.isNumber }) == true, let left = spans.last(where: { $0.end == p && $0.start < p }) {
            typedTags = left.run.tags.filter { $0.name != "a" && $0.name != "code" }
        }
        var out: [DPInlineRun] = []
        func push(_ t: String, _ tags: [DPInlineTag]) {
            guard !t.isEmpty else { return }
            if let last = out.indices.last, out[last].tags == tags { out[last].text += t } else { out.append(DPInlineRun(text: t, tags: tags)) }
        }
        for sp in spans where sp.start < p {
            let chars = Array(sp.run.text)
            push(String(chars[0..<(min(sp.end, p) - sp.start)]), sp.run.tags)
        }
        push(typed, typedTags)
        for sp in spans where sp.end > cut {
            let chars = Array(sp.run.text)
            push(String(chars[(max(sp.start, cut) - sp.start)...]), sp.run.tags)
        }
        return out
    }
}

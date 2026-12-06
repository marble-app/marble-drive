import Foundation

/// A Marble op: the only way anything changes, on the web or here. The JSON is
/// exactly what `window.marble.op` takes, so a phone and a page file the same
/// bytes for the same gesture.
enum DPOp: Equatable {
    case setText(id: String, text: String)
    case setAttr(id: String, name: String, value: String?)
    case insert(parentID: String, beforeID: String?, html: String)
    case move(id: String, parentID: String, beforeID: String?)
    case remove(id: String)

    var json: [String: Any] {
        switch self {
        case let .setText(id, text): return ["type": "setText", "id": id, "text": text]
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
        return "<\(e.tag)\(attrs)>\(escapeText(e.text))\(e.children.map(write).joined())</\(e.tag)>"
    }

    private static let void: Set<String> = ["img", "br", "hr", "input", "meta", "link"]

    /// Parse a fragment into elements. Text directly inside an element is
    /// kept as its `text`; that is all a field element holds.
    static func parse(_ html: String) -> [DPElement] {
        let s = Array(html.unicodeScalars)
        var i = 0
        var stack: [DPElement] = [DPElement(tag: "#root")]

        func closeTop() {
            let done = stack.removeLast()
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
                        while stack.count > at { closeTop() }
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
                }
            } else {
                var j = i
                var t = ""
                while j < s.count, s[j] != "<" { t.unicodeScalars.append(s[j]); j += 1 }
                stack[stack.count - 1].text += unescape(t)
                i = j
            }
        }
        while stack.count > 1 { closeTop() }
        return stack[0].children
    }
}

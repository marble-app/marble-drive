import Foundation
import UIKit

/// A reader document from the drive (`Reading/Books/<Title>.mrbl`), read as a
/// book: its chapters, their blocks, and the reading state the file keeps on
/// its body (where you are, the page's type and colour).
final class Book {
    enum Kind: Equatable {
        case kicker, title, role, para, h3, h4, rule, quote, figure, caption, footnote
        case verse, item(String, sub: Bool), drawing(face: Bool), cover, coverNote
    }

    struct Block {
        let kind: Kind
        /// The element whose inner HTML holds the words (and gets the highlights).
        let node: HNode
        /// For a quote line: the quote it sits in (`lines`, `code`).
        var quoteClass: String = ""
        /// The block before it was not a paragraph, so this one starts flush.
        var flush = false
        var id: String? { node.id }
    }

    struct Chapter {
        let id: String
        let classes: Set<String>
        var kicker: String?
        var title: String
        var blocks: [Block]
        var words: Int
        /// What the contents list calls it.
        var name: String { [kicker, title].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ") }
        var isLetter: Bool { classes.contains("letter") }
    }

    let source: String
    let bytes: [UInt8]
    let root: HNode
    let body: HNode
    var chapters: [Chapter] = []
    var title: String = ""
    var author: String = ""
    /// Ink for line drawings, as the book's own style sets it per section class.
    var pens: [(classes: Set<String>, light: UIColor, dark: UIColor)] = []
    /// Every element id, to the chapter and block it lies in.
    private(set) var place: [String: (chapter: Int, block: Int)] = [:]

    var bodyId: String { body.id ?? "rd" }
    var at: String? { body.attrs["data-at"] }
    func setting(_ name: String) -> String? { body.attrs["data-\(name)"] }

    init?(source: String) {
        self.source = source
        let parser = HTMLParser(source)
        bytes = parser.bytes
        root = parser.parse()
        guard let body = root.first({ $0.tag == "body" }),
              let book = body.first({ $0.tag == "article" && $0.hasClass("book") }) else { return nil }
        self.body = body
        title = root.first({ $0.tag == "title" })?.plainText ?? ""
        if let by = body.first({ $0.hasClass("where-book") })?.plainText, let dot = by.range(of: " · ") {
            author = String(by[dot.upperBound...])
        }
        readPens()
        for section in book.children where section.tag == "section" && section.hasClass("ch") {
            chapters.append(readChapter(section))
        }
        guard !chapters.isEmpty else { return nil }
        for (c, chapter) in chapters.enumerated() {
            place[chapter.id] = (c, 0)
            for (b, block) in chapter.blocks.enumerated() {
                block.node.walk { node in
                    if let id = node.id, self.place[id] == nil { self.place[id] = (c, b) }
                }
            }
        }
    }

    var totalWords: Int { max(1, chapters.reduce(0) { $0 + $1.words }) }
    func wordsBefore(_ chapter: Int) -> Int { chapters.prefix(chapter).reduce(0) { $0 + $1.words } }

    /// Where an id (the file's `data-at`, a highlight) sits; the chapter of an
    /// id that names no block, such as a chapter itself.
    func locate(_ id: String?) -> (chapter: Int, block: Int)? {
        guard let id else { return nil }
        if let found = place[id] { return found }
        return nil
    }

    /// The cover, when the book has a picture for one.
    lazy var cover: UIImage? = {
        guard let img = chapters.first?.blocks.first(where: { $0.kind == .cover })?.node.first({ $0.tag == "img" }) else { return nil }
        return Images.image(img)
    }()

    // MARK: reading

    private func readChapter(_ section: HNode) -> Chapter {
        var blocks: [Block] = []
        var kicker: String?
        var title = section.attrs["data-label"] ?? ""
        var lastWasPara = false
        func add(_ kind: Kind, _ node: HNode, quote: String = "") {
            var block = Block(kind: kind, node: node, quoteClass: quote)
            if kind == .para { block.flush = !lastWasPara }
            blocks.append(block)
            lastWasPara = kind == .para
        }
        for child in section.children where !child.isText {
            switch child.tag {
            case "header":
                for part in child.children where !part.isText {
                    if part.tag == "h2" { add(.title, part); title = part.plainText }
                    else if part.hasClass("ch-k") { add(.kicker, part); kicker = part.plainText }
                    else if part.tag == "svg" && part.hasClass("face") { add(.drawing(face: true), part) }
                    else if part.tag == "p" { add(.role, part) }
                }
                lastWasPara = false
            case "p":
                if child.hasClass("fn") { add(.footnote, child) }
                else if child.hasClass("cap") { add(.caption, child) }
                else if child.hasClass("cover-note") { add(.coverNote, child) }
                else if child.hasClass("verse") { add(.verse, child) }
                else if child.hasClass("li") { add(.item(child.attrs["data-n"] ?? "", sub: child.hasClass("sub")), child) }
                else { add(.para, child) }
            case "h3": add(.h3, child)
            case "h4": add(.h4, child)
            case "hr": add(.rule, child)
            case "blockquote":
                let cls = child.hasClass("code") ? "code" : child.hasClass("lines") ? "lines" : ""
                let lines = child.children.filter { $0.tag == "p" }
                if lines.isEmpty { add(.quote, child, quote: cls) } else { for line in lines { add(.quote, line, quote: cls) } }
                lastWasPara = false
            case "figure":
                if child.hasClass("cover-art") { add(.cover, child) }
                else if child.hasClass("sig") { add(.drawing(face: false), child) }
                else {
                    add(.figure, child)
                    if let cap = child.first({ $0.tag == "figcaption" }) { add(.caption, cap) }
                }
                lastWasPara = false
            default:
                break
            }
        }
        if title.isEmpty, section.hasClass("cover") { title = "Cover" }
        let words = blocks.reduce(0) { $0 + $1.node.plainText.split(separator: " ").count }
        return Chapter(id: section.id ?? UUID().uuidString, classes: section.classes, kicker: kicker, title: title, blocks: blocks, words: words)
    }

    /// `.letter { --pen: light-dark(#5790c3, #7fb0dc); }` and the like.
    private func readPens() {
        let css = root.all { $0.tag == "style" }.map { $0.plainText.isEmpty ? "" : $0.children.first?.text ?? "" }.joined(separator: "\n")
        guard let rx = try? NSRegularExpression(pattern: #"((?:\.[\w-]+)+)\s*\{[^}]*--pen:\s*light-dark\(\s*(#[0-9a-fA-F]{3,6})\s*,\s*(#[0-9a-fA-F]{3,6})\s*\)"#) else { return }
        let ns = css as NSString
        for m in rx.matches(in: css, range: NSRange(location: 0, length: ns.length)) {
            let sel = ns.substring(with: m.range(at: 1)).split(separator: ".").map(String.init)
            if let light = UIColor(css: ns.substring(with: m.range(at: 2))), let dark = UIColor(css: ns.substring(with: m.range(at: 3))) {
                pens.append((Set(sel), light, dark))
            }
        }
    }

    func pen(for chapter: Chapter) -> (UIColor, UIColor)? {
        pens.filter { $0.classes.isSubset(of: chapter.classes) }.max { $0.classes.count < $1.classes.count }.map { ($0.light, $0.dark) }
    }

    // MARK: highlights

    struct Highlight: Identifiable {
        let id: String
        let chapter: Int
        let block: Int
        let text: String
    }

    var highlights: [Highlight] {
        var seen: [String: Int] = [:]
        var out: [Highlight] = []
        for (c, chapter) in chapters.enumerated() {
            for (b, block) in chapter.blocks.enumerated() {
                for mark in block.node.all({ $0.tag == "mark" && $0.hasClass("hl") }) {
                    let g = mark.attrs["data-g"] ?? mark.id ?? ""
                    if let i = seen[g] {
                        out[i] = Highlight(id: g, chapter: out[i].chapter, block: out[i].block, text: out[i].text + " " + mark.plainText)
                    } else {
                        seen[g] = out.count
                        out.append(Highlight(id: g, chapter: c, block: b, text: mark.plainText))
                    }
                }
            }
        }
        return out
    }

    /// The source with elements' inner HTML replaced, and attributes of the body set.
    func replacing(inners: [(HNode, String)] = [], body changes: [String: String] = [:]) -> String {
        var edits: [(Range<Int>, [UInt8])] = inners.map { ($0.0.innerStart..<$0.0.innerEnd, Array($0.1.utf8)) }
        if !changes.isEmpty {
            var attrs = body.attrs
            for (k, v) in changes { attrs[k] = v }
            let order = attributeOrder(body)
            var tag = "<body"
            for key in order + attrs.keys.filter({ !order.contains($0) }).sorted() {
                guard let v = attrs[key] else { continue }
                tag += " \(key)=\"\(v.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;"))\""
            }
            tag += ">"
            edits.append((body.start..<body.innerStart, Array(tag.utf8)))
        }
        var out = bytes
        for (range, with) in edits.sorted(by: { $0.0.lowerBound > $1.0.lowerBound }) { out.replaceSubrange(range, with: with) }
        return String(decoding: out, as: UTF8.self)
    }

    private func attributeOrder(_ node: HNode) -> [String] {
        let tag = String(decoding: bytes[node.start..<node.innerStart], as: UTF8.self)
        guard let rx = try? NSRegularExpression(pattern: #"\s([\w:-]+)="#) else { return [] }
        let ns = tag as NSString
        return rx.matches(in: tag, range: NSRange(location: 0, length: ns.length)).map { ns.substring(with: $0.range(at: 1)).lowercased() }
    }

    func inner(_ node: HNode) -> String { String(decoding: bytes[node.innerStart..<node.innerEnd], as: UTF8.self) }
}

/// Pictures inside a document: data URIs, and the drive's blobs.
enum Images {
    /// Blob pictures the app has fetched, by hash.
    nonisolated(unsafe) static var blobs: [String: UIImage] = [:]
    nonisolated(unsafe) static var cache = NSCache<NSString, UIImage>()

    static func image(_ img: HNode) -> UIImage? {
        if let sha = img.attrs["data-marble-blob"], let found = blobs[sha] { return found }
        guard let src = img.attrs["src"] else { return nil }
        return image(dataURI: src)
    }

    static func image(dataURI src: String) -> UIImage? {
        guard src.hasPrefix("data:"), let comma = src.firstIndex(of: ",") else { return nil }
        let key = "\(src.count):\(src.suffix(64))" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        let head = src[..<comma]
        let payload = String(src[src.index(after: comma)...])
        let data = head.contains(";base64") ? Data(base64Encoded: payload, options: .ignoreUnknownCharacters) : payload.removingPercentEncoding?.data(using: .utf8)
        guard let data, let image = UIImage(data: data) else { return nil }
        cache.setObject(image, forKey: key)
        return image
    }
}

extension UIColor {
    convenience init?(css: String?) {
        guard var s = css?.trimmingCharacters(in: .whitespaces), s.hasPrefix("#") else { return nil }
        s.removeFirst()
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        self.init(hex: v)
    }

    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
    }
}

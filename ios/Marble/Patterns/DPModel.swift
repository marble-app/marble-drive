import Foundation
import Observation

// The DPML 2 tree as the phone holds it. tree.mjs reads a document into JSON
// (`readTree`); this decodes that JSON into nodes the views observe, so an op
// that changes one record redraws that record and nothing else. Nothing here
// is guessed from a rendering: every kind, field and value is declared in the
// file.

// MARK: what crosses the bridge

struct DPTreeJSON: Decodable {
    let dpml: String
    let title: String
    let root: DPRawNode
    /// The page's base URL (document.baseURI), which the reader adds: what a
    /// picture's src resolves against, as the page's own images do.
    var base: String? = nil
    /// 2.3: every element id on the page, so a tip or contents list can point at it.
    var ids: [String]? = nil
    /// 2.3: the page body's data-marble-id, which a live page's reader sends:
    /// who the person is (`me`) is a look on <body>, not on a region.
    var body: String? = nil
}

struct DPRawNode: Decodable {
    let k: String
    let id: String?
    let a: [String: String]?
    let c: [DPRawNode]?
    // a collection
    let fields: [DPRawField]?
    let items: [DPRawItem]?
    // words
    let tag: String?
    let text: String?
    let runs: [DPRawRun]?
    let src: String?
    let alt: String?
    let href: String?
    let label: String?
    /// Words with bold, italics, links or code: their inner markup (the reader adds it).
    var html: String? = nil
    /// 2.3: a dp-sheet's cells; a dp-picture's SVG (a collection's, or one standing alone).
    var cells: [DPRawCell]? = nil
    var picture: DPRawPicture? = nil
    var svg: DPRawSVG? = nil
    // a form's field (k "field") carries the field's own keys
    let name: String?
    let type: String?
    let role: String?
    let options: [DPRawOption]?
}

struct DPRawField: Decodable {
    let id: String?
    let name: String?
    let type: String?
    let label: String?
    let role: String?
    let a: [String: String]?
    let options: [DPRawOption]?
    /// A records field's own fields: the shape of every record's nested collection.
    let fields: [DPRawField]?
    /// 2.3: the picture every nested record is drawn with.
    var picture: DPRawPicture? = nil
}

/// 2.3: a dp-sheet's cell: words, or a calc over cells and ranges.
struct DPRawCell: Decodable {
    let id: String?
    let at: String
    let text: String
    let calc: String?
}

/// 2.3: a dp-picture, and the SVG it holds, filled in per record.
struct DPRawPicture: Decodable {
    let id: String?
    let a: [String: String]?
    let svg: DPRawSVG?
}

final class DPRawSVG: Decodable {
    let tag: String
    let a: [String: String]
    let c: [DPRawSVG]?
    let text: String?
}

/// 2.3: a file, audio or video field's element.
struct DPRawMedia: Decodable {
    let id: String?
    let tag: String
    let src: String
    let text: String
}

struct DPRawOption: Decodable {
    let id: String?
    let value: String
    let label: String
    /// The most records this option may hold (a board column's limit).
    let limit: Double?
    /// The options a record may move to from this one.
    let to: [String]?
    /// 2.3: offered only while this holds on the record (or form).
    var when: String? = nil
}

/// A record's nested collection, as the file holds it: its own element's
/// attributes and its records, with no fields of its own.
struct DPRawNested: Decodable {
    let id: String?
    let a: [String: String]?
    let items: [DPRawItem]
}

struct DPRawText: Decodable {
    let id: String?
    let text: String
    let tag: String?
    /// tree.mjs marks a field element holding b, i, a or code; the reader adds its markup.
    var rich: Bool? = nil
    var html: String? = nil
}

struct DPRawImage: Decodable {
    let id: String?
    let src: String?
    let alt: String?
}

struct DPRawItem: Decodable {
    let id: String?
    let a: [String: String]
    let t: [String: DPRawText]
    let img: [String: DPRawImage]?
    let key: String?
    let sub: [String: DPRawNested]?
    var media: [String: DPRawMedia]? = nil
}

struct DPRawRun: Decodable {
    struct Value: Decodable { let id: String?; let a: [String: String] }
    let text: String?
    let value: Value?
}

// MARK: what the views observe

struct DPOption: Identifiable, Equatable {
    let id: String
    let value: String
    let label: String
    var limit: Int? = nil
    var to: [String]? = nil
    /// 2.3: offered only while this holds.
    var when: String? = nil
}

/// 2.3: an SVG node of a dp-picture, its attributes and words holding
/// `{expression}` holes worked out per record.
struct DPSVGNode: Equatable {
    var tag: String
    var attrs: [String: String]
    var children: [DPSVGNode]
    var text: String?

    init(_ r: DPRawSVG) {
        tag = r.tag
        attrs = r.a
        children = (r.c ?? []).map(DPSVGNode.init)
        text = r.text
    }
}

struct DPPictureTemplate: Equatable {
    let id: String
    let attrs: [String: String]
    let svg: DPSVGNode?
}

/// 2.3: a sheet's cell.
struct DPCell: Equatable, Identifiable {
    var id: String
    var at: String
    var text: String
    var calc: String?
}

/// 2.3: a file, audio or video field's element.
struct DPMedia: Equatable {
    var id: String
    var tag: String
    var src: String
    var text: String
}

struct DPField: Identifiable, Equatable {
    let id: String
    let name: String
    let type: String
    let label: String
    let role: String?
    let attrs: [String: String]
    let options: [DPOption]
    /// A records field's own fields.
    var fields: [DPField] = []
    /// 2.3: a records field's picture, for each nested record.
    var picture: DPPictureTemplate? = nil

    /// Words in a child element: text, long text and (2.3) code, as vocab.mjs's WORD_TYPES.
    var isWords: Bool { type == "text" || type == "long-text" || type == "code" }
    /// 2.3: a file, a sound or a film: a child element pointing at it.
    var isMedia: Bool { type == "file" || type == "audio" || type == "video" }
    /// Kept as an attribute on the record (not words, a picture, media or records).
    var isScalar: Bool { !isWords && !isMedia && type != "image" && type != "records" && type != "referrers" }
    /// Worked out from the record, never stored, never edited.
    var isCalc: Bool { attrs["calc"] != nil }
    /// Worked out from the records that refer to this one; never written.
    var isReferrers: Bool { type == "referrers" }
    /// A toggle at most one record in its collection has on.
    var isOne: Bool { type == "toggle" && attrs["one"] != nil }
    var isRequired: Bool { attrs["required"] != nil }
    /// The values of a tags or refs field, in order.
    static func list(_ s: String?) -> [String] { (s ?? "").split(whereSeparator: { $0.isWhitespace }).map(String.init) }
    var isTitle: Bool { role == "title" || (role == nil && name == "title") }
    func option(_ value: String?) -> DPOption? { options.first { $0.value == value } }
    /// The same field read as another type.
    func withType(_ t: String) -> DPField { DPField(id: id, name: name, type: t, label: label, role: role, attrs: attrs, options: options) }
}

struct DPText: Equatable {
    var id: String
    var text: String
    var tag: String
    /// Its inner markup, when it holds bold, italics, links or code.
    var html: String? = nil
    /// The file says it holds markup, whether or not the markup came with it.
    var rich = false

    /// Its words as runs, with their markup.
    var runs: [DPInlineRun] { html.map(DPInline.runs) ?? [DPInlineRun(text: text)] }
}

struct DPImage: Equatable {
    var id: String
    var src: String
    var alt: String
}

/// A run of a line of words: words, or a value derived in place.
struct DPRun: Identifiable {
    let id: Int
    let text: String?
    let valueID: String?
    let valueAttrs: [String: String]?
}

/// One record. Scalar fields are attributes; words are field elements, each
/// with its own id, so typing in a title files setText on that element.
@Observable
final class DPItem: Identifiable {
    let id: String
    var attrs: [String: String]
    var texts: [String: DPText]
    var images: [String: DPImage]
    /// The order its field elements sit in, so the record serializes as it was.
    var order: [String]
    /// Its name for references, unique in its collection.
    var key: String?
    /// Its nested collections, one per records field, by field name.
    var sub: [String: DPNode] = [:]
    /// 2.3: its file, audio and video elements, by field name.
    var media: [String: DPMedia] = [:]
    /// 2.3: a derived group's records (`records` in an expression).
    @ObservationIgnored var groupRecords: (fields: [DPField], items: [DPItem])?
    /// 2.3: worked out from the page (a derived collection's), never edited.
    var isDerived = false

    init(id: String, attrs: [String: String] = [:], texts: [String: DPText] = [:], images: [String: DPImage] = [:], order: [String] = [], key: String? = nil) {
        self.id = id
        self.attrs = attrs
        self.texts = texts
        self.images = images
        self.order = order.isEmpty ? Array(texts.keys).sorted() + Array(images.keys).sorted() : order
        self.key = key
    }

    /// What a reference to this record holds: its key, else its id.
    var refKey: String { key ?? id }

    func words(_ field: String) -> String { texts[field]?.text ?? "" }
    /// A field's words with their markup, when they hold any.
    func markup(_ field: String) -> String? { texts[field]?.html }
    func has(_ field: String) -> Bool { attrs[field] != nil }
}

@Observable
final class DPNode: Identifiable {
    let id: String
    let kind: String
    var attrs: [String: String]
    var children: [DPNode]
    var tag: String?
    var text: String?
    var runs: [DPRun]
    var src: String?
    var alt: String?
    var href: String?
    var label: String?
    /// A block's inner markup, when its words hold bold, italics, links or code.
    var html: String?
    /// A collection's schema and records.
    var fields: [DPField]
    var items: [DPItem]
    /// 2.3: a dp-sheet's cells; a collection's dp-picture (or a picture's own);
    /// a dp-suggest's options.
    var cells: [DPCell] = []
    var picture: DPPictureTemplate?
    var options: [DPOption] = []
    /// A form's field (kind "field"): its definition; its value is attrs["value"].
    var field: DPField?
    @ObservationIgnored weak var parent: DPNode?
    /// A nested collection: the records field it holds, the record that holds
    /// it, whether its element is in the file yet, and that element's own
    /// attributes (the rest come from the field).
    var nestedField: String?
    @ObservationIgnored weak var ownerItem: DPItem?
    var inFile = true
    var fileAttrs: [String: String] = [:]

    init(id: String, kind: String, attrs: [String: String] = [:]) {
        self.id = id
        self.kind = kind
        self.attrs = attrs
        self.children = []
        self.runs = []
        self.fields = []
        self.items = []
    }

    func attr(_ name: String) -> String? { attrs[name] }
    /// A collection's actions (dp-action children).
    var actions: [DPNode] { children.filter { $0.kind == "action" } }
    func field(named name: String) -> DPField? { fields.first { $0.name == name } }
    var titleField: DPField? { fields.first { $0.isTitle } ?? fields.first { $0.isWords } }
    /// The names in a space-separated attribute (`show`, `fields`).
    func names(_ attr: String) -> [String] {
        (attrs[attr] ?? "").split(whereSeparator: { $0.isWhitespace }).map(String.init)
    }
}

// MARK: decoding

enum DPDecode {
    private static var anon = 0

    static func id(_ raw: String?) -> String {
        if let raw, !raw.isEmpty { return raw }
        return fresh()
    }

    /// An id shaped like Marble's, for a part not yet in the file.
    static func fresh() -> String {
        anon += 1
        let chars = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        return "n" + String((0..<7).map { _ in chars.randomElement()! })
    }

    /// Inner markup kept only when it holds an inline element and gives the
    /// same words the tree read, written the way DPInline writes it.
    static func markup(_ html: String, words: String?) -> String? {
        let runs = DPInline.runs(html)
        guard DPInline.hasMarkup(runs) else { return nil }
        if let words, DPInline.plain(runs) != words { return nil }
        return DPInline.html(runs)
    }

    static func field(_ f: DPRawField) -> DPField {
        let name = f.name ?? ""
        var out = DPField(id: id(f.id), name: name, type: f.type ?? "text", label: f.label ?? name, role: f.role,
                          attrs: f.a ?? [:], options: (f.options ?? []).map { DPOption(id: id($0.id), value: $0.value, label: $0.label, limit: $0.limit.map { Int($0) }, to: $0.to, when: $0.when) })
        out.fields = (f.fields ?? []).map(field)
        out.picture = f.picture.map(picture)
        return out
    }

    /// A records field's view attributes, which every record's nested collection takes.
    static func nestedAttrs(_ f: DPField, file: [String: String]) -> [String: String] {
        var a = f.attrs
        for k in ["name", "type", "label", "role", "calc", "required", "one"] { a.removeValue(forKey: k) }
        for (k, v) in file where k != "field" && k != "data-marble-id" { a[k] = v }
        a["field"] = f.name
        return a
    }

    static func picture(_ p: DPRawPicture) -> DPPictureTemplate {
        var a = p.a ?? [:]
        a.removeValue(forKey: "data-marble-id")
        return DPPictureTemplate(id: id(p.id), attrs: a, svg: p.svg.map(DPSVGNode.init))
    }

    static func item(_ r: DPRawItem, fields: [DPField] = []) -> DPItem {
        var texts: [String: DPText] = [:]
        for (k, t) in r.t {
            texts[k] = DPText(id: id(t.id), text: t.text, tag: t.tag ?? "span", html: t.html.flatMap { markup($0, words: t.text) }, rich: t.rich == true || t.html != nil)
        }
        var images: [String: DPImage] = [:]
        for (k, i) in r.img ?? [:] { images[k] = DPImage(id: id(i.id), src: i.src ?? "", alt: i.alt ?? "") }
        var attrs = r.a
        attrs.removeValue(forKey: "data-marble-id")
        let it = DPItem(id: id(r.id), attrs: attrs, texts: texts, images: images, key: r.key)
        for (k, m) in r.media ?? [:] { it.media[k] = DPMedia(id: id(m.id), tag: m.tag, src: m.src, text: m.text) }
        for f in fields where f.type == "records" {
            let raw = r.sub?[f.name]
            let n = DPNode(id: id(raw?.id), kind: "collection", attrs: nestedAttrs(f, file: raw?.a ?? [:]))
            n.fields = f.fields
            n.items = (raw?.items ?? []).map { item($0, fields: f.fields) }
            n.nestedField = f.name
            n.ownerItem = it
            n.inFile = raw != nil
            n.fileAttrs = (raw?.a ?? [:]).filter { $0.key != "data-marble-id" }
            if n.fileAttrs["field"] == nil { n.fileAttrs["field"] = f.name }
            it.sub[f.name] = n
        }
        return it
    }

    static func node(_ r: DPRawNode, parent: DPNode?) -> DPNode {
        var attrs = r.a ?? [:]
        attrs.removeValue(forKey: "data-marble-id")
        let n = DPNode(id: id(r.id), kind: r.k, attrs: attrs)
        n.parent = parent
        n.tag = r.tag
        n.text = r.text
        n.src = r.src
        n.alt = r.alt
        n.href = r.href
        n.label = r.label
        n.html = r.html.flatMap { markup($0, words: r.text) }
        n.cells = (r.cells ?? []).map { DPCell(id: id($0.id), at: $0.at, text: $0.text, calc: $0.calc) }
        if let p = r.picture { n.picture = picture(p) }
        else if r.k == "picture" { n.picture = DPPictureTemplate(id: n.id, attrs: attrs, svg: r.svg.map(DPSVGNode.init)) }
        if r.k == "suggest" { n.options = (r.options ?? []).map { DPOption(id: id($0.id), value: $0.value, label: $0.label) } }
        n.runs = (r.runs ?? []).enumerated().map { i, run in
            var va = run.value?.a
            va?.removeValue(forKey: "data-marble-id")
            return DPRun(id: i, text: run.text, valueID: run.value?.id, valueAttrs: va)
        }
        n.fields = (r.fields ?? []).map(field)
        n.items = (r.items ?? []).map { item($0, fields: n.fields) }
        if r.k == "field" {
            n.field = field(DPRawField(id: r.id, name: r.name, type: r.type, label: r.label, role: r.role, a: r.a, options: r.options, fields: nil))
        }
        n.children = (r.c ?? []).map { node($0, parent: n) }
        return n
    }
}

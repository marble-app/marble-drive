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
}

struct DPRawOption: Decodable {
    let id: String?
    let value: String
    let label: String
}

struct DPRawText: Decodable {
    let id: String?
    let text: String
    let tag: String?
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
}

struct DPField: Identifiable, Equatable {
    let id: String
    let name: String
    let type: String
    let label: String
    let role: String?
    let attrs: [String: String]
    let options: [DPOption]

    var isWords: Bool { type == "text" || type == "long-text" }
    var isTitle: Bool { role == "title" || (role == nil && name == "title") }
    func option(_ value: String?) -> DPOption? { options.first { $0.value == value } }
}

struct DPText: Equatable {
    var id: String
    var text: String
    var tag: String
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

    init(id: String, attrs: [String: String] = [:], texts: [String: DPText] = [:], images: [String: DPImage] = [:], order: [String] = []) {
        self.id = id
        self.attrs = attrs
        self.texts = texts
        self.images = images
        self.order = order.isEmpty ? Array(texts.keys).sorted() + Array(images.keys).sorted() : order
    }

    func words(_ field: String) -> String { texts[field]?.text ?? "" }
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
    /// A collection's schema and records.
    var fields: [DPField]
    var items: [DPItem]
    /// A form's field (kind "field"): its definition; its value is attrs["value"].
    var field: DPField?
    @ObservationIgnored weak var parent: DPNode?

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
        anon += 1
        return "dp-anon-\(anon)"
    }

    static func field(_ f: DPRawField) -> DPField {
        let name = f.name ?? ""
        return DPField(id: id(f.id), name: name, type: f.type ?? "text", label: f.label ?? name, role: f.role,
                       attrs: f.a ?? [:], options: (f.options ?? []).map { DPOption(id: id($0.id), value: $0.value, label: $0.label) })
    }

    static func item(_ r: DPRawItem) -> DPItem {
        var texts: [String: DPText] = [:]
        for (k, t) in r.t { texts[k] = DPText(id: id(t.id), text: t.text, tag: t.tag ?? "span") }
        var images: [String: DPImage] = [:]
        for (k, i) in r.img ?? [:] { images[k] = DPImage(id: id(i.id), src: i.src ?? "", alt: i.alt ?? "") }
        var attrs = r.a
        attrs.removeValue(forKey: "data-marble-id")
        return DPItem(id: id(r.id), attrs: attrs, texts: texts, images: images)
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
        n.runs = (r.runs ?? []).enumerated().map { i, run in
            var va = run.value?.a
            va?.removeValue(forKey: "data-marble-id")
            return DPRun(id: i, text: run.text, valueID: run.value?.id, valueAttrs: va)
        }
        n.fields = (r.fields ?? []).map(field)
        n.items = (r.items ?? []).map(item)
        if r.k == "field" {
            n.field = field(DPRawField(id: r.id, name: r.name, type: r.type, label: r.label, role: r.role, a: r.a, options: r.options))
        }
        n.children = (r.c ?? []).map { node($0, parent: n) }
        return n
    }
}

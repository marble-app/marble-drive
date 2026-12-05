import Foundation
import Observation

/// One DPML document on this device: its tree, every gesture as a Marble op,
/// and the way back. A gesture moves the tree here and files the op to the
/// sink in the same step, which is what `marble.apply` and `marble.op` do on
/// the web. An op that arrives from elsewhere goes through `apply` alone.
@Observable
final class DPDocument {
    let title: String
    let root: DPNode
    /// The last op filed, for a screen that shows what a gesture did.
    private(set) var lastFiled: DPOp?
    private(set) var filedCount = 0

    @ObservationIgnored let sink: DPOpSink
    @ObservationIgnored private var nodes: [String: DPNode] = [:]
    /// item id → the collection that holds it
    @ObservationIgnored private var owners: [String: DPNode] = [:]
    /// field element id → (item, field name)
    @ObservationIgnored private var wordOwners: [String: (DPItem, String)] = [:]
    @ObservationIgnored private var byHTMLId: [String: DPNode] = [:]
    @ObservationIgnored private var undoStack: [(redo: [DPOp], undo: [DPOp])] = []
    @ObservationIgnored private var redoStack: [(redo: [DPOp], undo: [DPOp])] = []

    init(tree: DPTreeJSON, sink: DPOpSink = DPLogSink()) {
        title = tree.title
        root = DPDecode.node(tree.root, parent: nil)
        self.sink = sink
        reindex()
    }

    convenience init(json: Data, sink: DPOpSink = DPLogSink()) throws {
        self.init(tree: try JSONDecoder().decode(DPTreeJSON.self, from: json), sink: sink)
    }

    convenience init(json: String, sink: DPOpSink = DPLogSink()) throws {
        try self.init(json: Data(json.utf8), sink: sink)
    }

    // MARK: finding things

    private func reindex() {
        nodes = [:]; owners = [:]; wordOwners = [:]; byHTMLId = [:]
        func walk(_ n: DPNode) {
            nodes[n.id] = n
            if let h = n.attrs["id"] { byHTMLId[h] = n }
            for item in n.items { index(item, in: n) }
            n.children.forEach(walk)
        }
        walk(root)
    }

    private func index(_ item: DPItem, in collection: DPNode) {
        owners[item.id] = collection
        for (name, t) in item.texts { wordOwners[t.id] = (item, name) }
    }

    func node(_ id: String) -> DPNode? { nodes[id] }
    func item(_ id: String) -> DPItem? { owners[id]?.items.first { $0.id == id } }
    func collection(of item: DPItem) -> DPNode? { owners[item.id] }

    /// `#tasks` or `tasks`: the collection a stat or value reads.
    func collection(_ ref: String?) -> DPNode? {
        guard let ref else { return nil }
        let key = ref.hasPrefix("#") ? String(ref.dropFirst()) : ref
        guard let n = byHTMLId[key], n.kind == "collection" else { return nil }
        return n
    }

    func allNodes(_ kind: String) -> [DPNode] {
        var out: [DPNode] = []
        func walk(_ n: DPNode) { if n.kind == kind { out.append(n) }; n.children.forEach(walk) }
        walk(root)
        return out
    }

    // MARK: gestures, each one op or two, recorded for undo

    /// Move the tree, file the ops, and keep the way back.
    func perform(_ ops: [DPOp], look: Bool = false) {
        guard !ops.isEmpty else { return }
        var undo: [DPOp] = []
        for op in ops {
            if let inv = invert(op) { undo.insert(inv, at: 0) }
            apply(op)
        }
        sink.file(ops, look: look)
        lastFiled = ops.last
        filedCount += ops.count
        if !look {
            undoStack.append((ops, undo))
            redoStack.removeAll()
        }
    }

    var canUndo: Bool { !undoStack.isEmpty }

    func undo() {
        guard let step = undoStack.popLast() else { return }
        step.undo.forEach(apply)
        sink.file(step.undo, look: false)
        lastFiled = step.undo.last
        redoStack.append(step)
    }

    func redo() {
        guard let step = redoStack.popLast() else { return }
        step.redo.forEach(apply)
        sink.file(step.redo, look: false)
        lastFiled = step.redo.last
        undoStack.append(step)
    }

    func setAttr(_ id: String, _ name: String, _ value: String?, look: Bool = false) {
        let now = nodes[id]?.attrs[name] ?? item(id)?.attrs[name]
        guard now != value else { return }
        perform([.setAttr(id: id, name: name, value: value)], look: look)
    }

    /// Words typed into a record's field. If the record has no element for
    /// that field yet, the first words insert one.
    func setWords(_ item: DPItem, _ field: DPField, _ text: String) {
        if let t = item.texts[field.name] {
            guard t.text != text else { return }
            perform([.setText(id: t.id, text: text)])
        } else {
            guard !text.isEmpty else { return }
            let tag = field.type == "long-text" ? "p" : (field.isTitle ? "h3" : "span")
            let e = DPElement(tag: tag, attrs: [("field", field.name), ("data-marble-id", newID())], text: text)
            perform([.insert(parentID: item.id, beforeID: nil, html: DPHTML.write(e))])
        }
    }

    func toggle(_ item: DPItem, _ field: String) {
        perform([.setAttr(id: item.id, name: field, value: item.has(field) ? nil : "")])
    }

    /// A new record with the schema's defaults: the first option of each
    /// choice, an empty title to type into. Returns it, so the view can focus it.
    @discardableResult
    func addItem(to collection: DPNode, group: (field: String, value: String)? = nil) -> DPItem? {
        let id = newID()
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", id)])
        for f in collection.fields where f.type == "choice" {
            let v = (group?.field == f.name ? group?.value : nil) ?? f.options.first?.value ?? ""
            e.attrs.append((f.name, v))
        }
        if let title = collection.titleField {
            e.children.append(DPElement(tag: title.type == "long-text" ? "p" : "span", attrs: [("field", title.name), ("data-marble-id", newID())]))
        }
        perform([.insert(parentID: collection.id, beforeID: nil, html: DPHTML.write(e))])
        return item(id)
    }

    func remove(_ item: DPItem) {
        perform([.remove(id: item.id)])
    }

    /// One place up or down among the records it is drawn with.
    func shift(_ item: DPItem, by delta: Int, among: [DPItem]) {
        guard let collection = collection(of: item), let at = among.firstIndex(where: { $0.id == item.id }) else { return }
        let to = at + delta
        guard to >= 0, to < among.count else { return }
        // Before the record now at `to` (moving up), or before the one after it (moving down).
        let anchor: DPItem? = delta < 0 ? among[to] : (to + 1 < among.count ? among[to + 1] : nil)
        let before = anchor.map { $0.id } ?? nextSibling(after: among[to], in: collection)
        perform([.move(id: item.id, parentID: collection.id, beforeID: before)])
    }

    private func nextSibling(after item: DPItem, in collection: DPNode) -> String? {
        guard let i = collection.items.firstIndex(where: { $0.id == item.id }), i + 1 < collection.items.count else { return nil }
        return collection.items[i + 1].id
    }

    /// A board's Move to …: the group field changes, and on a drag the record
    /// also goes to the end of its new column.
    func moveToGroup(_ item: DPItem, field: String, value: String, toEnd: Bool = false) {
        guard item.attrs[field] != value else { return }
        var ops: [DPOp] = [.setAttr(id: item.id, name: field, value: value)]
        if toEnd, let c = collection(of: item) { ops.append(.move(id: item.id, parentID: c.id, beforeID: nil)) }
        perform(ops)
    }

    // MARK: ops, mirrored into the tree

    func apply(_ op: DPOp) {
        switch op {
        case let .setAttr(id, name, value):
            if let n = nodes[id] {
                if let value { n.attrs[name] = value } else { n.attrs.removeValue(forKey: name) }
            } else if let it = item(id) {
                if let value { it.attrs[name] = value } else { it.attrs.removeValue(forKey: name) }
            }
        case let .setText(id, text):
            if let (it, name) = wordOwners[id] {
                it.texts[name]?.text = text
            } else if let n = nodes[id] {
                n.text = text
            }
        case let .insert(parentID, beforeID, html):
            for e in DPHTML.parse(html) { insert(e, parentID: parentID, beforeID: beforeID) }
        case let .move(id, parentID, beforeID):
            guard let it = item(id), let from = owners[id], let to = nodes[parentID], to.kind == "collection" else { return }
            from.items.removeAll { $0.id == id }
            let at = beforeID.flatMap { b in to.items.firstIndex { $0.id == b } } ?? to.items.count
            to.items.insert(it, at: at)
            owners[id] = to
        case let .remove(id):
            if let c = owners[id] {
                if let it = item(id) { for t in it.texts.values { wordOwners.removeValue(forKey: t.id) } }
                c.items.removeAll { $0.id == id }
                owners.removeValue(forKey: id)
            } else if let (it, name) = wordOwners[id] {
                it.texts.removeValue(forKey: name)
                it.order.removeAll { $0 == name }
                wordOwners.removeValue(forKey: id)
            } else if let n = nodes[id], let p = n.parent {
                p.children.removeAll { $0.id == id }
                nodes.removeValue(forKey: id)
            }
        }
    }

    private func insert(_ e: DPElement, parentID: String, beforeID: String?) {
        if e.tag == "dp-item", let c = nodes[parentID], c.kind == "collection" {
            let it = item(from: e)
            let at = beforeID.flatMap { b in c.items.firstIndex { $0.id == b } } ?? c.items.count
            c.items.insert(it, at: at)
            index(it, in: c)
        } else if let it = item(parentID), let name = e.attr("field") {
            // A field element into a record.
            let id = e.attr("data-marble-id") ?? newID()
            if e.tag == "img" {
                it.images[name] = DPImage(id: id, src: e.attr("src") ?? "", alt: e.attr("alt") ?? "")
            } else {
                it.texts[name] = DPText(id: id, text: e.text.trimmingCharacters(in: .whitespacesAndNewlines), tag: e.tag)
                wordOwners[id] = (it, name)
            }
            if !it.order.contains(name) { it.order.append(name) }
        }
    }

    private func item(from e: DPElement) -> DPItem {
        var attrs: [String: String] = [:]
        for (k, v) in e.attrs where k != "data-marble-id" && k != "class" { attrs[k] = v }
        var texts: [String: DPText] = [:]
        var images: [String: DPImage] = [:]
        var order: [String] = []
        func walk(_ x: DPElement) {
            for c in x.children {
                if let name = c.attr("field") {
                    let id = c.attr("data-marble-id") ?? newID()
                    if c.tag == "img" { images[name] = DPImage(id: id, src: c.attr("src") ?? "", alt: c.attr("alt") ?? "") }
                    else { texts[name] = DPText(id: id, text: c.text.trimmingCharacters(in: .whitespacesAndNewlines), tag: c.tag) }
                    order.append(name)
                } else {
                    walk(c)
                }
            }
        }
        walk(e)
        return DPItem(id: e.attr("data-marble-id") ?? newID(), attrs: attrs, texts: texts, images: images, order: order)
    }

    /// The record as the file holds it: what an undone remove puts back.
    func html(of item: DPItem) -> String {
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", item.id)])
        for k in item.attrs.keys.sorted() { e.attrs.append((k, item.attrs[k] ?? "")) }
        let names = item.order + item.texts.keys.filter { !item.order.contains($0) }.sorted() + item.images.keys.filter { !item.order.contains($0) }.sorted()
        for name in names {
            if let t = item.texts[name] {
                e.children.append(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text))
            } else if let i = item.images[name] {
                e.children.append(DPElement(tag: "img", attrs: [("field", name), ("data-marble-id", i.id), ("src", i.src), ("alt", i.alt)]))
            }
        }
        return DPHTML.write(e)
    }

    /// The op that undoes this one, taken against the tree as it stands.
    func invert(_ op: DPOp) -> DPOp? {
        switch op {
        case let .setAttr(id, name, _):
            let before = nodes[id]?.attrs[name] ?? item(id)?.attrs[name]
            return .setAttr(id: id, name: name, value: before)
        case let .setText(id, _):
            if let (it, name) = wordOwners[id] { return .setText(id: id, text: it.words(name)) }
            return .setText(id: id, text: nodes[id]?.text ?? "")
        case let .insert(_, _, html):
            guard let first = DPHTML.parse(html).first, let id = first.attr("data-marble-id") else { return nil }
            return .remove(id: id)
        case let .move(id, _, _):
            guard let c = owners[id] else { return nil }
            return .move(id: id, parentID: c.id, beforeID: nextSibling(after: item(id)!, in: c))
        case let .remove(id):
            if let it = item(id), let c = owners[id] {
                return .insert(parentID: c.id, beforeID: nextSibling(after: it, in: c), html: html(of: it))
            }
            if let (it, name) = wordOwners[id], let t = it.texts[name] {
                return .insert(parentID: it.id, beforeID: nil, html: DPHTML.write(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text)))
            }
            return nil
        }
    }

    /// An id nothing in the document is using, shaped like Marble's.
    func newID() -> String {
        let chars = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        while true {
            let id = String((0..<8).map { _ in chars.randomElement()! })
            if nodes[id] == nil, owners[id] == nil, wordOwners[id] == nil { return id }
        }
    }
}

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
    /// The last agent brief an action asked for (`run`). The app's sink would
    /// start the agent; here it is logged and kept for a picture.
    private(set) var lastRun: String?
    /// Why the last gesture was not filed, in words for the person (a record
    /// that already holds the values `unique` keeps to one record). The view
    /// says it and clears it.
    var refusal: String?
    /// How many gestures have been refused: a field showing a draft puts the
    /// file's value back when this moves.
    private(set) var refusals = 0
    /// What is typed in each collection's search box, by the collection's id.
    /// Where someone is looking, so it is the page's and never filed; `shown`
    /// on a stat or value counts what it leaves.
    var searches: [String: String] = [:]
    /// The row slid open to show its swipe actions ("id>" at the start, "id<"
    /// at the end): page state, one at a time.
    var swiped: String?
    /// What a picture's src resolves against: the page's base, as the page's
    /// own images resolve (the reader sends document.baseURI).
    var base: URL?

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
        base = tree.base.flatMap { URL(string: $0) }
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
        // Nested records: their collection is a node, and their records are
        // owned by it, so every op reaches them the way it reaches the rest.
        for sub in item.sub.values {
            sub.ownerItem = item
            sub.parent = collection
            nodes[sub.id] = sub
            for it in sub.items { index(it, in: sub) }
        }
    }

    private func unindex(_ item: DPItem) {
        owners.removeValue(forKey: item.id)
        for t in item.texts.values { wordOwners.removeValue(forKey: t.id) }
        for sub in item.sub.values {
            nodes.removeValue(forKey: sub.id)
            sub.items.forEach(unindex)
        }
    }

    func node(_ id: String) -> DPNode? { nodes[id] }
    /// An element by its HTML id (`for="#doc"`).
    func element(htmlID: String) -> DPNode? { byHTMLId[htmlID] }
    func item(_ id: String) -> DPItem? { owners[id]?.items.first { $0.id == id } }
    func collection(of item: DPItem) -> DPNode? { owners[item.id] }

    /// `#tasks` or `tasks`: the collection a stat or value reads.
    func collection(_ ref: String?) -> DPNode? {
        guard let ref else { return nil }
        let key = ref.hasPrefix("#") ? String(ref.dropFirst()) : ref
        guard let n = byHTMLId[key], n.kind == "collection" else { return nil }
        return n
    }

    /// The record that holds a nested collection's records, if this is one.
    func owner(of collection: DPNode) -> DPItem? { collection.ownerItem }

    // MARK: expressions

    /// pageOf() in tree.mjs: collections by id, form fields by id, or by name
    /// when no element has that id, in the order the page walks.
    func pageTarget(_ id: String) -> DPXPageTarget? {
        var found: DPXPageTarget?
        var taken: Set<String> = []
        func walk(_ n: DPNode) {
            if n.kind == "collection", n.nestedField == nil, let h = n.attrs["id"] {
                taken.insert(h)
                let open = n.parent?.kind == "overview-detail" ? n.parent?.attrs["open"] : nil
                if h == id, found == nil { found = .collection(DPXCollection.of(fields: n.fields, items: n.items), open: open) }
            }
            if n.kind == "field", let f = n.field {
                let v: String? = f.type == "toggle" ? (n.attrs["value"] != nil ? "" : nil) : n.attrs["value"]
                if let h = n.attrs["id"] { taken.insert(h); if h == id, found == nil { found = .value(v, type: f.type) } }
                if !f.name.isEmpty, !taken.contains(f.name) { taken.insert(f.name); if f.name == id, found == nil { found = .value(v, type: f.type) } }
            }
            n.children.forEach(walk)
        }
        walk(root)
        return found
    }

    /// The page: where a stat's calc or a part's when is worked out.
    var pageScope: DPXScope { DPXScope(rec: nil, page: { [weak self] in self?.pageTarget($0) }) }

    /// A record's scope: its fields, its nested records, its calcs, and its
    /// parent record when it is nested.
    func scope(of item: DPItem) -> DPXScope? {
        guard let c = owners[item.id], let i = c.items.firstIndex(where: { $0.id == item.id }) else { return nil }
        let model = DPXCollection.of(fields: c.fields, items: c.items, nested: c.nestedField != nil)
        let parent = c.ownerItem.flatMap { scope(of: $0) }
        return DPXScope(rec: model.items[i], parent: parent, page: { [weak self] in self?.pageTarget($0) }, calcs: model.calcs)
    }

    /// A form's fields as a record, for a `when` inside the form.
    func scope(ofForm form: DPNode) -> DPXScope {
        var a: [String: String] = [:], types: [String: String] = [:]
        func walk(_ n: DPNode) {
            if n.kind == "field", let f = n.field { types[f.name] = f.type; if let v = n.attrs["value"] { a[f.name] = v } }
            n.children.forEach(walk)
        }
        walk(form)
        return DPXScope(rec: DPXRecord(attrs: a, texts: [:], key: nil, id: nil, types: types, sub: [:]), page: { [weak self] in self?.pageTarget($0) })
    }

    /// The scope a node's `when` reads: its form's fields, or the page.
    func scope(for node: DPNode) -> DPXScope {
        var p: DPNode? = node
        while let x = p { if x.kind == "form" { return scope(ofForm: x) }; p = x.parent }
        return pageScope
    }

    func value(_ src: String, in scope: DPXScope) -> DPXValue { (try? DPExpr.evaluate(src, scope)) ?? .null }
    func holds(_ src: String?, in scope: DPXScope?) -> Bool {
        guard let src, !src.trimmingCharacters(in: .whitespaces).isEmpty else { return true }
        guard let scope else { return false }
        return DPExpr.truthy(value(src, in: scope))
    }
    func holds(_ src: String?, for item: DPItem) -> Bool { holds(src, in: scope(of: item)) }
    /// A node's `when`: shown while it holds.
    func shows(_ node: DPNode) -> Bool { holds(node.attrs["when"], in: scope(for: node)) }
    /// A calc field's value on a record.
    func calcValue(_ item: DPItem, _ field: DPField) -> DPXValue {
        guard let src = field.attrs["calc"], let s = scope(of: item) else { return .null }
        return value(src, in: s)
    }
    /// A record's field as an expression sees it: a calc worked out, else its value.
    func fieldValue(_ item: DPItem, _ field: DPField) -> DPXValue {
        if field.isCalc { return calcValue(item, field) }
        guard let s = scope(of: item) else { return .null }
        return DPExpr.lookup(s, field.name)
    }

    /// A src as the file writes it (a drive path, a URL), resolved against the
    /// page's base.
    func resolve(_ src: String?) -> URL? {
        guard let src = src?.trimmingCharacters(in: .whitespaces), !src.isEmpty else { return nil }
        let u = URL(string: src, relativeTo: base) ?? src.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed).flatMap { URL(string: $0, relativeTo: base) }
        return u?.absoluteURL
    }

    func allNodes(_ kind: String) -> [DPNode] {
        var out: [DPNode] = []
        func walk(_ n: DPNode) { if n.kind == kind { out.append(n) }; n.children.forEach(walk) }
        walk(root)
        return out
    }

    // MARK: gestures, each one op or two, recorded for undo

    /// Move the tree, file the ops, and keep the way back. A gesture that
    /// would leave two records of a collection holding the same values of its
    /// `unique` fields is put back instead, nothing is filed, and `refusal`
    /// says which record already holds them. Returns whether it was filed.
    @discardableResult
    func perform(_ ops: [DPOp], look: Bool = false) -> Bool {
        guard !ops.isEmpty else { return false }
        let before = look ? [:] : uniqueKeys(touched(by: ops))
        var undo: [DPOp] = []
        for op in ops {
            if let inv = invert(op) { undo.insert(inv, at: 0) }
            apply(op)
        }
        if !look, let why = uniqueClash(touched(by: ops), before: before) {
            undo.forEach(apply)
            refusal = why
            refusals += 1
            return false
        }
        sink.file(ops, look: look)
        lastFiled = ops.last
        filedCount += ops.count
        if !look {
            undoStack.append((ops, undo))
            redoStack.removeAll()
        }
        return true
    }

    // MARK: unique

    /// The records ops reach: the records they set, move or insert, and the
    /// records whose words they change.
    private func touched(by ops: [DPOp]) -> [String] {
        var out: [String] = []
        func note(_ id: String?) { if let id, !out.contains(id) { out.append(id) } }
        for op in ops {
            switch op {
            case let .setAttr(id, _, _), let .move(id, _, _): if owners[id] != nil { note(id) }
            case let .setText(id, _), let .setInner(id, _): note(wordOwners[id]?.0.id)
            case let .insert(parent, _, html):
                if owners[parent] != nil { note(parent) }
                func walk(_ es: [DPElement]) {
                    for e in es {
                        if e.tag == "dp-item", let id = e.attr("data-marble-id") { note(id) }
                        if e.tag == "dp-item" || e.tag == "dp-collection" { walk(e.children) }
                    }
                }
                walk(DPHTML.parse(html))
            case .remove: break
            }
        }
        return out
    }

    /// A record's values of a collection's unique fields, as the validator
    /// joins them; nil when it lacks one (such a record is not checked).
    func uniqueKey(_ item: DPItem, _ names: [String]) -> String? {
        var parts: [String] = []
        for n in names {
            if n == "key", let k = item.key { parts.append(k); continue }
            guard let v = item.attrs[n] ?? item.texts[n]?.text else { return nil }
            parts.append(v)
        }
        return parts.joined(separator: "\u{1}")
    }

    private func uniqueKeys(_ ids: [String]) -> [String: String] {
        var out: [String: String] = [:]
        for id in ids {
            guard let it = item(id), let c = owners[id], let u = c.attrs["unique"] else { continue }
            if let k = uniqueKey(it, DPField.list(u)) { out[id] = k }
        }
        return out
    }

    /// The words for a clash, or nil when every record these ops reach still
    /// holds values of its own. A record whose values did not change is not
    /// held to them, so a file that already had a pair is not made worse to edit.
    private func uniqueClash(_ ids: [String], before: [String: String]) -> String? {
        for id in ids {
            guard let it = item(id), let c = owners[id], let u = c.attrs["unique"] else { continue }
            let names = DPField.list(u)
            guard !names.isEmpty, let key = uniqueKey(it, names), before[id] != key else { continue }
            if let other = c.items.first(where: { $0.id != id && uniqueKey($0, names) == key }) {
                return Self.clashWords(other, names: names, in: c, doc: self)
            }
        }
        return nil
    }

    /// "“S-0141” already has box “Box A1, rack 2”, row 1 and column 1."
    static func clashWords(_ other: DPItem, names: [String], in c: DPNode, doc: DPDocument) -> String {
        let title = other.words(c.titleField?.name ?? "title")
        let who = title.isEmpty ? "Another record" : "“\(title)”"
        let pairs = names.map { n -> String in
            let f = c.field(named: n)
            let raw = n == "key" ? (other.key ?? "") : (other.attrs[n] ?? other.words(n))
            let shown = f.map { doc.display($0, raw) } ?? raw
            let value = Double(shown) != nil ? shown : "“\(shown)”"
            return "\((f?.label ?? n).lowercased()) \(value)"
        }
        let list = pairs.count > 1 ? pairs.dropLast().joined(separator: ", ") + " and " + pairs.last! : (pairs.first ?? "")
        return "\(who) already has \(list)."
    }

    /// A field's value in words: a choice's label, a reference's title, a date as the web writes it.
    func display(_ f: DPField, _ raw: String) -> String {
        switch f.type {
        case "choice": return f.option(raw)?.label ?? raw
        case "ref":
            guard let t = collection(f.attrs["of"]), let r = t.items.first(where: { $0.refKey == raw || $0.id == raw }) else { return raw }
            let w = r.words(t.titleField?.name ?? "title")
            return w.isEmpty ? raw : w
        case "date": return DPDerive.shortDate(raw)
        case "toggle": return f.label
        default: return raw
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
    /// that field yet, the first words insert one. Words that held bold,
    /// italics, links or code file setInner with the markup of what was not
    /// edited kept; once none is left, setText.
    func setWords(_ item: DPItem, _ field: DPField, _ text: String) {
        if let t = item.texts[field.name] {
            guard t.text != text else { return }
            perform([Self.wordsOp(id: t.id, html: t.html, to: text)])
        } else {
            guard !text.isEmpty else { return }
            let tag = field.type == "long-text" ? "p" : (field.isTitle ? "h3" : "span")
            let e = DPElement(tag: tag, attrs: [("field", field.name), ("data-marble-id", newID())], text: text)
            perform([.insert(parentID: item.id, beforeID: nil, html: DPHTML.write(e))])
        }
    }

    /// Words typed into a block of a writing surface, kept as setWords keeps them.
    func setBlockWords(_ block: DPNode, _ text: String) {
        guard (block.text ?? "") != text else { return }
        perform([Self.wordsOp(id: block.id, html: block.html, to: text)])
    }

    /// The op for new words in an element: setInner when the element's markup
    /// survives the edit, else setText.
    static func wordsOp(id: String, html: String?, to text: String) -> DPOp {
        guard let html else { return .setText(id: id, text: text) }
        let runs = DPInline.edit(DPInline.runs(html), to: text)
        return DPInline.hasMarkup(runs) ? .setInner(id: id, html: DPInline.html(runs)) : .setText(id: id, text: text)
    }

    func toggle(_ item: DPItem, _ field: String) {
        guard let c = owners[item.id] else { perform([.setAttr(id: item.id, name: field, value: item.has(field) ? nil : "")]); return }
        setToggle(item, field, on: !item.has(field), in: c)
    }

    /// A toggle on or off. Turning on a `one` toggle turns off the record that
    /// had it, in the same step, so one undo puts both back.
    func setToggle(_ item: DPItem, _ field: String, on: Bool, in collection: DPNode? = nil) {
        guard item.has(field) != on else { return }
        var ops: [DPOp] = [.setAttr(id: item.id, name: field, value: on ? "" : nil)]
        if on, let c = collection ?? owners[item.id], c.field(named: field)?.isOne == true {
            for other in c.items where other.id != item.id && other.has(field) { ops.append(.setAttr(id: other.id, name: field, value: nil)) }
        }
        perform(ops)
    }

    /// A tags or refs field: add or remove one value; the whole list is filed.
    func setListValue(_ item: DPItem, _ field: String, _ value: String, on: Bool) {
        var list = DPField.list(item.attrs[field])
        if on { if !list.contains(value) { list.append(value) } } else { list.removeAll { $0 == value } }
        setAttr(item.id, field, list.isEmpty ? nil : list.joined(separator: " "))
    }

    /// A dates field (a habit's days): tick or untick one day; newest first.
    func toggleDate(_ item: DPItem, _ field: String, _ iso: String) {
        var days = DPField.list(item.attrs[field])
        if let i = days.firstIndex(of: iso) { days.remove(at: i) } else { days.append(iso) }
        days.sort(by: >)
        setAttr(item.id, field, days.isEmpty ? nil : days.joined(separator: " "))
    }

    // MARK: actions

    /// The words `today` and `now` in an action's set, as the file writes them.
    static func nowValue(_ w: String) -> String {
        if w == "today" { return DPExpr.isoOf(DPExpr.todayDay()) }
        if w == "now" {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.dateFormat = "yyyy-MM-dd'T'HH:mm"
            return f.string(from: Date())
        }
        return w
    }

    /// `set` terms, split on spaces outside parentheses: `due=(today + 3) done`.
    static func setTerms(_ set: String) -> [String] {
        var out: [String] = [], cur = "", depth = 0
        for ch in set {
            if ch == "(" { depth += 1 } else if ch == ")" { depth = max(depth - 1, 0) }
            if ch.isWhitespace && depth == 0 { if !cur.isEmpty { out.append(cur); cur = "" } } else { cur.append(ch) }
        }
        if !cur.isEmpty { out.append(cur) }
        return out
    }

    /// A value as the file writes it: a date by its ISO, a number plainly.
    static func fileValue(_ v: DPXValue) -> String? {
        switch v {
        case .null: return nil
        case .bool(let b): return b ? "" : nil
        default: return DPExpr.display(v)
        }
    }

    /// The ops an action's `set` makes on one record. A value in parentheses
    /// is an expression on the record: `due=(today + 3)`, `stock=(stock + 10)`.
    func setOps(_ set: String, on item: DPItem) -> [DPOp] {
        var ops: [DPOp] = []
        for term in Self.setTerms(set) {
            if term.hasPrefix("!") { ops.append(.setAttr(id: item.id, name: String(term.dropFirst()), value: nil)); continue }
            let kv = term.split(separator: "=", maxSplits: 1).map(String.init)
            guard kv.count > 1 else { ops.append(.setAttr(id: item.id, name: kv[0], value: "")); continue }
            if kv[1].hasPrefix("("), kv[1].hasSuffix(")"), let sc = scope(of: item) {
                ops.append(.setAttr(id: item.id, name: kv[0], value: Self.fileValue(value(String(kv[1].dropFirst().dropLast()), in: sc))))
            } else {
                ops.append(.setAttr(id: item.id, name: kv[0], value: Self.nowValue(kv[1])))
            }
        }
        return ops.filter { op in
            if case let .setAttr(id, name, value) = op { return item.id == id && item.attrs[name] != value }
            return true
        }
    }

    /// Run an action: on one record (`for="item"`), or on every record of its
    /// collection its `where` holds for. One gesture, one undo step.
    func run(_ action: DPNode, on item: DPItem? = nil) {
        if let brief = action.attrs["data-marble-run"] ?? action.attrs["run"] {
            lastRun = brief
            print("dpml run \(brief)")
        }
        let collection: DPNode? = item.flatMap { owners[$0.id] } ?? (action.parent?.kind == "collection" ? action.parent : collection(action.attrs["of"]))
        let targets: [DPItem]
        if let item { targets = [item] }
        else if let c = collection, action.attrs["set"] != nil || action.attrs["remove"] != nil { targets = c.items.filter { holds(action.attrs["where"], for: $0) } }
        else { targets = [] }
        var ops: [DPOp] = []
        for it in targets {
            if action.attrs["remove"] != nil { ops.append(.remove(id: it.id)) }
            else if let set = action.attrs["set"] { ops += setOps(set, on: it) }
        }
        if !ops.isEmpty { perform(ops) }
    }

    /// The collection a dp-view draws. `of="#col.field"` flattens a records
    /// field's nested records across every record of the collection; the
    /// records are the same objects, so every op reaches them where they live.
    func lens(_ view: DPNode) -> DPNode? {
        let of = view.attrs["of"] ?? ""
        let parts = of.split(separator: ".", maxSplits: 1).map(String.init)
        guard let c = collection(parts.first) else { return nil }
        guard parts.count > 1, let f = c.field(named: parts[1]), f.type == "records" else { return c }
        let flat = DPNode(id: view.id + "-flat", kind: "collection")
        flat.fields = f.fields
        flat.items = c.items.flatMap { $0.sub[f.name]?.items ?? [] }
        flat.parent = view
        return flat
    }

    /// The records a collection shows now: its `where`, the person's filter
    /// and what is typed in its search box (`shown` on a stat counts only these).
    func visible(_ c: DPNode) -> [DPItem] {
        c.items.filter { passes($0, in: c) }
    }

    /// Whether a collection shows a record now: its where (a lens's, when a
    /// lens draws it), the person's filter (but the term on `ignoring`, for a
    /// chart that keeps every bar), and the words in its search box.
    func passes(_ it: DPItem, in c: DPNode, attrs: [String: String]? = nil, search: String? = nil, ignoring: String? = nil) -> Bool {
        let a = attrs ?? c.attrs
        if let w = a["where"], !holds(w, for: it) { return false }
        // The search is the collection's own box, in the fields it names, for
        // a lens drawing its records too.
        return Self.passesFilter(it, in: c, ignoring: ignoring) && Self.matchesSearch(it, in: c, attrs: c.attrs, search: search ?? searches[c.id] ?? "")
    }

    /// The filter a person chose: `filtered="region=west"`, a look on the collection.
    static func filterTerms(_ c: DPNode) -> [(String, String)] {
        DPField.list(c.attrs["filtered"]).compactMap { t in
            let kv = t.split(separator: "=", maxSplits: 1).map(String.init)
            return kv.count == 2 ? (kv[0], kv[1]) : nil
        }
    }

    /// The web kit's rule: tags and refs hold the value among theirs, a toggle
    /// is on or off, anything else is the value.
    static func passesFilter(_ it: DPItem, in c: DPNode, ignoring: String? = nil) -> Bool {
        for (f, v) in filterTerms(c) where f != ignoring {
            switch c.field(named: f)?.type {
            case "tags", "refs": if !DPField.list(it.attrs[f]).contains(v) { return false }
            case "toggle": if (it.has(f) ? "on" : "off") != v { return false }
            default: if (it.attrs[f] ?? it.words(f)) != v { return false }
            }
        }
        return true
    }

    /// The search box's words, in the fields `search` names (every word field
    /// when it names none), as the web kit looks: case aside, anywhere in them.
    static func matchesSearch(_ it: DPItem, in c: DPNode, attrs: [String: String], search: String) -> Bool {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return true }
        let named = DPField.list(attrs["search"]).compactMap { c.field(named: $0) }
        let fields = named.isEmpty ? c.fields.filter { $0.isWords } : named
        let hay = fields.map { $0.isWords ? it.words($0.name) : (it.attrs[$0.name] ?? "") }.joined(separator: " ").lowercased()
        return hay.contains(q)
    }

    /// Choose one value of a field as the filter, or none; filed as a look.
    func setFilter(_ c: DPNode, _ field: String, _ value: String?) {
        var terms = Self.filterTerms(c).filter { $0.0 != field }.map { "\($0.0)=\($0.1)" }
        if let value, !value.isEmpty { terms.append("\(field)=\(value)") }
        setAttr(c.id, "filtered", terms.isEmpty ? nil : terms.joined(separator: " "), look: true)
    }

    /// A chart's bar pressed: filter by its value, or, pressed again, clear it.
    func toggleFilter(_ c: DPNode, _ field: String, _ value: String) {
        let now = Self.filterTerms(c).first { $0.0 == field }?.1
        setFilter(c, field, now == value ? nil : value)
    }

    /// The value a chart's bar filters by: the one value of its x field all
    /// its records hold, as the file writes it. A bar of a month that holds
    /// several dates, or a value with a space in it (`filtered` is words split
    /// on spaces, on the web too), has none, and is not pressable.
    static func filterValue(of items: [DPItem], field: DPField) -> String? {
        var one: String?
        for it in items {
            guard let v = field.isWords ? it.texts[field.name]?.text : it.attrs[field.name] else { return nil }
            if one == nil { one = v } else if one != v { return nil }
        }
        guard let v = one, !v.isEmpty, !v.contains(where: { $0.isWhitespace }), field.type != "toggle" else { return nil }
        return v
    }

    /// What a collection's `where` asks of a record, as `field = value` pairs
    /// worked out on the page: a new record takes them, so it lands where it is shown.
    func whereDefaults(_ c: DPNode) -> [(String, String)] {
        guard let w = c.attrs["where"], let ast = try? DPExpr.parse(w) else { return [] }
        var out: [(String, String)] = []
        func walk(_ n: DPXNode) {
            switch n {
            case .and(let l, let r): walk(l); walk(r)
            case .cmp("=", .name(let f), let rhs) where c.field(named: f) != nil:
                if let v = Self.fileValue(DPExpr.value(pageScope, rhs)), !v.isEmpty { out.append((f, v)) }
            default: break
            }
        }
        walk(ast)
        return out
    }

    /// The records that refer to this one through a referrers field's `by`
    /// (a ref that names it, or refs that hold it), and its optional `where`.
    func referrers(_ item: DPItem, _ field: DPField) -> [DPItem] {
        guard let src = collection(field.attrs["of"]), let by = field.attrs["by"] else { return [] }
        let byType = src.field(named: by)?.type
        return src.items.filter { r in
            let hit = byType == "refs" ? DPField.list(r.attrs[by]).contains { $0 == item.refKey || $0 == item.id } : (r.attrs[by] == item.refKey || r.attrs[by] == item.id)
            return hit && holds(field.attrs["where"], for: r)
        }
    }

    /// An action is offered on a record when its `where` holds there.
    func offers(_ action: DPNode, on item: DPItem) -> Bool { holds(action.attrs["where"], for: item) }

    // MARK: keys

    /// A collection other records refer to gives each new record a key.
    func needsKeys(_ collection: DPNode) -> Bool {
        if collection.items.contains(where: { $0.key != nil }) { return true }
        guard let h = collection.attrs["id"] else { return false }
        var refers = false
        func scan(_ fields: [DPField]) { for f in fields { if (f.type == "ref" || f.type == "refs") && f.attrs["of"] == "#\(h)" { refers = true }; scan(f.fields) } }
        for c in allNodes("collection") { scan(c.fields) }
        return refers
    }

    func newKey(in collection: DPNode) -> String {
        let chars = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        while true {
            let k = "r" + String((0..<5).map { _ in chars.randomElement()! })
            if !collection.items.contains(where: { $0.key == k }) { return k }
        }
    }

    /// A new record with the schema's defaults: the first option of each
    /// choice, an empty title to type into. Returns it, so the view can focus it.
    @discardableResult
    func addItem(to collection: DPNode, group: (field: String, value: String)? = nil, attrs extra: [(String, String)] = [], words: String? = nil) -> DPItem? {
        let id = newID()
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", id)])
        if needsKeys(collection) { e.attrs.append(("key", newKey(in: collection))) }
        for f in collection.fields where f.type == "choice" && !f.isCalc {
            let v = (group?.field == f.name ? group?.value : nil) ?? extra.first(where: { $0.0 == f.name })?.1 ?? f.options.first?.value ?? ""
            e.attrs.append((f.name, v))
        }
        if let group, collection.field(named: group.field)?.type != "choice" { e.attrs.append((group.field, group.value)) }
        for (k, v) in extra where !e.attrs.contains(where: { $0.0 == k }) { e.attrs.append((k, v)) }
        for (k, v) in whereDefaults(collection) {
            if let i = e.attrs.firstIndex(where: { $0.0 == k }) { if group?.field != k, !extra.contains(where: { $0.0 == k }) { e.attrs[i].1 = v } }
            else { e.attrs.append((k, v)) }
        }
        if let title = collection.titleField {
            e.children.append(DPElement(tag: title.type == "long-text" ? "p" : "span", attrs: [("field", title.name), ("data-marble-id", newID())], text: words ?? ""))
        }
        // The first record of a nested collection brings the collection's own
        // element into its record with it.
        if collection.nestedField != nil, !collection.inFile, let owner = collection.ownerItem {
            let wrap = DPElement(tag: "dp-collection", attrs: [("data-marble-id", collection.id)] + collection.fileAttrs.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }, children: [e])
            perform([.insert(parentID: owner.id, beforeID: nil, html: DPHTML.write(wrap))])
        } else {
            perform([.insert(parentID: collection.id, beforeID: nil, html: DPHTML.write(e))])
        }
        return item(id)
    }

    // MARK: steps

    /// Next or Back: `current` is kept in the file, not as a look.
    func step(_ steps: DPNode, to step: DPNode) {
        setAttr(steps.id, "current", step.id)
    }

    /// A step's required form fields that hold no value yet.
    func missing(in step: DPNode) -> [DPNode] {
        var out: [DPNode] = []
        func walk(_ n: DPNode) {
            if n.kind == "field", let f = n.field, f.isRequired, f.type != "toggle", (n.attrs["value"] ?? "").trimmingCharacters(in: .whitespaces).isEmpty, shows(n) { out.append(n) }
            n.children.forEach(walk)
        }
        walk(step)
        return out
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
                if name == "key" { it.key = value }
                else if let value { it.attrs[name] = value } else { it.attrs.removeValue(forKey: name) }
            }
        case let .setText(id, text):
            if let (it, name) = wordOwners[id] {
                it.texts[name]?.text = text
                it.texts[name]?.html = nil
            } else if let n = nodes[id] {
                n.text = text
                n.html = nil
            }
        case let .setInner(id, html):
            let runs = DPInline.runs(html)
            let markup = DPInline.hasMarkup(runs) ? DPInline.html(runs) : nil
            if let (it, name) = wordOwners[id] {
                it.texts[name]?.text = DPInline.plain(runs)
                it.texts[name]?.html = markup
                if markup != nil { it.texts[name]?.rich = true }
            } else if let n = nodes[id] {
                n.text = DPInline.plain(runs)
                n.html = markup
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
                if let it = item(id) { unindex(it) }
                c.items.removeAll { $0.id == id }
                owners.removeValue(forKey: id)
            } else if let n = nodes[id], n.nestedField != nil {
                // A nested collection's element leaves its record: the record
                // keeps an empty one, not yet in the file.
                n.items.forEach(unindex)
                n.items = []
                n.inFile = false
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
            let it = item(from: e, fields: c.fields)
            let at = beforeID.flatMap { b in c.items.firstIndex { $0.id == b } } ?? c.items.count
            c.items.insert(it, at: at)
            index(it, in: c)
        } else if e.tag == "dp-collection", let it = item(parentID), let name = e.attr("field"), let owner = owners[it.id], let f = owner.field(named: name) {
            // A record's nested collection arrives (its first record brought it).
            let n = it.sub[name] ?? DPNode(id: e.attr("data-marble-id") ?? newID(), kind: "collection", attrs: DPDecode.nestedAttrs(f, file: [:]))
            n.fields = f.fields
            n.nestedField = name
            n.ownerItem = it
            n.inFile = true
            var fa: [String: String] = [:]
            for (k, v) in e.attrs where k != "data-marble-id" { fa[k] = v }
            n.fileAttrs = fa
            n.items = e.children.filter { $0.tag == "dp-item" }.map { item(from: $0, fields: f.fields) }
            it.sub[name] = n
            nodes[n.id] = n
            n.parent = owner
            for x in n.items { index(x, in: n) }
        } else if let doc = nodes[parentID], doc.kind == "document" || doc.kind == "html" {
            // A block into a writing surface.
            let b = DPNode(id: e.attr("data-marble-id") ?? newID(), kind: "html")
            b.tag = e.tag
            let w = Self.words(of: e)
            b.text = w.text
            b.html = w.html
            b.parent = doc
            let at = beforeID.flatMap { x in doc.children.firstIndex { $0.id == x } } ?? doc.children.count
            doc.children.insert(b, at: at)
            nodes[b.id] = b
        } else if let it = item(parentID), let name = e.attr("field") {
            // A field element into a record.
            let id = e.attr("data-marble-id") ?? newID()
            if e.tag == "img" {
                it.images[name] = DPImage(id: id, src: e.attr("src") ?? "", alt: e.attr("alt") ?? "")
            } else {
                let w = Self.words(of: e)
                it.texts[name] = DPText(id: id, text: w.text, tag: e.tag, html: w.html, rich: w.html != nil)
                wordOwners[id] = (it, name)
            }
            if !it.order.contains(name) { it.order.append(name) }
        }
    }

    /// An element's words as tree.mjs reads them, and its markup when it holds any.
    static func words(of e: DPElement) -> (text: String, html: String?) {
        guard let inner = e.inner else { return (e.text.trimmingCharacters(in: .whitespacesAndNewlines), nil) }
        let runs = DPInline.runs(inner)
        return (DPInline.plain(runs), DPInline.hasMarkup(runs) ? DPInline.html(runs) : nil)
    }

    private func item(from e: DPElement, fields: [DPField] = []) -> DPItem {
        var attrs: [String: String] = [:]
        for (k, v) in e.attrs where k != "data-marble-id" && k != "class" && k != "key" { attrs[k] = v }
        var texts: [String: DPText] = [:]
        var images: [String: DPImage] = [:]
        var order: [String] = []
        var nested: [String: DPElement] = [:]
        func walk(_ x: DPElement) {
            for c in x.children {
                if c.tag == "dp-collection", let name = c.attr("field") {
                    nested[name] = c
                } else if let name = c.attr("field") {
                    let id = c.attr("data-marble-id") ?? newID()
                    if c.tag == "img" { images[name] = DPImage(id: id, src: c.attr("src") ?? "", alt: c.attr("alt") ?? "") }
                    else { let w = Self.words(of: c); texts[name] = DPText(id: id, text: w.text, tag: c.tag, html: w.html, rich: w.html != nil) }
                    order.append(name)
                } else {
                    walk(c)
                }
            }
        }
        walk(e)
        let it = DPItem(id: e.attr("data-marble-id") ?? newID(), attrs: attrs, texts: texts, images: images, order: order, key: e.attr("key"))
        for f in fields where f.type == "records" {
            let x = nested[f.name]
            var fa: [String: String] = [:]
            for (k, v) in x?.attrs ?? [] where k != "data-marble-id" { fa[k] = v }
            let n = DPNode(id: x?.attr("data-marble-id") ?? DPDecode.fresh(), kind: "collection", attrs: DPDecode.nestedAttrs(f, file: fa))
            n.fields = f.fields
            n.items = (x?.children ?? []).filter { $0.tag == "dp-item" }.map { item(from: $0, fields: f.fields) }
            n.nestedField = f.name
            n.ownerItem = it
            n.inFile = x != nil
            n.fileAttrs = fa.isEmpty ? ["field": f.name] : fa
            it.sub[f.name] = n
        }
        return it
    }

    /// The record as the file holds it: what an undone remove puts back.
    func html(of item: DPItem) -> String { DPHTML.write(element(of: item)) }

    func element(of item: DPItem) -> DPElement {
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", item.id)])
        if let k = item.key { e.attrs.append(("key", k)) }
        for k in item.attrs.keys.sorted() { e.attrs.append((k, item.attrs[k] ?? "")) }
        let names = item.order + item.texts.keys.filter { !item.order.contains($0) }.sorted() + item.images.keys.filter { !item.order.contains($0) }.sorted()
        for name in names {
            if let t = item.texts[name] {
                e.children.append(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text, inner: t.html))
            } else if let i = item.images[name] {
                e.children.append(DPElement(tag: "img", attrs: [("field", name), ("data-marble-id", i.id), ("src", i.src), ("alt", i.alt)]))
            }
        }
        for name in item.sub.keys.sorted() {
            guard let n = item.sub[name], n.inFile else { continue }
            let fa = n.fileAttrs.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }
            e.children.append(DPElement(tag: "dp-collection", attrs: [("data-marble-id", n.id)] + fa, children: n.items.map(element(of:))))
        }
        return e
    }

    /// The op that undoes this one, taken against the tree as it stands.
    func invert(_ op: DPOp) -> DPOp? {
        switch op {
        case let .setAttr(id, name, _):
            if nodes[id] == nil, name == "key", let it = item(id) { return .setAttr(id: id, name: name, value: it.key) }
            let before = nodes[id]?.attrs[name] ?? item(id)?.attrs[name]
            return .setAttr(id: id, name: name, value: before)
        case let .setText(id, _), let .setInner(id, _):
            // Words that held markup come back with it.
            if let (it, name) = wordOwners[id] {
                if let h = it.texts[name]?.html { return .setInner(id: id, html: h) }
                return .setText(id: id, text: it.words(name))
            }
            if let h = nodes[id]?.html { return .setInner(id: id, html: h) }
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
                return .insert(parentID: it.id, beforeID: nil, html: DPHTML.write(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text, inner: t.html)))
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

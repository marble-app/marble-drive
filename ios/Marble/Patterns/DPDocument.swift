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
    /// 2.3: words an action says after it acts (`says`), shown with Undo.
    var said: String?
    /// 2.3: a gesture waiting for the person to say who they are: an action,
    /// or what to do once they have (a thread's message, a reaction, Resolve).
    var waitingForMe: DPWaitingForMe?
    /// 2.3: the body's id, where `me` is kept: the page's <body> on a live
    /// page (the reader sends it), else the document's root.
    let bodyID: String
    /// 2.3: every element id on the page (the tree's `ids`): what a tip may point at.
    let pageIDs: Set<String>
    /// 2.3: a thread's message being answered (Reply), by the thread's id: the
    /// key of the message. Where the person is, so it is the page's.
    var replyTo: [String: String] = [:]
    /// 2.3: a thread showing only the comments on one record or block (its
    /// mark pressed), by the thread's id. The page's, as on the web.
    var threadOn: [String: String] = [:]
    /// 2.3: the tour showing, and which tip. The page's; `seen` is the look.
    var touring: DPTouring?
    /// 2.3: what is typed in the palette's search, while it is open.
    var paletteQuery: String?
    /// 2.3: a field with `suggest` being typed in, and what is typed.
    var suggesting: DPSuggesting?
    /// A part the page brings into view (its node's id): a gesture's. The page's.
    var scrolledTo: String?
    /// 2.3 views: where each view is looking, by "<view>:<collection id>"
    /// (the record a comparison or a story shows, the week of free times,
    /// the card picked on a graph). Page state, never filed.
    var looking: [String: String] = [:]

    @ObservationIgnored let sink: DPOpSink
    /// Elements by HTML id in the other DPML regions of the same page: a line
    /// of words in one region may count a collection in another (`#cart`).
    @ObservationIgnored var outside: ((String) -> DPNode?)?
    @ObservationIgnored private var nodes: [String: DPNode] = [:]
    /// item id → the collection that holds it
    @ObservationIgnored private var owners: [String: DPNode] = [:]
    /// field element id → (item, field name)
    @ObservationIgnored private var wordOwners: [String: (DPItem, String)] = [:]
    @ObservationIgnored private var byHTMLId: [String: DPNode] = [:]
    /// 2.3: collections whose records are worked out from the page (`derive`),
    /// in the file's order, and which of them holds each worked-out record.
    @ObservationIgnored private var derivedNodes: [DPNode] = []
    @ObservationIgnored private var derivedOwners: [String: DPNode] = [:]
    /// A sheet's cell id → the sheet that holds it.
    @ObservationIgnored private var cellOwners: [String: DPNode] = [:]
    /// 2.3: a file, audio or video element's id → its record and field name.
    @ObservationIgnored private var mediaOwners: [String: (DPItem, String)] = [:]
    @ObservationIgnored private var undoStack: [(redo: [DPOp], undo: [DPOp])] = []
    @ObservationIgnored private var redoStack: [(redo: [DPOp], undo: [DPOp])] = []

    init(tree: DPTreeJSON, sink: DPOpSink = DPLogSink()) {
        title = tree.title
        root = DPDecode.node(tree.root, parent: nil)
        base = tree.base.flatMap { URL(string: $0) }
        bodyID = tree.body.flatMap { $0.isEmpty ? nil : $0 } ?? root.id
        pageIDs = Set(tree.ids ?? [])
        self.sink = sink
        reindex()
        refreshDerived()
    }

    convenience init(json: Data, sink: DPOpSink = DPLogSink()) throws {
        self.init(tree: try JSONDecoder().decode(DPTreeJSON.self, from: json), sink: sink)
    }

    convenience init(json: String, sink: DPOpSink = DPLogSink()) throws {
        try self.init(json: Data(json.utf8), sink: sink)
    }

    // MARK: finding things

    private func reindex() {
        nodes = [:]; owners = [:]; wordOwners = [:]; byHTMLId = [:]; derivedNodes = []; cellOwners = [:]; mediaOwners = [:]
        // A live region's root is not the body: me, filed on the body, lands on the root here.
        if bodyID != root.id { nodes[bodyID] = root }
        func walk(_ n: DPNode) {
            nodes[n.id] = n
            for c in n.cells { cellOwners[c.id] = n }
            if let h = n.attrs["id"] { byHTMLId[h] = n }
            if n.kind == "collection", n.attrs["derive"] != nil { derivedNodes.append(n) }
            else { for item in n.items { index(item, in: n) } }
            n.children.forEach(walk)
        }
        walk(root)
    }

    /// 2.3: work out every derived collection's records again, in the file's
    /// order, so one may read another that comes before it. They are never
    /// indexed as records: nothing edits them.
    func refreshDerived() {
        guard !derivedNodes.isEmpty else { return }
        derivedOwners = [:]
        for n in derivedNodes {
            n.items = DPDerive.deriveItems(n.attrs["derive"] ?? "", page: { [weak self] in self?.pageTarget($0) }, source: { [weak self] in self?.byHTMLId[$0] })
            for it in n.items { derivedOwners[it.id] = n }
        }
    }

    private func index(_ item: DPItem, in collection: DPNode) {
        owners[item.id] = collection
        for (name, t) in item.texts { wordOwners[t.id] = (item, name) }
        for (name, m) in item.media { mediaOwners[m.id] = (item, name) }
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
        for m in item.media.values { mediaOwners.removeValue(forKey: m.id) }
        for sub in item.sub.values {
            nodes.removeValue(forKey: sub.id)
            sub.items.forEach(unindex)
        }
    }

    func node(_ id: String) -> DPNode? { nodes[id] }
    /// An element by its HTML id (`for="#doc"`), here or in another region of the page.
    func element(htmlID: String) -> DPNode? { byHTMLId[htmlID] ?? outside?(htmlID) }
    /// An element by its HTML id in this document alone.
    func ownElement(htmlID: String) -> DPNode? { byHTMLId[htmlID] }
    func item(_ id: String) -> DPItem? { owners[id]?.items.first { $0.id == id } ?? derivedOwners[id]?.items.first { $0.id == id } }
    func collection(of item: DPItem) -> DPNode? { owners[item.id] ?? derivedOwners[item.id] }

    /// `#tasks` or `tasks`: the collection a stat or value reads.
    func collection(_ ref: String?) -> DPNode? {
        guard let ref else { return nil }
        let key = ref.hasPrefix("#") ? String(ref.dropFirst()) : ref
        guard let n = byHTMLId[key] ?? outside?(key), n.kind == "collection" else { return nil }
        return n
    }

    /// The record that holds a nested collection's records, if this is one.
    func owner(of collection: DPNode) -> DPItem? { collection.ownerItem }

    // MARK: expressions

    /// pageOf() in tree.mjs: collections by id, form fields by id, or by name
    /// when no element has that id, in the order the page walks.
    func pageTarget(_ id: String) -> DPXPageTarget? {
        // 2.3: who the person is, a look on the body.
        if id == "@me" { return .value(root.attrs["me"], type: "text") }
        var found: DPXPageTarget?
        var taken: Set<String> = []
        func walk(_ n: DPNode) {
            if n.kind == "sheet", let h = n.attrs["id"] {
                taken.insert(h)
                if h == id, found == nil { found = .sheet(DPXSheet(cells: n.cells.map { .init(at: $0.at, text: $0.text, calc: $0.calc) }, page: { [weak self] in self?.pageTarget($0) })) }
            }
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
        // A collection or sheet in another region of the page.
        if found == nil, let n = outside?(id) {
            if n.kind == "collection" { found = .collection(DPXCollection.of(fields: n.fields, items: n.items), open: n.parent?.kind == "overview-detail" ? n.parent?.attrs["open"] : nil) }
            else if n.kind == "sheet" { found = .sheet(DPXSheet(cells: n.cells.map { .init(at: $0.at, text: $0.text, calc: $0.calc) }, page: { [weak self] in self?.pageTarget($0) })) }
            else if n.kind == "field", let f = n.field { found = .value(f.type == "toggle" ? (n.attrs["value"] != nil ? "" : nil) : n.attrs["value"], type: f.type) }
        }
        return found
    }

    /// The page: where a stat's calc or a part's when is worked out.
    var pageScope: DPXScope { DPXScope(rec: nil, page: { [weak self] in self?.pageTarget($0) }) }

    /// A record's scope: its fields, its nested records, its calcs, and its
    /// parent record when it is nested.
    func scope(of item: DPItem) -> DPXScope? {
        guard let c = owners[item.id] ?? derivedOwners[item.id], let i = c.items.firstIndex(where: { $0.id == item.id }) else { return nil }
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
    func perform(_ given: [DPOp], look: Bool = false) -> Bool {
        guard !given.isEmpty else { return false }
        let before = look ? [:] : uniqueKeys(touched(by: given))
        let failing = look ? [] : Set(refusingRules(given).filter { !$0.holds }.map(\.key))
        // 2.3: a logged collection's changes add their history in the same step.
        let ops = look ? given : given + logOps(for: given)
        var undo: [DPOp] = []
        for op in ops {
            if let inv = invert(op) { undo.insert(inv, at: 0) }
            apply(op)
        }
        if !look, let why = uniqueClash(touched(by: ops), before: before) ?? ruleRefusal(ops, failing: failing) {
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

    /// A record's values of a collection's unique fields, joined; nil when
    /// one is missing or empty (such a record is not checked, as the web kit
    /// does not check it).
    func uniqueKey(_ item: DPItem, _ names: [String]) -> String? {
        var parts: [String] = []
        for n in names {
            if n == "key", let k = item.key { parts.append(k); continue }
            guard let v = item.attrs[n] ?? item.texts[n]?.text, !v.isEmpty else { return nil }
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

    /// The web kit's words: "S-0141 already has this box and row and column."
    static func clashWords(_ other: DPItem, names: [String], in c: DPNode, doc: DPDocument) -> String {
        let title = other.words(c.titleField?.name ?? "title")
        let labels = names.map { (c.field(named: $0)?.label ?? $0).lowercased() }
        return "\(title.isEmpty ? "Another record" : title) already has this \(labels.joined(separator: " and "))."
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
            let tag = field.type == "long-text" ? "p" : field.type == "code" ? "pre" : (field.isTitle ? "h3" : "span")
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

    /// `set` terms, split on spaces outside parentheses and quotes:
    /// `due=(today + 3) done note="Sent back"` (setTerms in the web kit).
    static func setTerms(_ set: String) -> [String] {
        var out: [String] = [], cur = "", depth = 0, quoted = false
        for ch in set {
            if ch == "\"" { quoted.toggle() }
            if ch == "(" && !quoted { depth += 1 } else if ch == ")" && !quoted { depth = max(depth - 1, 0) }
            if ch.isWhitespace && depth == 0 && !quoted { if !cur.isEmpty { out.append(cur); cur = "" } } else { cur.append(ch) }
        }
        if !cur.isEmpty { out.append(cur) }
        return out
    }

    /// A value as the file writes it: a date by its ISO, a number plainly.
    static func fileValue(_ v: DPXValue) -> String? {
        switch v {
        case .null: return nil
        case .bool(let b): return b ? "" : nil
        // Numbers to three places, as the web kit writes them.
        case .num(let n): return DPExpr.jsNumber((n * 1000).rounded() / 1000)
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
                // Words with spaces are quoted in `set`; the file holds them without.
                let raw = kv[1].count > 1 && kv[1].hasPrefix("\"") && kv[1].hasSuffix("\"") ? String(kv[1].dropFirst().dropLast()) : kv[1]
                ops.append(.setAttr(id: item.id, name: kv[0], value: Self.nowValue(raw)))
            }
        }
        return ops.filter { op in
            if case let .setAttr(id, name, value) = op { return item.id == id && item.attrs[name] != value }
            return true
        }
    }

    /// The form an action sits in, if any.
    static func formAbove(_ n: DPNode) -> DPNode? {
        var p = n.parent
        while let x = p { if x.kind == "form" { return x }; if x.kind == "collection" { return nil }; p = x.parent }
        return nil
    }
    /// A form's field by name, wherever it sits in the form.
    static func formField(_ form: DPNode, named name: String) -> DPNode? {
        for c in form.children {
            if c.kind == "field", c.attrs["name"] == name { return c }
            if c.kind != "collection", let f = formField(c, named: name) { return f }
        }
        return nil
    }

    /// Run an action: on one record (`for="item"`), or on every record of its
    /// collection shown now that its `where` holds for. One gesture, one undo step.
    func run(_ action: DPNode, on item: DPItem? = nil) {
        // 2.3: an action that names the person asks who they are first, once.
        let words = [action.attrs["set"], action.attrs["with"], action.attrs["where"]].compactMap { $0 }.joined(separator: " ")
        if me == nil, words.range(of: #"\bme\b"#, options: .regularExpression) != nil {
            waitingForMe = DPWaitingForMe(action: action, item: item)
            return
        }
        // An action in a form sets that form's fields by name, in set's grammar (as the web).
        if item == nil, action.parent?.kind != "collection", action.attrs["of"] == nil, action.attrs["data-marble-run"] == nil,
           let set = action.attrs["set"], let form = Self.formAbove(action) {
            var ops: [DPOp] = []
            for term in Self.setTerms(set) {
                let off = term.hasPrefix("!")
                let kv = (off ? String(term.dropFirst()) : term).split(separator: "=", maxSplits: 1).map(String.init)
                guard let f = Self.formField(form, named: kv[0]) else { continue }
                var v: String? = off ? nil : (kv.count > 1 ? kv[1] : "")
                if let w = v, w.count > 1, w.hasPrefix("\""), w.hasSuffix("\"") { v = String(w.dropFirst().dropLast()) }
                if let w = v { v = Self.nowValue(w) }
                if f.attrs["value"] != v { ops.append(.setAttr(id: f.id, name: "value", value: v)) }
            }
            if !ops.isEmpty { _ = perform(ops) }
            return
        }
        if let brief = action.attrs["data-marble-run"] ?? action.attrs["run"] { handOn(brief) }
        let collection: DPNode? = item.flatMap { owners[$0.id] } ?? (action.parent?.kind == "collection" ? action.parent : collection(action.attrs["of"]))
        let targets: [DPItem]
        if let item { targets = [item] }
        // A bulk action acts on the records shown now that its where holds for,
        // one new record each when it adds (as the web, SPEC §11).
        else if let c = collection, action.attrs["set"] != nil || action.attrs["remove"] != nil || action.attrs["add"] != nil { targets = shown(c).filter { holds(action.attrs["where"], for: $0) } }
        else { targets = [] }
        let label = action.attrs["label"] ?? "Do it"
        let removing = action.attrs["remove"] != nil
        // set, add and remove are one step: new records are made from the
        // acted ones before those are removed (moving a record).
        var ops: [DPOp] = removing ? [] : targets.flatMap { setOps(action.attrs["set"] ?? "", on: $0) }
        if let to = action.attrs["add"] {
            for t in (targets.isEmpty ? [nil] : targets.map { Optional($0) }) {
                if to.hasPrefix("#") {
                    guard let col = self.collection(to) else { continue }
                    ops.append(newItemOp(col, values: withValues(on: t, action.attrs["with"], fields: col.fields)))
                } else if let t, let owner = owners[t.id], let rf = owner.field(named: to), rf.type == "records", let sub = t.sub[to] {
                    let op = newItemOp(sub, values: withValues(on: t, action.attrs["with"], fields: rf.fields))
                    if sub.inFile { ops.append(op) }
                    else if case let .insert(_, _, html) = op {
                        // The record has no nested collection yet: insert one holding the new record.
                        let fa = sub.fileAttrs.sorted { $0.key < $1.key }.map { " \($0.key)=\"\(DPHTML.escapeAttr($0.value))\"" }.joined()
                        ops.append(.insert(parentID: t.id, beforeID: nil, html: "<dp-collection data-marble-id=\"\(sub.id)\"\(fa)>\(html)</dp-collection>"))
                    }
                }
            }
        }
        if removing { ops += targets.map { .remove(id: $0.id) } }
        if !ops.isEmpty, perform(ops), action.attrs["says"] != nil || removing {
            said = action.attrs["says"] ?? "\(label): \(targets.count)"
        }
    }

    // MARK: 2.3: the person

    /// Who the person using the app is: a look on the body, each their own.
    var me: String? { root.attrs["me"].flatMap { $0.isEmpty ? nil : $0 } }

    /// The names the app's person fields hold, offered when it asks who they are.
    func personNames() -> [String] {
        var out: [String] = []
        for c in allNodes("collection") {
            for f in c.fields where f.type == "person" {
                for it in c.items { if let v = it.attrs[f.name], !v.isEmpty, !out.contains(v) { out.append(v) } }
            }
        }
        return out
    }

    /// The person said who they are: kept as a look on the body (the page's
    /// <body> on a live page, so every region of it and the web agree), and
    /// the gesture that asked goes on.
    func setMe(_ name: String) {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { waitingForMe = nil; return }
        setAttr(bodyID, "me", n, look: true)
        if let w = waitingForMe {
            waitingForMe = nil
            if let a = w.action { run(a, on: w.item) }
            w.then?(n)
        }
    }

    /// 2.3: do something that needs the person's name: at once when they have
    /// said it, else once they say it (the document asks).
    func needMe(then: @escaping (String) -> Void) {
        if let me { then(me) } else { waitingForMe = DPWaitingForMe(then: then) }
    }

    /// An agent's brief handed on (an action's or a thread's `run`). The app's
    /// sink would start the agent; here it is logged and kept for a picture.
    func handOn(_ brief: String) {
        lastRun = brief
        print("dpml run \(brief)")
    }

    /// with="field=value field=(expr) flag": a new record's values, worked
    /// out on the record the action acts on (the page, for a loose action).
    func withValues(on item: DPItem?, _ src: String?, fields: [DPField]) -> [(String, String)] {
        var out: [(String, String)] = []
        for term in Self.setTerms(src ?? "") {
            guard term.range(of: #"^[\w-]+(=.+)?$"#, options: .regularExpression) != nil else { continue }
            let kv = term.split(separator: "=", maxSplits: 1).map(String.init)
            var v = kv.count > 1 ? kv[1] : ""
            if v.count > 1, v.hasPrefix("\""), v.hasSuffix("\"") { v = String(v.dropFirst().dropLast()) }
            if v.hasPrefix("(") {
                let sc = item.flatMap { scope(of: $0) } ?? pageScope
                let r = value(v, in: sc)
                switch r {
                case .null: continue
                case .date(_, let iso): v = iso
                case .num(let n): v = DPExpr.jsNumber((n * 1000 + 0.5).rounded(.down) / 1000)
                default: v = DPExpr.jsString(r)
                }
            } else if v == "today" { v = String(DPExpr.nowIso().prefix(10)) } else if v == "now" { v = DPExpr.nowIso() }
            out.append((kv[0], v))
        }
        return out
    }

    /// newItemOp() in the web kit: a key, the values given (words as their
    /// field's element), each choice at its first option, the where's
    /// equalities, and a title to type into.
    func newItemOp(_ col: DPNode, values: [(String, String)], before: String? = nil) -> DPOp {
        let fields = col.fields
        var extra = values
        if let w = col.attrs["where"], let re = try? NSRegularExpression(pattern: #"([\w-]+)\s*=\s*([#\w.-]+)"#) {
            let ns = w as NSString
            for m in re.matches(in: w, range: NSRange(location: 0, length: ns.length)) {
                let name = ns.substring(with: m.range(at: 1))
                guard let f = fields.first(where: { $0.name == name }), f.type != "toggle", !extra.contains(where: { $0.0 == name }) else { continue }
                switch value(ns.substring(with: m.range(at: 2)), in: pageScope) {
                case .str(let s): extra.append((name, s))
                case .num(let n): extra.append((name, DPExpr.jsNumber(n)))
                case .date(_, let iso): extra.append((name, iso))
                default: break
                }
            }
        }
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", newID()), ("key", newKey(in: col))])
        let title = col.titleField ?? fields.first
        var words: [(DPField, String)] = []
        for (k, v) in extra {
            if let f = fields.first(where: { $0.name == k }), f.isWords { words.append((f, v)) } else { e.attrs.append((k, v)) }
        }
        for f in fields where !extra.contains(where: { $0.0 == f.name }) && f.type == "choice" && !f.options.isEmpty && !f.isCalc { e.attrs.append((f.name, f.options[0].value)) }
        if let title, title.isWords, !words.contains(where: { $0.0.name == title.name }) { words.insert((title, ""), at: 0) }
        e.children = words.map { f, v in DPElement(tag: f.type == "long-text" ? "p" : "span", attrs: [("data-marble-id", newID()), ("field", f.name)], text: v) }
        return .insert(parentID: col.id, beforeID: before, html: DPHTML.write(e))
    }

    // MARK: 2.3: the kept history

    private static func clip(_ s: String, _ n: Int) -> String {
        let t = s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        return t.count > n ? String(t.prefix(n - 1)) + "…" : t
    }

    private func logLabel(_ f: DPField?, _ v: String?) -> String {
        guard let v, !v.isEmpty else { return "–" }
        guard let f else { return v }
        switch f.type {
        case "choice": return f.option(v)?.label ?? v
        case "ref", "refs": return DPField.list(v).map { display(f.withType("ref"), $0) }.joined(separator: ", ")
        case "date": return DPDerive.shortDate(v)
        case "datetime": return DPDerive.shortDate(String(v.prefix(10))) + ", " + String(v.dropFirst(11).prefix(5))
        case "money": return DPDerive.format(Double(v), "money", currency: f.attrs["currency"] ?? "USD")
        default: return v
        }
    }

    /// The inserts a logged collection's changes add to its log: one record
    /// per record changed, with what changed in its fields' own words, when,
    /// who (me) and which record (its key).
    func logOps(for ops: [DPOp]) -> [DPOp] {
        var order: [String] = []
        var entries: [String: (col: DPNode, log: DPNode, words: [String], key: String?)] = [:]
        func note(_ key: String, _ col: DPNode, _ words: String, recordKey: String? = nil) {
            guard let l = col.attrs["log"], let log = collection(l), log !== col, log.attrs["derive"] == nil else { return }
            if entries[key] == nil { entries[key] = (col, log, [], recordKey); order.append(key) }
            entries[key]!.words.append(words)
        }
        for op in ops {
            switch op {
            case let .insert(parent, _, html):
                guard let col = nodes[parent], col.kind == "collection", col.attrs["log"] != nil, let e = DPHTML.parse(html).first, e.tag == "dp-item", let id = e.attr("data-marble-id") else { continue }
                let t = col.titleField.flatMap { tf in e.children.first { $0.attr("field") == tf.name } }.map { Self.words(of: $0).text } ?? ""
                note(id, col, t.isEmpty ? "Added" : "Added “\(Self.clip(t, 40))”", recordKey: e.attr("key"))
            case let .remove(id):
                guard let it = item(id), let col = owners[id], !it.isDerived else { continue }
                note(id, col, "Removed “\(Self.clip(it.words(col.titleField?.name ?? "title"), 40))”")
            case let .setAttr(id, name, value):
                guard name != "key", let it = item(id), let col = owners[id], let f = col.field(named: name) else { continue }
                if f.type == "toggle" { note(id, col, "\(f.label): \(value == nil ? "off" : "on")") }
                else { note(id, col, "\(f.label): \(Self.clip(logLabel(f, it.attrs[name]), 30)) → \(Self.clip(logLabel(f, value), 30))") }
            case let .setText(id, text):
                guard let (it, name) = wordOwners[id], let col = owners[it.id] else { continue }
                note(it.id, col, "\(col.field(named: name)?.label ?? name): “\(Self.clip(text, 50))”")
            case let .setInner(id, html):
                guard let (it, name) = wordOwners[id], let col = owners[it.id] else { continue }
                note(it.id, col, "\(col.field(named: name)?.label ?? name): “\(Self.clip(DPInline.plain(DPInline.runs(html)), 50))”")
            case .move: continue
            }
        }
        var out: [DPOp] = []
        let stamp = DPExpr.nowIso()
        for id in order {
            guard let e = entries[id] else { continue }
            var vals: [(String, String)] = [("what", e.words.joined(separator: "; ")), ("at", stamp)]
            if e.log.field(named: "who") != nil, let who = me { vals.append(("who", who)) }
            if e.log.field(named: "record") != nil {
                // A record with no key is named by its id, which a reference
                // also accepts: nothing is filed on it, so two writers logging
                // changes to it at once name the same record.
                vals.append(("record", e.key ?? item(id)?.key ?? id))
            }
            // Newest first in the file.
            out.append(newItemOp(e.log, values: vals, before: e.log.items.first?.id))
        }
        return out
    }

    // MARK: 2.3: rules that refuse

    /// Every rule with `refuse` these ops reach, and whether it holds now: one
    /// entry per rule and record, or per rule on the page or in a form.
    private func refusingRules(_ ops: [DPOp]) -> [(key: String, says: String, holds: Bool)] {
        var cols: [DPNode] = [], recs: [DPItem] = [], forms: [DPNode] = []
        for id in touched(by: ops) {
            guard let it = item(id), let c = owners[id] else { continue }
            recs.append(it)
            if !cols.contains(where: { $0 === c }) { cols.append(c) }
        }
        for op in ops {
            guard case let .setAttr(id, _, _) = op, let n = nodes[id], n.kind == "field" else { continue }
            var p: DPNode? = n
            while let x = p { if x.kind == "form" { if !forms.contains(where: { $0 === x }) { forms.append(x) }; break }; p = x.parent }
        }
        var out: [(key: String, says: String, holds: Bool)] = []
        for c in cols {
            for r in c.children where r.kind == "rule" && r.attrs["refuse"] != nil {
                guard let t = r.attrs["test"] else { continue }
                let says = r.attrs["says"] ?? "That would break a rule."
                if r.attrs["for"] == "all" { out.append((r.id, says, holds(t, in: pageScope))); continue }
                for it in recs where owners[it.id] === c { out.append((r.id + "|" + it.id, says, holds(t, for: it))) }
            }
        }
        for f in forms {
            var rules: [DPNode] = []
            func walk(_ n: DPNode) { if n.kind == "rule", n.attrs["refuse"] != nil { rules.append(n) }; if n.kind != "collection" { n.children.forEach(walk) } }
            walk(f)
            for r in rules { if let t = r.attrs["test"] { out.append((r.id, r.attrs["says"] ?? "That would break a rule.", holds(t, in: scope(ofForm: f)))) } }
        }
        return out
    }

    /// The words of a rule with `refuse` that the change breaks, or nil. A
    /// rule that already failed before the change (two writers' edits merged,
    /// an agent or a hand edit put it there) is not held against it: the
    /// record is marked, and stays editable.
    private func ruleRefusal(_ ops: [DPOp], failing: Set<String>) -> String? {
        refusingRules(ops).first { !$0.holds && !failing.contains($0.key) }?.says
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

    /// The records a collection shows now: its `where`, the person's filter,
    /// what is typed in its search box, then its limit and page (`shown` on a
    /// stat counts only these).
    func visible(_ c: DPNode) -> [DPItem] { shown(c) }

    /// The web kit's pipeline: where, filter and search; sort-by (or the
    /// file's order), the best search hits first; then `limit`, then
    /// `page-size` pages (on touch, every page up to the current one).
    func shown(_ c: DPNode, attrs: [String: String]? = nil, search: String? = nil, ignoring: String? = nil) -> [DPItem] {
        let a = attrs ?? c.attrs
        let q = (search ?? searches[c.id] ?? "").trimmingCharacters(in: .whitespaces).lowercased()
        var list = sorted(c.items.filter { passes($0, in: c, attrs: a, search: q, ignoring: ignoring) }, in: c, attrs: a)
        if !q.isEmpty {
            let ranks = Dictionary(uniqueKeysWithValues: list.map { ($0.id, Self.searchRank($0, in: c, search: q)) })
            list = list.enumerated().sorted { (ranks[$0.element.id] ?? 0) != (ranks[$1.element.id] ?? 0) ? (ranks[$0.element.id] ?? 0) > (ranks[$1.element.id] ?? 0) : $0.offset < $1.offset }.map(\.element)
        }
        if let n = Int(a["limit"] ?? ""), n > 0 { list = Array(list.prefix(n)) }
        if let size = Int(a["page-size"] ?? ""), size > 0 {
            let pages = max(1, (list.count + size - 1) / size)
            let pg = min(pages, max(1, Int(c.attrs["page"] ?? "") ?? 1))
            list = Array(list.prefix(pg * size))
        }
        return list
    }

    /// How many records a collection would show without its pages, and how
    /// many a page is: for "Show 8 more".
    func pageInfo(_ c: DPNode, attrs: [String: String]? = nil) -> (total: Int, size: Int, page: Int)? {
        let a = attrs ?? c.attrs
        guard let size = Int(a["page-size"] ?? ""), size > 0 else { return nil }
        var b = a
        b.removeValue(forKey: "page-size")
        let total = shown(c, attrs: b).count
        return (total, size, max(1, Int(c.attrs["page"] ?? "") ?? 1))
    }

    /// sort-by draws in another order without touching the file's.
    func sorted(_ all: [DPItem], in c: DPNode, attrs: [String: String]) -> [DPItem] {
        guard let sortBy = attrs["sort-by"], !sortBy.isEmpty else { return all }
        let parts = sortBy.split(separator: ":").map(String.init)
        let name = parts[0]
        let desc = parts.count > 1 && parts[1] == "desc"
        let field = c.field(named: name)
        let numeric = ["number", "money", "range", "rating"].contains(field?.type ?? "") || field?.isCalc == true
        func key(_ it: DPItem) -> String {
            if let f = field, f.isCalc { return DPExpr.display(calcValue(it, f)) ?? "" }
            if let f = field, f.type == "choice" { return String(format: "%04d", f.options.firstIndex { $0.value == it.attrs[name] } ?? 9999) }
            return it.attrs[name] ?? it.words(name)
        }
        return all.enumerated().sorted { a, b in
            let ka = key(a.element), kb = key(b.element)
            if ka == kb { return a.offset < b.offset }
            let less: Bool = numeric ? (Double(ka) ?? 0) < (Double(kb) ?? 0) : ka.localizedStandardCompare(kb) == .orderedAscending
            return desc ? !less : less
        }.map { $0.element }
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
    /// when it names none). 2.3, as the web kit looks: a record holding any of
    /// the words passes, case aside.
    static func matchesSearch(_ it: DPItem, in c: DPNode, attrs: [String: String], search: String) -> Bool {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return true }
        return searchRank(it, in: c, attrs: attrs, search: q) > 0
    }

    /// How well a record holds the words: one for each word it holds, a half
    /// more when it holds them as typed.
    static func searchRank(_ it: DPItem, in c: DPNode, attrs: [String: String]? = nil, search q: String) -> Double {
        let named = DPField.list((attrs ?? c.attrs)["search"]).compactMap { c.field(named: $0) }
        let fields = named.isEmpty ? c.fields.filter { $0.isWords } : named
        let hay = fields.map { $0.isWords ? it.words($0.name) : (it.attrs[$0.name] ?? "") }.joined(separator: " ").lowercased()
        let hits = q.split(whereSeparator: { $0.isWhitespace }).filter { hay.contains($0) }.count
        return Double(hits) + (hay.contains(q) ? 0.5 : 0)
    }

    /// How many records a filter's value would leave, given the other filters
    /// and the search (faceted search).
    func facetCount(_ c: DPNode, field: String, value: String, attrs: [String: String]? = nil) -> Int {
        let others = Self.filterTerms(c).filter { $0.0 != field } + [(field, value)]
        let a = attrs ?? c.attrs
        let q = searches[c.id] ?? ""
        return c.items.filter { it in
            if let w = a["where"], !holds(w, for: it) { return false }
            for (f, v) in others {
                switch c.field(named: f)?.type {
                case "tags", "refs": if !DPField.list(it.attrs[f]).contains(v) { return false }
                case "toggle": if (it.has(f) ? "on" : "off") != v { return false }
                default: if (it.attrs[f] ?? it.words(f)) != v { return false }
                }
            }
            return Self.matchesSearch(it, in: c, attrs: a, search: q)
        }.count
    }

    // MARK: 2.3: options offered, rules, sheet cells

    /// The options a choice offers on a record: those whose `when` holds there,
    /// that its current option may move `to`, and not past a limit.
    func offeredOptions(_ f: DPField, for item: DPItem) -> [DPOption] {
        let cur = item.attrs[f.name]
        let c = collection(of: item)
        let allowed = f.option(cur)?.to
        return f.options.filter { o in
            if o.value == cur { return true }
            if let w = o.when, !holds(w, for: item) { return false }
            if let allowed, !allowed.isEmpty, !allowed.contains(o.value) { return false }
            if let limit = o.limit, let c, c.items.filter({ $0.attrs[f.name] == o.value }).count >= limit { return false }
            return true
        }
    }

    /// What a record breaks, in words: each rule it does not meet, and each
    /// option it holds that is no longer offered.
    func broken(_ item: DPItem, in c: DPNode) -> [String] {
        var out: [String] = []
        for r in c.children where r.kind == "rule" && r.attrs["for"] != "all" {
            if let t = r.attrs["test"], !holds(t, for: item) { out.append(r.attrs["says"] ?? "Breaks a rule") }
        }
        for f in c.fields where f.type == "choice" && f.options.contains(where: { $0.when != nil }) {
            if let v = item.attrs[f.name], let o = f.option(v), let w = o.when, !holds(w, for: item) {
                out.append("\(f.label): \(o.label) is not offered with these choices")
            }
        }
        // What two writers' edits can leave when they merge, each valid alone:
        // a record sharing what unique keeps apart, a one toggle on for
        // several. Marked, never repaired: a repair is a change nobody made.
        if c.attrs["derive"] == nil, let u = c.attrs["unique"] {
            let names = DPField.list(u)
            if !names.isEmpty, let k = uniqueKey(item, names),
               let other = c.items.first(where: { $0.id != item.id && uniqueKey($0, names) == k }) {
                let labels = names.map { (c.field(named: $0)?.label ?? $0).lowercased() }.joined(separator: " and ")
                let t = other.words(c.titleField?.name ?? "title")
                out.append("Has the same \(labels) as \(t.isEmpty ? "another record" : t)")
            }
        }
        for f in c.fields where f.type == "toggle" && f.attrs["one"] != nil && item.attrs[f.name] != nil {
            let on = c.items.filter { $0.attrs[f.name] != nil }.count
            if on > 1 { out.append("\(f.label) is on for \(on) records; it is meant for one") }
        }
        return out
    }

    /// A collection's rules on the whole page (`for="all"`) that do not hold.
    func brokenAll(_ c: DPNode) -> [String] {
        c.children.filter { $0.kind == "rule" && $0.attrs["for"] == "all" }.compactMap { r in
            guard let t = r.attrs["test"], !holds(t, in: pageScope) else { return nil }
            return r.attrs["says"] ?? "A rule does not hold"
        }
    }

    /// Words typed into a sheet's cell: `=…` files its calc, anything else its
    /// words; a cell not yet in the file is inserted.
    func typeInCell(_ sheet: DPNode, at: String, _ typed: String) {
        let t = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let isCalc = t.hasPrefix("=")
        let calc = isCalc ? Self.tidyCalc(String(t.dropFirst())) : nil
        if let c = sheet.cells.first(where: { $0.at == at }) {
            var ops: [DPOp] = []
            if isCalc {
                if c.calc != calc { ops.append(.setAttr(id: c.id, name: "calc", value: calc)) }
                if !c.text.isEmpty { ops.append(.setText(id: c.id, text: "")) }
            } else {
                if c.calc != nil { ops.append(.setAttr(id: c.id, name: "calc", value: nil)) }
                if c.text != t { ops.append(.setText(id: c.id, text: t)) }
            }
            perform(ops)
        } else if !t.isEmpty {
            var e = DPElement(tag: "dp-cell", attrs: [("data-marble-id", newID()), ("at", at)])
            if let calc { e.attrs.append(("calc", calc)) } else { e.text = t }
            perform([.insert(parentID: sheet.id, beforeID: nil, html: DPHTML.write(e))])
        }
    }

    /// tidyCalc() in parts.js: cell names in any case, and B2-C2 as a subtraction.
    static func tidyCalc(_ src: String) -> String {
        var s = src.trimmingCharacters(in: .whitespaces)
        if let re = try? NSRegularExpression(pattern: #"(^|[^\w#-])([a-z]{1,3})(\d+)(?![\w(])"#) {
            let ns = s as NSString
            var out = "", last = 0
            for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
                out += ns.substring(with: NSRange(location: last, length: m.range.location - last))
                out += ns.substring(with: m.range(at: 1)) + ns.substring(with: m.range(at: 2)).uppercased() + ns.substring(with: m.range(at: 3))
                last = m.range.location + m.range.length
            }
            s = out + ns.substring(from: last)
        }
        if let re = try? NSRegularExpression(pattern: #"([A-Z]{1,3}\d+)-(?=[A-Z]{1,3}\d+|\d|\()"#) {
            s = re.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: (s as NSString).length), withTemplate: "$1 - ")
        }
        return s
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
        // Every new record gets a key no other record of its collection holds,
        // as the web kit gives it, so both write the same bytes (SPEC §3.4).
        e.attrs.append(("key", newKey(in: collection)))
        for f in collection.fields where f.type == "choice" && !f.isCalc {
            let v = (group?.field == f.name ? group?.value : nil) ?? extra.first(where: { $0.0 == f.name })?.1 ?? f.options.first?.value ?? ""
            e.attrs.append((f.name, v))
        }
        // A toggle's groups are on and off, written as the attribute present or absent (as the web writes them).
        if let group, collection.field(named: group.field)?.type != "choice" {
            if collection.field(named: group.field)?.type == "toggle" { if group.value == "on" { e.attrs.append((group.field, "")) } }
            else { e.attrs.append((group.field, group.value)) }
        }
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
        defer { refreshDerived() }
        switch op {
        case let .setAttr(id, name, value):
            if let (it, f) = mediaOwners[id] {
                // 2.3: where a file, sound or film element points.
                if name == "src" || name == "href" { it.media[f]?.src = value ?? "" }
            } else if let n = nodes[id] {
                if let value { n.attrs[name] = value } else { n.attrs.removeValue(forKey: name) }
            } else if let it = item(id) {
                if name == "key" { it.key = value }
                else if let value { it.attrs[name] = value } else { it.attrs.removeValue(forKey: name) }
            } else if let sh = cellOwners[id], let i = sh.cells.firstIndex(where: { $0.id == id }) {
                if name == "calc" { sh.cells[i].calc = value } else if name == "at", let value { sh.cells[i].at = value.uppercased() }
            }
        case let .setText(id, text):
            if let sh = cellOwners[id], let i = sh.cells.firstIndex(where: { $0.id == id }) { sh.cells[i].text = text; return }
            if let (it, f) = mediaOwners[id] { it.media[f]?.text = text; return }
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
            } else if let (it, name) = mediaOwners[id] {
                it.media.removeValue(forKey: name)
                it.order.removeAll { $0 == name }
                mediaOwners.removeValue(forKey: id)
            } else if let sh = cellOwners[id] {
                sh.cells.removeAll { $0.id == id }
                cellOwners.removeValue(forKey: id)
            } else if let n = nodes[id], let p = n.parent {
                p.children.removeAll { $0.id == id }
                nodes.removeValue(forKey: id)
            }
        }
    }

    private func insert(_ e: DPElement, parentID: String, beforeID: String?) {
        if e.tag == "dp-cell", let sh = nodes[parentID], sh.kind == "sheet" {
            let cell = DPCell(id: e.attr("data-marble-id") ?? newID(), at: (e.attr("at") ?? "").uppercased(), text: Self.words(of: e).text, calc: e.attr("calc"))
            sh.cells.append(cell)
            cellOwners[cell.id] = sh
            return
        }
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
            let type = owners[it.id]?.field(named: name)?.type ?? ""
            if e.tag == "img" {
                it.images[name] = DPImage(id: id, src: e.attr("src") ?? "", alt: e.attr("alt") ?? "")
            } else if Self.mediaTags.contains(e.tag), Self.mediaTypes.contains(type) {
                // 2.3: a file, a sound or a film.
                it.media[name] = DPMedia(id: id, tag: e.tag, src: e.attr("src") ?? e.attr("href") ?? "", text: Self.words(of: e).text)
                mediaOwners[id] = (it, name)
            } else if type == "code" {
                // 2.3: code keeps its lines and indents.
                it.texts[name] = DPText(id: id, text: Self.codeText(of: e), tag: e.tag)
                wordOwners[id] = (it, name)
            } else {
                let w = Self.words(of: e)
                it.texts[name] = DPText(id: id, text: w.text, tag: e.tag, html: w.html, rich: w.html != nil)
                wordOwners[id] = (it, name)
            }
            if !it.order.contains(name) { it.order.append(name) }
        }
    }

    /// 2.3: the elements a file, audio or video field is kept in, and those types.
    static let mediaTags: Set<String> = ["a", "audio", "video"]
    static let mediaTypes: Set<String> = ["file", "audio", "video"]

    /// 2.3: a code field's words as written, lines and indents kept (the web
    /// kit reads textContent, less a first line break).
    static func codeText(of e: DPElement) -> String {
        e.text.hasPrefix("\n") ? String(e.text.dropFirst()) : e.text
    }

    /// 2.3: a file, audio or video field's element as the web kit writes it.
    static func mediaElement(_ name: String, _ m: DPMedia) -> DPElement {
        if m.tag == "a" { return DPElement(tag: "a", attrs: [("data-marble-id", m.id), ("field", name), ("href", m.src)], text: m.text) }
        return DPElement(tag: m.tag, attrs: [("data-marble-id", m.id), ("field", name), ("src", m.src), ("controls", "")])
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
        var media: [String: DPMedia] = [:]
        var order: [String] = []
        var nested: [String: DPElement] = [:]
        func walk(_ x: DPElement) {
            for c in x.children {
                if c.tag == "dp-collection", let name = c.attr("field") {
                    nested[name] = c
                } else if let name = c.attr("field") {
                    let id = c.attr("data-marble-id") ?? newID()
                    let type = fields.first { $0.name == name }?.type ?? ""
                    if c.tag == "img" { images[name] = DPImage(id: id, src: c.attr("src") ?? "", alt: c.attr("alt") ?? "") }
                    else if Self.mediaTags.contains(c.tag), Self.mediaTypes.contains(type) { media[name] = DPMedia(id: id, tag: c.tag, src: c.attr("src") ?? c.attr("href") ?? "", text: Self.words(of: c).text) }
                    else if type == "code" { texts[name] = DPText(id: id, text: Self.codeText(of: c), tag: c.tag) }
                    else { let w = Self.words(of: c); texts[name] = DPText(id: id, text: w.text, tag: c.tag, html: w.html, rich: w.html != nil) }
                    order.append(name)
                } else {
                    walk(c)
                }
            }
        }
        walk(e)
        let it = DPItem(id: e.attr("data-marble-id") ?? newID(), attrs: attrs, texts: texts, images: images, order: order, key: e.attr("key"))
        it.media = media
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
            + item.media.keys.filter { !item.order.contains($0) }.sorted()
        for name in names {
            if let t = item.texts[name] {
                e.children.append(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text, inner: t.html))
            } else if let i = item.images[name] {
                e.children.append(DPElement(tag: "img", attrs: [("field", name), ("data-marble-id", i.id), ("src", i.src), ("alt", i.alt)]))
            } else if let m = item.media[name] {
                e.children.append(Self.mediaElement(name, m))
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
            if let sh = cellOwners[id], let c = sh.cells.first(where: { $0.id == id }) { return .setAttr(id: id, name: name, value: name == "calc" ? c.calc : name == "at" ? c.at : nil) }
            if let (it, f) = mediaOwners[id] { return .setAttr(id: id, name: name, value: name == "src" || name == "href" ? it.media[f]?.src : nil) }
            if nodes[id] == nil, name == "key", let it = item(id) { return .setAttr(id: id, name: name, value: it.key) }
            let before = nodes[id]?.attrs[name] ?? item(id)?.attrs[name]
            return .setAttr(id: id, name: name, value: before)
        case let .setText(id, _), let .setInner(id, _):
            if let sh = cellOwners[id], let c = sh.cells.first(where: { $0.id == id }) { return .setText(id: id, text: c.text) }
            if let (it, f) = mediaOwners[id] { return .setText(id: id, text: it.media[f]?.text ?? "") }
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
            if let sh = cellOwners[id], let c = sh.cells.first(where: { $0.id == id }) {
                var e = DPElement(tag: "dp-cell", attrs: [("data-marble-id", c.id), ("at", c.at)], text: c.text)
                if let calc = c.calc { e.attrs.append(("calc", calc)) }
                return .insert(parentID: sh.id, beforeID: nil, html: DPHTML.write(e))
            }
            if let (it, name) = wordOwners[id], let t = it.texts[name] {
                return .insert(parentID: it.id, beforeID: nil, html: DPHTML.write(DPElement(tag: t.tag, attrs: [("field", name), ("data-marble-id", t.id)], text: t.text, inner: t.html)))
            }
            if let (it, name) = mediaOwners[id], let m = it.media[name] {
                return .insert(parentID: it.id, beforeID: nil, html: DPHTML.write(Self.mediaElement(name, m)))
            }
            return nil
        }
    }

    /// An id nothing in the document is using, shaped like Marble's.
    func newID() -> String {
        let chars = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        while true {
            let id = String((0..<8).map { _ in chars.randomElement()! })
            if nodes[id] == nil, owners[id] == nil, wordOwners[id] == nil, mediaOwners[id] == nil { return id }
        }
    }
}

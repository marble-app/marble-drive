import Foundation

// DPML 2.3's threads, reactions, places, media, suggestions, the palette and
// the tour, as the document holds them: no SwiftUI here, so the Linux check
// and DPMLTests hold the same logic the views draw. Each matches the web
// kit's (kit/23/views.js, space.js, parts.js) and files the same ops.

/// A gesture waiting for the person to say who they are: an action, or what
/// to do once they have (a thread's message, a reaction, Resolve).
struct DPWaitingForMe {
    var action: DPNode? = nil
    var item: DPItem? = nil
    var then: ((String) -> Void)? = nil
}

/// The tour showing: the dp-tour's id and which tip.
struct DPTouring: Equatable {
    let tour: String
    var at: Int
}

/// A field with `suggest` being typed in: the field's key (a record's
/// "id/field", or a form field's id) and what is typed.
struct DPSuggesting: Equatable {
    let key: String
    var typed: String
}

/// Where a chosen file goes before a record points at it: the drive, beside
/// the app. A live page's sink is one (its bridge sends the bytes); with
/// none, the file stays on the phone.
protocol DPMediaUploader: AnyObject {
    /// Sends the file and answers the href the record keeps.
    @MainActor func upload(_ file: URL, name: String) async throws -> String
}

// MARK: a thread

/// A thread's fields, as its attributes name them (threadMore in views.js).
struct DPThreadFields {
    var author: DPField?
    var time: DPField?
    /// `reply-by`: a ref to the same collection.
    var reply: DPField?
    /// `resolve-by`: a toggle.
    var resolve: DPField?
    /// `on-by`: a ref to another collection's records, or an anchor field.
    var on: DPField?
    /// A person field that says who resolved a thread (`resolved-by`).
    var resolver: DPField?
    /// The reactions fields the thread shows.
    var reactions: [DPField]
    /// The thread's own me (`me="me"` on an assistant's thread).
    var ownMe: String?

    /// Replies, folding or anchors: messages sit on the left, one under another.
    var threads: Bool { reply != nil || resolve != nil || on != nil }
}

/// One message where the thread draws it.
struct DPThreadEntry: Identifiable {
    let item: DPItem
    /// How far it is nested under what it answers (0 for a thread's first message).
    let depth: Int
    /// The thread's first message.
    let root: DPItem
    /// Not drawn: another anchor's comment while one is shown, or a reply in a folded thread.
    let hidden: Bool
    /// What it is about: its own anchor, else its thread's.
    let anchor: String?
    var id: String { item.id }
    var isRoot: Bool { root === item }
}

/// A value of a reactions field: `agree:Ada Kim,Jun Lee|thanks:Ada Kim`.
enum DPReactions {
    /// Each reaction with the people who gave it, in the order written.
    static func parse(_ v: String?) -> [(String, [String])] {
        var out: [(String, [String])] = []
        for part in (v ?? "").split(separator: "|", omittingEmptySubsequences: false).map(String.init) {
            guard let i = part.firstIndex(of: ":"), i > part.startIndex else { continue }
            let names = part[part.index(after: i)...].split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            let key = part[..<i].trimmingCharacters(in: .whitespaces)
            guard !names.isEmpty else { continue }
            if let j = out.firstIndex(where: { $0.0 == key }) { out[j].1 = names } else { out.append((key, names)) }
        }
        return out
    }

    /// Who gave one reaction.
    static func people(_ v: String?, _ reaction: String) -> [String] { parse(v).first { $0.0 == reaction }?.1 ?? [] }

    /// The value written back: the field's options in order, then any other,
    /// each with someone in it; nil when nobody reacted.
    static func write(_ f: DPField, _ m: [(String, [String])]) -> String? {
        let order = f.options.map(\.value) + m.map(\.0).filter { k in !f.options.contains { $0.value == k } }
        let parts = order.compactMap { k -> String? in
            guard let who = m.first(where: { $0.0 == k })?.1, !who.isEmpty else { return nil }
            return "\(k):\(who.joined(separator: ","))"
        }
        return parts.isEmpty ? nil : parts.joined(separator: "|")
    }

    /// A press: adds the person's own, or takes it back.
    static func toggled(_ f: DPField, _ v: String?, _ reaction: String, me: String) -> String? {
        var m = parse(v)
        if let j = m.firstIndex(where: { $0.0 == reaction }) {
            m[j].1 = m[j].1.contains(me) ? m[j].1.filter { $0 != me } : m[j].1 + [me]
        } else {
            m.append((reaction, [me]))
        }
        return write(f, m)
    }
}

/// A place is "lat,lng" in decimal degrees.
enum DPPlaceField {
    static func parse(_ v: String?) -> (lat: Double, lng: Double)? {
        let m = (v ?? "").split(separator: ",", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        guard m.count == 2, !m[0].isEmpty, !m[1].isEmpty, let lat = Double(m[0]), let lng = Double(m[1]), lat.isFinite, lng.isFinite, abs(lat) <= 90, abs(lng) <= 180 else { return nil }
        return (lat, lng)
    }

    /// Shown to four places (about ten metres): "47.6141, -122.3270".
    static func shown(_ v: String?) -> String? {
        guard let p = parse(v) else { return nil }
        return String(format: "%.4f, %.4f", p.lat, p.lng)
    }

    /// What two typed numbers file: "lat,lng" as JavaScript writes numbers;
    /// nil when they do not make a place.
    static func value(lat: String, lng: String) -> String? {
        let a = lat.trimmingCharacters(in: .whitespaces), b = lng.trimmingCharacters(in: .whitespaces)
        guard let p = parse("\(a),\(b)") else { return nil }
        return "\(DPExpr.jsNumber(p.lat)),\(DPExpr.jsNumber(p.lng))"
    }
}

/// The palette's entries: the app's places, every titled record on the page,
/// and every action (paletteEntries in parts.js).
struct DPPaletteEntry: Identifiable, Equatable {
    enum Kind: String { case places = "Places", records = "Records", actions = "Actions" }
    enum Target: Equatable {
        case place(app: String, place: String)
        case record(String)
        case action(String, item: String?)
    }
    let kind: Kind
    let label: String
    let hint: String
    let target: Target
    var id: String {
        switch target {
        case let .place(_, p): return "p:" + p
        case let .record(r): return "r:" + r
        case let .action(a, i): return "a:" + a + "/" + (i ?? "")
        }
    }
}

extension DPDocument {
    /// snip() in the web kit: words on one line, cut to n with an ellipsis.
    static func snip(_ s: String, _ n: Int) -> String {
        let t = s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        return t.count > n ? String(t.prefix(n - 1)).trimmingCharacters(in: .whitespaces) + "…" : t
    }

    // MARK: threads

    /// A thread's fields, as its attributes (a lens's laid over) name them.
    func threadFields(_ c: DPNode, attrs: [String: String]? = nil) -> DPThreadFields {
        let a = attrs ?? c.attrs
        func pick(_ attr: String, _ types: [String]) -> DPField? {
            guard let f = a[attr].flatMap({ c.field(named: $0) }), types.contains(f.type) else { return nil }
            return f
        }
        let author = a["author-by"].flatMap { c.field(named: $0) }
        let resolve = pick("resolve-by", ["toggle"])
        let resolver = resolve == nil ? nil : c.fields.first { $0.type == "person" && $0.name != author?.name && ($0.name + " " + $0.label).range(of: "resolv", options: .caseInsensitive) != nil }
        let show = DPField.list(a["show"])
        return DPThreadFields(author: author, time: pick("time-by", ["date", "datetime"]), reply: pick("reply-by", ["ref"]), resolve: resolve,
                              on: pick("on-by", ["ref", "anchor"]), resolver: resolver,
                              reactions: c.fields.filter { $0.type == "reactions" && (show.isEmpty || show.contains($0.name)) },
                              ownMe: a["me"].flatMap { $0.isEmpty ? nil : $0 })
    }

    /// The person's own message: the thread's me, else (an author field that
    /// is not a choice) the person's name.
    func isMine(_ it: DPItem, _ tf: DPThreadFields) -> Bool {
        guard let af = tf.author, let v = it.attrs[af.name] else { return false }
        if let own = tf.ownMe { return v == own }
        return af.type != "choice" && me != nil && v == me
    }

    /// Who wrote a message, in words: a choice's label, else the name.
    func author(_ it: DPItem, _ tf: DPThreadFields) -> String {
        guard let af = tf.author, let v = it.attrs[af.name] else { return "" }
        return af.option(v)?.label ?? v
    }

    /// A folded thread: its first message has the resolve toggle on.
    func isFolded(_ root: DPItem, _ tf: DPThreadFields) -> Bool {
        guard let zf = tf.resolve else { return false }
        return root.has(zf.name)
    }

    /// The messages in the order the thread draws them: each thread by time,
    /// its replies nested under what they answer, the anchor each is about,
    /// and which are hidden (another anchor's while one is shown; a folded
    /// thread's replies).
    func threadEntries(_ c: DPNode, items: [DPItem], fields tf: DPThreadFields) -> [DPThreadEntry] {
        var keyed: [String: DPItem] = [:]
        for it in items { keyed[it.refKey] = it; keyed[it.id] = it }
        var index: [String: Int] = [:]
        for (i, it) in items.enumerated() { index[it.id] = i }
        func parent(_ it: DPItem) -> DPItem? {
            guard let rf = tf.reply, let k = it.attrs[rf.name], let p = keyed[k], p !== it else { return nil }
            return p
        }
        func time(_ it: DPItem) -> String { tf.time.flatMap { it.attrs[$0.name] } ?? "" }
        func byTime(_ a: DPItem, _ b: DPItem) -> Bool {
            let x = time(a), y = time(b)
            return x != y ? x < y : (index[a.id] ?? 0) < (index[b.id] ?? 0)
        }
        var kids: [String: [DPItem]] = [:]
        var roots: [DPItem] = []
        for it in items { if let p = parent(it) { kids[p.id, default: []].append(it) } else { roots.append(it) } }
        var order: [(DPItem, Int, DPItem)] = []
        var seen: Set<String> = []
        func walk(_ list: [DPItem], _ d: Int, _ root: DPItem?) {
            for it in list.sorted(by: byTime) where !seen.contains(it.id) {
                seen.insert(it.id)
                order.append((it, d, root ?? it))
                walk(kids[it.id] ?? [], d + 1, root ?? it)
            }
        }
        walk(roots, 0, nil)
        // Replies that answer each other in a ring have no first message: each starts its own.
        for it in items.sorted(by: byTime) where !seen.contains(it.id) {
            seen.insert(it.id)
            order.append((it, 0, it))
            walk(kids[it.id] ?? [], 1, it)
        }
        let flt = tf.on == nil ? nil : threadOn[c.id]
        return order.map { it, d, r in
            let an = tf.on.flatMap { f -> String? in
                if let v = it.attrs[f.name], !v.isEmpty { return v }
                if let v = r.attrs[f.name], !v.isEmpty { return v }
                return nil
            }
            let hidden = (flt != nil && an != flt) || (r !== it && isFolded(r, tf))
            return DPThreadEntry(item: it, depth: d, root: r, hidden: hidden, anchor: an)
        }
    }

    /// How many comments each record or block has (replies count for theirs).
    static func commentCounts(_ entries: [DPThreadEntry]) -> [String: Int] {
        var out: [String: Int] = [:]
        for e in entries { if let a = e.anchor { out[a, default: 0] += 1 } }
        return out
    }

    /// The replies under a thread's first message.
    static func replies(_ root: DPItem, in entries: [DPThreadEntry]) -> Int {
        entries.filter { $0.root === root && $0.item !== root }.count
    }

    /// Who resolved a thread: its `resolved-by`, else the latest entry about
    /// it in the collection's log that names the resolve field.
    func resolvedBy(_ it: DPItem, in c: DPNode, _ tf: DPThreadFields) -> String? {
        if let pf = tf.resolver, let v = it.attrs[pf.name], !v.isEmpty { return v }
        guard let zf = tf.resolve, let log = collection(c.attrs["log"]) else { return nil }
        let hits = log.items.filter { h in
            let r = h.attrs["record"]
            return (r == it.key || r == it.id) && h.words("what").lowercased().contains(zf.label.lowercased())
        }
        let latest = hits.max { ($0.attrs["at"] ?? "") < ($1.attrs["at"] ?? "") }
        return latest?.attrs["who"].flatMap { $0.isEmpty ? nil : $0 }
    }

    /// What a comment is about, in words: a record's title, or a block's words.
    func anchorWords(_ of: DPField, _ key: String) -> String {
        if of.type == "ref" {
            guard let t = collection(of.attrs["of"]), let r = t.items.first(where: { $0.refKey == key || $0.id == key }) else { return key }
            let w = r.words(t.titleField?.name ?? "title")
            return w.isEmpty ? key : w
        }
        return anchorText(key) ?? "a part no longer here"
    }

    /// The words of the part an anchor names (a data-marble-id on the page).
    func anchorText(_ id: String) -> String? {
        if let it = item(id), let c = collection(of: it) { return it.words(c.titleField?.name ?? "title") }
        if let n = node(id) ?? element(htmlID: id) { return n.text ?? n.label ?? n.attrs["label"] ?? n.attrs["aria-label"] ?? "" }
        return nil
    }

    /// Reply: the composer answers this message.
    func reply(to it: DPItem, in c: DPNode) {
        replyTo[c.id] = it.refKey
    }

    /// A mark or a quote pressed: only the comments on that record or block,
    /// or (pressed again, or nil) all of them.
    func showComments(on anchor: String?, in c: DPNode) {
        threadOn[c.id] = anchor.flatMap { threadOn[c.id] == $0 ? nil : $0 }
        replyTo[c.id] = nil
    }

    /// A message sent: one record with its author (the thread's me, else the
    /// person's name, asked once), now, what it answers or is about, and its
    /// words; then the thread's `run` brief is handed on. Returns whether it
    /// was filed now (it waits while the document asks who the person is).
    @discardableResult
    func send(_ words: String, in c: DPNode) -> Bool {
        let w = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !w.isEmpty, c.attrs["derive"] == nil else { return false }
        let tf = threadFields(c)
        if let af = tf.author, tf.ownMe == nil, af.type != "choice", me == nil {
            needMe { [weak self] _ in _ = self?.send(w, in: c) }
            return false
        }
        var extra: [(String, String)] = []
        if let af = tf.author {
            if let own = tf.ownMe { extra.append((af.name, own)) } else if af.type != "choice", let me { extra.append((af.name, me)) }
        }
        if let t = tf.time { extra.append((t.name, t.type == "date" ? String(DPExpr.nowIso().prefix(10)) : DPExpr.nowIso())) }
        if let rf = tf.reply, let k = replyTo[c.id] { extra.append((rf.name, k)) }
        else if let of = tf.on, let on = threadOn[c.id] { extra.append((of.name, on)) }
        replyTo[c.id] = nil
        guard perform([messageOp(c, extra, words: w)]) else { return false }
        if let brief = c.attrs["run"] ?? c.attrs["data-marble-run"] { handOn(brief) }
        return true
    }

    /// addWithWords() in the web kit: a key, the values, and the words in the title's element.
    func messageOp(_ c: DPNode, _ extra: [(String, String)], words: String) -> DPOp {
        var e = DPElement(tag: "dp-item", attrs: [("data-marble-id", newID()), ("key", newKey(in: c))] + extra)
        let tf = c.titleField
        e.children = [DPElement(tag: tf?.type == "long-text" ? "p" : "span", attrs: [("data-marble-id", newID()), ("field", tf?.name ?? "title")], text: words)]
        if c.nestedField != nil, !c.inFile, let owner = c.ownerItem {
            let wrap = DPElement(tag: "dp-collection", attrs: [("data-marble-id", c.id)] + c.fileAttrs.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }, children: [e])
            return .insert(parentID: owner.id, beforeID: nil, html: DPHTML.write(wrap))
        }
        return .insert(parentID: c.id, beforeID: nil, html: DPHTML.write(e))
    }

    /// Resolve: the toggle on, and `resolved-by` filled with me when the
    /// collection has one; one step.
    func resolve(_ it: DPItem, in c: DPNode) {
        let tf = threadFields(c)
        guard let zf = tf.resolve else { return }
        if let pf = tf.resolver {
            needMe { [weak self] me in _ = self?.perform([.setAttr(id: it.id, name: zf.name, value: ""), .setAttr(id: it.id, name: pf.name, value: me)]) }
        } else {
            perform([.setAttr(id: it.id, name: zf.name, value: "")])
        }
    }

    /// Reopen: the toggle off, and who resolved it cleared.
    func reopen(_ it: DPItem, in c: DPNode) {
        let tf = threadFields(c)
        guard let zf = tf.resolve else { return }
        var ops: [DPOp] = [.setAttr(id: it.id, name: zf.name, value: nil)]
        if let pf = tf.resolver, it.attrs[pf.name] != nil { ops.append(.setAttr(id: it.id, name: pf.name, value: nil)) }
        perform(ops)
    }

    /// The threads whose comments are about parts of the page (`on-by` an
    /// anchor field), each with how many comments each part has.
    func anchorThreads() -> [(thread: DPNode, counts: [String: Int])] {
        allNodes("collection").compactMap { c in
            let tf = threadFields(c)
            guard c.attrs["view"] == "thread", tf.on?.type == "anchor" else { return nil }
            return (c, Self.commentCounts(threadEntries(c, items: visible(c), fields: tf)))
        }
    }

    // MARK: reactions

    /// A reaction pressed: the person's own added or taken back, the whole
    /// value filed (asking who they are first, once).
    func toggleReaction(_ it: DPItem, _ f: DPField, _ reaction: String) {
        needMe { [weak self] me in
            guard let self else { return }
            self.setAttr(it.id, f.name, DPReactions.toggled(f, it.attrs[f.name], reaction, me: me))
        }
    }

    // MARK: media

    /// fileName() in space.js: a src's last part, decoded (a drive file's path).
    static func fileName(_ src: String) -> String {
        var s = src
        if let r = s.range(of: #"[?&]path=([^&]+)"#, options: .regularExpression) {
            let v = String(s[r]).split(separator: "=", maxSplits: 1).last.map(String.init) ?? ""
            s = v.removingPercentEncoding ?? v
        }
        s = String(s.split(whereSeparator: { $0 == "?" || $0 == "#" }).first ?? "")
        s = s.removingPercentEncoding ?? s
        return s.split(separator: "/").last.map(String.init) ?? s
    }

    /// A file, sound or film chosen for a record, once it is where `href`
    /// says: the element's src (and a file's name) set, or the element inserted.
    func setMedia(_ it: DPItem, _ f: DPField, href: String, name: String) {
        if let m = it.media[f.name] {
            var ops: [DPOp] = [.setAttr(id: m.id, name: m.tag == "a" ? "href" : "src", value: href)]
            if m.tag == "a", m.text != name { ops.append(.setText(id: m.id, text: name)) }
            perform(ops)
        } else {
            let tag = f.type == "file" ? "a" : f.type
            let m = DPMedia(id: newID(), tag: tag, src: href, text: tag == "a" ? name : "")
            perform([.insert(parentID: it.id, beforeID: nil, html: DPHTML.write(Self.mediaElement(f.name, m)))])
        }
    }

    // MARK: suggest

    /// suggestValues() in parts.js: the values `#col.field` (or `#col`'s
    /// titles) holds that hold what is typed, those that start with it first.
    func suggestValues(_ spec: String, typed: String) -> [String] {
        let parts = (spec.hasPrefix("#") ? String(spec.dropFirst()) : spec).split(separator: ".", maxSplits: 1).map(String.init)
        guard let col = parts.first.flatMap({ collection($0) }) else { return [] }
        let fname = parts.count > 1 ? parts[1] : nil
        let f = fname.flatMap { col.field(named: $0) }
        var seen: [String: String] = [:]
        var order: [String] = []
        for it in col.items {
            let v: String
            if fname == nil { v = it.words(col.titleField?.name ?? "title") }
            else if let f { v = f.isWords ? it.words(f.name) : (it.attrs[f.name] ?? "") }
            else { v = "" }
            let vals = f?.type == "tags" ? DPField.list(v) : [v]
            for x in vals {
                let s = x.trimmingCharacters(in: .whitespacesAndNewlines)
                if !s.isEmpty, seen[s.lowercased()] == nil { seen[s.lowercased()] = s; order.append(s.lowercased()) }
            }
        }
        let q = typed.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return [] }
        let hits = order.compactMap { seen[$0] }.filter { $0.lowercased() != q && $0.lowercased().contains(q) }
        return Array(hits.sorted { a, b in
            let sa = a.lowercased().hasPrefix(q), sb = b.lowercased().hasPrefix(q)
            if sa != sb { return sa }
            return a.localizedStandardCompare(b) == .orderedAscending
        }.prefix(6))
    }

    // MARK: places and tabs a part sits in

    /// The place an app shows now: `current` by id or label, else its first.
    func currentPlace(_ app: DPNode) -> DPNode? {
        let places = app.children.filter { $0.kind == "place" }
        let c = app.attrs["current"]
        return places.first { $0.id == c || $0.attrs["label"] == c } ?? places.first
    }

    /// reveal() in parts.js: the places and tabs holding a part become current (looks).
    func reveal(_ n: DPNode) {
        var p = n.parent
        while let x = p {
            if x.kind == "place", let app = x.parent, app.kind == "app", currentPlace(app) !== x { setAttr(app.id, "current", x.id, look: true) }
            if x.kind == "tab", let tabs = x.parent, tabs.kind == "tabs" {
                let tabsList = tabs.children.filter { $0.kind == "tab" }
                let cur = tabs.attrs["current"]
                let now = tabsList.first { $0.id == cur || $0.attrs["label"] == cur } ?? tabsList.first
                if now !== x { setAttr(tabs.id, "current", x.id, look: true) }
            }
            p = x.parent
        }
    }

    // MARK: the palette

    /// partName() in parts.js: the place a part is in, else the heading over it.
    func partName(_ n: DPNode) -> String {
        var p: DPNode? = n
        while let x = p { if x.kind == "place", let l = x.attrs["label"] { return l }; p = x.parent }
        let at = n.parent?.kind == "overview-detail" ? n.parent! : n
        guard let parent = at.parent, let i = parent.children.firstIndex(where: { $0 === at }) else { return "" }
        for s in parent.children[..<i].reversed() where s.kind == "html" && ["h1", "h2", "h3", "h4", "h5", "h6"].contains(s.tag ?? "") {
            return s.text ?? ""
        }
        return ""
    }

    func paletteEntries(_ app: DPNode) -> [DPPaletteEntry] {
        var out: [DPPaletteEntry] = []
        for p in app.children where p.kind == "place" {
            out.append(DPPaletteEntry(kind: .places, label: p.attrs["label"] ?? "", hint: "", target: .place(app: app.id, place: p.id)))
        }
        for c in allNodes("collection") where c.attrs["derive"] == nil && c.nestedField == nil {
            let hint = partName(c)
            for it in c.items {
                let t = it.words(c.titleField?.name ?? "title")
                if !t.isEmpty { out.append(DPPaletteEntry(kind: .records, label: t, hint: hint, target: .record(it.id))) }
            }
        }
        for a in allNodes("action") {
            guard let label = a.attrs["label"] else { continue }
            var inTip = false
            var p = a.parent
            var col: DPNode?
            while let x = p { if x.kind == "tip" { inTip = true }; if col == nil, x.kind == "collection" { col = x }; p = x.parent }
            if inTip || a.parent?.kind == "field" { continue }
            guard let col else {
                out.append(DPPaletteEntry(kind: .actions, label: label, hint: partName(a), target: .action(a.id, item: nil)))
                continue
            }
            if col.nestedField != nil { continue }
            if a.attrs["for"] == "item" {
                guard let od = col.parent, od.kind == "overview-detail", let open = col.items.first(where: { $0.id == od.attrs["open"] }), offers(a, on: open) else { continue }
                let t = open.words(col.titleField?.name ?? "title")
                out.append(DPPaletteEntry(kind: .actions, label: "\(label): \(t.isEmpty ? "–" : t)", hint: partName(col), target: .action(a.id, item: open.id)))
                continue
            }
            out.append(DPPaletteEntry(kind: .actions, label: label, hint: partName(col), target: .action(a.id, item: nil)))
        }
        return out
    }

    /// rankOf() in parts.js: the label starts with it, a word does, it holds
    /// it, or holds every word of it.
    static func paletteRank(_ label: String, _ q: String) -> Int {
        guard !q.isEmpty else { return 1 }
        let l = label.lowercased()
        if l.hasPrefix(q) { return 4 }
        if l.split(whereSeparator: { $0.isWhitespace || $0 == ":" || $0 == "—" || $0 == "-" }).contains(where: { $0.hasPrefix(q) }) { return 3 }
        if l.contains(q) { return 2 }
        let ws = q.split(whereSeparator: { $0.isWhitespace })
        return ws.count > 1 && ws.allSatisfy { l.contains($0) } ? 1 : 0
    }

    /// What the palette lists for what is typed: places, records, actions,
    /// the best first in each, a few records until something is typed.
    static func paletteResults(_ entries: [DPPaletteEntry], query: String) -> [DPPaletteEntry] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        var out: [DPPaletteEntry] = []
        for kind in [DPPaletteEntry.Kind.places, .records, .actions] {
            let cap = kind == .records ? (q.isEmpty ? 6 : 40) : 12
            let hits = entries.enumerated().compactMap { i, e -> (Int, Int, DPPaletteEntry)? in
                guard e.kind == kind else { return nil }
                let r = paletteRank(e.label, q)
                return r > 0 ? (r, i, e) : nil
            }.sorted { $0.0 != $1.0 ? $0.0 > $1.0 : $0.1 < $1.1 }.prefix(cap)
            out += hits.map(\.2)
        }
        return out
    }

    /// An entry chosen: go to the place, open the record where it is, or run
    /// the action. The palette closes first.
    func runPalette(_ e: DPPaletteEntry) {
        paletteQuery = nil
        switch e.target {
        case let .place(app, place):
            setAttr(app, "current", place, look: true)
        case let .record(id):
            guard let it = item(id), let c = collection(of: it) else { return }
            reveal(c)
            if let od = c.parent, od.kind == "overview-detail" { setAttr(od.id, "open", it.id, look: true) }
        case let .action(id, itemID):
            guard let a = node(id) else { return }
            run(a, on: itemID.flatMap { item($0) })
        }
    }

    // MARK: the tour

    /// The part a tip points at, by its `for`.
    func tipTarget(_ tip: DPNode) -> DPNode? {
        guard let f = tip.attrs["for"] else { return nil }
        return element(htmlID: f.hasPrefix("#") ? String(f.dropFirst()) : f)
    }

    /// A tour's tips that point at something on the page, in order.
    func tips(of tour: DPNode) -> [DPNode] {
        tour.children.filter { t in
            guard t.kind == "tip", let f = t.attrs["for"] else { return false }
            let id = f.hasPrefix("#") ? String(f.dropFirst()) : f
            return element(htmlID: id) != nil || pageIDs.contains(id)
        }
    }

    /// showTip() in parts.js: the tip's part is brought where it can be seen
    /// (its place or tab made current) and the tip shows.
    func showTip(_ tour: DPNode, _ i: Int) {
        let list = tips(of: tour)
        guard !list.isEmpty else { endTour(tour, file: false); return }
        let at = min(max(i, 0), list.count - 1)
        if let target = tipTarget(list[at]) { reveal(target) }
        touring = DPTouring(tour: tour.id, at: at)
    }

    /// Done or Skip: the tour ends, and is seen (a look, each person's own).
    func endTour(_ tour: DPNode, file: Bool) {
        if touring?.tour == tour.id { touring = nil }
        if file, tour.attrs["seen"] == nil { setAttr(tour.id, "seen", "", look: true) }
    }

    /// Show the tour again: `seen` taken back, so it starts once more.
    func tourAgain(_ tour: DPNode) {
        setAttr(tour.id, "seen", nil, look: true)
    }
}

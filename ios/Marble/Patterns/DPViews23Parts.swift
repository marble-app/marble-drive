import AVKit
import MapKit
import SwiftUI
import UniformTypeIdentifiers

// DPML 2.3's parts drawn natively: a thread's replies, folds, anchors and
// suggestions; reactions; a place with its map; code; files, sounds and
// films; values suggested as a person types; the tour; and the palette.
// The logic each files is in DPParts.swift, the same ops the web kit's
// views.js, space.js and parts.js file.

// MARK: a thread's message

/// One message where its thread draws it: nested under what it answers,
/// what it is about over its words (a thread's first message), the reactions
/// given under them, and React, Reply and Resolve. A resolved thread's first
/// message is one line, with who resolved it and Reopen.
struct DPThreadMessage: View {
    let node: DPNode
    let entry: DPThreadEntry
    let fields: DPThreadFields
    let replies: Int
    var composing: FocusState<Bool>.Binding
    @Environment(DPDocument.self) private var doc
    @Environment(\.dpScrollTo) private var scrollTo

    private var it: DPItem { entry.item }
    private var words: String { it.words(node.titleField?.name ?? "title") }
    private var canAdd: Bool { node.attrs["add"] != nil && node.attrs["derive"] == nil }
    private var indent: CGFloat { [0, 22, 40, 54][min(entry.depth, 3)] }

    var body: some View {
        if entry.isRoot && doc.isFolded(it, fields) { fold } else { message }
    }

    private var fold: some View {
        let who = doc.resolvedBy(it, in: node, fields)
        return VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(who.map { "Resolved by \($0)" } ?? "Resolved").fontWeight(.medium).foregroundStyle(DPStyle.ink)
                if replies > 0 { Text(replies == 1 ? "1 reply" : "\(replies) replies").foregroundStyle(DPStyle.faint).monospacedDigit() }
                Spacer(minLength: 8)
                Button("Reopen") { doc.reopen(it, in: node) }
                    .buttonStyle(.bordered)
                    .tint(DPStyle.ink)
            }
            Text(DPDocument.snip(words, 90)).foregroundStyle(DPStyle.muted).lineLimit(1)
        }
        .font(.footnote)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DPStyle.line, lineWidth: 1))
        .accessibilityElement(children: .contain)
    }

    private var message: some View {
        let mine = doc.isMine(it, fields)
        // In a thread of replies every message sits on the left; a plain
        // conversation puts the person's own on the right.
        let right = mine && !fields.threads
        let about: String? = {
            guard entry.isRoot, let of = fields.on, let an = entry.anchor, it.attrs[of.name] == an, doc.threadOn[node.id] == nil else { return nil }
            return an
        }()
        return HStack(spacing: 0) {
            if right { Spacer(minLength: 40) }
            VStack(alignment: right ? .trailing : .leading, spacing: 4) {
                if let about, let of = fields.on {
                    Button {
                        doc.showComments(on: about, in: node)
                        scrollTo?(about)
                    } label: {
                        Text("On “\(DPDocument.snip(doc.anchorWords(of, about), 56))”")
                            .font(.caption)
                            .foregroundStyle(DPStyle.muted)
                            .multilineTextAlignment(.leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Shows only the comments on it")
                }
                HStack(spacing: 6) {
                    Text(doc.author(it, fields)).font(.caption.weight(.semibold))
                    if let t = fields.time, let v = it.attrs[t.name] { Text(DPDerive.ago(v)).font(.caption) }
                }
                .foregroundStyle(DPStyle.muted)
                Text(words)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(mine ? DPStyle.accentSoft : DPStyle.paper2, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .multilineTextAlignment(right ? .trailing : .leading)
                ForEach(fields.reactions) { f in
                    if !DPReactions.parse(it.attrs[f.name]).isEmpty { DPReactionChips(field: f, item: it, all: false) }
                }
                actions
            }
            if !right { Spacer(minLength: fields.threads ? 16 : 40) }
        }
        .padding(.leading, indent)
        .contextMenu {
            if node.attrs["removable"] != nil, node.attrs["derive"] == nil { Button("Remove", role: .destructive) { doc.remove(it) } }
        }
    }

    /// React (a menu of the reactions, the person's own ticked), Reply and
    /// Resolve (a thread's first message).
    @ViewBuilder private var actions: some View {
        let reply = fields.reply != nil && canAdd
        let resolve = fields.resolve != nil && entry.isRoot
        if !fields.reactions.isEmpty || reply || resolve {
            HStack(spacing: 14) {
                ForEach(fields.reactions) { f in
                    Menu {
                        ForEach(f.options) { o in
                            Button { doc.toggleReaction(it, f, o.value) } label: {
                                if let me = doc.me, DPReactions.people(it.attrs[f.name], o.value).contains(me) {
                                    Label(o.label, systemImage: "checkmark")
                                } else {
                                    Text(o.label)
                                }
                            }
                        }
                    } label: {
                        Label(fields.reactions.count > 1 ? f.label : "React", systemImage: "face.smiling")
                    }
                }
                if reply {
                    Button {
                        doc.reply(to: it, in: node)
                        composing.wrappedValue = true
                    } label: { Label("Reply", systemImage: "arrowshape.turn.up.left") }
                }
                if resolve {
                    Button { doc.resolve(it, in: node) } label: { Label("Resolve", systemImage: "checkmark") }
                }
            }
            .font(.caption)
            .labelStyle(.titleAndIcon)
            .buttonStyle(.borderless)
            .tint(DPStyle.muted)
            // Short words that never cut off ("Re…"), however narrow the message.
            .fixedSize()
            .foregroundStyle(DPStyle.muted)
            .frame(minHeight: 30)
        }
    }
}

/// Over a thread showing one part's comments: how many, on what, and Show all.
struct DPThreadOnBar: View {
    let node: DPNode
    let field: DPField
    let anchor: String
    let count: Int
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let on = "“\(DPDocument.snip(doc.anchorWords(field, anchor), 60))”"
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(count == 0 ? "No comments yet on \(on)" : "\(count) \(count == 1 ? "comment" : "comments") on \(on)")
                .foregroundStyle(DPStyle.muted)
            Spacer(minLength: 8)
            Button("Show all") { doc.showComments(on: nil, in: node) }
                .buttonStyle(.bordered)
                .tint(DPStyle.ink)
        }
        .font(.footnote)
    }
}

/// A thread's composer: what the message answers or is about, the thread's
/// suggestions (`dp-suggest for`), and the words. Sending files one insert
/// and hands on the thread's `run`.
struct DPThreadComposer: View {
    let node: DPNode
    let fields: DPThreadFields
    let placeholder: String
    var composing: FocusState<Bool>.Binding
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""

    private var replyItem: DPItem? {
        guard fields.reply != nil, let k = doc.replyTo[node.id] else { return nil }
        return node.items.first { $0.refKey == k || $0.id == k }
    }
    private var suggestions: [DPNode] {
        guard let id = node.attrs["id"] else { return [] }
        return doc.allNodes("suggest").filter { $0.attrs["for"] == "#" + id && doc.shows($0) }
    }
    /// The blocks a comment may be about, when the thread's on-by is an anchor.
    private var blocks: [DPNode] {
        guard fields.on?.type == "anchor" else { return [] }
        return doc.allNodes("document").flatMap { $0.children.filter { !($0.text ?? "").isEmpty } }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            line
            ForEach(suggestions) { s in
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(s.options) { o in
                            Button {
                                if s.attrs["send"] != nil { doc.send(o.value, in: node) } else { draft = o.value; composing.wrappedValue = true }
                            } label: {
                                Text(o.label.isEmpty ? o.value : o.label)
                                    .font(.footnote)
                                    .foregroundStyle(DPStyle.ink)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(DPStyle.card, in: Capsule())
                                    .overlay(Capsule().strokeBorder(DPStyle.line, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(s.attrs["label"] ?? "Suggestions")
            }
            HStack(alignment: .bottom, spacing: 8) {
                if !blocks.isEmpty {
                    Menu {
                        ForEach(blocks) { b in
                            Button(DPDocument.snip(b.text ?? "", 48)) {
                                doc.threadOn[node.id] = b.id
                                doc.replyTo[node.id] = nil
                                composing.wrappedValue = true
                            }
                        }
                    } label: {
                        Image(systemName: "text.quote").font(.title3).foregroundStyle(DPStyle.muted).frame(width: 36, height: 36)
                    }
                    .accessibilityLabel("Comment on a part")
                }
                TextField(prompt, text: $draft, axis: .vertical)
                    .lineLimit(1...5)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .focused(composing)
                    #if os(iOS)
                    .submitLabel(.send)
                    #endif
                    .onSubmit(send)
                Button(action: send) { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityLabel("Send")
            }
        }
        .padding(.top, 4)
    }

    private var prompt: String {
        guard let r = replyItem else { return placeholder }
        let who = doc.author(r, fields)
        return "Reply to \(who.isEmpty ? "this" : who)"
    }

    /// Replying to whom, or which part the new comment is about, and the way out.
    @ViewBuilder private var line: some View {
        if let r = replyItem {
            let who = doc.author(r, fields)
            let words = DPDocument.snip(r.words(node.titleField?.name ?? "title"), 60)
            lineRow("Replying to \(who.isEmpty ? "" : who + ": ")“\(words)”", cancel: "Stop replying") { doc.replyTo[node.id] = nil }
        } else if let of = fields.on, let on = doc.threadOn[node.id] {
            lineRow("On “\(DPDocument.snip(doc.anchorWords(of, on), 60))”", cancel: "Show all comments") { doc.showComments(on: nil, in: node) }
        }
    }

    private func lineRow(_ words: String, cancel: String, _ action: @escaping () -> Void) -> some View {
        HStack(spacing: 6) {
            Text(words).lineLimit(1).truncationMode(.tail)
            Spacer(minLength: 4)
            Button(action: action) { Image(systemName: "xmark").font(.footnote.weight(.semibold)).frame(width: 32, height: 32) }
                .buttonStyle(.plain)
                .accessibilityLabel(cancel)
        }
        .font(.footnote)
        .foregroundStyle(DPStyle.muted)
    }

    private func send() {
        let w = draft
        draft = ""
        doc.send(w, in: node)
    }
}

// MARK: comments on a document's blocks

/// A writing surface whose blocks a thread comments on (`on-by` an anchor
/// field): each commented block has a mark with its count beside it, and
/// pressing the mark shows only those comments. Otherwise the plain surface.
struct DPDocumentWithComments: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let ids = Set(node.children.map(\.id))
        let marked = doc.anchorThreads().filter { t in t.counts.keys.contains { ids.contains($0) } }
        if marked.isEmpty {
            DPDocumentEditView(node: node)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(node.children) { b in
                    let hit = marked.first { $0.counts[b.id] != nil }
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        DPBlockField(block: b)
                        if let hit { DPCommentMark(thread: hit.thread, anchor: b.id, count: hit.counts[b.id] ?? 0) }
                    }
                    .id(b.id)
                }
                Button {
                    doc.perform([.insert(parentID: node.id, beforeID: nil, html: DPHTML.write(DPElement(tag: "p", attrs: [("data-marble-id", doc.newID())])))])
                } label: {
                    Label("New paragraph", systemImage: "plus").font(.subheadline)
                }
                .foregroundStyle(DPStyle.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// How many comments a part has; pressed, the thread shows only those.
struct DPCommentMark: View {
    let thread: DPNode
    let anchor: String
    let count: Int
    @Environment(DPDocument.self) private var doc
    @Environment(\.dpScrollTo) private var scrollTo

    var body: some View {
        let on = doc.threadOn[thread.id] == anchor
        Button {
            doc.showComments(on: anchor, in: thread)
            if doc.threadOn[thread.id] != nil { scrollTo?(thread.id) }
        } label: {
            HStack(spacing: 3) {
                Image(systemName: "bubble.left")
                Text("\(count)").monospacedDigit()
            }
            .font(.footnote)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .foregroundStyle(on ? DPStyle.paper : DPStyle.muted)
            .background(on ? DPStyle.ink : DPStyle.card, in: Capsule())
            .overlay(Capsule().strokeBorder(on ? DPStyle.ink : DPStyle.line, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(count == 1 ? "1 comment" : "\(count) comments")
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

// MARK: reactions

/// A reactions field: a chip per reaction with how many gave it, the
/// person's own marked; a press adds theirs or takes it back. In a thread
/// only the reactions given are shown (React offers the rest).
struct DPReactionChips: View {
    let field: DPField
    let item: DPItem
    var all = true
    @Environment(DPDocument.self) private var doc

    var body: some View {
        let given = DPReactions.parse(item.attrs[field.name])
        let shown = field.options.filter { o in all || given.contains { $0.0 == o.value } }
        DPFlow(spacing: 6) {
            ForEach(shown) { o in
                let who = given.first { $0.0 == o.value }?.1 ?? []
                let mine = doc.me.map { who.contains($0) } ?? false
                Button { doc.toggleReaction(item, field, o.value) } label: {
                    HStack(spacing: 4) {
                        Text(o.label)
                        if !who.isEmpty { Text("\(who.count)").monospacedDigit().foregroundStyle(mine ? DPStyle.accent : DPStyle.muted) }
                    }
                    .font(.footnote)
                    .foregroundStyle(mine ? DPStyle.accent : (who.isEmpty ? DPStyle.muted : DPStyle.ink))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(mine ? DPStyle.accentSoft : DPStyle.card, in: Capsule())
                    .overlay(Capsule().strokeBorder(mine ? DPStyle.accent : DPStyle.line, style: StrokeStyle(lineWidth: 1, dash: who.isEmpty ? [3, 2] : [])))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(who.isEmpty ? "\(o.label), 0" : "\(o.label), \(who.count): \(who.joined(separator: ", "))")
                .accessibilityAddTraits(mine ? .isSelected : [])
            }
        }
    }
}

// MARK: an anchor

/// What a comment is about: the block's (or part's) words.
struct DPAnchorChip: View {
    let id: String?
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if let id, !id.isEmpty {
            let w = doc.anchorText(id) ?? ""
            Text(DPDocument.snip(w.isEmpty ? "A part no longer here" : w, 32))
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(DPStyle.paper3, in: Capsule())
        }
    }
}

// MARK: a place

/// Two numbers, latitude and longitude, filed as "lat,lng" once both make a
/// place (both empty clears it), over a small map of where it is.
struct DPPlaceEditor: View {
    let item: DPItem
    let field: DPField
    @Environment(DPDocument.self) private var doc
    @State private var lat = ""
    @State private var lng = ""
    @FocusState private var focus: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                number("Latitude", $lat, 0)
                number("Longitude", $lng, 1)
            }
            if let p = DPPlaceField.parse(item.attrs[field.name]) {
                DPPlaceMap(lat: p.lat, lng: p.lng, title: item.words(doc.collection(of: item)?.titleField?.name ?? "title"))
                    .frame(height: 150)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DPStyle.line, lineWidth: 1))
            }
        }
        .onAppear(perform: load)
        .onChange(of: item.attrs[field.name]) { _, _ in if focus == nil { load() } }
        .onChange(of: focus) { _, now in if now == nil { file() } }
    }

    private func number(_ label: String, _ text: Binding<String>, _ i: Int) -> some View {
        TextField(label, text: text)
            .focused($focus, equals: i)
            .monospacedDigit()
            .padding(8)
            .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            #if os(iOS)
            .keyboardType(.numbersAndPunctuation)
            #endif
            .onSubmit(file)
            .accessibilityLabel("\(field.label), \(label.lowercased())")
    }

    private func load() {
        let p = DPPlaceField.parse(item.attrs[field.name])
        lat = p.map { DPExpr.jsNumber($0.lat) } ?? ""
        lng = p.map { DPExpr.jsNumber($0.lng) } ?? ""
    }

    private func file() {
        if lat.trimmingCharacters(in: .whitespaces).isEmpty && lng.trimmingCharacters(in: .whitespaces).isEmpty {
            doc.setAttr(item.id, field.name, nil)
        } else if let v = DPPlaceField.value(lat: lat, lng: lng) {
            doc.setAttr(item.id, field.name, v)
        } else if focus == nil, !lat.isEmpty, !lng.isEmpty {
            load()
        }
    }
}

/// Where a place is, on a map that does not move: a pin and the streets
/// around it. A new place moves the same map there (a new map each time
/// would load MapKit again).
struct DPPlaceMap: View {
    let lat: Double
    let lng: Double
    let title: String
    @State private var position: MapCameraPosition

    init(lat: Double, lng: Double, title: String) {
        self.lat = lat
        self.lng = lng
        self.title = title
        _position = State(initialValue: Self.around(lat, lng))
    }

    private static func around(_ lat: Double, _ lng: Double) -> MapCameraPosition {
        .region(MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: lat, longitude: lng), latitudinalMeters: 1400, longitudinalMeters: 1400))
    }

    var body: some View {
        Map(position: $position, interactionModes: []) {
            Marker(title, coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng)).tint(DPStyle.accent)
        }
        .onChange(of: [lat, lng]) { _, ll in position = Self.around(ll[0], ll[1]) }
        .accessibilityLabel("Map of \(title.isEmpty ? "the place" : title)")
    }
}

// MARK: code

/// A code field's first line, in a row.
struct DPCodeLine: View {
    let text: String
    var body: some View {
        Text(text.split(separator: "\n", omittingEmptySubsequences: false).first.map(String.init) ?? "")
            .monospaced()
            .lineLimit(1)
    }
}

/// Code in a monospace face with its line numbers, lines kept whole (it
/// scrolls sideways); pressed, a monospace editor where Tab indents two
/// spaces (Shift-Tab takes them back), filed with setText when the person
/// leaves it. `lang` names the language.
struct DPCodeEditor: View {
    let item: DPItem
    let field: DPField
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    @State private var editing = false
    @State private var selection: TextSelection?
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let lang = field.attrs["lang"], !lang.isEmpty {
                Text(lang).font(.caption.monospaced()).foregroundStyle(DPStyle.muted)
            }
            if editing || focused || item.words(field.name).isEmpty {
                TextField(field.label, text: $draft, selection: $selection, axis: .vertical)
                    .font(.system(.footnote, design: .monospaced))
                    .lineLimit(4...24)
                    .focused($focused)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()
                    .onKeyPress(keys: [.tab], phases: .down) { press in
                        indent(back: press.modifiers.contains(.shift))
                        return .handled
                    }
                    .onAppear { draft = item.words(field.name) }
                    .onChange(of: focused) { _, now in
                        if !now { doc.setWords(item, field, draft); editing = false }
                    }
            } else {
                lines
                    .contentShape(Rectangle())
                    .onTapGesture {
                        draft = item.words(field.name)
                        editing = true
                        DispatchQueue.main.async { focused = true }
                    }
                    .accessibilityAddTraits(.isButton)
                    .accessibilityHint("Double-tap to edit")
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
    }

    private var lines: some View {
        let ls = item.words(field.name).split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 10) {
                Text((1...max(ls.count, 1)).map(String.init).joined(separator: "\n"))
                    .multilineTextAlignment(.trailing)
                    .foregroundStyle(DPStyle.faint)
                    .accessibilityHidden(true)
                Text(ls.joined(separator: "\n"))
                    .foregroundStyle(DPStyle.ink)
                    .fixedSize()
            }
            .font(.system(.footnote, design: .monospaced))
        }
    }

    /// Tab: two spaces where the caret is; Shift-Tab: up to two taken from the line's start.
    private func indent(back: Bool) {
        var at = draft.endIndex..<draft.endIndex
        if let s = selection, case let .selection(r) = s.indices { at = r }
        let lo = draft.distance(from: draft.startIndex, to: at.lowerBound)
        if back {
            let lineStart = draft[..<at.lowerBound].lastIndex(of: "\n").map { draft.index(after: $0) } ?? draft.startIndex
            let ls = draft.distance(from: draft.startIndex, to: lineStart)
            let cut = draft[lineStart...].prefix(2).prefix { $0 == " " }.count
            guard cut > 0 else { return }
            draft.removeSubrange(lineStart..<draft.index(lineStart, offsetBy: cut))
            selection = TextSelection(insertionPoint: draft.index(draft.startIndex, offsetBy: max(ls, lo - cut)))
        } else {
            draft.replaceSubrange(at, with: "  ")
            selection = TextSelection(insertionPoint: draft.index(draft.startIndex, offsetBy: lo + 2))
        }
    }
}

// MARK: files, sounds and films

extension Notification.Name {
    /// A sound starts somewhere on the page (its object is what plays it):
    /// every other player stops, so one plays at a time.
    static let dpSoundStarts = Notification.Name("DPSoundStarts")
}

/// One sound at a time, from any row or detail: what plays is a record's
/// "id/field". A player view starting stops it, and it stops a player view.
@Observable
final class DPAudio {
    static let shared = DPAudio()
    private(set) var playing: String?
    @ObservationIgnored private var player: AVPlayer?
    @ObservationIgnored private var ended: NSObjectProtocol?

    init() {
        _ = NotificationCenter.default.addObserver(forName: .dpSoundStarts, object: nil, queue: .main) { [weak self] n in
            guard let self, (n.object as AnyObject?) !== self, self.playing != nil else { return }
            self.player?.pause()
            self.playing = nil
        }
    }

    func toggle(_ key: String, url: URL?) {
        if playing == key { player?.pause(); playing = nil; return }
        player?.pause()
        guard let url else { playing = nil; return }
        #if os(iOS)
        try? AVAudioSession.sharedInstance().setCategory(.playback)
        #endif
        let p = AVPlayer(url: url)
        player = p
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ended = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: p.currentItem, queue: .main) { [weak self] _ in
            self?.playing = nil
        }
        NotificationCenter.default.post(name: .dpSoundStarts, object: self)
        p.play()
        playing = key
    }
}

/// A file, sound or film in a row: its name; a sound plays from it, a file
/// or film opens.
struct DPMediaChip: View {
    let field: DPField
    let item: DPItem
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if let m = item.media[field.name], !m.src.isEmpty {
            let name = DPDocument.fileName(m.src)
            if field.type == "audio" {
                let key = item.id + "/" + field.name
                let on = DPAudio.shared.playing == key
                Button { DPAudio.shared.toggle(key, url: doc.resolve(m.src)) } label: {
                    chip(name, symbol: on ? "pause.fill" : "play.fill")
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(on ? "Pause" : "Play") \(name)")
            } else if let url = doc.resolve(m.src) {
                Link(destination: url) { chip(name, symbol: field.type == "video" ? "film" : "doc") }
            } else {
                chip(name, symbol: "doc")
            }
        }
    }

    private func chip(_ name: String, symbol: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: symbol).imageScale(.small)
            Text(name).lineLimit(1)
        }
        .padding(.horizontal, 7)
        .padding(.vertical, 2)
        .background(DPStyle.paper3, in: Capsule())
    }
}

/// A file, sound or film in a detail: what it holds now (a film plays in
/// place, a sound from its button, a file opens), and Choose, which sends
/// the file to the drive beside the app (through the page, on a live page)
/// and files the element pointing at it. With nowhere to send it (the
/// gallery) the file stays on the phone and the op is filed all the same.
struct DPMediaEditor: View {
    let field: DPField
    let item: DPItem
    @Environment(DPDocument.self) private var doc
    @State private var choosing = false
    @State private var sending: String?
    @State private var failed: String?

    private var kind: String { field.type == "audio" ? "sound" : field.type == "video" ? "film" : "file" }
    private var types: [UTType] {
        switch field.type {
        case "audio": return [.audio]
        case "video": return [.movie, .video]
        default: return [.item]
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let m = item.media[field.name], !m.src.isEmpty {
                let name = DPDocument.fileName(m.src)
                switch field.type {
                case "video":
                    if let url = doc.resolve(m.src) { DPFilm(url: url).frame(height: 200).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous)) }
                    Text(name).font(.footnote).foregroundStyle(DPStyle.muted)
                case "audio":
                    let key = item.id + "/" + field.name
                    let on = DPAudio.shared.playing == key
                    HStack(spacing: 10) {
                        Button { DPAudio.shared.toggle(key, url: doc.resolve(m.src)) } label: {
                            Image(systemName: on ? "pause.circle.fill" : "play.circle.fill").font(.system(size: 34)).foregroundStyle(DPStyle.accent)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(on ? "Pause" : "Play") \(name)")
                        Text(name).foregroundStyle(DPStyle.ink)
                    }
                default:
                    if let url = doc.resolve(m.src) {
                        Link(destination: url) { Label(name, systemImage: "doc") }
                    } else {
                        Label(name, systemImage: "doc")
                    }
                }
            } else {
                Text("None yet").foregroundStyle(DPStyle.muted)
            }
            HStack(spacing: 10) {
                Button(item.media[field.name] == nil ? "Choose a \(kind)" : "Replace the \(kind)") { choosing = true }
                    .buttonStyle(.bordered)
                    .tint(DPStyle.ink)
                    .disabled(sending != nil)
                if let sending { Text(sending).font(.footnote).foregroundStyle(DPStyle.muted) }
            }
            if let failed { Text(failed).font(.footnote).foregroundStyle(Color(dpLight: 0xB3261E, dpDark: 0xF2B8B5)) }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: types) { result in
            if case let .success(url) = result { take(url) }
        }
    }

    private func take(_ url: URL) {
        let name = url.lastPathComponent
        failed = nil
        Task { @MainActor in
            let open = url.startAccessingSecurityScopedResource()
            defer { if open { url.stopAccessingSecurityScopedResource() } }
            do {
                let href: String
                if let up = doc.sink as? DPMediaUploader {
                    sending = "Sending \(name)…"
                    href = try await up.upload(url, name: name)
                } else {
                    href = try DPMediaFiles.keep(url, name: name).absoluteString
                }
                sending = nil
                doc.setMedia(item, field, href: href, name: name)
            } catch {
                sending = nil
                failed = "Couldn't send \(name): \(error.localizedDescription)"
            }
        }
    }
}

/// A film that plays where it is shown.
struct DPFilm: View {
    let url: URL
    @State private var player: AVPlayer?
    var body: some View {
        VideoPlayer(player: player)
            .task(id: url) { player = AVPlayer(url: url) }
    }
}

/// Files kept on the phone when there is no drive to send them to.
enum DPMediaFiles {
    static func keep(_ url: URL, name: String) throws -> URL {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("dpml-media", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let to = dir.appendingPathComponent(name)
        if FileManager.default.fileExists(atPath: to.path) { try FileManager.default.removeItem(at: to) }
        try FileManager.default.copyItem(at: url, to: to)
        return to
    }
}

// MARK: values suggested as a person types

/// A text field with `suggest`: up to six values from `#col.field` (or
/// `#col`'s titles) that hold what is typed, under the field; choosing one
/// puts it in and files it as typing does. `key` names the field on the
/// document (a record's "id/field", a form field's id), where what is typed
/// is kept while the list shows.
struct DPSuggestField: View {
    let key: String
    let value: String
    let spec: String
    let placeholder: String
    let commit: (String) -> Void
    @Environment(DPDocument.self) private var doc
    @State private var draft = ""
    @FocusState private var focused: Bool

    var body: some View {
        let typed = doc.suggesting?.key == key ? doc.suggesting?.typed ?? "" : ""
        let values = typed.isEmpty ? [] : doc.suggestValues(spec, typed: typed)
        VStack(alignment: .leading, spacing: 4) {
            TextField(placeholder, text: $draft)
                .focused($focused)
                .padding(8)
                .background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                .onAppear { draft = typed.isEmpty ? value : typed }
                .onChange(of: value) { _, now in if !focused { draft = now } }
                .onChange(of: draft) { _, now in if focused { doc.suggesting = DPSuggesting(key: key, typed: now) } }
                .onChange(of: doc.suggesting) { _, s in if let s, s.key == key, !focused, s.typed != draft { draft = s.typed } }
                .onChange(of: focused) { _, now in
                    if !now {
                        commit(draft)
                        if doc.suggesting?.key == key { doc.suggesting = nil }
                    }
                }
                .onSubmit { commit(draft) }
            if !values.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(values.enumerated()), id: \.element) { i, v in
                        if i > 0 { Divider().padding(.leading, 12) }
                        Button { choose(v) } label: {
                            Text(v).foregroundStyle(DPStyle.ink).frame(maxWidth: .infinity, minHeight: 40, alignment: .leading).padding(.horizontal, 12).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .dpCard()
                .accessibilityElement(children: .contain)
                .accessibilityLabel("Suggestions")
            }
        }
    }

    private func choose(_ v: String) {
        draft = v
        doc.suggesting = nil
        commit(v)
        focused = false
    }
}

// MARK: the tour

/// Where each part with an HTML id is drawn, so a tip can point at it.
struct DPTourAnchorKey: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

private struct DPTourHostedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    /// A tour host is already drawing over this part.
    var dpTourHosted: Bool {
        get { self[DPTourHostedKey.self] }
        set { self[DPTourHostedKey.self] = newValue }
    }
}

extension View {
    /// A part a tip may point at, by its HTML id. It adds to the parts drawn
    /// inside it: a plain anchorPreference would replace them, so a part
    /// inside another node (a list in an overview-detail) would be lost.
    func dpTourTarget(_ id: String?) -> some View {
        transformAnchorPreference(key: DPTourAnchorKey.self, value: .bounds) { value, a in
            if let id { value[id] = a }
        }
    }
}

/// Draws the tour's tip over what it holds (a page, or an app's place),
/// next to the part the tip points at, and brings that part into view.
/// `place`: an app's place, which shows the tour only while it is current.
struct DPTourHost: ViewModifier {
    var place: DPNode? = nil
    var scrollTo: ((String) -> Void)? = nil
    @Environment(DPDocument.self) private var doc
    @Environment(\.dpTourHosted) private var hosted

    private var here: Bool {
        guard let place, let app = place.parent, app.kind == "app" else { return true }
        return doc.currentPlace(app) === place
    }

    @ViewBuilder func body(content: Content) -> some View {
        if hosted {
            content
        } else {
            content
                .environment(\.dpTourHosted, true)
                .overlayPreferenceValue(DPTourAnchorKey.self) { anchors in
                    GeometryReader { proxy in
                        if let t = doc.touring, here, let tour = doc.node(t.tour) {
                            DPTourCard(tour: tour, at: t.at, anchors: anchors, proxy: proxy)
                        }
                    }
                }
                .task(id: doc.touring) {
                    guard let t = doc.touring, here, let tour = doc.node(t.tour) else { return }
                    let tips = doc.tips(of: tour)
                    guard t.at < tips.count, let target = doc.tipTarget(tips[t.at]) else { return }
                    try? await Task.sleep(for: .milliseconds(120))
                    // A part an overview-detail draws has no place of its own to scroll to: the pattern has.
                    if let od = target.parent, od.kind == "overview-detail" { scrollTo?(od.id) } else { scrollTo?(target.id) }
                }
        }
    }
}

/// A tip: its label, its words, which of how many, Skip the tour, Back and
/// Next (Done on the last), on a card beside its part, which is outlined.
struct DPTourCard: View {
    let tour: DPNode
    let at: Int
    let anchors: [String: Anchor<CGRect>]
    let proxy: GeometryProxy
    @Environment(DPDocument.self) private var doc
    @State private var cardHeight: CGFloat = 150

    /// placeTip() in parts.js: under the part if the card fits there, else
    /// over it, else inside the view at its foot.
    static func place(_ r: CGRect?, card: CGSize, in size: CGSize, top minY: CGFloat, bottom maxY: CGFloat) -> (x: CGFloat, y: CGFloat, side: String) {
        let gap: CGFloat = 12
        let foot = (x: max(8, (size.width - card.width) / 2), y: max(minY + 8, maxY - card.height - 12), side: "inside")
        guard let r, r.maxY > minY, r.minY < maxY else { return foot }
        let vt = max(minY, r.minY), vb = min(maxY, r.maxY)
        var side = "below", top = vb + gap
        if top + card.height > maxY - 8 {
            if vt - gap - card.height >= minY + 8 { side = "above"; top = vt - gap - card.height } else { return foot }
        }
        let cx = (max(0, r.minX) + min(size.width, r.maxX)) / 2
        let left = min(max(cx - card.width / 2, 8), max(8, size.width - card.width - 8))
        return (left, top, side)
    }

    var body: some View {
        let tips = doc.tips(of: tour)
        if at < tips.count {
            let tip = tips[at]
            let id = (tip.attrs["for"] ?? "").hasPrefix("#") ? String((tip.attrs["for"] ?? "").dropFirst()) : (tip.attrs["for"] ?? "")
            let r = anchors[id].map { proxy[$0] }
            // The reader's own space is already inside the bars: a part under
            // the bar (scrolled up) has a y below 0.
            let size = proxy.size
            let minY: CGFloat = 0, maxY = size.height
            let w = min(320, size.width - 16)
            let spot = Self.place(r, card: CGSize(width: w, height: cardHeight), in: size, top: minY, bottom: maxY)
            ZStack(alignment: .topLeading) {
                if let r, spot.side != "inside" || r.height < size.height {
                    let v = CGRect(x: max(r.minX, 2), y: max(r.minY, minY + 2), width: min(r.maxX, size.width - 2) - max(r.minX, 2), height: min(r.maxY, maxY - 2) - max(r.minY, minY + 2))
                    if v.width > 0, v.height > 0 {
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .strokeBorder(DPStyle.accent, lineWidth: 2)
                            .frame(width: v.width + 8, height: v.height + 8)
                            .offset(x: v.minX - 4, y: v.minY - 4)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
                card(tip, index: at, count: tips.count)
                    .frame(width: w)
                    .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { cardHeight = $0 }
                    .offset(x: spot.x, y: spot.y)
            }
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            .animation(.snappy, value: at)
        }
    }

    private func card(_ tip: DPNode, index: Int, count: Int) -> some View {
        let last = index == count - 1
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                if let label = tip.attrs["label"] { Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(DPStyle.ink) }
                Spacer(minLength: 8)
                Text("\(index + 1) of \(count)").font(.footnote).foregroundStyle(DPStyle.muted).monospacedDigit()
            }
            Text(tip.text ?? "").font(.subheadline).foregroundStyle(DPStyle.ink).fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                Button("Skip the tour") { doc.endTour(tour, file: true) }
                    .font(.footnote)
                    .foregroundStyle(DPStyle.muted)
                    .buttonStyle(.plain)
                    .frame(minHeight: 36)
                Spacer(minLength: 4)
                if index > 0 {
                    Button("Back") { doc.showTip(tour, index - 1) }.buttonStyle(.bordered).tint(DPStyle.ink)
                }
                Button(last ? "Done" : "Next") { if last { doc.endTour(tour, file: true) } else { doc.showTip(tour, index + 1) } }
                    .buttonStyle(.borderedProminent)
                    .tint(DPStyle.ink)
                    .foregroundStyle(DPStyle.paper)
            }
            .font(.subheadline)
        }
        .padding(14)
        .background(DPStyle.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(DPStyle.line, lineWidth: 1))
        .shadow(color: .black.opacity(0.12), radius: 16, y: 6)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(tip.attrs["label"] ?? "Tour, \(index + 1) of \(count)")
    }
}

/// Where a dp-tour sits: it starts by itself once that part is on screen and
/// nobody has seen it; once seen, Show the tour again.
struct DPTourView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if node.attrs["seen"] != nil {
            Button { doc.tourAgain(node) } label: {
                Text("Show the tour again").underline().font(.footnote).foregroundStyle(DPStyle.muted).frame(minHeight: 44)
            }
            .buttonStyle(.plain)
        } else {
            Color.clear.frame(height: 0)
                .task {
                    // Once the page has settled, so the first tip points at where its part is.
                    try? await Task.sleep(for: .milliseconds(350))
                    if node.attrs["seen"] == nil, doc.touring == nil { doc.showTip(node, 0) }
                }
        }
    }
}

// MARK: the palette

/// The palette's way in: a search button in the bar, ⌘K with a keyboard.
struct DPPaletteButton: View {
    @Environment(DPDocument.self) private var doc

    var body: some View {
        Button { doc.paletteQuery = "" } label: { Image(systemName: "magnifyingglass") }
            .keyboardShortcut("k", modifiers: .command)
            .accessibilityLabel("Search places, records and actions")
    }
}

/// A search over the app's places, every titled record and every action;
/// choosing one goes there or does it. Return chooses the first.
struct DPPaletteSheet: View {
    let app: DPNode
    @Environment(DPDocument.self) private var doc
    @FocusState private var searching: Bool

    var body: some View {
        let q = doc.paletteQuery ?? ""
        let results = DPDocument.paletteResults(doc.paletteEntries(app), query: q)
        NavigationStack {
            List {
                if results.isEmpty {
                    Text("Nothing called “\(q)”.").foregroundStyle(DPStyle.muted)
                }
                ForEach([DPPaletteEntry.Kind.places, .records, .actions], id: \.self) { kind in
                    let rows = results.filter { $0.kind == kind }
                    if !rows.isEmpty {
                        Section(kind.rawValue) {
                            ForEach(rows) { e in
                                Button { doc.runPalette(e) } label: {
                                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                                        Text(e.label).foregroundStyle(DPStyle.ink)
                                        Spacer(minLength: 8)
                                        if !e.hint.isEmpty { Text(e.hint).font(.footnote).foregroundStyle(DPStyle.muted) }
                                    }
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
            }
            .searchable(text: Binding(get: { doc.paletteQuery ?? "" }, set: { if doc.paletteQuery != nil { doc.paletteQuery = $0 } }),
                        placement: .navigationBarDrawer(displayMode: .always), prompt: "Go to a place, a record or an action")
            .searchFocused($searching)
            .onSubmit(of: .search) { if let first = results.first { doc.runPalette(first) } }
            .navigationTitle("Search")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { doc.paletteQuery = nil } } }
            .onAppear { searching = true }
        }
        .presentationDetents([.medium, .large])
    }
}

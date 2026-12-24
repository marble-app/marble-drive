import OSLog
import SwiftUI
import UIKit

// A deck: a page that asks the same question of many things (is this step in
// the workflow, keep this photo, does this row match) says so on one element
// (see "a deck" in native.js), and the app deals the things out as cards, one
// at a time, the way a phone deals with anything one at a time: swipe it
// away. Right, left and up give the answers the page names for them; the
// round buttons along the foot give every answer, Back among them, where a
// thumb rests. What each card is judged against scrolls above it.
//
// Every answer presses the card's own button on the live page, so the page
// files it exactly as a click would, and the card shows the answer at once
// while the page catches up. Where you are in the deck is the first card
// without an answer, so the deck opens where you stopped, on any device.

private let deckLog = Logger(subsystem: "app.marbledrive.Marble", category: "deck")

// MARK: - Ways and sprints

enum DeckWay: String, CaseIterable, Hashable {
    case right, left, up, down

    /// Where a card thrown this way ends up, from where it was let go.
    func offscreen(from: CGSize) -> CGSize {
        switch self {
        case .right: return CGSize(width: 760, height: from.height + 40)
        case .left: return CGSize(width: -760, height: from.height + 40)
        case .up: return CGSize(width: from.width, height: -1100)
        case .down: return CGSize(width: from.width, height: 1100)
        }
    }

    var symbol: String {
        switch self {
        case .right: return "checkmark"
        case .left: return "xmark"
        case .up: return "circle.lefthalf.filled"
        case .down: return "arrow.down"
        }
    }
}

/// How a drag on a card reads: which way it is going, how far along to an
/// answer it is, and whether letting go gives one.
enum DeckSwipe {
    /// Past this, a card let go is answered.
    static let commit: CGFloat = 110
    /// A flick that would carry the card this far is answered too.
    static let fling: CGFloat = 260

    static func way(_ t: CGSize) -> DeckWay? {
        let ax = abs(t.width), ay = abs(t.height)
        if max(ax, ay) < 14 { return nil }
        if ax >= ay * 0.8 { return t.width > 0 ? .right : .left }
        return t.height > 0 ? .down : .up
    }

    static func along(_ t: CGSize, _ way: DeckWay) -> CGFloat {
        switch way {
        case .right: return t.width
        case .left: return -t.width
        case .down: return t.height
        case .up: return -t.height
        }
    }

    /// 0 at rest, 1 where letting go answers.
    static func progress(_ t: CGSize, mapped: Set<DeckWay>) -> (DeckWay, CGFloat)? {
        guard let way = way(t), mapped.contains(way) else { return nil }
        return (way, max(0, min(1, along(t, way) / commit)))
    }

    static func decide(_ t: CGSize, predicted: CGSize, mapped: Set<DeckWay>) -> DeckWay? {
        guard let way = way(t), mapped.contains(way) else { return nil }
        if along(t, way) >= commit { return way }
        if along(t, way) >= 36, along(predicted, way) >= fling { return way }
        return nil
    }
}

/// The deck cut into sprints that grow, each ending where a group ends, so a
/// long sitting starts small. The same cut the page's own focus mode makes.
struct DeckPlan: Equatable {
    let count: Int
    let sprints: [Range<Int>]

    init(groupOf: [Int], ramp: [Int]?) {
        count = groupOf.count
        guard count > 0 else { sprints = []; return }
        guard let ramp, !ramp.isEmpty else { sprints = [0..<count]; return }
        var out: [Range<Int>] = []
        var from = 0, n = 0, i = 0
        while i < count {
            var j = i
            while j < count, groupOf[j] == groupOf[i] { j += 1 }
            n += j - i
            i = j
            if out.count < ramp.count - 1, n >= ramp[out.count] {
                out.append(from..<i)
                from = i
                n = 0
            }
        }
        if from < count {
            // A tail under half the last sprint's length joins the last sprint
            // rather than standing alone.
            if n * 2 < (ramp.last ?? 0), let last = out.last { out[out.count - 1] = last.lowerBound..<count } else { out.append(from..<count) }
        }
        sprints = out
    }

    func sprint(of index: Int) -> Int {
        sprints.firstIndex { $0.contains(index) } ?? max(0, sprints.count - 1)
    }

    func firstOpen(_ answered: (Int) -> Bool) -> Int? {
        (0..<count).first { !answered($0) }
    }

    /// The next card without an answer after this one, else the first.
    func nextOpen(after index: Int, _ answered: (Int) -> Bool) -> Int? {
        if index + 1 < count, let next = ((index + 1)..<count).first(where: { !answered($0) }) { return next }
        return firstOpen(answered)
    }
}

/// A deck's answers as buttons: each with the way that gives it, in the order
/// a thumb meets them (left, up, right, then the rest), or in the page's own
/// order (data-marble-deck-order) when it names one.
struct DeckKeys {
    struct Key: Identifiable, Hashable {
        let choice: DeckChoice
        let way: DeckWay?
        var id: String { choice.v }
        var symbol: String {
            if let way { return way.symbol }
            let words = choice.t.lowercased()
            if words.contains("tell") || words.contains("sure") || words.contains("skip") { return "questionmark" }
            return "circle"
        }
        /// The way a card goes when this button gives its answer.
        var throwWay: DeckWay { way ?? .down }
    }

    let keys: [Key]
    let byWay: [DeckWay: Key]

    /// The deck's answers, or the card's own when it asks its own question.
    /// A way gives an answer only when the card has it.
    init(_ node: PageNode, card: DeckCard? = nil) {
        let choices = card?.ch ?? node.choices ?? []
        var byWay: [DeckWay: Key] = [:]
        var all: [Key] = []
        for choice in choices {
            let way = node.swipe?.first(where: { $0.value == choice.v }).flatMap { DeckWay(rawValue: $0.key) }
            let key = Key(choice: choice, way: way)
            if let way { byWay[way] = key }
            all.append(key)
        }
        let order: [DeckWay?] = [.left, .up, .right, .down]
        let mapped = order.compactMap { way in way.flatMap { byWay[$0] } }
        let thumb = mapped + all.filter { $0.way == nil }
        if let named = node.order, !named.isEmpty {
            let placed = named.compactMap { v in thumb.first { $0.choice.v == v } }
            keys = placed + thumb.filter { key in !placed.contains(key) }
        } else {
            keys = thumb
        }
        self.byWay = byWay
    }

    var mapped: Set<DeckWay> { Set(byWay.keys) }
    func label(_ v: String?) -> String? { v.flatMap { v in keys.first { $0.choice.v == v }?.choice.t } }
    /// More answers than fit as round buttons along the foot: they are laid
    /// out as a grid of their words instead.
    var many: Bool { keys.count > 4 }
}

private func findDeck(_ key: String, in nodes: [PageNode]) -> PageNode? {
    for node in nodes {
        if node.k == "deck", node.key == key { return node }
        if let found = findDeck(key, in: node.c ?? []) { return found }
        for item in node.items ?? [] {
            if let found = findDeck(key, in: item.c ?? []) { return found }
        }
    }
    return nil
}

private func plural(_ n: Int, _ noun: String) -> String { n == 1 ? "1 \(noun)" : "\(n) \(noun)s" }

// MARK: - On the page

/// Where a deck sits on the page: how far along it is, its sprints, and the
/// button that deals it.
struct DeckLauncher: View {
    let node: PageNode
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @State private var open = false

    private var cards: [DeckCard] { node.cards ?? [] }
    private var noun: String { node.noun ?? "card" }

    var body: some View {
        let cards = self.cards
        let plan = DeckPlan(groupOf: cards.map(\.g), ramp: node.ramp)
        let rated = cards.filter { $0.v != nil }.count
        let at = plan.firstOpen { cards[$0].v != nil }
        let sprint = at.map { plan.sprint(of: $0) }
        VStack(alignment: .leading, spacing: Space.m) {
            VStack(alignment: .leading, spacing: Space.xs) {
                Text(heading(rated: rated, sprint: sprint, plan: plan))
                    .font(.doc(.title3, weight: .semibold))
                    .foregroundStyle(theme.ink)
                Text(detail(rated: rated, sprint: sprint, plan: plan, cards: cards))
                    .font(.doc(.subheadline))
                    .foregroundStyle(theme.muted)
                    .monospacedDigit()
                    .fixedSize(horizontal: false, vertical: true)
            }
            if plan.sprints.count > 1 {
                DeckLadder(plan: plan, filled: { cards[$0].v != nil }, current: sprint, height: 6)
            }
            Button {
                open = true
            } label: {
                HStack(spacing: Space.s) {
                    if node.ready != true { ProgressView().controlSize(.small) }
                    Text(buttonWords(rated: rated, sprint: sprint, count: cards.count))
                }
                .font(.body.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 34)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .tint(theme.accent)
            .disabled(node.ready != true || cards.isEmpty)
            .accessibilityIdentifier("deck-open")
        }
        .padding(Space.l)
        .surface(theme.card, line: theme.line)
        .fullScreenCover(isPresented: $open) {
            DeckScreen(key: node.key, engine: engine)
                .environment(\.docTheme, theme)
        }
        .task(id: node.ready == true) {
            // The sample drive can deal the deck by itself (`-MarbleDeck open`),
            // which is how CI photographs it.
            guard engine.isDemo, node.ready == true, !open, UserDefaults.standard.string(forKey: "MarbleDeck") != nil else { return }
            try? await Task.sleep(for: .milliseconds(400))
            open = true
        }
    }

    private func heading(rated: Int, sprint: Int?, plan: DeckPlan) -> String {
        if plan.count == 0 { return "Nothing to rate yet" }
        if rated == plan.count { return "All \(plural(plan.count, noun)) answered" }
        if rated == 0 { return "\(plural(plan.count, noun)) to go through" }
        guard let sprint, plan.sprints.count > 1 else { return "\(rated) of \(plan.count) answered" }
        return "Sprint \(sprint + 1) of \(plan.sprints.count)"
    }

    private func detail(rated: Int, sprint: Int?, plan: DeckPlan, cards: [DeckCard]) -> String {
        let keys = DeckKeys(node)
        let ways = [DeckWay.right, .left, .up].compactMap { way in keys.byWay[way].map { "\(way.rawValue) for \($0.choice.t.lowercased())" } }
        let swipes = (ways.isEmpty ? "" : "Swipe " + ways.joined(separator: ", ") + ". ") + "Swipe down, or select words, to ask what something means."
        if node.ready != true { return "Getting the \(noun)s ready on the page…" }
        if rated == plan.count { return "Every answer is saved in the page. You can look through them again." }
        if rated == 0 {
            let sizes = plan.sprints.map(\.count)
            let lo = sizes.first ?? 0, hi = sizes.max() ?? 0
            let lead = sizes.count < 2 ? "" : lo == hi ? "\(sizes.count) sprints of \(plural(lo, noun)). " : "\(sizes.count) sprints, from \(plural(lo, noun)) up to \(hi). "
            return lead + swipes
        }
        guard let sprint else { return swipes }
        let left = plan.sprints[sprint].filter { cards[$0].v == nil }.count
        return "\(rated) of \(plan.count) answered · \(left) left in this sprint. " + swipes
    }

    private func buttonWords(rated: Int, sprint: Int?, count: Int) -> String {
        if node.ready != true { return "Getting ready" }
        if count > 0, rated == count { return "Look through them" }
        if rated == 0 { return "Start" }
        if let sprint, node.ramp?.isEmpty == false { return "Resume sprint \(sprint + 1)" }
        return "Resume"
    }
}

/// The sprints as one bar, each part as wide as its cards and filled as far
/// as they are answered.
struct DeckLadder: View {
    let plan: DeckPlan
    let filled: (Int) -> Bool
    let current: Int?
    var height: CGFloat = 6
    @Environment(\.docTheme) private var theme

    var body: some View {
        let shares = plan.sprints.map { range in Double(range.filter(filled).count) / Double(max(1, range.count)) }
        GeometryReader { geo in
            let gap: CGFloat = 3
            let room = max(0, geo.size.width - gap * CGFloat(max(0, plan.sprints.count - 1)))
            let total = CGFloat(max(1, plan.count))
            HStack(spacing: gap) {
                ForEach(Array(plan.sprints.enumerated()), id: \.offset) { i, range in
                    let width = room * CGFloat(range.count) / total
                    Capsule()
                        .fill(theme.line)
                        .overlay(alignment: .leading) {
                            Capsule().fill(theme.accent).frame(width: width * shares[i])
                        }
                        .overlay {
                            if i == current { Capsule().strokeBorder(theme.ink.opacity(0.55), lineWidth: 1) }
                        }
                        .frame(width: width)
                }
            }
        }
        .frame(height: height)
        .accessibilityElement()
        .accessibilityLabel("Sprints")
        .accessibilityValue(shares.enumerated().map { "sprint \($0.offset + 1), \(Int(($0.element * 100).rounded())) percent" }.joined(separator: "; "))
    }
}

// MARK: - The deck

/// The deck dealt full screen: what the card is judged against above, the
/// card in the middle, the answers at the foot.
struct DeckScreen: View {
    let key: String
    let engine: PageEngine

    @Environment(\.docTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum Stage: Equatable { case card, rest(Int), done }
    /// An answer given here that the page has not shown yet.
    enum Local: Equatable { case set(String), cleared }
    struct Step: Equatable { let index: Int; let way: DeckWay }
    struct NoteTarget: Identifiable { let key: String; let title: String; let text: String; let ph: String; var id: String { key } }
    struct HelpTarget: Identifiable { let key: String; let title: String; var id: String { key } }
    /// What the sheet over the deck holds: a group's note, a question, or how
    /// to answer a card.
    enum Sheet: Identifiable {
        case note(NoteTarget)
        case ask(DeckAskTopic)
        case help(HelpTarget)
        var id: String {
            switch self {
            case .note(let target): return "note-" + target.key
            case .ask(let topic): return "ask-" + topic.card.key + (topic.selected ?? "")
            case .help(let target): return "help-" + target.key
            }
        }
    }

    @State private var index = 0
    @State private var stage: Stage = .card
    @State private var started = false
    @State private var local: [String: Local] = [:]
    @State private var sentAt: [String: Date] = [:]
    @State private var trail: [Step] = []
    @State private var restShown: Set<Int> = []
    @State private var ghosts: [DeckGhost] = []
    @State private var arrival: DeckArrival?
    @State private var armed: DeckWay?
    @State private var answers = 0
    @State private var contexts: [String: [PageNode]] = [:]
    @State private var asked: Set<String> = []
    @State private var sheet: Sheet?
    /// A word tapped on the card in front, looked for in its context.
    @State private var term: String?

    private var deck: PageNode? { engine.tree.flatMap { findDeck(key, in: $0.nodes) } }

    var body: some View {
        Group {
            if let deck, let cards = deck.cards, !cards.isEmpty {
                screen(deck, cards)
            } else {
                VStack(spacing: Space.l) {
                    closeButton
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, Space.page)
                    Spacer()
                    ProgressView()
                    Spacer()
                }
            }
        }
        .background(theme.paper.ignoresSafeArea())
        .environment(\.colorScheme, theme.scheme)
        .tint(theme.accent)
        .sensoryFeedback(.impact(weight: .light), trigger: armed) { _, now in now != nil }
        .sensoryFeedback(.impact(weight: .medium), trigger: answers)
        .sensoryFeedback(.success, trigger: stage) { _, now in now != .card }
        .sheet(item: $sheet) { which in
            switch which {
            case .note(let target):
                DeckNoteSheet(target: target) { text in engine.type(target.key, text) }
                    .environment(\.docTheme, theme)
            case .ask(let topic):
                DeckAskSheet(topic: topic, path: engine.path)
                    .environment(\.docTheme, theme)
            case .help(let target):
                DeckHelpSheet(target: target, engine: engine)
                    .environment(\.docTheme, theme)
            }
        }
    }

    // MARK: the screen

    @ViewBuilder
    private func screen(_ deck: PageNode, _ cards: [DeckCard]) -> some View {
        let plan = DeckPlan(groupOf: cards.map(\.g), ramp: deck.ramp)
        let at = min(index, cards.count - 1)
        let keys = DeckKeys(deck, card: cards[at])
        VStack(spacing: 0) {
            topBar(plan, cards, at: at)
            switch stage {
            case .card:
                let card = cards[at]
                contextPane(deck, cards, card: card, at: at)
                DeckCardStack(
                    face: face(deck, cards, at: at),
                    behind: behindFace(deck, cards, plan: plan, at: at),
                    keys: keys,
                    ghosts: ghosts,
                    arrival: arrival,
                    reduceMotion: reduceMotion,
                    hold: engine.isDemo ? UserDefaults.standard.string(forKey: "MarbleDeckHold").flatMap(DeckWay.init(rawValue:)) : nil,
                    onArmed: { armed = $0 },
                    onAsk: { sheet = .ask(topic(deck, card: cards[at], selected: nil)) },
                    term: term,
                    onTerm: { word in term = term.map(deckTermStem) == deckTermStem(word) ? nil : word },
                    onCommit: { way, from in
                        guard let key = keys.byWay[way] else { return }
                        commit(key.choice.v, way: way, from: from, deck: deck, cards: cards, plan: plan, keys: keys)
                    }
                )
                .padding(.horizontal, Space.page)
                .padding(.top, Space.s)
                .zIndex(1)
                actionRow(deck, cards, plan: plan, keys: keys, at: at)
            case .rest(let sprint):
                restView(sprint, deck, cards, plan: plan)
            case .done:
                doneView(deck, cards)
            }
        }
        .onAppear { start(plan, cards, deck: deck) }
        .onChange(of: engine.revision) { prune(cards) }
        .onChange(of: index) { term = nil }
        .task(id: "\(index)-\(stage == .card)") { prefetch(deck, cards) }
        .task { await play(deck, cards, plan: plan) }
        .task {
            // The sample drive can open the question sheet on the first card
            // (`-MarbleDeckAsk open`), for CI's picture of it.
            guard engine.isDemo, UserDefaults.standard.string(forKey: "MarbleDeckAsk") != nil else { return }
            try? await Task.sleep(for: .milliseconds(1500))
            if stage == .card, cards.indices.contains(index) { sheet = .ask(topic(deck, card: cards[index], selected: nil)) }
        }
    }

    private var closeButton: some View {
        Button {
            dismiss()
        } label: {
            Image(systemName: "xmark")
                .font(.body.weight(.semibold))
                .foregroundStyle(theme.ink)
                .frame(width: 40, height: 40)
                .background(theme.line.opacity(0.7), in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Close")
        .accessibilityIdentifier("deck-close")
    }

    private func topBar(_ plan: DeckPlan, _ cards: [DeckCard], at: Int) -> some View {
        let s = shownSprint(plan, at: at)
        let range = plan.sprints.indices.contains(s) ? plan.sprints[s] : 0..<cards.count
        let inSprint = range.filter { answer(cards[$0]) != nil }.count
        let all = cards.filter { answer($0) != nil }.count
        return HStack(spacing: Space.m) {
            closeButton
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline) {
                    Text(plan.sprints.count > 1 ? "Sprint \(s + 1) of \(plan.sprints.count)" : "\(all) of \(cards.count)")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(theme.ink)
                    Spacer()
                    Text(plan.sprints.count > 1 ? "\(inSprint) of \(range.count)" : "")
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(theme.muted)
                        .contentTransition(.numericText())
                }
                DeckLadder(plan: plan, filled: { answer(cards[$0]) != nil }, current: s, height: 4)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("deck-progress")
            .accessibilityValue("\(all) of \(cards.count)")
        }
        .padding(.horizontal, Space.page)
        .padding(.top, Space.xs)
        .padding(.bottom, Space.s)
    }

    /// A question about a card, with what it is judged against.
    private func topic(_ deck: PageNode, card: DeckCard, selected: String?) -> DeckAskTopic {
        let groups = deck.groups ?? []
        let group = groups.indices.contains(card.g) ? groups[card.g] : nil
        let workflow = group.flatMap { contexts[$0.key] }.map(deckPlainText) ?? ""
        return DeckAskTopic(
            page: engine.tree?.title ?? "",
            question: deck.t ?? "",
            noun: deck.noun ?? "card",
            card: card,
            group: group?.t ?? "",
            workflow: workflow,
            selected: selected
        )
    }

    private func shownSprint(_ plan: DeckPlan, at: Int) -> Int {
        switch stage {
        case .done: return max(0, plan.sprints.count - 1)
        case .rest(let r): return r
        case .card: return plan.sprint(of: at)
        }
    }

    private func contextPane(_ deck: PageNode, _ cards: [DeckCard], card: DeckCard, at: Int) -> some View {
        let groups = deck.groups ?? []
        let group = groups.indices.contains(card.g) ? groups[card.g] : nil
        let mates = cards.indices.filter { cards[$0].g == card.g }
        let place = (mates.firstIndex(of: at) ?? 0) + 1
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: Space.s) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(group?.t ?? "")
                        .font(.headline)
                        .foregroundStyle(theme.ink)
                    if let term {
                        let lines = contexts[group?.key ?? ""].map { deckTermLines($0, term: term) } ?? []
                        Text(lines.isEmpty ? "\u{201C}\(term)\u{201D} is in no task" : "\u{201C}\(term)\u{201D} is in task\(lines.count > 1 ? "s" : "") \(lines.joined(separator: ", "))")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(theme.accent)
                            .accessibilityIdentifier("deck-term")
                    } else if mates.count > 1 {
                        Text("\(place) of \(mates.count) \(deck.noun ?? "card")s here")
                            .font(.footnote)
                            .foregroundStyle(theme.muted)
                    }
                }
                Spacer(minLength: 0)
                if let hk = card.hk {
                    Button {
                        sheet = .help(HelpTarget(key: hk, title: card.t))
                    } label: {
                        Image(systemName: "book.closed")
                            .font(.body.weight(.medium))
                            .foregroundStyle(theme.ink)
                            .frame(width: 40, height: 40)
                            .background(theme.line.opacity(0.7), in: Circle())
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("How to answer this \(deck.noun ?? "card")")
                    .accessibilityIdentifier("deck-help-open")
                }
                Button {
                    sheet = .ask(topic(deck, card: card, selected: nil))
                } label: {
                    Image(systemName: "questionmark.bubble")
                        .font(.body.weight(.medium))
                        .foregroundStyle(theme.ink)
                        .frame(width: 40, height: 40)
                        .background(theme.line.opacity(0.7), in: Circle())
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Ask about this \(deck.noun ?? "card")")
                .accessibilityIdentifier("deck-ask-open")
                if let group, let nk = group.nk {
                    let has = !(group.nt ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    Button {
                        sheet = .note(NoteTarget(key: nk, title: group.t, text: group.nt ?? "", ph: group.ph ?? ""))
                    } label: {
                        Image(systemName: has ? "note.text" : "square.and.pencil")
                            .font(.body.weight(.medium))
                            .foregroundStyle(has ? theme.accent : theme.ink)
                            .frame(width: 40, height: 40)
                            .background(theme.line.opacity(0.7), in: Circle())
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(has ? "Edit the note" : "Add a note")
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.bottom, Space.s)
            ZStack {
                if let group, let nodes = contexts[group.key], let reading = deckReading(nodes, theme: theme, picked: Set(card.p ?? []), term: term) {
                    DeckTextView(text: reading, inset: UIEdgeInsets(top: 0, left: Space.page, bottom: Space.l, right: Space.page), onAsk: { words in
                        sheet = .ask(topic(deck, card: card, selected: words))
                    }, onTap: { line in
                        pick(line, card: card, group: group.key)
                    }, focus: term.flatMap { deckTermRanges(in: reading.string, term: $0).first })
                    .id(group.key)
                    .transition(.opacity)
                } else if let group {
                    ScrollView {
                        VStack(alignment: .leading, spacing: Space.s) {
                            if let nodes = contexts[group.key] {
                                if nodes.isEmpty {
                                    Text("The page shows nothing to judge this against.")
                                        .font(.footnote)
                                        .foregroundStyle(theme.muted)
                                } else {
                                    Blocks(nodes: nodes, engine: engine, depth: 1, openInPage: { _ in })
                                }
                            } else {
                                HStack(spacing: Space.s) {
                                    ProgressView().controlSize(.small)
                                    Text("Reading it from the page…").font(.footnote).foregroundStyle(theme.muted)
                                }
                                .padding(.top, Space.s)
                            }
                        }
                        .padding(.horizontal, Space.page)
                        .padding(.bottom, Space.l)
                        .frame(maxWidth: Space.measure, alignment: .leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .scrollIndicators(.automatic)
                    .id(group.key)
                    .transition(.opacity)
                }
            }
            .animation(Motion.crossfade, value: group?.key)
            .frame(maxHeight: .infinity, alignment: .top)
            .overlay(alignment: .bottom) {
                Rectangle().fill(theme.line).frame(height: 0.5)
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
    }

    @ViewBuilder
    private func actionRow(_ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan, keys: DeckKeys, at: Int) -> some View {
        if keys.many {
            choiceGrid(deck, cards, plan: plan, keys: keys, at: at)
        } else {
            roundRow(deck, cards, plan: plan, keys: keys, at: at)
        }
    }

    /// Answers as a grid of their words, Back first: for a card that asks
    /// its own question with more answers than fit as round buttons.
    private func choiceGrid(_ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan, keys: DeckKeys, at: Int) -> some View {
        let now = answer(cards[at])
        let rows = (keys.keys.count + 2) / 2
        return ScrollView {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Space.s), GridItem(.flexible(), spacing: Space.s)], spacing: Space.s) {
                Button {
                    back()
                } label: {
                    Label("Back", systemImage: "arrow.uturn.backward")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(theme.muted)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(theme.card, in: Capsule())
                        .overlay(Capsule().strokeBorder(theme.line, lineWidth: 1))
                }
                .buttonStyle(DeckPress())
                .disabled(trail.isEmpty)
                .opacity(trail.isEmpty ? 0.4 : 1)
                ForEach(keys.keys) { key in
                    let chosen = now == key.choice.v
                    Button {
                        commit(key.choice.v, way: key.throwWay, from: .zero, deck: deck, cards: cards, plan: plan, keys: keys)
                    } label: {
                        Text(key.choice.t)
                            .font(.subheadline.weight(chosen ? .semibold : .medium))
                            .foregroundStyle(chosen ? theme.paper : (key.way == nil ? theme.ink : theme.accent))
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                            .minimumScaleFactor(0.85)
                            .padding(.horizontal, Space.s)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(chosen ? theme.accent : theme.card, in: Capsule())
                            .overlay(Capsule().strokeBorder(chosen ? theme.accent : theme.line, lineWidth: 1))
                    }
                    .buttonStyle(DeckPress())
                    .accessibilityLabel(key.choice.t)
                    .accessibilityAddTraits(chosen ? .isSelected : [])
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.vertical, Space.xs)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(height: min(CGFloat(rows) * 52 + 8, 272))
        .padding(.top, Space.s)
        .accessibilityIdentifier("deck-choices")
    }

    private func roundRow(_ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan, keys: DeckKeys, at: Int) -> some View {
        let now = answer(cards[at])
        return HStack(alignment: .top, spacing: 0) {
            DeckRoundButton(symbol: "arrow.uturn.backward", label: "Back", size: 46, tint: theme.muted, armed: false, chosen: false) {
                back()
            }
            .disabled(trail.isEmpty)
            .opacity(trail.isEmpty ? 0.4 : 1)
            ForEach(keys.keys) { key in
                let big = key.way == .left || key.way == .right
                DeckRoundButton(
                    symbol: key.symbol,
                    label: key.choice.t,
                    size: big ? 64 : (key.way == nil ? 46 : 56),
                    tint: key.way == .left ? theme.ink : (key.way == nil ? theme.muted : theme.accent),
                    armed: armed != nil && armed == key.way,
                    chosen: now == key.choice.v
                ) {
                    commit(key.choice.v, way: key.throwWay, from: .zero, deck: deck, cards: cards, plan: plan, keys: keys)
                }
            }
        }
        .padding(.horizontal, Space.xs)
        .padding(.top, Space.m)
        .padding(.bottom, Space.xs)
    }

    private func restView(_ sprint: Int, _ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan) -> some View {
        let noun = deck.noun ?? "card"
        let all = cards.filter { answer($0) != nil }.count
        let next = sprint + 1
        let range = plan.sprints.indices.contains(next) ? plan.sprints[next] : 0..<0
        let left = range.filter { answer(cards[$0]) == nil }
        let groupsLeft = Set(left.map { cards[$0].g }).count
        return VStack(alignment: .leading, spacing: Space.l) {
            Spacer()
            Text("Sprint \(sprint + 1) done")
                .font(.display)
                .tracking(Tracking.display)
                .foregroundStyle(theme.ink)
            Text("\(all) of \(cards.count) \(noun)s answered.")
                .font(.title3)
                .foregroundStyle(theme.muted)
                .monospacedDigit()
            Text(left.isEmpty ? "" : "Next is sprint \(next + 1): \(plural(left.count, noun)) in \(plural(groupsLeft, deck.gnoun ?? "group")).")
                .font(.body)
                .foregroundStyle(theme.muted)
            Spacer()
            Button {
                withAnimation(Motion.room) { stage = .card }
            } label: {
                Text("Start sprint \(next + 1)")
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .accessibilityIdentifier("deck-next-sprint")
            HStack {
                Button("Back") { back() }
                    .disabled(trail.isEmpty)
                Spacer()
                Button("Stop here") { dismiss() }
            }
            .font(.body.weight(.medium))
            .padding(.horizontal, Space.s)
        }
        .padding(.horizontal, Space.page)
        .padding(.bottom, Space.s)
        .frame(maxHeight: .infinity)
    }

    private func doneView(_ deck: PageNode, _ cards: [DeckCard]) -> some View {
        let noun = deck.noun ?? "card"
        return VStack(alignment: .leading, spacing: Space.l) {
            Spacer()
            Text("All \(cards.count) answered")
                .font(.display)
                .tracking(Tracking.display)
                .foregroundStyle(theme.ink)
            Text("Every \(noun) has an answer, saved in the page.")
                .font(.title3)
                .foregroundStyle(theme.muted)
            Spacer()
            Button {
                dismiss()
            } label: {
                Text("Back to the page")
                    .font(.body.weight(.semibold))
                    .frame(maxWidth: .infinity, minHeight: 40)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            HStack {
                Button("Back") { back() }
                    .disabled(trail.isEmpty)
                Spacer()
                Button("Look through from the start") {
                    trail = []
                    index = 0
                    withAnimation(Motion.room) { stage = .card }
                }
            }
            .font(.body.weight(.medium))
            .padding(.horizontal, Space.s)
        }
        .padding(.horizontal, Space.page)
        .padding(.bottom, Space.s)
        .frame(maxHeight: .infinity)
    }

    // MARK: faces

    private func face(_ deck: PageNode, _ cards: [DeckCard], at: Int) -> DeckFace {
        let card = cards[at]
        return DeckFace(card: card, answer: DeckKeys(deck, card: card).label(answer(card)), place: "\(at + 1) of \(cards.count)")
    }

    private func behindFace(_ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan, at: Int) -> DeckFace? {
        guard let next = plan.nextOpen(after: at, { i in i == at || answer(cards[i]) != nil }), next != at else { return nil }
        return face(deck, cards, at: next)
    }

    // MARK: answers

    private func answer(_ card: DeckCard) -> String? {
        switch local[card.key] {
        case .set(let v)?: return v
        case .cleared?: return nil
        case nil: return card.v
        }
    }

    private func start(_ plan: DeckPlan, _ cards: [DeckCard], deck: PageNode) {
        guard !started else { return }
        started = true
        if let open = plan.firstOpen({ answer(cards[$0]) != nil }) {
            index = open
            stage = .card
        } else {
            index = 0
            stage = .done
        }
        prefetch(deck, cards)
    }

    private func commit(_ v: String, way: DeckWay, from: CGSize, deck: PageNode, cards: [DeckCard], plan: DeckPlan, keys: DeckKeys) {
        guard stage == .card, cards.indices.contains(index) else { return }
        let at = index
        let card = cards[at]
        if answer(card) != v || card.v != v {
            local[card.key] = .set(v)
            sentAt[card.key] = Date()
            Task { await engine.act(card.key, "deck", ["v": v]) }
        }
        answers += 1
        armed = nil
        arrival = nil
        // The card leaves the way it was thrown (DeckGhostView flies it as it
        // appears); the next is already under it.
        let ghost = DeckGhost(face: face(deck, cards, at: at), way: way, from: from, stamp: keys.label(v))
        ghosts.append(ghost)
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            ghosts.removeAll { $0.id == ghost.id }
        }
        trail.append(Step(index: at, way: way))
        let answered: (Int) -> Bool = { $0 == at || answer(cards[$0]) != nil }
        guard let next = plan.nextOpen(after: at, answered) else {
            withAnimation(Motion.room) { stage = .done }
            return
        }
        let s = plan.sprint(of: at), ns = plan.sprint(of: next)
        if ns > s, !restShown.contains(s), plan.sprints[s].allSatisfy(answered) {
            restShown.insert(s)
            index = next
            withAnimation(Motion.room) { stage = .rest(s) }
            return
        }
        withAnimation(reduceMotion ? Motion.crossfade : .spring(response: 0.3, dampingFraction: 0.86)) { index = next }
    }

    /// The last card answered comes back the way it went, with its answer
    /// showing, to be kept or changed.
    private func back() {
        guard let last = trail.popLast() else { return }
        withAnimation(reduceMotion ? Motion.crossfade : .spring(response: 0.36, dampingFraction: 0.86)) {
            arrival = DeckArrival(from: reduceMotion ? .zero : last.way.offscreen(from: .zero))
            index = last.index
            stage = .card
        }
    }

    /// Answers the page now shows are no longer kept here; one the page has
    /// not taken after a few seconds is sent again.
    private func prune(_ cards: [DeckCard]) {
        guard !local.isEmpty else { return }
        let byKey = Dictionary(cards.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        var keep: [String: Local] = [:]
        for (key, value) in local {
            guard let card = byKey[key] else { continue }
            let agrees: Bool
            switch value {
            case .set(let v): agrees = card.v == v
            case .cleared: agrees = card.v == nil
            }
            if agrees { continue }
            keep[key] = value
            if let sent = sentAt[key], Date().timeIntervalSince(sent) > 3 {
                sentAt[key] = Date()
                if case .set(let v) = value { Task { await engine.act(key, "deck", ["v": v]) } }
            }
        }
        if keep != local { local = keep }
    }

    /// A context line tapped: the page matches it to the card in front (or
    /// unmatches it), then the context is read again so the line shows what
    /// the page now says about it.
    private func pick(_ line: String, card: DeckCard, group: String) {
        Task {
            _ = await engine.act(card.key, "deck-pick", line)
            try? await Task.sleep(for: .milliseconds(250))
            let raw = await engine.act(group, "deck-context") as? String
            if let raw, let nodes = try? JSONDecoder().decode([PageNode].self, from: Data(raw.utf8)) { contexts[group] = nodes }
        }
    }

    /// The group in front, and the next two, read from the page ahead of time.
    private func prefetch(_ deck: PageNode, _ cards: [DeckCard]) {
        let groups = deck.groups ?? []
        guard cards.indices.contains(index) else { return }
        var wanted: [Int] = []
        for card in cards[index...] where !wanted.contains(card.g) {
            wanted.append(card.g)
            if wanted.count == 3 { break }
        }
        for g in wanted where groups.indices.contains(g) {
            let key = groups[g].key
            guard contexts[key] == nil, !asked.contains(key) else { continue }
            asked.insert(key)
            Task {
                let raw = await engine.act(key, "deck-context") as? String
                guard let raw, let nodes = try? JSONDecoder().decode([PageNode].self, from: Data(raw.utf8)) else {
                    asked.remove(key)
                    return
                }
                contexts[key] = nodes
            }
        }
    }

    /// The sample drive can play the deck by itself (`-MarbleDeckPlay
    /// "right,up,left"`, or a choice's value), logging what the page made of
    /// each answer, which is how CI checks an answer reaches the page.
    private func play(_ deck: PageNode, _ cards: [DeckCard], plan: DeckPlan) async {
        guard engine.isDemo, let script = UserDefaults.standard.string(forKey: "MarbleDeckPlay"), !script.isEmpty else { return }
        try? await Task.sleep(for: .milliseconds(1200))
        for word in script.split(separator: ",").map(String.init) {
            guard stage == .card, let live = self.deck, let cards = live.cards, cards.indices.contains(index) else { break }
            let keys = DeckKeys(live, card: cards[index])
            let key = DeckWay(rawValue: word).flatMap { keys.byWay[$0] } ?? keys.keys.first(where: { $0.choice.v == word })
            guard let key else { continue }
            commit(key.choice.v, way: key.throwWay, from: .zero, deck: live, cards: cards, plan: DeckPlan(groupOf: cards.map(\.g), ramp: live.ramp), keys: keys)
            try? await Task.sleep(for: .milliseconds(700))
        }
        try? await Task.sleep(for: .milliseconds(1200))
        let onPage = (self.deck?.cards ?? []).map { "\($0.key)=\($0.v ?? "-")" }.joined(separator: " ")
        deckLog.notice("demo deck page: \(onPage, privacy: .public)")
    }
}

// MARK: - The card

struct DeckFace: Equatable {
    let card: DeckCard
    /// The card's answer on the page, in its button's words.
    let answer: String?
    let place: String
}

/// A card on its way off the screen, drawn over the deck until it is gone.
struct DeckGhost: Identifiable, Equatable {
    let id = UUID()
    let face: DeckFace
    let way: DeckWay
    let from: CGSize
    let stamp: String?
}

/// The answer a card would get if it were let go now, and how close it is.
struct DeckStamp: Equatable {
    let words: String
    let way: DeckWay
    let amount: CGFloat
}

/// A card coming back (Back), from where it went.
struct DeckArrival: Equatable {
    let id = UUID()
    let from: CGSize
}

/// The card in front and the one under it. The drag lives here, so moving a
/// card redraws the card alone, never what it is judged against.
struct DeckCardStack: View {
    let face: DeckFace
    let behind: DeckFace?
    let keys: DeckKeys
    let ghosts: [DeckGhost]
    let arrival: DeckArrival?
    let reduceMotion: Bool
    /// The sample drive holds the card part of the way one way
    /// (`-MarbleDeckHold right`), for CI's picture of a drag.
    var hold: DeckWay? = nil
    let onArmed: (DeckWay?) -> Void
    /// A pull down asks about the card, where down gives no answer.
    var onAsk: (() -> Void)? = nil
    /// A word looked for, and a word tapped on the card.
    var term: String? = nil
    var onTerm: ((String) -> Void)? = nil
    let onCommit: (DeckWay, CGSize) -> Void

    @State private var drag: CGSize = .zero
    @State private var armed: DeckWay?
    @State private var expanded = false
    /// When a word on the card was last tapped: that tap is the word's, not
    /// the card's, so it does not also open or close the card.
    @State private var wordAt = Date.distantPast

    private var mapped: Set<DeckWay> { keys.mapped }
    /// The ways a card can be pulled: its answers, and down to ask.
    private var pulls: Set<DeckWay> { onAsk != nil && keys.byWay[.down] == nil ? mapped.union([.down]) : mapped }
    private func words(_ way: DeckWay) -> String? { keys.byWay[way]?.choice.t ?? (way == .down && onAsk != nil ? "Ask" : nil) }

    var body: some View {
        let lead = DeckSwipe.progress(drag, mapped: pulls)
        let lift = keys.byWay[lead?.0 ?? .down] == nil ? 0 : min(1, max(abs(drag.width), abs(drag.height)) / 150)
        let stamp = lead.flatMap { p in words(p.0).map { DeckStamp(words: $0, way: p.0, amount: p.1) } }
        // A card comes in from under the last one, or back from where it went.
        let entry: AnyTransition = reduceMotion ? .opacity : (arrival.map { AnyTransition.offset($0.from) } ?? .scale(scale: 0.95).combined(with: .opacity))
        DeckCardFace(face: face, expanded: expanded, stamp: stamp, term: term, onTerm: onTerm.map { act -> (String) -> Void in { word in wordAt = Date(); act(word) } })
            // The card in front is one element to VoiceOver and to tests, by
            // itself: the card under it and the ones flying off are not part
            // of it, so its frame is the card's own.
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("deck-card")
            .accessibilityHint("Swipe to answer, or use the buttons below.")
            .accessibilityActions {
                ForEach(keys.keys) { key in
                    Button(key.choice.t) { onCommit(key.throwWay, .zero) }
                }
                if let onAsk {
                    Button("Ask about this") { onAsk() }
                }
            }
            .id(face.card.key)
            .transition(.asymmetric(insertion: entry, removal: .identity))
            .rotationEffect(.degrees(reduceMotion ? 0 : Double(max(-14, min(14, drag.width / 18)))), anchor: .bottom)
            .offset(drag)
            .gesture(
                DragGesture(minimumDistance: 6)
                    .onChanged { value in
                        var t = value.translation
                        // A way with no answer gives a little and springs back.
                        if let way = DeckSwipe.way(t), !pulls.contains(way) {
                            if way == .down || way == .up { t.height *= 0.3 } else { t.width *= 0.3 }
                        } else if DeckSwipe.way(t) == .down, keys.byWay[.down] == nil {
                            // Asking pulls the card down only so far: it is not thrown.
                            t.height = min(t.height, 150 + (t.height - 150) * 0.25)
                        }
                        drag = t
                        let now = DeckSwipe.progress(t, mapped: pulls).flatMap { $0.1 >= 1 ? $0.0 : nil }
                        if now != armed {
                            armed = now
                            onArmed(now)
                        }
                    }
                    .onEnded { value in
                        if let way = DeckSwipe.decide(value.translation, predicted: value.predictedEndTranslation, mapped: pulls), keys.byWay[way] == nil {
                            // Down asks: the card settles back and the question opens.
                            withAnimation(.spring(response: 0.34, dampingFraction: 0.8)) { drag = .zero }
                            armed = nil
                            onArmed(nil)
                            onAsk?()
                        } else if let way = DeckSwipe.decide(value.translation, predicted: value.predictedEndTranslation, mapped: mapped) {
                            let from = drag
                            var quiet = Transaction()
                            quiet.disablesAnimations = true
                            withTransaction(quiet) { drag = .zero }
                            armed = nil
                            onCommit(way, from)
                        } else {
                            withAnimation(.spring(response: 0.34, dampingFraction: 0.72)) { drag = .zero }
                            if armed != nil {
                                armed = nil
                                onArmed(nil)
                            }
                        }
                    }
            )
            .onTapGesture {
                // A word's own tap lands too; wait a moment to tell them apart.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                    guard Date().timeIntervalSince(wordAt) > 0.4 else { return }
                    withAnimation(Motion.settle) { expanded.toggle() }
                }
            }
            .background(alignment: .bottom) {
                if let behind {
                    DeckCardFace(face: behind, expanded: false, stamp: nil)
                        .scaleEffect(0.94 + 0.06 * lift, anchor: .bottom)
                        .opacity(Double(lift))
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            .overlay(alignment: .bottom) {
                ZStack(alignment: .bottom) {
                    ForEach(ghosts) { ghost in
                        DeckGhostView(ghost: ghost, reduceMotion: reduceMotion)
                    }
                }
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
            .onChange(of: face.card.key) {
                expanded = false
            }
            .task {
                guard let hold else { return }
                try? await Task.sleep(for: .milliseconds(900))
                let held: CGSize
                switch hold {
                case .right: held = CGSize(width: 124, height: -8)
                case .left: held = CGSize(width: -124, height: -8)
                case .up: held = CGSize(width: 6, height: -124)
                case .down: held = CGSize(width: 6, height: 124)
                }
                withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) { drag = held }
                armed = keys.mapped.contains(hold) ? hold : nil
                onArmed(armed)
            }
    }
}

/// A card thrown off the deck: drawn where it was let go, then carried off
/// the screen the way it went as soon as it is on screen.
struct DeckGhostView: View {
    let ghost: DeckGhost
    let reduceMotion: Bool
    @State private var gone = false

    var body: some View {
        let turn = reduceMotion ? 0 : Double(max(-14, min(14, ghost.from.width / 18)))
        let spin = ghost.way == .right ? 8.0 : ghost.way == .left ? -8.0 : 0
        DeckCardFace(face: ghost.face, expanded: false, stamp: ghost.stamp.map { DeckStamp(words: $0, way: ghost.way, amount: 1) })
            .rotationEffect(.degrees(gone && !reduceMotion ? turn * 1.6 + spin : turn), anchor: .bottom)
            .offset(reduceMotion ? .zero : (gone ? ghost.way.offscreen(from: ghost.from) : ghost.from))
            .opacity(gone && reduceMotion ? 0 : 1)
            .onAppear {
                withAnimation(reduceMotion ? .easeOut(duration: 0.16) : .easeIn(duration: 0.24)) { gone = true }
            }
    }
}

/// What a card shows: where it is, its words, its answer if it has one, and
/// while it is dragged, the answer letting go would give.
struct DeckCardFace: View {
    let face: DeckFace
    let expanded: Bool
    let stamp: DeckStamp?
    /// A word looked for (washed where it is), and where a tapped word goes.
    var term: String? = nil
    var onTerm: ((String) -> Void)? = nil
    @Environment(\.docTheme) private var theme

    /// The card's words: each worth looking for can be tapped, when the card can.
    private func words(_ text: String) -> Text {
        onTerm == nil ? Text(text) : Text(deckTermText(text, term: term, wash: theme.accent.opacity(0.28)))
    }

    var body: some View {
        let lines = face.card.s ?? []
        VStack(alignment: .leading, spacing: Space.s) {
            HStack(alignment: .center) {
                Text(face.place)
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(theme.muted)
                Spacer(minLength: Space.s)
                if let answer = face.answer {
                    Label(answer, systemImage: "checkmark")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(theme.ink)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 3)
                        .background(theme.accent.opacity(0.18), in: Capsule())
                }
            }
            words(face.card.t)
                .font(.title3.weight(.semibold))
                .foregroundStyle(theme.ink)
                .tint(theme.ink)
                .lineLimit(expanded ? nil : 5)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                words(line.t)
                    .font(line.q == true ? .callout.italic() : .callout)
                    .foregroundStyle(theme.muted)
                    .tint(theme.muted)
                    .lineLimit(expanded ? nil : (line.q == true ? 3 : 4))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(Space.xl)
        .frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.openURL, OpenURLAction { url in
            guard url.scheme == "marble-deck-term" else { return .systemAction }
            let word = String(url.absoluteString.dropFirst("marble-deck-term:".count)).removingPercentEncoding ?? ""
            if !word.isEmpty { onTerm?(word) }
            return .handled
        })
        .background(theme.card, in: .marble(Radius.float))
        .overlay(RoundedRectangle(cornerRadius: Radius.float, style: .continuous).strokeBorder(theme.line, lineWidth: 0.5))
        .shadow(color: .black.opacity(theme.dark ? 0.35 : 0.08), radius: 14, y: 5)
        .overlay(alignment: stampPlace) {
            if let stamp, stamp.amount > 0.05 {
                let colour = stamp.way == .left ? theme.ink : theme.accent
                Text(stamp.words)
                    .font(.title3.weight(.bold))
                    .foregroundStyle(colour)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(theme.card.opacity(0.92), in: .marble(Radius.control))
                    .overlay(RoundedRectangle(cornerRadius: Radius.control, style: .continuous).strokeBorder(colour, lineWidth: 2.5))
                    .rotationEffect(.degrees(stamp.way == .right ? -10 : stamp.way == .left ? 10 : 0))
                    .opacity(Double(min(1, stamp.amount * 1.3)))
                    .scaleEffect(0.86 + 0.14 * stamp.amount)
                    .padding(Space.l)
                    .accessibilityHidden(true)
            }
        }
    }

    private var stampPlace: Alignment {
        switch stamp?.way {
        case .right?: return .topLeading
        case .left?: return .topTrailing
        case .up?: return .bottom
        default: return .top
        }
    }
}

/// A round answer button for the foot of the deck, with its words under it.
struct DeckRoundButton: View {
    let symbol: String
    let label: String
    let size: CGFloat
    let tint: Color
    let armed: Bool
    let chosen: Bool
    let action: () -> Void
    @Environment(\.docTheme) private var theme

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: symbol)
                    .font(.system(size: size * 0.36, weight: .semibold))
                    .foregroundStyle(armed ? theme.paper : tint)
                    .frame(width: size, height: size)
                    .background(armed ? tint : theme.card, in: Circle())
                    .overlay(Circle().strokeBorder(chosen ? tint : theme.line, lineWidth: chosen ? 2 : 1))
                    .shadow(color: .black.opacity(theme.dark ? 0.3 : 0.06), radius: 6, y: 2)
                    .scaleEffect(armed ? 1.1 : 1)
                    // every circle sits in the biggest one's room, so the
                    // words under a row of them share one line
                    .frame(width: max(size, 64), height: max(size, 64))
                Text(label)
                    .font(.caption.weight(chosen ? .semibold : .medium))
                    .foregroundStyle(chosen ? theme.ink : theme.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 64 + 22)
            .contentShape(Rectangle())
        }
        .buttonStyle(DeckPress())
        .animation(Motion.press, value: armed)
        .accessibilityLabel(label)
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

/// A press that answers at once: the button gives a little under the thumb.
struct DeckPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.92 : 1)
            .animation(Motion.press, value: configuration.isPressed)
    }
}

// MARK: - A note

/// A group's note, written on the phone and typed into the page's own note.
struct DeckNoteSheet: View {
    let target: DeckScreen.NoteTarget
    let save: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.docTheme) private var theme
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .focused($focused)
                .font(.body)
                .scrollContentBackground(.hidden)
                .padding(.horizontal, Space.m)
                .overlay(alignment: .topLeading) {
                    if text.isEmpty {
                        Text(target.ph.isEmpty ? "A note" : target.ph)
                            .font(.body)
                            .foregroundStyle(theme.muted)
                            .padding(.horizontal, Space.m + 5)
                            .padding(.top, 8)
                            .allowsHitTesting(false)
                    }
                }
                .navigationTitle(target.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            if text != target.text { save(text) }
                            dismiss()
                        }
                    }
                }
        }
        .presentationDetents([.medium, .large])
        .onAppear {
            text = target.text
            focused = true
        }
    }
}

// MARK: - How to answer

/// How to answer a card (data-marble-deck-help): a codebook's definitions,
/// read from the page when asked for, so they are not sent with every card.
struct DeckHelpSheet: View {
    let target: DeckScreen.HelpTarget
    let engine: PageEngine
    @Environment(\.dismiss) private var dismiss
    @Environment(\.docTheme) private var theme
    @State private var nodes: [PageNode]?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.s) {
                    if let nodes {
                        if nodes.isEmpty {
                            Text("The page says nothing more about this.")
                                .font(.footnote)
                                .foregroundStyle(theme.muted)
                        } else {
                            Blocks(nodes: nodes, engine: engine, depth: 1, openInPage: { _ in })
                        }
                    } else {
                        HStack(spacing: Space.s) {
                            ProgressView().controlSize(.small)
                            Text("Reading it from the page…").font(.footnote).foregroundStyle(theme.muted)
                        }
                    }
                }
                .padding(.horizontal, Space.page)
                .padding(.vertical, Space.m)
                .frame(maxWidth: Space.measure, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .background(theme.paper.ignoresSafeArea())
            .navigationTitle(target.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .accessibilityIdentifier("deck-help")
        .task {
            let raw = await engine.act(target.key, "deck-read") as? String
            nodes = raw.flatMap { try? JSONDecoder().decode([PageNode].self, from: Data($0.utf8)) } ?? []
        }
    }
}

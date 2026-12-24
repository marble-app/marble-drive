import OSLog
import SwiftUI
import UIKit

// Asking about a card. Going through a deck you meet words you need
// explained, so the deck lets you ask the way you would ask anyone, without
// leaving it: swipe a card down, press the question button over the
// workflow, or select words in what the card is judged against and choose
// Ask. The question goes to the drive as a chat message, with the card and
// its context riding in front of it as pasted text, so the drive answers it
// the quick way (a lean model that looks things up, server/agent/answer.js),
// and the answer streams into the same sheet. Every question from one page
// goes to one conversation, so a follow-up can lean on what came before.

private let askLog = Logger(subsystem: "app.marbledrive.Marble", category: "deck")

/// What a question is about: the card, the group it sits in, words picked
/// out of either, and the context the card is judged against.
struct DeckAskTopic: Equatable {
    let page: String
    let question: String
    let noun: String
    let card: DeckCard
    let group: String
    let workflow: String
    let selected: String?
}

enum DeckAskPrompt {
    /// The longest context a question carries.
    static let room = 6000

    /// The message as the drive's own composer writes one: the card and its
    /// context as a pasted block in front, the question after it, so the
    /// chat shows the question and the drive reads it as one.
    static func build(question: String, topic: DeckAskTopic) -> String {
        var lines: [String] = []
        let page = topic.page.isEmpty ? "a page" : "“\(topic.page)”"
        lines.append("I am going through \(page), answering for each \(topic.noun): \(topic.question) I want to understand the words; the answer to that question is mine to give.")
        lines.append("")
        lines.append("The \(topic.noun): \(topic.card.t)")
        for line in topic.card.s ?? [] { lines.append(line.t) }
        if let selected = topic.selected, !selected.isEmpty {
            lines.append("")
            lines.append("The words I picked out: “\(selected)”")
        }
        if !topic.workflow.isEmpty {
            lines.append("")
            lines.append(topic.group.isEmpty ? "What it is judged against:" : "\(topic.group), what it is judged against:")
            lines.append(topic.workflow)
        }
        var context = lines.joined(separator: "\n").replacingOccurrences(of: "</pasted-text>", with: "")
        if context.count > room { context = String(context.prefix(room)) + "…" }
        let count = context.components(separatedBy: "\n").count
        let block = "<pasted-text index=\"1\" lines=\"\(count)\" chars=\"\(context.count)\">\n\(context)\n</pasted-text>"
        return block + "\n\n" + question.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// A context's nodes as plain lines, for a question to carry.
func deckPlainText(_ nodes: [PageNode]) -> String {
    var out: [String] = []
    func walk(_ nodes: [PageNode]) {
        for node in nodes {
            switch node.k {
            case "text":
                if let t = node.t?.marblePlain, !t.isEmpty { out.append((node.h ?? 0) > 0 ? "\n\(t)" : t) }
            case "list":
                for (i, item) in (node.items ?? []).enumerated() {
                    let t = (item.t ?? item.raw ?? "").marblePlain
                    if !t.isEmpty { out.append(node.ordered == true || item.value != nil ? "\(item.value ?? String(i + 1)). \(t)" : "- \(t)") }
                }
            default:
                if let t = node.t?.marblePlain, !t.isEmpty { out.append(t) }
                walk(node.c ?? [])
                for item in node.items ?? [] { walk(item.c ?? []) }
            }
        }
    }
    walk(nodes)
    return out.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
}

// MARK: - A word looked for

/// Words not worth looking for in a card's context.
private let deckStopWords: Set<String> = Set(("the and for with from into its this that then than each are was were has have not but all any can per via " +
    "use uses used using one two who what when where which while also only more most such their them they there these those " +
    "our out off over under very just like same some other both own get gets set sets new").split(separator: " ").map(String.init))

/// What a word is looked for as: its stem, so "symmetry" finds "symmetric" too.
func deckTermStem(_ word: String) -> String {
    let lower = word.lowercased()
    let cut = lower.replacingOccurrences(of: "(ations?|ings?|ities|ity|ies|ied|ed|es|s|ic|al|y)$", with: "", options: .regularExpression)
    return cut.count >= 4 ? cut : lower
}

/// Whether a word is worth looking for: three letters or more, not a number, not a word every line has.
func deckTermWorth(_ word: String) -> Bool {
    word.count >= 3 && !deckStopWords.contains(word.lowercased()) && word.rangeOfCharacter(from: .letters) != nil
}

/// Where a word's stem starts a word in a text, each to the word's end.
func deckTermRanges(in text: String, term: String) -> [NSRange] {
    let stem = NSRegularExpression.escapedPattern(for: deckTermStem(term))
    guard let re = try? NSRegularExpression(pattern: "(?<![\\p{L}\\p{N}])\(stem)[\\p{L}\\p{N}]*", options: [.caseInsensitive]) else { return [] }
    return re.matches(in: text, range: NSRange(text.startIndex..., in: text)).map(\.range)
}

/// The numbers of a context's list lines that hold a word.
func deckTermLines(_ nodes: [PageNode], term: String) -> [String] {
    var out: [String] = []
    for node in nodes where node.k == "list" {
        for (i, item) in (node.items ?? []).enumerated() {
            let t = (item.t ?? item.raw ?? "").marblePlain
            if !deckTermRanges(in: t, term: term).isEmpty { out.append(item.value ?? String(i + 1)) }
        }
    }
    return out
}

/// A card's words, each worth looking for a link (`marble-deck-term:`) a tap
/// hands to the deck, and the word looked for now washed.
func deckTermText(_ text: String, term: String?, wash: Color) -> AttributedString {
    var out = AttributedString(text)
    let stem = term.map(deckTermStem)
    guard let re = try? NSRegularExpression(pattern: "[\\p{L}\\p{N}][\\p{L}\\p{N}'\u{2019}]*", options: []) else { return out }
    for m in re.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
        guard let r = Range(m.range, in: text), let a = Range(r, in: out) else { continue }
        let word = String(text[r]).trimmingCharacters(in: CharacterSet(charactersIn: "'\u{2019}"))
        guard deckTermWorth(word), let url = URL(string: "marble-deck-term:" + (word.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? word)) else { continue }
        out[a].link = url
        if let stem, deckTermStem(word).hasPrefix(stem) || stem.hasPrefix(deckTermStem(word)) { out[a].backgroundColor = wash }
    }
    return out
}

/// A context made only of words (headings, lines, lists) as one run of text
/// that can be selected across, or nil when it holds anything else. A list
/// line keeps the page's own number, a line that is a button can be tapped
/// (a `marble-deck-line:` link the text view hands to `onTap`), and the lines
/// the card in front is matched to (`picked`, by number) are set apart.
@MainActor
func deckReading(_ nodes: [PageNode], theme: DocTheme, picked: Set<String> = [], term: String? = nil) -> NSAttributedString? {
    guard !nodes.isEmpty, nodes.allSatisfy({ $0.k == "text" || $0.k == "list" }) else { return nil }
    let out = NSMutableAttributedString()
    let body = UIFont.preferredFont(forTextStyle: .body)
    let ink = UIColor(theme.ink)
    let muted = UIColor(theme.muted)
    let accent = UIColor(theme.accent)
    let strong = UIFont.systemFont(ofSize: body.pointSize, weight: .semibold)
    for node in nodes {
        if node.k == "text" {
            let heading = (node.h ?? 0) > 0
            let small = node.small == true || node.eyebrow == true
            let font: UIFont = heading ? .preferredFont(forTextStyle: .headline) : small ? .preferredFont(forTextStyle: .footnote) : body
            let para = NSMutableParagraphStyle()
            para.paragraphSpacingBefore = heading && out.length > 0 ? 12 : 0
            para.paragraphSpacing = heading ? 4 : 6
            out.append(NSAttributedString(string: (node.t ?? "").marblePlain + "\n", attributes: [
                .font: font, .foregroundColor: node.muted == true || small ? muted : ink, .paragraphStyle: para,
            ]))
        } else {
            let items = node.items ?? []
            for (i, item) in items.enumerated() {
                let para = NSMutableParagraphStyle()
                para.tabStops = [NSTextTab(textAlignment: .left, location: 30)]
                para.defaultTabInterval = 30
                para.headIndent = 30
                para.paragraphSpacing = 6
                let number = item.value.map { "\($0)." }
                let marker = number ?? (node.ordered == true ? "\(i + 1)." : "•")
                let on = item.value.map { picked.contains($0) } ?? false
                let line = NSMutableAttributedString(string: marker + "\t", attributes: [
                    .font: UIFont.monospacedDigitSystemFont(ofSize: body.pointSize, weight: on ? .semibold : .regular), .foregroundColor: on ? accent : muted, .paragraphStyle: para,
                ])
                var words: [NSAttributedString.Key: Any] = [.font: on ? strong : body, .foregroundColor: on ? accent : ink, .paragraphStyle: para]
                if item.press == true, let url = URL(string: "marble-deck-line:" + (item.key.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? item.key)) {
                    words[.link] = url
                }
                // A line's first line is its name; what follows a break (how it
                // is done, say) is set smaller and quieter under it.
                let whole = (item.t ?? item.raw ?? "").marblePlain
                let parts = whole.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
                line.append(NSAttributedString(string: String(parts[0]), attributes: words))
                if parts.count > 1 {
                    let rest = parts[1].trimmingCharacters(in: .whitespacesAndNewlines)
                    if !rest.isEmpty {
                        var quiet = words
                        quiet[.font] = UIFont.preferredFont(forTextStyle: .subheadline)
                        quiet[.foregroundColor] = on ? accent.withAlphaComponent(0.8) : muted
                        // a line separator, so it stays one numbered paragraph
                        line.append(NSAttributedString(string: "\u{2028}" + rest, attributes: quiet))
                    }
                }
                line.append(NSAttributedString(string: "\n", attributes: [.font: body, .paragraphStyle: para]))
                out.append(line)
            }
        }
    }
    while out.string.hasSuffix("\n") { out.deleteCharacters(in: NSRange(location: out.length - 1, length: 1)) }
    // the word tapped on the card, washed wherever it is in the context
    if let term {
        for range in deckTermRanges(in: out.string, term: term) { out.addAttribute(.backgroundColor, value: accent.withAlphaComponent(0.3), range: range) }
    }
    return out
}

/// Words that can be selected, with Ask first in the menu a selection opens.
struct DeckTextView: UIViewRepresentable {
    let text: NSAttributedString
    /// Scrolls by itself (a pane), or grows to its words (a block in a sheet).
    var scrolls = true
    var inset = UIEdgeInsets.zero
    let onAsk: (String) -> Void
    /// A tapped `marble-deck-line:` link, by the line's key.
    var onTap: ((String) -> Void)? = nil
    /// Words to bring into view (the first place of a word looked for).
    var focus: NSRange? = nil

    func makeCoordinator() -> Coordinator { Coordinator(onAsk: onAsk, onTap: onTap) }

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isSelectable = true
        view.backgroundColor = .clear
        view.isScrollEnabled = scrolls
        view.alwaysBounceVertical = scrolls
        view.textContainerInset = inset
        view.textContainer.lineFragmentPadding = 0
        view.dataDetectorTypes = []
        // A tappable line keeps the colours it was given, not the tint's.
        view.linkTextAttributes = [:]
        view.adjustsFontForContentSizeCategory = true
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.delegate = context.coordinator
        view.attributedText = text
        view.accessibilityIdentifier = "deck-reading"
        context.coordinator.shown = text.string
        context.coordinator.applied = text
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.onAsk = onAsk
        context.coordinator.onTap = onTap
        // Only new words replace the old: setting the same words again would
        // drop a selection the person is making while the page redraws. A line
        // newly matched changes how the words look, not the words.
        // Compared with what was last set, not what the view hands back: the
        // view adds attributes of its own, so its copy never equals ours.
        if context.coordinator.shown != text.string || !(context.coordinator.applied?.isEqual(to: text) ?? false) {
            view.attributedText = text
            context.coordinator.shown = text.string
            context.coordinator.applied = text
        }
        if context.coordinator.focused != focus {
            context.coordinator.focused = focus
            if let focus, focus.location + focus.length <= view.textStorage.length {
                DispatchQueue.main.async { view.scrollRangeToVisible(focus) }
            }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        guard !scrolls, let width = proposal.width, width > 0 else { return nil }
        let fitted = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: ceil(fitted.height))
    }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate {
        var onAsk: (String) -> Void
        var onTap: ((String) -> Void)?
        var shown = ""
        var applied: NSAttributedString?
        var focused: NSRange?

        init(onAsk: @escaping (String) -> Void, onTap: ((String) -> Void)?) {
            self.onAsk = onAsk
            self.onTap = onTap
        }

        func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
            guard case .link(let url) = textItem.content, url.scheme == "marble-deck-line" else { return defaultAction }
            let key = url.absoluteString.dropFirst("marble-deck-line:".count).removingPercentEncoding ?? ""
            return UIAction { [weak self] _ in self?.onTap?(String(key)) }
        }

        func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem, defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
            if case .link(let url) = textItem.content, url.scheme == "marble-deck-line" { return nil }
            return UITextItem.MenuConfiguration(menu: defaultMenu)
        }

        func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            let all = textView.text as NSString
            guard range.location != NSNotFound, range.length > 0, range.location + range.length <= all.length else { return nil }
            let picked = all.substring(with: range).replacingOccurrences(of: "\t", with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !picked.isEmpty else { return nil }
            let ask = UIAction(title: "Ask", image: UIImage(systemName: "questionmark.bubble")) { [weak self, weak textView] _ in
                textView?.selectedTextRange = nil
                self?.onAsk(picked)
            }
            return UIMenu(children: [ask] + suggestedActions)
        }
    }
}

/// Asking about a card: what it is about (words in it can be picked out too),
/// a few questions to send with one press, a field for your own, then the
/// answer as it streams, with room to ask a follow-up.
struct DeckAskSheet: View {
    let topic: DeckAskTopic
    /// The page the conversation is about, and the one questions from it go to.
    let path: String

    @Environment(DriveSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.docTheme) private var theme
    @State private var question = ""
    @State private var picked: String?
    @State private var sending = false
    @State private var error: String?
    @State private var thread: String?
    @State private var showing = false
    @State private var detent: PresentationDetent = .medium
    @FocusState private var focused: Bool

    /// Where this page's questions go: one conversation per page, kept on
    /// this phone.
    private var threadKey: String { "deck.ask.\(path)" }

    var body: some View {
        NavigationStack {
            Group {
                if showing, let thread {
                    ConversationView(id: thread, compact: true)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Back to the \(topic.noun)") { dismiss() }
                                    .accessibilityIdentifier("deck-ask-done")
                            }
                            ToolbarItem(placement: .primaryAction) {
                                Button {
                                    withAnimation(Motion.room) { showing = false }
                                } label: {
                                    Label("Ask about this \(topic.noun)", systemImage: "questionmark.bubble")
                                }
                            }
                        }
                } else {
                    compose
                }
            }
        }
        .presentationDetents([.medium, .large], selection: $detent)
        .presentationDragIndicator(.visible)
        .onAppear {
            thread = UserDefaults.standard.string(forKey: threadKey)
            picked = topic.selected
            if let selected = topic.selected { question = "What does “\(Self.short(selected))” mean here?" }
        }
    }

    private var about: NSAttributedString {
        let out = NSMutableAttributedString()
        let para = NSMutableParagraphStyle()
        para.paragraphSpacing = 6
        out.append(NSAttributedString(string: topic.card.t, attributes: [.font: UIFont.preferredFont(forTextStyle: .headline), .foregroundColor: UIColor(theme.ink), .paragraphStyle: para]))
        for line in topic.card.s ?? [] {
            let font = UIFont.preferredFont(forTextStyle: .subheadline)
            let face = line.q == true ? (font.fontDescriptor.withSymbolicTraits(.traitItalic).map { UIFont(descriptor: $0, size: 0) } ?? font) : font
            out.append(NSAttributedString(string: "\n" + line.t, attributes: [.font: face, .foregroundColor: UIColor(theme.muted), .paragraphStyle: para]))
        }
        return out
    }

    private var compose: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.m) {
                    DeckTextView(text: about, scrolls: false, onAsk: { words in
                        picked = words
                        question = "What does “\(Self.short(words))” mean here?"
                        focused = true
                    })
                    .padding(Space.m)
                    .background(theme.card, in: .marble(Radius.field))
                    .overlay(RoundedRectangle(cornerRadius: Radius.field, style: .continuous).strokeBorder(theme.line, lineWidth: 0.5))
                    if let picked {
                        Label("“\(Self.short(picked))”", systemImage: "text.quote")
                            .font(.footnote)
                            .foregroundStyle(theme.muted)
                            .lineLimit(2)
                    }
                    Text("Select words above to ask about them, or ask one of these.")
                        .font(.footnote)
                        .foregroundStyle(theme.muted)
                    FlowLayout(spacing: Space.s) {
                        ForEach(quick, id: \.self) { words in
                            Button {
                                Task { await send(words) }
                            } label: {
                                Text(words)
                                    .font(.subheadline.weight(.medium))
                                    .multilineTextAlignment(.leading)
                            }
                            .buttonStyle(.bordered)
                            .buttonBorderShape(.capsule)
                            .tint(theme.ink)
                            .disabled(sending)
                        }
                    }
                    if thread != nil {
                        Button {
                            withAnimation(Motion.room) { showing = true }
                            detent = .large
                        } label: {
                            Label("Earlier answers", systemImage: "clock.arrow.circlepath")
                                .font(.subheadline.weight(.medium))
                        }
                        .buttonStyle(.borderless)
                    }
                    if let error {
                        Text(error).font(.footnote).foregroundStyle(Palette.danger)
                    }
                }
                .padding(.horizontal, Space.page)
                .padding(.top, Space.s)
            }
            .scrollDismissesKeyboard(.interactively)
            HStack(alignment: .bottom, spacing: Space.s) {
                TextField("Ask about this \(topic.noun)", text: $question, axis: .vertical)
                    .lineLimit(1...5)
                    .focused($focused)
                    .submitLabel(.send)
                    .onSubmit { Task { await send(question) } }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(theme.card, in: .marble(Radius.float))
                    .overlay(RoundedRectangle(cornerRadius: Radius.float, style: .continuous).strokeBorder(theme.line, lineWidth: 0.5))
                    .accessibilityIdentifier("deck-ask-field")
                Button {
                    Task { await send(question) }
                } label: {
                    Group {
                        if sending { ProgressView() } else { Image(systemName: "arrow.up").font(.body.weight(.bold)) }
                    }
                    .frame(width: 44, height: 44)
                    .foregroundStyle(theme.paper)
                    .background(canSend ? theme.accent : theme.muted.opacity(0.4), in: Circle())
                }
                .buttonStyle(DeckPress())
                .disabled(!canSend)
                .accessibilityLabel("Send")
            }
            .padding(.horizontal, Space.page)
            .padding(.bottom, Space.s)
        }
        .navigationTitle("Ask")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button("Cancel") { dismiss() }
                    .accessibilityIdentifier("deck-ask-cancel")
            }
        }
        .onAppear { if topic.selected != nil { focused = true } }
    }

    private var canSend: Bool { !sending && !question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private var quick: [String] {
        var out: [String] = []
        if let picked { out.append("What does “\(Self.short(picked))” mean here?") }
        out.append("What does this \(topic.noun) mean, in plain words?")
        out.append("What do its technical terms mean?")
        if !topic.workflow.isEmpty { out.append("What do the terms in the workflow mean?") }
        return out
    }

    static func short(_ words: String) -> String {
        let flat = words.replacingOccurrences(of: "\n", with: " ")
        return flat.count > 80 ? String(flat.prefix(80)) + "…" : flat
    }

    private func send(_ words: String) async {
        let asked = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !asked.isEmpty, !sending, let client = session.client else { return }
        sending = true
        error = nil
        defer { sending = false }
        let lean = DeckAskTopic(page: topic.page, question: topic.question, noun: topic.noun, card: topic.card, group: topic.group, workflow: topic.workflow, selected: picked)
        let prompt = DeckAskPrompt.build(question: asked, topic: lean)
        if client.isDemo { askLog.notice("demo deck ask: \(prompt.count) chars, question \(asked, privacy: .public)") }
        do {
            var id: String?
            if let thread {
                do {
                    try await client.send(prompt, in: thread, target: path)
                    id = thread
                } catch {
                    // The conversation is gone (archived, or another drive): start one.
                    id = nil
                }
            }
            if id == nil {
                id = try await client.startConversation(prompt: prompt, target: path, picks: AgentPicks())
            }
            guard let id else { return }
            UserDefaults.standard.set(id, forKey: threadKey)
            thread = id
            question = ""
            focused = false
            await session.refreshAgents()
            withAnimation(Motion.room) { showing = true }
            detent = .large
        } catch {
            self.error = "The question didn't reach the drive: \(error.localizedDescription)"
        }
    }
}

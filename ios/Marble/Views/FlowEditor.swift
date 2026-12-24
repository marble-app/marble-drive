import SwiftUI
import UIKit

/// A page you write in (a note, or any editable area holding lines), as one
/// native text view, the way Notes is.
///
/// Every keystroke goes to the page's own editor through native.js, in order,
/// as a range of the page's lines and the words that replace it. The page
/// lands it the way a browser lands typing, so its own editor files the edit:
/// ids, marks and undo stay the page's. Each keystroke is answered with the
/// note as the page now has it, so whatever the page made of it (-> became →,
/// "- " became a bullet) shows at once.
///
/// Islands in the note (a stamp, a panel, a picture) are drawn natively
/// between runs of lines. Each run is its own text view.
struct FlowBlock: View {
    let node: PageNode
    let engine: PageEngine
    let depth: Int
    var openInPage: (String?) -> Void

    @Environment(\.docTheme) private var theme
    @Environment(\.pageTools) private var tools

    enum Run: Identifiable {
        case lines(ordinal: Int, parts: [FlowPart])
        case island(FlowPart)

        var id: String {
            switch self {
            case .lines(let ordinal, _): return "lines-\(ordinal)"
            case .island(let part): return part.id
            }
        }
    }

    static func runs(_ parts: [FlowPart]) -> [Run] {
        var out: [Run] = []
        var run: [FlowPart] = []
        var ordinal = 0
        for part in parts {
            if part.isLine {
                run.append(part)
                continue
            }
            if !run.isEmpty {
                out.append(.lines(ordinal: ordinal, parts: run))
                ordinal += 1
                run = []
            }
            out.append(.island(part))
        }
        if !run.isEmpty { out.append(.lines(ordinal: ordinal, parts: run)) }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Self.runs(node.parts ?? [])) { run in
                switch run {
                case .lines(let ordinal, let parts):
                    FlowRun(host: node.key, ordinal: ordinal, parts: parts, engine: engine, theme: theme, tools: tools)
                case .island(let part):
                    Blocks(nodes: part.embed ?? [], engine: engine, depth: depth + 1, openInPage: openInPage)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One run of lines: a text view sized to its words.
struct FlowRun: View {
    let host: String
    let ordinal: Int
    let parts: [FlowPart]
    let engine: PageEngine
    let theme: DocTheme
    let tools: PageNode?

    @State private var height: CGFloat = 0

    var body: some View {
        FlowTextView(host: host, ordinal: ordinal, parts: parts, engine: engine, theme: theme, tools: tools, height: $height)
            .frame(height: max(height, 28))
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - The text view

final class FlowUITextView: UITextView {
    /// Set while the delete key is doing its work, so the edit it makes is
    /// sent as the delete key and the page's own Backspace handling runs.
    var deleting = false
    var onDeleteAtStart: (() -> Void)?
    var onWidth: ((CGFloat) -> Void)?
    private var lastWidth: CGFloat = 0

    /// The page underneath takes focus when its caret is placed, and WebKit
    /// would then take the keyboard from this view. While keystrokes are on
    /// their way, this view keeps it.
    private var holdUntil = Date.distantPast
    var lettingGo = false

    func hold(_ seconds: TimeInterval = 0.8) {
        holdUntil = max(holdUntil, Date().addingTimeInterval(seconds))
    }

    override var canResignFirstResponder: Bool {
        if !lettingGo, isFirstResponder, Date() < holdUntil { return false }
        return super.canResignFirstResponder
    }

    /// Hides the keyboard because the person asked to.
    func letGo() {
        lettingGo = true
        resignFirstResponder()
        lettingGo = false
    }

    override func deleteBackward() {
        if selectedRange.location == 0 && selectedRange.length == 0 {
            onDeleteAtStart?()
            return
        }
        deleting = true
        super.deleteBackward()
        deleting = false
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if abs(bounds.width - lastWidth) > 0.5 {
            lastWidth = bounds.width
            onWidth?(bounds.width)
        }
    }
}

struct FlowTextView: UIViewRepresentable {
    let host: String
    let ordinal: Int
    let parts: [FlowPart]
    let engine: PageEngine
    let theme: DocTheme
    let tools: PageNode?
    @Binding var height: CGFloat

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> FlowUITextView {
        let view = FlowUITextView()
        let coordinator = context.coordinator
        coordinator.view = view
        view.delegate = coordinator
        view.backgroundColor = .clear
        view.isScrollEnabled = false
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.adjustsFontForContentSizeCategory = true
        view.allowsEditingTextAttributes = false
        view.dataDetectorTypes = []
        view.autocapitalizationType = .sentences
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.onWidth = { [weak coordinator] _ in coordinator?.measure() }
        view.onDeleteAtStart = { [weak coordinator] in coordinator?.deleteAtStart() }
        let tap = UITapGestureRecognizer(target: coordinator, action: #selector(Coordinator.tapped(_:)))
        tap.delegate = coordinator
        view.addGestureRecognizer(tap)
        coordinator.adopt(parts, caret: nil, force: true)
        coordinator.fitTools()
        if ordinal == 0 {
            coordinator.listenForDemo()
            coordinator.listenForFocus()
        }
        return view
    }

    static func dismantleUIView(_ view: FlowUITextView, coordinator: Coordinator) {
        coordinator.stopListening()
    }

    func updateUIView(_ view: FlowUITextView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        coordinator.offer(parts)
        coordinator.fitTools()
    }

    @MainActor
    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var parent: FlowTextView
        weak var view: FlowUITextView?

        private var layout = LineMap(lines: [], base: 0)
        private var text: NSString = ""
        private var shown = ""
        private var look: FlowText.Look?

        /// The edit the text view said it was about to make.
        private var expected: (range: NSRange, text: String, delete: Bool)?
        /// The caret right after the last keystroke sent, so the next one can
        /// say it goes straight on from there.
        private var straightOn: Int?
        private var lastKeystroke = Date.distantPast
        private var waiting: [FlowPart]?
        private var retry: Task<Void, Never>?
        private var selecting: Task<Void, Never>?
        private var settingText = false
        private var lineParts: [String: FlowPart] = [:]
        private var lastPart: FlowPart?
        private var toolsHost: UIHostingController<FlowTools>?

        init(_ parent: FlowTextView) {
            self.parent = parent
        }

        private var engine: PageEngine { parent.engine }

        private func currentLook() -> FlowText.Look {
            let t = parent.theme
            return FlowText.Look(ink: UIColor(t.ink), muted: UIColor(t.muted), accent: UIColor(t.accent), line: UIColor(t.line))
        }

        // MARK: the page's words in

        /// A new tree arrived. Take it unless the person is mid-word: then
        /// wait for a pause, so their typing is never pulled from under them.
        func offer(_ parts: [FlowPart]) {
            let sig = FlowText.signature(parts)
            if sig == shown && look == currentLook() {
                waiting = nil
                return
            }
            if busy {
                waiting = parts
                later()
                return
            }
            adopt(parts, caret: nil)
        }

        private var busy: Bool {
            guard let view else { return false }
            return engine.keystrokesWaiting > 0 || view.markedTextRange != nil || Date().timeIntervalSince(lastKeystroke) < 0.7
        }

        private func later() {
            retry?.cancel()
            retry = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(450))
                guard let self, !Task.isCancelled, let parts = self.waiting else { return }
                if self.busy { self.later() } else { self.waiting = nil; self.adopt(parts, caret: nil) }
            }
        }

        /// Draws `parts`, keeping the caret on the same words.
        func adopt(_ parts: [FlowPart], caret: FlowCaret?, force: Bool = false) {
            guard let view else { return }
            let look = currentLook()
            let base = parts.first?.i ?? 0
            let (string, fresh) = FlowText.build(parts, base: base, look: look)
            let sig = FlowText.signature(parts)
            let focused = view.isFirstResponder
            let selection = view.selectedRange
            let from = layout.lines.isEmpty ? nil : layout.ref(at: selection.location)
            let to = layout.lines.isEmpty ? nil : layout.ref(at: selection.location + selection.length)

            settingText = true
            if !force, string.string == view.text {
                // Same words: only the marks or the names of lines changed.
                let storage = view.textStorage
                storage.beginEditing()
                string.enumerateAttributes(in: NSRange(location: 0, length: string.length)) { attrs, range, _ in
                    storage.setAttributes(attrs, range: range)
                }
                storage.endEditing()
                view.selectedRange = selection
            } else {
                view.attributedText = string
                var place: NSRange?
                if let caret, let at = fresh.offset(of: FlowRef(key: caret.k, index: caret.i, offset: caret.o)) {
                    place = NSRange(location: at, length: 0)
                } else if let from, let a = fresh.offset(of: from) {
                    let b = to.flatMap { fresh.offset(of: $0) } ?? a
                    place = NSRange(location: a, length: max(0, b - a))
                }
                if focused, let place { view.selectedRange = place }
            }
            settingText = false
            layout = fresh
            text = (view.text ?? "") as NSString
            shown = sig
            lineParts = [:]
            for part in parts {
                if let b = part.b { lineParts[b] = part }
                if let i = part.i { lineParts["#\(i)"] = part }
            }
            lastPart = parts.last
            self.look = look
            if let caret, let at = fresh.offset(of: FlowRef(key: caret.k, index: caret.i, offset: caret.o)) {
                straightOn = at
            } else {
                straightOn = nil
            }
            typingLike(view)
            measure()
        }

        /// New words take the look of the words before the caret, or of the
        /// line itself at its start, never of a marker or a tick.
        private func typingLike(_ view: UITextView) {
            guard !layout.lines.isEmpty, let look else { return }
            let at = view.selectedRange.location
            let spot = layout.locate(at)
            let line = layout.lines[spot.line]
            var attrs: [NSAttributedString.Key: Any]
            if spot.offset > 0, at - 1 < view.textStorage.length, at - 1 >= line.textStart {
                attrs = view.textStorage.attributes(at: at - 1, effectiveRange: nil)
            } else {
                let part = lineParts[line.key ?? ""] ?? lineParts["#\(line.index)"] ?? lastPart
                attrs = part.map { FlowText.attributes($0, look: look) } ?? [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: look.ink]
            }
            attrs.removeValue(forKey: .attachment)
            attrs.removeValue(forKey: .link)
            view.typingAttributes = attrs
        }

        // MARK: the person's words out

        func textView(_ textView: UITextView, shouldChangeTextIn range: NSRange, replacementText words: String) -> Bool {
            guard let view = textView as? FlowUITextView, !layout.lines.isEmpty else { return true }
            let a = layout.locate(range.location)
            let b = layout.locate(range.location + range.length)
            // The delete key at the very start of a line's words, or on its
            // marker: the page decides (a bullet goes back to a line, two
            // lines join).
            if words.isEmpty, view.deleting, b.inMarker || (b.offset == 0 && range.location + range.length == layout.lines[b.line].textStart) {
                send(from: FlowRef(key: layout.lines[b.line].key, index: layout.lines[b.line].index, offset: 0), to: nil, words: "", delete: true, after: nil)
                return false
            }
            // Never write into a marker: the edit starts at the line's words.
            if a.inMarker || b.inMarker {
                let start = a.inMarker ? layout.lines[a.line].textStart : range.location
                let end = max(start, b.inMarker ? layout.lines[b.line].textStart : range.location + range.length)
                let fixed = NSRange(location: start, length: end - start)
                expected = nil
                let attributed = NSAttributedString(string: words, attributes: view.typingAttributes)
                settingText = true
                view.textStorage.replaceCharacters(in: fixed, with: attributed)
                view.selectedRange = NSRange(location: start + (words as NSString).length, length: 0)
                settingText = false
                changed(view)
                return false
            }
            expected = (range, words, view.deleting)
            return true
        }

        func textViewDidChange(_ textView: UITextView) {
            changed(textView)
        }

        private func changed(_ textView: UITextView) {
            guard !settingText else { return }
            let now = (textView.text ?? "") as NSString
            var range: NSRange
            var words: String
            var delete = false
            if let e = expected, text.replacingCharacters(in: e.range, with: e.text) == now as String {
                range = e.range
                words = e.text
                delete = e.delete && e.text.isEmpty && e.range.length >= 1
            } else {
                (range, words) = FlowText.difference(text, now)
            }
            expected = nil
            guard range.length > 0 || !words.isEmpty else { text = now; return }
            let from = layout.ref(at: range.location)
            let to = layout.ref(at: range.location + range.length)
            let goesOn = straightOn == (delete ? range.location + range.length : range.location) && (range.length == 0 || delete)
            send(from: from, to: to, words: words, delete: delete, after: goesOn)
            layout.apply(range, words)
            text = now
            // What is on screen is now ahead of the page's last tree.
            shown = ""
            straightOn = range.location + (words as NSString).length
            typingLike(textView)
            measure()
        }

        private func send(from: FlowRef, to: FlowRef?, words: String, delete: Bool, after goesOn: Bool?) {
            lastKeystroke = Date()
            view?.hold()
            var edit: [String: Any] = ["a": from.bridged, "b": (to ?? from).bridged, "text": words]
            if delete { edit["key"] = "Backspace" }
            if goesOn == true { edit["caret"] = true }
            let ordinal = parent.ordinal
            engine.write(parent.host, edit) { [weak self] answer in
                self?.answered(answer, ordinal: ordinal)
            }
        }

        /// The page answered a keystroke. Take its words when nothing else is
        /// on the way, so what the page made of the keystroke shows at once.
        private func answered(_ answer: FlowAnswer?, ordinal: Int) {
            guard let view else { return }
            view.hold(0.5)
            guard let parts = answer?.flow?.parts else {
                // The page could not place it: draw what the page has.
                shown = ""
                engine.afterWriting(parent.host, "read")
                return
            }
            guard engine.keystrokesWaiting == 0, view.markedTextRange == nil else { return }
            let runs = FlowBlock.runs(parts)
            var mine: [FlowPart]?
            for run in runs { if case .lines(let n, let lines) = run, n == ordinal { mine = lines } }
            guard let mine else { return }
            let caret = answer?.caret
            let caretHere = caret.map { c in mine.contains(where: { ($0.b != nil && $0.b == c.k) || $0.i == c.i }) } ?? false
            waiting = nil
            adopt(mine, caret: caretHere ? caret : nil)
        }

        /// The delete key with the caret before the first word of the run.
        func deleteAtStart() {
            guard let first = layout.lines.first else { return }
            send(from: FlowRef(key: first.key, index: first.index, offset: 0), to: nil, words: "", delete: true, after: nil)
        }

        func textViewDidChangeSelection(_ textView: UITextView) {
            // The caret moving because of a keystroke is the keystroke's own.
            guard !settingText, expected == nil else { return }
            let sel = textView.selectedRange
            // A caret left on a marker moves to the line's words.
            if sel.length == 0, !layout.lines.isEmpty {
                let spot = layout.locate(sel.location)
                if spot.inMarker {
                    let line = layout.lines[spot.line]
                    if sel.location != line.textStart {
                        textView.selectedRange = NSRange(location: line.textStart, length: 0)
                        return
                    }
                }
            }
            if sel.length == 0, sel.location == straightOn {
                reveal(textView)
                return
            }
            straightOn = nil
            typingLike(textView)
            selecting?.cancel()
            selecting = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(140))
                guard let self, !Task.isCancelled else { return }
                self.tellSelection()
            }
            reveal(textView)
        }

        /// Tells the page where the caret or selection is, so a formatting
        /// button it owns acts on the right words.
        func tellSelection() {
            guard let view, view.isFirstResponder, !layout.lines.isEmpty else { return }
            let sel = view.selectedRange
            let value: [String: Any] = ["a": layout.ref(at: sel.location).bridged, "b": layout.ref(at: sel.location + sel.length).bridged]
            view.hold(1.2)
            engine.afterWriting(parent.host, "select", value)
        }

        func textViewDidBeginEditing(_ textView: UITextView) {
            tellSelection()
        }

        func textViewDidEndEditing(_ textView: UITextView) {
            if let waiting, !busy {
                self.waiting = nil
                adopt(waiting, caret: nil)
            }
        }

        // MARK: asked to take the keyboard

        private var focusWatch: NSObjectProtocol?

        /// A new note opens ready to write in: the screen that made it asks
        /// its first run of lines to take the keyboard.
        func listenForFocus() {
            focusWatch = NotificationCenter.default.addObserver(forName: .marbleFocusSurface, object: nil, queue: .main) { [weak self] note in
                let host = note.userInfo?["host"] as? String
                MainActor.assumeIsolated {
                    guard let self, let view = self.view, note.object as AnyObject? === self.engine, host == self.parent.host else { return }
                    view.becomeFirstResponder()
                    view.selectedRange = NSRange(location: ((view.text ?? "") as NSString).length, length: 0)
                }
            }
        }

        func stopListening() {
            if let focusWatch { NotificationCenter.default.removeObserver(focusWatch) }
            if let demo { NotificationCenter.default.removeObserver(demo) }
            focusWatch = nil
            demo = nil
        }

        // MARK: the sample drive types by itself

        private var demo: NSObjectProtocol?

        func listenForDemo() {
            demo = NotificationCenter.default.addObserver(forName: .marbleDemoWrite, object: nil, queue: .main) { [weak self] note in
                guard let script = note.userInfo?["script"] as? String else { return }
                MainActor.assumeIsolated {
                    guard let self, note.object as AnyObject? === self.engine else { return }
                    self.typeByItself(script)
                }
            }
        }

        private func typeByItself(_ script: String) {
            guard let view else { return }
            Task { @MainActor in
                view.becomeFirstResponder()
                view.selectedRange = NSRange(location: ((view.text ?? "") as NSString).length, length: 0)
                try? await Task.sleep(for: .milliseconds(400))
                for ch in script {
                    switch ch {
                    case "\u{23CE}": view.insertText("\n")
                    case "\u{232B}": view.deleteBackward()
                    default: view.insertText(String(ch))
                    }
                    try? await Task.sleep(for: .milliseconds(90))
                }
                try? await Task.sleep(for: .milliseconds(1500))
                let lines = (try? await self.engine.webView.callAsyncJavaScript("const n = document.querySelector('[contenteditable=true]'); return n ? [...n.children].slice(-4).map((e) => [e.tagName, e.getAttribute('data-list') || '', e.textContent].join(' ')).join(' | ') : 'no note'", arguments: [:], in: nil, contentWorld: .page)) as? String
                log.notice("demo write page: \(lines ?? "nothing", privacy: .public)")
                log.notice("demo write keyboard: \(view.isFirstResponder ? "native note" : "elsewhere", privacy: .public)")
                log.notice("demo write view: \((view.text ?? "").replacingOccurrences(of: "\n", with: "⏎"), privacy: .public)")
            }
        }

        // MARK: ticks

        @objc func tapped(_ gesture: UITapGestureRecognizer) {
            guard let view, gesture.state == .ended else { return }
            let point = gesture.location(in: view)
            guard let position = view.closestPosition(to: point) else { return }
            let at = view.offset(from: view.beginningOfDocument, to: position)
            let spot = layout.locate(at)
            guard spot.line < layout.lines.count else { return }
            let line = layout.lines[spot.line]
            guard line.check, let key = line.key, spot.offset == 0,
                  let words = view.position(from: view.beginningOfDocument, offset: line.textStart) else { return }
            guard point.x <= view.caretRect(for: words).minX + 2 else { return }
            view.hold(1.2)
            engine.afterWriting(key, "tick")
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

        // MARK: size and place

        func measure() {
            guard let view else { return }
            let width = view.bounds.width > 1 ? view.bounds.width : (view.window?.bounds.width ?? 390) - 40
            let height = ceil(view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
            if abs(height - parent.height) > 0.5 {
                let binding = parent.$height
                DispatchQueue.main.async { binding.wrappedValue = height }
            }
        }

        /// Keeps the caret above the keyboard in the page's scroll view.
        private func reveal(_ textView: UITextView) {
            guard textView.isFirstResponder, let end = textView.selectedTextRange?.end else { return }
            var outer: UIView? = textView.superview
            while let v = outer, !(v is UIScrollView) { outer = v.superview }
            guard let scroll = outer as? UIScrollView else { return }
            let caret = textView.caretRect(for: end)
            guard caret.origin.y.isFinite else { return }
            let rect = textView.convert(caret, to: scroll).insetBy(dx: 0, dy: -60)
            scroll.scrollRectToVisible(rect, animated: true)
        }

        // MARK: the page's formatting bar, above the keyboard

        func fitTools() {
            guard let view else { return }
            guard let tools = parent.tools, let buttons = tools.c, !buttons.isEmpty else {
                if view.inputAccessoryView != nil {
                    view.inputAccessoryView = nil
                    toolsHost = nil
                    if view.isFirstResponder { view.reloadInputViews() }
                }
                return
            }
            let bar = FlowTools(buttons: buttons, accent: parent.theme.accent, press: { [weak self] key in
                guard let self else { return }
                self.selecting?.cancel()
                self.tellSelection()
                self.view?.hold(1.2)
                self.engine.afterWriting(key, "press")
            }, done: { [weak self] in
                self?.view?.letGo()
            })
            if let host = toolsHost {
                host.rootView = bar
                return
            }
            let host = UIHostingController(rootView: bar)
            host.view.backgroundColor = .clear
            let frame = UIInputView(frame: CGRect(x: 0, y: 0, width: view.window?.bounds.width ?? 390, height: 48), inputViewStyle: .keyboard)
            frame.allowsSelfSizing = false
            host.view.translatesAutoresizingMaskIntoConstraints = false
            frame.addSubview(host.view)
            NSLayoutConstraint.activate([
                host.view.leadingAnchor.constraint(equalTo: frame.leadingAnchor),
                host.view.trailingAnchor.constraint(equalTo: frame.trailingAnchor),
                host.view.topAnchor.constraint(equalTo: frame.topAnchor),
                host.view.bottomAnchor.constraint(equalTo: frame.bottomAnchor),
            ])
            toolsHost = host
            view.inputAccessoryView = frame
            if view.isFirstResponder { view.reloadInputViews() }
        }
    }
}

// MARK: - The formatting bar

/// The page's own formatting buttons, as a row above the keyboard. A press
/// goes to the page's button, after the page has been told where the caret
/// is, so the page formats the words the person chose.
struct FlowTools: View {
    let buttons: [PageNode]
    let accent: Color
    var press: (String) -> Void
    var done: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 2) {
                    ForEach(buttons) { button in
                        Button {
                            press(button.key)
                        } label: {
                            face(button)
                                .frame(minWidth: 40, minHeight: 40)
                                .contentShape(Rectangle())
                                .background(button.on == true ? accent.opacity(0.18) : .clear, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(button.on == true ? accent : .primary)
                        .accessibilityLabel(button.name ?? button.t ?? "")
                        .accessibilityAddTraits(button.on == true ? .isSelected : [])
                    }
                }
                .padding(.horizontal, 8)
            }
            Divider().frame(height: 24)
            Button(action: done) {
                Image(systemName: "keyboard.chevron.compact.down")
                    .frame(minWidth: 44, minHeight: 40)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Hide keyboard")
        }
        .font(.system(size: 17))
        .frame(height: 48)
    }

    @ViewBuilder
    private func face(_ button: PageNode) -> some View {
        if let symbol = Self.symbol(for: button.name ?? button.t ?? "") {
            Image(systemName: symbol)
        } else {
            Text(button.t ?? "")
                .font(.system(size: 15, weight: .semibold))
                .padding(.horizontal, 6)
        }
    }

    /// The system's symbol for a formatting button, read from what it says
    /// it does. A button with no symbol shows its own words.
    static func symbol(for said: String) -> String? {
        let s = said.lowercased()
        let table: [(String, String)] = [
            ("bold", "bold"), ("italic", "italic"), ("underline", "underline"), ("strikethrough", "strikethrough"),
            ("code block", "curlybraces"), ("bulleted", "list.bullet"), ("bullet", "list.bullet"), ("numbered", "list.number"),
            ("checklist", "checklist"), ("check list", "checklist"), ("to-do", "checklist"), ("less indent", "decrease.indent"),
            ("outdent", "decrease.indent"), ("more indent", "increase.indent"), ("indent", "increase.indent"),
            ("quote", "text.quote"), ("divider", "minus"), ("rule", "minus"), ("picture", "photo"), ("image", "photo"),
            ("clear formatting", "eraser"), ("link", "link"), ("code", "chevron.left.forwardslash.chevron.right"),
            ("undo", "arrow.uturn.backward"), ("redo", "arrow.uturn.forward"),
        ]
        return table.first(where: { s.contains($0.0) })?.1
    }
}

extension Notification.Name {
    static let marbleDemoWrite = Notification.Name("MarbleDemoWrite")
    /// Asks a writing surface (`userInfo["host"]`, on the engine that is the
    /// notification's object) to take the keyboard.
    static let marbleFocusSurface = Notification.Name("MarbleFocusSurface")
}

// MARK: - The page's formatting bar, handed down

private struct PageToolsKey: EnvironmentKey {
    static let defaultValue: PageNode? = nil
}

extension EnvironmentValues {
    /// The page's formatting bar, when it has one and a surface to write in.
    var pageTools: PageNode? {
        get { self[PageToolsKey.self] }
        set { self[PageToolsKey.self] = newValue }
    }
}

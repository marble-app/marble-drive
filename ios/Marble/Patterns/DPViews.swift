import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

// The document and the parts every pattern is drawn with. Each DPML kind has
// one view; which drawn form a pattern takes is DPVocab.fitFor over the width
// the pattern itself has, the same walk the web kit makes.

// MARK: look

enum DPStyle {
    static let paper = Color(dpLight: 0xFFFFFF, dpDark: 0x16181A)
    static let paper2 = Color(dpLight: 0xF3F1EA, dpDark: 0x1E2124)
    static let paper3 = Color(dpLight: 0xECEAE1, dpDark: 0x262A2E)
    static let well = Color(dpLight: 0xF6F4EE, dpDark: 0x101214)
    static let card = Color(dpLight: 0xFFFFFF, dpDark: 0x1C1F22)
    static let ink = Color(dpLight: 0x111111, dpDark: 0xE8E6E1)
    static let muted = Color(dpLight: 0x5A5A5A, dpDark: 0xA3A7AB)
    static let faint = Color(dpLight: 0x8A8A8A, dpDark: 0x71767A)
    static let line = Color(dpLight: 0xE6E2D8, dpDark: 0x2C3135)
    static let accent = Color(dpLight: 0x4F6F8C, dpDark: 0x9DC0DC)
    static let accentSoft = Color(dpLight: 0xE8EEF3, dpDark: 0x1D2932)
    /// A swipe action's fill: the light accent in both schemes, dark enough for white words.
    static let swipe = Color(dpLight: 0x4F6F8C, dpDark: 0x4F6F8C)
    static let radius: CGFloat = 12
}

#if canImport(UIKit)
extension UIColor {
    convenience init(dpHex: UInt32) {
        self.init(red: CGFloat((dpHex >> 16) & 0xFF) / 255, green: CGFloat((dpHex >> 8) & 0xFF) / 255, blue: CGFloat(dpHex & 0xFF) / 255, alpha: 1)
    }
}
#else
extension NSColor {
    convenience init(dpHex: UInt32) {
        self.init(srgbRed: CGFloat((dpHex >> 16) & 0xFF) / 255, green: CGFloat((dpHex >> 8) & 0xFF) / 255, blue: CGFloat(dpHex & 0xFF) / 255, alpha: 1)
    }
}
#endif

extension Color {
    init(dpLight: UInt32, dpDark: UInt32) {
        #if canImport(UIKit)
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(dpHex: dpDark) : UIColor(dpHex: dpLight) })
        #else
        self.init(nsColor: NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(dpHex: dpDark) : NSColor(dpHex: dpLight) })
        #endif
    }
}

/// A card on paper: one hairline all the way round, never a coloured edge.
struct DPCardBackground: ViewModifier {
    var fill: Color = DPStyle.card
    func body(content: Content) -> some View {
        content
            .background(fill, in: RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: DPStyle.radius, style: .continuous).strokeBorder(DPStyle.line, lineWidth: 1))
    }
}

extension View {
    func dpCard(_ fill: Color = DPStyle.card) -> some View { modifier(DPCardBackground(fill: fill)) }

    /// The width this view is given, kept in `width` as it changes: what a
    /// pattern measures before it picks its drawn form.
    func dpMeasureWidth(_ width: Binding<CGFloat>) -> some View {
        onGeometryChange(for: CGFloat.self, of: { $0.size.width }) { width.wrappedValue = $0 }
    }
}

private struct DPLabelsLeftKey: EnvironmentKey { static let defaultValue = false }
private struct DPInPageKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    /// Drawn inside a page that scrolls (a DPML region of a live page), so a
    /// pattern adds no bar or scroll view of its own.
    var dpInPage: Bool {
        get { self[DPInPageKey.self] }
        set { self[DPInPageKey.self] = newValue }
    }

    /// A form that has room puts its labels beside its fields.
    var dpLabelsLeft: Bool {
        get { self[DPLabelsLeftKey.self] }
        set { self[DPLabelsLeftKey.self] = newValue }
    }
}

/// Words and chips that wrap onto as many lines as they need.
struct DPFlow: Layout {
    var spacing: CGFloat = 6
    var lineSpacing: CGFloat = 4

    /// A part as wide as it likes, or, when that is wider than the line, as
    /// tall as it is at the line's width: a part that wraps (chips inside a
    /// chip line) says how tall it really is.
    static func measure(_ s: LayoutSubview, _ maxW: CGFloat) -> CGSize {
        let ideal = s.sizeThatFits(.unspecified)
        guard ideal.width > maxW, maxW.isFinite else { return ideal }
        let fitted = s.sizeThatFits(ProposedViewSize(width: maxW, height: nil))
        return CGSize(width: min(fitted.width, maxW), height: fitted.height)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxW = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, rowH: CGFloat = 0, widest: CGFloat = 0
        for s in subviews {
            let size = Self.measure(s, maxW)
            if x > 0, x + size.width > maxW { y += rowH + lineSpacing; x = 0; rowH = 0 }
            x += size.width + spacing
            rowH = max(rowH, size.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, maxW), height: y + rowH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, rowH: CGFloat = 0
        for s in subviews {
            let size = Self.measure(s, bounds.width)
            if x > bounds.minX, x + size.width > bounds.maxX { y += rowH + lineSpacing; x = bounds.minX; rowH = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width + spacing
            rowH = max(rowH, size.height)
        }
    }
}

// MARK: the document

/// A whole DPML document. An app (dp-app) owns its navigation; anything else
/// is a page that scrolls, in a stack its overview-details can push onto.
struct DPDocumentView: View {
    let document: DPDocument

    private var app: DPNode? {
        let kids = document.root.children
        return kids.count == 1 && kids[0].kind == "app" ? kids[0] : nil
    }

    var body: some View {
        Group {
            if let app {
                DPAppView(node: app)
            } else {
                NavigationStack {
                    ScrollViewReader { proxy in
                        ScrollView {
                            DPChildren(node: document.root, skipTitle: document.title)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .modifier(DPTourHost(scrollTo: { id in withAnimation { proxy.scrollTo(id) } }))
                        .environment(\.dpScrollTo, { id in withAnimation { proxy.scrollTo(id, anchor: .top) } })
                        .onChange(of: document.scrolledTo) { _, id in if let id { withAnimation { proxy.scrollTo(id, anchor: .top) } } }
                    }
                    .background(DPStyle.paper)
                    .navigationTitle(document.title)
                    #if os(iOS)
                    .navigationBarTitleDisplayMode(.large)
                    #endif
                }
            }
        }
        .environment(document)
        .dpRefusals(document)
        .tint(DPStyle.accent)
    }
}

/// A DPML region of a page the app draws natively: the patterns in the
/// page's own column, with no bar and no scroll view of their own. The page
/// scrolls them, and a detail that pushes goes onto the page's own stack.
struct DPRegionView: View {
    let document: DPDocument

    var body: some View {
        DPChildren(node: document.root)
            .modifier(DPTourHost())
            .environment(document)
            .environment(\.dpInPage, true)
            .dpRefusals(document)
            .tint(DPStyle.accent)
    }
}

/// A node's children, top to bottom. A first heading that only repeats the
/// title the bar already shows is the title, so it is not drawn twice.
struct DPChildren: View {
    let node: DPNode
    var skipTitle: String? = nil
    var spacing: CGFloat = 16

    var body: some View {
        VStack(alignment: .leading, spacing: spacing) {
            ForEach(Array(node.children.enumerated()), id: \.element.id) { i, child in
                if !(i == 0 && child.kind == "html" && (child.tag ?? "").hasPrefix("h") && child.text == skipTitle) {
                    DPNodeView(node: child)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct DPNodeView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    /// A node with `when` shows only while it holds: inside a form, over its
    /// fields; elsewhere, over the page.
    var body: some View {
        if doc.shows(node) { kind.id(node.id).dpTourTarget(node.attrs["id"]) }
    }

    @ViewBuilder private var kind: some View {
        switch node.kind {
        case "html": DPHTMLView(node: node)
        case "app": DPAppView(node: node)
        case "place", "tab", "doc": DPChildren(node: node)
        case "overview-detail": DPOverviewDetailView(node: node)
        case "collection": DPCollectionView(node: node)
        case "tabs": DPTabsView(node: node)
        case "dashboard": DPDashboardView(node: node)
        case "form": DPFormView(node: node)
        case "fieldset": DPFieldsetView(node: node)
        case "field": DPFormFieldView(node: node)
        case "stat": DPStatView(node: node, asRow: nil)
        case "value": DPValueView(node: node)
        case "island": DPIslandView(node: node)
        case "view": DPLensView(node: node)
        case "action": DPActionButton(node: node)
        case "steps": DPStepsView(node: node)
        case "step": DPChildren(node: node)
        case "document": if node.attrs["read"] != nil { DPReaderView(node: node) } else { DPDocumentWithComments(node: node) }
        case "banner": DPBannerView(node: node)
        case "sheet": DPSheetView(node: node)
        case "rule": DPRuleNote(node: node)
        case "picture":
            // A form's picture draws the form's values (a configurator's preview).
            if let pic = node.picture { DPPictureView(picture: pic, scope: doc.scope(for: node)).frame(maxWidth: 420, maxHeight: 260).frame(maxWidth: .infinity) }
        case "contents": DPContentsView(node: node)
        case "tour": DPTourView(node: node)
        // An element from a later version than this kit: its words and
        // children, as the web draws an element it does not know (SPEC §15).
        case "unknown": DPChildren(node: node)
        default: EmptyView()
        }
    }
}

// MARK: words

struct DPHTMLView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        switch node.tag ?? "p" {
        case "h1": words.font(.largeTitle.weight(.semibold))
        case "h2": words.font(.title2.weight(.semibold)).padding(.top, 4)
        case "h3": words.font(.title3.weight(.semibold))
        case "h4", "h5", "h6": words.font(.headline)
        case "blockquote": words.italic().foregroundStyle(DPStyle.muted).padding(.leading, 14)
        case "figcaption", "legend": words.font(.footnote).foregroundStyle(DPStyle.muted)
        case "pre": Text(verbatim: node.text ?? "").font(.system(.footnote, design: .monospaced)).padding(10).frame(maxWidth: .infinity, alignment: .leading).background(DPStyle.paper2, in: RoundedRectangle(cornerRadius: 8))
        case "hr": Divider()
        case "img": DPPicture(src: node.src, alt: node.alt)
        case "a":
            if let href = node.href, let url = URL(string: href) {
                Link(node.text ?? href, destination: url)
            } else {
                words
            }
        case "ul", "ol":
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(node.children.enumerated()), id: \.element.id) { i, li in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(node.tag == "ol" ? "\(i + 1)." : "•").foregroundStyle(DPStyle.muted).monospacedDigit()
                        if li.children.isEmpty { DPHTMLView(node: li) } else { DPChildren(node: li, spacing: 6) }
                    }
                }
            }
        default:
            if node.children.isEmpty { words } else { DPChildren(node: node) }
        }
    }

    /// The line, with any derived value computed in place, and its bold,
    /// italics, links and code.
    private var words: Text {
        if node.runs.isEmpty, let html = node.html { return Text(DPInline.attributed(DPInline.runs(html), base: doc.base)) }
        guard !node.runs.isEmpty else { return Text(verbatim: node.text ?? "") }
        var s = AttributedString()
        for run in node.runs {
            if let t = run.text {
                s += AttributedString(t)
            } else if let a = run.valueAttrs {
                var v = AttributedString(DPValueView.text(a, doc: doc))
                v.inlinePresentationIntent = .stronglyEmphasized
                s += v
            }
        }
        return Text(s)
    }
}

struct DPPicture: View {
    let src: String?
    let alt: String?
    @Environment(DPDocument.self) private var doc: DPDocument?

    var body: some View {
        if let url = doc?.resolve(src) ?? src.flatMap({ URL(string: $0) }) {
            DPPictureImage(url: url) { image in
                image.resizable().scaledToFit()
            } placeholder: {
                Text(alt ?? "").font(.footnote).foregroundStyle(DPStyle.muted)
            }
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .accessibilityLabel(alt ?? "")
        } else if let alt {
            Text(alt).font(.footnote).foregroundStyle(DPStyle.muted)
        }
    }
}

/// Pictures read from `data:` and `file:` URLs, so a plan dragged over its
/// picture does not decode it again on every frame.
enum DPPictureCache {
    @MainActor static var images: [String: Image] = [:]
}

/// A picture at a URL: fetched, or, for a `data:` or `file:` URL, read at once.
struct DPPictureImage<Content: View, Placeholder: View>: View {
    let url: URL
    @ViewBuilder let content: (Image) -> Content
    @ViewBuilder let placeholder: () -> Placeholder

    var body: some View {
        if let image = Self.local(url) {
            content(image)
        } else {
            AsyncImage(url: url) { phase in
                if let image = phase.image { content(image) } else { placeholder() }
            }
        }
    }

    @MainActor static func local(_ url: URL) -> Image? {
        guard url.scheme == "data" || url.scheme == "file" else { return nil }
        let key = url.absoluteString
        if let hit = DPPictureCache.images[key] { return hit }
        let image = decode(url)
        if let image { DPPictureCache.images[key] = image }
        return image
    }

    private static func decode(_ url: URL) -> Image? {
        let data: Data?
        switch url.scheme {
        case "data":
            let s = url.absoluteString
            guard let comma = s.firstIndex(of: ",") else { return nil }
            let head = s[s.startIndex..<comma], body = String(s[s.index(after: comma)...])
            data = head.hasSuffix(";base64") ? Data(base64Encoded: body.removingPercentEncoding ?? body, options: .ignoreUnknownCharacters) : body.removingPercentEncoding.map { Data($0.utf8) }
        case "file":
            data = try? Data(contentsOf: url)
        default:
            return nil
        }
        guard let data else { return nil }
        #if canImport(UIKit)
        return UIImage(data: data).map { Image(uiImage: $0) }
        #else
        return NSImage(data: data).map { Image(nsImage: $0) }
        #endif
    }
}

extension DPInline {
    /// Runs as SwiftUI draws them: bold, italics and code as their intents, a
    /// link tinted and pressable (resolved against the page's base).
    static func attributed(_ runs: [DPInlineRun], base: URL? = nil) -> AttributedString {
        var out = AttributedString()
        for r in runs {
            var a = AttributedString(r.text)
            var intent: InlinePresentationIntent = []
            if r.bold { intent.insert(.stronglyEmphasized) }
            if r.italic { intent.insert(.emphasized) }
            if r.code { intent.insert(.code) }
            if !intent.isEmpty { a.inlinePresentationIntent = intent }
            if let h = r.href, let u = URL(string: h, relativeTo: base) { a.link = u.absoluteURL }
            out += a
        }
        return out
    }
}

/// What the document has to say where the person is looking: a gesture it
/// refused (`unique`, a rule that refuses), the words an action says after
/// it acts (with Undo), and, before an action that names the person, who
/// they are.
struct DPRefusalAlert: ViewModifier {
    let document: DPDocument
    @State private var name = ""

    func body(content: Content) -> some View {
        content
            .alert("Not saved", isPresented: Binding(get: { document.refusal != nil }, set: { if !$0 { document.refusal = nil } })) {
                Button("OK", role: .cancel) { document.refusal = nil }
            } message: {
                Text(document.refusal ?? "")
            }
            .alert("Who are you?", isPresented: Binding(get: { document.waitingForMe != nil }, set: { if !$0 { document.waitingForMe = nil } })) {
                TextField("Your name", text: $name)
                ForEach(document.personNames().prefix(4), id: \.self) { n in Button(n) { document.setMe(n) } }
                Button("Continue") { document.setMe(name) }
                Button("Cancel", role: .cancel) { document.waitingForMe = nil }
            } message: {
                Text("This app notes who made each change.")
            }
            .overlay(alignment: .bottom) {
                if let words = document.said {
                    HStack(spacing: 14) {
                        Text(words).font(.subheadline)
                        Button("Undo") { document.undo(); document.said = nil }.font(.subheadline.weight(.semibold))
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task(id: words) {
                        try? await Task.sleep(for: .seconds(4))
                        if document.said == words { withAnimation { document.said = nil } }
                    }
                }
            }
            .animation(.snappy, value: document.said)
    }
}

extension View {
    func dpRefusals(_ document: DPDocument) -> some View { modifier(DPRefusalAlert(document: document)) }
}

/// A part only a web engine can draw. The phone shows what it says it shows.
struct DPIslandView: View {
    let node: DPNode

    var body: some View {
        Label {
            Text(node.alt ?? "").foregroundStyle(DPStyle.ink)
        } icon: {
            Image(systemName: "globe").foregroundStyle(DPStyle.muted)
        }
        .font(.subheadline)
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .dpCard(DPStyle.paper2)
    }
}

/// A derived number inside a line of words.
struct DPValueView: View {
    let node: DPNode
    @Environment(DPDocument.self) private var doc

    var body: some View {
        Text(Self.text(node.attrs, doc: doc)).fontWeight(.semibold).monospacedDigit()
    }

    /// The number a stat or value works out, for a bar or a ring.
    static func number(_ a: [String: String], doc: DPDocument) -> Double? {
        if let calc = a["calc"] { return DPExpr.num(doc.value(calc, in: doc.pageScope)) }
        var c = doc.collection(a["of"])
        if a["shown"] != nil, let full = c {
            let tmp = DPNode(id: full.id, kind: "collection")
            tmp.fields = full.fields
            tmp.items = doc.visible(full)
            c = tmp
        }
        return DPDerive.derive(c, measure: a["measure"] ?? "count", whereClause: a["where"], page: { doc.pageTarget($0) })
    }

    static func text(_ a: [String: String], doc: DPDocument) -> String {
        if let calc = a["calc"] {
            let money = a["format"] == "money"
            return DPDerive.format(doc.value(calc, in: doc.pageScope), a["format"] ?? (money ? "money" : "number"))
        }
        var c = doc.collection(a["of"])
        // shown: only the records the collection shows now (its where and the person's filter).
        if a["shown"] != nil, let full = c {
            let tmp = DPNode(id: full.id, kind: "collection")
            tmp.fields = full.fields
            tmp.items = doc.visible(full)
            c = tmp
        }
        let v = DPDerive.derive(c, measure: a["measure"] ?? "count", whereClause: a["where"], page: { doc.pageTarget($0) })
        let field = (a["measure"] ?? "").split(separator: ":").dropFirst().first.map(String.init)
        let currency = field.flatMap { c?.field(named: $0)?.attrs["currency"] } ?? "USD"
        return DPDerive.format(v, a["format"], currency: currency)
    }
}

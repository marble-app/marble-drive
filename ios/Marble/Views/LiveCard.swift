import SwiftUI
import UIKit
import WebKit

/// Something an agent drew in a conversation: the live progress widget a turn
/// is drawn as (`progress.drawn`, redrawn as the work moves), or a
/// ```marble-visual card in its reply. Either is a small page of its own, as
/// in the drive's chat (runtime/chat-visual.js): the same base sheet and
/// tokens, run in a web view of its own with no cookies and no way to
/// navigate, in the app's palette. It says how tall it is, and a press on one
/// of its answers comes back as the next message.
struct LiveCard: View {
    let html: String
    /// A progress drawing sits flush in the turn; a visual has its own padding.
    var flush = false
    var answer: ((String) -> Void)? = nil
    var draft: ((String) -> Void)? = nil
    /// Its answers move around the app and start no turn (the Projects
    /// board): no cap on how many, and the card is not marked answered.
    var navigates = false
    /// A folder's colour for the card's accent, when the work belongs to one.
    var accent: Color? = nil
    /// Taller than this, the card scrolls inside itself, or is cut.
    var maxHeight: CGFloat? = nil
    /// A preview: cut at `maxHeight` with a fade at its foot, never scrolled.
    var clips = false
    /// The type size the drawing is laid out in; nil is the conversation's.
    var fontSize: CGFloat? = nil
    /// Off for a preview inside something pressed as a whole (a tile).
    var interactive = true

    @Environment(\.colorScheme) private var scheme
    @State private var height: CGFloat

    init(html: String, flush: Bool = false, accent: Color? = nil, maxHeight: CGFloat? = nil, clips: Bool = false, fontSize: CGFloat? = nil, interactive: Bool = true, answer: ((String) -> Void)? = nil, draft: ((String) -> Void)? = nil, navigates: Bool = false) {
        self.html = html
        self.flush = flush
        self.accent = accent
        self.maxHeight = maxHeight
        self.clips = clips
        self.fontSize = fontSize
        self.interactive = interactive
        self.answer = answer
        self.draft = draft
        self.navigates = navigates
        _height = State(initialValue: LiveCard.heights[LiveCard.slot(html, fontSize: fontSize)] ?? (flush ? 44 : 96))
    }

    /// Heights already measured, so a card scrolled away and back does not
    /// jump while it measures again. Kept per type size: a tile's drawing is
    /// smaller type in a narrower column, and so a different height.
    @MainActor static var heights: [Int: CGFloat] = [:]
    static func slot(_ html: String, fontSize: CGFloat?) -> Int {
        var hasher = Hasher()
        hasher.combine(html)
        hasher.combine(fontSize)
        return hasher.finalize()
    }

    private var cut: Bool { clips && (maxHeight.map { height > $0 + 1 } ?? false) }

    var body: some View {
        let shown = maxHeight.map { min(height, $0) } ?? height
        LiveFrame(html: html, flush: flush, dark: scheme == .dark, accent: accent, fontSize: fontSize, scrolls: !clips && (maxHeight.map { height > $0 } ?? false), height: $height, answer: answer, draft: draft, navigates: navigates)
            .frame(height: shown)
            .frame(maxWidth: .infinity)
            // What is cut fades out rather than stopping at an edge, so it
            // reads as more to come.
            .mask {
                if cut {
                    LinearGradient(stops: [
                        .init(color: .black, location: 0),
                        .init(color: .black, location: max(0, 1 - 64 / max(shown, 64))),
                        .init(color: .clear, location: 1),
                    ], startPoint: .top, endPoint: .bottom)
                } else {
                    Rectangle()
                }
            }
            .allowsHitTesting(interactive)
            .animation(Motion.settle, value: height)
    }
}

struct LiveFrame: UIViewRepresentable {
    /// Whether a press may answer: a card that answers in a loop is a bug,
    /// and a bug must not be able to start a dozen turns.
    static func admits(sends: Int, since last: TimeInterval, navigates: Bool) -> Bool {
        (navigates || sends < 12) && last > 0.6
    }

    let html: String
    let flush: Bool
    let dark: Bool
    var accent: Color? = nil
    var fontSize: CGFloat? = nil
    var scrolls = false
    @Binding var height: CGFloat
    var answer: ((String) -> Void)?
    var draft: ((String) -> Void)?
    var navigates = false

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    /// The page's tokens: what a reload is for, past dark and light.
    var theme: String { LiveDocument.tokens(dark: dark, accent: accent, fontSize: fontSize) }

    /// One store for every card: none keeps anything, and one is cheaper
    /// than one each when a grid shows a dozen.
    @MainActor static let store = WKWebsiteDataStore.nonPersistent()

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = Self.store
        configuration.userContentController.add(WeakHandler(context.coordinator), name: "marbleVisual")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.scrollView.bounces = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.navigationDelegate = context.coordinator
        view.isInspectable = true
        context.coordinator.load(view, html: html, dark: dark)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        let coordinator = context.coordinator
        coordinator.parent = self
        if view.scrollView.isScrollEnabled != scrolls { view.scrollView.isScrollEnabled = scrolls }
        if coordinator.mustReload(for: self) {
            coordinator.load(view, html: html, dark: dark)
        } else if html != coordinator.html {
            coordinator.redraw(view, html: html)
        }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "marbleVisual")
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var parent: LiveFrame
        var html = ""
        var dark = false
        /// The theme the page was built with: the folder's colour and the
        /// type size arrive, or change, after a card has drawn.
        var theme = ""
        private var ready = false
        private var sends = 0
        private var lastSend = Date.distantPast

        init(_ parent: LiveFrame) {
            self.parent = parent
        }

        func load(_ view: WKWebView, html: String, dark: Bool) {
            self.html = html
            self.dark = dark
            theme = parent.theme
            ready = false
            view.loadHTMLString(LiveDocument.page(source: html, dark: dark, flush: parent.flush, accent: parent.accent, fontSize: parent.fontSize), baseURL: nil)
        }

        /// Whether the page has to be built again for this frame, not only
        /// given new markup.
        func mustReload(for frame: LiveFrame) -> Bool {
            frame.dark != dark || frame.theme != theme
        }

        /// A drawing redrawn: the new markup goes into the same page, so
        /// nothing reloads or flashes.
        func redraw(_ view: WKWebView, html: String) {
            self.html = html
            guard ready else {
                load(view, html: html, dark: dark)
                return
            }
            view.callAsyncJavaScript("window.__marbleHost && window.__marbleHost({ what: 'source', html })", arguments: ["html": html], in: nil, in: .page) { _ in }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            ready = true
        }

        // Nothing in a card navigates. A link it holds opens in Safari.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.absoluteString == "about:blank" || action.navigationType == .other && !ready {
                return decisionHandler(.allow)
            }
            if action.navigationType == .linkActivated, ["http", "https", "mailto"].contains(url.scheme ?? "") {
                UIApplication.shared.open(url)
            }
            decisionHandler(.cancel)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let what = body["what"] as? String else { return }
            switch what {
            case "size":
                guard let h = (body["height"] as? NSNumber)?.doubleValue, h.isFinite, h > 0 else { return }
                let height = CGFloat(min(h, 4000)).rounded(.up)
                LiveCard.heights[LiveCard.slot(html, fontSize: parent.fontSize)] = height
                if abs(height - parent.height) > 0.5 { parent.height = height }
            case "answer", "draft":
                let text = String((body["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
                guard !text.isEmpty else { return }
                if what == "draft" {
                    parent.draft?(text)
                    return
                }
                guard LiveFrame.admits(sends: sends, since: Date().timeIntervalSince(lastSend), navigates: parent.navigates) else { return }
                sends += 1
                lastSend = Date()
                if let answer = parent.answer {
                    answer(text)
                    if !parent.navigates {
                        message.webView?.evaluateJavaScript("window.__marbleHost && window.__marbleHost({ what: 'answered' })")
                    }
                } else {
                    parent.draft?(text)
                }
            default:
                break
            }
        }
    }

    /// The content controller keeps its handlers; this keeps it from keeping
    /// the card.
    final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var target: (any WKScriptMessageHandler)?
        init(_ target: any WKScriptMessageHandler) { self.target = target }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.userContentController(controller, didReceive: message)
        }
    }
}

/// The page a card runs in: the drive chat's base sheet and tokens, in the
/// app's palette, and a bridge that speaks to the app instead of to a parent
/// frame. Kept in step with visualDocument in runtime/chat-visual.js.
enum LiveDocument {
    static func page(source: String, dark: Bool, flush: Bool, accent: Color? = nil, fontSize: CGFloat? = nil) -> String {
        """
        <!doctype html>
        <html lang="en" style="color-scheme: \(dark ? "dark" : "light")">
        <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
        <style id="marble-theme">:root { \(tokens(dark: dark, accent: accent, fontSize: fontSize)) }</style>
        <style>\(base)</style>
        </head>
        <body><div class="marble-fit"\(flush ? " data-flush" : "")>\(source)</div>
        <script>\(bridge)</script>
        </body></html>
        """
    }

    static func tokens(dark: Bool, accent: Color? = nil, fontSize: CGFloat? = nil) -> String {
        let traits = UITraitCollection(userInterfaceStyle: dark ? .dark : .light)
        func hex(_ color: Color) -> String {
            let ui = UIColor(color).resolvedColor(with: traits)
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            ui.getRed(&r, green: &g, blue: &b, alpha: &a)
            return String(format: "#%02x%02x%02x", Int(round(r * 255)), Int(round(g * 255)), Int(round(b * 255)))
        }
        let pairs: [(String, String)] = [
            ("ink", hex(Palette.ink)), ("muted", hex(Palette.muted)), ("faint", hex(Palette.faint)), ("placeholder", hex(Palette.faint)),
            ("line", hex(Palette.line)), ("paper", hex(Palette.paper)), ("paper-2", hex(Palette.paper2)), ("paper-3", hex(Palette.paper3)),
            ("card", hex(Palette.card)), ("accent", hex(Palette.accent)), ("accent-soft", hex(Palette.accentSoft)), ("accent-ink", hex(Palette.accentInk)),
            ("danger", hex(Palette.danger)), ("caution", hex(Palette.caution)), ("radius", "12px"),
            ("ui-font", "-apple-system, system-ui, sans-serif"), ("settle", "cubic-bezier(.22, 1, .36, 1)"), ("snap", "cubic-bezier(.4, 0, .2, 1)"),
            ("visual-font-size", "\(Int((fontSize ?? 15).rounded()))px"),
        ]
        var all = pairs
        if let accent {
            // A folder's colour, the way the Drive page derives a tinted
            // folder's accents from its one colour.
            let ink = UIColor(accent).resolvedColor(with: traits)
            let card = UIColor(Palette.card).resolvedColor(with: traits)
            let soft = ink.mixed(into: card, dark ? 0.2 : 0.14)
            let light = dark ? ink : ink.mixed(into: .white, 0.55)
            all.removeAll { ["accent", "accent-soft", "accent-ink"].contains($0.0) }
            all += [("accent", light.cssHex), ("accent-soft", soft.cssHex), ("accent-ink", ink.cssHex)]
        }
        return all.map { "--\($0.0): \($0.1);" }.joined(separator: " ")
    }

    // The drive chat's base sheet (BASE in runtime/chat-visual.js).
    static let base = """
      *, *::before, *::after { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: transparent; }
      body {
        font: var(--visual-font-size, 14px)/1.5 var(--ui-font, -apple-system, sans-serif);
        color: var(--ink); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
        -webkit-text-size-adjust: 100%;
      }
      .marble-fit { padding: 12px; display: grid; gap: 10px; align-content: start; }
      .marble-fit[data-flush] { padding: 2px 0; }
      h1, h2, h3, h4 { margin: 0; font-weight: 500; letter-spacing: -.01em; }
      h1 { font-size: 1.15rem; } h2 { font-size: 1rem; } h3 { font-size: .85rem; color: var(--muted); }
      p { margin: 0; } ul, ol { margin: 0; padding-left: 1.15em; }
      a { color: var(--accent-ink); }
      small, .meta { font-size: .78rem; color: var(--muted); line-height: 1.45; }
      .label { font-size: 13px; font-weight: 600; }
      .quiet { color: var(--faint); }
      hr { border: 0; border-top: 1px solid var(--line); margin: 2px 0; }
      code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
      code { background: var(--paper-2); padding: 1px 4px; border-radius: 4px; }
      svg { display: block; max-width: 100%; height: auto; }
      img { max-width: 100%; }
      input, select, textarea, button { font: inherit; color: inherit; }
      input, select, textarea, progress, meter { accent-color: var(--accent-ink); }
      button { background: none; border: 0; padding: 0; cursor: pointer; color: inherit; }
      :focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
      .stack { display: grid; gap: 8px; align-content: start; }
      .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); }
      .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: grid; gap: 6px; align-content: start; }
      .pick {
        display: grid; gap: 4px; text-align: left; align-content: start;
        background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px;
        transition: border-color 200ms var(--settle), background-color 200ms var(--settle), box-shadow 200ms var(--settle);
      }
      .pick:active { background: var(--paper-2); }
      .pick[aria-pressed="true"] { border-color: var(--accent-ink); background: color-mix(in srgb, var(--accent) 10%, var(--card)); box-shadow: inset 0 0 0 1px var(--accent-ink); }
      .pick > b { font-weight: 500; }
      .pill {
        display: inline-flex; align-items: center; gap: 5px; min-height: 44px; padding: 0 12px;
        font-size: .8rem; font-weight: 500; border: 1px solid var(--line); border-radius: 999px;
        transition: background-color 110ms var(--snap), border-color 200ms var(--settle);
      }
      .pill:active { background: var(--paper-2); }
      .pill[aria-pressed="true"] { border-color: var(--accent-ink); color: var(--accent-ink); background: var(--accent-soft); }
      .send {
        display: inline-flex; width: fit-content; align-items: center; min-height: 44px; padding: 0 16px; border-radius: 999px;
        font-size: .85rem; font-weight: 500; background: var(--ink); color: var(--paper);
        transition: background-color 110ms var(--snap);
      }
      .send:active { background: color-mix(in srgb, var(--ink) 70%, var(--paper)); }
      :root[data-answered] .send { background: var(--paper-3); color: var(--muted); }
      input, select, textarea { font-size: max(16px, 1em); }
      @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
    """

    // The bridge (BRIDGE in runtime/chat-visual.js), speaking to the app.
    static let bridge = """
      (() => {
        const fit = document.querySelector('.marble-fit');
        const post = (message) => { try { webkit.messageHandlers.marbleVisual.postMessage(message); } catch {} };
        let last = -1;
        const measure = () => {
          const height = Math.ceil(fit.getBoundingClientRect().height);
          if (height > 0 && height !== last) { last = height; post({ what: 'size', height }); }
        };
        const send = (what, text) => post({ what, text: String(text == null ? '' : text) });
        window.marble = { answer: (text) => send('answer', text), draft: (text) => send('draft', text), resize: measure };
        new ResizeObserver(measure).observe(fit);
        addEventListener('load', measure);
        addEventListener('click', (event) => {
          const el = event.target && event.target.closest && event.target.closest('[data-answer], [data-draft]');
          if (!el) return;
          if (el.hasAttribute('aria-pressed') && el.parentElement) {
            for (const other of el.parentElement.querySelectorAll('[aria-pressed]')) other.setAttribute('aria-pressed', 'false');
            el.setAttribute('aria-pressed', 'true');
          }
          if (el.hasAttribute('data-answer')) send('answer', el.getAttribute('data-answer'));
          else send('draft', el.getAttribute('data-draft'));
        });
        window.__marbleHost = (data) => {
          if (!data) return;
          if (data.what === 'answered') document.documentElement.dataset.answered = '';
          if (data.what === 'source' && typeof data.html === 'string') {
            fit.innerHTML = data.html;
            for (const old of fit.querySelectorAll('script')) {
              const run = document.createElement('script');
              run.textContent = '{\\n' + old.textContent + '\\n}';
              old.replaceWith(run);
            }
            measure();
          }
        };
        requestAnimationFrame(measure);
        setTimeout(measure, 120);
      })();
    """
}

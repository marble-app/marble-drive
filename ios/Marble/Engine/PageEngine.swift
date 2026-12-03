import Foundation
import Observation
import SwiftUI
import UIKit
import WebKit

/// One document, running.
///
/// The page loads in a WKWebView exactly as it does in a browser: its own
/// script, the host's runtime, the live stream of edits. native.js reads what
/// the page shows and posts it here as a `PageTree`, which the native screen
/// draws. A gesture on the native screen comes back through `act`, and lands
/// on the page's own element, so the page files the op the way it always does.
///
/// The same web view is the Web view of the document: switching to it shows
/// the page that was running underneath all along.
@MainActor
@Observable
final class PageEngine {
    enum Phase: Equatable { case loading, ready, failed(String) }

    let path: String
    private(set) var tree: PageTree?
    private(set) var phase: Phase = .loading
    /// Goes up each time the page changes, for animating what moved.
    private(set) var revision = 0
    /// The day read as a story, once Today's story has asked for it.
    private(set) var story: DayStoryTree?
    private(set) var storyRevision = 0
    /// The page's own styles and drawn symbols, for showing its components
    /// as themselves; sent once and again only when they change.
    @ObservationIgnored private(set) var storyStyle = ""
    @ObservationIgnored private(set) var storySprites = ""
    @ObservationIgnored private var storyWanted = false
    @ObservationIgnored private var loads = 0
    @ObservationIgnored private var storyAskedOn = -1

    @ObservationIgnored let webView: WKWebView
    @ObservationIgnored private let bridge: Bridge
    @ObservationIgnored private weak var client: DriveClient?
    @ObservationIgnored var onOpenDocument: ((String) -> Void)?
    @ObservationIgnored private var islandShots: [String: UIImage] = [:]
    @ObservationIgnored private var lastUsed = Date()

    init(path: String, client: DriveClient) {
        self.path = path
        self.client = client
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.applicationNameForUserAgent = "MarbleiOS/1"
        configuration.defaultWebpagePreferences.preferredContentMode = .mobile
        client.configure(configuration)
        let bridge = Bridge()
        self.bridge = bridge
        let controller = configuration.userContentController
        controller.add(bridge, name: "marbleNative")
        if let source = Self.nativeScript {
            controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        controller.addUserScript(WKUserScript(source: Self.frameScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.allowsBackForwardNavigationGestures = false
        webView.isInspectable = true
        self.webView = webView
        webView.navigationDelegate = bridge
        webView.uiDelegate = bridge
        bridge.engine = self
        load()
    }

    private static let nativeScript: String? = {
        guard let url = Bundle.main.url(forResource: "native", withExtension: "js") else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }()

    /// In the app the frame is native, so the page's own drive bar steps
    /// aside and the page starts at the top of its view.
    private static let frameScript = """
    (() => {
      const s = document.createElement('style');
      s.setAttribute('data-marble-transient', '');
      s.textContent = 'marble-shell{display:none!important} html:root:root{margin-top:0!important;margin-left:0!important;--marble-shell-top:0px!important;--marble-shell-left:0px!important;height:100%!important}';
      (document.head || document.documentElement).append(s);
    })();
    """

    func load() {
        guard let client else { return }
        loads += 1
        phase = .loading
        Task {
            webView.load(URLRequest(url: client.pageURL(path)))
        }
    }

    func reload() {
        islandShots = [:]
        load()
    }

    func touch() { lastUsed = Date() }
    var idleFor: TimeInterval { Date().timeIntervalSince(lastUsed) }

    // MARK: from the page

    fileprivate func received(_ message: [String: Any]) {
        switch message["type"] as? String {
        case "tree":
            guard let json = message["json"] as? String, let data = json.data(using: .utf8) else { return }
            do {
                let next = try JSONDecoder().decode(PageTree.self, from: data)
                let first = tree == nil
                if first {
                    tree = next
                } else {
                    withAnimation(.smooth(duration: 0.35)) { tree = next }
                }
                revision += 1
                islandShots = [:]
                phase = .ready
            } catch {
                log.error("tree decode failed: \(String(describing: error), privacy: .public)")
            }
            askForStory()
        case "story":
            guard let json = message["json"] as? String else { return }
            Task { @MainActor in
                let decoded = await Task.detached(priority: .userInitiated) { () -> DayStoryTree? in
                    try? JSONDecoder().decode(DayStoryTree.self, from: Data(json.utf8))
                }.value
                guard var next = decoded else {
                    log.error("story decode failed")
                    return
                }
                if let style = next.style { self.storyStyle = style }
                if let sprites = next.sprites { self.storySprites = sprites }
                next.style = nil
                next.sprites = nil
                self.story = next
                self.storyRevision += 1
            }
        case "error":
            log.error("native.js: \(message["message"] as? String ?? "", privacy: .public)")
        default:
            break
        }
    }

    fileprivate func failed(_ error: Error) {
        let code = (error as NSError).code
        if code == NSURLErrorCancelled { return }
        if tree == nil { phase = .failed(error.localizedDescription) }
    }

    fileprivate func finishedLoading() {
        // A page that never posts (no body, a script error before the bridge)
        // is still shown, as a page.
        Task {
            try? await Task.sleep(for: .seconds(4))
            if self.tree == nil, self.phase == .loading { _ = try? await self.call("read") }
            try? await Task.sleep(for: .seconds(3))
            if self.tree == nil, self.phase == .loading { self.phase = .failed("This page didn’t describe itself. It still opens as a page.") }
        }
    }

    // MARK: to the page

    /// Hands a gesture to the page's own element (see `act` in native.js).
    @discardableResult
    func act(_ key: String, _ action: String, _ value: Any? = nil) async -> Any? {
        touch()
        return try? await webView.callAsyncJavaScript(
            "return window.__marbleNative ? window.__marbleNative.act(key, action, value) : null",
            arguments: ["key": key, "action": action, "value": value ?? NSNull()],
            in: nil,
            contentWorld: .page
        )
    }

    func press(_ key: String) { Task { await act(key, "press") } }

    /// From now on the page is also read as a story (a day's page only).
    func wantStory() {
        storyWanted = true
        askForStory()
    }

    private func askForStory() {
        guard storyWanted, tree != nil, storyAskedOn != loads else { return }
        storyAskedOn = loads
        Task { await act("", "story", true) }
    }

    /// Files how the day is read, page or story, as the page's own toggle does.
    func readAs(_ mode: String) {
        Task { await act("", "story-read", mode) }
    }
    func type(_ key: String, _ text: String) { Task { await act(key, "text", text) } }

    // MARK: writing

    @ObservationIgnored private var writing: Task<Void, Never>?
    /// Keystrokes sent to the page and not yet answered.
    @ObservationIgnored private(set) var keystrokesWaiting = 0

    /// A keystroke in a writing surface (see writeIn in native.js). Keystrokes
    /// land in the order they were typed; each is answered with the surface
    /// as the page now has it.
    func write(_ host: String, _ edit: [String: Any], answered: @escaping @MainActor (FlowAnswer?) -> Void) {
        keystrokesWaiting += 1
        let before = writing
        writing = Task { @MainActor in
            await before?.value
            self.touch()
            let raw = try? await self.webView.callAsyncJavaScript(
                "const r = window.__marbleNative ? window.__marbleNative.act(key, 'edit', value) : null; return r && typeof r === 'object' ? JSON.stringify(r) : null",
                arguments: ["key": host, "value": edit],
                in: nil,
                contentWorld: .page
            )
            self.keystrokesWaiting -= 1
            var answer: FlowAnswer?
            if let json = raw as? String { answer = try? JSONDecoder().decode(FlowAnswer.self, from: Data(json.utf8)) }
            answered(answer)
        }
    }

    /// Anything else aimed at a writing surface (where the caret is, a
    /// formatting button, a tick) waits its turn behind the keystrokes.
    func afterWriting(_ key: String, _ action: String, _ value: Any? = nil) {
        let before = writing
        writing = Task { @MainActor in
            await before?.value
            _ = await self.act(key, action, value)
        }
    }

    @discardableResult
    private func call(_ action: String) async throws -> Any? {
        try await webView.callAsyncJavaScript(
            "return window.__marbleNative ? window.__marbleNative.act(null, action, null) : null",
            arguments: ["action": action],
            in: nil,
            contentWorld: .page
        )
    }

    func undo() { Task { _ = try? await call("undo") } }
    func redo() { Task { _ = try? await call("redo") } }
    func reveal(_ key: String) { Task { await act(key, "reveal") } }

    /// A picture of a part the app cannot draw natively (a chart, a canvas,
    /// a drawing), taken from the live page.
    func shot(of key: String) async -> UIImage? {
        if let cached = islandShots[key] { return cached }
        guard let frame = await act(key, "frame") as? [String: Any],
              let x = frame["x"] as? Double, let y = frame["y"] as? Double,
              let w = frame["w"] as? Double, let h = frame["h"] as? Double, w > 1, h > 1 else { return nil }
        let configuration = WKSnapshotConfiguration()
        configuration.rect = CGRect(x: x, y: y, width: w, height: min(h, webView.bounds.height - y))
        configuration.afterScreenUpdates = true
        guard let image = try? await webView.takeSnapshot(configuration: configuration) else { return nil }
        islandShots[key] = image
        return image
    }

    /// Where a link in the page should go: another document opens natively,
    /// a web address opens in Safari.
    fileprivate func route(_ url: URL) -> WKNavigationActionPolicy {
        guard let client else { return .allow }
        let here = client.pageURL(path)
        if url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" { return .allow }
        if url.host == here.host, url.scheme == here.scheme {
            if url.path == here.path { return .allow }
            if url.path.hasPrefix("/a/") {
                let target = String(url.path.dropFirst(3)).removingPercentEncoding ?? String(url.path.dropFirst(3))
                onOpenDocument?(target.hasSuffix(".mrbl") ? String(target.dropLast(5)) : target)
                return .cancel
            }
            return .allow
        }
        if url.scheme == "http" || url.scheme == "https" || url.scheme == "mailto" || url.scheme == "tel" {
            UIApplication.shared.open(url)
            return .cancel
        }
        return .allow
    }

    // MARK: the web view's delegates

    final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        weak var engine: PageEngine?

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            MainActor.assumeIsolated { engine?.received(body) }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url, action.navigationType != .reload else {
                decisionHandler(.allow)
                return
            }
            if action.navigationType == .other && webView.url == nil {
                decisionHandler(.allow)
                return
            }
            decisionHandler(MainActor.assumeIsolated { engine?.route(url) ?? .allow })
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            MainActor.assumeIsolated { engine?.finishedLoading() }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            MainActor.assumeIsolated { engine?.failed(error) }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            MainActor.assumeIsolated { engine?.failed(error) }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        // A link that asks for a new window opens where it would have gone.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                let policy = MainActor.assumeIsolated { engine?.route(url) ?? .allow }
                if policy == .allow { webView.load(action.request) }
            }
            return nil
        }
    }
}

/// The pages the app keeps running: the open one and the last few, so going
/// back is instant and a page that an agent is editing keeps up.
@MainActor
final class EngineCache {
    private var engines: [String: PageEngine] = [:]
    private let keep = 5

    func engine(for path: String, client: DriveClient) -> PageEngine {
        if let engine = engines[path] {
            engine.touch()
            return engine
        }
        let engine = PageEngine(path: path, client: client)
        engines[path] = engine
        trim()
        return engine
    }

    private func trim() {
        guard engines.count > keep else { return }
        let oldest = engines.values.sorted { $0.idleFor > $1.idleFor }.prefix(engines.count - keep)
        for engine in oldest {
            engine.webView.removeFromSuperview()
            engines[engine.path] = nil
        }
    }

    func clear() {
        for engine in engines.values { engine.webView.removeFromSuperview() }
        engines = [:]
    }
}

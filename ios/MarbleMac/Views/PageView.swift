import AppKit
import SwiftUI
import WebKit

/// One of your pages, in WebKit, exactly as on the web. The frame is native,
/// so the page's own drive bar steps aside (as in the iPhone app), and what a
/// browser would answer for a page, the app answers: links to other pages
/// open here, links out open in your browser, and alerts, prompts and file
/// pickers are the system's own.
struct PageView: NSViewRepresentable {
    let client: DriveClient
    let path: String
    @Binding var title: String
    /// Another page of the drive was asked for, by a link in this one.
    var open: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.applicationNameForUserAgent = "MarbleMac/1"
        client.configure(configuration)
        configuration.userContentController.addUserScript(
            WKUserScript(source: Self.frameScript, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.isInspectable = true
        view.underPageBackgroundColor = NSColor(MacPalette.paper)
        context.coordinator.watch(view)
        context.coordinator.load(path, in: view)
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.loaded != path { context.coordinator.load(path, in: view) }
    }

    static func dismantleNSView(_ view: WKWebView, coordinator: Coordinator) {
        coordinator.titleWatch = nil
        view.stopLoading()
    }

    /// In the app the frame is native, so the page's own drive bar steps
    /// aside and the page starts at the top of its view. The style is
    /// transient: it is never part of the document.
    static let frameScript = """
    (() => {
      const s = document.createElement('style');
      s.setAttribute('data-marble-transient', '');
      s.textContent = 'marble-shell{display:none!important} html:root:root{margin-top:0!important;margin-left:0!important;--marble-shell-top:0px!important;--marble-shell-left:0px!important}';
      (document.head || document.documentElement).append(s);
    })();
    """

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var parent: PageView
        var loaded: String?
        var titleWatch: NSKeyValueObservation?

        init(_ parent: PageView) {
            self.parent = parent
        }

        func load(_ path: String, in view: WKWebView) {
            loaded = path
            view.load(URLRequest(url: parent.client.pageURL(path)))
        }

        func watch(_ view: WKWebView) {
            titleWatch = view.observe(\.title, options: [.new]) { [weak self] view, _ in
                Task { @MainActor in self?.parent.title = view.title ?? "" }
            }
        }

        /// The drive path a URL names, when it is one of this drive's pages.
        private func drivePath(_ url: URL) -> String? {
            let origin = parent.client.origin
            guard url.scheme == origin.scheme, url.host == origin.host, url.port == origin.port else { return nil }
            let path = url.path(percentEncoded: false)
            guard path.hasPrefix("/a/") else { return nil }
            return String(path.dropFirst(3))
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            guard action.targetFrame?.isMainFrame ?? true, let url = action.request.url, action.navigationType == .linkActivated else {
                decisionHandler(.allow)
                return
            }
            if let path = drivePath(url) {
                decisionHandler(.cancel)
                parent.open(path)
                return
            }
            let origin = parent.client.origin
            if url.host != origin.host, url.scheme == "https" || url.scheme == "http" || url.scheme == "mailto" {
                decisionHandler(.cancel)
                NSWorkspace.shared.open(url)
                return
            }
            decisionHandler(.allow)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        // A link or a script that asks for a new window: one of the drive's
        // pages opens here, anything else in your browser.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            guard let url = action.request.url else { return nil }
            if let path = drivePath(url) {
                parent.open(path)
            } else if url.scheme == "https" || url.scheme == "http" {
                NSWorkspace.shared.open(url)
            }
            return nil
        }

        // alert(), confirm() and prompt(), as sheets on the window.

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
            let alert = NSAlert()
            alert.messageText = message
            alert.addButton(withTitle: "OK")
            present(alert, in: webView) { _ in completionHandler() }
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
            let alert = NSAlert()
            alert.messageText = message
            alert.addButton(withTitle: "OK")
            alert.addButton(withTitle: "Cancel")
            present(alert, in: webView) { answer in completionHandler(answer == .alertFirstButtonReturn) }
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
            let alert = NSAlert()
            alert.messageText = prompt
            let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
            field.stringValue = defaultText ?? ""
            alert.accessoryView = field
            alert.addButton(withTitle: "OK")
            alert.addButton(withTitle: "Cancel")
            alert.window.initialFirstResponder = field
            present(alert, in: webView) { answer in completionHandler(answer == .alertFirstButtonReturn ? field.stringValue : nil) }
        }

        // A file input: the system's open panel.
        func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
            let panel = NSOpenPanel()
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            panel.canChooseDirectories = parameters.allowsDirectories
            panel.canChooseFiles = true
            if let window = webView.window {
                panel.beginSheetModal(for: window) { answer in completionHandler(answer == .OK ? panel.urls : nil) }
            } else {
                completionHandler(panel.runModal() == .OK ? panel.urls : nil)
            }
        }

        private func present(_ alert: NSAlert, in view: WKWebView, then: @escaping (NSApplication.ModalResponse) -> Void) {
            if let window = view.window {
                alert.beginSheetModal(for: window, completionHandler: then)
            } else {
                then(alert.runModal())
            }
        }
    }
}

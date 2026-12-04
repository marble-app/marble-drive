import WebKit
import XCTest
@testable import MarbleMac

/// Phase 0's first question: how the cache should be built.
///
/// Every page in a Mac window will load through the app, which answers from
/// the PC when it can and from what it keeps when it can't. That needs one
/// origin the page keeps online and offline. Two ways to give it one: a
/// small server on 127.0.0.1 (LocalServer), or WebKit's custom-scheme hook
/// (WKURLSchemeHandler). The same test page runs under both and reports
/// what the runtime leans on: a secure context, IndexedDB (its outbox), Web
/// Locks (one sender per outbox), crypto.subtle, localStorage, a POST with
/// a body (an edit), a beacon, an event stream (sync), a WebSocket and a
/// cookie. Each report is printed as a `SPIKE` line for the CI log.
///
/// Localhost must give the runtime everything but the WebSocket, which the
/// server refuses on purpose. The scheme's report is recorded, not judged.
@MainActor
final class OriginSpikeTests: XCTestCase {
    func testLocalhostGivesThePageWhatTheRuntimeNeeds() async throws {
        let server = try LocalServer(handler: SpikeSite.handle)
        let port = try await server.start()
        defer { server.stop() }
        let report = try await SpikePage.run(URL(string: "http://127.0.0.1:\(port)/a/spike")!) { _ in }
        print("SPIKE localhost \(SpikePage.line(report))")
        for key in ["secure", "idb", "locks", "subtle", "localStorage", "postBody", "sse", "cookie"] {
            XCTAssertEqual(report[key] as? Bool, true, "\(key): \(report[key] ?? "nothing")")
        }
        XCTAssertEqual(report["origin"] as? String, "http://127.0.0.1:\(port)")
    }

    func testCustomSchemeReport() async throws {
        let scheme = SpikeScheme(handler: SpikeSite.handle)
        let report = try await SpikePage.run(URL(string: "marble-cache://drive/a/spike")!) { configuration in
            configuration.setURLSchemeHandler(scheme, forURLScheme: "marble-cache")
        }
        print("SPIKE scheme \(SpikePage.line(report))")
        XCTAssertNotNil(report["origin"])
    }

    func testLocalServerKeepsConnectionsAndAnswersHead() async throws {
        let server = try LocalServer { request in
            .text(200, "\(request.method) \(request.target) \(request.body.count)")
        }
        let port = try await server.start()
        defer { server.stop() }
        var post = URLRequest(url: URL(string: "http://127.0.0.1:\(port)/ops?app=x")!)
        post.httpMethod = "POST"
        post.httpBody = Data(repeating: 65, count: 70_000)
        let (body, response) = try await URLSession.shared.data(for: post)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        XCTAssertEqual(String(decoding: body, as: UTF8.self), "POST /ops?app=x 70000")
        let (again, _) = try await URLSession.shared.data(from: URL(string: "http://127.0.0.1:\(port)/a/b%20c")!)
        XCTAssertEqual(String(decoding: again, as: UTF8.self), "GET /a/b%20c 0")
    }
}

/// The site both origins serve: the test page, an echo, and a short stream.
enum SpikeSite {
    static let page = """
    <!doctype html><meta charset="utf-8"><title>Spike</title><body><script>
    (async () => {
      const r = { origin: location.origin, secure: window.isSecureContext };
      const step = async (key, fn) => { try { r[key] = await fn(); } catch (e) { r[key] = String(e && e.message || e); } };
      await step('idb', () => new Promise((res) => {
        const q = indexedDB.open('spike', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('s');
        q.onsuccess = () => { const tx = q.result.transaction('s', 'readwrite'); tx.objectStore('s').put('v', 'k'); tx.oncomplete = () => res(true); tx.onerror = () => res('transaction failed'); };
        q.onerror = () => res(String(q.error));
      }));
      await step('locks', async () => !!navigator.locks && await navigator.locks.request('spike', async () => true));
      await step('subtle', async () => !!(crypto.subtle && await crypto.subtle.digest('SHA-256', new TextEncoder().encode('x'))));
      await step('localStorage', () => { localStorage.setItem('spike', '1'); return localStorage.getItem('spike') === '1'; });
      await step('postBody', async () => (await (await fetch('/echo', { method: 'POST', body: 'x'.repeat(5000), headers: { 'Content-Type': 'text/plain' } })).text()) === '5000');
      await step('beacon', () => navigator.sendBeacon('/echo', 'y'));
      await step('sse', () => new Promise((res) => {
        const es = new EventSource('/events'); let n = 0;
        es.onmessage = () => { if (++n === 2) { es.close(); res(true); } };
        es.onerror = () => { es.close(); res(n ? 'error after ' + n : 'error'); };
        setTimeout(() => { es.close(); res('timeout after ' + n); }, 5000);
      }));
      await step('ws', () => new Promise((res) => {
        const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws');
        ws.onopen = () => { ws.close(); res(true); };
        ws.onerror = () => res('error');
        setTimeout(() => res('timeout'), 3000);
      }));
      await step('cookie', () => { document.cookie = 'spike=1; path=/'; return document.cookie.includes('spike=1'); });
      window.webkit.messageHandlers.spike.postMessage(JSON.stringify(r));
    })();
    </script>
    """

    static func handle(_ request: LocalServer.Request) async -> LocalServer.Reply {
        let path = request.target.split(separator: "?").first.map(String.init) ?? request.target
        switch path {
        case "/a/spike":
            return .text(200, page, type: "text/html; charset=utf-8")
        case "/echo":
            return .text(200, String(request.body.count))
        case "/events":
            let chunks = AsyncStream<Data> { continuation in
                Task {
                    for n in 1...3 {
                        continuation.yield(Data("data: \(n)\n\n".utf8))
                        try? await Task.sleep(nanoseconds: 100_000_000)
                    }
                    continuation.finish()
                }
            }
            return .stream(status: 200, headers: ["Content-Type": "text/event-stream"], chunks: chunks)
        default:
            return .text(404, "Not found")
        }
    }
}

/// WebKit's custom-scheme hook, answering with the same site.
final class SpikeScheme: NSObject, WKURLSchemeHandler {
    let handler: LocalServer.Handler
    private var stopped = Set<ObjectIdentifier>()

    init(handler: @escaping LocalServer.Handler) {
        self.handler = handler
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var headers: [String: String] = [:]
        for (name, value) in task.request.allHTTPHeaderFields ?? [:] { headers[name.lowercased()] = value }
        var target = url.path(percentEncoded: true)
        if let query = url.query(percentEncoded: true) { target += "?" + query }
        let request = LocalServer.Request(method: task.request.httpMethod ?? "GET", target: target, headers: headers, body: task.request.httpBody ?? Data())
        let id = ObjectIdentifier(task)
        let handler = handler
        Task { @MainActor in
            let reply = await handler(request)
            guard !self.stopped.contains(id) else { return }
            switch reply {
            case .whole(let status, let headers, let body):
                task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
                task.didReceive(body)
                task.didFinish()
            case .stream(let status, let headers, let chunks):
                task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
                for await chunk in chunks {
                    if self.stopped.contains(id) { return }
                    task.didReceive(chunk)
                }
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task))
    }
}

/// Loads a page in a web view and waits for the report it posts.
@MainActor
enum SpikePage {
    static func run(_ url: URL, configure: (WKWebViewConfiguration) -> Void) async throws -> [String: Any] {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configure(configuration)
        let listener = Listener()
        configuration.userContentController.add(listener, name: "spike")
        let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: configuration)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = view
        window.orderFront(nil)
        defer { window.orderOut(nil) }
        view.load(URLRequest(url: url))
        let text = try await listener.next(timeout: 30)
        let object = try JSONSerialization.jsonObject(with: Data(text.utf8))
        return object as? [String: Any] ?? [:]
    }

    static func line(_ report: [String: Any]) -> String {
        report.keys.sorted().map { "\($0)=\(report[$0] ?? "")" }.joined(separator: " ")
    }

    final class Listener: NSObject, WKScriptMessageHandler {
        private var waiting: CheckedContinuation<String, Error>?
        private var got: String?

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            let text = message.body as? String ?? ""
            if let waiting {
                self.waiting = nil
                waiting.resume(returning: text)
            } else {
                got = text
            }
        }

        @MainActor
        func next(timeout: TimeInterval) async throws -> String {
            if let got { return got }
            return try await withCheckedThrowingContinuation { continuation in
                waiting = continuation
                Task { @MainActor in
                    try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                    if let waiting = self.waiting {
                        self.waiting = nil
                        waiting.resume(throwing: NSError(domain: "Spike", code: 1, userInfo: [NSLocalizedDescriptionKey: "the page sent no report in \(Int(timeout)) s"]))
                    }
                }
            }
        }
    }
}

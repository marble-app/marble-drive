import Foundation
import WebKit

/// A drive that lives in the app: four sample pages, a few conversations with
/// agents and one question waiting. It is what the app shows when it is
/// launched with `-MarbleDemo YES`, which is how it is photographed in CI, and
/// what someone can look around in before they sign in to a drive of their own.
@MainActor
final class DemoDriveClient: DriveClient {
    let origin = URL(string: "marble-demo://drive")!
    let isDemo = true

    private let now = Date()

    func signIn() async throws {}
    func prepareWebSession() async {}

    func pageURL(_ path: String) -> URL {
        URL(string: "marble-demo://drive/a/\(path.drivePathEncoded)")!
    }

    func configure(_ configuration: WKWebViewConfiguration) {
        configuration.setURLSchemeHandler(DemoPages(), forURLScheme: "marble-demo")
    }

    // MARK: the drive

    private var docs: [DriveItem] {
        [
            DriveItem(kind: .doc, path: "Home/Groceries", title: "Groceries", modified: now.addingTimeInterval(-60 * 12)),
            DriveItem(kind: .doc, path: "Trips/Kyoto Trip", title: "Kyoto in April", modified: now.addingTimeInterval(-60 * 60 * 3)),
            DriveItem(kind: .doc, path: "Reading/Reading Notes", title: "A quality without a name", modified: now.addingTimeInterval(-60 * 60 * 26)),
            DriveItem(kind: .doc, path: "Reading/Field Notes", title: "Tide pools at low water", modified: now.addingTimeInterval(-60 * 60 * 30)),
            DriveItem(kind: .doc, path: "Home/Garden Board", title: "Garden", modified: now.addingTimeInterval(-60 * 60 * 50)),
        ]
    }

    func documents() async throws -> [DriveItem] { docs }

    func tree(folder: String) async throws -> DriveItem {
        let inFolder = docs.filter { ($0.path as NSString).deletingLastPathComponent == folder }
        if folder.isEmpty {
            let folders = Set(docs.map { ($0.path as NSString).deletingLastPathComponent }).sorted()
            return DriveItem(kind: .folder, path: "", title: "Drive", modified: nil, children: folders.map {
                DriveItem(kind: .folder, path: $0, title: $0, modified: nil)
            })
        }
        return DriveItem(kind: .folder, path: folder, title: folder, modified: nil, children: inFolder)
    }

    // MARK: agents

    private var talk: [Conversation] {
        [
            Conversation(id: "c2", title: "Tidy the grocery list", target: "Home/Groceries", status: "running", running: true, activity: "Asking which aisle order you shop in", asking: true, needsReview: false, updatedAt: now.addingTimeInterval(-40)),
            Conversation(id: "c1", title: "Plan the slow day in Kyoto", target: "Trips/Kyoto Trip", status: "running", running: true, activity: "Adding a tea house near Nanzen-ji", asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-15)),
            Conversation(id: "c3", title: "Pull quotes from chapter two", target: "Reading/Reading Notes", status: "completed", running: false, activity: nil, asking: false, needsReview: true, updatedAt: now.addingTimeInterval(-60 * 50)),
            Conversation(id: "c4", title: "Move the tomatoes to Growing", target: "Home/Garden Board", status: "completed", running: false, activity: nil, asking: false, needsReview: false, updatedAt: now.addingTimeInterval(-60 * 60 * 30)),
        ]
    }

    func conversations() async throws -> [Conversation] { talk }

    func asks() async throws -> [Ask] {
        [
            Ask(conversation: "c2", turn: "c2-t1", requestId: "r1", request: .object([
                "kind": .string("question"),
                "tool": .string("AskUserQuestion"),
                "input": .object(["questions": .array([.object([
                    "question": .string("Which order do you walk the shop in?"),
                    "header": .string("Aisles"),
                    "options": .array([
                        .object(["label": .string("Produce first"), "description": .string("Fruit and veg, then the pantry, dairy last")]),
                        .object(["label": .string("Dairy first"), "description": .string("Cold things first, produce at the end")]),
                    ]),
                ])])]),
            ]), title: "Tidy the grocery list", target: "Home/Groceries", lead: nil),
        ]
    }

    func transcript(_ id: String) async throws -> Transcript {
        let meta = talk.first { $0.id == id }
        let events: [TranscriptEvent] = [
            TranscriptEvent(type: "user", turn: "\(id)-t1", seq: 1, fields: ["text": .string("The tenth is meant to be slow. Can you make it slower, and find somewhere for tea in the afternoon?")]),
            TranscriptEvent(type: "turn.started", turn: "\(id)-t1", seq: 2, fields: [:]),
            TranscriptEvent(type: "tool.call", turn: "\(id)-t1", seq: 3, fields: ["name": .string("read_document"), "input": .object(["path": .string("Trips/Kyoto Trip")])]),
            TranscriptEvent(type: "text", turn: "\(id)-t1", seq: 4, fields: ["text": .string("I moved the market to the morning so lunch is unhurried, and dropped the Philosopher’s Path to *if it is dry*. For tea, **Hakusasonso** is ten minutes from the end of the path and quiet after three.")]),
            TranscriptEvent(type: "tool.call", turn: "\(id)-t1", seq: 5, fields: ["name": .string("apply_ops"), "input": .object(["note": .string("Slow down April 10")])]),
            TranscriptEvent(type: "ops.applied", turn: "\(id)-t1", seq: 6, fields: ["count": .number(3)]),
            TranscriptEvent(type: "text", turn: "\(id)-t1", seq: 7, fields: ["text": .string("Now adding the tea house as its own stop, with the hours, so it shows on the day card.")]),
        ]
        return Transcript(meta: meta, events: events)
    }

    func startConversation(prompt: String, target: String?) async throws -> String { "c1" }
    func send(_ prompt: String, in conversation: String, target: String?) async throws {}
    func answer(_ ask: Ask, response: JSONValue) async throws {}
    func cancel(turn: String) async throws {}
    func archive(_ conversation: String) async throws {}

    func events(_ pathAndQuery: String) -> AsyncThrowingStream<ServerEvent, Error> {
        AsyncThrowingStream { _ in }
    }
}

/// Serves the sample pages from the app bundle to the demo's web views.
final class DemoPages: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.removingPercentEncoding ?? url.path
        let name = ((path as NSString).lastPathComponent as NSString).deletingPathExtension
        let file = Bundle.main.url(forResource: name, withExtension: "html", subdirectory: "Fixtures")
        let data = file.flatMap { try? Data(contentsOf: $0) } ?? Data("<!doctype html><title>Missing</title><p>No such page.</p>".utf8)
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html; charset=utf-8"])!
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

import Foundation
import WebKit
#if canImport(UIKit)
import UIKit
#endif

/// A Marble host, reached over HTTPS (or plain HTTP on a local network).
///
/// The passphrase is the drive's own gate secret, or, after a passkey sign-in,
/// the key the drive gave this app (PasskeySignIn). Every request the app
/// makes carries it as a bearer token, which the host accepts wherever it
/// accepts its cookie; the live page in the web view needs the cookie itself,
/// so signing in also asks the gate for one and hands it to WebKit.
@MainActor
final class LiveDriveClient: DriveClient, ReadingDrive {
    let origin: URL
    private let secret: String
    private let session: URLSession
    let isDemo = false
    /// This app's tab, as the host counts tabs: streams stay open while it says it is in use.
    let tab = String(UUID().uuidString.prefix(8)).lowercased()
    /// Told when the drive turns this client's passphrase or key away (a 401):
    /// its owner switched on "Only a passkey", signed this app out on the
    /// Passkeys page, or changed the passphrase. The session signs out and
    /// asks again, rather than showing an empty drive.
    var onRefused: (@MainActor (DriveError) -> Void)?

    /// `configuration` is for tests, which answer from memory.
    init(origin: URL, secret: String, configuration: URLSessionConfiguration = .default) {
        self.origin = origin
        self.secret = secret
        configuration.httpCookieStorage = .shared
        configuration.httpShouldSetCookies = true
        configuration.timeoutIntervalForRequest = 30
        configuration.waitsForConnectivity = false
        self.session = URLSession(configuration: configuration)
    }

    // MARK: requests

    private func request(_ pathAndQuery: String, method: String = "GET", json: Any? = nil) -> URLRequest {
        var request = URLRequest(url: URL(string: pathAndQuery, relativeTo: origin)!.absoluteURL)
        request.httpMethod = method
        request.setValue("Bearer \(secret)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let json {
            request.httpBody = try? JSONSerialization.data(withJSONObject: json)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    private func data(_ request: URLRequest) async throws -> Data {
        try await answer(request).0
    }

    private func answer(_ request: URLRequest) async throws -> (Data, HTTPURLResponse?) {
        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw DriveError.unreachable(error.localizedDescription)
        }
        guard let http = response as? HTTPURLResponse else { return (data, nil) }
        switch http.statusCode {
        case 200..<300: return (data, http)
        case 401:
            let refusal = Self.refusal(String(data: data, encoding: .utf8) ?? "")
            onRefused?(refusal)
            throw refusal
        default:
            let message = (try? JSONDecoder().decode(JSONValue.self, from: data))?["error"]?.string ?? ""
            throw DriveError.status(http.statusCode, message)
        }
    }

    /// What a 401's body says was wrong.
    static func refusal(_ body: String) -> DriveError {
        if body.contains("passkey") { return .needsPasskey }
        return body.contains("closed") ? .closed : .wrongSecret
    }

    private func get<T: Decodable>(_ pathAndQuery: String, as type: T.Type) async throws -> T {
        let body = try await data(request(pathAndQuery))
        return try JSONDecoder().decode(T.self, from: body)
    }

    // MARK: signing in

    func signIn() async throws {
        _ = try await data(request("/docs?tree=1&folder=&files=0"))
        await prepareWebSession()
    }

    /// The gate's cookie, for the live page. The host sets it on a POST /gate
    /// with the secret; WebKit keeps its own jar, so it is copied there.
    func prepareWebSession() async {
        let gate = request("/gate", method: "POST", json: ["secret": secret])
        guard let answer = try? await session.data(for: gate), let http = answer.1 as? HTTPURLResponse else { return }
        let headers = http.allHeaderFields as? [String: String] ?? [:]
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: headers, for: origin)
        let store = WKWebsiteDataStore.default().httpCookieStore
        for cookie in cookies {
            await store.setCookie(cookie)
        }
        startHeartbeat()
    }

    func pageURL(_ path: String) -> URL {
        URL(string: "/a/\(path.drivePathEncoded)", relativeTo: origin)!.absoluteURL
    }

    func configure(_ configuration: WKWebViewConfiguration) {}

    // MARK: the drive

    func tree(folder: String) async throws -> DriveItem {
        let q = folder.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&=+"))) ?? folder
        return try await get("/docs?tree=1&files=0&folder=\(q)", as: DriveItem.self)
    }

    func documents() async throws -> [DriveItem] {
        try await get("/docs", as: [DriveItem].self)
    }

    // MARK: reading

    private func version(_ http: HTTPURLResponse?) -> Int? { http?.value(forHTTPHeaderField: "X-Marble-Version").flatMap(Int.init) }

    func readingFiles(in folder: String) async throws -> ReadingFile {
        try await get("/docs?tree=1&files=1&folder=\(folder.driveQueryEncoded)", as: ReadingFile.self)
    }

    func source(of doc: String) async throws -> (text: String, version: Int) {
        let (data, http) = try await answer(request("/source?app=\(doc.driveQueryEncoded)"))
        return (String(decoding: data, as: UTF8.self), version(http) ?? 0)
    }

    func changed(_ doc: String, since: Int) async throws -> Bool {
        let said = try JSONSerialization.jsonObject(with: try await data(request("/ops?app=\(doc.driveQueryEncoded)&since=\(since)"))) as? [String: Any] ?? [:]
        if said["reset"] as? Bool == true { return true }
        return !((said["batches"] as? [Any]) ?? []).isEmpty
    }

    func file(ops: [[String: Any]], on doc: String, base: Int?, batch: String) async throws -> Int? {
        var path = "/ops?app=\(doc.driveQueryEncoded)&client=phone-\(tab)&batch=\(batch)"
        if let base { path += "&base=\(base)" }
        let (data, http) = try await answer(request(path, method: "POST", json: ops))
        return version(http) ?? (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["v"] as? Int
    }

    func fileData(_ path: String) async throws -> Data { try await data(request("/drive/file?path=\(path.driveQueryEncoded)")) }
    func blob(_ sha: String) async throws -> Data { try await data(request("/blob/\(sha)")) }

    // MARK: agents

    func conversations() async throws -> [Conversation] {
        try await get("/agent/conversations", as: [Conversation].self)
    }

    func transcript(_ id: String) async throws -> Transcript {
        try await get("/agent/conversations/\(id)?turns=30", as: Transcript.self)
    }

    func asks() async throws -> [Ask] {
        struct Asks: Decodable { let asks: [Ask] }
        return try await get("/agent/asks", as: Asks.self).asks
    }

    private var providerId: String?

    private func provider() async throws -> String {
        if let providerId { return providerId }
        let all = try await get("/agent/providers", as: [Provider].self)
        guard let chosen = all.first(where: { $0.isDefault == true }) ?? all.first else {
            throw DriveError.status(503, "No agent is set up on this drive.")
        }
        providerId = chosen.id
        return chosen.id
    }

    func startConversation(prompt: String, target: String?, picks: AgentPicks) async throws -> String {
        var chosen = picks.provider
        if chosen == nil { chosen = try await provider() }
        var body: [String: Any] = ["provider": chosen ?? ""]
        if let model = picks.model { body["model"] = model }
        if let effort = picks.effort { body["effort"] = effort }
        if let account = picks.account { body["account"] = account }
        let made = try JSONDecoder().decode(Conversation.self, from: try await data(request("/agent/conversations", method: "POST", json: body)))
        try await send(prompt, in: made.id, target: target)
        return made.id
    }

    func createConversation() async throws -> String {
        let body: [String: Any] = ["provider": try await provider()]
        return try JSONDecoder().decode(Conversation.self, from: try await data(request("/agent/conversations", method: "POST", json: body))).id
    }

    @discardableResult
    func send(_ prompt: String, in conversation: String, target: String?, brief: String?) async throws -> String? {
        var context: [String: Any] = ["surface": "chat"]
        context["target"] = target ?? "Agents"
        if let target { context["viewing"] = target }
        if let brief { context["brief"] = brief }
        let answer = try await data(request("/agent/conversations/\(conversation)/turns", method: "POST", json: ["prompt": prompt, "context": context, "dispatch": "queue"]))
        // {"turnId": "…-t3", "status": "queued"}
        return (try? JSONDecoder().decode(JSONValue.self, from: answer))?["turnId"]?.string
    }

    func patch(conversation: String, _ fields: [String: JSONValue]) async throws {
        _ = try await data(request("/agent/conversations/\(conversation)", method: "PATCH", json: fields.mapValues(\.foundation)))
    }

    func lastTurn(_ id: String) async throws -> Transcript {
        try await get("/agent/conversations/\(id)?turns=1", as: Transcript.self)
    }

    func providers() async throws -> [AgentProvider] {
        try await get("/agent/providers", as: [AgentProvider].self)
    }

    func agentSettings() async throws -> AgentSettings {
        try await get("/agent/settings", as: AgentSettings.self)
    }

    func accounts() async throws -> [ClaudeAccount] {
        struct Accounts: Decodable { let accounts: [ClaudeAccount] }
        return try await get("/agent/accounts", as: Accounts.self).accounts
    }

    func upload(image: Data, type: String, name: String) async throws -> UploadedImage {
        let body = try await data(request("/agent/uploads", method: "POST", json: ["type": type, "name": name, "data": image.base64EncodedString()]))
        return try JSONDecoder().decode(UploadedImage.self, from: body)
    }

    func imageData(_ url: String) async throws -> Data {
        try await data(request(url))
    }

    func workspace() async throws -> String? {
        struct Where: Decodable { let path: String? }
        return try await get("/agent/workspace", as: Where.self).path
    }

    func workFolder() async throws -> String? {
        struct Settings: Decodable { let workspace: String? }
        return try await get("/drive/settings", as: Settings.self).workspace
    }

    /// The folder colours, off the Drive page as the drive serves it: its
    /// hidden `#folder-tints` list. (`/drive/file` refuses a document, so
    /// the source cannot be read raw.) The read says it is not a visit, so
    /// the drive does not count it as the page being opened.
    func driveTints() async throws -> [String: String] {
        var asking = request("/a/drive")
        asking.setValue("text/html", forHTTPHeaderField: "Accept")
        asking.setValue("empty", forHTTPHeaderField: "Sec-Fetch-Dest")
        do {
            let page = try await data(asking)
            // Not the Drive page: keep the tints there are, and ask again.
            guard let tints = DriveTints.parse(String(decoding: page, as: UTF8.self)) else {
                throw DriveError.unreachable("The Drive page did not come back.")
            }
            return tints
        } catch DriveError.status(let code, _) where code == 404 {
            return [:]
        }
    }

    func answer(_ ask: Ask, response: JSONValue) async throws {
        _ = try await data(request("/agent/turns/\(ask.turn)/answer", method: "POST", json: ["requestId": ask.requestId, "response": response.foundation]))
    }

    func cancel(turn: String) async throws {
        _ = try await data(request("/agent/turns/\(turn)/cancel", method: "POST", json: [String: Any]()))
    }

    func archive(_ conversation: String) async throws {
        _ = try await data(request("/agent/conversations/\(conversation)", method: "PATCH", json: ["archived": true]))
    }

    // MARK: the day and notices

    func day() async throws -> DayAnswer {
        try await get("/drive/day", as: DayAnswer.self)
    }

    func tick(dayRow id: String, done: Bool) async throws {
        _ = try await data(request("/drive/day/tick", method: "POST", json: ["id": id, "done": done]))
    }

    func notices(since: Double) async throws -> NoticeList {
        try await get("/drive/notices?since=\(Int64(since))&limit=50", as: NoticeList.self)
    }

    func registerLiveActivity(token: String, conversation: String, turn: String?, sandbox: Bool) async throws {
        var body: [String: Any] = ["token": token, "conversation": conversation, "env": sandbox ? "sandbox" : "production"]
        if let turn { body["turn"] = turn }
        _ = try await data(request("/drive/push/live", method: "POST", json: body))
    }

    func glanceBoard(_ kind: String) async throws -> Board {
        try await get(kind == "drive" ? "/drive/glance/drive?wait=6000" : "/drive/glance/agents", as: Board.self)
    }

    func registerBoardActivity(token: String, start: Bool, sandbox: Bool) async throws {
        var body: [String: Any] = ["token": token, "kind": start ? "start" : "board", "env": sandbox ? "sandbox" : "production"]
        // One start token per phone: the drive replaces this phone's last one.
        #if canImport(UIKit)
        if start, let device = UIDevice.current.identifierForVendor?.uuidString { body["device"] = device }
        #endif
        _ = try await data(request("/drive/push/live", method: "POST", json: body))
    }

    func game() async throws -> GameAnswer {
        try await get("/drive/glance/game", as: GameAnswer.self)
    }

    func follow(team: String?) async throws {
        let follow: Any = team.map { $0 as Any } ?? NSNull()
        _ = try await data(request("/drive/glance/game", method: "POST", json: ["follow": follow]))
    }

    func registerGameActivity(token: String, event: String?, start: Bool, sandbox: Bool) async throws {
        var body: [String: Any] = ["token": token, "kind": start ? "game-start" : "game", "env": sandbox ? "sandbox" : "production"]
        if let event { body["event"] = event }
        #if canImport(UIKit)
        if start, let device = UIDevice.current.identifierForVendor?.uuidString { body["device"] = device }
        #endif
        _ = try await data(request("/drive/push/live", method: "POST", json: body))
    }

    func sendProjects(_ items: [[String: JSONValue]]) async throws {
        var post = request("/drive/glance/projects", method: "POST")
        post.httpBody = try JSONEncoder().encode(["items": items])
        post.setValue("application/json", forHTTPHeaderField: "Content-Type")
        _ = try await data(post)
    }

    func registerDevice(token: String, sandbox: Bool, kinds: [String: Bool], name: String) async throws -> DeviceAnswer {
        let body = try await data(request("/drive/push/devices", method: "POST", json: [
            "token": token,
            "env": sandbox ? "sandbox" : "production",
            "topic": Bundle.main.bundleIdentifier ?? "app.marbledrive.Marble",
            "kinds": kinds,
            "name": name,
        ]))
        return try JSONDecoder().decode(DeviceAnswer.self, from: body)
    }

    func unregisterDevice(token: String) async throws {
        _ = try await data(request("/drive/push/devices/off", method: "POST", json: ["token": token]))
    }

    // MARK: streams

    func events(_ pathAndQuery: String) -> AsyncThrowingStream<ServerEvent, Error> {
        let joiner = pathAndQuery.contains("?") ? "&" : "?"
        var streamRequest = request("\(pathAndQuery)\(joiner)tab=\(tab)")
        streamRequest.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        streamRequest.timeoutInterval = 3600
        let req = streamRequest
        let session = self.session
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, response) = try await session.bytes(for: req)
                    if let http = response as? HTTPURLResponse, http.statusCode >= 300 {
                        continuation.finish(throwing: DriveError.status(http.statusCode, ""))
                        return
                    }
                    var event = ServerEvent(id: nil, event: "message", data: "")
                    var lines: [String] = []
                    for try await line in bytes.lines {
                        // URLSession's line reader drops the blank line that
                        // ends an event, so an event ends at the next field
                        // that starts one, or at `data:` after a `data:`.
                        if line.hasPrefix("id:") || line.hasPrefix("event:") {
                            if !lines.isEmpty {
                                event.data = lines.joined(separator: "\n")
                                continuation.yield(event)
                                event = ServerEvent(id: nil, event: "message", data: "")
                                lines = []
                            }
                            if line.hasPrefix("id:") { event.id = line.dropFirst(3).trimmingCharacters(in: .whitespaces) }
                            else { event.event = line.dropFirst(6).trimmingCharacters(in: .whitespaces) }
                        } else if line.hasPrefix("data:") {
                            let value = String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces)
                            if !lines.isEmpty && (value.hasPrefix("{") || value.hasPrefix("[")) {
                                event.data = lines.joined(separator: "\n")
                                continuation.yield(event)
                                event = ServerEvent(id: nil, event: "message", data: "")
                                lines = []
                            }
                            lines.append(value)
                            // A JSON body on one line is the whole event.
                            if let first = lines.first, lines.count == 1, (first.hasPrefix("{") && first.hasSuffix("}")) || first == "changed" {
                                event.data = first
                                continuation.yield(event)
                                event = ServerEvent(id: nil, event: "message", data: "")
                                lines = []
                            }
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    // The host closes a tab's streams after a quiet quarter hour unless the
    // tab says it is still in use; the app says so while it is open.
    private var heartbeat: Task<Void, Never>?

    private func startHeartbeat() {
        heartbeat?.cancel()
        heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                _ = try? await self.data(self.request("/tab/alive", method: "POST", json: ["tab": self.tab]))
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }
}

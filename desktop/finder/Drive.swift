// The drive, as the extension reaches it: which one, with what key, its
// listing kept up to date, and a file's bytes when one is opened. Reads only;
// nothing here changes the drive.

import FileProvider
import Foundation
import os

let log = Logger(subsystem: "app.marbledrive.finder", category: "drive")

/// The drive's address and this Mac's key, handed over by the Marble app
/// (Extension.swift, Hello). Kept in the extension's own container, readable by
/// this user only, so Finder works while Marble is closed.
struct Connection: Codable, Equatable {
  let origin: String
  let key: String

  /// Https, or this machine and the home network. Never a key in the clear
  /// across the internet.
  static func allowed(_ origin: String) -> Bool {
    guard let url = URL(string: origin), let host = url.host, url.path.isEmpty, url.user == nil else { return false }
    if url.scheme == "https" { return true }
    guard url.scheme == "http" else { return false }
    if host == "localhost" || host.hasSuffix(".local") { return true }
    let parts = host.split(separator: ".").compactMap { UInt8($0) }
    guard parts.count == 4 else { return false }
    return parts[0] == 127 || parts[0] == 10 || (parts[0] == 192 && parts[1] == 168) || (parts[0] == 172 && (16...31).contains(parts[1]))
  }
}

/// A sign-in page answers a request that has lost its key with a redirect.
/// Followed, its HTML would be saved as the file. So none is.
private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

actor Drive {
  private let domain: NSFileProviderDomain
  private let folder: URL
  private var connection: Connection?
  private var opened: Shelf?
  private var asking: Task<Bool, Error>?
  private var askedAt = Date.distantPast
  private var watchers = 0
  private var watching: Task<Void, Never>?

  nonisolated let web: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 30        // silence, not length, ends a download
    c.timeoutIntervalForResource = 6 * 3600
    c.httpShouldSetCookies = false
    c.urlCache = nil
    return URLSession(configuration: c, delegate: NoRedirects(), delegateQueue: nil)
  }()

  init(domain: NSFileProviderDomain) {
    self.domain = domain
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    folder = support.appendingPathComponent("Drives").appendingPathComponent(domain.identifier.rawValue.replacingOccurrences(of: "/", with: "_"))
    connection = (try? Data(contentsOf: folder.appendingPathComponent("connection.json"))).flatMap { try? JSONDecoder().decode(Connection.self, from: $0) }
  }

  // MARK: signing in and out

  func connect(_ next: Connection) throws {
    guard Connection.allowed(next.origin) else { throw NSError(domain: NSCocoaErrorDomain, code: NSURLErrorUnsupportedURL, userInfo: [NSLocalizedDescriptionKey: "That address isn’t safe to send a key to."]) }
    // Another drive's names are not this one's.
    if let was = connection, was.origin != next.origin { opened = nil; try? FileManager.default.removeItem(at: folder) }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let file = folder.appendingPathComponent("connection.json")
    try JSONEncoder().encode(next).write(to: file, options: .atomic)
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    connection = next
    askedAt = .distantPast
  }

  func forget() {
    asking?.cancel()
    connection = nil
    opened = nil
    try? FileManager.default.removeItem(at: folder)
  }

  // MARK: the listing

  private func shelf() throws -> Shelf {
    if let opened { return opened }
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let made = try Shelf(at: folder.appendingPathComponent("index.sqlite"))
    opened = made
    return made
  }

  /// Asks the drive what changed, unless it was asked within `age` seconds.
  /// Several callers at once share one request.
  @discardableResult
  func refresh(olderThan age: TimeInterval = 0) async throws -> Bool {
    if let asking { return try await asking.value }
    if Date().timeIntervalSince(askedAt) < age { return false }
    let task = Task { try await self.ask() }
    asking = task
    defer { asking = nil }
    return try await task.value
  }

  private func ask() async throws -> Bool {
    let shelf = try shelf()
    let since = try shelf.token() ?? ""
    // Counted from now, answered or not: a drive that is off is not asked again
    // for every folder somebody opens.
    askedAt = Date()
    let (data, _) = try await answer(to: request("/drive/tree", ["since": since], timeout: since.isEmpty ? 90 : 25))
    guard let said = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw NSFileProviderError(.serverUnreachable) }
    let changed = try shelf.take(said)
    if said["tree"] != nil || changed { log.notice("listing: \(said["tree"] != nil ? "whole" : "changes", privacy: .public), \(data.count) bytes, differs: \(changed)") }
    return changed
  }

  /// Fresh where the drive answers, and what was known where it doesn't: with
  /// the PC off, names still show.
  private func freshen(_ age: TimeInterval) async throws {
    do { try await refresh(olderThan: age) } catch {
      if connection == nil { throw NSFileProviderError(.notAuthenticated) }
      if (error as? NSFileProviderError)?.code == .notAuthenticated { throw error }
      if try shelf().token() == nil { throw error }
    }
  }

  func entry(_ path: String) async throws -> Entry? {
    if try shelf().token() == nil { try await freshen(0) }
    return try shelf().entry(path)
  }

  func children(of path: String, after: String, limit: Int) async throws -> [Entry] {
    if after.isEmpty { try await freshen(5) }
    let shelf = try shelf()
    if !path.isEmpty, try shelf.entry(path) == nil { throw NSFileProviderError(.noSuchItem) }
    try shelf.markListed(path)
    return try shelf.children(of: path, after: after, limit: limit)
  }

  /// "shelf:number". A number from another shelf means nothing here.
  func anchor() throws -> String { let s = try shelf(); return "\(s.id):\(try s.last())" }

  func changes(since anchor: String) async throws -> (Changes, String)? {
    try await freshen(5)
    let s = try shelf()
    let parts = anchor.split(separator: ":")
    guard parts.count == 2, parts[0] == s.id, let n = Int64(parts[1]), let found = try s.changes(after: n) else { return nil }
    return (found, "\(s.id):\(found.upTo)")
  }

  // MARK: watching, while a Finder window shows the drive

  func watch() {
    watchers += 1
    guard watching == nil else { return }
    watching = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(nanoseconds: 10_000_000_000)
        if Task.isCancelled { return }
        await self?.look()
      }
    }
  }

  func unwatch() {
    watchers -= 1
    if watchers <= 0 { watchers = 0; watching?.cancel(); watching = nil }
  }

  /// Tells macOS there is something to ask about, only when there is.
  func look() async {
    guard (try? await refresh(olderThan: 5)) == true else { return }
    try? await NSFileProviderManager(for: domain)?.signalEnumerator(for: .workingSet)
  }

  // MARK: a file

  /// The request for one file, exactly as it is on the PC's disk.
  func fileRequest(_ entry: Entry) throws -> URLRequest {
    entry.isPage ? try request("/drive/download", ["path": entry.drivePath, "flatten": "0"], timeout: 60)
      : try request("/drive/file", ["path": entry.drivePath], timeout: 60)
  }

  private func request(_ path: String, _ query: [String: String], timeout: TimeInterval) throws -> URLRequest {
    guard let connection, var parts = URLComponents(string: connection.origin) else { throw NSFileProviderError(.notAuthenticated) }
    parts.path = path
    parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
    // A plus is a space to the drive's reader unless it is escaped.
    parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
    guard let url = parts.url else { throw NSFileProviderError(.noSuchItem) }
    var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    r.setValue("Bearer \(connection.key)", forHTTPHeaderField: "Authorization")
    r.setValue("application/json", forHTTPHeaderField: "Accept")
    return r
  }

  private func answer(to request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    do {
      let (data, response) = try await web.data(for: request)
      if let wrong = Drive.refusal(response) { throw wrong }
      return (data, response as! HTTPURLResponse)
    } catch let error as URLError { throw Drive.unreachable(error) }
  }

  static func unreachable(_ error: Error) -> Error {
    if (error as? URLError)?.code == .cancelled { return CocoaError(.userCancelled) }
    log.error("no answer: \(error.localizedDescription, privacy: .public)")
    return NSFileProviderError(.serverUnreachable)
  }

  /// What an answer other than the thing asked for means to macOS.
  static func refusal(_ response: URLResponse?) -> Error? {
    guard let status = (response as? HTTPURLResponse)?.statusCode else { return NSFileProviderError(.serverUnreachable) }
    if status == 200 { return nil }
    log.error("the drive answered \(status)")
    switch status {
    case 300..<400, 401, 403: return NSFileProviderError(.notAuthenticated)
    case 404, 410: return NSFileProviderError(.noSuchItem)
    default: return NSFileProviderError(.serverUnreachable)
    }
  }
}

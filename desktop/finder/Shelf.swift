// What the extension knows of the drive: every name, size and date, and no
// contents. One small SQLite file per drive in the extension's own container.
//
// The drive answers a listing with a number, and later with only the folders
// that changed after it (server/store/live-index.js). Each difference is also
// written down here in order, so macOS can be told what changed since the last
// time it asked, however long ago that was.

import Foundation
import SQLite3

struct Entry: Equatable {
  /// The drive's path, with .mrbl on a document: "Notes/Plan.mrbl". This is
  /// also the name macOS knows the item by.
  let path: String
  let parent: String
  let name: String
  let isFolder: Bool
  let isPage: Bool
  let size: Int64
  let modified: Double   // ms since 1970, as the drive says it

  /// Goes up with every change to the file, and is what decides that a copy on
  /// this Mac is old.
  var version: String { isFolder ? "f" : "\(modified)-\(size)" }

  /// The path the drive's own routes take: a document's has no extension.
  var drivePath: String { isPage ? String(path.dropLast(5)) : path }
}

struct Changes {
  var updated: [Entry] = []
  var gone: [String] = []
  var upTo: Int64 = 0
}

private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

final class Shelf {
  struct Failed: Error { let why: String }
  private var db: OpaquePointer?
  /// Changes with each new shelf, so macOS never compares numbers across two.
  private(set) var id = ""

  init(at file: URL) throws {
    guard sqlite3_open(file.path, &db) == SQLITE_OK else { throw Failed(why: "could not open the index") }
    try run("PRAGMA journal_mode=WAL")
    try run("PRAGMA synchronous=NORMAL")
    try run("CREATE TABLE IF NOT EXISTS entry (path TEXT PRIMARY KEY, parent TEXT NOT NULL, name TEXT NOT NULL, folder INT, page INT, size INT, modified REAL) WITHOUT ROWID")
    try run("CREATE INDEX IF NOT EXISTS by_parent ON entry (parent, path)")
    try run("CREATE TABLE IF NOT EXISTS change (seq INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, parent TEXT NOT NULL)")
    try run("CREATE TABLE IF NOT EXISTS listed (path TEXT PRIMARY KEY) WITHOUT ROWID")
    try run("CREATE TABLE IF NOT EXISTS said (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID")
    if let known = try value("id") { id = known } else { id = UUID().uuidString; try set("id", id) }
  }

  deinit { sqlite3_close(db) }

  // MARK: reading

  /// The drive's number for the listing held here, or nil before the first.
  func token() throws -> String? { try value("token") }

  func entry(_ path: String) throws -> Entry? {
    try entries("SELECT path, parent, name, folder, page, size, modified FROM entry WHERE path = ?", [path]).first
  }

  /// A folder's items after `after`, by path, at most `limit`.
  func children(of parent: String, after: String, limit: Int) throws -> [Entry] {
    try entries("SELECT path, parent, name, folder, page, size, modified FROM entry WHERE parent = ? AND path > ? ORDER BY path LIMIT \(limit)", [parent, after])
  }

  func last() throws -> Int64 {
    var n: Int64 = 0
    try query("SELECT seq FROM sqlite_sequence WHERE name = 'change'") { n = sqlite3_column_int64($0, 0) }
    return n
  }

  /// macOS has asked what is in this folder, so it is told when that changes.
  /// A folder nobody has opened stays out of it: this Mac doesn't know its files.
  func markListed(_ folder: String) throws { try run("INSERT OR IGNORE INTO listed VALUES (?)", [folder]) }

  /// What changed after `seq` in folders macOS has listed, or nil when that is
  /// further back than this shelf remembers.
  func changes(after seq: Int64, limit: Int = 2000) throws -> Changes? {
    let end = try last()
    if seq > end { return nil }
    var first: Int64 = end + 1
    try query("SELECT MIN(seq) FROM change") { if sqlite3_column_type($0, 0) != SQLITE_NULL { first = sqlite3_column_int64($0, 0) } }
    if seq + 1 < first { return nil }
    var out = Changes(upTo: end)
    var rows: [(Int64, String)] = []
    try query("SELECT c.seq, c.path FROM change c JOIN listed l ON l.path = c.parent WHERE c.seq > \(seq) ORDER BY c.seq LIMIT \(limit)") {
      rows.append((sqlite3_column_int64($0, 0), Shelf.text($0, 1)))
    }
    if rows.count == limit { out.upTo = rows.last!.0 }
    var seen = Set<String>()
    for (_, path) in rows where seen.insert(path).inserted {
      if let now = try entry(path) { out.updated.append(now) } else { out.gone.append(path) }
    }
    return out
  }

  // MARK: writing

  /// Takes the drive's answer to GET /drive/tree?since=. Returns whether
  /// anything differs from what was here.
  func take(_ answer: [String: Any]) throws -> Bool {
    let before = try last()
    try run("BEGIN IMMEDIATE")
    do {
      if let tree = answer["tree"] as? [String: Any] {
        var now: [String: Entry] = [:]
        Shelf.flatten(tree["children"] as? [[String: Any]] ?? [], into: &now)
        var was: [String: Entry] = [:]
        for e in try entries("SELECT path, parent, name, folder, page, size, modified FROM entry", []) { was[e.path] = e }
        // Children after their folder, so macOS meets a folder before what is in it.
        for path in now.keys.sorted() where was[path] != now[path] { try put(now[path]!) }
        for (path, e) in was where now[path] == nil { try drop(e) }
      } else if let patch = answer["patch"] as? [[String: Any]] {
        for folder in patch {
          let at = folder["path"] as? String ?? ""
          var now: [String: Entry] = [:]
          for child in folder["children"] as? [[String: Any]] ?? [] { if let e = Shelf.entry(from: child) { now[e.path] = e } }
          for was in try entries("SELECT path, parent, name, folder, page, size, modified FROM entry WHERE parent = ?", [at]) {
            guard let next = now.removeValue(forKey: was.path) else { try dropAll(was); continue }
            if next.isFolder != was.isFolder { try dropAll(was) }
            if next != was { try put(next) }
          }
          for e in now.values { try put(e) }
        }
      }
      if let v = answer["v"] as? String { try set("token", v) }
      // Enough to catch up a Mac that was away for weeks; past that it lists again.
      try run("DELETE FROM change WHERE seq <= (SELECT MAX(seq) FROM change) - 100000")
      try run("COMMIT")
    } catch {
      try? run("ROLLBACK")
      throw error
    }
    return try last() != before
  }

  private func put(_ e: Entry) throws {
    try run("INSERT OR REPLACE INTO entry VALUES (?, ?, ?, \(e.isFolder ? 1 : 0), \(e.isPage ? 1 : 0), \(e.size), \(e.modified))", [e.path, e.parent, e.name])
    try run("INSERT INTO change (path, parent) VALUES (?, ?)", [e.path, e.parent])
  }

  private func drop(_ e: Entry) throws {
    try run("DELETE FROM entry WHERE path = ?", [e.path])
    try run("INSERT INTO change (path, parent) VALUES (?, ?)", [e.path, e.parent])
  }

  /// An item and, for a folder, everything under it.
  private func dropAll(_ e: Entry) throws {
    if e.isFolder {
      for child in try entries("SELECT path, parent, name, folder, page, size, modified FROM entry WHERE parent = ?", [e.path]) { try dropAll(child) }
    }
    try drop(e)
  }

  // MARK: the drive's JSON

  static func entry(from o: [String: Any]) -> Entry? {
    guard let kind = o["kind"] as? String, let at = o["path"] as? String, !at.isEmpty else { return nil }
    let page = kind == "doc"
    let path = page ? at + ".mrbl" : at
    let cut = path.lastIndex(of: "/")
    return Entry(
      path: path, parent: cut.map { String(path[..<$0]) } ?? "", name: cut.map { String(path[path.index(after: $0)...]) } ?? path,
      isFolder: kind == "folder", isPage: page,
      size: (o["bytes"] as? NSNumber)?.int64Value ?? 0, modified: ((o["modified"] as? NSNumber)?.doubleValue ?? 0).rounded())
  }

  private static func flatten(_ children: [[String: Any]], into out: inout [String: Entry]) {
    for child in children {
      guard let e = entry(from: child) else { continue }
      out[e.path] = e
      if e.isFolder { flatten(child["children"] as? [[String: Any]] ?? [], into: &out) }
    }
  }

  // MARK: SQLite

  private func value(_ key: String) throws -> String? {
    var out: String?
    try query("SELECT value FROM said WHERE key = ?", [key]) { out = Shelf.text($0, 0) }
    return out
  }

  private func set(_ key: String, _ to: String) throws { try run("INSERT OR REPLACE INTO said VALUES (?, ?)", [key, to]) }

  private static func text(_ row: OpaquePointer, _ i: Int32) -> String { sqlite3_column_text(row, i).map { String(cString: $0) } ?? "" }

  private func entries(_ sql: String, _ args: [String]) throws -> [Entry] {
    var out: [Entry] = []
    try query(sql, args) { r in
      out.append(Entry(path: Shelf.text(r, 0), parent: Shelf.text(r, 1), name: Shelf.text(r, 2),
                       isFolder: sqlite3_column_int(r, 3) != 0, isPage: sqlite3_column_int(r, 4) != 0,
                       size: sqlite3_column_int64(r, 5), modified: sqlite3_column_double(r, 6)))
    }
    return out
  }

  private func run(_ sql: String, _ args: [String] = []) throws { try query(sql, args) { _ in } }

  private func query(_ sql: String, _ args: [String] = [], each: (OpaquePointer) throws -> Void) throws {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let statement else { throw Failed(why: String(cString: sqlite3_errmsg(db))) }
    defer { sqlite3_finalize(statement) }
    for (i, arg) in args.enumerated() { sqlite3_bind_text(statement, Int32(i + 1), arg, -1, transient) }
    while true {
      let step = sqlite3_step(statement)
      if step == SQLITE_ROW { try each(statement); continue }
      if step == SQLITE_DONE { return }
      throw Failed(why: String(cString: sqlite3_errmsg(db)))
    }
  }
}

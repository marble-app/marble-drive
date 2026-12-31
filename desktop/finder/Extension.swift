// The signing test for Marble in Finder: the smallest File Provider extension
// that shows a folder in Finder's sidebar and hands over a file when it is
// opened. Its three files are made up here. It reaches no drive and no network.

import FileProvider
import Foundation
import UniformTypeIdentifiers
import os

private let log = Logger(subsystem: "app.marbledrive.finder", category: "test")

struct Made {
  let id: String
  let parent: NSFileProviderItemIdentifier
  let name: String
  let text: String?   // nil for a folder, or for a file made of `bytes`
  var bytes = 0

  var isFolder: Bool { text == nil && bytes == 0 }
  var size: Int { text?.utf8.count ?? bytes }
  /// What a drive would send. A .bmp is a real picture, so Finder can draw it.
  var contents: Data {
    if let text { return Data(text.utf8) }
    guard name.hasSuffix(".bmp") else { return Data(count: bytes) }
    var data = Data("BM".utf8)
    func put(_ value: Int, _ width: Int) { for i in 0..<width { data.append(UInt8((value >> (8 * i)) & 255)) } }
    put(bytes, 4); put(0, 4); put(54, 4); put(40, 4); put(2000, 4); put(2000, 4); put(1, 2); put(24, 2)
    put(0, 4); put(bytes - 54, 4); put(2835, 4); put(2835, 4); put(0, 4); put(0, 4)
    data.append(Data(repeating: 150, count: bytes - 54))
    return data
  }
}

private let made: [Made] = [
  Made(id: "folder", parent: .rootContainer, name: "A folder", text: nil),
  Made(id: "hello", parent: .rootContainer, name: "Open me.txt",
       text: "This file was not on this Mac until you opened it.\n"),
  Made(id: "inside", parent: NSFileProviderItemIdentifier("folder"), name: "Inside.txt",
       text: "A file inside the folder.\n"),
  Made(id: "picture", parent: .rootContainer, name: "Picture, 12 MB.bmp", text: nil, bytes: 12_000_054),
  Made(id: "big", parent: .rootContainer, name: "Data, 20 MB.dat", text: nil, bytes: 20_000_000),
]
// Goes up when `made` changes, so a folder already on a Mac hears of it.
private let edition = "2"

final class Item: NSObject, NSFileProviderItem {
  let itemIdentifier: NSFileProviderItemIdentifier
  let parentItemIdentifier: NSFileProviderItemIdentifier
  let filename: String
  let contentType: UTType
  let documentSize: NSNumber?
  let itemVersion = NSFileProviderItemVersion(contentVersion: Data("1".utf8), metadataVersion: Data("1".utf8))
  // Read only: Finder offers no rename, delete or drop here.
  let capabilities: NSFileProviderItemCapabilities = [.allowsReading, .allowsContentEnumerating]

  init(_ file: Made) {
    itemIdentifier = NSFileProviderItemIdentifier(file.id)
    parentItemIdentifier = file.parent
    filename = file.name
    contentType = file.isFolder ? .folder : UTType(filenameExtension: (file.name as NSString).pathExtension) ?? .data
    documentSize = file.isFolder ? nil : NSNumber(value: file.size)
  }

  private init(root: Void) {
    itemIdentifier = .rootContainer
    parentItemIdentifier = .rootContainer
    filename = "Marble"
    contentType = .folder
    documentSize = nil
  }

  static func find(_ id: NSFileProviderItemIdentifier) -> Item? {
    if id == .rootContainer { return Item(root: ()) }
    return made.first { $0.id == id.rawValue }.map(Item.init)
  }
}

final class Listing: NSObject, NSFileProviderEnumerator {
  let container: NSFileProviderItemIdentifier
  init(_ container: NSFileProviderItemIdentifier) { self.container = container }
  func invalidate() {}

  func enumerateItems(for observer: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) {
    let items = container == .workingSet ? made : made.filter { $0.parent == container }
    observer.didEnumerate(items.map(Item.init))
    observer.finishEnumerating(upTo: nil)
    log.notice("listed \(self.container.rawValue, privacy: .public)")
  }

  func enumerateChanges(for observer: NSFileProviderChangeObserver, from anchor: NSFileProviderSyncAnchor) {
    let now = NSFileProviderSyncAnchor(Data(edition.utf8))
    if anchor != now { observer.didUpdate((container == .workingSet ? made : made.filter { $0.parent == container }).map(Item.init)) }
    observer.finishEnumeratingChanges(upTo: now, moreComing: false)
  }

  func currentSyncAnchor(completionHandler: @escaping (NSFileProviderSyncAnchor?) -> Void) {
    completionHandler(NSFileProviderSyncAnchor(Data(edition.utf8)))
  }
}

@objc(MarbleFinderExtension)
final class MarbleFinderExtension: NSObject, NSFileProviderReplicatedExtension {
  let domain: NSFileProviderDomain
  required init(domain: NSFileProviderDomain) {
    self.domain = domain
    super.init()
    log.notice("started")
  }
  func invalidate() {}

  private func done() -> Progress { let p = Progress(totalUnitCount: 1); p.completedUnitCount = 1; return p }
  private var missing: NSError { NSFileProviderError(.noSuchItem) as NSError }
  private var readOnly: NSError { NSError(domain: NSCocoaErrorDomain, code: NSFileWriteNoPermissionError) }

  func item(for id: NSFileProviderItemIdentifier, request: NSFileProviderRequest,
            completionHandler: @escaping (NSFileProviderItem?, Error?) -> Void) -> Progress {
    let item = Item.find(id)
    completionHandler(item, item == nil ? missing : nil)
    return done()
  }

  func fetchContents(for id: NSFileProviderItemIdentifier, version: NSFileProviderItemVersion?,
                     request: NSFileProviderRequest,
                     completionHandler: @escaping (URL?, NSFileProviderItem?, Error?) -> Void) -> Progress {
    guard let file = made.first(where: { $0.id == id.rawValue }), !file.isFolder else {
      completionHandler(nil, nil, missing)
      return done()
    }
    do {
      guard let manager = NSFileProviderManager(for: domain) else { throw missing }
      let url = try manager.temporaryDirectoryURL().appendingPathComponent(UUID().uuidString)
      try file.contents.write(to: url)
      log.notice("fetched \(id.rawValue, privacy: .public) for \(request.requestingExecutable?.lastPathComponent ?? "the system", privacy: .public)")
      completionHandler(url, Item(file), nil)
    } catch {
      log.error("fetch failed: \(error.localizedDescription, privacy: .public)")
      completionHandler(nil, nil, error)
    }
    return done()
  }

  func createItem(basedOn item: NSFileProviderItem, fields: NSFileProviderItemFields, contents url: URL?,
                  options: NSFileProviderCreateItemOptions, request: NSFileProviderRequest,
                  completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
    completionHandler(nil, [], false, readOnly)
    return done()
  }

  func modifyItem(_ item: NSFileProviderItem, baseVersion: NSFileProviderItemVersion,
                  changedFields: NSFileProviderItemFields, contents: URL?, options: NSFileProviderModifyItemOptions,
                  request: NSFileProviderRequest,
                  completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
    completionHandler(nil, [], false, readOnly)
    return done()
  }

  func deleteItem(identifier: NSFileProviderItemIdentifier, baseVersion: NSFileProviderItemVersion,
                  options: NSFileProviderDeleteItemOptions, request: NSFileProviderRequest,
                  completionHandler: @escaping (Error?) -> Void) -> Progress {
    completionHandler(readOnly)
    return done()
  }

  func enumerator(for container: NSFileProviderItemIdentifier, request: NSFileProviderRequest) throws -> NSFileProviderEnumerator {
    if container == .trashContainer { throw missing }
    return Listing(container)
  }
}

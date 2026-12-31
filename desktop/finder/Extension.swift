// Marble Drive in Finder: the File Provider extension Marble for Mac carries
// (Contents/PlugIns). macOS runs it by itself, whether or not Marble is open.
//
// Finder is given names, sizes and dates (Shelf.swift). A file's bytes come
// from the PC when something opens it (Drive.swift), and macOS drops them again
// when the file changes there, when the disk is short, or on Remove Download.
// For now it only reads: Finder can't rename, move, save or delete here.

@preconcurrency import FileProvider
import Foundation
import UniformTypeIdentifiers

final class Item: NSObject, NSFileProviderItem {
  let itemIdentifier: NSFileProviderItemIdentifier
  let parentItemIdentifier: NSFileProviderItemIdentifier
  let filename: String
  let contentType: UTType
  let documentSize: NSNumber?
  let contentModificationDate: Date?
  let creationDate: Date?
  let itemVersion: NSFileProviderItemVersion
  let capabilities: NSFileProviderItemCapabilities = [.allowsReading, .allowsContentEnumerating]
  // Nothing is fetched ahead, and a copy the PC has since changed is let go
  // rather than fetched again. Everything under the root inherits it.
  let contentPolicy: NSFileProviderContentPolicy

  init(_ e: Entry, size: Int64? = nil) {
    itemIdentifier = NSFileProviderItemIdentifier(e.path)
    parentItemIdentifier = e.parent.isEmpty ? .rootContainer : NSFileProviderItemIdentifier(e.parent)
    filename = e.name
    contentType = e.isFolder ? .folder : UTType(filenameExtension: (e.name as NSString).pathExtension) ?? .data
    documentSize = e.isFolder ? nil : NSNumber(value: size ?? e.size)
    let date = e.modified > 0 ? Date(timeIntervalSince1970: e.modified / 1000) : nil
    contentModificationDate = date
    creationDate = date
    itemVersion = NSFileProviderItemVersion(contentVersion: Data(e.version.utf8), metadataVersion: Data("\(e.modified)".utf8))
    contentPolicy = .inherited
  }

  private init(root: Void) {
    itemIdentifier = .rootContainer
    parentItemIdentifier = .rootContainer
    filename = "Marble Drive"
    contentType = .folder
    documentSize = nil
    contentModificationDate = nil
    creationDate = nil
    itemVersion = NSFileProviderItemVersion(contentVersion: Data("root".utf8), metadataVersion: Data("root".utf8))
    contentPolicy = .downloadLazilyAndEvictOnRemoteUpdate
  }
  static let root = Item(root: ())
}

/// Our errors as they are; anything else as "couldn't reach the drive", which
/// macOS tries again.
private func asProvider(_ error: Error) -> Error {
  let e = error as NSError
  if e.domain == NSFileProviderErrorDomain || e.domain == NSCocoaErrorDomain { return e }
  log.error("\(e.localizedDescription, privacy: .public)")
  return NSFileProviderError(.serverUnreachable)
}

final class Listing: NSObject, NSFileProviderEnumerator {
  private let drive: Drive
  private let container: NSFileProviderItemIdentifier
  private let shown: Bool

  init(_ drive: Drive, _ container: NSFileProviderItemIdentifier) {
    self.drive = drive
    self.container = container
    // Finder keeps a folder's listing for as long as its window is open.
    shown = container != .workingSet
    super.init()
    if shown { Task { await drive.watch() } }
  }

  func invalidate() { if shown { Task { [drive] in await drive.unwatch() } } }

  func enumerateItems(for observer: NSFileProviderEnumerationObserver, startingAt page: NSFileProviderPage) {
    // The working set is what macOS should hear changes about. It starts empty:
    // a folder joins when somebody opens it.
    if container == .workingSet { return observer.finishEnumerating(upTo: nil) }
    let first = page.rawValue == NSFileProviderPage.initialPageSortedByName as Data || page.rawValue == NSFileProviderPage.initialPageSortedByDate as Data
    let after = first ? "" : String(decoding: page.rawValue, as: UTF8.self)
    let path = container == .rootContainer ? "" : container.rawValue
    Task {
      do {
        let limit = 500
        let began = Date()
        let found = try await drive.children(of: path, after: after, limit: limit)
        log.notice("listed \(found.count) in \(Int(Date().timeIntervalSince(began) * 1000)) ms")
        observer.didEnumerate(found.map { Item($0) })
        observer.finishEnumerating(upTo: found.count == limit ? NSFileProviderPage(Data(found.last!.path.utf8)) : nil)
      } catch { observer.finishEnumeratingWithError(asProvider(error)) }
    }
  }

  func enumerateChanges(for observer: NSFileProviderChangeObserver, from anchor: NSFileProviderSyncAnchor) {
    Task {
      do {
        guard let (found, next) = try await drive.changes(since: String(decoding: anchor.rawValue, as: UTF8.self)) else {
          return observer.finishEnumeratingWithError(NSFileProviderError(.syncAnchorExpired))
        }
        let here = container == .workingSet ? nil : container == .rootContainer ? "" : container.rawValue
        let updated = found.updated.filter { here == nil || $0.parent == here }
        let gone = found.gone.filter { here == nil || ($0 as NSString).deletingLastPathComponent == here }
        if !updated.isEmpty { observer.didUpdate(updated.map { Item($0) }) }
        if !gone.isEmpty { observer.didDeleteItems(withIdentifiers: gone.map { NSFileProviderItemIdentifier($0) }) }
        let more = try await drive.anchor() != next
        observer.finishEnumeratingChanges(upTo: NSFileProviderSyncAnchor(Data(next.utf8)), moreComing: more)
      } catch { observer.finishEnumeratingWithError(asProvider(error)) }
    }
  }

  func currentSyncAnchor(completionHandler: @escaping (NSFileProviderSyncAnchor?) -> Void) {
    Task { completionHandler((try? await drive.anchor()).map { NSFileProviderSyncAnchor(Data($0.utf8)) }) }
  }
}

@objc(MarbleFinderExtension)
final class MarbleFinderExtension: NSObject, NSFileProviderReplicatedExtension {
  let domain: NSFileProviderDomain
  let drive: Drive

  required init(domain: NSFileProviderDomain) {
    self.domain = domain
    drive = Drive(domain: domain)
    super.init()
  }
  func invalidate() {}

  func item(for id: NSFileProviderItemIdentifier, request: NSFileProviderRequest,
            completionHandler: @escaping (NSFileProviderItem?, Error?) -> Void) -> Progress {
    if id == .rootContainer { completionHandler(Item.root, nil); return Progress() }
    if id == .trashContainer || id == .workingSet { completionHandler(nil, NSFileProviderError(.noSuchItem)); return Progress() }
    Task {
      do {
        guard let e = try await drive.entry(id.rawValue) else { throw NSFileProviderError(.noSuchItem) }
        completionHandler(Item(e), nil)
      } catch { completionHandler(nil, asProvider(error)) }
    }
    return Progress()
  }

  func fetchContents(for id: NSFileProviderItemIdentifier, version: NSFileProviderItemVersion?, request: NSFileProviderRequest,
                     completionHandler: @escaping (URL?, NSFileProviderItem?, Error?) -> Void) -> Progress {
    let progress = Progress(totalUnitCount: 100)
    Task {
      do {
        guard let e = try await drive.entry(id.rawValue), !e.isFolder else { throw NSFileProviderError(.noSuchItem) }
        guard let manager = NSFileProviderManager(for: domain) else { throw NSFileProviderError(.serverUnreachable) }
        let place = try manager.temporaryDirectoryURL().appendingPathComponent(UUID().uuidString)
        let asked = try await drive.fileRequest(e)
        if progress.isCancelled { throw CocoaError(.userCancelled) }
        let task = drive.web.downloadTask(with: asked) { file, response, error in
          do {
            if let error { throw Drive.unreachable(error) }
            if let wrong = Drive.refusal(response) { throw wrong }
            guard let file else { throw NSFileProviderError(.serverUnreachable) }
            try FileManager.default.moveItem(at: file, to: place)
            let size = (try FileManager.default.attributesOfItem(atPath: place.path)[.size] as? NSNumber)?.int64Value ?? e.size
            log.notice("fetched \(size) bytes for \(request.requestingExecutable?.lastPathComponent ?? "macOS", privacy: .public)")
            completionHandler(place, Item(e, size: size), nil)
          } catch { completionHandler(nil, nil, asProvider(error)) }
        }
        progress.addChild(task.progress, withPendingUnitCount: 100)
        task.resume()
      } catch { completionHandler(nil, nil, asProvider(error)) }
    }
    return progress
  }

  func enumerator(for container: NSFileProviderItemIdentifier, request: NSFileProviderRequest) throws -> NSFileProviderEnumerator {
    if container == .trashContainer { throw NSFileProviderError(.noSuchItem) }
    return Listing(drive, container)
  }

  // MARK: changes made in Finder, none of which reach the drive yet

  /// A file somebody put here stays on this Mac, marked as not synced. It is
  /// never thrown away.
  func createItem(basedOn item: NSFileProviderItem, fields: NSFileProviderItemFields, contents url: URL?,
                  options: NSFileProviderCreateItemOptions, request: NSFileProviderRequest,
                  completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
    let id = item.parentItemIdentifier == .rootContainer ? item.filename : "\(item.parentItemIdentifier.rawValue)/\(item.filename)"
    Task {
      // macOS asks this about files it already has when it reads the folder
      // again: if the drive has one by that name, that is the one.
      if options.contains(.mayAlreadyExist), let e = try? await drive.entry(id) { return completionHandler(Item(e), [], url != nil, nil) }
      completionHandler(nil, [], false, NSFileProviderError(.excludedFromSync))
    }
    return Progress()
  }

  func modifyItem(_ item: NSFileProviderItem, baseVersion: NSFileProviderItemVersion, changedFields: NSFileProviderItemFields,
                  contents: URL?, options: NSFileProviderModifyItemOptions, request: NSFileProviderRequest,
                  completionHandler: @escaping (NSFileProviderItem?, NSFileProviderItemFields, Bool, Error?) -> Void) -> Progress {
    Task {
      // Edited bytes are kept on this Mac and said not to have synced.
      if changedFields.contains(.contents) { return completionHandler(nil, [], false, NSFileProviderError(.cannotSynchronize)) }
      do {
        // A new name or place goes back to the drive's. A Finder tag, or when
        // it was last opened, is this Mac's own business.
        guard let e = try await drive.entry(item.itemIdentifier.rawValue) else { throw NSFileProviderError(.noSuchItem) }
        completionHandler(Item(e), [], false, nil)
      } catch { completionHandler(nil, [], false, asProvider(error)) }
    }
    return Progress()
  }

  /// Refused, and macOS puts the item back.
  func deleteItem(identifier: NSFileProviderItemIdentifier, baseVersion: NSFileProviderItemVersion, options: NSFileProviderDeleteItemOptions,
                  request: NSFileProviderRequest, completionHandler: @escaping (Error?) -> Void) -> Progress {
    Task {
      if let e = try? await drive.entry(identifier.rawValue) {
        completionHandler(NSError.fileProviderErrorForRejectedDeletion(of: Item(e)))
      } else { completionHandler(nil) }   // gone from the drive already
    }
    return Progress()
  }
}

// MARK: - the Marble app says which drive

/// What Marble asks of this extension, over a connection macOS sets up between
/// the two (native/finder.m has the same protocol). No shared folder is
/// needed, so nothing asks for permission to one.
@objc(MarbleFinderHello) protocol Hello {
  @objc(connectTo:key:reply:) func connect(to origin: String, key: String, reply: @escaping (String?) -> Void)
  @objc(forgetWithReply:) func forget(reply: @escaping (String?) -> Void)
}

extension MarbleFinderExtension: NSFileProviderServicing {
  func supportedServiceSources(for id: NSFileProviderItemIdentifier,
                               completionHandler: @escaping ([NSFileProviderServiceSource]?, Error?) -> Void) -> Progress {
    completionHandler([HelloSource(self)], nil)
    return Progress()
  }
}

final class HelloSource: NSObject, NSFileProviderServiceSource, NSXPCListenerDelegate, Hello {
  let serviceName = NSFileProviderServiceName("app.marbledrive.finder.hello")
  private weak var owner: MarbleFinderExtension?
  private let listener = NSXPCListener.anonymous()
  init(_ owner: MarbleFinderExtension) { self.owner = owner }

  func makeListenerEndpoint() throws -> NSXPCListenerEndpoint {
    listener.delegate = self
    listener.resume()
    return listener.endpoint
  }

  func listener(_ listener: NSXPCListener, shouldAcceptNewConnection connection: NSXPCConnection) -> Bool {
    connection.exportedInterface = NSXPCInterface(with: Hello.self)
    connection.exportedObject = self
    connection.resume()
    return true
  }

  func connect(to origin: String, key: String, reply: @escaping (String?) -> Void) {
    guard let owner else { return reply("The Finder folder has closed.") }
    Task {
      do {
        try await owner.drive.connect(Connection(origin: origin, key: key))
        // Tried now, so a key the drive turns down is said in Marble.
        try await owner.drive.refresh()
        let manager = NSFileProviderManager(for: owner.domain)
        try? await manager?.signalErrorResolved(NSFileProviderError(.notAuthenticated))
        try? await manager?.signalErrorResolved(NSFileProviderError(.serverUnreachable))
        try? await manager?.signalEnumerator(for: .workingSet)
        reply(nil)
      } catch {
        let code = (error as? NSFileProviderError)?.code
        reply(code == .notAuthenticated ? "signed-out" : code == .serverUnreachable ? "unreachable" : error.localizedDescription)
      }
    }
  }

  func forget(reply: @escaping (String?) -> Void) {
    guard let owner else { return reply(nil) }
    Task { await owner.drive.forget(); reply(nil) }
  }
}

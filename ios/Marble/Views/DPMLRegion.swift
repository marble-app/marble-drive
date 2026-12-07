import OSLog
import SwiftUI

private let dpmlLog = Logger(subsystem: "app.marbledrive.Marble", category: "dpml")

/// A part of a live page written in DPML, drawn by PatternKit.
///
/// native.js does not guess at DPML: it posts the region as the tree tree.mjs
/// reads from it (`PageNode.dpml`), and this draws that tree with SwiftUI's
/// own parts, as the gallery and the tests do. A gesture here moves the tree
/// at once and files its ops on the page (`PageEngine.fileDPML`), which
/// applies and records them as the page's own kit would, so the edit is saved
/// and undone the same way. The page then reads back, and the region adopts
/// what the page holds now: the same tree after its own gesture, or someone
/// else's edit arriving.
struct DPMLRegion: View {
    let node: PageNode
    let engine: PageEngine
    @State private var holder = DPMLHolder()

    // The document is made from the node as the view is drawn, not on
    // appear: a view with nothing in it yet never appears.
    var body: some View {
        if let document = holder.document(for: node.dpml, key: node.key, engine: engine) {
            DPRegionView(document: document)
        }
    }
}

/// Keeps a region's document across reads of the page, and makes a new one
/// only when what the page holds has changed. Not observed: the view reads
/// it again whenever the page posts a new node.
@MainActor
final class DPMLHolder {
    private var document: DPDocument?
    private var json: String?
    private var sink: DPPageSink?

    func document(for next: String?, key: String, engine: PageEngine) -> DPDocument? {
        guard let next else { return document }
        if next == json { return document }
        let sink = self.sink ?? DPPageSink(engine: engine, key: key)
        sink.key = key
        self.sink = sink
        do {
            let doc = try DPDocument(json: next, sink: sink)
            // `#cart` in this region may name a collection another region of
            // the page holds (a line of words counting it, straight in <body>).
            let regions = engine.dpmlRegions
            doc.outside = { [weak regions, weak doc] id in regions?.element(id, except: doc) }
            regions.set(key, doc)
            if json == nil {
                let records = doc.allNodes("collection").reduce(0) { $0 + $1.items.count }
                dpmlLog.notice("dpml region \(key, privacy: .public) drawn natively: \(doc.root.children.count) parts, \(records) records")
            }
            document = doc
            json = next
        } catch {
            json = next
            dpmlLog.error("dpml region \(key, privacy: .public) did not read: \(String(describing: error), privacy: .public)")
        }
        return document
    }
}

/// Where a region's ops go: onto the live page, as one batch per gesture.
final class DPPageSink: DPOpSink {
    private weak var engine: PageEngine?
    var key: String

    init(engine: PageEngine, key: String) {
        self.engine = engine
        self.key = key
    }

    func file(_ ops: [DPOp], look: Bool) {
        guard !ops.isEmpty,
              let data = try? JSONSerialization.data(withJSONObject: ops.map(\.json), options: [.withoutEscapingSlashes]) else { return }
        let json = String(decoding: data, as: UTF8.self)
        let key = key
        let engine = engine
        Task { @MainActor in engine?.fileDPML(key, ops: json, look: look) }
    }
}

/// The DPML regions of one page, so an expression in one reads what another
/// holds (`#cart`), as the page's own kit reads the whole page.
final class DPPageRegions {
    private struct Held { weak var doc: DPDocument? }
    private var docs: [String: Held] = [:]

    func set(_ key: String, _ doc: DPDocument) { docs[key] = Held(doc: doc) }

    func element(_ id: String, except doc: DPDocument?) -> DPNode? {
        for held in docs.values {
            guard let d = held.doc, d !== doc, let n = d.ownElement(htmlID: id) else { continue }
            return n
        }
        return nil
    }
}

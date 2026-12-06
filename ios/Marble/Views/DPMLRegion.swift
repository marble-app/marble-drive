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

    var body: some View {
        Group {
            if let document = holder.document {
                DPRegionView(document: document)
            }
        }
        .onAppear { holder.adopt(node.dpml, key: node.key, engine: engine) }
        .onChange(of: node.dpml) { _, json in holder.adopt(json, key: node.key, engine: engine) }
    }
}

/// Keeps a region's document across reads of the page, and makes a new one
/// only when what the page holds has changed.
@MainActor
@Observable
final class DPMLHolder {
    private(set) var document: DPDocument?
    @ObservationIgnored private var json: String?
    @ObservationIgnored private var sink: DPPageSink?

    func adopt(_ next: String?, key: String, engine: PageEngine) {
        guard let next, next != json else { return }
        let sink = self.sink ?? DPPageSink(engine: engine, key: key)
        sink.key = key
        self.sink = sink
        do {
            let doc = try DPDocument(json: next, sink: sink)
            if json == nil {
                let records = doc.allNodes("collection").reduce(0) { $0 + $1.items.count }
                dpmlLog.info("dpml region \(key, privacy: .public) drawn natively: \(doc.root.children.count) parts, \(records) records")
            }
            document = doc
            json = next
        } catch {
            dpmlLog.error("dpml region \(key, privacy: .public) did not read: \(String(describing: error), privacy: .public)")
        }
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

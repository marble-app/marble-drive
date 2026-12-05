import SwiftUI

/// DPML 2 documents drawn natively, from the made-up apps in Fixtures/DPML
/// (dpml2/swift/export-tree.mjs), for CI's pictures:
/// `-MarbleScreen dpml:<fixture>` draws one as it opens, and
/// `dpml:<fixture>@<gesture>,…` makes gestures first, through the same calls a
/// tap makes, so a picture shows the op it filed along the bottom.
///
/// Gestures: `open` (the first record of the first overview), `view=<value>`
/// (the first collection's view), `tick` (the first unticked record), `move`
/// (the first record of a board to the next column), `add` (a record to the
/// first collection that takes one), `place=<label>` (the app's place).
struct DPMLGallery: View {
    let screen: String
    @State private var document: DPDocument?
    @State private var sink = DPLogSink()

    private var spec: (name: String, gestures: [String]) {
        let rest = screen.split(separator: ":", maxSplits: 1).last.map(String.init) ?? ""
        let parts = rest.split(separator: "@", maxSplits: 1).map(String.init)
        return (parts.first ?? "", parts.count > 1 ? parts[1].split(separator: ",").map(String.init) : [])
    }

    var body: some View {
        Group {
            if let document {
                DPDocumentView(document: document)
                    .overlay(alignment: .bottom) { filed(document) }
            } else {
                Text("No DPML fixture called \(spec.name)").font(.headline)
            }
        }
        .task {
            guard document == nil else { return }
            sink.echo = true
            guard let url = Bundle.main.url(forResource: spec.name, withExtension: "json", subdirectory: "Fixtures/DPML"),
                  let data = try? Data(contentsOf: url),
                  let doc = try? DPDocument(json: data, sink: sink) else { return }
            document = doc
            try? await Task.sleep(for: .milliseconds(700))
            for g in spec.gestures { Self.perform(g, on: doc); try? await Task.sleep(for: .milliseconds(400)) }
        }
    }

    @ViewBuilder private func filed(_ doc: DPDocument) -> some View {
        if let op = doc.lastFiled, !spec.gestures.isEmpty {
            Text(op.jsonString)
                .font(.system(size: 10, design: .monospaced))
                .lineLimit(3)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .padding(.horizontal, 12)
                .padding(.bottom, doc.allNodes("app").isEmpty ? 18 : 96)
                .accessibilityLabel("Filed \(op.jsonString)")
        }
    }

    static func perform(_ gesture: String, on doc: DPDocument) {
        let kv = gesture.split(separator: "=", maxSplits: 1).map(String.init)
        let collections = doc.allNodes("collection")
        switch kv[0] {
        case "open":
            if let od = doc.allNodes("overview-detail").first, let c = od.children.first(where: { $0.kind == "collection" }), let it = c.items.first {
                doc.setAttr(od.id, "open", it.id, look: true)
            }
        case "view":
            if kv.count > 1, let c = collections.first { doc.setAttr(c.id, "view", kv[1]) }
        case "tick":
            for c in collections {
                guard let t = c.fields.first(where: { $0.type == "toggle" }), let it = c.items.first(where: { !$0.has(t.name) }) else { continue }
                doc.toggle(it, t.name); return
            }
        case "move":
            if let c = collections.first(where: { $0.attrs["view"] == "kanban-board" }), let g = c.attrs["group-by"], let f = c.field(named: g),
               let it = c.items.first, let at = f.options.firstIndex(where: { $0.value == it.attrs[g] }), at + 1 < f.options.count {
                doc.moveToGroup(it, field: g, value: f.options[at + 1].value)
            }
        case "add":
            if let c = collections.first(where: { $0.attrs["add"] != nil }), let it = doc.addItem(to: c), let title = c.titleField {
                doc.setWords(it, title, "Written on the phone")
            }
        case "place":
            if kv.count > 1, let app = doc.allNodes("app").first, let p = app.children.first(where: { $0.attrs["label"] == kv[1] }) {
                doc.setAttr(app.id, "current", p.id, look: true)
            }
        default: break
        }
    }
}

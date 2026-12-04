import Foundation
import JavaScriptCore

/// The drive's sync engine, in JavaScriptCore.
///
/// A Mac runs no host. The one thing it does to a document itself is apply
/// your own edits to a copy you keep offline, so the page reopens as you left
/// it; when the PC answers, its copy replaces the Mac's. It applies them with
/// the same code the PC runs: marble-sync.js is @bdhmin/marble/sync bundled
/// by tools/mac-engine/build.mjs, and CI checks it gives Node's bytes
/// (tools/mac-engine/parity.js).
final class MacEngine {
    enum Failure: LocalizedError {
        case missing
        case broken(String)
        case refused(String)

        var errorDescription: String? {
            switch self {
            case .missing: return "The app is missing its sync engine."
            case .broken(let why): return "The sync engine didn’t start: \(why)"
            case .refused(let why): return why
            }
        }
    }

    /// The @bdhmin/marble release the bundle was built from.
    let version: String
    private let context: JSContext
    private let applyJSON: JSValue

    init(bundle: Bundle = .main) throws {
        guard let url = bundle.url(forResource: "marble-sync", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else { throw Failure.missing }
        guard let context = JSContext() else { throw Failure.broken("no JavaScript context") }
        let caught = Caught()
        context.exceptionHandler = { _, exception in caught.message = exception?.toString() ?? "an exception" }
        context.evaluateScript(source, withSourceURL: url)
        if let message = caught.message { throw Failure.broken(message) }
        guard let sync = context.objectForKeyedSubscript("MarbleSync"), sync.isObject,
              let apply = sync.objectForKeyedSubscript("applyJSON"), !apply.isUndefined else {
            throw Failure.broken("MarbleSync is not defined")
        }
        self.context = context
        self.applyJSON = apply
        version = sync.objectForKeyedSubscript("version")?.toString() ?? "unknown"
    }

    /// One batch of your own ops on a kept copy: the new bytes, or the
    /// engine's refusal with the copy as it was. `ops` is the batch as the
    /// page filed it (a JSON array); `batch` seeds the ids it mints, so the
    /// PC mints the same ones when it applies the batch.
    func apply(_ source: String, ops: String, client: String, batch: String) throws -> String {
        let options = try JSONSerialization.data(withJSONObject: ["client": client, "by": "person", "batch": batch])
        let answer = applyJSON.call(withArguments: [source, ops, String(decoding: options, as: UTF8.self)])
        guard let text = answer?.toString(), let data = text.data(using: .utf8),
              let result = try? JSONDecoder().decode(Result.self, from: data) else {
            throw Failure.broken("no answer")
        }
        if result.ok, let out = result.source { return out }
        throw Failure.refused(result.error ?? "The engine refused the batch.")
    }

    private struct Result: Decodable {
        let ok: Bool
        let source: String?
        let error: String?
    }

    private final class Caught {
        var message: String?
    }
}

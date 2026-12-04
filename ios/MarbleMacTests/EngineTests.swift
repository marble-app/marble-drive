import XCTest
@testable import MarbleMac

/// The engine the app carries applies a batch to a kept copy exactly as the
/// PC's host would. The expected bytes are what @bdhmin/marble gives in Node;
/// tools/mac-engine/parity.js checks thousands more batches in CI.
final class EngineTests: XCTestCase {
    private let source = "<!doctype html>\n<html>\n<body data-marble-id=\"b1\">\n  <ul data-marble-id=\"u1\">\n    <li data-marble-id=\"l1\">Milk</li>\n  </ul>\n  <p data-marble-id=\"p1\">Kept offline</p>\n</body>\n</html>\n"

    func testAppliesABatchAsTheHostDoes() throws {
        let engine = try MacEngine()
        XCTAssertFalse(engine.version.isEmpty)
        let ops = #"[{"type":"setText","id":"p1","text":"Kept on the Air & read on a plane"},{"type":"insert","parentId":"u1","beforeId":null,"html":"<li data-marble-id=\"l2\">Eggs</li>"}]"#
        let out = try engine.apply(source, ops: ops, client: "mac", batch: "b1")
        XCTAssertEqual(
            out,
            "<!doctype html>\n<html>\n<body data-marble-id=\"b1\">\n  <ul data-marble-id=\"u1\">\n    <li data-marble-id=\"l1\">Milk</li>\n    <li data-marble-id=\"l2\">Eggs</li>\n  </ul>\n  <p data-marble-id=\"p1\">Kept on the Air &amp; read on a plane</p>\n</body>\n</html>\n"
        )
    }

    func testRefusesAnOpOnAMissingElementAndKeepsTheCopy() throws {
        let engine = try MacEngine()
        XCTAssertThrowsError(try engine.apply(source, ops: #"[{"type":"setText","id":"nope","text":"x"}]"#, client: "mac", batch: "b2")) { error in
            XCTAssertTrue((error as? MacEngine.Failure)?.errorDescription?.contains("nope") == true, "\(error)")
        }
    }
}

import XCTest
@testable import Marble

@MainActor
final class MarbleTests: XCTestCase {
    func testTreeDecodes() throws {
        let json = """
        {"v":1,"title":"Groceries","path":"Home/Groceries","tokens":{"paper":"#fafaf7","ink":"#111","accent":"#738698","font":"sans","dark":false},
         "nodes":[{"k":"choose","key":"m:a","opts":[{"key":"m:b","t":"All","on":true},{"key":"m:c","t":"Left","on":false}],"look":true},
                  {"k":"section","key":"m:s","t":"Produce","level":2,"c":[{"k":"list","key":"m:l","items":[{"key":"m:i","t":"Lemons","edit":"m:n","raw":"Lemons","check":{"k":"check","key":"m:x","on":true}}]}]},
                  {"k":"cards","key":"m:k","layout":"list","items":[{"key":"m:d","title":"Pizza steel","sub":"Upper rack","value":"$139","chips":["Gear"]}]},
                  {"k":"slider","key":"m:r","num":3,"min":0,"max":10,"step":1},
                  {"k":"island","key":"m:z","iw":300,"ih":200}]}
        """
        let tree = try JSONDecoder().decode(PageTree.self, from: Data(json.utf8))
        XCTAssertEqual(tree.title, "Groceries")
        XCTAssertEqual(tree.nodes.count, 5)
        XCTAssertEqual(tree.nodes[1].c?.first?.items?.first?.check?.on, true)
        XCTAssertEqual(tree.nodes[2].items?.first?.value, "$139")
        XCTAssertEqual(tree.nodes[3].num, 3)
        XCTAssertEqual(DocTheme(tree.tokens).serif, false)
    }

    func testAddresses() {
        XCTAssertEqual(DriveSession.origin(from: "pc-bryan.marbledrive.app")?.absoluteString, "https://pc-bryan.marbledrive.app")
        XCTAssertEqual(DriveSession.origin(from: "192.168.1.20:4401")?.absoluteString, "http://192.168.1.20:4401")
        XCTAssertEqual(DriveSession.origin(from: "https://x.marbledrive.app/a/Agents")?.absoluteString, "https://x.marbledrive.app")
        XCTAssertNil(DriveSession.origin(from: "  "))
    }

    func testMarkdownKeepsWords() {
        XCTAssertEqual("**Bold** and *soft* and `code`".marblePlain, "Bold and soft and code")
        XCTAssertEqual("a\\*b".marblePlain, "a*b")
    }

    func testDrivePathEncoding() {
        XCTAssertEqual("Notes and Sketches/Drive & Sharing".drivePathEncoded, "Notes%20and%20Sketches/Drive%20&%20Sharing")
    }

    func testConversationState() {
        let c = Conversation(id: "1", title: nil, target: "Home/Groceries", status: "running", running: true, activity: nil, asking: false, needsReview: false, updatedAt: nil)
        XCTAssertEqual(c.state, .working)
        XCTAssertEqual(c.targetName, "Groceries")
    }
}

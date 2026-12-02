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

    func testDayDecodes() throws {
        let json = """
        {"day":{"path":"Days/today","date":"2026-12-03","title":"Two drafts before lunch","dateLine":"Thursday 3 December","edition":"No. 82",
          "ear":"Sun, 70° by noon","focus":[{"id":"r1","key":"k","title":"Send the update","why":"It has news.","source":"Notion","done":false},
                                            {"id":"r2","title":"Call the clinic","done":true}],
          "todos":[{"id":"r3","title":"Book the flight","done":false}],
          "hours":[{"day":"Today","items":[{"time":"1pm","what":"Defense"}]}],
          "push":{"title":"The update","body":"Week 10."},"rest":["3 to-dos"],
          "palette":{"name":"Moss","light":{"bg":"#f4f3e7","ink":"#31332a","accent":"#657439"},"dark":{"bg":"#181913","accent":"#93a25e"}},
          "brief":{"v":1,"weather":{"city":"Home","now":64,"sky":"clear","hi":70,"lo":52,"days":[{"date":"2026-12-04","hi":72,"lo":55,"sky":"partly"}]},
                   "front":[{"kicker":"Today","head":"A head","dek":null,"url":null}],"later":"ignored"},
          "modified":null},
         "path":"Days/today","at":"06:30","zone":"America/Los_Angeles","writing":false}
        """
        var answer = try JSONDecoder().decode(DayAnswer.self, from: Data(json.utf8))
        let day = try XCTUnwrap(answer.day)
        XCTAssertEqual(day.title, "Two drafts before lunch")
        XCTAssertEqual(day.focus.map(\.id), ["r1", "r2"])
        XCTAssertEqual(day.focus[1].done, true)
        XCTAssertEqual(day.hours("Today").first?.what, "Defense")
        XCTAssertTrue(day.hours("Tomorrow").isEmpty)
        XCTAssertEqual(day.brief?.weather?.now, 64)
        XCTAssertEqual(day.brief?.front?.first?.head, "A head")
        XCTAssertEqual(answer.atSpoken, "6:30am")
        answer.day?.setDone("r3", true)
        XCTAssertEqual(answer.day?.todos.first?.done, true)
        _ = DayLook(day.palette)

        let empty = try JSONDecoder().decode(DayAnswer.self, from: Data(#"{"day":null,"path":null}"#.utf8))
        XCTAssertNil(empty.day)
        XCTAssertNil(empty.atSpoken)
        XCTAssertFalse(empty.writing)
    }

    func testNoticesDecodeAndRoute() throws {
        let json = #"{"notices":[{"id":"6f1c","at":1796245053426,"kind":"ask","title":"Board needs you","body":"Which layout?","route":{"conversation":"c1"},"thread":"chat:c1"}],"pushing":true}"#
        let list = try JSONDecoder().decode(NoticeList.self, from: Data(json.utf8))
        XCTAssertTrue(list.pushing)
        XCTAssertEqual(list.notices.first?.route?.conversation, "c1")

        let pushed: [AnyHashable: Any] = ["aps": ["alert": ["title": "x"]], "notice": ["id": "a", "kind": "today", "route": ["today": true, "path": "Days/today"]]]
        XCTAssertEqual(NoticeRoute(userInfo: pushed), NoticeRoute(path: "Days/today", today: true))
        let posted = NoticeRoute(conversation: "c9").userInfo
        XCTAssertEqual(NoticeRoute(userInfo: posted), NoticeRoute(conversation: "c9"))
        XCTAssertNil(NoticeRoute(userInfo: ["route": [String: Any]()]))
    }

    func testColoursMix() {
        let mixed = UIColor.black.mixed(into: .white, 0.25)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        mixed.getRed(&r, green: &g, blue: &b, alpha: &a)
        XCTAssertEqual(r, 0.75, accuracy: 0.01)
    }
}

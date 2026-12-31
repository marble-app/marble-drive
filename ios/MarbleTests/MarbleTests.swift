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
        XCTAssertEqual(DocTheme(tree.tokens).dark, false)
        XCTAssertNil(tree.opens)
    }

    /// A page made to be played asks to open as itself.
    func testPageOpensAsItself() throws {
        let json = #"{"v":1,"title":"Lamp Puzzle","tokens":{},"opens":"page","nodes":[]}"#
        XCTAssertEqual(try JSONDecoder().decode(PageTree.self, from: Data(json.utf8)).opens, "page")
    }

    func testAddresses() {
        XCTAssertEqual(DriveSession.origin(from: "pc-dora.marbledrive.app")?.absoluteString, "https://pc-dora.marbledrive.app")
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

    // MARK: writing surfaces

    private func surface() throws -> PageNode {
        let json = """
        {"k":"flow","key":"m:note","parts":[
          {"b":"m:t","i":0,"raw":"Tide pools","h":2},
          {"key":"m:stamp","embed":[{"k":"text","key":"m:s1","t":"Created today","small":true}]},
          {"b":"m:p","i":1,"raw":"The north shelf","sp":[{"s":4,"e":9,"m":"b"}]},
          {"b":"m:l","i":2,"raw":"Sea stars","list":"bullet","in":1},
          {"b":"m:c","i":3,"raw":"Barnacles","list":"check","done":true},
          {"b":"m:n","i":4,"raw":"Tide table","list":"number","n":2}]}
        """
        return try JSONDecoder().decode(PageNode.self, from: Data(json.utf8))
    }

    private let look = FlowText.Look(ink: .black, muted: .gray, accent: .blue, line: .lightGray)

    func testSurfaceDecodesAndSplitsAroundIslands() throws {
        let node = try surface()
        XCTAssertEqual(node.parts?.count, 6)
        XCTAssertEqual(node.parts?[3].indent, 1)
        XCTAssertEqual(node.parts?[2].sp?.first?.m, "b")
        let runs = FlowBlock.runs(node.parts ?? [])
        XCTAssertEqual(runs.count, 3)
        if case .lines(let n, let lines) = runs[2] {
            XCTAssertEqual(n, 1)
            XCTAssertEqual(lines.map(\.b), ["m:p", "m:l", "m:c", "m:n"])
        } else {
            XCTFail("the lines after the stamp are one run")
        }
    }

    func testLinesAndMarkers() throws {
        let parts = Array(try surface().parts!.dropFirst(2))
        let (string, layout) = FlowText.build(parts, base: 1, look: look)
        // "The north shelf\n•\tSea stars\n￼\tBarnacles\n2.\tTide table"
        XCTAssertEqual(string.string, "The north shelf\n\u{25E6}\tSea stars\n\u{FFFC}\tBarnacles\n2.\tTide table")
        XCTAssertEqual(layout.lines.map(\.marker), [0, 2, 2, 3])
        XCTAssertEqual(layout.lines.map(\.index), [1, 2, 3, 4])
        XCTAssertEqual(layout.lines[1].textStart, 18)
        // After "Sea" in the bullet: line m:l, offset 3.
        XCTAssertEqual(layout.ref(at: 21), FlowRef(key: "m:l", index: 2, offset: 3))
        // On the bullet itself: the start of its words, flagged.
        XCTAssertEqual(layout.locate(16), LineMap.Spot(line: 1, offset: 0, inMarker: true))
        // The end of the first line, before the return.
        XCTAssertEqual(layout.ref(at: 15), FlowRef(key: "m:p", index: 1, offset: 15))
        XCTAssertEqual(layout.offset(of: FlowRef(key: "m:c", index: 3, offset: 4)), 34)
        // Bold covers "north".
        let font = string.attribute(.font, at: 5, effectiveRange: nil) as? UIFont
        XCTAssertTrue(font?.fontDescriptor.symbolicTraits.contains(.traitBold) == true)
    }

    func testLinesFollowLocalEdits() throws {
        let parts = Array(try surface().parts!.dropFirst(2))
        var (_, layout) = FlowText.build(parts, base: 1, look: look)
        // A return after "The": the line splits; the new line has no key yet.
        layout.apply(NSRange(location: 3, length: 0), "\n")
        XCTAssertEqual(layout.lines.count, 5)
        XCTAssertEqual(layout.lines[0].length, 3)
        XCTAssertNil(layout.lines[1].key)
        XCTAssertEqual(layout.lines[1].length, 12)
        XCTAssertEqual(layout.lines[2].key, "m:l")
        XCTAssertEqual(layout.lines[2].index, 3)
        // Joining them again, by deleting the return.
        layout.apply(NSRange(location: 3, length: 1), "")
        XCTAssertEqual(layout.lines.count, 4)
        XCTAssertEqual(layout.lines[0].length, 15)
        XCTAssertEqual(layout.lines[1].start, 16)
        // Typing in the middle of a line moves the lines after it.
        layout.apply(NSRange(location: 4, length: 0), "big ")
        XCTAssertEqual(layout.lines[0].length, 19)
        XCTAssertEqual(layout.lines[1].start, 20)
    }

    func testDifference() {
        let (range, text) = FlowText.difference("a->b", "a→b")
        XCTAssertEqual(range, NSRange(location: 1, length: 2))
        XCTAssertEqual(text, "→")
        let (r2, t2) = FlowText.difference("note", "notes")
        XCTAssertEqual(r2, NSRange(location: 4, length: 0))
        XCTAssertEqual(t2, "s")
    }

    func testFormattingSymbols() {
        XCTAssertEqual(FlowTools.symbol(for: "Bold"), "bold")
        XCTAssertEqual(FlowTools.symbol(for: "Bulleted list"), "list.bullet")
        XCTAssertEqual(FlowTools.symbol(for: "Code block"), "curlybraces")
        XCTAssertEqual(FlowTools.symbol(for: "Code"), "chevron.left.forwardslash.chevron.right")
        XCTAssertNil(FlowTools.symbol(for: "H2"))
    }

    func testConversationState() {
        let c = Conversation(id: "1", title: nil, target: "Home/Groceries", status: "running", running: true, activity: nil, asking: false, needsReview: false, updatedAt: nil)
        XCTAssertEqual(c.state, .working)
        XCTAssertEqual(c.targetName, "Groceries")
    }

    func testDayDecodes() throws {
        let json = """
        {"day":{"path":"Days/today","date":"2026-12-03","title":"Two drafts before lunch","dateLine":"Thursday 3 December","edition":"No. 12",
          "ear":"Sun, 70° by noon","focus":[{"id":"r1","key":"k","title":"Send the update","why":"It has news.","source":"Notion","done":false},
                                            {"id":"r2","title":"Call the nursery","done":true}],
          "todos":[{"id":"r3","title":"Book the hall","done":false}],
          "hours":[{"day":"Today","items":[{"time":"1pm","what":"Rehearsal"}]}],
          "push":{"title":"The update","body":"Ten beds."},"rest":["3 to-dos"],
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
        XCTAssertEqual(day.hours("Today").first?.what, "Rehearsal")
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

    func testPermissionNoticeCarriesItsAsk() throws {
        let json = #"{"id":"n1","at":1,"kind":"ask","title":"Allow Bash?","subtitle":"Board","body":"npm test","route":{"conversation":"c1"},"category":"permission","ask":{"conversation":"c1","turn":"t1","requestId":"q2"},"retractedAt":5}"#
        let notice = try JSONDecoder().decode(Notice.self, from: Data(json.utf8))
        XCTAssertEqual(notice.category, "permission")
        XCTAssertEqual(notice.ask, NoticeAsk(conversation: "c1", turn: "t1", requestId: "q2"))
        XCTAssertTrue(notice.retracted)

        let pushed: [AnyHashable: Any] = ["aps": ["category": "permission"], "notice": ["id": "n1", "ask": ["conversation": "c1", "turn": "t1", "requestId": "q2"]]]
        XCTAssertEqual(NoticeAsk(userInfo: pushed)?.requestId, "q2")
        let posted: [AnyHashable: Any] = ["route": ["conversation": "c1"], "ask": NoticeAsk(conversation: "c1", turn: "t1", requestId: "q3").userInfo]
        XCTAssertEqual(NoticeAsk(userInfo: posted)?.turn, "t1")
        XCTAssertNil(NoticeAsk(userInfo: ["route": ["conversation": "c1"]]))
    }

    func testColoursMix() {
        let mixed = UIColor.black.mixed(into: .white, 0.25)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        mixed.getRed(&r, green: &g, blue: &b, alpha: &a)
        XCTAssertEqual(r, 0.75, accuracy: 0.01)
    }
}

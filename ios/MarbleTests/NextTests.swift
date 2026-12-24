import SwiftUI
import XCTest
@testable import Marble

final class DriveColourTests: XCTestCase {
    func testTintsParseFromTheDrivePage() {
        let page = """
        <ul class="folder-tints" id="folder-tints" data-marble-id="foldtints" hidden>
        <li data-path="Acme" data-tint="#D067BD" data-marble-id="a"></li>
        <li data-marble-id="b" data-tint="#2f6f5b" data-path="Research"></li>
        <li data-path="Bryan&#39;s Days" data-tint="#d2991e"></li>
        <li data-path="Admin" data-tint="#12273b"></li>
        <li data-path="Admin" data-tint="#06223c"></li>
        <li data-path="Broken" data-tint="red"></li>
        </ul><ul><li data-path="Elsewhere" data-tint="#000000"></li></ul>
        """
        let tints = DriveTints.parse(page) ?? [:]
        XCTAssertEqual(tints["Acme"], "#d067bd")
        XCTAssertEqual(tints["Research"], "#2f6f5b")
        XCTAssertEqual(tints["Bryan's Days"], "#d2991e")
        XCTAssertEqual(tints["Admin"], "#12273b", "the first row for a path is the one the page uses")
        XCTAssertNil(tints["Broken"])
        XCTAssertNil(tints["Elsewhere"], "only the folder-tints list is read")
        XCTAssertNil(DriveTints.parse("<p>no list</p>"), "not a Marble page: no answer, not no tints")
    }

    @MainActor
    func testLongestTintWins() {
        let tints = DriveTints()
        tints.update(["Research": "#2f6f5b", "Research/Field": "#7c5ca3", "Acme": "#d067bd"])
        XCTAssertEqual(tints.tint(for: "Research/Field/Notes"), "#7c5ca3")
        XCTAssertEqual(tints.tint(for: "Research/Other"), "#2f6f5b")
        XCTAssertEqual(tints.tint(for: "Acme"), "#d067bd")
        XCTAssertNil(tints.tint(for: "Acmex/Page"), "a path is under a folder only past its slash")
        XCTAssertNil(tints.tint(for: "Fun"))
    }

    func testDarkLiftKeepsHueAndRaisesLightness() {
        let navy = UIColor(hex: 0x12273B)
        let lifted = navy.oklabLifted(to: 0.62)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        lifted.getRed(&r, green: &g, blue: &b, alpha: &a)
        XCTAssertGreaterThan(b, r, "still blue")
        XCTAssertGreaterThan(lifted.luminance, navy.luminance + 0.15)
        let light = UIColor(hex: 0x9DC0DC)
        XCTAssertEqual(light.oklabLifted(to: 0.62).cssHex, "#9dc0dc", "a light colour is left alone")
    }
}

final class ConversationTests: XCTestCase {
    private func event(_ type: String, _ seq: Int, turn: String? = "c-t1", _ fields: [String: JSONValue] = [:]) -> TranscriptEvent {
        TranscriptEvent(type: type, turn: turn, seq: seq, fields: fields)
    }

    func testATurnFoldsItsWorkAndEndsOnItsAnswer() {
        let events = [
            event("user", 1, ["text": .string("Tidy it")]),
            event("turn.started", 2, ["t": .number(1_000_000)]),
            event("text", 3, ["text": .string("Reading first.")]),
            event("tool.call", 4, ["name": .string("read_document"), "input": .object(["path": .string("Home/List")])]),
            event("progress.drawn", 5, ["html": .string("<b>3 moved</b>")]),
            event("ops.applied", 6, ["path": .string("Home/List"), "count": .number(3)]),
            event("text", 7, ["text": .string("Done: three moved.")]),
            event("turn.completed", 8, ["t": .number(1_065_000)]),
        ]
        let turns = TurnBlock.read(events, streaming: [:])
        XCTAssertEqual(turns.count, 1)
        let turn = turns[0]
        XCTAssertEqual(turn.prompt?.text, "Tidy it")
        XCTAssertEqual(turn.final?.text, "Done: three moved.")
        XCTAssertEqual(turn.work(steps: false).map(\.text), ["Reading first."])
        XCTAssertEqual(turn.work(steps: true).count, 2)
        XCTAssertEqual(turn.drawing, "<b>3 moved</b>")
        XCTAssertEqual(turn.changed, ["Home/List"])
        XCTAssertEqual(turn.spoken, 1)
        XCTAssertEqual(turn.endedAt!.timeIntervalSince(turn.startedAt!), 65, accuracy: 0.01)
    }

    func testARunningTurnHasNoAnswerYet() {
        let events = [
            event("user", 1, ["text": .string("Go")]),
            event("turn.started", 2),
            event("text", 3, ["text": .string("Working on it.")]),
        ]
        let turn = TurnBlock.read(events, streaming: ["c-t1": "More words"])[0]
        XCTAssertNil(turn.final)
        XCTAssertEqual(turn.work(steps: false).count, 1)
        XCTAssertEqual(turn.streaming, "More words")
    }

    func testAMessageWrittenHereIsATurnOfItsOwn() {
        let events = [event("user", 1, ["text": .string("First")]), event("turn.completed", 2), event("user", 0, turn: nil, ["text": .string("Second")])]
        let turns = TurnBlock.read(events, streaming: [:])
        XCTAssertEqual(turns.map { $0.prompt?.text }, ["First", "Second"])
    }

    func testPicturesAndPastedTextAreSplitFromTheWords() {
        let image = UploadedImage(file: "abc.jpg", path: "/d/.marble/agents/uploads/abc.jpg", url: "/agent/uploads/abc.jpg", name: "Photo \"1\".jpg", bytes: 12)
        let raw = image.block(index: 1) + "\n\n<pasted-text index=\"2\" lines=\"1\" chars=\"3\">\nabc\n</pasted-text>\n\nWhat is this?"
        let message = SentMessage.parse(raw)
        XCTAssertEqual(message.text, "What is this?")
        XCTAssertEqual(message.images, ["/agent/uploads/abc.jpg"])
        XCTAssertEqual(message.pasted, 1)
        XCTAssertTrue(image.block(index: 1).contains("name=\"Photo &quot;1&quot;.jpg\""))
    }

    func testACardReadsItsTurn() {
        let events = [
            event("user", 1, ["text": .string("Fix the console")]),
            event("tool.call", 2, ["name": .string("Edit"), "input": .object(["file_path": .string("/home/me/Drive/Acme/Orchard/Console.mrbl")])]),
            event("progress.drawn", 3, ["html": .string("<p>2 of 3</p>")]),
            event("text", 4, ["text": .string("Fixed.")]),
            event("turn.completed", 5),
        ]
        let glance = CardGlance.of(events, target: "Chat", root: "/home/me/Drive")
        XCTAssertEqual(glance.place, "Acme/Orchard/Console")
        XCTAssertEqual(glance.drawing, "<p>2 of 3</p>")
        XCTAssertEqual(glance.said, "Fixed.")
        XCTAssertEqual(glance.ended, "completed")
        XCTAssertEqual(CardGlance.of([], target: "Home/List", root: nil).place, "Home/List")
    }

    func testEffortNamesAndElapsed() {
        XCTAssertEqual(AgentSetup.effortName("xhigh"), "Extra high")
        XCTAssertEqual(Elapsed.short(42), "42s")
        XCTAssertEqual(Elapsed.short(185), "3m 05s")
        XCTAssertEqual(Elapsed.short(4320), "1h 12m")
    }

    func testProvidersDecodeEffortsEitherWay() throws {
        let json = """
        [{"id":"claude-subscription","label":"Claude","default":true,"defaultModel":"opus","models":[{"id":"opus","label":"Opus 5.6"}],"efforts":["low","high"]},
         {"id":"cursor","models":[{"id":"auto"}],"efforts":[{"id":"high","label":"High"}]}]
        """
        let list = try JSONDecoder().decode([AgentProvider].self, from: Data(json.utf8))
        XCTAssertEqual(list[0].efforts, ["low", "high"])
        XCTAssertEqual(list[1].efforts, ["high"])
        XCTAssertEqual(list[1].models.first?.label, "auto")
        var setup = AgentSetup()
        setup.providers = list
        XCTAssertEqual(setup.defaultProvider?.id, "claude-subscription")
        XCTAssertEqual(setup.startingEffort(setup.defaultProvider), "high")
        XCTAssertEqual(setup.modelName("opus", provider: setup.defaultProvider), "Opus 5.6")
    }
}

final class NotesAndStoryTests: XCTestCase {
    func testANotesAppDecodes() throws {
        let json = """
        {"title":"Notebook","tokens":{},"nodes":[{"k":"notes","key":"m:n","t":"Notebook","add":"m:new","cur":"m:a",
          "notes":[{"key":"m:a","t":"First","s":"more words","x":"First more words","on":true},{"key":"m:b","t":"","s":""}],
          "flow":{"k":"flow","key":"m:a","parts":[{"b":"m:p","i":0,"raw":"First","h":1}]},
          "tools":{"k":"tools","key":"n1","c":[{"k":"button","key":"n2","t":"B","name":"Bold"}]}}]}
        """
        let tree = try JSONDecoder().decode(PageTree.self, from: Data(json.utf8))
        let node = try XCTUnwrap(tree.nodes.first)
        XCTAssertEqual(node.k, "notes")
        XCTAssertEqual(node.notes?.count, 2)
        XCTAssertEqual(node.notes?[1].title, "New note")
        XCTAssertEqual(node.flow?.parts?.first?.raw, "First")
        XCTAssertEqual(node.tools?.c?.first?.name, "Bold")
        XCTAssertEqual(node.cur, "m:a")
    }

    func testTheStoryPacksIntoScreens() throws {
        let json = """
        {"date":"2026-12-03","read":"story","title":"A day","sections":[
          {"comp":"focus","key":"m:f","mode":"items","pack":3,"label":"Today","units":[
            {"kind":"row","key":"m:r1","group":"focus","title":"One","chars":30},
            {"kind":"row","key":"m:r2","group":"focus","title":"Two","chars":30},
            {"kind":"row","key":"m:r3","group":"focus","title":"Long","chars":600},
            {"kind":"row","key":"m:r4","group":"focus","title":"Four","chars":30}]},
          {"comp":"push","key":"m:p","mode":"unit","label":"Push","units":[{"kind":"whole","key":"m:pw","comp":"push","html":"<p>x</p>","push":{"title":"Draft","body":"Words"}}]},
          {"comp":"news","key":"m:n","mode":"items","pack":3,"label":"News","units":[
            {"kind":"news","key":"m:a","group":"news:0","label":"World","title":"A","chars":50},
            {"kind":"news","key":"m:b","group":"news:1","label":"Work","title":"B","chars":50},
            {"kind":"paper","key":"m:c","group":"news:1","title":"C","own":true,"chars":50}]}
        ],"styleSig":"1:x","style":"body{}"}
        """
        let story = try JSONDecoder().decode(DayStoryTree.self, from: Data(json.utf8))
        XCTAssertEqual(story.style, "body{}")
        let screens = StoryScreen.pack(story.sections)
        XCTAssertEqual(screens.first?.kind, .cover)
        XCTAssertEqual(screens.last?.kind, .end)
        let middle = screens.dropFirst().dropLast().map { $0.units.map(\.key) }
        XCTAssertEqual(middle, [["m:r1", "m:r2"], ["m:r3"], ["m:r4"], ["m:pw"], ["m:a"], ["m:b"], ["m:c"]])
        XCTAssertEqual(screens[5].label, "World", "a news screen is named for its section of the news")
    }

    func testTheSummaryMakesAStoryBeforeThePageOpens() {
        let day = Day(path: "Days/today", date: "2026-12-03", title: "A day", focus: [DayRow(id: "f1", title: "Do it")], todos: [DayRow(id: "t1", title: "Later")], push: DayPush(title: "Draft", body: "Words"))
        let sections = StoryScreen.sections(from: day)
        XCTAssertEqual(sections.map(\.comp), ["focus", "push", "todos"])
        XCTAssertEqual(sections[0].units.first?.rowId, "f1")
        XCTAssertFalse(sections[0].units[0].live)
        XCTAssertTrue(StoryUnit(kind: "row", key: "m:x").live)
    }

    func testADateFieldReadsAndWritesThePagesOwnFormat() {
        let date = DateField.parse("2026-12-05", .date)
        XCTAssertNotNil(date)
        XCTAssertEqual(date.map { DateField.format($0, .date) }, "2026-12-05")
        let time = DateField.parse("09:30", .time)
        XCTAssertEqual(time.map { DateField.format($0, .time) }, "09:30")
        XCTAssertEqual(DateField.parse("09:30:15", .time).map { DateField.format($0, .time) }, "09:30", "seconds are read and not written back")
        XCTAssertEqual(DateField.parse("2026-12-05T18:45", .both).map { DateField.format($0, .both) }, "2026-12-05T18:45")
        XCTAssertNil(DateField.parse("", .date))
        XCTAssertNil(DateField.Kind("number"))
        XCTAssertEqual(DateField.Kind("datetime-local"), .both)
    }

    func testAFormDecodes() throws {
        let json = """
        {"v":1,"title":"Bike hire","tokens":{},"nodes":[{"k":"group","key":"m:a:form","form":true,"c":[
          {"k":"field","key":"m:a","t":"Pick up","note":"The shop opens at nine","req":true,"type":"time","val":"09:30"},
          {"k":"field","key":"m:b","t":"Distance","unit":"km","type":"number","val":"24"}]}]}
        """
        let tree = try JSONDecoder().decode(PageTree.self, from: Data(json.utf8))
        let form = try XCTUnwrap(tree.nodes.first)
        XCTAssertEqual(form.form, true)
        XCTAssertEqual(form.c?.first?.note, "The shop opens at nine")
        XCTAssertEqual(form.c?.first?.req, true)
        XCTAssertEqual(form.c?.last?.unit, "km")
    }
}

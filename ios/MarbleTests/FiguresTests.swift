import XCTest
@testable import Marble

/// Figures: what native.js reads by geometry (Gantt charts, calendars,
/// heatmaps, meters, 2×2 maps) crosses the bridge and decodes. The tree
/// below is the translator's own output for the Launch Plan, Studio Week and
/// Garden Log fixtures, trimmed.
@MainActor
final class FiguresTests: XCTestCase {
    private func tree() throws -> PageTree {
        let json = #"""
{"v":1,"title":"Figures","path":"Plans/Figures","tokens":{"paper":"#fbfaf7","ink":"#1d1c1a","accent":"#b0476e","font":"sans","dark":false},"nodes":[{"k":"lanes","key":"m:lp-in","axis":"x","len":896,"lanes":[{"key":"n3","t":"Week 1","s":"1 of 2","acts":[{"key":"n1","t":"Add a task to Week 1"}],"marks":[{"key":"n2","k":"band","a":0,"b":0.25,"c":"#b0476e12"}],"g":true},{"key":"n8","id":"t1","t":"Write the brief","check":{"key":"n4","on":true},"acts":[{"key":"n5","t":"Add a subtask to Write the brief","hid":true},{"key":"n6","t":"Delete this task","hid":true}],"depth":0,"marks":[{"key":"n7","k":"bar","a":0,"b":0.1094,"c":"#f3efe8","tip":"Write the brief, Mar 1 – Mar 3 · 3 days.","press":true,"move":true,"ends":true}],"done":true},{"key":"n13","id":"t2","t":"Book the venue","check":{"key":"n9","on":false},"acts":[{"key":"n10","t":"Add a subtask to Book the venue","hid":true},{"key":"n11","t":"Delete this task","hid":true}],"depth":0,"marks":[{"key":"n12","k":"bar","a":0.0714,"b":0.1808,"c":"#eed7df","tip":"Book the venue, Mar 3 – Mar 5 · 3 days.","press":true,"move":true,"ends":true}]},{"key":"n16","t":"Week 2","s":"0 of 3","acts":[{"key":"n14","t":"Add a task to Week 2"}],"marks":[{"key":"n15","k":"band","a":0.25,"b":0.5,"c":"#b0476e12"}],"g":true}],"back":[{"k":"band","a":0.9286,"b":1,"c":"#f3efe8b3"},{"k":"rule","a":0.375,"b":0.3761,"c":"#b0476e","now":true},{"k":"rule","a":0.9107,"b":0.9118,"c":"#b4442e","dash":true,"t":"Opening day"}],"ht":"Task","ticks":[{"a":0,"b":0.2567,"t":"Week 1","s":"Mar 1","lv":0},{"a":0,"b":0.0357,"t":"M","lv":1},{"a":0.0357,"b":0.0714,"t":"T","lv":1},{"a":0.0714,"b":0.1071,"t":"W","lv":1}],"snap":0.0357,"now":0.375,"view":{"a":0.0458,"b":0.4487}},{"k":"lanes","key":"m:sw-week","axis":"y","len":600,"lanes":[{"key":"m:sw-mon","id":"sw-mon","t":"Mon 8","marks":[{"key":"m:sw-e1","k":"bar","a":0.1,"b":0.3,"c":"#dce5ee","t":"Wheel throwing 9 – 11","tip":"Wheel throwing, 9 – 11 AM"},{"key":"m:sw-e2","k":"bar","a":0.5,"b":0.8,"c":"#dfe9de","t":"Open studio 1 – 4","tip":"Open studio, 1 – 4 PM"}]},{"key":"m:sw-tue","id":"sw-tue","t":"Tue 9","marks":[{"key":"m:sw-e3","k":"bar","a":0.15,"b":0.25,"c":"#f2e5d1","t":"Glaze order call","tip":"Glaze order call, 9:30 – 10:30 AM"},{"key":"m:sw-e4","k":"bar","a":0.6,"b":0.8,"c":"#dce5ee","t":"Hand building 2 – 4","tip":"Hand building, 2 – 4 PM"}]},{"key":"m:sw-wed","id":"sw-wed","t":"Wed 10","marks":[{"key":"m:sw-e5","k":"bar","a":0.1,"b":0.3,"c":"#dce5ee","t":"Wheel throwing 9 – 11","tip":"Wheel throwing, 9 – 11 AM"},{"key":"m:sw-e6","k":"bar","a":0.4,"b":0.8,"c":"#dfe9de","t":"Kiln firing 12 – 4","tip":"Kiln load and firing, 12 – 4 PM"}],"rules":[{"key":"m:sw-now","k":"rule","a":0.3333,"b":0.3367,"now":true,"c":"#d4493a"}],"now":0.3333},{"key":"m:sw-thu","id":"sw-thu","t":"Thu 11","marks":[{"key":"m:sw-e7","k":"bar","a":0.25,"b":0.35,"c":"#f2e5d1","t":"Members meeting","tip":"Members meeting, 10:30 – 11:30 AM"},{"key":"m:sw-e8","k":"bar","a":0.7,"b":0.9,"c":"#dce5ee","t":"Glazing basics 3 – 5","tip":"Glazing basics, 3 – 5 PM"}]}],"ticks":[{"a":0,"b":0.025,"t":"8 AM","lv":0},{"a":0.2,"b":0.225,"t":"10 AM","lv":0},{"a":0.4,"b":0.425,"t":"12 PM","lv":0},{"a":0.6,"b":0.625,"t":"2 PM","lv":0}],"snap":0.025},{"k":"matrix","key":"m:gl-heat","cell":18,"grid":[{"cells":[{"i":0,"key":"n1","c":"#e9eee6","tip":"Mar 1 · not watered"},{"i":1,"key":"n2","c":"#e9eee6","tip":"Mar 8 · not watered"},{"i":2,"key":"n3","c":"#e9eee6","tip":"Mar 15 · not watered"},{"i":3,"key":"n4","c":"#c4dcc0","tip":"Mar 22 · 1 can"},{"i":4,"key":"n5","c":"#c4dcc0","tip":"Mar 29 · 1 can"},{"i":5,"key":"n6","c":"#c4dcc0","tip":"Apr 5 · 1 can"},{"i":6,"key":"n7","c":"#8fbf8a","tip":"Apr 12 · 2 cans"},{"i":7,"key":"n8","c":"#8fbf8a","tip":"Apr 19 · 2 cans"},{"i":8,"key":"n9","c":"#8fbf8a","tip":"Apr 26 · 2 cans"},{"i":9,"key":"n10","c":"#4f8f55","tip":"May 3 · 3 cans"},{"i":10,"key":"n11","c":"#4f8f55","tip":"May 10 · 3 cans"},{"i":11,"key":"n12","c":"#4f8f55","tip":"May 17 · 3 cans"}],"t":"Mon"},{"cells":[{"i":0,"key":"n13","c":"#4f8f55","tip":"Mar 2 · 3 cans"},{"i":1,"key":"n14","c":"#4f8f55","tip":"Mar 9 · 3 cans"},{"i":2,"key":"n15","c":"#4f8f55","tip":"Mar 16 · 3 cans"},{"i":3,"key":"n16","c":"#e9eee6","tip":"Mar 23 · not watered"},{"i":4,"key":"n17","c":"#e9eee6","tip":"Mar 30 · not watered"},{"i":5,"key":"n18","c":"#e9eee6","tip":"Apr 6 · not watered"},{"i":6,"key":"n19","c":"#c4dcc0","tip":"Apr 13 · 1 can"},{"i":7,"key":"n20","c":"#c4dcc0","tip":"Apr 20 · 1 can"},{"i":8,"key":"n21","c":"#c4dcc0","tip":"Apr 27 · 1 can"},{"i":9,"key":"n22","c":"#8fbf8a","tip":"May 4 · 2 cans"},{"i":10,"key":"n23","c":"#8fbf8a","tip":"May 11 · 2 cans"},{"i":11,"key":"n24","c":"#8fbf8a","tip":"May 18 · 2 cans"}],"t":"Tue"}],"cols":["Mar","","","","Apr","","","","","May","",""],"n":12},{"k":"meter","key":"m:gl-b1","v":0.7199,"tint":"#4f7a5b","track":"#e9eee6","t":"Bed one","val":"72%"},{"k":"meter","key":"m:gl-b2","v":0.4,"tint":"#4f7a5b","track":"#e9eee6","t":"Bed two","val":"40%"},{"k":"meter","key":"m:gl-b3","v":0.9,"tint":"#4f7a5b","track":"#e9eee6","t":"Herb pots","val":"90%"},{"k":"plane","key":"m:gl-map","ar":1.5084,"marks":[{"key":"m:gl-p1","x":0.78,"y":0.3,"w":0.2043,"h":0.0899,"c":"#dfe7e1","t":"Tomatoes","tip":"Tomatoes: full sun, water daily","round":true},{"key":"m:gl-p2","x":0.62,"y":0.48,"w":0.124,"h":0.0899,"c":"#dfe7e1","t":"Basil","tip":"Basil: sun, keep moist","round":true},{"key":"m:gl-p3","x":0.28,"y":0.36,"w":0.1695,"h":0.0899,"c":"#dfe7e1","t":"Lettuce","tip":"Lettuce: part shade, water often","round":true}],"labels":[{"t":"more sun →","x":0.888,"y":0.9413},{"t":"↑ more water","x":0.1282,"y":0.0587}]}],"truncated":false}
"""#
        return try JSONDecoder().decode(PageTree.self, from: Data(json.utf8))
    }

    func testLanesDecode() throws {
        let nodes = try tree().nodes
        let gantt = try XCTUnwrap(nodes.first { $0.k == "lanes" && $0.axis == "x" })
        XCTAssertEqual(gantt.ht, "Task")
        XCTAssertNotNil(gantt.snap)
        XCTAssertNotNil(gantt.now)
        let rows = try XCTUnwrap(gantt.lanes)
        XCTAssertEqual(rows.first?.g, true)
        XCTAssertEqual(rows.first?.t, "Week 1")
        let task = try XCTUnwrap(rows.first { $0.t == "Book the venue" })
        XCTAssertEqual(task.check?.on, false)
        let bar = try XCTUnwrap(task.marks?.first(where: \.isPlaced))
        XCTAssertEqual(bar.move, true)
        XCTAssertEqual(bar.ends, true)
        XCTAssertGreaterThan(bar.b, bar.a)
        XCTAssertTrue(task.acts?.contains { $0.t == "Delete this task" } ?? false)
        XCTAssertFalse(gantt.ticks?.isEmpty ?? true)
    }

    func testCalendarDecodes() throws {
        let week = try XCTUnwrap(try tree().nodes.first { $0.k == "lanes" && $0.axis == "y" })
        XCTAssertEqual(week.lanes?.count, 4)
        XCTAssertEqual(week.ticks?.first?.t, "8 AM")
        XCTAssertNotNil(week.lanes?.first?.marks?.first?.tip)
    }

    func testMatrixMeterPlaneDecode() throws {
        let nodes = try tree().nodes
        let heat = try XCTUnwrap(nodes.first { $0.k == "matrix" })
        XCTAssertEqual(heat.n, 12)
        XCTAssertEqual(heat.cols?.first, "Mar")
        XCTAssertEqual(heat.grid?.first?.t, "Mon")
        XCTAssertNotNil(heat.grid?.first?.cells.first?.tip)
        let meter = try XCTUnwrap(nodes.first { $0.k == "meter" })
        XCTAssertEqual(meter.t, "Bed one")
        XCTAssertEqual(meter.val, "72%")
        XCTAssertEqual(meter.v ?? 0, 0.72, accuracy: 0.01)
        let plane = try XCTUnwrap(nodes.first { $0.k == "plane" })
        XCTAssertEqual(plane.marks?.first?.t, "Tomatoes")
        XCTAssertEqual(plane.labels?.count, 2)
    }

    func testDetailDropsTheName() {
        XCTAssertEqual(FigureWords.detail("Orchard Figures, Dec 2 – 4 · 3 days.", name: "Orchard Figures"), "Dec 2 – 4 · 3 days")
        XCTAssertEqual(FigureWords.detail("Opening day", name: "Opening day"), nil)
        XCTAssertEqual(FigureWords.detail("Wheel throwing, 9 – 11 AM", name: nil), "Wheel throwing, 9 – 11 AM")
        XCTAssertTrue(FigureWords.destroys("Delete this task"))
        XCTAssertEqual(FigureWords.symbol("Make it a milestone"), "diamond")
    }
}

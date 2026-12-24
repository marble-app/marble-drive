import XCTest
@testable import Marble

final class GameTests: XCTestCase {
    /// What GET /drive/glance/game answers (server/game-watch.js), copied
    /// from the drive's own output: it decodes as the app's types, key for key.
    func testTheDrivesGameDecodes() throws {
        let json = """
        {"follow":"SF","teams":[{"abbr":"ARI","name":"Cardinals"},{"abbr":"ATL","name":"Falcons"}],
         "game":{"attributes":{"league":"nfl","event":"401873095",
           "away":{"id":"25","abbr":"SF","name":"49ers","color":"aa0000","alt":"b3995d"},
           "home":{"id":"19","abbr":"NYG","name":"Giants","color":"003c7f","alt":"c9243f"},
           "follow":"SF","kickoff":1796580000,"tv":"Fox","venue":"MetLife Stadium"},
          "state":{"phase":"in","period":4,"clock":"8:09","detail":"Q4 8:09",
           "away":{"score":26,"to":2,"rec":"10-1"},"home":{"score":22,"to":3,"rec":"7-3-1"},
           "at":1796589000,"red":true,
           "play":{"text":"J.McCarthy pass short left to I.Likely for 7 yards, TOUCHDOWN.","kind":"td","side":"home","yds":7,
                   "who":[{"id":"4361050","n":"I. Likely","t":"19"}],"id":"4018730953761"},"win":0.81},
          "assets":{"logos":{"SF":"https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/sf.png&w=120&h=120"},
                    "people":{"15818":"https://a.espncdn.com/combiner/i?img=/i/headshots/nfl/players/full/15818.png&w=132&h=96&scale=crop"}},
          "live":true},
         "pushing":false}
        """
        let answer = try JSONDecoder().decode(GameAnswer.self, from: Data(json.utf8))
        XCTAssertEqual(answer.follow, "SF")
        XCTAssertEqual(answer.teams.map(\.abbr), ["ARI", "ATL"])
        let game = try XCTUnwrap(answer.game)
        XCTAssertTrue(game.live)
        XCTAssertEqual(game.attributes.away.abbr, "SF")
        XCTAssertEqual(game.attributes.followedSide, "away")
        XCTAssertEqual(game.attributes.side(ofTeam: "19"), "home")
        XCTAssertEqual(game.state.home.score, 22)
        XCTAssertEqual(game.state.play?.kind, "td")
        XCTAssertEqual(game.state.play?.who?.first?.n, "I. Likely")
        XCTAssertEqual(game.state.chance(for: "away"), 81)
        XCTAssertEqual(game.state.chance(for: "home"), 19)
        XCTAssertNil(game.state.ball)
        XCTAssertEqual(game.assets?.people["15818"]?.hasPrefix("https://"), true)
    }

    /// A state with the ball on the field, as the drive pushes it.
    func testAStateWithTheBallDecodes() throws {
        let json = """
        {"phase":"in","period":4,"clock":"11:15","detail":"Q4 11:15","away":{"score":26,"to":2,"rec":"10-1"},
         "home":{"score":16,"to":3,"rec":"7-3-1"},"at":1796589000,"poss":"home","ball":64,"first":61,
         "down":"2nd & 3","drive":71,"spot":"NYG 36","win":0.94}
        """
        let state = try JSONDecoder().decode(GameState.self, from: Data(json.utf8))
        XCTAssertEqual(state.poss, "home")
        XCTAssertEqual(state.ball, 64)
        XCTAssertEqual(state.first, 61)
        XCTAssertEqual(state.drive, 71)
        XCTAssertNil(state.play)
        XCTAssertTrue(state.isLive)
    }

    /// The Giants' navy is lifted until it shows on the night background;
    /// the 49ers' red already does.
    func testDarkTeamColoursAreLifted() {
        func luminance(_ color: UIColor) -> CGFloat {
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            color.getRed(&r, green: &g, blue: &b, alpha: &a)
            return GameColor.luminance(r, g, b)
        }
        let navy = luminance(GameColor.lifted("003c7f"))
        XCTAssertGreaterThanOrEqual(navy, 0.08)
        XCTAssertLessThan(navy, 0.12)
        XCTAssertEqual(luminance(GameColor.lifted("aa0000")), luminance(GameColor.ui("aa0000")), accuracy: 0.001)
    }

    /// A headshot wider than tall is kept as a small square.
    func testPicturesAreKeptSmallAndSquare() throws {
        let wide = UIGraphicsImageRenderer(size: CGSize(width: 132, height: 96)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 132, height: 96))
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("game-test-face.png")
        XCTAssertTrue(GameArt.keep(try XCTUnwrap(wide.pngData()), at: file, side: 96))
        let kept = try XCTUnwrap(UIImage(contentsOfFile: file.path))
        XCTAssertEqual(kept.size.width * kept.scale, 96)
        XCTAssertEqual(kept.size.height * kept.scale, 96)
    }
}

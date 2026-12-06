import OSLog
import SwiftUI

/// The game's Live Activity drawn in the app at its real sizes
/// (`-MarbleScreen game`), for CI's pictures: the Lock Screen at four
/// moments of a game and the Dynamic Island's three shapes. It fetches the
/// logos and faces the way the app does before drawing, and logs each Lock
/// Screen view's height, which Apple caps at 160 points.
struct GameGallery: View {
    /// `-MarbleScreen game:island`: the island first, then one Lock Screen.
    var islandFirst = false
    @State private var ready = false
    private let log = Logger(subsystem: "app.marbledrive.Marble", category: "game")

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if ready && islandFirst {
                    label("Dynamic Island")
                    island
                    label("Lock Screen")
                    lock(Self.moments[1], index: 1)
                } else if ready {
                    label("Lock Screen")
                    ForEach(Array(Self.moments.enumerated()), id: \.offset) { index, state in
                        lock(state, index: index)
                    }
                    label("Dynamic Island")
                    island
                } else {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 200)
                }
            }
            .padding(Space.page)
        }
        .background(Palette.well.ignoresSafeArea())
        .task {
            await Self.fetchArt()
            ready = true
        }
    }

    private func lock(_ state: GameState, index: Int) -> some View {
        GameLockView(attributes: Self.attributes, state: state)
            .frame(width: 360)
            .background(GameColor.night, in: .rect(cornerRadius: 24, style: .continuous))
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
                log.notice("game lock \(index, privacy: .public) height \(Int(height.rounded()), privacy: .public)")
            }
    }

    private var island: some View {
        let a = Self.attributes
        let s = Self.moments[0]
        return VStack(spacing: 14) {
            HStack(spacing: 0) {
                GameIslandSide(attributes: a, state: s, side: "away")
                Spacer()
                GameIslandSide(attributes: a, state: s, side: "home")
            }
            .padding(.horizontal, 12)
            .frame(width: 250, height: 37)
            .background(.black, in: .capsule)
            HStack(spacing: 8) {
                Capsule().fill(.black).frame(width: 120, height: 37)
                GameIslandMinimal(attributes: a, state: s)
                    .frame(width: 26, height: 26)
                    .padding(5.5)
                    .background(.black, in: .circle)
            }
            VStack(spacing: 6) {
                HStack {
                    GameIslandSide(attributes: a, state: s, side: "away", size: 34)
                    Spacer()
                    GameStatus(attributes: a, state: s)
                    Spacer()
                    GameIslandSide(attributes: a, state: s, side: "home", size: 34)
                }
                GameIslandExpandedBottom(attributes: a, state: s)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .frame(width: 370)
            .background(.black, in: .rect(cornerRadius: 44, style: .continuous))
        }
        .environment(\.colorScheme, .dark)
        .frame(maxWidth: .infinity)
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.sectionTitle).foregroundStyle(Palette.ink).padding(.top, Space.s)
    }

    // MARK: a sample game

    static let attributes = GameActivityAttributes(
        league: "nfl",
        event: "sample",
        away: .init(id: "25", abbr: "SF", name: "49ers", color: "aa0000", alt: "b3995d"),
        home: .init(id: "19", abbr: "NYG", name: "Giants", color: "003c7f", alt: "c9243f"),
        follow: "SF",
        kickoff: 1_796_580_000,
        tv: "Fox",
        venue: "MetLife Stadium"
    )

    /// A touchdown, a turnover going the other way, the morning of, the final.
    static let moments: [GameState] = [
        GameState(
            phase: "in", period: 2, clock: "0:08", detail: "Q2 0:08",
            away: .init(score: 19, to: 1, rec: "10-1"), home: .init(score: 16, to: 2, rec: "7-3-1"),
            at: 0, poss: "away", ball: 96, first: nil, drive: 35, down: "1st & Goal", spot: "NYG 4", red: true,
            play: .init(text: "B.Purdy pass short left to G.Kittle for 4 yards, TOUCHDOWN.", kind: "td", side: "away", yds: 4,
                        who: [.init(id: "4361741", n: "B. Purdy", t: "25"), .init(id: "3040151", n: "G. Kittle", t: "25")], id: "1"),
            win: 0.71
        ),
        GameState(
            phase: "in", period: 1, clock: "7:50", detail: "Q1 7:50",
            away: .init(score: 6, to: 3, rec: "10-1"), home: .init(score: 3, to: 1, rec: "7-3-1"),
            at: 0, poss: "home", ball: 68, first: 58, drive: 61, down: "1st & 10", spot: "SF 32", red: nil,
            play: .init(text: "J.McCarthy pass deep left intended for I.Likely INTERCEPTED by D.Greenlaw at SF 30. FUMBLES, RECOVERED by NYG-C.Manhertz at SF 32.", kind: "int", side: "away", yds: nil,
                        who: [.init(id: "3916903", n: "D. Greenlaw", t: "25")], id: "2"),
            win: 0.58
        ),
        GameState(
            phase: "pre", period: 0, clock: "0:00", detail: "Sun 10:00 AM",
            away: .init(score: 0, to: nil, rec: "10-1"), home: .init(score: 0, to: nil, rec: "7-3-1"),
            at: 0, poss: nil, ball: nil, first: nil, drive: nil, down: nil, spot: nil, red: nil, play: nil, win: nil
        ),
        GameState(
            phase: "post", period: 4, clock: "0:00", detail: "Final",
            away: .init(score: 26, to: nil, rec: "11-1"), home: .init(score: 16, to: nil, rec: "7-4-1"),
            at: 0, poss: nil, ball: nil, first: nil, drive: nil, down: nil, spot: nil, red: nil,
            play: .init(text: "49ers win 26–16", kind: "final", side: "away", yds: nil, who: [], id: "final"),
            win: nil
        ),
    ]

    /// What the app fetches when it sees a game coming: the dark logos and
    /// the faces of the people the sample plays name.
    static func fetchArt() async {
        func espn(_ img: String, _ w: Int, _ h: Int, crop: Bool = false) -> URL {
            URL(string: "https://a.espncdn.com/combiner/i?img=\(img)&w=\(w)&h=\(h)\(crop ? "&scale=crop" : "")")!
        }
        var list: [(URL, URL)] = []
        for abbr in ["sf", "nyg"] {
            if let file = GameArt.logoFile("nfl", abbr) { list.append((espn("/i/teamlogos/nfl/500-dark/\(abbr).png", 120, 120), file)) }
        }
        await GameWatch.fetch(list, side: 120)
        var faces: [(URL, URL)] = []
        for id in ["4361741", "3040151", "3916903"] {
            if let file = GameArt.faceFile(id) { faces.append((espn("/i/headshots/nfl/players/full/\(id).png", 132, 96, crop: true), file)) }
        }
        await GameWatch.fetch(faces, side: 96)
    }
}

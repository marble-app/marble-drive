import SwiftUI
import WidgetKit

// A game as the Lock Screen and the Dynamic Island draw it: the two teams
// and their scores either side of the clock, the field with the ball, the
// line to gain and the drive so far, and the play that just happened with
// the faces of who made it. Always on the night background, whatever the
// phone's scheme, so the teams' colours and the grass read the same.

/// The Lock Screen: under 160 points tall, as Apple asks.
struct GameLockView: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        VStack(spacing: 6) {
            GameScoreRow(attributes: attributes, state: state)
            GameField(attributes: attributes, state: state)
                .frame(height: 24)
            GamePlayRow(attributes: attributes, state: state)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .foregroundStyle(.white)
        .environment(\.colorScheme, .dark)
    }
}

// MARK: - The score

struct GameScoreRow: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        HStack(alignment: .center, spacing: 6) {
            GameSide(attributes: attributes, state: state, side: "away")
            Spacer(minLength: 2)
            GameStatus(attributes: attributes, state: state)
                .layoutPriority(1)
            Spacer(minLength: 2)
            GameSide(attributes: attributes, state: state, side: "home")
        }
    }
}

/// One team: its logo, its letters with the timeouts it has left, and its
/// score, mirrored for the home side so the scores sit either side of the clock.
struct GameSide: View {
    let attributes: GameActivityAttributes
    let state: GameState
    let side: String

    private var team: GameActivityAttributes.Team { side == "away" ? attributes.away : attributes.home }
    private var line: GameState.Side { side == "away" ? state.away : state.home }
    private var trailing: Bool { side == "home" }
    /// After the final, the loser's score steps back.
    private var dimmed: Bool {
        state.phase == "post" && state.score(side) < state.score(side == "away" ? "home" : "away")
    }

    var body: some View {
        HStack(spacing: 8) {
            if !trailing { mark }
            VStack(alignment: trailing ? .trailing : .leading, spacing: 0) {
                HStack(spacing: 4) {
                    if trailing { ball }
                    Text(team.abbr)
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.white.opacity(0.72))
                    if !trailing { ball }
                }
                Text("\(line.score)")
                    .font(.system(size: 28, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(.white.opacity(dimmed ? 0.5 : 1))
                    .contentTransition(.numericText(value: Double(line.score)))
                GameTimeouts(left: line.to, tint: team.tint)
                    .opacity(state.isLive ? 1 : 0)
            }
            if trailing { mark }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(team.name) \(line.score)\(state.poss == side ? ", with the ball" : "")")
    }

    private var mark: some View {
        GameTeamMark(league: attributes.league, team: team, size: 38)
    }

    @ViewBuilder
    private var ball: some View {
        if state.poss == side && state.phase == "in" {
            Image(systemName: "football.fill")
                .font(.system(size: 9, weight: .bold))
                .foregroundStyle(GameColor.lineToGain)
        }
    }
}

/// Three short bars, lit for each timeout left.
struct GameTimeouts: View {
    let left: Int?
    let tint: Color

    var body: some View {
        HStack(spacing: 2) {
            ForEach(0..<3, id: \.self) { i in
                Capsule()
                    .fill(i < (left ?? 0) ? tint : .white.opacity(0.18))
                    .frame(width: 7, height: 2.5)
            }
        }
        .accessibilityHidden(true)
    }
}

/// The clock, the down and the spot, and whose game it is likely to be.
struct GameStatus: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        VStack(spacing: 2) {
            switch state.phase {
            case "pre":
                Text(attributes.kickoffDate, style: .time)
                    .font(.subheadline.weight(.semibold))
                Text(["Kickoff", attributes.tv].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.65))
            case "post":
                Text(state.detail)
                    .font(.subheadline.weight(.semibold))
                if let venue = attributes.venue {
                    Text(venue).font(.caption).foregroundStyle(.white.opacity(0.65))
                }
            default:
                Text(state.detail)
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                if let down = state.down {
                    Text([down, state.spot].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption.weight(.medium))
                        .foregroundStyle(state.red == true ? GameColor.lineToGain : .white.opacity(0.75))
                } else if let spot = state.spot, state.phase == "in" {
                    Text(spot).font(.caption).foregroundStyle(.white.opacity(0.65))
                }
                if let chance = chanceLine {
                    Text(chance).font(.caption2).foregroundStyle(.white.opacity(0.5))
                }
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .multilineTextAlignment(.center)
    }

    /// "SF 94% to win", for the followed team, or the likelier one.
    private var chanceLine: String? {
        guard let win = state.win else { return nil }
        let side = attributes.followedSide ?? (win >= 0.5 ? "away" : "home")
        guard let pct = state.chance(for: side), let team = attributes.team(side) else { return nil }
        return "\(team.abbr) \(pct)% to win"
    }
}

/// The team's logo, or its letters on its colour when the app has not
/// fetched the logo yet.
struct GameTeamMark: View {
    let league: String
    let team: GameActivityAttributes.Team
    var size: CGFloat = 32

    var body: some View {
        Group {
            if let logo = GameArt.logo(league, team.abbr) {
                Image(uiImage: logo)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
            } else {
                Circle()
                    .fill(team.fill)
                    .overlay(
                        Text(team.abbr)
                            .font(.system(size: size * 0.34, weight: .heavy, design: .rounded))
                            .foregroundStyle(.white)
                            .minimumScaleFactor(0.5)
                            .padding(size * 0.1)
                    )
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

// MARK: - The field

/// The field, away end zone on the left: mown stripes every ten yards, the
/// drive so far in the colour of the team that has the ball, the line of
/// scrimmage in blue and the line to gain in yellow, and the ball.
struct GameField: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let yard = w / 120
            let x = { (from: Double) -> CGFloat in (10 + CGFloat(from)) * yard }
            ZStack(alignment: .topLeading) {
                // The grass, mown in ten-yard bands.
                ForEach(0..<10, id: \.self) { i in
                    Rectangle()
                        .fill(i.isMultiple(of: 2) ? GameColor.grass : GameColor.grassMown)
                        .frame(width: yard * 10, height: h)
                        .offset(x: yard * CGFloat(10 + i * 10))
                }
                endZone(attributes.away, width: yard * 10, height: h)
                endZone(attributes.home, width: yard * 10, height: h)
                    .offset(x: yard * 110)
                // Yard lines; the goal lines and midfield stronger.
                ForEach(0...10, id: \.self) { i in
                    Rectangle()
                        .fill(.white.opacity(i == 0 || i == 10 ? 0.85 : i == 5 ? 0.6 : 0.3))
                        .frame(width: i == 0 || i == 10 || i == 5 ? 1.5 : 1, height: h)
                        .offset(x: yard * CGFloat(10 + i * 10) - (i == 0 || i == 10 || i == 5 ? 0.75 : 0.5))
                }
                ForEach(1..<10, id: \.self) { i in
                    Text("\(i <= 5 ? i * 10 : (10 - i) * 10)")
                        .font(.system(size: 7, weight: .semibold, design: .rounded))
                        .foregroundStyle(.white.opacity(0.55))
                        .fixedSize()
                        .frame(width: 20)
                        .offset(x: yard * CGFloat(10 + i * 10) - 10, y: h - 9)
                }
                if state.phase == "in", let ball = state.ball, let poss = attributes.team(state.poss) {
                    if let start = state.drive, abs(start - ball) >= 1 {
                        let lo = min(x(start), x(ball))
                        let hi = max(x(start), x(ball))
                        RoundedRectangle(cornerRadius: 2, style: .continuous)
                            .fill(poss.tint.opacity(0.85))
                            .frame(width: hi - lo, height: h * 0.26)
                            .offset(x: lo, y: h * 0.37)
                    }
                    if let first = state.first, state.down?.hasSuffix("Goal") == false {
                        Rectangle()
                            .fill(GameColor.lineToGain)
                            .frame(width: 2, height: h)
                            .offset(x: x(first) - 1)
                    }
                    Rectangle()
                        .fill(GameColor.scrimmage)
                        .frame(width: 2, height: h)
                        .offset(x: x(ball) - 1)
                    Ellipse()
                        .fill(GameColor.leather)
                        .overlay(Ellipse().stroke(.white.opacity(0.9), lineWidth: 0.75))
                        .overlay(Rectangle().fill(.white.opacity(0.9)).frame(width: 3.5, height: 0.75))
                        .frame(width: 11, height: 7)
                        .offset(x: x(ball) - 5.5, y: h / 2 - 3.5)
                }
            }
        }
        .clipShape(.rect(cornerRadius: 6, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(fieldLabel)
    }

    private func endZone(_ team: GameActivityAttributes.Team, width: CGFloat, height: CGFloat) -> some View {
        Rectangle()
            .fill(team.fill)
            .frame(width: width, height: height)
            .overlay(
                Text(team.abbr)
                    .font(.system(size: 8, weight: .heavy, design: .rounded))
                    .foregroundStyle(.white.opacity(0.9))
                    .minimumScaleFactor(0.5)
                    .lineLimit(1)
                    .padding(.horizontal, 1)
            )
    }

    private var fieldLabel: String {
        guard state.phase == "in", let team = attributes.team(state.poss) else { return "The field" }
        return ["\(team.name) ball", state.spot.map { "on the \($0)" }, state.down].compactMap { $0 }.joined(separator: ", ")
    }
}

// MARK: - The play

/// The newest play that says something, with the faces of who made it.
struct GamePlayRow: View {
    let attributes: GameActivityAttributes
    let state: GameState
    var lines = 2

    var body: some View {
        HStack(spacing: 10) {
            GameFaces(attributes: attributes, state: state)
            VStack(alignment: .leading, spacing: 2) {
                if let tag {
                    HStack(spacing: 6) {
                        Text(tag)
                            .font(.system(size: 10, weight: .heavy, design: .rounded))
                            .tracking(0.4)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(tagFill, in: .capsule)
                        if let names {
                            Text(names)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.75))
                        }
                    }
                    .lineLimit(1)
                }
                Text(text)
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.92))
                    .lineLimit(lines)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
    }

    private var play: GameState.Play? { state.play }
    private var side: String? { play?.side }

    private var text: String {
        if let play { return play.text }
        switch state.phase {
        case "pre":
            // The clock above says when and where to watch; this says who is coming in how.
            let record = { (team: GameActivityAttributes.Team, side: GameState.Side) in side.rec.map { "\(team.name) \($0)" } ?? team.name }
            return [record(attributes.away, state.away) + " at " + record(attributes.home, state.home), attributes.venue].compactMap { $0 }.joined(separator: " · ")
        case "half":
            return "Halftime"
        default:
            return "Waiting for the next snap"
        }
    }

    /// The word a big play earns.
    private var tag: String? {
        switch play?.kind ?? "" {
        case "td": "TOUCHDOWN"
        case "fg": "FIELD GOAL"
        case "safety": "SAFETY"
        case "int": "INTERCEPTION"
        case "fumble": "FUMBLE"
        case "miss": "NO GOOD"
        case "sack": "SACK"
        case "big": play?.yds.map { "+\($0) YDS" } ?? "BIG PLAY"
        case "final": "FINAL"
        default: nil
        }
    }

    /// A turnover is the other side's news.
    private var tagFill: Color {
        if let team = attributes.team(side) { return team.fill }
        return .white.opacity(0.2)
    }

    private var names: String? {
        guard let who = play?.who, !who.isEmpty else { return nil }
        return who.map(\.n).joined(separator: " → ")
    }
}

/// One or two faces, overlapped, each on its team's colour; the team's
/// logo when the play names nobody.
struct GameFaces: View {
    let attributes: GameActivityAttributes
    let state: GameState
    var size: CGFloat = 34

    var body: some View {
        let who = Array((state.play?.who ?? []).prefix(2))
        Group {
            if who.isEmpty {
                let team = attributes.team(state.play?.side ?? state.poss) ?? attributes.team(attributes.followedSide) ?? attributes.away
                GameTeamMark(league: attributes.league, team: team, size: size)
            } else {
                HStack(spacing: -size * 0.32) {
                    ForEach(Array(who.enumerated()), id: \.offset) { index, person in
                        face(person)
                            .zIndex(Double(who.count - index))
                    }
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func face(_ person: GameState.Person) -> some View {
        let team = attributes.team(attributes.side(ofTeam: person.t) ?? state.play?.side)
        return ZStack {
            Circle().fill((team?.fill ?? .gray).opacity(0.95))
            if let image = GameArt.face(person.id) {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFill()
                    .frame(width: size, height: size, alignment: .top)
            } else {
                Text(initials(person.n))
                    .font(.system(size: size * 0.36, weight: .bold, design: .rounded))
                    .foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .overlay(Circle().stroke(GameColor.night, lineWidth: 1.5))
    }

    private func initials(_ name: String) -> String {
        let parts = name.replacingOccurrences(of: ".", with: " ").split(separator: " ")
        return parts.compactMap(\.first).prefix(2).map(String.init).joined()
    }
}

// MARK: - The Dynamic Island

/// Beside the camera: a logo and a score each side.
struct GameIslandSide: View {
    let attributes: GameActivityAttributes
    let state: GameState
    let side: String
    var size: CGFloat = 20

    var body: some View {
        let team = side == "away" ? attributes.away : attributes.home
        HStack(spacing: 5) {
            if side == "away" { GameTeamMark(league: attributes.league, team: team, size: size) }
            Text("\(state.score(side))")
                .font(.system(size: size * 0.78, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(state.poss == side && state.phase == "in" ? GameColor.lineToGain : .white)
                .contentTransition(.numericText(value: Double(state.score(side))))
            if side == "home" { GameTeamMark(league: attributes.league, team: team, size: size) }
        }
    }
}

/// The smallest island: the followed team's score on its colour.
struct GameIslandMinimal: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        let side = attributes.followedSide ?? "away"
        let team = side == "away" ? attributes.away : attributes.home
        ZStack {
            Circle().fill(team.fill)
            Text("\(state.score(side))")
                .font(.system(size: 12, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.6)
        }
    }
}

/// The island held open: the scores either side, the clock between, the
/// field and the play beneath.
struct GameIslandExpandedBottom: View {
    let attributes: GameActivityAttributes
    let state: GameState

    var body: some View {
        VStack(spacing: 8) {
            GameField(attributes: attributes, state: state)
                .frame(height: 24)
            GamePlayRow(attributes: attributes, state: state, lines: 2)
        }
        .foregroundStyle(.white)
    }
}

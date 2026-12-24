import ActivityKit
import Foundation
import SwiftUI
import UIKit

/// The team the drive follows, playing now: on the Lock Screen and in the
/// Dynamic Island from half an hour before kickoff to an hour after the
/// final.
///
/// The drive reads the game from ESPN and pushes its state play by play
/// (server/game-watch.js, live-activities.js `updateGame`), and can start it
/// by push (attributes-type "GameActivityAttributes"), so the type's name,
/// its attributes and its state's keys are what the two agree on. The
/// pictures (both logos, every rostered player's face) are fetched by the
/// app when it first sees the game and kept in the app group (`GameArt`),
/// because a Live Activity cannot fetch anything itself.
struct GameActivityAttributes: ActivityAttributes {
    typealias ContentState = GameState

    struct Team: Codable, Hashable {
        var id: String
        var abbr: String
        var name: String
        /// ESPN's colours, "rrggbb".
        var color: String
        var alt: String
    }

    var league: String
    var event: String
    /// The field is drawn with the away team's end zone on the left.
    var away: Team
    var home: Team
    /// The followed team's abbreviation.
    var follow: String?
    /// Unix seconds.
    var kickoff: Double
    var tv: String?
    var venue: String?
}

/// One moment of the game, as the drive pushes it.
struct GameState: Codable, Hashable {
    struct Side: Codable, Hashable {
        var score: Int
        /// Timeouts left in the half.
        var to: Int?
        var rec: String?
    }

    struct Person: Codable, Hashable, Identifiable {
        var id: String
        /// "B. Purdy".
        var n: String
        /// The team's id.
        var t: String?
    }

    struct Play: Codable, Hashable {
        var text: String
        /// td, fg, safety, int, fumble, miss, sack, pen, big, final, or "".
        var kind: String?
        /// Which side made it: "away" or "home".
        var side: String?
        var yds: Int?
        var who: [Person]?
        var id: String?
    }

    /// pre, in, half or post.
    var phase: String
    var period: Int
    var clock: String
    /// "Q4 11:15", "Halftime", "Final".
    var detail: String
    var away: Side
    var home: Side
    var at: Double
    /// Who has the ball: "away" or "home".
    var poss: String?
    /// Yards from the away team's goal line (0–100): the ball, the line to
    /// gain, and where this drive began.
    var ball: Double?
    var first: Double?
    var drive: Double?
    /// "2nd & 7", "1st & Goal".
    var down: String?
    /// "NYG 23".
    var spot: String?
    var red: Bool?
    var play: Play?
    /// The away team's chance of winning, 0–1.
    var win: Double?
}

extension GameActivityAttributes {
    func team(_ side: String?) -> Team? {
        switch side ?? "" {
        case "away": away
        case "home": home
        default: nil
        }
    }

    /// The side a team id plays on.
    func side(ofTeam id: String?) -> String? {
        guard let id else { return nil }
        return id == away.id ? "away" : id == home.id ? "home" : nil
    }

    var followedSide: String? {
        follow == away.abbr ? "away" : follow == home.abbr ? "home" : nil
    }

    var kickoffDate: Date { Date(timeIntervalSince1970: kickoff) }
    var link: URL? { URL(string: "marble://game/\(event)") }
}

extension GameState {
    var isLive: Bool { phase == "in" || phase == "half" }
    func score(_ side: String) -> Int { side == "away" ? away.score : home.score }

    /// The followed team's chance of winning, as a whole percent.
    func chance(for side: String?) -> Int? {
        guard let win, let side else { return nil }
        return Int(((side == "away" ? win : 1 - win) * 100).rounded())
    }
}

// MARK: - Colours

extension GameActivityAttributes.Team {
    /// The team's colour, lifted when it is too dark to see on the night
    /// background the activity is drawn on (the Giants' navy, say).
    var tint: Color { Color(uiColor: GameColor.lifted(color)) }
    var altTint: Color { Color(uiColor: GameColor.lifted(alt)) }
    /// As the team wears it, for fills under white words.
    var fill: Color { Color(uiColor: GameColor.ui(color)) }
}

enum GameColor {
    static func ui(_ hex: String) -> UIColor {
        UIColor(css: "#" + hex) ?? UIColor(white: 0.4, alpha: 1)
    }

    /// Mixed toward white until it stands about 2.4 to 1 against the night:
    /// the Giants' navy lifts to a blue, the 49ers' red stays as it is.
    static func lifted(_ hex: String) -> UIColor {
        let base = ui(hex)
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        base.getRed(&r, green: &g, blue: &b, alpha: &a)
        var t: CGFloat = 0
        while luminance(r + (1 - r) * t, g + (1 - g) * t, b + (1 - b) * t) < 0.08, t < 0.7 { t += 0.02 }
        return UIColor(red: r + (1 - r) * t, green: g + (1 - g) * t, blue: b + (1 - b) * t, alpha: 1)
    }

    /// Relative luminance, from sRGB components.
    static func luminance(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> CGFloat {
        func linear(_ c: CGFloat) -> CGFloat { c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }

    /// The night the activity is drawn on.
    static let night = Color(red: 0.055, green: 0.063, blue: 0.075)
    static let grass = Color(red: 0.165, green: 0.455, blue: 0.231)
    static let grassMown = Color(red: 0.188, green: 0.506, blue: 0.259)
    static let scrimmage = Color(red: 0.255, green: 0.553, blue: 1.0)
    static let lineToGain = Color(red: 1.0, green: 0.851, blue: 0.157)
    static let leather = Color(red: 0.533, green: 0.318, blue: 0.157)
}

// MARK: - Pictures

/// The logos and faces a game's activity draws, kept by the app in the app
/// group's container where the widget extension can read them. A Simulator
/// build without the group keeps them in the app's caches instead.
enum GameArt {
    static var folder: URL? {
        let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: SharedDrive.appGroup)
            ?? FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
        return base?.appendingPathComponent("games", isDirectory: true)
    }

    static func logoFile(_ league: String, _ abbr: String) -> URL? {
        folder?.appendingPathComponent("logo-\(league)-\(abbr.lowercased()).png")
    }

    static func faceFile(_ id: String) -> URL? {
        folder?.appendingPathComponent("face-\(id).png")
    }

    static func logo(_ league: String, _ abbr: String) -> UIImage? { image(logoFile(league, abbr)) }
    static func face(_ id: String) -> UIImage? { image(faceFile(id)) }

    private static func image(_ file: URL?) -> UIImage? {
        guard let file, let data = try? Data(contentsOf: file) else { return nil }
        return UIImage(data: data)
    }

    /// Keeps a fetched picture small enough for the Lock Screen: a square of
    /// `side` pixels, a face cut from the middle of its wider headshot.
    @discardableResult
    static func keep(_ data: Data, at file: URL, side: CGFloat = 96) -> Bool {
        guard let source = UIImage(data: data), source.size.width > 0, source.size.height > 0 else { return false }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        let square = CGSize(width: side, height: side)
        let scale = max(side / source.size.width, side / source.size.height)
        let drawn = CGSize(width: source.size.width * scale, height: source.size.height * scale)
        let out = UIGraphicsImageRenderer(size: square, format: format).image { _ in
            // Centred across, held to the top so a face keeps its head.
            source.draw(in: CGRect(x: (side - drawn.width) / 2, y: 0, width: drawn.width, height: drawn.height))
        }
        guard let png = out.pngData() else { return false }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        return (try? png.write(to: file, options: .atomic)) != nil
    }
}

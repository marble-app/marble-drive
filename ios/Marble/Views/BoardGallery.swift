import SwiftUI
import WidgetKit

/// The boards, drawn in the app at their real sizes from the made-up drives
/// in Fixtures/Boards (ios/tools/glance-fixtures.mjs), for CI's pictures:
/// `-MarbleScreen board:<fixture>` shows the Lock Screen's Live Activity, the
/// Dynamic Island and the small and medium widgets; `board-large:<fixture>`
/// the large widget and the Lock Screen's small ones. The Simulator's Lock
/// Screen and Home Screen cannot be photographed from a script.
///
/// Widgets are drawn at an iPhone 16's sizes (158 and 338 points across,
/// 16 points of margin), the Live Activity at 360 by at most 160.
struct BoardGallery: View {
    let screen: String

    private var large: Bool { screen.hasPrefix("board-large") }
    private var name: String { String(screen.split(separator: ":", maxSplits: 1).last ?? "") }

    /// Made for a fixed afternoon, drawn as if made a moment ago.
    private var board: Board? {
        guard let board = Board.fixture(name) else { return nil }
        return board.shifted(by: Date().timeIntervalSince1970 - board.at - 5)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let board {
                    Text(caption(board)).font(.caption).foregroundStyle(Palette.muted)
                    if board.kind == "drive" {
                        if large { driveLarge(board) } else { driveHome(board) }
                    } else if large {
                        agentsLarge(board)
                    } else {
                        agentsLock(board)
                    }
                } else {
                    Text("No board called \(name)").font(.headline)
                }
            }
            .padding(.horizontal, Space.page)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .background(Palette.well.ignoresSafeArea())
    }

    private func caption(_ board: Board) -> String {
        "\(name) · \(board.by == "model" ? "designed by the model" : "by rule") · \(board.head ?? "")"
    }

    // MARK: agents

    @ViewBuilder
    private func agentsLock(_ board: Board) -> some View {
        label("Lock Screen")
        BoardActivityView(board: board)
            .frame(width: 360)
            .frame(maxHeight: 160, alignment: .top)
            .clipped()
            .background(Palette.card, in: .rect(cornerRadius: 24, style: .continuous))
        label("Dynamic Island")
        HStack(spacing: 0) {
            BoardIslandLeading(board: board).frame(height: 24)
            Spacer()
            BoardIslandTrailing(board: board)
        }
        .padding(.horizontal, 14)
        .frame(width: 250, height: 37)
        .background(.black, in: .capsule)
        .environment(\.colorScheme, .dark)
        .frame(maxWidth: .infinity)
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                BoardIslandLeading(board: board)
                Text(BoardRectangularView.counts(board.counts)).font(.caption.weight(.medium)).lineLimit(1)
                Spacer()
                BoardIslandTrailing(board: board)
            }
            BoardStack(blocks: board.blocks(for: .island), context: BoardContext(board: board, surface: .island, activity: true))
                .frame(maxHeight: 84, alignment: .top)
                .clipped()
        }
        .padding(18)
        .frame(width: 370)
        .background(.black, in: .rect(cornerRadius: 44, style: .continuous))
        .environment(\.colorScheme, .dark)
        .frame(maxWidth: .infinity)
        label("Home Screen")
        HStack(spacing: 14) {
            tile(.small, width: 158, height: 158) { BoardWidgetBody(board: board, surface: .small) }
            tile(.small, width: 158, height: 158) { BoardRectangularView(board: board).padding(4) }
        }
        tile(.medium, width: 338, height: 158) { BoardWidgetBody(board: board, surface: .medium) }
    }

    @ViewBuilder
    private func agentsLarge(_ board: Board) -> some View {
        label("Home Screen, large")
        tile(.large, width: 338, height: 354) { BoardWidgetBody(board: board, surface: .large) }
        label("Lock Screen widgets")
        HStack(spacing: 14) {
            BoardRectangularView(board: board)
                .frame(width: 160, height: 72)
                .padding(8)
                .background(.black.opacity(0.06), in: .rect(cornerRadius: 14, style: .continuous))
            BoardCircularView(board: board).frame(width: 64, height: 64)
        }
        BoardInlineView(board: board).font(.subheadline)
    }

    // MARK: the drive

    @ViewBuilder
    private func driveHome(_ board: Board) -> some View {
        label("Home Screen")
        HStack(spacing: 14) {
            tile(.small, width: 158, height: 158) { BoardWidgetBody(board: board, surface: .small) }
            VStack(alignment: .leading, spacing: 10) {
                DriveRectangularView(board: board)
                    .frame(width: 150, height: 66)
                    .padding(6)
                    .background(.black.opacity(0.06), in: .rect(cornerRadius: 14, style: .continuous))
                DriveInlineView(board: board).font(.caption)
            }
        }
        tile(.medium, width: 338, height: 158) { BoardWidgetBody(board: board, surface: .medium) }
        label("The same hour, by rule")
        if let rules = Board.fixture(name.replacingOccurrences(of: ".model", with: "")), name.hasSuffix(".model") {
            tile(.medium, width: 338, height: 158) { BoardWidgetBody(board: rules.shifted(by: board.at - rules.at), surface: .medium) }
        }
    }

    @ViewBuilder
    private func driveLarge(_ board: Board) -> some View {
        label("Home Screen, large")
        tile(.large, width: 338, height: 354) { BoardWidgetBody(board: board, surface: .large) }
    }

    // MARK: parts

    private func label(_ text: String) -> some View {
        Text(text).font(.sectionTitle).foregroundStyle(Palette.ink).padding(.top, 4)
    }

    private func tile<Content: View>(_ surface: BoardSurface, width: CGFloat, height: CGFloat, @ViewBuilder content: () -> Content) -> some View {
        content()
            .padding(16)
            .frame(width: width, height: height)
            .clipped()
            .background(Palette.paper, in: .rect(cornerRadius: 22, style: .continuous))
            .shadow(color: .black.opacity(0.08), radius: 8, y: 2)
    }
}

import SwiftUI
import UIKit

/// The composer folded away: a glass capsule at the foot of a conversation,
/// so the widget above has the screen. It says "Reply" while the agent is
/// idle, and what it is doing and for how long, with Stop, while a turn runs.
/// A tap opens the full composer. Swiped sideways, it steps to the next agent
/// (left) or the previous one (right), as Safari's bar steps between tabs.
struct ReplyCapsule: View {
    let conversation: Conversation?
    let startedAt: Date?
    let running: Bool
    var open: () -> Void
    var stop: () -> Void
    /// Nil where there is nothing to step through.
    var step: ((Int) -> Void)?

    /// How far the finger has pulled the capsule, for it to follow a little.
    @State private var pull: CGFloat = 0

    /// How far a swipe has to go to count.
    static let reach: CGFloat = 60

    var body: some View {
        HStack(spacing: 10) {
            if running {
                ProgressView().controlSize(.small)
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(conversation?.activity ?? conversation?.lastStep ?? "Working")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.ink)
                            .lineLimit(1)
                        if let startedAt {
                            Text("For \(Elapsed.short(context.date.timeIntervalSince(startedAt)))")
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(Palette.muted)
                        }
                    }
                }
            } else {
                Text("Reply")
                    .font(.body)
                    .foregroundStyle(Palette.faint)
            }
            Spacer(minLength: 6)
            if running {
                Button("Stop", action: stop)
                    .font(.footnote.weight(.semibold))
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .controlSize(.small)
                    .tint(Palette.ink)
            } else {
                Image(systemName: "arrow.up")
                    .font(.footnote.weight(.bold))
                    .foregroundStyle(Palette.faint)
                    .frame(width: 30, height: 30)
                    .background(Palette.paper2, in: .circle)
                    .accessibilityHidden(true)
            }
        }
        .padding(.leading, 18)
        .padding(.trailing, 10)
        .frame(minHeight: 52)
        .contentShape(.capsule)
        .glassEffect(.regular.interactive(), in: .capsule)
        .offset(x: pull * 0.3)
        .onTapGesture(perform: open)
        .gesture(SidewaysSwipe(enabled: step != nil, moved: { pull = $0 }, ended: settle))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Opens the composer")
        .accessibilityIdentifier("reply-capsule")
        .accessibilityAction(named: "Next agent") { step?(1) }
        .accessibilityAction(named: "Previous agent") { step?(-1) }
    }

    private func settle(_ dx: CGFloat) {
        if abs(dx) > Self.reach { step?(dx < 0 ? 1 : -1) }
        withAnimation(Motion.settle) { pull = 0 }
    }
}

/// A sideways drag, in UIKit so that it can come first: iOS 26 goes back on
/// a sideways swipe anywhere in the content, and a SwiftUI gesture cannot
/// make that wait. This one begins only when the drag is more across than
/// down, and every other pan waits for it to fail, so on the capsule a swipe
/// steps between agents, while a drag down still scrolls and a swipe
/// anywhere else still goes back.
struct SidewaysSwipe: UIGestureRecognizerRepresentable {
    var enabled: Bool
    var moved: (CGFloat) -> Void
    /// Where the drag ended across; zero when it was called off.
    var ended: (CGFloat) -> Void

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        return pan
    }

    func updateUIGestureRecognizer(_ pan: UIPanGestureRecognizer, context: Context) {
        pan.isEnabled = enabled
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        let dx = pan.translation(in: pan.view).x
        switch pan.state {
        case .changed: moved(dx)
        case .ended: ended(dx)
        case .cancelled, .failed: ended(0)
        default: break
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
            let velocity = pan.velocity(in: pan.view)
            return abs(velocity.x) > abs(velocity.y)
        }

        func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
            other is UIPanGestureRecognizer && other !== recognizer
        }
    }
}

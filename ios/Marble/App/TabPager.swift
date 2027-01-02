import SwiftUI
import UIKit

/// The app's four pages, in the order they sit side by side.
enum RootTab: Int, CaseIterable, Hashable {
    case home, drive, agents, projects

    var title: String {
        switch self {
        case .home: return "Home"
        case .drive: return "Drive"
        case .agents: return "Agents"
        case .projects: return "Projects"
        }
    }

    /// Filled, as the system fills a tab bar's symbols.
    var symbol: String {
        switch self {
        case .home: return "house.fill"
        case .drive: return "square.grid.2x2.fill"
        case .agents: return "bubble.left.and.text.bubble.right.fill"
        case .projects: return "checklist"
        }
    }
}

/// Which page a drag lands on, and when a drag may move the pages at all.
enum Paging {
    /// The page nearest to where the pages have been pulled.
    static func nearest(offset: CGFloat, width: CGFloat, count: Int) -> Int {
        guard width > 0, count > 0 else { return 0 }
        return min(count - 1, max(0, Int((offset / width).rounded())))
    }

    /// Only between first screens. Inside something you opened, a swipe to
    /// the right is the way back, and must never leave for another page.
    static func swipes(path: [Route]) -> Bool { path.isEmpty }

    /// The bar stays under lists, and leaves the screen to a page or a chat.
    static func showsBar(path: [Route]) -> Bool { path.last?.isList ?? true }

    /// What a page's foot gives up, past the room the phone already keeps
    /// clear: to the tab bar or to the keyboard, whichever stands taller.
    static func foot(bar: CGFloat, keyboard: CGFloat, safe: CGFloat) -> CGFloat {
        max(0, max(bar, keyboard) - safe)
    }
}

private struct OpenTabKey: EnvironmentKey {
    static let defaultValue: (RootTab) -> Void = { _ in }
}

private struct TabsSwipeKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Brings another of the app's pages to the front.
    var openTab: (RootTab) -> Void {
        get { self[OpenTabKey.self] }
        set { self[OpenTabKey.self] = newValue }
    }

    /// The pages move under a sideways swipe (an iPhone), so a row on one of
    /// them cannot also answer to it.
    var tabsSwipe: Bool {
        get { self[TabsSwipeKey.self] }
        set { self[TabsSwipeKey.self] = newValue }
    }
}

/// An iPhone's tabs, side by side: a swipe anywhere moves to the next one
/// under the finger, and the system's tab bar below follows it.
///
/// SwiftUI's own TabView has the bar but draws one tab at a time, so there is
/// nothing beside it to drag in; its paged style has the drag but no bar. So
/// this is UIKit's two parts put together: a paging scroll view with a hosting
/// controller per page, which gives each page's navigation stack its real safe
/// area, and a UITabBar. An iPad keeps TabView, whose bar becomes a sidebar.
struct TabPager: UIViewControllerRepresentable {
    struct Page {
        let tab: RootTab
        let path: [Route]
        /// Something there waits for you: a dot on its tab.
        var marked = false
        let view: AnyView
    }

    @Binding var selection: RootTab
    let pages: [Page]
    /// The tab in front was pressed again.
    let reselected: (RootTab) -> Void

    func makeUIViewController(context: Context) -> PagerController {
        let controller = PagerController(pages: pages, front: selection)
        hook(controller)
        return controller
    }

    func updateUIViewController(_ controller: PagerController, context: Context) {
        hook(controller)
        controller.show(pages, front: selection)
    }

    private func hook(_ controller: PagerController) {
        controller.landed = { tab in if selection != tab { selection = tab } }
        controller.reselected = reselected
    }
}

final class PagerController: UIViewController, UIScrollViewDelegate, UITabBarDelegate {
    var landed: (RootTab) -> Void = { _ in }
    var reselected: (RootTab) -> Void = { _ in }

    let scroll = UIScrollView()
    let bar = UITabBar()
    private var pages: [TabPager.Page]
    private var hosts: [UIHostingController<AnyView>]
    private(set) var front: Int
    private var laidOut: CGSize = .zero
    /// How much of the screen's foot the keyboard has.
    private var keyboard: CGFloat = 0

    init(pages: [TabPager.Page], front: RootTab) {
        self.pages = pages
        self.front = pages.firstIndex { $0.tab == front } ?? 0
        hosts = pages.map { UIHostingController(rootView: $0.view) }
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(Palette.paper)
        scroll.isPagingEnabled = true
        scroll.showsHorizontalScrollIndicator = false
        scroll.showsVerticalScrollIndicator = false
        // Nothing lies past the first page or the last.
        scroll.bounces = false
        scroll.contentInsetAdjustmentBehavior = .never
        // A tap on the clock is for the page in front, not for this.
        scroll.scrollsToTop = false
        // Two fingers are the Agents tab's pinch.
        scroll.panGestureRecognizer.maximumNumberOfTouches = 1
        scroll.delegate = self
        view.addSubview(scroll)

        bar.delegate = self
        bar.items = pages.enumerated().map { i, page in
            UITabBarItem(title: page.tab.title, image: UIImage(systemName: page.tab.symbol), tag: i)
        }
        bar.selectedItem = bar.items?[front]
        bar.tintColor = UIColor(Palette.accentInk)
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        mount(front)
        settle(animated: false)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardMoved), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardMoved), name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // The others, once the first is on screen, so that a swipe finds its
        // neighbour already drawn and opening the app waits for none of them.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { [weak self] in
            guard let self else { return }
            for i in self.hosts.indices { self.mount(i) }
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let size = view.bounds.size
        if size != laidOut {
            laidOut = size
            scroll.frame = view.bounds
            scroll.contentSize = CGSize(width: size.width * CGFloat(hosts.count), height: size.height)
            for i in hosts.indices where hosts[i].parent != nil { place(i) }
            scroll.contentOffset = CGPoint(x: size.width * CGFloat(front), y: 0)
        }
        inset()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        inset()
    }

    override var childForStatusBarStyle: UIViewController? { hosts[front] }

    // MARK: what SwiftUI says

    func show(_ next: [TabPager.Page], front tab: RootTab) {
        pages = next
        for i in hosts.indices { hosts[i].rootView = next[i].view }
        let i = next.firstIndex { $0.tab == tab } ?? front
        if i != front { jump(to: i) }
        settle(animated: viewIfLoaded?.window != nil)
    }

    /// A pressed tab is there at once, as on any iPhone; only a finger slides.
    private func jump(to i: Int) {
        mount(i)
        front = i
        guard isViewLoaded else { return }
        scroll.setContentOffset(CGPoint(x: scroll.bounds.width * CGFloat(i), y: 0), animated: false)
        bar.selectedItem = bar.items?[i]
    }

    /// Everything that follows from which page is in front and what is open on it.
    private func settle(animated: Bool) {
        guard isViewLoaded else { return }
        scroll.isScrollEnabled = Paging.swipes(path: pages[front].path)
        for i in hosts.indices {
            bar.items?[i].badgeValue = pages[i].marked ? "" : nil
            bar.items?[i].accessibilityValue = pages[i].marked ? "Waiting for you" : nil
            // A page off to the side is not there for VoiceOver.
            if hosts[i].isViewLoaded { hosts[i].view.accessibilityElementsHidden = i != front }
        }
        inset()
        let hidden = !Paging.showsBar(path: pages[front].path)
        guard bar.isHidden != hidden || bar.alpha != (hidden ? 0 : 1) else { return }
        bar.isHidden = false
        bar.isUserInteractionEnabled = !hidden
        UIView.animate(withDuration: animated ? 0.2 : 0, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
            self.bar.alpha = hidden ? 0 : 1
        } completion: { _ in
            self.bar.isHidden = !Paging.showsBar(path: self.pages[self.front].path)
        }
    }

    /// SwiftUI lifts what you write in above the keyboard only at the root of
    /// a window, and not in a hosting controller inside another. So the page in
    /// front is told here. A keyboard for a sheet is the sheet's own affair.
    @objc private func keyboardMoved(_ note: Notification) {
        guard let info = note.userInfo, let window = view.window,
              let end = (info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue else { return }
        let hiding = note.name == UIResponder.keyboardWillHideNotification || window.rootViewController?.presentedViewController != nil
        let covered = hiding ? 0 : max(0, view.bounds.maxY - view.convert(end, from: window.screen.coordinateSpace).minY)
        guard covered != keyboard else { return }
        keyboard = covered
        let time = (info[UIResponder.keyboardAnimationDurationUserInfoKey] as? NSNumber)?.doubleValue ?? 0.25
        let curve = (info[UIResponder.keyboardAnimationCurveUserInfoKey] as? NSNumber)?.uintValue ?? 7
        UIView.animate(withDuration: time, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction, UIView.AnimationOptions(rawValue: curve << 16)]) {
            self.inset()
            self.hosts[self.front].view.layoutIfNeeded()
        }
    }

    /// Each page's content ends above the bar while the bar is under it, and
    /// the front page's above the keyboard while that is up.
    private func inset() {
        let under = view.safeAreaInsets.bottom
        for i in hosts.indices {
            let bottom = Paging.foot(
                bar: Paging.showsBar(path: pages[i].path) ? bar.frame.height : 0,
                keyboard: i == front ? keyboard : 0, safe: under)
            if hosts[i].additionalSafeAreaInsets.bottom != bottom { hosts[i].additionalSafeAreaInsets.bottom = bottom }
        }
    }

    private func mount(_ i: Int) {
        guard isViewLoaded, hosts.indices.contains(i), hosts[i].parent == nil else { return }
        let host = hosts[i]
        addChild(host)
        host.view.backgroundColor = .clear
        scroll.addSubview(host.view)
        place(i)
        host.view.accessibilityElementsHidden = i != front
        host.didMove(toParent: self)
    }

    private func place(_ i: Int) {
        hosts[i].view.frame = CGRect(x: scroll.bounds.width * CGFloat(i), y: 0, width: scroll.bounds.width, height: scroll.bounds.height)
    }

    // MARK: the finger

    func scrollViewWillBeginDragging(_ scrollView: UIScrollView) {
        mount(front - 1)
        mount(front + 1)
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        guard scrollView.isDragging || scrollView.isDecelerating else { return }
        let i = Paging.nearest(offset: scrollView.contentOffset.x, width: scrollView.bounds.width, count: hosts.count)
        // A quick second swipe can run on before the first has come to rest.
        mount(i - 1)
        mount(i + 1)
        if bar.selectedItem?.tag != i { bar.selectedItem = bar.items?[i] }
    }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        if !decelerate { land() }
    }

    func scrollViewDidEndDecelerating(_ scrollView: UIScrollView) { land() }

    private func land() {
        let i = Paging.nearest(offset: scroll.contentOffset.x, width: scroll.bounds.width, count: hosts.count)
        bar.selectedItem = bar.items?[i]
        guard i != front else { return }
        front = i
        settle(animated: false)
        landed(pages[i].tab)
    }

    // MARK: the bar

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let i = item.tag
        guard i != front else {
            if pages[i].path.isEmpty { toTop(hosts[i].view) }
            reselected(pages[i].tab)
            return
        }
        jump(to: i)
        settle(animated: false)
        landed(pages[i].tab)
    }

    /// The page's own list, back to its start.
    private func toTop(_ root: UIView) {
        var look: [UIView] = [root]
        while !look.isEmpty {
            let next = look.removeFirst()
            if let list = next as? UIScrollView, list.isScrollEnabled, list.contentSize.height > list.bounds.height, list.bounds.height > view.bounds.height / 2 {
                list.setContentOffset(CGPoint(x: list.contentOffset.x, y: -list.adjustedContentInset.top), animated: true)
                return
            }
            look += next.subviews
        }
    }
}

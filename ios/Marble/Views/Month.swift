import SwiftUI

// A page's month, drawn as the phone's own: the dates with a mark for what
// falls on each, and the chosen day's things in words under them. It turns
// with the page's own arrows, so the page is always at the month on screen.

struct MonthBlock: View {
    let node: PageNode
    let engine: PageEngine

    var body: some View {
        if let month = node.month, month.days.count >= 7 {
            MonthView(month: month, name: node.t ?? "", engine: engine)
        }
    }
}

private struct MonthView: View {
    let month: MonthSheet
    let name: String
    let engine: PageEngine
    @Environment(\.docTheme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.layoutDirection) private var direction
    @ScaledMetric(relativeTo: .body) private var disc: CGFloat = 36

    /// The day someone chose, by its date or by its place in this month.
    @State private var chosen: String?
    /// How far the grid is carried sideways, under a finger or settling.
    @State private var carried: CGFloat = 0
    @State private var width: CGFloat = 360
    /// The way the month is being turned, until the page has turned it.
    @State private var turning = 0
    /// What the page keeps behind "3 more", read once for a day.
    @State private var behind: [String: [MonthItem]] = [:]

    private var days: [MonthDay] { month.days }
    private var items: [MonthItem] { month.items ?? [] }
    private var id: String { "\(month.y ?? 0)-\(month.m ?? 0)-\(name)" }

    private func token(_ i: Int) -> String { days[i].d ?? "\(id):\(i)" }

    /// The chosen day, else today, else the first day with something on it.
    private var at: Int {
        if let chosen, let i = days.indices.first(where: { token($0) == chosen }) { return i }
        let own = days.indices.filter { days[$0].n > 0 && days[$0].out != true }
        return own.first { days[$0].now == true }
            ?? own.first { days[$0].on == true }
            ?? own.first { i in items.contains { $0.a <= i && $0.b >= i } }
            ?? own.first ?? 0
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Space.m) {
            head
            VStack(spacing: Space.xs) {
                names
                grid
                    .offset(x: carried)
                    .opacity(reduceMotion && turning != 0 ? 0 : 1)
            }
            .contentShape(.rect)
            .simultaneousGesture(swipe)
            .clipped()
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            MonthDayList(
                title: title(at),
                sub: wash(at),
                items: list(at),
                waiting: days[at].hid.map { behind[place(at)] == nil ? $0 : 0 } ?? 0,
                day: days[at],
                opens: month.tap != true,
                adds: month.new == true,
                engine: engine,
                readRest: { Task { await readRest(at, asked: true) } }
            )
        }
        .padding(.top, Space.xs)
        .onChange(of: id) { arrive() }
        .task(id: place(at)) { await readRest(at, asked: false) }
        .sensoryFeedback(.selection, trigger: chosen)
    }

    // MARK: the name and the arrows

    private var head: some View {
        HStack(alignment: .center, spacing: 0) {
            if let pick = month.pick {
                Button { engine.press(pick) } label: {
                    HStack(spacing: 6) {
                        heading
                        Image(systemName: "chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(theme.muted)
                    }
                    .frame(minHeight: 44)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            } else {
                heading.frame(minHeight: 44)
            }
            Spacer(minLength: Space.s)
            if let today = month.today {
                Button("Today") { goToday(today) }
                    .font(.body)
                    .buttonStyle(.plain)
                    .foregroundStyle(theme.accent)
                    .frame(minHeight: 44)
                    .padding(.horizontal, Space.s)
            }
            if month.prev != nil || month.next != nil {
                arrow("chevron.left", "The month before", month.prev, -1)
                arrow("chevron.right", "The month after", month.next, 1)
            }
        }
    }

    private var heading: some View {
        (Text(name).fontWeight(.semibold) + Text((month.y ?? 0) > 0 ? " \(String(month.y ?? 0))" : "").foregroundStyle(theme.muted))
            .font(.title2)
            .foregroundStyle(theme.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .contentTransition(.opacity)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("month-name")
    }

    private func arrow(_ symbol: String, _ says: String, _ key: String?, _ by: Int) -> some View {
        Button { turn(by) } label: {
            Image(systemName: symbol)
                .font(.body.weight(.medium))
                .foregroundStyle(key == nil ? theme.muted.opacity(0.4) : theme.accent)
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(key == nil)
        .accessibilityLabel(says)
    }

    // MARK: the grid

    private var names: some View {
        HStack(spacing: 0) {
            ForEach(Array((month.dow ?? []).enumerated()), id: \.offset) { _, day in
                Text(day.prefix(3))
                    .font(.caption.weight(.medium))
                    .foregroundStyle(theme.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(maxWidth: .infinity)
            }
        }
        .accessibilityHidden(true)
    }

    private var weeks: Int { days.count / 7 }
    /// The most things that run over several days in any one week, so every
    /// week is as tall as the next.
    private var lanes: Int { min(2, (0..<weeks).map { runs($0).map { $0.lane + 1 }.max() ?? 0 }.max() ?? 0) }

    private struct Run: Identifiable {
        let item: MonthItem
        let from: Int
        let to: Int
        let lane: Int
        var id: String { item.key }
    }

    /// What runs over more than a day, each in the first lane with room.
    private func runs(_ week: Int) -> [Run] {
        let first = week * 7
        var ends: [Int] = []
        var out: [Run] = []
        for item in items where item.b > item.a && item.a < first + 7 && item.b >= first {
            let from = max(item.a, first) - first
            let to = min(item.b, first + 6) - first
            let lane = ends.firstIndex { $0 < from } ?? ends.count
            if lane == ends.count { ends.append(to) } else { ends[lane] = to }
            out.append(Run(item: item, from: from, to: to, lane: lane))
        }
        return out
    }

    private var grid: some View {
        VStack(spacing: 0) {
            ForEach(0..<weeks, id: \.self) { week in
                Rectangle().fill(theme.line).frame(height: 0.5)
                row(week).padding(.vertical, 3)
            }
        }
    }

    private var bars: CGFloat { CGFloat(lanes) * 6 }

    private func row(_ week: Int) -> some View {
        let column = width / 7
        return ZStack(alignment: .topLeading) {
            ForEach(Array((month.washes ?? []).enumerated()), id: \.offset) { _, wash in
                if wash.a < week * 7 + 7, wash.b >= week * 7, let tint = Color(css: wash.c) {
                    let from = max(wash.a - week * 7, 0), to = min(wash.b - week * 7, 6)
                    RoundedRectangle(cornerRadius: Radius.control, style: .continuous)
                        .fill(tint)
                        .frame(width: max(column * CGFloat(to - from + 1) - 4, 0))
                        .offset(x: column * CGFloat(from) + 2)
                }
            }
            HStack(spacing: 0) {
                ForEach(0..<7, id: \.self) { i in cell(week * 7 + i) }
            }
            ForEach(runs(week).filter { $0.lane < 2 }) { run in
                Capsule()
                    .fill(Color(css: run.item.c) ?? theme.muted)
                    .frame(width: max(column * CGFloat(run.to - run.from + 1) - 10, 6), height: 4)
                    .offset(x: column * CGFloat(run.from) + 5, y: disc + 5 + CGFloat(run.lane) * 6)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }

    @ViewBuilder
    private func cell(_ i: Int) -> some View {
        let day = days[i]
        if day.n > 0 {
            let on = i == at
            let one = items.filter { $0.a == i && $0.b == i }
            Button { choose(i) } label: {
                VStack(spacing: 3) {
                    Text("\(day.n)")
                        .font(.body.monospacedDigit().weight(on || day.now == true ? .semibold : .regular))
                        .foregroundStyle(number(day, on))
                        .frame(width: disc, height: disc)
                        .background { face(day, on) }
                    Color.clear.frame(height: bars)
                    HStack(spacing: 3) {
                        ForEach(one.prefix(3)) { item in dot(item) }
                        if one.count > 3 || (day.hid ?? 0) > 0 {
                            Image(systemName: "plus").font(.system(size: 6, weight: .bold)).foregroundStyle(theme.muted)
                        }
                    }
                    .frame(height: 6)
                    .opacity(day.out == true ? 0.4 : 1)
                }
                .padding(.bottom, 2)
                .frame(maxWidth: .infinity)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title(i))
            .accessibilityValue(says(i))
            .accessibilityAddTraits(on ? [.isSelected] : [])
        } else {
            Color.clear.frame(maxWidth: .infinity).frame(height: disc)
        }
    }

    private func number(_ day: MonthDay, _ on: Bool) -> Color {
        if on { return theme.paper }
        if day.now == true { return theme.accent }
        return day.out == true ? theme.muted.opacity(0.55) : theme.ink
    }

    @ViewBuilder
    private func face(_ day: MonthDay, _ on: Bool) -> some View {
        if on {
            Circle().fill(day.now == true ? theme.accent : theme.ink)
        } else if let tint = Color(css: day.c) {
            Circle().fill(tint)
        }
    }

    @ViewBuilder
    private func dot(_ item: MonthItem) -> some View {
        let colour = Color(css: item.c) ?? theme.muted
        if item.open == true {
            Circle().strokeBorder(colour, lineWidth: 1.5).frame(width: 6, height: 6)
        } else {
            Circle().fill(colour).frame(width: 6, height: 6).opacity(item.struck == true ? 0.45 : 1)
        }
    }

    // MARK: words

    private static let long: DateFormatter = {
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate("EEEEMMMMd")
        return f
    }()

    private func title(_ i: Int) -> String {
        let parts = (days[i].d ?? "").split(separator: "-").compactMap { Int($0) }
        if parts.count == 3, parts[0] > 0, let date = Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) {
            return Self.long.string(from: date)
        }
        let dow = month.dow ?? []
        let day = dow.indices.contains(i % 7) ? "\(dow[i % 7]) " : ""
        return days[i].out == true || name.isEmpty ? "\(day)\(days[i].n)" : "\(day)\(days[i].n) \(name)"
    }

    private func wash(_ i: Int) -> String? { (month.washes ?? []).first { $0.a <= i && $0.b >= i }?.t }

    private func says(_ i: Int) -> String {
        let n = items.filter { $0.a <= i && $0.b >= i }.count + (days[i].hid ?? 0)
        return n == 0 ? "" : n == 1 ? "1 thing" : "\(n) things"
    }

    // MARK: the day's things

    private func seen(_ i: Int) -> [MonthItem] { items.filter { $0.a <= i && $0.b >= i && !($0.t.isEmpty && $0.s == nil) } }

    /// This day as it is now: what is read from behind "3 more" is good only
    /// until the page changes what is on it.
    private func place(_ i: Int) -> String {
        "\(token(i))|\(days[i].hid ?? 0)|\(seen(i).map { $0.t + ($0.s ?? "") }.joined(separator: "|"))"
    }

    /// In the page's own order, with what it hid put back where it goes.
    private func list(_ i: Int) -> [MonthItem] {
        var seen = seen(i)
        guard let all = behind[place(i)], !all.isEmpty else { return seen }
        let digits: (String?) -> String = { ($0 ?? "").prefix { $0.isNumber || $0 == ":" }.description }
        let whole = all.map { one -> MonthItem in
            if let at = seen.firstIndex(where: { $0.t == one.t && (one.s == nil || $0.s == nil || digits($0.s) == digits(one.s)) }) { return seen.remove(at: at) }
            return one
        }
        return whole + seen
    }

    /// Pages that once showed the rest of a day in a list are asked for it
    /// without a press from then on. One that never has might go elsewhere
    /// when its button is pressed, so the first time is left to a person.
    private func readRest(_ i: Int, asked: Bool) async {
        let known = "month-more:\(engine.path)"
        guard let more = days[i].more, asked || UserDefaults.standard.bool(forKey: known) else { return }
        let here = place(i)
        guard behind[here] == nil else { return }
        // A day passed over on the way to another is not worth the asking.
        if !asked { try? await Task.sleep(for: .milliseconds(160)); guard !Task.isCancelled else { return } }
        guard let json = await engine.act(more, "month-more") as? String,
              let rest = try? JSONDecoder().decode([MonthItem].self, from: Data(json.utf8)), !rest.isEmpty else { return }
        UserDefaults.standard.set(true, forKey: known)
        withAnimation(Motion.settle) { behind[here] = rest }
    }

    // MARK: moving

    private func choose(_ i: Int) {
        let day = days[i]
        withAnimation(Motion.colour) { chosen = token(i) }
        if month.tap == true {
            if let press = day.press { engine.press(press) }
            return
        }
        // A day of the month beside this one takes the page there.
        if day.out == true, day.d != nil { turn(i < days.count / 2 ? -1 : 1, keep: true) }
    }

    private func goToday(_ key: String) {
        if let i = days.firstIndex(where: { $0.now == true }), days[i].out != true {
            withAnimation(Motion.colour) { chosen = token(i) }
            return
        }
        chosen = nil
        Task { await engine.act(key, "month-to") }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 18)
            .onChanged { drag in
                guard turning == 0, month.prev != nil || month.next != nil else { return }
                let across = drag.translation.width
                guard abs(across) > abs(drag.translation.height) * 1.3 || carried != 0 else { return }
                // An end of the calendar gives a little and no more.
                let free = across < 0 ? month.next != nil : month.prev != nil
                if !reduceMotion { carried = free ? across : across * 0.2 }
            }
            .onEnded { drag in
                guard turning == 0 else { return }
                let across = drag.translation.width
                let thrown = drag.predictedEndTranslation.width
                let sideways = abs(across) > abs(drag.translation.height) * 1.3
                if sideways, abs(across) > width * 0.28 || (abs(thrown) > width * 0.5 && thrown * across > 0) {
                    turn(across < 0 ? 1 : -1)
                } else {
                    withAnimation(Motion.settle) { carried = 0 }
                }
            }
    }

    private func turn(_ by: Int, keep: Bool = false) {
        guard turning == 0, let key = by < 0 ? month.prev : month.next else {
            withAnimation(Motion.settle) { carried = 0 }
            return
        }
        let from = id
        if !keep { chosen = nil }
        turning = by
        withAnimation(Motion.settle) { if !reduceMotion { carried = -CGFloat(by) * width } }
        Task {
            await engine.act(key, "month-to")
            // A page with nowhere further to go leaves the month where it was.
            try? await Task.sleep(for: .milliseconds(1400))
            if turning != 0, id == from { turning = 0; withAnimation(Motion.settle) { carried = 0 } }
        }
    }

    /// The page has turned: the new month comes in from the side it was on.
    private func arrive() {
        guard turning != 0 else { carried = 0; return }
        if !reduceMotion { carried = CGFloat(turning) * width }
        withAnimation(reduceMotion ? Motion.crossfade : Motion.settle) {
            carried = 0
            turning = 0
        }
    }
}

// MARK: - The chosen day

private struct MonthDayList: View {
    let title: String
    let sub: String?
    let items: [MonthItem]
    /// How many the page still keeps behind its "3 more".
    let waiting: Int
    let day: MonthDay
    /// A press on the day's number takes the page to that day.
    let opens: Bool
    /// The page starts something new on a day pressed twice.
    let adds: Bool
    let engine: PageEngine
    var readRest: () -> Void
    @Environment(\.docTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: Space.s) {
            HStack(alignment: .firstTextBaseline, spacing: Space.s) {
                Text(title)
                    .font(.headline)
                    .foregroundStyle(theme.ink)
                    .accessibilityAddTraits(.isHeader)
                if let sub { Text(sub).font(.subheadline).foregroundStyle(theme.muted).lineLimit(1) }
                Spacer(minLength: Space.s)
                if opens, let press = day.press {
                    Button("Open day") { engine.press(press) }
                        .font(.subheadline)
                        .buttonStyle(.plain)
                        .foregroundStyle(theme.accent)
                        .frame(minHeight: 32)
                }
                if day.add != nil || adds {
                    Button { add() } label: { Image(systemName: "plus").font(.body.weight(.medium)).frame(width: 44, height: 32, alignment: .trailing).contentShape(.rect) }
                        .buttonStyle(.plain)
                        .foregroundStyle(theme.accent)
                        .accessibilityLabel("Add to this day")
                }
            }
            if items.isEmpty, waiting == 0 {
                Text("Nothing on this day")
                    .font(.subheadline)
                    .foregroundStyle(theme.muted)
                    .padding(.vertical, Space.s)
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                        if i > 0 { Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, 27) }
                        row(item)
                    }
                    if waiting > 0 {
                        if !items.isEmpty { Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, 27) }
                        Button(action: readRest) {
                            Text("\(waiting) more").foregroundStyle(theme.accent).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).padding(.leading, 27).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("month-rest")
                    }
                }
                .modifier(CardSurface())
            }
        }
        .animation(Motion.colour, value: title)
    }

    @ViewBuilder
    private func row(_ item: MonthItem) -> some View {
        if item.press == true {
            Button { open(item) } label: { face(item) }.buttonStyle(MonthRowButton()).accessibilityIdentifier("month-thing")
        } else {
            face(item)
        }
    }

    private func add() {
        if let add = day.add { engine.press(add) } else { Task { await engine.act(day.key, "month-new") } }
    }

    private func open(_ item: MonthItem) {
        Task {
            // One read from behind "3 more" goes by its words: its own button
            // went when the page's list was closed again.
            if let more = day.more, !isOnPage(item) { await engine.act(more, "month-hidden", item.key) } else { await engine.act(item.key, "month-press") }
        }
    }

    private func isOnPage(_ item: MonthItem) -> Bool { item.key.hasPrefix("m:") || item.key.range(of: #"^n\d+$"#, options: .regularExpression) != nil }

    private func face(_ item: MonthItem) -> some View {
        HStack(alignment: .center, spacing: Space.m) {
            bar(item)
            VStack(alignment: .leading, spacing: Space.hair) {
                Text(item.t.isEmpty ? item.s ?? "" : item.t)
                    .font(.body)
                    .strikethrough(item.struck == true, color: theme.muted)
                    .foregroundStyle(item.struck == true ? theme.muted : theme.ink)
                    .lineLimit(3)
                if let p = item.p { Text(p).font(.subheadline).foregroundStyle(theme.muted).lineLimit(2) }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: Space.s)
            if !item.t.isEmpty, let s = item.s {
                Text(s).font(.subheadline.monospacedDigit()).foregroundStyle(theme.muted).multilineTextAlignment(.trailing)
            }
        }
        .padding(.horizontal, Space.m)
        .padding(.vertical, Space.s)
        .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func bar(_ item: MonthItem) -> some View {
        let colour = Color(css: item.c) ?? theme.muted
        if item.open == true {
            Capsule().strokeBorder(colour, style: StrokeStyle(lineWidth: 1)).frame(width: 4, height: 28)
        } else {
            Capsule().fill(colour).frame(width: 4, height: 28).opacity(item.struck == true ? 0.45 : 1)
        }
    }
}

/// A row that answers in colour on the way down.
private struct MonthRowButton: ButtonStyle {
    @Environment(\.docTheme) private var theme
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(configuration.isPressed ? theme.ink.opacity(0.06) : .clear)
            .animation(Motion.press, value: configuration.isPressed)
    }
}

// MARK: - What a press opens

/// A menu, a dialog or a panel the page lays over itself, as a sheet. Putting
/// the sheet away closes it on the page too.
struct OpensOver: ViewModifier {
    let over: PageOver?
    let engine: PageEngine
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    /// What the sheet holds. It comes and goes with the page's own, and goes
    /// first when a thumb puts it away.
    @State private var up: PageOver?
    @State private var putAway: String?

    func body(content: Content) -> some View {
        content
            .sheet(item: Binding(get: { up }, set: { if $0 == nil { close() } })) { opened in
                OverSheet(opened: opened, over: over, engine: engine, close: close, openInPage: openInPage)
                    .environment(\.docTheme, theme)
                    .environment(\.pageEngine, engine)
                    .tint(theme.accent)
                    .preferredColorScheme(theme.scheme)
            }
            .onChange(of: over?.id, initial: true) {
                // A menu that opens a panel is one sheet whose words change.
                guard let over else { up = nil; return }
                if over.id != putAway, up == nil { up = over }
            }
    }

    private func close() {
        guard up != nil else { return }
        up = nil
        guard let over else { return }
        putAway = over.id
        Task { await engine.act(over.key, "over-close") }
    }
}

struct OverSheet: View {
    /// What it opened with, kept while the sheet slides away.
    let opened: PageOver
    /// What the page has open now.
    let over: PageOver?
    let engine: PageEngine
    var close: () -> Void
    var openInPage: (String?) -> Void
    @Environment(\.docTheme) private var theme
    @State private var last: PageOver?
    @State private var tall: CGFloat = 0

    private var shown: PageOver { over ?? last ?? opened }
    /// A menu: nothing in it but things to press.
    private var choices: [PageNode]? {
        let nodes = shown.nodes
        guard nodes.count >= 2, nodes.allSatisfy({ $0.k == "button" }) else { return nil }
        return nodes
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.m) {
                    if let choices {
                        menu(choices)
                    } else {
                        Blocks(nodes: shown.nodes, engine: engine, depth: 0, openInPage: openInPage)
                    }
                }
                .padding(.horizontal, Space.page)
                .padding(.top, Space.xs)
                .padding(.bottom, Space.xl)
                .frame(maxWidth: Space.measure, alignment: .leading)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 }
            }
            .background(theme.paper.ignoresSafeArea())
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(shown.t)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Close", systemImage: "xmark", action: close).labelStyle(.iconOnly)
                }
            }
        }
        // As tall as what it holds, when that is less than half the screen.
        .presentationDetents(tall > 0 && tall < 320 ? [.height(tall + 76)] : [.medium, .large])
        .presentationDragIndicator(.visible)
        .onChange(of: over?.id, initial: true) { if let over { last = over } }
    }

    private func menu(_ nodes: [PageNode]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(nodes.enumerated()), id: \.element.key) { i, node in
                if i > 0 { Rectangle().fill(theme.line).frame(height: 0.5).padding(.leading, Space.l) }
                Button { engine.press(node.key) } label: {
                    HStack {
                        Text(node.t ?? "").foregroundStyle(node.off == true ? theme.muted : theme.ink)
                        Spacer(minLength: Space.s)
                        if node.on == true { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(theme.accent) }
                    }
                    .padding(.horizontal, Space.l)
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .contentShape(.rect)
                }
                .buttonStyle(MonthRowButton())
                .disabled(node.off == true)
            }
        }
        .modifier(CardSurface())
    }
}

import SwiftUI
import UIKit

// Today: the day's page, drawn for the phone.
//
// The web page opens on one soft sheet in the painting's colour: the date and
// the sky, the day's title in the serif, the one to three things to do, and
// the day's hours. Everything else is a scroll below it. Today keeps that
// order and that sheet. A card of it opens the Drive tab; the whole of it is
// one tap further, and the page itself one more.
//
// The rows tick here as they tick there (POST /drive/day/tick files the same
// op the page's own check files), and what the page says is read live, so a
// row ticked on the web reads as ticked here.

// MARK: - The day's colours

/// The page's own palette, light and dark. Dark is pure grey under the
/// painting's accent, as the web page does it (a warm dark reads as mud).
struct DayLook {
    let paper: Color
    let sheet: Color
    let card: Color
    let ink: Color
    let muted: Color
    let faint: Color
    let line: Color
    let accent: Color

    static let darkPaper: UInt32 = 0x111113

    init(_ palette: DayPalette?) {
        guard let palette else {
            paper = Palette.paper
            sheet = Palette.accentSoft
            card = Palette.card
            ink = Palette.ink
            muted = Palette.muted
            faint = Palette.faint
            line = Palette.line
            accent = Palette.accentInk
            return
        }
        let light = palette.light
        let dark = palette.dark ?? [:]
        func ui(_ roles: [String: String], _ key: String, _ fallback: UIColor) -> UIColor { UIColor(css: roles[key]) ?? fallback }
        let lightPaper = ui(light, "bg", UIColor(hex: 0xFAFAF7))
        let lightInk = ui(light, "ink", UIColor(hex: 0x111111))
        let lightAccent = ui(light, "accent", UIColor(hex: 0x738698))
        let darkPaper = UIColor(hex: Self.darkPaper)
        let darkInk = ui(dark, "ink", UIColor(hex: 0xE8E6E1))
        let darkAccent = ui(dark, "accent", lightAccent)

        paper = Color(lightUI: lightPaper, darkUI: darkPaper)
        sheet = Color(lightUI: lightAccent.mixed(into: lightPaper, 0.15), darkUI: darkAccent.mixed(into: darkPaper, 0.17))
        card = Color(lightUI: ui(light, "panel", .white), darkUI: UIColor.white.mixed(into: darkPaper, 0.05))
        ink = Color(lightUI: lightInk, darkUI: darkInk)
        muted = Color(lightUI: ui(light, "muted", lightInk.withAlphaComponent(0.62)), darkUI: ui(dark, "muted", darkInk.withAlphaComponent(0.62)))
        faint = Color(lightUI: ui(light, "faint", lightInk.withAlphaComponent(0.4)), darkUI: ui(dark, "faint", darkInk.withAlphaComponent(0.4)))
        line = Color(lightUI: lightInk.mixed(into: lightPaper, 0.12), darkUI: darkInk.mixed(into: darkPaper, 0.12))
        accent = Color(lightUI: ui(light, "accentInk", lightAccent), darkUI: ui(dark, "accentInk", darkAccent))
    }
}

extension Color {
    init(lightUI: UIColor, darkUI: UIColor) {
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? darkUI : lightUI })
    }
}

extension UIColor {
    /// `amount` of this colour mixed into `base`.
    func mixed(into base: UIColor, _ amount: CGFloat) -> UIColor {
        var r1: CGFloat = 0, g1: CGFloat = 0, b1: CGFloat = 0, a1: CGFloat = 0
        var r2: CGFloat = 0, g2: CGFloat = 0, b2: CGFloat = 0, a2: CGFloat = 0
        getRed(&r1, green: &g1, blue: &b1, alpha: &a1)
        base.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        let t = max(0, min(1, amount))
        return UIColor(red: r2 + (r1 - r2) * t, green: g2 + (g1 - g2) * t, blue: b2 + (b1 - b2) * t, alpha: 1)
    }
}

// MARK: - The card at the top of Drive

/// The day's sheet, small: the title, the few things, today's hours. The head
/// opens Today; each row ticks.
struct TodayCard: View {
    let answer: DayAnswer
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var storyShown = false

    var body: some View {
        if let day = answer.day {
            let look = DayLook(day.palette)
            VStack(alignment: .leading, spacing: 0) {
                Button { openRoute(.today) } label: { head(day, look) }
                    .buttonStyle(.plain)
                if day.isToday {
                    rows(day, look)
                    let hours = day.hours("Today")
                    if !hours.isEmpty {
                        Rule(look: look)
                        HoursColumn(name: "Today", items: Array(hours.prefix(4)), look: look)
                            .padding(.vertical, 14)
                    }
                } else {
                    Rule(look: look)
                    Text(waiting)
                        .font(.subheadline)
                        .foregroundStyle(look.muted)
                        .padding(.vertical, 14)
                }
                Rule(look: look)
                Button {
                    storyShown = true
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "rectangle.stack")
                        Text("Read the day as a story")
                        Spacer(minLength: 0)
                    }
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(look.accent)
                    .padding(.vertical, 13)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 18)
            .background(look.sheet, in: .rect(cornerRadius: 24, style: .continuous))
            .padding(.vertical, 4)
            .fullScreenCover(isPresented: $storyShown) {
                DayStoryView(path: day.path ?? answer.path) { key in
                    if let path = day.path ?? answer.path { openRoute(.place(path, key)) }
                }
            }
        }
    }

    private var waiting: String {
        if answer.writing { return "Today’s page is being written now." }
        if let at = answer.atSpoken { return "Today’s page comes at \(at). This is the last one." }
        return "This is the last day’s page."
    }

    private func head(_ day: Day, _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Text(day.isToday ? (day.dateLine ?? "Today") : (day.dateLine ?? day.date))
                    .lineLimit(1)
                Spacer(minLength: 4)
                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(look.faint)
            }
            .font(.footnote)
            .foregroundStyle(look.muted)
            Text(day.title)
                .font(.system(.title2, design: .serif, weight: .semibold))
                .foregroundStyle(day.isToday ? look.ink : look.muted)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if let ear = day.ear, day.isToday {
                Text(ear)
                    .font(.subheadline)
                    .foregroundStyle(look.muted)
                    .lineLimit(2)
            }
        }
        .padding(.top, 16)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens Today")
    }

    @ViewBuilder
    private func rows(_ day: Day, _ look: DayLook) -> some View {
        if !day.focus.isEmpty {
            Rule(look: look)
            VStack(alignment: .leading, spacing: 10) {
                ForEach(day.focus.prefix(3)) { row in
                    TickRow(row: row, look: look, detail: false) { done in
                        Task { await session.tick(row, done: done) }
                    }
                }
            }
            .padding(.vertical, 14)
        }
    }
}

/// A hairline across the sheet, in the sheet's own ink.
private struct Rule: View {
    let look: DayLook
    var body: some View { Rectangle().fill(look.line).frame(height: 0.5) }
}

/// One of the day's rows: a ring to tick and its words. Ticked, the words
/// step back; nothing grows or bounces.
struct TickRow: View {
    let row: DayRow
    let look: DayLook
    var detail: Bool
    let tick: (Bool) -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Button {
                tick(!row.done)
            } label: {
                ZStack {
                    Circle()
                        .strokeBorder(row.done ? look.accent : look.ink.opacity(0.35), lineWidth: 1.5)
                    if row.done {
                        Circle().fill(look.accent).padding(0.5)
                        Image(systemName: "checkmark")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(.white)
                    }
                }
                .frame(width: 22, height: 22)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 6 }
                .frame(width: 30, height: 30)
                .contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .sensoryFeedback(.success, trigger: row.done) { _, done in done }
            .accessibilityLabel(row.done ? "Done: \(row.title)" : "Mark \(row.title) done")

            VStack(alignment: .leading, spacing: 4) {
                Text(row.title)
                    .font(.system(.body, design: .serif, weight: .medium))
                    .foregroundStyle(row.done ? look.muted : look.ink)
                    .strikethrough(row.done, color: look.faint)
                    .fixedSize(horizontal: false, vertical: true)
                if detail, let why = row.why, !why.isEmpty, !row.done {
                    Text(why)
                        .font(.subheadline)
                        .foregroundStyle(look.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if detail, let source = row.source, !row.done {
                    Text(source)
                        .font(.caption)
                        .foregroundStyle(look.faint)
                }
            }
            Spacer(minLength: 0)
        }
        .animation(.easeOut(duration: 0.18), value: row.done)
    }
}

/// A day's hours: the time in its own column, then a few words.
struct HoursColumn: View {
    let name: String
    let items: [DayHour]
    let look: DayLook

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(look.ink)
            Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 12, verticalSpacing: 5) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    GridRow {
                        Text(item.time.isEmpty ? "–" : item.time)
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(look.accent)
                            .gridColumnAlignment(.trailing)
                        Text(item.what)
                            .font(.subheadline)
                            .foregroundStyle(look.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Today, whole

struct TodayView: View {
    @Environment(DriveSession.self) private var session
    @Environment(\.openRoute) private var openRoute
    @State private var copied = false
    @State private var storyShown = false
    /// The days whose story has opened by itself once already this launch.
    @MainActor static var storyOpened: Set<String> = []

    var body: some View {
        let answer = session.dayAnswer
        let day = answer?.day
        let look = DayLook(day?.palette)
        ScrollViewReader { proxy in
        ScrollView {
            if let day {
                VStack(alignment: .leading, spacing: 28) {
                    sheet(day, answer, look)
                    if let push = day.push { pushCard(push, look) }
                    if let weather = day.brief?.weather { WeatherBlock(weather: weather, look: look).id("sky") }
                    if let front = day.brief?.front, !front.isEmpty { frontPage(front, day, look) }
                    if !day.todos.isEmpty { todos(day, look).id("todos") }
                    if let papers = day.brief?.papers, !papers.isEmpty { paperList(papers, look) }
                    if let ahead = day.brief?.ahead, !ahead.isEmpty { roadAhead(ahead, look) }
                    footer(day, look)
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 40)
                .frame(maxWidth: 680)
                .frame(maxWidth: .infinity)
            }
        }
        .task(id: day?.date) {
            // The screenshots CI takes start some of Today further down
            // (`-MarbleScreen today:sky`, `today:todos`).
            let screen = UserDefaults.standard.string(forKey: "MarbleScreen") ?? ""
            guard day != nil, screen.hasPrefix("today:") else { return }
            try? await Task.sleep(for: .milliseconds(300))
            proxy.scrollTo(String(screen.dropFirst(6)), anchor: .top)
        }
        }
        .background(look.paper.ignoresSafeArea())
        .overlay {
            if answer == nil && !session.loadedOnce {
                ProgressView()
            } else if day == nil {
                Quiet(title: "No day’s page yet", detail: "When your drive writes the day, it shows here.", symbol: "sun.horizon")
            }
        }
        .navigationTitle(day?.app ?? "Today")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if day != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { storyShown = true } label: { Image(systemName: "rectangle.stack") }
                        .accessibilityLabel("Read as a Story")
                }
            }
            if let path = day?.path ?? answer?.path {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { openRoute(.place(path, nil)) } label: { Image(systemName: "doc.richtext") }
                        .accessibilityLabel("Open the Whole Page")
                }
            }
        }
        .fullScreenCover(isPresented: $storyShown) {
            DayStoryView(path: day?.path ?? answer?.path) { key in
                if let path = day?.path ?? answer?.path { openRoute(.place(path, key)) }
            }
        }
        .refreshable { await session.refreshDay() }
        .task {
            await session.refreshDay()
            // The live page starts now, so the story is ready when asked for.
            if let path = session.dayAnswer?.day?.path ?? session.dayAnswer?.path, let client = session.client {
                _ = session.engines.engine(for: path, client: client)
            }
            // A day last read as a story opens as one, once.
            guard let day = session.dayAnswer?.day, day.isToday, !Self.storyOpened.contains(day.date) else { return }
            let asked = UserDefaults.standard.string(forKey: "MarbleScreen") == "story"
            if day.read == "story" || asked {
                Self.storyOpened.insert(day.date)
                storyShown = true
            }
        }
        .onAppear { Notifier.shared.cleared(thread: "today") }
    }

    // The sheet: date and sky, the title, the few things, the hours.
    private func sheet(_ day: Day, _ answer: DayAnswer?, _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Text(day.dateLine ?? day.date)
                    if let edition = day.edition { Text("·"); Text(edition) }
                }
                .font(.footnote)
                .foregroundStyle(look.muted)
                Text(day.title)
                    .font(.system(.largeTitle, design: .serif, weight: .semibold))
                    .foregroundStyle(look.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let ear = day.ear {
                    Text(ear)
                        .font(.subheadline)
                        .foregroundStyle(look.muted)
                }
                if !day.isToday, let answer {
                    Text(answer.writing ? "Today’s page is being written now." : answer.atSpoken.map { "Today’s page comes at \($0)." } ?? "This is the last day’s page.")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(look.accent)
                        .padding(.top, 2)
                }
                Button {
                    storyShown = true
                } label: {
                    Label("Read as a story", systemImage: "rectangle.stack")
                        .font(.subheadline.weight(.semibold))
                }
                .buttonStyle(.bordered)
                .buttonBorderShape(.capsule)
                .tint(look.accent)
                .padding(.top, 6)
            }
            .padding(.top, 22)
            .padding(.bottom, 18)

            if !day.focus.isEmpty {
                Rule(look: look)
                VStack(alignment: .leading, spacing: 16) {
                    ForEach(day.focus) { row in
                        TickRow(row: row, look: look, detail: true) { done in
                            Task { await session.tick(row, done: done) }
                        }
                    }
                }
                .padding(.vertical, 18)
            }

            let today = day.hours("Today")
            let tomorrow = day.hours("Tomorrow")
            if !today.isEmpty || !tomorrow.isEmpty {
                Rule(look: look)
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 24) {
                        if !today.isEmpty { HoursColumn(name: "Today", items: today, look: look).frame(minWidth: 150, alignment: .leading) }
                        if !tomorrow.isEmpty { HoursColumn(name: "Tomorrow", items: tomorrow, look: look).frame(minWidth: 150, alignment: .leading) }
                    }
                    VStack(alignment: .leading, spacing: 16) {
                        if !today.isEmpty { HoursColumn(name: "Today", items: today, look: look) }
                        if !tomorrow.isEmpty { HoursColumn(name: "Tomorrow", items: tomorrow, look: look) }
                    }
                }
                .padding(.vertical, 18)
            }
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(look.sheet, in: .rect(cornerRadius: 28, style: .continuous))
    }

    private func heading(_ text: String, _ look: DayLook) -> some View {
        Text(text)
            .font(.system(.title3, design: .serif, weight: .semibold))
            .foregroundStyle(look.ink)
            .accessibilityAddTraits(.isHeader)
    }

    // The draft to push: words to send, so they copy in one press.
    private func pushCard(_ push: DayPush, _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("Push one thing forward", look)
            VStack(alignment: .leading, spacing: 10) {
                Text(push.title)
                    .font(.system(.headline, design: .serif))
                    .foregroundStyle(look.ink)
                    .fixedSize(horizontal: false, vertical: true)
                if let body = push.body, !body.isEmpty {
                    Text(body)
                        .font(.callout)
                        .foregroundStyle(look.ink.opacity(0.86))
                        .fixedSize(horizontal: false, vertical: true)
                        .textSelection(.enabled)
                    HStack(spacing: 16) {
                        Button {
                            UIPasteboard.general.string = body
                            copied = true
                        } label: {
                            Label(copied ? "Copied" : "Copy the Draft", systemImage: copied ? "checkmark" : "doc.on.doc")
                        }
                        ShareLink(item: body) { Label("Share", systemImage: "square.and.arrow.up") }
                    }
                    .font(.subheadline.weight(.medium))
                    .tint(look.accent)
                    .sensoryFeedback(.success, trigger: copied) { _, now in now }
                    .padding(.top, 2)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
    }

    // The front page's first stories: the lead in larger words, the rest a line each.
    private func frontPage(_ stories: [DayStory], _ day: Day, _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("Front page", look)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(stories.enumerated()), id: \.offset) { index, story in
                    if index > 0 { Rule(look: look) }
                    StoryRow(story: story, lead: index == 0, look: look) {
                        if let path = day.path { openRoute(.document(path)) }
                    }
                    .padding(.vertical, 12)
                }
            }
            .padding(.horizontal, 16)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
    }

    private func todos(_ day: Day, _ look: DayLook) -> some View {
        let open = day.todos.filter { !$0.done }
        let done = day.todos.filter(\.done)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                heading("To-dos", look)
                Spacer()
                if !done.isEmpty {
                    Text("\(done.count) done")
                        .font(.footnote)
                        .foregroundStyle(look.muted)
                }
            }
            VStack(alignment: .leading, spacing: 14) {
                ForEach(open + done) { row in
                    TickRow(row: row, look: look, detail: true) { isDone in
                        Task { await session.tick(row, done: isDone) }
                    }
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
    }

    private func paperList(_ papers: [DayPaper], _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("Papers", look)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(papers.enumerated()), id: \.offset) { index, paper in
                    if index > 0 { Rule(look: look) }
                    PaperRow(paper: paper, look: look).padding(.vertical, 12)
                }
            }
            .padding(.horizontal, 16)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
    }

    private func roadAhead(_ dates: [DayDate], _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("The road ahead", look)
            Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 14, verticalSpacing: 8) {
                ForEach(dates, id: \.self) { item in
                    GridRow {
                        Text(Self.shortDate(item.date))
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(look.accent)
                        Text(item.label)
                            .font(.subheadline)
                            .foregroundStyle(look.ink)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
    }

    private func footer(_ day: Day, _ look: DayLook) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if !day.rest.isEmpty {
                Text("Also on the page: \(day.rest.joined(separator: ", ")).")
                    .font(.footnote)
                    .foregroundStyle(look.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let path = day.path {
                Button { openRoute(.place(path, nil)) } label: {
                    Label("Open the Whole Page", systemImage: "doc.richtext")
                        .font(.body.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.bordered)
                .tint(look.accent)
            }
        }
    }

    static func weekday(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let date = f.date(from: ymd) else { return ymd }
        return date.formatted(.dateTime.weekday(.abbreviated))
    }

    static func shortDate(_ ymd: String) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        guard let date = f.date(from: ymd) else { return ymd }
        return date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
    }
}

/// A story from the front page. One with an address opens it; one without
/// opens the page, where the story is.
private struct StoryRow: View {
    let story: DayStory
    let lead: Bool
    let look: DayLook
    let openPage: () -> Void
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button {
            if let url = story.url.flatMap(URL.init(string:)) { openURL(url) } else { openPage() }
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                if let kicker = story.kicker {
                    Text(kicker)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(look.accent)
                }
                Text(story.head)
                    .font(.system(lead ? .title3 : .body, design: .serif, weight: .semibold))
                    .foregroundStyle(look.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let dek = story.dek, lead || dek.count < 140 {
                    Text(dek)
                        .font(.subheadline)
                        .foregroundStyle(look.muted)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

private struct PaperRow: View {
    let paper: DayPaper
    let look: DayLook
    @Environment(\.openURL) private var openURL

    var body: some View {
        if let url = paper.url.flatMap(URL.init(string:)) {
            Button { openURL(url) } label: { words }
                .buttonStyle(.plain)
        } else {
            words
        }
    }

    private var words: some View {
            VStack(alignment: .leading, spacing: 4) {
                Text(paper.title)
                    .font(.system(.body, design: .serif, weight: .semibold))
                    .foregroundStyle(look.ink)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if let authors = paper.authors, !authors.isEmpty {
                    Text(authors.joined(separator: ", ") + ((paper.more ?? 0) > 0 ? " and \(paper.more!) more" : ""))
                        .font(.footnote)
                        .foregroundStyle(look.muted)
                        .lineLimit(2)
                }
                if let why = paper.why {
                    Text(why)
                        .font(.subheadline)
                        .foregroundStyle(look.ink.opacity(0.8))
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
    }
}

/// The sky: now, the day's high and low, and the days after.
struct WeatherBlock: View {
    let weather: DayWeather
    let look: DayLook

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(weather.city.map { "The sky in \($0)" } ?? "The sky")
                .font(.system(.title3, design: .serif, weight: .semibold))
                .foregroundStyle(look.ink)
                .accessibilityAddTraits(.isHeader)
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center, spacing: 14) {
                    Image(systemName: Self.symbol(weather.sky))
                        .symbolRenderingMode(.multicolor)
                        .font(.system(size: 34))
                    VStack(alignment: .leading, spacing: 2) {
                        if let now = weather.now {
                            Text("\(Int(now.rounded()))°")
                                .font(.system(size: 34, weight: .light, design: .rounded).monospacedDigit())
                                .foregroundStyle(look.ink)
                        }
                        Text(line)
                            .font(.subheadline)
                            .foregroundStyle(look.muted)
                    }
                    Spacer()
                }
                if let days = weather.days, !days.isEmpty {
                    Rectangle().fill(look.line).frame(height: 0.5)
                    Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 8) {
                        ForEach(days, id: \.self) { d in
                            GridRow {
                                Text(TodayView.weekday(d.date))
                                    .font(.subheadline)
                                    .foregroundStyle(look.ink)
                                Image(systemName: Self.symbol(d.sky))
                                    .symbolRenderingMode(.multicolor)
                                    .frame(width: 24)
                                Text(d.label ?? "")
                                    .font(.subheadline)
                                    .foregroundStyle(look.muted)
                                    .lineLimit(1)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                Text([d.lo, d.hi].compactMap { $0.map { "\(Int($0.rounded()))°" } }.joined(separator: " – "))
                                    .font(.subheadline.monospacedDigit())
                                    .foregroundStyle(look.ink)
                            }
                        }
                    }
                }
            }
            .padding(16)
            .background(look.card, in: .rect(cornerRadius: 16, style: .continuous))
        }
        .accessibilityElement(children: .contain)
    }

    private var line: String {
        var parts: [String] = []
        if let label = weather.label { parts.append(label) }
        if let hi = weather.hi, let lo = weather.lo { parts.append("high \(Int(hi.rounded()))°, low \(Int(lo.rounded()))°") }
        if let rain = weather.rain, rain >= 20 { parts.append("\(Int(rain))% rain") }
        return parts.joined(separator: " · ")
    }

    static func symbol(_ sky: String?) -> String {
        switch sky ?? "" {
        case "clear": return "sun.max.fill"
        case "clear-night": return "moon.stars.fill"
        case "partly": return "cloud.sun.fill"
        case "fog": return "cloud.fog.fill"
        case "rain": return "cloud.rain.fill"
        case "snow": return "cloud.snow.fill"
        case "storm": return "cloud.bolt.rain.fill"
        default: return "cloud.fill"
        }
    }
}

import SwiftUI
import UIKit
import WebKit

// Today, read as a story: the day as full screens, one thought to a screen,
// in the day's own colours. Tap the right of a screen to go on and the left
// to go back, or swipe; a screen that holds more than the glass scrolls.
//
// The story is read off the live day page (native.js readStory), so it is
// the page as it is now: a row ticked on the web is ticked here, and a tick
// or a note here is pressed and typed on the page's own controls, so the
// page files it the way it always does. Until the page is open, the story is
// the drive's summary of the day, so it opens at once. Rows, papers, stories
// from the news, the draft to push and the painting are drawn natively;
// anything else the day holds (the projects, the calendar, a season, a shape
// it grew) is shown as itself, in the page's own styles, and opens in the
// page for its controls.

struct DayStoryView: View {
    let path: String?
    /// Opens the page itself, at a component, once the story has closed.
    var openPage: (String?) -> Void = { _ in }

    @Environment(DriveSession.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var engine: PageEngine?
    @State private var current: String? = "cover"
    @State private var lastComp: String?
    @State private var editing: StoryUnit?
    @State private var refresh: Task<Void, Never>?
    @State private var filed = false

    private var day: Day? { session.dayAnswer?.day }
    private var look: DayLook { DayLook(day?.palette) }
    private var story: DayStoryTree? { engine?.story }
    private var screens: [StoryScreen] {
        if let story, !story.sections.isEmpty { return StoryScreen.pack(story.sections) }
        if let day { return StoryScreen.pack(StoryScreen.sections(from: day)) }
        return [StoryScreen(id: "cover", kind: .cover), StoryScreen(id: "end", kind: .end)]
    }

    var body: some View {
        let list = screens
        let at = list.firstIndex { $0.id == current } ?? 0
        ZStack {
            if let engine {
                // The live page, running under the story's paper at full
                // size, so it lays out as a phone's page does and is never seen.
                WebLayer(webView: engine.webView)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .ignoresSafeArea()
            }
            look.paper.ignoresSafeArea()
            VStack(spacing: 0) {
                chrome(list, at)
                ScrollView(.horizontal) {
                    LazyHStack(spacing: 0) {
                        ForEach(list) { screen in
                            StoryPage(
                                screen: screen,
                                count: list.count,
                                story: story,
                                day: day,
                                look: look,
                                engine: engine,
                                go: { step($0, in: list) },
                                edit: { editing = $0 },
                                finish: { readAsPage() },
                                restart: { withAnimation(Motion.settle) { current = list.first?.id } }
                            )
                            .containerRelativeFrame([.horizontal, .vertical])
                            .id(screen.id)
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $current)
                .scrollIndicators(.hidden)
                foot(list[min(at, list.count - 1)])
            }
        }
        .environment(\.docTheme, DocTheme(paper: look.paper, card: look.card, ink: look.ink, muted: look.muted, line: look.line, accent: look.accent, dark: false))
        .tint(look.accent)
        .sensoryFeedback(.selection, trigger: current)
        .onChange(of: current) { _, now in
            if let comp = list.first(where: { $0.id == now })?.comp { lastComp = comp }
        }
        .onChange(of: list.map(\.id)) { _, ids in
            // The live page arrived: stay with what was being read.
            guard let current, !ids.contains(current) else { return }
            self.current = screens.first(where: { $0.comp != nil && $0.comp == lastComp })?.id ?? ids.first
        }
        .onChange(of: engine?.storyRevision) { _, _ in
            if !filed, let engine, let story = engine.story {
                filed = true
                if story.read != "story" { engine.readAs("story") }
            }
            // What changed on the page shows on Today too, a moment later.
            refresh?.cancel()
            refresh = Task {
                try? await Task.sleep(for: .seconds(1.5))
                guard !Task.isCancelled else { return }
                await session.refreshDay()
            }
        }
        .sheet(item: $editing) { unit in
            StoryNoteEditor(unit: unit) { text in
                if let key = unit.noteKey, let engine { Task { await engine.act(key, "text", text) } }
            }
            .presentationDetents([.medium, .large])
        }
        .task {
            attach()
            // CI's pictures can start some way into the story (`-MarbleStoryAt 3`).
            let start = UserDefaults.standard.integer(forKey: "MarbleStoryAt")
            guard start > 0 else { return }
            try? await Task.sleep(for: .seconds(3))
            let list = screens
            current = list[min(start, list.count - 1)].id
        }
    }

    private func attach() {
        guard engine == nil, let path = path ?? session.dayAnswer?.path, let client = session.client else { return }
        let engine = session.engines.engine(for: path, client: client)
        engine.wantStory()
        self.engine = engine
    }

    private func step(_ by: Int, in list: [StoryScreen]) {
        let at = list.firstIndex { $0.id == current } ?? 0
        let to = at + by
        guard list.indices.contains(to) else {
            if to >= list.count { dismiss() }
            return
        }
        withAnimation(Motion.settle) { current = list[to].id }
    }

    private func readAsPage() {
        engine?.readAs("page")
        dismiss()
    }

    // MARK: chrome

    private func chrome(_ list: [StoryScreen], _ at: Int) -> some View {
        let screen = list[min(at, list.count - 1)]
        return VStack(spacing: 10) {
            HStack(spacing: 3) {
                ForEach(list.indices, id: \.self) { i in
                    Capsule()
                        .fill(i <= at ? look.accent : look.line)
                        .frame(height: 2.5)
                }
            }
            .animation(Motion.settle, value: at)
            .accessibilityHidden(true)
            HStack(spacing: 8) {
                Circle()
                    .fill(Color(css: screen.cat) ?? look.accent)
                    .frame(width: 8, height: 8)
                Text(label(screen))
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(look.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text("\(at + 1) / \(list.count)")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(look.faint)
                    .accessibilityLabel("Screen \(at + 1) of \(list.count)")
                Button {
                    dismiss()
                } label: {
                    Image(systemName: "xmark")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(look.muted)
                        .frame(width: 40, height: 36)
                        .contentShape(.rect)
                }
                .accessibilityLabel("Close the story")
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 4)
    }

    private func label(_ screen: StoryScreen) -> String {
        switch screen.kind {
        case .cover: return "Today"
        case .end: return "The end"
        case .units: return screen.label
        }
    }

    @ViewBuilder
    private func foot(_ screen: StoryScreen) -> some View {
        if screen.kind == .units, engine?.story != nil || path != nil {
            Button {
                let place = screen.units.count == 1 ? screen.units[0].key : screen.place
                dismiss()
                openPage(place?.hasPrefix("m:") == true ? place : nil)
            } label: {
                Label("Open in the page", systemImage: "chevron.up")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(look.muted)
                    .padding(.horizontal, 14)
                    .frame(height: 40)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .frame(maxWidth: .infinity)
            .padding(.bottom, 2)
        } else {
            Color.clear.frame(height: 42)
        }
    }
}

// MARK: - A screen

private struct StoryPage: View {
    let screen: StoryScreen
    let count: Int
    let story: DayStoryTree?
    let day: Day?
    let look: DayLook
    let engine: PageEngine?
    var go: (Int) -> Void
    var edit: (StoryUnit) -> Void
    var finish: () -> Void
    var restart: () -> Void

    var body: some View {
        GeometryReader { geo in
            ScrollView(.vertical) {
                content
                    .padding(.horizontal, 22)
                    .padding(.vertical, 18)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity, minHeight: geo.size.height, alignment: screen.kind == .units ? .top : .center)
            }
            .scrollBounceBehavior(.basedOnSize)
            .contentShape(.rect)
            .onTapGesture(coordinateSpace: .local) { point in
                go(point.x < geo.size.width * 0.35 ? -1 : 1)
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        switch screen.kind {
        case .cover:
            StoryCover(story: story, day: day, look: look, count: count)
        case .end:
            StoryEnd(colophon: story?.colophon, look: look, finish: finish, restart: restart)
        case .units:
            VStack(alignment: .leading, spacing: 22) {
                ForEach(Array(screen.units.enumerated()), id: \.element.id) { index, unit in
                    if index > 0 { Rectangle().fill(look.line).frame(height: 0.5) }
                    StoryUnitView(unit: unit, alone: screen.units.count == 1, story: story, day: day, look: look, engine: engine, edit: edit)
                }
            }
        }
    }
}

private struct StoryCover: View {
    let story: DayStoryTree?
    let day: Day?
    let look: DayLook
    let count: Int

    private var painting: String? {
        story?.sections.first { $0.comp == "art" }?.units.first?.art?.img
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let painting {
                StoryImage(src: painting, fit: true)
                    .frame(maxWidth: .infinity, maxHeight: 280, alignment: .leading)
                    .clipShape(.rect(cornerRadius: 6, style: .continuous))
                    .padding(.bottom, 8)
            }
            HStack(spacing: 6) {
                Text(story?.dateLine ?? day?.dateLine ?? day?.date ?? "Today")
                if let edition = story?.edition ?? day?.edition { Text("·"); Text(edition) }
            }
            .font(.footnote.weight(.medium))
            .foregroundStyle(look.muted)
            Text(story?.title ?? day?.title ?? "Today")
                .font(.system(size: 38, weight: .semibold))
                .tracking(Tracking.display)
                .foregroundStyle(look.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let summary = story?.summary ?? day?.summary {
                Text(summary)
                    .font(.system(.title3))
                    .foregroundStyle(look.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let ear = story?.ear ?? day?.ear {
                Text(ear)
                    .font(.subheadline)
                    .foregroundStyle(look.muted)
            }
            Text("\(count) screens")
                .font(.footnote.monospacedDigit())
                .foregroundStyle(look.faint)
                .padding(.top, 6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct StoryEnd: View {
    let colophon: String?
    let look: DayLook
    var finish: () -> Void
    var restart: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("That’s your day.")
                .font(.system(.largeTitle, weight: .semibold))
                .tracking(Tracking.display)
                .foregroundStyle(look.ink)
            if let colophon {
                Text(colophon)
                    .font(.subheadline)
                    .foregroundStyle(look.muted)
            }
            HStack(spacing: 10) {
                Button("Read as a page", action: finish)
                Button("Start over", action: restart)
            }
            .buttonStyle(.bordered)
            .tint(look.accent)
            .padding(.top, 6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - The units

private struct StoryUnitView: View {
    let unit: StoryUnit
    let alone: Bool
    let story: DayStoryTree?
    let day: Day?
    let look: DayLook
    let engine: PageEngine?
    var edit: (StoryUnit) -> Void

    var body: some View {
        switch unit.kind {
        case "row":
            StoryRow(unit: unit, alone: alone, look: look, engine: engine, edit: edit)
        case "paper":
            StoryPaper(unit: unit, alone: alone, look: look, engine: engine)
        case "news":
            StoryNews(unit: unit, alone: alone, look: look, engine: engine)
        default:
            whole
        }
    }

    @ViewBuilder
    private var whole: some View {
        switch unit.comp ?? "" {
        case "push":
            if let push = unit.push { StoryPushView(push: push, look: look, engine: engine) }
        case "art":
            if let art = unit.art { StoryArtView(art: art, look: look) }
        case "weather":
            if let weather = day?.brief?.weather {
                WeatherBlock(weather: weather, look: look)
            } else {
                clip
            }
        case "dates":
            if let ahead = day?.brief?.ahead { StoryDates(dates: ahead, look: look) }
        default:
            clip
        }
    }

    @ViewBuilder
    private var clip: some View {
        if let html = unit.html, let engine {
            PageClip(html: html, story: story, style: engine.storyStyle, sprites: engine.storySprites, base: engine.webView.url)
        } else if let text = unit.text {
            Text(text)
                .font(.body)
                .foregroundStyle(look.ink)
        }
    }
}

/// A row of the day: a ring to tick, its words, the note under it. Ticking
/// presses the page's own check; the note is typed into the page's own note.
private struct StoryRow: View {
    let unit: StoryUnit
    let alone: Bool
    let look: DayLook
    let engine: PageEngine?
    var edit: (StoryUnit) -> Void

    @Environment(DriveSession.self) private var session
    @State private var pending: Bool?

    private var done: Bool { pending ?? unit.done ?? false }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            Button(action: tick) {
                ZStack {
                    Circle().strokeBorder(done ? look.accent : look.ink.opacity(0.35), lineWidth: 1.6)
                    if done {
                        Circle().fill(look.accent).padding(0.5)
                        Image(systemName: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(.white)
                    }
                }
                .frame(width: 26, height: 26)
                .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 7 }
                .frame(width: 34, height: 34)
                .contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .disabled(!unit.live && unit.rowId == nil)
            .sensoryFeedback(.success, trigger: done) { _, now in now }
            .accessibilityLabel(done ? "Done: \(unit.title ?? "")" : "Mark \(unit.title ?? "") done")

            VStack(alignment: .leading, spacing: 9) {
                Text(unit.title ?? "")
                    .font(.system(alone ? .title2 : .title3, weight: .semibold))
                    .tracking(Tracking.title)
                    .foregroundStyle(done ? look.muted : look.ink)
                    .strikethrough(done, color: look.faint)
                    .fixedSize(horizontal: false, vertical: true)
                if let why = unit.why, !done || alone {
                    Text(why)
                        .font(.body)
                        .foregroundStyle(look.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let note = unit.note, !note.isEmpty {
                    Text(Self.linked(note))
                        .font(.callout)
                        .foregroundStyle(look.ink)
                        .tint(look.accent)
                        .textSelection(.enabled)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(look.card, in: .rect(cornerRadius: 12, style: .continuous))
                        .fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 16) {
                    if let source = unit.source {
                        Text(source)
                            .font(.caption)
                            .foregroundStyle(look.faint)
                    }
                    Spacer(minLength: 0)
                    if unit.noteKey != nil, unit.noteEdit == true {
                        Button {
                            edit(unit)
                        } label: {
                            Label(unit.note?.isEmpty == false ? "Edit note" : "Add a note", systemImage: "square.and.pencil")
                        }
                        .font(.footnote.weight(.medium))
                        .buttonStyle(.borderless)
                    }
                    StoryActs(unit: unit, engine: engine)
                }
            }
        }
        .onChange(of: unit.done) { _, _ in pending = nil }
    }

    private func tick() {
        let next = !done
        pending = next
        if unit.live, let engine {
            Task { await engine.act(unit.key, "press-in", ".chk, [data-act=\"done\"]") }
        } else if let id = unit.rowId {
            Task { await session.tick(DayRow(id: id, title: unit.title ?? "", done: !next), done: next) }
        }
    }

    /// The note's words, with its addresses made into links.
    static func linked(_ text: String) -> AttributedString {
        var out = AttributedString(text)
        guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else { return out }
        let ns = text as NSString
        for match in detector.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            guard let url = match.url, let range = Range(match.range, in: text), let at = Range(range, in: out) else { continue }
            out[at].link = url
        }
        return out
    }
}

/// What a row, a paper or a story offers beyond its tick: pin it, snooze it,
/// more or less like it, save it. Each presses the page's own button.
private struct StoryActs: View {
    let unit: StoryUnit
    let engine: PageEngine?

    private var acts: [StoryAct] { (unit.acts ?? []).filter { $0.name != "done" && !$0.name.isEmpty } }

    var body: some View {
        if unit.live, let engine, !acts.isEmpty {
            Menu {
                ForEach(acts, id: \.self) { act in
                    Button {
                        Task { await engine.act(unit.key, "press-in", "[data-act=\"\(act.name)\"]") }
                    } label: {
                        Label(Self.name(act), systemImage: Self.symbol(act.name))
                    }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.body.weight(.semibold))
                    .frame(width: 34, height: 28)
                    .contentShape(.rect)
            }
            .accessibilityLabel("More for this")
        }
    }

    static func name(_ act: StoryAct) -> String {
        switch act.name {
        case "pin": return "Pin"
        case "snooze": return "Snooze to tomorrow"
        case "up": return "More like this"
        case "down": return "Less like this"
        case "save": return "Save to reading list"
        default: return act.t ?? act.name.capitalized
        }
    }

    static func symbol(_ name: String) -> String {
        switch name {
        case "pin": return "pin"
        case "snooze": return "moon.zzz"
        case "up": return "hand.thumbsup"
        case "down": return "hand.thumbsdown"
        case "save": return "bookmark"
        default: return "circle"
        }
    }
}

private struct StoryPaper: View {
    let unit: StoryUnit
    let alone: Bool
    let look: DayLook
    let engine: PageEngine?
    @Environment(\.openURL) private var openURL
    @State private var abstractShown = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let img = unit.img {
                StoryImage(src: img)
                    .frame(height: alone ? 190 : 120)
                    .frame(maxWidth: .infinity)
                    .clipShape(.rect(cornerRadius: 12, style: .continuous))
            }
            if let meta = unit.meta {
                Text(meta)
                    .font(.caption.monospaced())
                    .foregroundStyle(look.muted)
            }
            Text(unit.title ?? "")
                .font(.system(alone ? .title2 : .title3, weight: .semibold))
                .tracking(Tracking.title)
                .foregroundStyle(look.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let authors = unit.authors, !authors.isEmpty {
                Text(authors.joined(separator: ", ") + ((unit.more ?? 0) > 0 ? " and \(unit.more ?? 0) more" : ""))
                    .font(.footnote)
                    .foregroundStyle(look.muted)
                    .lineLimit(alone ? 3 : 1)
            }
            if let why = unit.why {
                Text(why)
                    .font(.body)
                    .foregroundStyle(look.ink.opacity(0.86))
                    .fixedSize(horizontal: false, vertical: true)
            }
            if alone, let abstract = unit.abstract {
                DisclosureGroup("Abstract", isExpanded: $abstractShown) {
                    Text(abstract)
                        .font(.callout)
                        .foregroundStyle(look.muted)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 6)
                }
                .font(.subheadline.weight(.medium))
            }
            HStack(spacing: 16) {
                if let url = unit.url.flatMap(URL.init(string:)) {
                    Button { openURL(url) } label: { Label("Read the paper", systemImage: "arrow.up.right") }
                        .font(.footnote.weight(.semibold))
                        .buttonStyle(.borderless)
                }
                Spacer(minLength: 0)
                StoryActs(unit: unit, engine: engine)
            }
        }
    }
}

private struct StoryNews: View {
    let unit: StoryUnit
    let alone: Bool
    let look: DayLook
    let engine: PageEngine?
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if alone, let img = unit.img {
                StoryImage(src: img)
                    .frame(height: 200)
                    .frame(maxWidth: .infinity)
                    .clipShape(.rect(cornerRadius: 12, style: .continuous))
            }
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    if let meta = unit.meta ?? unit.label {
                        Text(meta)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(look.accent)
                    }
                    Text(unit.title ?? "")
                        .font(.system(alone ? .title2 : .title3, weight: .semibold))
                        .tracking(Tracking.title)
                        .foregroundStyle(look.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !alone, let img = unit.img {
                    Spacer(minLength: 0)
                    StoryImage(src: img)
                        .frame(width: 72, height: 72)
                        .clipShape(.rect(cornerRadius: 10, style: .continuous))
                }
            }
            if let why = unit.why {
                Text(why)
                    .font(.body)
                    .foregroundStyle(look.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 16) {
                if let url = unit.url.flatMap(URL.init(string:)) {
                    Button { openURL(url) } label: { Label("Read it", systemImage: "arrow.up.right") }
                        .font(.footnote.weight(.semibold))
                        .buttonStyle(.borderless)
                }
                Spacer(minLength: 0)
                StoryActs(unit: unit, engine: engine)
            }
        }
    }
}

/// The draft to push: words to send, so they copy in one press, and change
/// in place when the page lets them.
private struct StoryPushView: View {
    let push: StoryPush
    let look: DayLook
    let engine: PageEngine?
    @State private var copied = false
    @State private var editing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(push.title)
                .font(.system(.title2, weight: .semibold))
                .tracking(Tracking.title)
                .foregroundStyle(look.ink)
                .fixedSize(horizontal: false, vertical: true)
            if !push.body.isEmpty {
                Text(push.body)
                    .font(.body)
                    .foregroundStyle(look.ink.opacity(0.88))
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 18) {
                    Button {
                        UIPasteboard.general.string = push.body
                        copied = true
                    } label: {
                        Label(copied ? "Copied" : "Copy the draft", systemImage: copied ? "checkmark" : "doc.on.doc")
                    }
                    ShareLink(item: push.body) { Label("Share", systemImage: "square.and.arrow.up") }
                    if push.bodyEdit == true, push.bodyKey != nil, engine != nil {
                        Button { editing = true } label: { Label("Edit", systemImage: "square.and.pencil") }
                    }
                }
                .font(.subheadline.weight(.medium))
                .sensoryFeedback(.success, trigger: copied) { _, now in now }
            }
        }
        .sheet(isPresented: $editing) {
            StoryNoteEditor(title: "The draft", text: push.body) { text in
                if let key = push.bodyKey, let engine { Task { await engine.act(key, "text", text) } }
            }
            .presentationDetents([.large])
        }
    }
}

/// The day's painting, its name, and the colours the day takes from it.
private struct StoryArtView: View {
    let art: StoryArt
    let look: DayLook

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let img = art.img {
                StoryImage(src: img, fit: true)
                    .frame(maxWidth: .infinity)
                    .clipShape(.rect(cornerRadius: 6, style: .continuous))
            }
            if let credit = art.credit, !credit.isEmpty {
                Text(credit)
                    .font(.system(.body).italic())
                    .foregroundStyle(look.ink)
            }
            if let swatches = art.swatches, !swatches.isEmpty {
                HStack(spacing: 10) {
                    ForEach(swatches, id: \.self) { hex in
                        VStack(spacing: 5) {
                            Circle()
                                .fill(Color(css: hex) ?? look.line)
                                .frame(width: 34, height: 34)
                                .overlay(Circle().strokeBorder(look.line, lineWidth: 0.5))
                            Text(hex)
                                .font(.caption2.monospaced())
                                .foregroundStyle(look.faint)
                        }
                    }
                }
                if let name = art.name {
                    Text(name)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(look.muted)
                }
            }
        }
    }
}

private struct StoryDates: View {
    let dates: [DayDate]
    let look: DayLook

    var body: some View {
        Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 14, verticalSpacing: 12) {
            ForEach(dates, id: \.self) { item in
                GridRow {
                    Text(TodayView.shortDate(item.date))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(look.accent)
                    Text(item.label)
                        .font(.system(.title3))
                        .foregroundStyle(look.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

/// A note or a draft, written in a sheet and typed into the page's own
/// element when saved, so the page files it.
struct StoryNoteEditor: View {
    var title = "Note"
    @State var text: String
    let save: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool

    init(unit: StoryUnit, save: @escaping (String) -> Void) {
        self.title = unit.title ?? "Note"
        self._text = State(initialValue: unit.note ?? "")
        self.save = save
    }

    init(title: String, text: String, save: @escaping (String) -> Void) {
        self.title = title
        self._text = State(initialValue: text)
        self.save = save
    }

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .font(.body)
                .focused($focused)
                .scrollContentBackground(.hidden)
                .padding(.horizontal, 16)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel", role: .cancel) { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            save(text.trimmingCharacters(in: .whitespacesAndNewlines))
                            dismiss()
                        }
                        .fontWeight(.semibold)
                    }
                }
        }
        .onAppear { focused = true }
    }
}

// MARK: - Pictures

/// A picture from the page: most arrive inside it, as data; the rest by address.
struct StoryImage: View {
    let src: String
    var fit = false
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: fit ? .fit : .fill)
            } else {
                Rectangle().fill(Color.secondary.opacity(0.12))
            }
        }
        .task(id: src) { image = await StoryImage.load(src) }
        .accessibilityHidden(true)
    }

    @MainActor static let cache = NSCache<NSString, UIImage>()

    static func load(_ src: String) async -> UIImage? {
        let key = NSString(string: String(src.count) + String(src.prefix(96)) + String(src.suffix(64)))
        if let hit = await MainActor.run(body: { cache.object(forKey: key) }) { return hit }
        let image: UIImage? = await Task.detached(priority: .userInitiated) {
            if src.hasPrefix("data:"), let comma = src.firstIndex(of: ",") {
                let meta = src[..<comma]
                let payload = String(src[src.index(after: comma)...])
                let data = meta.contains(";base64") ? Data(base64Encoded: payload, options: .ignoreUnknownCharacters) : payload.removingPercentEncoding.map { Data($0.utf8) }
                return data.flatMap(UIImage.init(data:))?.fitted(maxSide: 1400)
            }
            guard let url = URL(string: src), let got = try? await URLSession.shared.data(from: url) else { return nil }
            return UIImage(data: got.0)?.fitted(maxSide: 1400)
        }.value
        if let image { await MainActor.run { cache.setObject(image, forKey: key) } }
        return image
    }
}

// MARK: - A component as itself

/// A component of the page shown as it looks there: a copy of its markup
/// with its controls taken out, in the page's own styles, in a web view of
/// its own that cannot be pressed. Its height is its own.
struct PageClip: View {
    let html: String
    let story: DayStoryTree?
    let style: String
    let sprites: String
    let base: URL?

    @State private var height: CGFloat

    init(html: String, story: DayStoryTree?, style: String, sprites: String, base: URL?) {
        self.html = html
        self.story = story
        self.style = style
        self.sprites = sprites
        self.base = base
        _height = State(initialValue: PageClip.heights[html.hashValue] ?? 260)
    }

    @MainActor static var heights: [Int: CGFloat] = [:]

    var body: some View {
        ClipFrame(document: document, base: base, slot: html.hashValue, height: $height)
            .frame(height: height)
            .frame(maxWidth: .infinity)
            .accessibilityElement()
            .accessibilityLabel(Text("A part of the page"))
    }

    private var document: String {
        func attrs(_ map: [String: String]?) -> String {
            (map ?? [:]).map { " \($0.key)=\"\($0.value.replacingOccurrences(of: "\"", with: "&quot;"))\"" }.sorted().joined()
        }
        return """
        <!doctype html><html\(attrs(story?.htmlAttrs))><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
        <style>\(style)</style>
        <style>\(Self.overrides)</style>
        </head><body\(attrs(story?.bodyAttrs))>\(sprites)<main\(attrs(story?.mainAttrs))>\(html)</main>
        <script>\(Self.measure)</script>
        </body></html>
        """
    }

    static let overrides = """
    html, body { margin: 0 !important; padding: 0 !important; background: transparent !important; min-height: 0 !important; height: auto !important; overflow: visible !important; }
    main { margin: 0 !important; padding: 0 !important; max-width: none !important; width: auto !important; display: block !important; min-height: 0 !important; }
    main > * { margin: 0 !important; }
    .reveal, .comp { opacity: 1 !important; transform: none !important; animation: none !important; }
    .story, .story-read, .story-return { display: none !important; }
    * { -webkit-user-select: none !important; }
    """

    static let measure = """
    (() => {
      const m = document.querySelector('main');
      let last = -1;
      const post = () => {
        const h = Math.ceil(m.getBoundingClientRect().height);
        if (h > 0 && h !== last) { last = h; try { webkit.messageHandlers.marbleClip.postMessage(h); } catch {} }
      };
      new ResizeObserver(post).observe(m);
      addEventListener('load', post);
      setTimeout(post, 60);
      setTimeout(post, 500);
    })();
    """
}

private struct ClipFrame: UIViewRepresentable {
    let document: String
    let base: URL?
    let slot: Int
    @Binding var height: CGFloat

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.userContentController.add(LiveFrame.WeakHandler(context.coordinator), name: "marbleClip")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        // A picture of the page: a tap is the story's, not the copy's.
        view.isUserInteractionEnabled = false
        context.coordinator.document = document
        view.loadHTMLString(document, baseURL: base)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.document != document {
            context.coordinator.document = document
            view.loadHTMLString(document, baseURL: base)
        }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.configuration.userContentController.removeScriptMessageHandler(forName: "marbleClip")
    }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler {
        var parent: ClipFrame
        var document = ""

        init(_ parent: ClipFrame) { self.parent = parent }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let h = (message.body as? NSNumber)?.doubleValue, h.isFinite, h > 0 else { return }
            let height = CGFloat(min(h, 12000)).rounded(.up)
            PageClip.heights[parent.slot] = height
            if abs(height - parent.height) > 0.5 { parent.height = height }
        }
    }
}

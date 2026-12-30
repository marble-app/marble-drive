import SwiftUI
import UIKit

/// Type and colour: size, face, page colour, pages or scroll, spacing.
struct TypeSheet: View {
    @Binding var prefs: ReadingPrefs

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                sizeRow
                faces
                themes
                VStack(alignment: .leading, spacing: 10) {
                    label("Layout")
                    Picker("Layout", selection: $prefs.flow) {
                        Text("Pages").tag("paged")
                        Text("Scroll").tag("scroll")
                    }
                    .pickerStyle(.segmented)
                    if prefs.flow == "paged" {
                        Picker("Page turn", selection: $prefs.turn) {
                            Text("Slide").tag("slide")
                            Text("Curl").tag("curl")
                        }
                        .pickerStyle(.segmented)
                    }
                }
                VStack(alignment: .leading, spacing: 10) {
                    label("Line spacing")
                    Picker("Line spacing", selection: $prefs.spacing) {
                        Text("Tight").tag(0)
                        Text("Normal").tag(1)
                        Text("Loose").tag(2)
                    }
                    .pickerStyle(.segmented)
                }
                VStack(spacing: 0) {
                    Toggle("Show page and time left under the page", isOn: $prefs.showWhere)
                        .padding(.vertical, 10)
                    Divider()
                    Toggle("Keep the screen on while reading", isOn: $prefs.keepAwake)
                        .padding(.vertical, 10)
                }
                .font(.subheadline)
                .tint(Palette.accentInk)
            }
            .padding(.horizontal, 22)
            .padding(.top, 34)
            .padding(.bottom, 16)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackgroundInteraction(.enabled(upThrough: .medium))
    }

    private func label(_ text: String) -> some View {
        Text(text).font(.footnote.weight(.medium)).foregroundStyle(Palette.muted)
    }

    private var sizeRow: some View {
        HStack(spacing: 0) {
            Button { if prefs.size > ReadingPrefs.sizes.lowerBound { prefs.size -= 1 } } label: {
                Text("A").font(.system(size: 15, design: .serif)).frame(maxWidth: .infinity, minHeight: 44)
            }
            .disabled(prefs.size == ReadingPrefs.sizes.lowerBound)
            .accessibilityLabel("Smaller text")
            HStack(spacing: 6) {
                ForEach(Array(ReadingPrefs.sizes), id: \.self) { s in
                    Circle().fill(s <= prefs.size ? Palette.ink : Palette.line).frame(width: 5, height: 5)
                }
            }
            .accessibilityHidden(true)
            Button { if prefs.size < ReadingPrefs.sizes.upperBound { prefs.size += 1 } } label: {
                Text("A").font(.system(size: 24, design: .serif)).frame(maxWidth: .infinity, minHeight: 44)
            }
            .disabled(prefs.size == ReadingPrefs.sizes.upperBound)
            .accessibilityLabel("Larger text")
        }
        .foregroundStyle(Palette.ink)
        .background(Palette.paper2, in: .rect(cornerRadius: 14, style: .continuous))
    }

    private var faces: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Face.all) { face in
                    let on = prefs.face == face.id
                    Button { prefs.face = face.id } label: {
                        VStack(spacing: 2) {
                            Text("Ag").font(Font(face.font(24 * face.step)))
                            Text(face.name).font(.caption2).foregroundStyle(on ? Palette.ink : Palette.muted)
                        }
                        .frame(width: 84, height: 66)
                        .background(on ? Palette.paper2 : .clear, in: .rect(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(on ? Palette.ink.opacity(0.7) : Palette.line, lineWidth: on ? 1.5 : 1))
                    }
                    .foregroundStyle(Palette.ink)
                    .accessibilityLabel(face.name)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.horizontal, 22)
        }
        .padding(.horizontal, -22)
    }

    private var themes: some View {
        HStack(spacing: 0) {
            swatch("auto", "Match phone", nil)
            swatch("light", "White", .white)
            swatch("paper", "Paper", .paper)
            swatch("dark", "Dark", .night)
        }
    }

    private func swatch(_ id: String, _ name: String, _ theme: PageTheme?) -> some View {
        let on = prefs.theme == id
        return Button { prefs.theme = id } label: {
            VStack(spacing: 6) {
                ZStack {
                    if let theme {
                        Circle().fill(Color(theme.page))
                        Text("Aa").font(.system(size: 15, design: .serif)).foregroundStyle(Color(theme.ink))
                    } else {
                        Circle().fill(Color(PageTheme.white.page))
                        // White on one side, dark on the other: it follows the phone.
                        Circle().trim(from: 0.25, to: 0.75).fill(Color(PageTheme.night.page))
                    }
                }
                .frame(width: 46, height: 46)
                .overlay(Circle().stroke(on ? Palette.ink : Palette.line, lineWidth: on ? 2 : 1))
                Text(name).font(.caption2).foregroundStyle(on ? Palette.ink : Palette.muted)
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Contents, highlights and search, in one sheet.
struct ContentsSheet: View {
    let model: BookModel
    var close: () -> Void
    @State private var tab = 0
    @State private var query = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Show", selection: $tab) {
                    Text("Contents").tag(0)
                    Text("Highlights").tag(1)
                    Text("Search").tag(2)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.bottom, 8)
                switch tab {
                case 0: contents
                case 1: highlights
                default: search
                }
            }
            .navigationTitle(model.book?.title ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done", action: close)
                }
            }
        }
        .presentationDetents([.large])
        .presentationBackground(Palette.paper)
    }

    private var contents: some View {
        ScrollViewReader { proxy in
            List {
                ForEach(Array((model.book?.chapters ?? []).enumerated()), id: \.offset) { c, chapter in
                    Button {
                        model.go(chapter: c)
                        close()
                    } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                if let k = chapter.kicker, !k.isEmpty {
                                    Text(k).font(.caption).foregroundStyle(Palette.muted)
                                }
                                Text(chapter.title.isEmpty ? chapter.name : chapter.title)
                                    .font(.body.weight(c == model.place.chapter ? .semibold : .regular))
                                    .foregroundStyle(Palette.ink)
                            }
                            Spacer()
                            if c == model.place.chapter {
                                Text("Reading").font(.caption).foregroundStyle(Palette.accentInk)
                            } else if chapter.words > 0 {
                                Text("\(max(1, chapter.words / 240)) min").font(.caption.monospacedDigit()).foregroundStyle(Palette.faint)
                            }
                        }
                        .padding(.vertical, 4)
                    }
                    .id(c)
                    .listRowBackground(Color.clear)
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .onAppear { proxy.scrollTo(model.place.chapter, anchor: .center) }
        }
    }

    private var highlights: some View {
        let all = model.book?.highlights ?? []
        return Group {
            if all.isEmpty {
                empty("No highlights yet", "Press and hold on words, choose more if you like, then Highlight.")
            } else {
                List {
                    ForEach(all) { h in
                        Button {
                            model.go(chapter: h.chapter, block: h.block)
                            close()
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(h.text).font(.system(.body, design: .serif)).foregroundStyle(Palette.ink).lineLimit(5)
                                Text(model.book?.chapters[h.chapter].name ?? "").font(.caption).foregroundStyle(Palette.muted)
                            }
                            .padding(.vertical, 4)
                        }
                        .listRowBackground(Color.clear)
                        .swipeActions {
                            Button("Remove", role: .destructive) { model.removeHighlight(h.id, chapter: h.chapter) }
                        }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
    }

    private var search: some View {
        let hits = model.search(query)
        return VStack(spacing: 0) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(Palette.faint)
                TextField("Words in this book", text: $query)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
            }
            .padding(10)
            .background(Palette.paper2, in: .rect(cornerRadius: 12, style: .continuous))
            .padding(.horizontal, 16)
            .padding(.bottom, 4)
            if query.trimmingCharacters(in: .whitespaces).count < 2 {
                Spacer()
            } else if hits.isEmpty {
                empty("Not in this book", "Nothing matches “\(query)”.")
            } else {
                List(hits) { hit in
                    Button {
                        model.go(chapter: hit.chapter, block: hit.block)
                        close()
                    } label: {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(hit.before)\(Text(hit.match).bold().foregroundStyle(Palette.ink))\(hit.after)")
                                .font(.subheadline)
                                .foregroundStyle(Palette.muted)
                                .lineLimit(3)
                            Text(model.book?.chapters[hit.chapter].name ?? "").font(.caption).foregroundStyle(Palette.faint)
                        }
                    }
                    .listRowBackground(Color.clear)
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
    }

    private func empty(_ title: String, _ line: String) -> some View {
        VStack(spacing: 6) {
            Text(title).font(.headline).foregroundStyle(Palette.ink)
            Text(line).font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

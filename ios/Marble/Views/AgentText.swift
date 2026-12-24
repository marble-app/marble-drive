import SwiftUI

/// An agent's reply, set the way the drive's chat sets it: paragraphs,
/// headings, lists, quotes, code, tables, and its ```marble-visual blocks as
/// live cards. A reply still arriving never shows a half-written card.
struct AgentText: View {
    let text: String
    var streaming = false
    var answer: ((String) -> Void)? = nil
    var draft: ((String) -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(MarkdownBlock.parse(text, streaming: streaming).enumerated()), id: \.offset) { _, block in
                MarkdownBlockView(block: block, answer: answer, draft: draft)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One block of an agent's Markdown.
enum MarkdownBlock: Equatable {
    struct Item: Equatable {
        var level: Int
        /// "•", "3.", or nil for a task, which has `done` instead.
        var marker: String?
        var done: Bool?
        var text: String
    }

    case paragraph(String)
    case heading(Int, String)
    case list([Item])
    case quote(String)
    case code(String, language: String)
    case visual(String, caption: String)
    /// A visual still arriving.
    case drawing
    case rule
    case table(head: [String], rows: [[String]])

    static func parse(_ source: String, streaming: Bool = false) -> [MarkdownBlock] {
        let lines = source.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        var out: [MarkdownBlock] = []
        var paragraph: [String] = []
        var items: [Item] = []
        var quote: [String] = []

        func flush() {
            if !paragraph.isEmpty { out.append(.paragraph(paragraph.joined(separator: "\n"))); paragraph = [] }
            if !items.isEmpty { out.append(.list(items)); items = [] }
            if !quote.isEmpty { out.append(.quote(quote.joined(separator: "\n"))); quote = [] }
        }

        var i = 0
        while i < lines.count {
            let line = lines[i]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            // A fence: code, or a visual.
            if trimmed.hasPrefix("```") {
                flush()
                let info = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                var body: [String] = []
                var closed = false
                i += 1
                while i < lines.count {
                    if lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("```") { closed = true; break }
                    body.append(lines[i])
                    i += 1
                }
                i += 1
                if info.lowercased().hasPrefix("marble-visual") {
                    if closed || !streaming {
                        let caption = String(info.dropFirst("marble-visual".count)).trimmingCharacters(in: .whitespaces)
                        out.append(.visual(body.joined(separator: "\n"), caption: caption))
                    } else {
                        out.append(.drawing)
                    }
                } else {
                    out.append(.code(body.joined(separator: "\n"), language: info))
                }
                continue
            }

            if trimmed.isEmpty {
                flush()
                i += 1
                continue
            }

            // A heading.
            if let hashes = trimmed.firstIndex(where: { $0 != "#" }), trimmed.hasPrefix("#") {
                let level = trimmed.distance(from: trimmed.startIndex, to: hashes)
                if level <= 6, trimmed[hashes] == " " {
                    flush()
                    out.append(.heading(level, String(trimmed[hashes...]).trimmingCharacters(in: .whitespaces)))
                    i += 1
                    continue
                }
            }

            // A rule.
            if trimmed.count >= 3, let first = trimmed.first, "-*_".contains(first), trimmed.allSatisfy({ $0 == first || $0 == " " }) {
                flush()
                out.append(.rule)
                i += 1
                continue
            }

            // A table: a row of cells, then its line of dashes.
            if trimmed.hasPrefix("|"), i + 1 < lines.count, isTableRule(lines[i + 1]) {
                flush()
                let head = cells(trimmed)
                var rows: [[String]] = []
                i += 2
                while i < lines.count, lines[i].trimmingCharacters(in: .whitespaces).hasPrefix("|") {
                    rows.append(cells(lines[i].trimmingCharacters(in: .whitespaces)))
                    i += 1
                }
                out.append(.table(head: head, rows: rows))
                continue
            }

            // A quote.
            if trimmed.hasPrefix(">") {
                if !paragraph.isEmpty || !items.isEmpty { flush() }
                quote.append(String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces))
                i += 1
                continue
            }

            // A list item.
            if let item = listItem(line) {
                if !paragraph.isEmpty || !quote.isEmpty { flush() }
                items.append(item)
                i += 1
                continue
            }

            // A line under a list item, indented, carries on that item.
            if !items.isEmpty, line.first == " " || line.first == "\t" {
                items[items.count - 1].text += " " + trimmed
                i += 1
                continue
            }

            if !items.isEmpty || !quote.isEmpty { flush() }
            paragraph.append(trimmed)
            i += 1
        }
        flush()
        return out
    }

    static func listItem(_ line: String) -> Item? {
        let indent = line.prefix(while: { $0 == " " || $0 == "\t" }).reduce(0) { $0 + ($1 == "\t" ? 4 : 1) }
        let rest = line.drop(while: { $0 == " " || $0 == "\t" })
        var marker: String?
        var text: Substring
        if let first = rest.first, "-*+".contains(first), rest.dropFirst().first == " " {
            marker = "•"
            text = rest.dropFirst(2)
        } else {
            let digits = rest.prefix(while: { $0.isNumber })
            guard !digits.isEmpty, digits.count <= 3 else { return nil }
            let after = rest.dropFirst(digits.count)
            guard let dot = after.first, dot == "." || dot == ")", after.dropFirst().first == " " else { return nil }
            marker = "\(digits)."
            text = after.dropFirst(2)
        }
        var done: Bool?
        if marker == "•", text.hasPrefix("[ ] ") || text.hasPrefix("[x] ") || text.hasPrefix("[X] ") {
            done = !text.hasPrefix("[ ]")
            text = text.dropFirst(4)
            marker = nil
        }
        return Item(level: min(indent / 2, 4), marker: marker, done: done, text: String(text).trimmingCharacters(in: .whitespaces))
    }

    static func isTableRule(_ line: String) -> Bool {
        let t = line.trimmingCharacters(in: .whitespaces)
        return t.contains("-") && t.allSatisfy({ "|-: ".contains($0) })
    }

    static func cells(_ row: String) -> [String] {
        var r = Substring(row)
        if r.hasPrefix("|") { r = r.dropFirst() }
        if r.hasSuffix("|") { r = r.dropLast() }
        return r.split(separator: "|", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
    }
}

struct MarkdownBlockView: View {
    let block: MarkdownBlock
    var answer: ((String) -> Void)?
    var draft: ((String) -> Void)?

    var body: some View {
        switch block {
        case .paragraph(let text):
            Text(text.agentMarkdown)
                .font(.body)
                .foregroundStyle(Palette.ink)
                .lineSpacing(3)
                .tint(Palette.accentInk)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        case .heading(let level, let text):
            Text(text.agentMarkdown)
                .font(level <= 2 ? .title3.weight(.semibold) : level == 3 ? .headline : .subheadline.weight(.semibold))
                .foregroundStyle(Palette.ink)
                .padding(.top, 4)
                .accessibilityAddTraits(.isHeader)
        case .list(let items):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Group {
                            if let done = item.done {
                                Image(systemName: done ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(done ? Palette.accentInk : Palette.faint)
                                    .font(.subheadline)
                            } else {
                                Text(item.marker ?? "•")
                                    .foregroundStyle(Palette.muted)
                                    .monospacedDigit()
                            }
                        }
                        .frame(minWidth: 16, alignment: .trailing)
                        Text(item.text.agentMarkdown)
                            .foregroundStyle(item.done == true ? Palette.muted : Palette.ink)
                            .strikethrough(item.done == true, color: Palette.faint)
                            .lineSpacing(3)
                            .tint(Palette.accentInk)
                            .textSelection(.enabled)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.leading, CGFloat(item.level) * 18)
                }
            }
            .font(.body)
        case .quote(let text):
            Text(text.agentMarkdown)
                .font(.body)
                .italic()
                .foregroundStyle(Palette.muted)
                .lineSpacing(3)
                .padding(.leading, 14)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
        case .code(let code, _):
            ScrollView(.horizontal, showsIndicators: false) {
                Text(code)
                    .font(.system(.footnote, design: .monospaced))
                    .foregroundStyle(Palette.ink)
                    .textSelection(.enabled)
                    .padding(12)
            }
            .background(Palette.paper2, in: .rect(cornerRadius: 10, style: .continuous))
        case .visual(let source, let caption):
            VStack(alignment: .leading, spacing: 6) {
                if !caption.isEmpty {
                    Text(caption)
                        .font(.caption)
                        .foregroundStyle(Palette.faint)
                }
                LiveCard(html: source, answer: answer, draft: draft)
                    .background(Palette.card, in: .rect(cornerRadius: Radius.card, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.line, lineWidth: 0.5))
                    .clipShape(.rect(cornerRadius: Radius.card, style: .continuous))
            }
        case .drawing:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("Drawing")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
            }
        case .rule:
            Rectangle().fill(Palette.line).frame(height: 1)
        case .table(let head, let rows):
            ScrollView(.horizontal, showsIndicators: false) {
                Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
                    GridRow {
                        ForEach(Array(head.enumerated()), id: \.offset) { _, cell in
                            Text(cell.agentMarkdown).font(.footnote.weight(.semibold)).foregroundStyle(Palette.ink)
                        }
                    }
                    Divider()
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                        GridRow {
                            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                Text(cell.agentMarkdown).font(.footnote).foregroundStyle(Palette.ink).tint(Palette.accentInk)
                            }
                        }
                    }
                }
                .padding(.vertical, 2)
            }
        }
    }
}

extension String {
    /// A reply in one or two lines of a list: its marks kept, its blocks
    /// (headings, bullets, fences, cards) folded into running words.
    var previewMarkdown: AttributedString {
        var kept: [String] = []
        var fenced = false
        for raw in components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("```") { fenced.toggle(); continue }
            if fenced || line.isEmpty || line.hasPrefix("|") { continue }
            var words = Substring(line)
            while let first = words.first, "#>".contains(first) { words = words.dropFirst() }
            if let item = MarkdownBlock.listItem(String(words)) { words = Substring(item.text) }
            kept.append(words.trimmingCharacters(in: .whitespaces))
        }
        return kept.joined(separator: " ").agentMarkdown
    }
}

import Foundation

/// Derived values: a dp-stat or dp-value over a collection. Never stored, so
/// they cannot go stale; computed with exactly the rules of `matches` and
/// `derive` in tree.mjs (the tests check every case export-tree.mjs writes).
enum DPDerive {
    static var today: String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    private static func number(_ s: String?) -> Double? {
        guard let s, !s.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        return Double(s.trimmingCharacters(in: .whitespaces))
    }

    /// Does a record match a where? An expression now, as in tree.mjs.
    static func matches(_ item: DPItem, _ whereClause: String?, in collection: DPNode? = nil, page: @escaping (String) -> DPXPageTarget? = { _ in nil }) -> Bool {
        guard let w = whereClause?.trimmingCharacters(in: .whitespaces), !w.isEmpty else { return true }
        let fields = collection?.fields ?? []
        let m = DPXCollection.of(fields: fields, items: [item])
        guard let ast = try? DPExpr.parse(w) else { return false }
        return DPExpr.truthy(DPExpr.value(DPXScope(rec: m.items[0], page: page, calcs: m.calcs), ast))
    }

    /// derive() in tree.mjs: a measure over the records a where lets through,
    /// with calc fields worked out; or a calc over the page.
    static func derive(_ collection: DPNode?, measure: String = "count", whereClause: String? = nil, calc: String? = nil, page: @escaping (String) -> DPXPageTarget? = { _ in nil }) -> Double? {
        if let calc, !calc.isEmpty {
            guard let v = try? DPExpr.evaluate(calc, DPXScope(rec: nil, page: page)) else { return nil }
            return DPExpr.num(v)
        }
        let m = DPXCollection.of(fields: collection?.fields ?? [], items: collection?.items ?? [])
        let scopes = m.items.map { DPXScope(rec: $0, page: page, calcs: m.calcs) }
        var hit = scopes
        if let w = whereClause?.trimmingCharacters(in: .whitespaces), !w.isEmpty {
            guard let ast = try? DPExpr.parse(w) else { return nil }
            hit = scopes.filter { DPExpr.truthy(DPExpr.value($0, ast)) }
        }
        let parts = measure.split(separator: ":", maxSplits: 1).map(String.init)
        let kind = parts.first ?? "count"
        let field = parts.count > 1 ? parts[1] : ""
        if kind == "share" { return scopes.isEmpty ? 0 : Double(hit.count) / Double(scopes.count) * 100 }
        if kind == "count" { return Double(hit.count) }
        guard let ast = try? DPExpr.parse(field) else { return nil }
        let nums = hit.compactMap { DPExpr.num(DPExpr.value($0, ast)) }
        if kind == "sum" { return nums.reduce(0, +) }
        guard !nums.isEmpty else { return kind == "avg" ? 0 : nil }
        switch kind {
        case "avg": return nums.reduce(0, +) / Double(nums.count)
        case "min": return nums.min()
        case "max": return nums.max()
        default: return nil
        }
    }

    /// formatValue() in tree.mjs, for any value an expression gives.
    static func format(_ v: DPXValue, _ format: String?, currency: String = "USD") -> String {
        switch v {
        case .null: return "–"
        case .date(_, let iso): return Self.format(.str(iso), format, currency: currency)
        case .num(let n): return Self.format(n.isNaN ? nil : n, format, currency: currency)
        case .bool(let b): return b ? "true" : "false"
        case .coll: return "[object Object]"
        case .str(let s), .literal(let s):
            switch format ?? "number" {
            case "date": return shortDate(String(s.prefix(10)))
            case "ago": return ago(s)
            default: return s
            }
        }
    }

    /// "2 h ago", as the web writes a datetime with format="ago".
    static func ago(_ iso: String, now: Date = Date()) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = iso.count > 10 ? (iso.count > 16 ? "yyyy-MM-dd'T'HH:mm:ss" : "yyyy-MM-dd'T'HH:mm") : "yyyy-MM-dd"
        if iso.count <= 10 { f.timeZone = TimeZone(identifier: "UTC") }
        guard var t = f.date(from: iso) else { return iso }
        if iso.count <= 10 { t = t.addingTimeInterval(12 * 3600) }
        let m = Int((now.timeIntervalSince(t) / 60).rounded())
        if m < 1 { return "now" }
        if m < 60 { return "\(m) min ago" }
        if m < 1440 { return "\(Int((Double(m) / 60).rounded())) h ago" }
        let d = Int((Double(m) / 1440).rounded())
        if d < 30 { return "\(d) \(d == 1 ? "day" : "days") ago" }
        let o = DateFormatter()
        o.locale = Locale(identifier: "en_US")
        o.dateFormat = "MMM d"
        return o.string(from: t)
    }

    static func format(_ v: Double?, _ format: String?, currency: String = "USD") -> String {
        guard let v else { return "–" }
        switch format ?? "number" {
        case "percent":
            return "\(Int((v).rounded()))%"
        case "days":
            let n = Int(v.rounded())
            return "\(n) \(Swift.abs(n) == 1 ? "day" : "days")"
        case "money":
            let f = NumberFormatter()
            f.numberStyle = .currency
            f.currencyCode = currency
            f.locale = Locale(identifier: "en_US")
            f.maximumFractionDigits = v.truncatingRemainder(dividingBy: 1) == 0 ? 0 : 2
            f.minimumFractionDigits = f.maximumFractionDigits
            return f.string(from: NSNumber(value: v)) ?? "\(v)"
        default:
            let f = NumberFormatter()
            f.numberStyle = .decimal
            f.locale = Locale(identifier: "en_US")
            f.maximumFractionDigits = 1
            return f.string(from: NSNumber(value: v)) ?? "\(v)"
        }
    }

    /// `2026-12-09` as `Dec 9`, as the web kit draws a date.
    static func shortDate(_ iso: String?) -> String {
        guard let iso, let d = isoDate(iso) else { return iso ?? "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }

    static func isoDate(_ iso: String) -> Date? {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f.date(from: iso)
    }

    static func iso(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }

    static func initials(_ name: String) -> String {
        name.split(whereSeparator: { $0.isWhitespace }).prefix(2).compactMap { $0.first.map(String.init) }.joined().uppercased()
    }

    // MARK: 2.3: records worked out from records

    /// derive="group(#col, field)", "settle(#col, field)" or
    /// "slots(#col, start, end, from, to, minutes, days)": deriveItems() in
    /// tree.mjs. Each record is in a collection's shape, keyed by its values,
    /// and never written.
    static func deriveItems(_ src: String, page: @escaping (String) -> DPXPageTarget?, source: (String) -> DPNode?) -> [DPItem] {
        let t = src.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let open = t.firstIndex(of: "("), t.hasSuffix(")") else { return [] }
        let fn = String(t[..<open])
        guard ["group", "settle", "slots"].contains(fn) else { return [] }
        let args = t[t.index(after: open)..<t.index(before: t.endIndex)].split(separator: ",", omittingEmptySubsequences: false).map { a -> String in
            var x = a.trimmingCharacters(in: .whitespacesAndNewlines)
            if x.hasPrefix("\"") || x.hasPrefix("'") { x.removeFirst() }
            if x.hasSuffix("\"") || x.hasSuffix("'") { x.removeLast() }
            return x
        }
        let colID = (args.first ?? "").hasPrefix("#") ? String(args[0].dropFirst()) : (args.first ?? "")
        guard let col = source(colID) else { return [] }
        let raw = { (it: DPItem, name: String) -> String? in it.attrs[name] ?? it.texts[name]?.text }
        func item(_ key: String, _ a: [String: String]) -> DPItem {
            let it = DPItem(id: "derived:" + key, attrs: a, key: key)
            it.isDerived = true
            return it
        }
        switch fn {
        case "group":
            let field = args.count > 1 ? args[1] : ""
            let f = col.field(named: field)
            let multi = ["tags", "refs", "dates"].contains(f?.type ?? "")
            var order: [String] = []
            var groups: [String: [DPItem]] = [:]
            for o in f?.options ?? [] where groups[o.value] == nil { order.append(o.value); groups[o.value] = [] }
            for it in col.items {
                let r = raw(it, field)
                let vals: [String] = r == nil ? [""] : multi ? DPField.list(r) : [f?.type == "toggle" ? "on" : r!]
                for v in vals { if groups[v] == nil { order.append(v); groups[v] = [] }; groups[v]!.append(it) }
            }
            return order.compactMap { v in
                let its = groups[v] ?? []
                guard v != "" || !its.isEmpty else { return nil }
                let it = item(v.isEmpty ? "none" : v, ["value": v, "count": String(its.count)])
                it.groupRecords = (col.fields, its)
                return it
            }
        case "settle":
            let field = args.count > 1 ? args[1] : ""
            let model = DPXCollection.of(fields: col.fields, items: col.items)
            let ast = try? DPExpr.parse(field)
            var bal: [(k: String, v: Int)] = []
            for (i, it) in col.items.enumerated() {
                let v = ast.map { DPExpr.value(DPXScope(rec: model.items[i], page: page, calcs: model.calcs), $0) } ?? .null
                // +v in JavaScript: a date or a list is NaN, and counts as 0.
                let n: Double = { switch v { case .null, .date, .coll: return 0; case .str(let s), .literal(let s): return DPExpr.jsPlus(s) ?? 0; default: return DPExpr.num(v) ?? 0 } }()
                bal.append((it.refKey, Int((n * 100 + 0.5).rounded(.down))))
            }
            var owed = bal.filter { $0.v > 0 }.enumerated().sorted { $0.element.v != $1.element.v ? $0.element.v > $1.element.v : $0.offset < $1.offset }.map(\.element)
            var owes = bal.filter { $0.v < 0 }.map { (k: $0.k, v: -$0.v) }.enumerated().sorted { $0.element.v != $1.element.v ? $0.element.v > $1.element.v : $0.offset < $1.offset }.map(\.element)
            var out: [DPItem] = []
            var i = 0, j = 0
            while i < owes.count, j < owed.count {
                let x = Swift.min(owes[i].v, owed[j].v)
                if x > 0 { out.append(item("\(owes[i].k)-\(owed[j].k)", ["from": owes[i].k, "to": owed[j].k, "amount": DPExpr.jsNumber(Double(x) / 100)])) }
                owes[i].v -= x; owed[j].v -= x
                if owes[i].v == 0 { i += 1 }
                if owed[j].v == 0 { j += 1 }
            }
            return out
        case "slots":
            let sf = args.count > 1 ? args[1] : "", ef = args.count > 2 ? args[2] : ""
            let from = args.count > 3 ? args[3] : "09:00", to = args.count > 4 ? args[4] : "17:00"
            func mins(_ hm: String) -> Int? {
                let p = hm.split(separator: ":").map(String.init)
                guard p.count == 2, p[0].count >= 1, p[0].count <= 2, p[1].count == 2, let h = Int(p[0]), let m = Int(p[1]) else { return nil }
                return h * 60 + m
            }
            let st = Swift.max(5, Int(args.count > 5 ? args[5] : "30").flatMap { $0 == 0 ? nil : $0 } ?? 30)
            let n = Swift.max(1, Swift.min(31, Int(args.count > 6 ? args[6] : "7").flatMap { $0 == 0 ? nil : $0 } ?? 7))
            guard let a0 = mins(from), let a1 = mins(to) else { return [] }
            let nowT = DPExpr.minOf(DPExpr.nowIso()) ?? 0
            let taken: [(Int, Int)] = col.items.compactMap { it in
                guard let s = DPExpr.minOf(raw(it, sf) ?? "") else { return nil }
                return (s, DPExpr.minOf(raw(it, ef) ?? "") ?? s + st)
            }
            let day0 = DPExpr.dayOf(DPExpr.nowIso())
            func hm(_ m: Int) -> String { String(format: "%02d:%02d", m / 60, m % 60) }
            var out: [DPItem] = []
            for k in 0..<n {
                let day = day0 + k
                var m = a0
                while m + st <= a1 {
                    let s = day * 1440 + m, e = s + st
                    if s >= nowT, !taken.contains(where: { $0.0 < e && $0.1 > s }) {
                        let iso = DPExpr.isoOf(day)
                        out.append(item("\(iso)T\(hm(m))", ["start": "\(iso)T\(hm(m))", "end": "\(iso)T\(hm(m + st))"]))
                    }
                    m += st
                }
            }
            return out
        default:
            return []
        }
    }
}

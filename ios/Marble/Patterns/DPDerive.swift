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
}

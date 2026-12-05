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

    /// Every term must hold: `field`, `!field`, `field=value`, `field!=value`,
    /// `field<value`, `field>value`, `<=`, `>=`; a value may be `today`.
    static func matches(_ item: DPItem, _ whereClause: String?) -> Bool {
        guard let w = whereClause?.trimmingCharacters(in: .whitespaces), !w.isEmpty else { return true }
        for term in w.split(whereSeparator: { $0.isWhitespace }).map(String.init) {
            if term.hasPrefix("!"), !term.contains("=") {
                if item.attrs[String(term.dropFirst())] != nil { return false }
                continue
            }
            var matched = false
            for op in ["!=", "<=", ">=", "=", "<", ">"] {
                guard let r = term.range(of: op) else { continue }
                let field = String(term[..<r.lowerBound])
                guard !field.isEmpty, field.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }) else { continue }
                let raw = String(term[r.upperBound...])
                let value = raw == "today" ? today : raw
                let have: String? = item.attrs[field] ?? item.texts[field]?.text
                matched = true
                switch op {
                case "=": if (have ?? "") != value { return false }
                case "!=": if (have ?? "") == value { return false }
                default:
                    guard let have, !have.isEmpty else { return false }
                    let ok: Bool
                    if let l = number(have), let rr = number(value) {
                        switch op { case "<": ok = l < rr; case ">": ok = l > rr; case "<=": ok = l <= rr; default: ok = l >= rr }
                    } else {
                        switch op { case "<": ok = have < value; case ">": ok = have > value; case "<=": ok = have <= value; default: ok = have >= value }
                    }
                    if !ok { return false }
                }
                break
            }
            if !matched {
                if item.attrs[term] == nil && (item.texts[term]?.text ?? "").isEmpty { return false }
            }
        }
        return true
    }

    static func derive(_ collection: DPNode?, measure: String = "count", whereClause: String? = nil) -> Double? {
        let items = collection?.items ?? []
        let parts = measure.split(separator: ":", maxSplits: 1).map(String.init)
        let kind = parts.first ?? "count"
        let field = parts.count > 1 ? parts[1] : ""
        if kind == "share" {
            guard !items.isEmpty else { return 0 }
            return Double(items.filter { matches($0, whereClause) }.count) / Double(items.count) * 100
        }
        let hit = items.filter { matches($0, whereClause) }
        if kind == "count" { return Double(hit.count) }
        let nums = hit.compactMap { number($0.attrs[field]) }
        switch kind {
        case "sum": return nums.reduce(0, +)
        case "avg": return nums.isEmpty ? 0 : nums.reduce(0, +) / Double(nums.count)
        case "min": return nums.min()
        case "max": return nums.max()
        default: return nil
        }
    }

    static func format(_ v: Double?, _ format: String?, currency: String = "USD") -> String {
        guard let v else { return "–" }
        switch format ?? "number" {
        case "percent":
            return "\(Int((v).rounded()))%"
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

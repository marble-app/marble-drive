import Foundation

// DPML expressions on the phone: a port of dpml2/expr.mjs, rule for rule, so
// a calc, a when and a where give the same answer here as on the web. The
// Linux check and DPMLTests hold it to exprs.json, which export-tree.mjs
// writes from the JavaScript.

/// A record as an expression reads it: its attributes, words, key, the types
/// of its fields, and its nested collections.
struct DPXRecord {
    var attrs: [String: String]
    var texts: [String: String]
    var key: String?
    var id: String?
    var types: [String: String]
    var sub: [String: DPXCollection]
}

/// A collection as an expression reads it.
final class DPXCollection {
    let fields: [DPField]
    let items: [DPXRecord]
    let nested: Bool
    let calcs: [String: DPXNode]

    init(fields: [DPField], items: [DPXRecord], nested: Bool) {
        self.fields = fields
        self.items = items
        self.nested = nested
        var c: [String: DPXNode] = [:]
        for f in fields { if let src = f.attrs["calc"], let ast = try? DPExpr.parse(src) { c[f.name] = ast } }
        self.calcs = c
    }

    /// modelOf() in tree.mjs: every record knows its types and nested records.
    static func of(fields: [DPField], items: [DPItem], nested: Bool = false) -> DPXCollection {
        var types: [String: String] = [:]
        for f in fields { types[f.name] = f.type }
        let recs = fields.filter { $0.type == "records" }
        let rows = items.map { it -> DPXRecord in
            var sub: [String: DPXCollection] = [:]
            for f in recs { sub[f.name] = .of(fields: f.fields, items: it.sub[f.name]?.items ?? [], nested: true) }
            var texts: [String: String] = [:]
            for (k, t) in it.texts { texts[k] = t.text }
            return DPXRecord(attrs: it.attrs, texts: texts, key: it.key, id: it.id, types: types, sub: sub)
        }
        return DPXCollection(fields: fields, items: rows, nested: nested)
    }
}

/// What `#id` names on the page: a collection, or a form field's value.
enum DPXPageTarget {
    /// A collection, and the id of the record open in its overview-detail.
    case collection(DPXCollection, open: String?)
    case value(String?, type: String)
}

final class DPXScope {
    let rec: DPXRecord?
    let parent: DPXScope?
    let page: (String) -> DPXPageTarget?
    let calcs: [String: DPXNode]?

    init(rec: DPXRecord?, parent: DPXScope? = nil, page: @escaping (String) -> DPXPageTarget? = { _ in nil }, calcs: [String: DPXNode]? = nil) {
        self.rec = rec
        self.parent = parent
        self.page = page
        self.calcs = calcs
    }
}

indirect enum DPXNode {
    case num(Double), str(String), bool(Bool), today
    case name(String)
    case neg(DPXNode), not(DPXNode)
    case and(DPXNode, DPXNode), or(DPXNode, DPXNode)
    case bin(String, DPXNode, DPXNode), cmp(String, DPXNode, DPXNode)
    case agg(String, String, DPXNode?)
    case fn(String, [DPXNode])
}

/// A value: what the JavaScript's values are, case by case.
enum DPXValue {
    case null
    case num(Double)
    case str(String)
    case bool(Bool)
    case date(day: Int, iso: String)
    case coll(DPXCollection, path: [String], scope: DPXScope?)
    /// A bare word that is not a field: a literal, read as its words.
    case literal(String)
}

struct DPExprError: Error, CustomStringConvertible {
    let message: String
    var description: String { message }
}

enum DPExpr {
    /// Pinned by tests to the day the JavaScript answers were written.
    static var todayOverride: Int?

    static func todayDay() -> Int {
        if let t = todayOverride { return t }
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = .current
        let c = cal.dateComponents([.year, .month, .day], from: Date())
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let d = utc.date(from: DateComponents(year: c.year, month: c.month, day: c.day))!
        return Int((d.timeIntervalSince1970 / 86400).rounded(.down))
    }

    static func isDate(_ s: String) -> Bool {
        s.range(of: #"^\d{4}-\d{2}-\d{2}(T[\d:]+)?$"#, options: .regularExpression) != nil
    }

    static func dayOf(_ s: String) -> Int {
        let p = s.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return 0 }
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        guard let d = utc.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) else { return 0 }
        return Int((d.timeIntervalSince1970 / 86400).rounded(.down))
    }

    static func isoOf(_ day: Int) -> String {
        let d = Date(timeIntervalSince1970: Double(day) * 86400)
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(identifier: "UTC")!
        let c = utc.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    // MARK: reading

    private enum Tok: Equatable { case op(String), str(String), num(Double), word(String) }

    private static func lex(_ src: String) throws -> [Tok] {
        let c = Array(src)
        var out: [Tok] = []
        var i = 0
        func rest() -> String { String(c[i...]) }
        while i < c.count {
            let ch = c[i]
            if ch.isWhitespace { i += 1; continue }
            if i + 1 < c.count {
                let two = String(c[i...i + 1])
                if ["!=", "<=", ">=", "=="].contains(two) { out.append(.op(two == "==" ? "=" : two)); i += 2; continue }
            }
            if "=<>+-*/%(),!".contains(ch) { out.append(.op(String(ch))); i += 1; continue }
            if ch == "\"" || ch == "'" {
                var j = i + 1
                while j < c.count, c[j] != ch { j += 1 }
                if j >= c.count { throw DPExprError(message: "a quote is not closed") }
                out.append(.str(String(c[(i + 1)..<j])))
                i = j + 1
                continue
            }
            let r = rest()
            if let m = r.range(of: #"^\d{4}-\d{2}-\d{2}(T[\d:]+)?"#, options: .regularExpression) {
                out.append(.str(String(r[m]))); i += r.distance(from: r.startIndex, to: m.upperBound); continue
            }
            if let m = r.range(of: #"^\d+(\.\d+)?"#, options: .regularExpression) {
                out.append(.num(Double(r[m]) ?? 0)); i += r.distance(from: r.startIndex, to: m.upperBound); continue
            }
            if let m = r.range(of: #"^#?[A-Za-z_][A-Za-z0-9_-]*(\.[A-Za-z_][A-Za-z0-9_-]*)*"#, options: .regularExpression) {
                out.append(.word(String(r[m]))); i += r.distance(from: r.startIndex, to: m.upperBound); continue
            }
            throw DPExprError(message: "\"\(ch)\" cannot start a word here")
        }
        return out
    }

    private static let aggs: Set<String> = ["sum", "count", "avg", "min", "max", "share"]
    private static let fns: Set<String> = ["round", "abs", "if", "streak", "len", "days", "floor", "ceil", "has", "month"]

    static func parse(_ src: String) throws -> DPXNode {
        let toks = try lex(src)
        var p = 0
        func peek() -> Tok? { p < toks.count ? toks[p] : nil }
        func isOp(_ v: String) -> Bool { if case .op(let o)? = peek() { return o == v }; return false }
        func isWord(_ v: String) -> Bool { if case .word(let w)? = peek() { return w == v }; return false }
        func take() -> Tok? { defer { p += 1 }; return p < toks.count ? toks[p] : nil }
        func expect(_ v: String) throws { if !isOp(v) { throw DPExprError(message: "expected \"\(v)\"") }; p += 1 }
        func startsTerm() -> Bool {
            guard let t = peek() else { return false }
            switch t {
            case .op(let o): return o == "(" || o == "!" || o == "-"
            case .word(let w): return !["and", "or", "where"].contains(w)
            default: return true
            }
        }
        func or() throws -> DPXNode { var l = try and(); while isWord("or") { _ = take(); l = .or(l, try and()) }; return l }
        func and() throws -> DPXNode {
            var l = try not()
            while true {
                if isWord("and") { _ = take(); l = .and(l, try not()); continue }
                if startsTerm() { l = .and(l, try not()); continue }
                return l
            }
        }
        func not() throws -> DPXNode { if isWord("not") || isOp("!") { _ = take(); return .not(try not()) }; return try cmp() }
        func cmp() throws -> DPXNode {
            let l = try add()
            if case .op(let o)? = peek(), ["=", "!=", "<", ">", "<=", ">="].contains(o) { _ = take(); return .cmp(o, l, try add()) }
            return l
        }
        func add() throws -> DPXNode {
            var l = try mul()
            while isOp("+") || isOp("-") { guard case .op(let o)? = take() else { break }; l = .bin(o, l, try mul()) }
            return l
        }
        func mul() throws -> DPXNode {
            var l = try unary()
            while isOp("*") || isOp("/") || isOp("%") { guard case .op(let o)? = take() else { break }; l = .bin(o, l, try unary()) }
            return l
        }
        func unary() throws -> DPXNode { if isOp("-") { _ = take(); return .neg(try unary()) }; return try primary() }
        func primary() throws -> DPXNode {
            guard let t = take() else { throw DPExprError(message: "the expression ends too soon") }
            switch t {
            case .num(let n): return .num(n)
            case .str(let s): return .str(s)
            case .op("("): let e = try or(); try expect(")"); return e
            case .word(let w):
                if w == "today" { return .today }
                if w == "true" || w == "false" { return .bool(w == "true") }
                if isOp("("), aggs.contains(w) || fns.contains(w) {
                    _ = take()
                    if aggs.contains(w) {
                        guard case .word(let path)? = take() else { throw DPExprError(message: "\(w)( needs a collection or nested records") }
                        var whereNode: DPXNode? = nil
                        if isWord("where") { _ = take(); whereNode = try or() }
                        try expect(")")
                        return .agg(w, path, whereNode)
                    }
                    var args: [DPXNode] = []
                    if !isOp(")") { args.append(try or()); while isOp(",") { _ = take(); args.append(try or()) } }
                    try expect(")")
                    return .fn(w, args)
                }
                return .name(w)
            case .op(let o): throw DPExprError(message: "\"\(o)\" is out of place")
            }
        }
        let e = try or()
        if p < toks.count {
            let t = toks[p]
            let v: String
            switch t { case .op(let o): v = o; case .str(let s): v = s; case .num(let n): v = jsNumber(n); case .word(let w): v = w }
            throw DPExprError(message: "\"\(v)\" is out of place")
        }
        return e
    }

    // MARK: working out

    private static let numberTypes: Set<String> = ["number", "money", "range", "rating"]

    static func num(_ v: DPXValue) -> Double? {
        switch v {
        case .null: return nil
        case .num(let n): return n.isNaN ? nil : n
        case .bool(let b): return b ? 1 : 0
        case .date(let d, _): return Double(d)
        case .literal: return nil
        case .str(let s):
            if s.isEmpty { return nil }
            guard let d = Double(s.trimmingCharacters(in: .whitespaces)) else { return s.allSatisfy(\.isWhitespace) ? 0 : nil }
            return d
        case .coll: return nil
        }
    }

    static func asVal(_ raw: String?, present: Bool, type: String?) -> DPXValue {
        // An attribute present and empty, with no type to say otherwise, is a flag that is on.
        if raw == "", type == nil { return .bool(true) }
        if type == "toggle" { return .bool(present) }
        guard let raw else { return .null }
        if type == "date" || type == "datetime" || (isDate(raw) && type != "text") { return .date(day: dayOf(raw), iso: raw) }
        if let type, numberTypes.contains(type) { return raw.isEmpty ? .null : .num(Double(raw) ?? .nan) }
        return .str(raw)
    }

    static func truthy(_ v: DPXValue) -> Bool {
        switch v {
        case .null: return false
        case .bool(let b): return b
        case .num(let n): return n != 0
        case .str(let s): return !s.isEmpty
        case .literal: return true
        case .date: return true
        case .coll(let c, _, _): return !c.items.isEmpty
        }
    }

    /// lookup() in expr.mjs.
    static func lookup(_ scope: DPXScope, _ name: String) -> DPXValue {
        if name.hasPrefix("#") {
            let parts = name.dropFirst().split(separator: ".", omittingEmptySubsequences: false).map(String.init)
            guard let target = scope.page(parts[0]) else { return .null }
            switch target {
            case .value(let v, let type):
                if parts.count == 1 { return asVal(v, present: v != nil, type: type) }
                return .coll(DPXCollection(fields: [], items: [], nested: false), path: Array(parts.dropFirst()), scope: nil)
            case .collection(let c, let open):
                // #files.open is the record open in that collection's detail;
                // its fields read as #files.open.key, #files.open.title.
                if parts.count > 1, parts[1] == "open" {
                    guard let open, let rec = c.items.first(where: { $0.id != nil && $0.id == open }) else { return .null }
                    if parts.count > 2 {
                        return lookup(DPXScope(rec: rec, page: scope.page, calcs: c.calcs), parts.dropFirst(2).joined(separator: "."))
                    }
                    return .str(rec.key ?? rec.id ?? "")
                }
                return .coll(c, path: Array(parts.dropFirst()), scope: nil)
            }
        }
        var parts = name.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        var s: DPXScope? = scope
        // parent.x reads the parent record; a field may itself be called parent.
        while parts.first == "parent", parts.count > 1, s != nil { s = s?.parent; parts.removeFirst() }
        guard let sc = s, let rec = sc.rec, let f = parts.first else { return .literal(name) }
        if f == "key", parts.count == 1, rec.types["key"] == nil {
            if let k = rec.key ?? rec.id { return .str(k) }
            return .null
        }
        if let sub = rec.sub[f] { return .coll(sub, path: Array(parts.dropFirst()), scope: sc) }
        if let calc = sc.calcs?[f] { return value(sc, calc) }
        let type = rec.types[f]
        if type != nil || rec.attrs[f] != nil || rec.texts[f] != nil {
            if type == "toggle" { return .bool(rec.attrs[f] != nil) }
            if let a = rec.attrs[f] { return asVal(a, present: true, type: type) }
            if let t = rec.texts[f] { return .str(t) }
            return .null
        }
        return .literal(name)
    }

    static func value(_ scope: DPXScope, _ node: DPXNode) -> DPXValue {
        switch node {
        case .num(let n): return .num(n)
        case .bool(let b): return .bool(b)
        case .str(let s): return isDate(s) ? .date(day: dayOf(s), iso: s) : .str(s)
        case .today: let d = todayDay(); return .date(day: d, iso: isoOf(d))
        case .name(let n):
            let v = lookup(scope, n)
            if case .literal(let w) = v { return .str(w) }
            return v
        case .neg(let e): if let v = num(value(scope, e)) { return .num(-v) }; return .null
        case .not(let e): return .bool(!truthy(value(scope, e)))
        case .and(let l, let r): return .bool(truthy(value(scope, l)) && truthy(value(scope, r)))
        case .or(let l, let r): return .bool(truthy(value(scope, l)) || truthy(value(scope, r)))
        case .bin(let op, let l, let r):
            let L = value(scope, l), R = value(scope, r)
            if case .date(let ld, _) = L {
                if case .date(let rd, _) = R { if op == "-" { return .num(Double(ld - rd)) } }
                else if op == "+" || op == "-" {
                    let n = num(R) ?? 0
                    let d = Int((Double(ld) + (op == "+" ? n : -n)).rounded(.down))
                    return .date(day: d, iso: isoOf(d))
                }
            }
            guard let a = num(L), let b = num(R) else { return .null }
            switch op {
            case "+": return .num(a + b)
            case "-": return .num(a - b)
            case "*": return .num(a * b)
            case "/": return b == 0 ? .null : .num(a / b)
            case "%": return b == 0 ? .null : .num(a.truncatingRemainder(dividingBy: b))
            default: return .null
            }
        case .cmp(let op, let l, let r):
            let L = value(scope, l), R = value(scope, r)
            enum K { case n(Double?), s(String), b(Bool) }
            let a: K, b: K
            let ld: Int? = { if case .date(let d, _) = L { return d }; return nil }()
            let rd: Int? = { if case .date(let d, _) = R { return d }; return nil }()
            func isNum(_ v: DPXValue) -> Bool { if case .num = v { return true }; return false }
            func isBool(_ v: DPXValue) -> Bool { if case .bool = v { return true }; return false }
            if ld != nil || rd != nil {
                a = .n(ld.map(Double.init) ?? num(L)); b = .n(rd.map(Double.init) ?? num(R))
            } else if isNum(L) || isNum(R) {
                a = .n(num(L)); b = .n(num(R))
            } else if isBool(L) || isBool(R) {
                a = .b(truthy(L)); b = .b(truthy(R))
            } else {
                a = .s(jsString(L)); b = .s(jsString(R))
            }
            switch (a, b) {
            case let (.n(x), .n(y)):
                if op == "=" { return .bool(x == y) }
                if op == "!=" { return .bool(x != y) }
                guard let x, let y else { return .bool(false) }
                return .bool(op == "<" ? x < y : op == ">" ? x > y : op == "<=" ? x <= y : x >= y)
            case let (.s(x), .s(y)):
                if op == "=" { return .bool(x == y) }
                if op == "!=" { return .bool(x != y) }
                let xs = Array(x.utf16), ys = Array(y.utf16)
                let less = xs.lexicographicallyPrecedes(ys), greater = ys.lexicographicallyPrecedes(xs)
                return .bool(op == "<" ? less : op == ">" ? greater : op == "<=" ? !greater : !less)
            case let (.b(x), .b(y)):
                if op == "=" { return .bool(x == y) }
                if op == "!=" { return .bool(x != y) }
                let xi = x ? 1 : 0, yi = y ? 1 : 0
                return .bool(op == "<" ? xi < yi : op == ">" ? xi > yi : op == "<=" ? xi <= yi : xi >= yi)
            default: return .bool(false)
            }
        case .agg(let fn, let path, let whereNode):
            let target = lookup(scope, path)
            guard case .coll(let col, let rest, let tscope) = target else { return (fn == "count" || fn == "sum") ? .num(0) : .null }
            let field = rest.first
            let owner = tscope ?? scope
            let rows = col.items.map { DPXScope(rec: $0, parent: owner.rec != nil ? owner : nil, page: scope.page, calcs: col.calcs) }
            let hit = whereNode.map { w in rows.filter { truthy(value($0, w)) } } ?? rows
            if fn == "count" { return .num(Double(field.map { f in hit.filter { truthy(lookup($0, f)) }.count } ?? hit.count)) }
            if fn == "share" { return .num(rows.isEmpty ? 0 : Double(hit.count) / Double(rows.count) * 100) }
            let nums = hit.compactMap { s -> Double? in field.flatMap { num(lookup(s, $0)) } }
            if fn == "sum" { return .num(nums.reduce(0, +)) }
            guard !nums.isEmpty else { return .null }
            switch fn {
            case "avg": return .num(nums.reduce(0, +) / Double(nums.count))
            case "min": return .num(nums.min()!)
            case "max": return .num(nums.max()!)
            default: return .null
            }
        case .fn(let fn, let argNodes):
            if fn == "streak" {
                let raw: String?
                if case .name(let n)? = argNodes.first { raw = scope.rec?.attrs[n] } else { raw = argNodes.first.map { jsString(value(scope, $0)) } }
                let set = Set((raw ?? "").split(whereSeparator: { $0.isWhitespace }).map(String.init).filter(isDate).map(dayOf))
                var d = todayDay()
                if !set.contains(d) { d -= 1 }
                var n = 0
                while set.contains(d) { n += 1; d -= 1 }
                return .num(Double(n))
            }
            let args = argNodes.map { value(scope, $0) }
            func arg(_ i: Int) -> DPXValue { i < args.count ? args[i] : .null }
            if fn == "has" {
                // has(tags, value): a tags, refs or dates field holds that value.
                let raw: String
                if case .name(let n)? = argNodes.first { raw = scope.rec?.attrs[n] ?? "" } else { raw = jsString(arg(0)) }
                let want: String
                if case .date(_, let iso) = arg(1) { want = iso } else { want = jsString(arg(1)) }
                var parts = raw.split(whereSeparator: { $0.isWhitespace }).map(String.init)
                if raw.isEmpty || raw.first?.isWhitespace == true { parts.insert("", at: 0) }
                if raw.last?.isWhitespace == true { parts.append("") }
                return .bool(parts.contains(want))
            }
            if fn == "month" {
                // month(date): the date's month as YYYY-MM, to compare with a month field.
                let iso: String
                if case .date(_, let d) = arg(0) { iso = d } else { iso = jsString(arg(0)) }
                let m = String(iso.prefix(7))
                return m.isEmpty ? .null : .str(m)
            }
            switch fn {
            case "if": return truthy(arg(0)) ? arg(1) : arg(2)
            case "round":
                guard let x = num(arg(0)) else { return .null }
                let n = num(arg(1)) ?? 0
                let p = pow(10, n)
                return .num((x * p + 0.5).rounded(.down) / p)
            case "floor": return num(arg(0)).map { .num($0.rounded(.down)) } ?? .null
            case "ceil": return num(arg(0)).map { .num($0.rounded(.up)) } ?? .null
            case "abs": return num(arg(0)).map { .num(Swift.abs($0)) } ?? .null
            case "len":
                if case .null = arg(0) { return .num(0) }
                return .num(Double(jsString(arg(0)).split(whereSeparator: { $0.isWhitespace }).count))
            case "days":
                if case .date(let d, _) = arg(0) { return .num(Double(d - todayDay())) }
                return .null
            default: return .null
            }
        }
    }

    /// String(v) as JavaScript writes it.
    static func jsString(_ v: DPXValue) -> String {
        switch v {
        case .null: return ""
        case .num(let n): return jsNumber(n)
        case .str(let s), .literal(let s): return s
        case .bool(let b): return b ? "true" : "false"
        case .date: return "[object Object]"
        case .coll: return "[object Object]"
        }
    }

    static func jsNumber(_ n: Double) -> String {
        if n.isNaN { return "NaN" }
        if n == n.rounded(), Swift.abs(n) < 1e15 { return String(Int(n)) }
        return String(n)
    }

    static func evaluate(_ src: String, _ scope: DPXScope) throws -> DPXValue {
        value(scope, try parse(src))
    }

    /// A value as words on screen: dates by their ISO, numbers plainly.
    static func display(_ v: DPXValue) -> String? {
        switch v {
        case .null: return nil
        case .date(_, let iso): return iso
        case .num(let n): return n.isNaN ? nil : jsNumber(n)
        default: return jsString(v)
        }
    }
}

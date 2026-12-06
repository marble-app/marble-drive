import Foundation

/// The JavaScript's answers for every calc, when and where in the fixtures
/// (fixtures/exprs.json, from export-tree.mjs), and a check that the Swift
/// port gives each one. Used by the Linux check and by DPMLTests.
struct DPExprCases: Decodable {
    enum Answer: Decodable, CustomStringConvertible {
        case null, bool(Bool), num(Double), str(String), date(String), collection(Int), nan

        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if c.decodeNil() { self = .null; return }
            if let b = try? c.decode(Bool.self) { self = .bool(b); return }
            if let n = try? c.decode(Double.self) { self = .num(n); return }
            if let s = try? c.decode(String.self) { self = .str(s); return }
            let d = try c.decode([String: DPJSONScalar].self)
            if case .string(let iso)? = d["date"] { self = .date(iso); return }
            if case .number(let n)? = d["collection"] { self = .collection(Int(n)); return }
            if d["nan"] != nil { self = .nan; return }
            self = .null
        }

        var description: String {
            switch self {
            case .null: return "null"
            case .bool(let b): return "\(b)"
            case .num(let n): return "\(n)"
            case .str(let s): return "\"\(s)\""
            case .date(let d): return "date \(d)"
            case .collection(let n): return "collection of \(n)"
            case .nan: return "NaN"
            }
        }

        func matches(_ v: DPXValue) -> Bool {
            switch (self, v) {
            case (.null, .null): return true
            case let (.bool(a), .bool(b)): return a == b
            case let (.num(a), .num(b)): return Swift.abs(a - b) < 1e-9
            case let (.str(a), .str(b)): return a == b
            case let (.date(a), .date(_, b)): return a == b
            case let (.collection(n), .coll(c, _, _)): return c.items.count == n
            case let (.nan, .num(n)): return n.isNaN
            default: return false
            }
        }
    }

    struct Case: Decodable {
        let fixture: String
        let src: String
        let item: String?
        let page: Bool?
        let form: String?
        let expect: Answer?
        let error: String?
    }

    let today: Int
    /// 2.3: the time `now` was pinned to when the answers were written.
    let now: String?
    let cases: [Case]

    /// What went wrong, one line each; empty when every case agrees.
    func run(_ docs: [String: DPDocument]) -> [String] {
        DPExpr.todayOverride = today
        DPExpr.nowOverride = now
        defer { DPExpr.todayOverride = nil; DPExpr.nowOverride = nil }
        var wrong: [String] = []
        for c in cases {
            guard let doc = docs[c.fixture] else { wrong.append("\(c.fixture): no document"); continue }
            let scope: DPXScope?
            if let id = c.item { scope = doc.item(id).flatMap { doc.scope(of: $0) } }
            else if let f = c.form { scope = doc.node(f).map { doc.scope(ofForm: $0) } }
            else { scope = doc.pageScope }
            guard let scope else { wrong.append("\(c.fixture) \(c.src): no scope for \(c.item ?? c.form ?? "page")"); continue }
            do {
                let v = try DPExpr.evaluate(c.src, scope)
                if c.error != nil { wrong.append("\(c.fixture) \(c.src): JS throws \(c.error!), Swift gives \(v)") }
                else if let e = c.expect, !e.matches(v) { wrong.append("\(c.fixture) [\(c.item ?? c.form ?? "page")] \(c.src): JS \(e), Swift \(v)") }
                else if c.expect == nil, !Answer.null.matches(v) { wrong.append("\(c.fixture) \(c.src): JS null, Swift \(v)") }
            } catch {
                if c.error == nil { wrong.append("\(c.fixture) \(c.src): Swift throws \(error), JS gives \(c.expect.map { "\($0)" } ?? "null")") }
            }
        }
        return wrong
    }
}

enum DPJSONScalar: Decodable {
    case string(String), number(Double), bool(Bool)
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let b = try? c.decode(Bool.self) { self = .bool(b); return }
        if let n = try? c.decode(Double.self) { self = .number(n); return }
        self = .string(try c.decode(String.self))
    }
}

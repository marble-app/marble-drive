import Foundation

// 2.3: a dp-picture's SVG, filled in for one record (or a form), as
// fillPicture() in the web kit's space.js does: any attribute or words may
// hold {expression}, any element may carry `when`, and only the subset both
// kits draw is kept. This part is Foundation only, so the Linux check can
// hold it to the examples; DPPictureView draws what it gives.
enum DPPictureFill {
    static let tags: Set<String> = ["svg", "g", "rect", "circle", "ellipse", "line", "polyline", "polygon", "path", "text", "tspan", "title"]
    static let attrs: Set<String> = ["viewBox", "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2", "points", "d", "transform",
                                     "fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "stroke-linecap", "stroke-linejoin", "stroke-dasharray",
                                     "font-size", "font-weight", "text-anchor", "dominant-baseline"]

    /// picShow(): a value as the words a hole is filled with.
    static func show(_ v: DPXValue) -> String {
        switch v {
        case .null, .coll: return ""
        case .bool(let b): return b ? "true" : ""
        case .num(let n): return n.isFinite ? DPExpr.jsNumber((n * 1000 + 0.5).rounded(.down) / 1000) : ""
        case .date(_, let iso): return iso
        case .str(let s), .literal(let s): return s
        }
    }

    /// picSafe(): nothing that could reach outside the drawing.
    static func safe(_ name: String, _ v: String) -> Bool {
        let low = v.lowercased()
        if low.range(of: #"url\s*\(|javascript:|[<>"]|expression\s*\("#, options: .regularExpression) != nil { return false }
        switch name {
        case "d": return v.range(of: #"^[MLHVCQZmlhvcqz\d\s.,eE+-]*$"#, options: .regularExpression) != nil
        case "transform": return v.range(of: #"^(\s*(translate|scale|rotate)\s*\([\d\s.,eE+-]*\)\s*,?)*\s*$"#, options: .regularExpression) != nil
        case "points", "viewBox": return v.range(of: #"^[\d\s.,eE+-]*$"#, options: .regularExpression) != nil
        default: return true
        }
    }

    /// The words with every {expression} worked out.
    static func holes(_ s: String, _ ev: (String) -> DPXValue) -> String {
        guard s.contains("{") else { return s }
        var out = "", i = s.startIndex
        while i < s.endIndex {
            if s[i] == "{", let close = s[s.index(after: i)...].firstIndex(of: "}"), !s[s.index(after: i)..<close].contains("{") {
                out += show(ev(String(s[s.index(after: i)..<close])))
                i = s.index(after: close)
            } else {
                out.append(s[i]); i = s.index(after: i)
            }
        }
        return out
    }

    /// The template filled in: holes worked out, parts whose `when` does not
    /// hold left out, attributes outside the subset (or unsafe) dropped.
    static func fill(_ n: DPSVGNode, _ ev: (String) -> DPXValue) -> DPSVGNode? {
        guard tags.contains(n.tag) else { return nil }
        if let w = n.attrs["when"], !DPExpr.truthy(ev(w)) { return nil }
        var out = n
        out.attrs = [:]
        for (k, raw) in n.attrs {
            let name = k == "viewbox" ? "viewBox" : k
            guard attrs.contains(name) else { continue }
            let v = holes(raw, ev).trimmingCharacters(in: .whitespacesAndNewlines)
            if v.isEmpty || !safe(name, v) { continue }
            out.attrs[name] = v
        }
        out.text = ["text", "tspan", "title"].contains(n.tag) ? n.text.map { holes($0, ev) } : nil
        out.children = n.children.compactMap { fill($0, ev) }
        return out
    }

    static func numbers(_ s: String) -> [Double] {
        var out: [Double] = []
        let scanner = Array(s.unicodeScalars)
        var i = 0
        while i < scanner.count {
            let c = scanner[i]
            if CharacterSet.decimalDigits.contains(c) || c == "." || c == "-" || c == "+" {
                var j = i + 1
                var seenDot = c == ".", seenE = false
                while j < scanner.count {
                    let d = scanner[j]
                    if CharacterSet.decimalDigits.contains(d) { j += 1; continue }
                    if d == ".", !seenDot, !seenE { seenDot = true; j += 1; continue }
                    if (d == "e" || d == "E"), !seenE { seenE = true; j += 1; if j < scanner.count, scanner[j] == "-" || scanner[j] == "+" { j += 1 }; continue }
                    break
                }
                if let n = Double(String(String.UnicodeScalarView(scanner[i..<j]))) { out.append(n) }
                i = j
            } else { i += 1 }
        }
        return out
    }

    /// viewBox as x, y, width, height; nil unless both sides are positive.
    static func viewBox(_ s: String?) -> (x: Double, y: Double, w: Double, h: Double)? {
        let n = numbers(s ?? "")
        guard n.count == 4, n[2] > 0, n[3] > 0 else { return nil }
        return (n[0], n[1], n[2], n[3])
    }

    enum PathOp: Equatable {
        case move(Double, Double), line(Double, Double), cubic(Double, Double, Double, Double, Double, Double), quad(Double, Double, Double, Double), close
    }

    /// Path data in M L H V C Q Z, either case, as absolute moves.
    static func path(_ d: String) -> [PathOp] {
        var ops: [PathOp] = []
        var x = 0.0, y = 0.0, sx = 0.0, sy = 0.0
        var cmd: Character = "M"
        var nums: [Double] = []
        func flush() {
            let rel = cmd.isLowercase
            let c = Character(cmd.uppercased())
            var k = 0
            func take(_ n: Int) -> [Double]? { guard k + n <= nums.count else { return nil }; defer { k += n }; return Array(nums[k..<k + n]) }
            switch c {
            case "M":
                var first = true
                while let p = take(2) {
                    x = (rel ? x : 0) + p[0]; y = (rel ? y : 0) + p[1]
                    if first { ops.append(.move(x, y)); sx = x; sy = y; first = false } else { ops.append(.line(x, y)) }
                }
            case "L": while let p = take(2) { x = (rel ? x : 0) + p[0]; y = (rel ? y : 0) + p[1]; ops.append(.line(x, y)) }
            case "H": while let p = take(1) { x = (rel ? x : 0) + p[0]; ops.append(.line(x, y)) }
            case "V": while let p = take(1) { y = (rel ? y : 0) + p[0]; ops.append(.line(x, y)) }
            case "C":
                while let p = take(6) {
                    let ox = rel ? x : 0, oy = rel ? y : 0
                    ops.append(.cubic(ox + p[0], oy + p[1], ox + p[2], oy + p[3], ox + p[4], oy + p[5]))
                    x = ox + p[4]; y = oy + p[5]
                }
            case "Q":
                while let p = take(4) {
                    let ox = rel ? x : 0, oy = rel ? y : 0
                    ops.append(.quad(ox + p[0], oy + p[1], ox + p[2], oy + p[3]))
                    x = ox + p[2]; y = oy + p[3]
                }
            case "Z": ops.append(.close); x = sx; y = sy
            default: break
            }
            nums = []
        }
        var buf = ""
        var started = false
        for ch in d {
            if "MLHVCQZmlhvcqz".contains(ch) {
                if started { nums = numbers(buf); flush() }
                buf = ""; cmd = ch; started = true
                if ch == "Z" || ch == "z" { nums = []; flush(); started = false }
            } else {
                buf.append(ch)
            }
        }
        if started { nums = numbers(buf); flush() }
        return ops
    }

    enum Transform: Equatable { case translate(Double, Double), scale(Double, Double), rotate(Double, Double, Double) }

    static func transforms(_ s: String) -> [Transform] {
        var out: [Transform] = []
        guard let re = try? NSRegularExpression(pattern: #"(translate|scale|rotate)\s*\(([^)]*)\)"#) else { return [] }
        let ns = s as NSString
        for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
            let name = ns.substring(with: m.range(at: 1)), n = numbers(ns.substring(with: m.range(at: 2)))
            switch name {
            case "translate": out.append(.translate(n.first ?? 0, n.count > 1 ? n[1] : 0))
            case "scale": out.append(.scale(n.first ?? 1, n.count > 1 ? n[1] : (n.first ?? 1)))
            default: out.append(.rotate(n.first ?? 0, n.count > 2 ? n[1] : 0, n.count > 2 ? n[2] : 0))
            }
        }
        return out
    }
}

extension DPDocument {
    /// A collection's picture: its own, or, for a nested collection, the one
    /// on the records field that shapes it.
    func picture(of collection: DPNode) -> DPPictureTemplate? {
        if let p = collection.picture { return p }
        guard let name = collection.nestedField, let owner = collection.parent, let f = owner.field(named: name) else { return nil }
        return f.picture
    }

    /// The picture filled in for a record, or for a form's values.
    func filled(_ picture: DPPictureTemplate, scope: DPXScope?) -> DPSVGNode? {
        guard let svg = picture.svg, let scope else { return nil }
        return DPPictureFill.fill(svg) { src in (try? DPExpr.evaluate(src, scope)) ?? .null }
    }
}

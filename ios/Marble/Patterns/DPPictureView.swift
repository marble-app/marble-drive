import SwiftUI

// 2.3: a dp-picture drawn natively. DPPictureFill fills the template for a
// record or a form; this draws the filled SVG subset on a Canvas, in the
// picture's own viewBox, scaled to fit the room it is given: rect, circle,
// ellipse, line, polyline, polygon, path (M L H V C Q Z), text, and g with
// translate, scale and rotate. Colours are #rrggbb, a few names, or the
// tokens var(--ink), var(--muted), var(--line), var(--paper), var(--accent).

/// A record's (or a form's) picture, filled and drawn.
struct DPPictureView: View {
    let picture: DPPictureTemplate
    let scope: DPXScope?
    @Environment(DPDocument.self) private var doc

    var body: some View {
        if let svg = doc.filled(picture, scope: scope) {
            DPSVGView(svg: svg)
        }
    }
}

struct DPSVGView: View {
    let svg: DPSVGNode

    private var box: (x: Double, y: Double, w: Double, h: Double) {
        DPPictureFill.viewBox(svg.attrs["viewBox"]) ?? (0, 0, Double(svg.attrs["width"] ?? "") ?? 100, Double(svg.attrs["height"] ?? "") ?? 100)
    }

    var body: some View {
        let vb = box
        Canvas { ctx, size in
            let k: CGFloat = min(size.width / CGFloat(vb.w), size.height / CGFloat(vb.h))
            var c = ctx
            let dx = (size.width - CGFloat(vb.w) * k) / 2 - CGFloat(vb.x) * k
            let dy = (size.height - CGFloat(vb.h) * k) / 2 - CGFloat(vb.y) * k
            c.translateBy(x: dx, y: dy)
            c.scaleBy(x: k, y: k)
            for n in svg.children { DPSVGDraw.node(n, in: c, style: .init()) }
        }
        .aspectRatio(vb.w / vb.h, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

enum DPSVGDraw {
    /// What a part inherits from the groups around it.
    struct Style {
        var fill: String = "#000000"
        var stroke: String = "none"
        var strokeWidth: Double = 1
        var fillOpacity: Double = 1
        var strokeOpacity: Double = 1
        var cap: CGLineCap = .butt
        var join: CGLineJoin = .miter
        var dash: [CGFloat] = []
        var fontSize: Double = 16
        var bold = false
        var anchor = "start"
    }

    static func num(_ s: String?) -> Double? { s.flatMap { DPPictureFill.numbers($0).first } }

    static func color(_ s: String) -> Color? {
        let v = s.trimmingCharacters(in: .whitespaces).lowercased()
        switch v {
        case "none", "transparent": return nil
        case "var(--ink)", "currentcolor": return DPStyle.ink
        case "var(--muted)": return DPStyle.muted
        case "var(--line)": return DPStyle.line
        case "var(--paper)": return DPStyle.paper
        case "var(--accent)": return DPStyle.accent
        case "white": return .white
        case "black": return .black
        case "red": return .red
        case "green": return .green
        case "blue": return .blue
        case "gray", "grey": return .gray
        case "orange": return .orange
        case "yellow": return .yellow
        default: break
        }
        if v.hasPrefix("#") {
            var h = String(v.dropFirst())
            if h.count == 3 { h = h.map { "\($0)\($0)" }.joined() }
            if h.count == 6, let n = UInt32(h, radix: 16) {
                return Color(red: Double((n >> 16) & 0xFF) / 255, green: Double((n >> 8) & 0xFF) / 255, blue: Double(n & 0xFF) / 255)
            }
        }
        return nil
    }

    static func styled(_ n: DPSVGNode, _ s: Style) -> Style {
        var s = s
        let a = n.attrs
        if let v = a["fill"] { s.fill = v }
        if let v = a["stroke"] { s.stroke = v }
        if let v = num(a["stroke-width"]) { s.strokeWidth = v }
        if let v = num(a["fill-opacity"]) { s.fillOpacity = v }
        if let v = num(a["stroke-opacity"]) { s.strokeOpacity = v }
        switch a["stroke-linecap"] { case "round": s.cap = .round; case "square": s.cap = .square; case "butt": s.cap = .butt; default: break }
        switch a["stroke-linejoin"] { case "round": s.join = .round; case "bevel": s.join = .bevel; case "miter": s.join = .miter; default: break }
        if let d = a["stroke-dasharray"] { s.dash = d == "none" ? [] : DPPictureFill.numbers(d).map { CGFloat($0) } }
        if let v = num(a["font-size"]) { s.fontSize = v }
        if let w = a["font-weight"] { s.bold = w == "bold" || (Double(w) ?? 400) >= 600 }
        if let t = a["text-anchor"] { s.anchor = t }
        return s
    }

    static func node(_ n: DPSVGNode, in ctx: GraphicsContext, style: Style) {
        var c = ctx
        for t in DPPictureFill.transforms(n.attrs["transform"] ?? "") {
            switch t {
            case let .translate(x, y): c.translateBy(x: x, y: y)
            case let .scale(x, y): c.scaleBy(x: x, y: y)
            case let .rotate(a, cx, cy):
                c.translateBy(x: cx, y: cy)
                c.rotate(by: .degrees(a))
                c.translateBy(x: -cx, y: -cy)
            }
        }
        if let o = num(n.attrs["opacity"]) { c.opacity *= o }
        let s = styled(n, style)
        let a = n.attrs
        func d(_ k: String, _ v: Double = 0) -> Double { num(a[k]) ?? v }
        switch n.tag {
        case "g", "svg": for k in n.children { node(k, in: c, style: s) }
        case "rect":
            let r = CGRect(x: d("x"), y: d("y"), width: d("width"), height: d("height"))
            let rx = num(a["rx"]) ?? num(a["ry"]) ?? 0, ry = num(a["ry"]) ?? rx
            paint(rx > 0 || ry > 0 ? Path(roundedRect: r, cornerSize: CGSize(width: min(rx, r.width / 2), height: min(ry, r.height / 2))) : Path(r), c, s)
        case "circle":
            let r = d("r")
            paint(Path(ellipseIn: CGRect(x: d("cx") - r, y: d("cy") - r, width: 2 * r, height: 2 * r)), c, s)
        case "ellipse":
            let rx = d("rx"), ry = d("ry")
            paint(Path(ellipseIn: CGRect(x: d("cx") - rx, y: d("cy") - ry, width: 2 * rx, height: 2 * ry)), c, s)
        case "line":
            var p = Path()
            p.move(to: CGPoint(x: d("x1"), y: d("y1"))); p.addLine(to: CGPoint(x: d("x2"), y: d("y2")))
            paint(p, c, s, fill: false)
        case "polyline", "polygon":
            let pts = DPPictureFill.numbers(a["points"] ?? "")
            var p = Path()
            for i in stride(from: 0, to: pts.count - 1, by: 2) {
                let pt = CGPoint(x: pts[i], y: pts[i + 1])
                if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
            }
            if n.tag == "polygon" { p.closeSubpath() }
            paint(p, c, s)
        case "path":
            var p = Path()
            for op in DPPictureFill.path(a["d"] ?? "") {
                switch op {
                case let .move(x, y): p.move(to: CGPoint(x: x, y: y))
                case let .line(x, y): p.addLine(to: CGPoint(x: x, y: y))
                case let .cubic(a1, b1, a2, b2, x, y): p.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: a1, y: b1), control2: CGPoint(x: a2, y: b2))
                case let .quad(a1, b1, x, y): p.addQuadCurve(to: CGPoint(x: x, y: y), control: CGPoint(x: a1, y: b1))
                case .close: p.closeSubpath()
                }
            }
            paint(p, c, s)
        case "text", "tspan":
            let words = n.text ?? n.children.compactMap(\.text).joined(separator: " ")
            guard !words.isEmpty, let ink = color(s.fill) else { return }
            let t = Text(words).font(.system(size: s.fontSize, weight: s.bold ? .semibold : .regular)).foregroundStyle(ink.opacity(s.fillOpacity))
            let r = c.resolve(t)
            let size = r.measure(in: CGSize(width: CGFloat.infinity, height: .infinity))
            let base = r.firstBaseline(in: size)
            let x = d("x") - (s.anchor == "middle" ? size.width / 2 : s.anchor == "end" ? size.width : 0)
            c.draw(r, in: CGRect(x: x, y: d("y") - base, width: size.width, height: size.height))
        default: break
        }
    }

    static func paint(_ p: Path, _ c: GraphicsContext, _ s: Style, fill: Bool = true) {
        if fill, let f = color(s.fill) { c.fill(p, with: .color(f.opacity(s.fillOpacity))) }
        if let st = color(s.stroke), s.strokeWidth > 0 {
            c.stroke(p, with: .color(st.opacity(s.strokeOpacity)), style: StrokeStyle(lineWidth: s.strokeWidth, lineCap: s.cap, lineJoin: s.join, dash: s.dash))
        }
    }
}

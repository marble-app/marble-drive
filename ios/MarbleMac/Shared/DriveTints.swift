import Foundation

/// The two pure parts of the iPhone app's DriveTints (Marble/Design/
/// DriveColors.swift) that the shared drive client calls: reading the Drive
/// page's folder colours, and decoding an attribute's entities. The rest of
/// that file is UIKit, so the Mac keeps this copy; change both together.
enum DriveTints {
    /// The Drive page's `#folder-tints` list, as path → "#rrggbb". Nil when
    /// the source is not a drive page at all.
    static func parse(_ source: String) -> [String: String]? {
        guard source.contains("data-marble") else { return nil }
        guard let open = source.range(of: "id=\"folder-tints\"") else { return [:] }
        let tail = source[open.upperBound...]
        let end = tail.range(of: "</ul>")?.lowerBound ?? tail.endIndex
        let list = String(tail[..<end])
        var out: [String: String] = [:]
        let tag = try? NSRegularExpression(pattern: "<[a-z]+\\b[^>]*>", options: [.caseInsensitive])
        let ns = list as NSString
        for match in tag?.matches(in: list, range: NSRange(location: 0, length: ns.length)) ?? [] {
            let element = ns.substring(with: match.range)
            guard let path = attribute("data-path", in: element), let hex = attribute("data-tint", in: element) else { continue }
            let tidy = hex.trimmingCharacters(in: .whitespaces).lowercased()
            guard tidy.range(of: "^#[0-9a-f]{6}$", options: .regularExpression) != nil, !path.isEmpty, out[path] == nil else { continue }
            out[path] = tidy
        }
        return out
    }

    private static func attribute(_ name: String, in element: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "\(name)=\"([^\"]*)\"") else { return nil }
        let ns = element as NSString
        guard let m = regex.firstMatch(in: element, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return decodeEntities(ns.substring(with: m.range(at: 1)))
    }

    static func decodeEntities(_ s: String) -> String {
        guard s.contains("&") else { return s }
        var out = s
        let named = ["&amp;": "&", "&quot;": "\"", "&#39;": "'", "&apos;": "'", "&lt;": "<", "&gt;": ">", "&rsquo;": "’", "&nbsp;": " "]
        for (k, v) in named { out = out.replacingOccurrences(of: k, with: v) }
        return out
    }
}

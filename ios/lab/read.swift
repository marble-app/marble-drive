// Reads the words off every picture the lab took, with Vision, on the Mac that
// took them. What a person could read on the screen is then held against what
// the page says (lab/screen.mjs).   read <folder of .app.*.png>
import AppKit
import Vision

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
    .filter { $0.lastPathComponent.contains(".app.") && $0.pathExtension == "png" }
    .sorted { $0.lastPathComponent < $1.lastPathComponent }
var out: [String: Any] = [:]
let strip = 1600

for file in files {
    guard let image = NSImage(contentsOf: file), let whole = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    var lines: [[String: Any]] = []
    // In strips, overlapping a little: a picture 8,000 pixels tall is shrunk
    // until nothing on it can be read.
    var top = 0
    while top < whole.height {
        let tall = min(strip, whole.height - top)
        guard let part = whole.cropping(to: CGRect(x: 0, y: top, width: whole.width, height: tall)) else { break }
        let ask = VNRecognizeTextRequest()
        ask.recognitionLevel = .accurate
        ask.usesLanguageCorrection = false
        try? VNImageRequestHandler(cgImage: part).perform([ask])
        for seen in ask.results ?? [] {
            guard let best = seen.topCandidates(1).first else { continue }
            let b = seen.boundingBox
            lines.append([
                "t": best.string,
                "x": Int(b.minX * CGFloat(whole.width)), "y": top + Int((1 - b.maxY) * CGFloat(tall)),
                "w": Int(b.width * CGFloat(whole.width)), "h": Int(b.height * CGFloat(tall)),
            ])
        }
        if top + tall >= whole.height { break }
        top += strip - 120
    }
    out[file.deletingPathExtension().lastPathComponent] = ["w": whole.width, "h": whole.height, "lines": lines]
}
try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]).write(to: folder.appendingPathComponent("words.json"))
print("read \(files.count) pictures")

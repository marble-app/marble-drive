import CryptoKit
import SwiftUI
import UIKit
import WebKit

/// The marks the drive's apps wear, as pictures.
///
/// A page's mark is usually an SVG, which iOS cannot draw from the words of
/// one. WebKit can, so a web view nobody sees draws each once on a canvas and
/// hands back a PNG, kept by what it was drawn from: a mark that changes is
/// drawn again, and one that has not is there before the drive answers.
@MainActor
@Observable
final class AppMarks {
    static let shared = AppMarks()
    /// Points across at three to one: the size a mark is drawn on Home, and
    /// room for larger type.
    static let side = 192

    private(set) var drawn: [String: UIImage] = [:]
    @ObservationIgnored private var asked: Set<String> = []
    @ObservationIgnored private var web: WKWebView?
    @ObservationIgnored private var queue: Task<Void, Never>?
    @ObservationIgnored private let folder: URL?

    init(folder: URL? = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("AppMarks")) {
        self.folder = folder
        if let folder { try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
    }

    /// Draws the marks not drawn yet, one after another.
    func want(_ marks: [String]) async {
        let new = marks.filter { $0.hasPrefix("data:image/") && asked.insert($0).inserted }
        guard !new.isEmpty else {
            await queue?.value
            return
        }
        let before = queue
        let work = Task {
            await before?.value
            for mark in new {
                if let image = await picture(of: mark) { drawn[mark] = image } else { asked.remove(mark) }
            }
            web = nil
        }
        queue = work
        await work.value
    }

    private func picture(of mark: String) async -> UIImage? {
        let file = folder?.appendingPathComponent(Self.name(mark))
        if let file, let data = try? Data(contentsOf: file), let image = UIImage(data: data, scale: 3) { return image }
        var made = Self.pixels(mark)
        if made == nil { made = await draw(mark) }
        guard let data = made, let image = UIImage(data: data, scale: 3) else { return nil }
        if let file { try? data.write(to: file, options: .atomic) }
        return image
    }

    static func name(_ mark: String) -> String {
        SHA256.hash(data: Data("\(side) \(mark)".utf8)).prefix(16).map { String(format: "%02x", $0) }.joined() + ".png"
    }

    /// A mark that is already a picture (PNG, JPEG), as it is.
    static func pixels(_ mark: String) -> Data? {
        guard !mark.hasPrefix("data:image/svg"), let comma = mark.firstIndex(of: ","), mark[..<comma].hasSuffix(";base64") else { return nil }
        return Data(base64Encoded: String(mark[mark.index(after: comma)...]))
    }

    private func draw(_ mark: String) async -> Data? {
        let view = web ?? {
            let setup = WKWebViewConfiguration()
            setup.websiteDataStore = .nonPersistent()
            let made = WKWebView(frame: CGRect(x: 0, y: 0, width: 10, height: 10), configuration: setup)
            web = made
            return made
        }()
        // The mark is a picture to this page, so nothing in it can run.
        let script = """
        const image = new Image(side, side);
        image.src = mark;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = side;
        canvas.getContext('2d').drawImage(image, 0, 0, side, side);
        return canvas.toDataURL('image/png').split(',')[1];
        """
        let said = try? await view.callAsyncJavaScript(script, arguments: ["mark": mark, "side": Self.side], in: nil, contentWorld: .defaultClient)
        return (said as? String).flatMap { Data(base64Encoded: $0) }
    }
}

/// An app's own mark, or the system's symbol for it until that is drawn.
struct AppMark: View {
    let app: DriveApp
    var size: CGFloat = 40

    var body: some View {
        Group {
            if let icon = app.icon, let image = AppMarks.shared.drawn[icon] {
                Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
            } else {
                Image(systemName: app.symbol)
                    .font(.system(size: size * 0.6))
                    .foregroundStyle(Palette.accentInk)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

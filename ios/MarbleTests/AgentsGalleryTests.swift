import XCTest
@testable import Marble

/// A drive answering from memory: each path a status and a body, and every
/// request kept so a test can read what was asked.
final class StubDrive: URLProtocol {
    nonisolated(unsafe) static var routes: [String: (Int, String)] = [:]
    nonisolated(unsafe) static var seen: [URLRequest] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.seen.append(request)
        let path = request.url?.path ?? ""
        let (status, body) = Self.routes[path] ?? (404, "no such route")
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/html"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

@MainActor
final class AgentsGalleryTests: XCTestCase {
    /// The Drive page as the host serves it at /a/drive: the carrier's
    /// script in the head, the tints in a hidden list in the body.
    static let servedDrive = """
    <!doctype html><html><head><script>window.__marble = { v: 12 };</script></head>
    <body><main data-marble-id="root">
    <ul class="folder-tints" id="folder-tints" data-marble-id="foldtints" hidden>
      <li data-marble-id="ilgluvbj" data-path="Ai2" data-tint="#d067bd" data-marble-removable></li>
      <li data-marble-id="i8h2pm17" data-path="Research/MiniHTML" data-tint="#8B5E3C" data-marble-removable></li>
    </ul></main></body></html>
    """

    override func tearDown() {
        DriveTints.shared.forget()
        StubDrive.routes = [:]
        StubDrive.seen = []
        super.tearDown()
    }

    // MARK: folder colours

    func testTintsParseFromTheServedDrivePage() {
        XCTAssertEqual(DriveTints.parse(Self.servedDrive), ["Ai2": "#d067bd", "Research/MiniHTML": "#8b5e3c"])
    }

    /// The host refuses a .mrbl at /drive/file, so the tints are read off the
    /// served page, and the read says it is not a visit.
    func testTintsComeFromTheServedDrivePage() async throws {
        StubDrive.routes = [
            "/drive/file": (400, #"{"error":"a .mrbl is a document, not a file"}"#),
            "/a/drive": (200, Self.servedDrive),
        ]
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubDrive.self]
        let client = LiveDriveClient(origin: URL(string: "https://drive.example")!, secret: "s", configuration: configuration)
        let tints = try await client.driveTints()
        XCTAssertEqual(tints["Ai2"], "#d067bd")
        let asked = try XCTUnwrap(StubDrive.seen.last)
        XCTAssertEqual(asked.url?.path, "/a/drive")
        XCTAssertEqual(asked.value(forHTTPHeaderField: "Sec-Fetch-Dest"), "empty")
    }

    func testANestedFolderWearsItsNearestTintedAncestor() {
        DriveTints.shared.update(["Ai2": "#d067bd"])
        XCTAssertEqual(DriveTints.shared.tint(for: "Ai2/AstaUI/Ai2 Project Notes"), "#d067bd")
        XCTAssertEqual(DriveTints.shared.tint(for: "Ai2/AstaUI"), "#d067bd")
        XCTAssertNil(DriveTints.shared.tint(for: "Ai2x/Doc"))
        DriveTints.shared.update(["Ai2": "#d067bd", "Ai2/AstaUI": "#3366cc"])
        XCTAssertEqual(DriveTints.shared.tint(for: "Ai2/AstaUI/Ai2 Project Notes"), "#3366cc")
        XCTAssertTrue(DriveColors.hasColour("Ai2/AstaUI/Ai2 Project Notes"))
    }

    func testNoTintsFallsBackWithoutError() {
        DriveTints.shared.forget()
        XCTAssertFalse(DriveColors.hasColour("Ai2/AstaUI/Ai2 Project Notes"))
        XCTAssertTrue(DriveColors.hasColour("Research/Notes"))
    }
}

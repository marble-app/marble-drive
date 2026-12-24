import XCTest
@testable import Marble

final class PasskeySignInTests: XCTestCase {
    func testChallengeIsTheVerifiersS256() {
        // RFC 7636, appendix B.
        XCTAssertEqual(PasskeySignIn.challenge(for: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        let verifier = PasskeySignIn.makeVerifier()
        XCTAssertEqual(verifier.count, 43)
        XCTAssertNotEqual(verifier, PasskeySignIn.makeVerifier())
        XCTAssertEqual(PasskeySignIn.challenge(for: verifier).count, 43, "the drive takes exactly 43 characters")
    }

    func testStartURLAndCallback() throws {
        let url = PasskeySignIn.startURL(origin: URL(string: "https://pc-ana.marbledrive.app")!, challenge: "abc", name: "iPhone")
        XCTAssertEqual(url.absoluteString, "https://pc-ana.marbledrive.app/gate/app?challenge=abc&name=iPhone")
        XCTAssertEqual(try PasskeySignIn.code(from: URL(string: "marble-drive://signed-in?code=xyz")!), "xyz")
        XCTAssertThrowsError(try PasskeySignIn.code(from: URL(string: "marble-drive://signed-in?error=cancelled")!)) { error in
            XCTAssertTrue(PasskeySignIn.isCancel(error))
        }
        XCTAssertThrowsError(try PasskeySignIn.code(from: URL(string: "marble-drive://signed-in")!)) { error in
            XCTAssertFalse(PasskeySignIn.isCancel(error))
        }
    }

    func testDriveErrorsReadAsSentences() {
        XCTAssertEqual(PasskeySignIn.sentence("that code was used or has run out; sign in again"), "That code was used or has run out; sign in again.")
        XCTAssertEqual(PasskeySignIn.sentence("Done."), "Done.")
    }
}

/// The drive turning the app's passphrase or key away, and the app noticing.
@MainActor
final class PasskeyRefusalTests: XCTestCase {
    override func tearDown() {
        StubDrive.routes = [:]
        StubDrive.seen = []
        super.tearDown()
    }

    private func stubbed() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubDrive.self]
        return configuration
    }

    func testARefusalSaysWhy() {
        if case .needsPasskey = LiveDriveClient.refusal(#"{"error":"this drive is closed to its passphrase away from its PC; sign in with a passkey","passkey":true}"#) {} else { XCTFail("the switch is on") }
        if case .closed = LiveDriveClient.refusal(#"{"error":"this drive is closed","hint":"POST /gate with the secret"}"#) {} else { XCTFail("a passphrase it doesn't take") }
        if case .wrongSecret = LiveDriveClient.refusal(#"{"error":"sign in first"}"#) {} else { XCTFail("anything else") }
    }

    /// A saved passphrase the drive stopped taking is reported, so the
    /// session can sign out instead of showing an empty drive.
    func testTheClientSaysWhenItIsTurnedAway() async {
        StubDrive.routes = ["/docs": (401, #"{"error":"this drive is closed to its passphrase away from its PC; sign in with a passkey","passkey":true}"#)]
        let client = LiveDriveClient(origin: URL(string: "https://drive.example")!, secret: "old passphrase", configuration: stubbed())
        var told: DriveError?
        client.onRefused = { told = $0 }
        do {
            try await client.signIn()
            XCTFail("refused")
        } catch {}
        if case .needsPasskey = told {} else { XCTFail("told \(String(describing: told))") }
    }

    func testTheSignInAsksTheDriveWhetherOnlyAPasskeyOpensIt() async {
        let origin = URL(string: "https://drive.example")!
        StubDrive.routes = ["/docs": (401, #"{"error":"this drive is closed to its passphrase away from its PC; sign in with a passkey","passkey":true}"#)]
        let only = await PasskeySignIn.passkeyOnly(at: origin, configuration: stubbed())
        XCTAssertEqual(only, true)
        XCTAssertNil(StubDrive.seen.last?.value(forHTTPHeaderField: "Authorization"), "asked with nothing signed in")
        StubDrive.routes = ["/docs": (401, #"{"error":"this drive is closed","hint":"POST /gate with the secret"}"#)]
        let either = await PasskeySignIn.passkeyOnly(at: origin, configuration: stubbed())
        XCTAssertEqual(either, false)
        StubDrive.routes = ["/docs": (503, "waking up")]
        let unknown = await PasskeySignIn.passkeyOnly(at: origin, configuration: stubbed())
        XCTAssertNil(unknown, "no answer says nothing")
    }

    func testTheMessageSaysWhatOpensTheDriveNow() {
        XCTAssertTrue(DriveSession.refusedMessage(.needsPasskey).contains("passkey"))
        XCTAssertFalse(DriveSession.refusedMessage(.closed).contains("passkey"))
    }
}

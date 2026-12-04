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

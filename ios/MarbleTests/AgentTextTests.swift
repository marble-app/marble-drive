import XCTest
@testable import Marble

final class AgentTextTests: XCTestCase {
    func testBlocks() {
        let reply = """
        ### The slower tenth

        - **Morning:** market
          before the crowds
        - [x] Book tea
        1. First
        2. Second

        > A quiet line

        ```swift
        let a = 1
        ```

        | Stop | Time |
        | --- | --- |
        | Tea | 15:30 |

        ---
        Plain words
        on two lines.
        """
        let blocks = MarkdownBlock.parse(reply)
        XCTAssertEqual(blocks.first, .heading(3, "The slower tenth"))
        guard case .list(let items) = blocks[1] else { return XCTFail("a list comes second") }
        XCTAssertEqual(items.count, 4)
        XCTAssertEqual(items[0].text, "**Morning:** market before the crowds")
        XCTAssertEqual(items[1].done, true)
        XCTAssertEqual(items[2].marker, "1.")
        XCTAssertEqual(blocks[2], .quote("A quiet line"))
        XCTAssertEqual(blocks[3], .code("let a = 1", language: "swift"))
        XCTAssertEqual(blocks[4], .table(head: ["Stop", "Time"], rows: [["Tea", "15:30"]]))
        XCTAssertEqual(blocks[5], .rule)
        XCTAssertEqual(blocks[6], .paragraph("Plain words\non two lines."))
    }

    func testVisuals() {
        let done = "Pick one.\n\n```marble-visual Pick the evening\n<button data-answer=\"Empty\">Empty</button>\n```"
        XCTAssertEqual(MarkdownBlock.parse(done).last, .visual("<button data-answer=\"Empty\">Empty</button>", caption: "Pick the evening"))
        // Still arriving: never a half-written card.
        let arriving = "Pick one.\n\n```marble-visual\n<button data-answer"
        XCTAssertEqual(MarkdownBlock.parse(arriving, streaming: true).last, .drawing)
        XCTAssertFalse(MarkdownBlock.parse("#hashtag is not a heading").contains(.heading(1, "hashtag is not a heading")))
    }

    func testPreview() {
        let preview = "### Done\n\n- **Moved** the market\n```marble-visual\n<b>x</b>\n```".previewMarkdown
        XCTAssertEqual(String(preview.characters), "Done Moved the market")
    }

    @MainActor
    func testCardTokens() {
        let light = LiveDocument.tokens(dark: false)
        XCTAssertTrue(light.contains("--accent-ink: #738698;"))
        XCTAssertTrue(light.contains("--paper: #ffffff;"))
        XCTAssertTrue(LiveDocument.tokens(dark: true).contains("--accent-ink: #9dc0dc;"))
        let page = LiveDocument.page(source: "<p>Hi</p>", dark: false, flush: true)
        XCTAssertTrue(page.contains("<div class=\"marble-fit\" data-flush><p>Hi</p></div>"))
        XCTAssertTrue(page.contains("webkit.messageHandlers.marbleVisual"))
    }
}

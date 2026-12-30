# Reader

Reader is a native app for the books and papers in a drive's `Reading`
folder. It opens on the shelves and, once a book is open, shows nothing but
the page: no bars, no clock, no home line. A tap in the middle of the page
brings the bars back; a tap near either edge, or a swipe, turns the page.

## Install it on your phone

On the Mac your iPhone is plugged into, with Xcode signed in to your Apple
Account:

    curl -fsSL https://raw.githubusercontent.com/marble-app/marble-drive/main/ios/tools/reader-phone.sh | bash

It pulls the code, builds it, signs it with your team and installs it. Run the
same line again for a newer version. The tests can run on another Mac (below);
this one only builds.

By hand:

Generate the project as the main README says (`xcodegen generate` in `ios/`),
open `Marble.xcodeproj`, choose the **Reader** scheme and your phone, set your
team under Signing & Capabilities for the Reader target, and press Run. The
Debug build is optimised, so cutting a paper's pages is quick on the phone.

If the Marble app is signed in on the same phone and signed by the same team,
Reader opens signed in to the same drive. Otherwise it asks for the drive's
address and passphrase, the same two things Marble asks for. "Look around a
sample shelf first" opens a small shelf that lives in the app (a few chapters
of Walden and a five-page paper set from Darwin), which is also what CI photographs.

## Books

A book is a reader document made by the drive's book-reader skill
(`Reading/Books/<Title>.mrbl`), listed on `Reading/Library.mrbl`. Reader
parses the document's HTML itself (`Book/HTML.swift`, `Book/Book.swift`) and
sets each chapter with TextKit (`Book/Typesetter.swift`): the same eight faces
the web reader carries, the same size steps, line spacing, indents, verse,
footnotes, figures, letters in their pen colour and the drawn faces at the
head of a chapter. Pages are TextKit 1 containers in a page view controller,
sliding or curling; scroll mode is one TextKit 2 text view. A wide iPad on its
side shows two pages at once.

Everything the web reader keeps in the file, Reader keeps in the file too, as
ops on the drive's own change list: where you are (`data-at` on the body,
written once you stop on a page), type and colour (`data-size`, `data-face`,
`data-theme`, `data-flow`, `data-spacing`) and highlights (one
`<mark class="hl" data-marble-id data-g>` per run of text, filed as `setInner`
on the paragraph). So the iPad, the web and the phone open a book where any of
them left it. The page turn, "show page and time left" and "keep the screen
on" are the phone's own and stay on it.

## Papers

Papers are the PDFs in the reading folder; their titles, authors and pages
come from the rows of the drive's Paper Reader page when there is one. A paper
opens re-wrapped to the screen's width (`Paper/Reflow.swift`). Nothing is read
as text: each word stays the ink the PDF drew. The column cutter looks at the
page in grey at a pixel a point, drops the running head and foot and the
arXiv stamp, finds the gutter, and cuts the page into strips in reading order.
The word cutter looks at each strip at three pixels a point and finds lines,
words, figures, paragraph breaks and end-of-line hyphens. The words are then
set again in one column at the reading size, drawn as masks in the page's ink
colour (so the dark and paper themes work), and figures are drawn whole.
"Printed page" shows the PDF as it is. The page you are on goes back to the
paper's row (`data-at`) as the web reader keeps it.

## Away from the drive

Every book and paper on the shelves is kept on the phone after the first look.
Changes made away from the drive wait in an outbox and go in order, once each,
when the drive can be reached; the library says how many are waiting.

## Checking a change

`ReaderTests` read the sample book, put a highlight on and take it off again
byte for byte, typeset every chapter, read the shelves, and cut the sample
paper. `ios/tools/reader-check.sh` builds the app, runs those tests,
photographs the sample shelf in the Simulator and builds Release for a phone.
GitHub runs it on every push (`.github/workflows/ios-reader.yml`).

A Mac of your own can run it too, for a computer that has no Xcode. On that
computer, `ios/tools/mac-build.sh line` prints a line to paste in the Mac's
Terminal once. After that, `ios/tools/mac-build.sh` sends the checkout as it
stands and brings the logs and pictures back to `ios/build-results/`. The Mac
needs Xcode 26 or later and Remote Login, and has to be awake. An Intel Mac
stops at Xcode 26 (26.3 on macOS 15), which is enough to build and test. The key it adds starts
only the build, and only from that one computer. What it builds still runs as
you, so a public repository's Mac is better not made a GitHub runner, where
anyone's pull request could reach it.

# Marble for iPhone and iPad

A native SwiftUI app for a Marble drive. Every document opens as an app drawn
for the phone, and the web page is one tap away.

## How a page becomes native

Each document runs as its own web page in a `WKWebView`, exactly as it does in
a browser: its own script, the host's runtime, the live stream of edits.
`Marble/Engine/native.js` runs inside that page, reads what it shows (headings,
sections, lists, cards, boards, tables, fields, switches, choices) and posts it
to the app as a small tree. `NativePage` draws the tree with SwiftUI.

A gesture on the native screen goes back to the page's own element
(`PageEngine.act`): a press is a click on its button, typing lands in its field,
a tick presses its toggle. The page's wiring files the op, so an edit on the
phone is the same edit the web would have made, saved and undone the same way.
When the page changes (an agent's edit arriving, another tab, the page's own
script) native.js posts a new tree and the native view animates to it, keyed by
`data-marble-id`.

A page you write in, such as a note, is the one place the app does not press
the page's controls. The note is one native text view; each keystroke goes to
the page as a range of its lines and the words that replace it, and native.js
lands it the way a browser lands typing (keydown, beforeinput, the change,
input), so the page's own editor files it with its ids, marks and undo. The
page answers each keystroke with the note as it now is, so what the page made
of it (`->` became `→`, `- ` became a bullet) shows at once. The page's
formatting bar, if it has one, sits above the keyboard, and the app tells the
page where the selection is before a button is pressed.

What has no native counterpart (a canvas, a chart, a drawing) shows as a
picture of the live page's own drawing, and opens in the page. The compass
button at the top of every document switches to the web page itself, which has
been running underneath all along.

## Build and run

You need a Mac with Xcode 26 and XcodeGen.

```sh
brew install xcodegen
cd ios
xcodegen generate
open Marble.xcodeproj
```

Choose your team under Signing & Capabilities for the Marble target, pick your
iPhone and press Run. With a free Apple ID the app runs for seven days before
it needs installing again; a paid developer membership lifts that and allows
TestFlight.

Sign in with your drive's address (for example `name.marbledrive.app`, or
`192.168.1.20:4401` on the same network) and its passphrase. The passphrase is
kept in the Keychain and sent as a bearer token; the live pages get the gate's
cookie.

## The sample drive

Launch with `-MarbleDemo YES` (or press "Look around a sample drive") to open a
drive that lives in the app: four sample pages in `Marble/Resources/Fixtures`
and a few agent conversations. `-MarbleScreen doc:Groceries` (or `folder:Home`,
`web:Groceries`, `agents`, `chat:c1`, `search`, `signin`) opens a screen at
launch. `-MarbleWrite "words⏎more"` types into the page's note through the
native text view (⏎ a return, ⌫ the delete key) and logs what the page made
of it.

## CI

`.github/workflows/ios.yml` builds the app on a macOS runner, runs the unit
tests and photographs every screen of the sample drive in the Simulator, in
light and dark. The pictures are the `shots` artifact of each run.

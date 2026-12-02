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

## Today

A drive with a daily page (the one `MARBLE_DRIVE_DAY_TARGET` names, or what
`/today` opens) shows it at the top of the Drive tab as a card in the page's
own colours: the day's title, its one to three things to do and today's hours.
The card opens Today, which draws the rest natively: the draft to push, the
sky, the front page's first stories, the to-dos, the best papers and the road
ahead. The drive reads all of it off the live page (`GET /drive/day`,
`server/day.js`), so a row ticked on the web reads as ticked here, and ticking
one here (`POST /drive/day/tick`) files the same edit the page's own check
does. What the top of the page doesn't say (front page, sky, papers, dates
ahead) comes from `<meta name="day:brief">`, which the day's run writes.

## Notifications

The drive keeps a list of notices: an agent finished, an agent needs your
answer, a scheduled run changed a page, the day's page is ready
(`server/notices.js`, `server/notice-taps.js`). The app hears them three ways:

1. Apple's push, with the app closed. This needs the drive to have an APNs
   key, and the app to be signed by a paid Apple Developer team.
2. The drive's feed, while the app is open: a banner for anything not on
   screen.
3. Background refresh, when iOS lets the app look (its own pace, often
   tens of minutes apart).

When push works, 2 and 3 post nothing, so nothing is said twice. Account ›
Notify me when picks which kinds this iPhone hears.

A permission an agent asks for ("Allow Bash?", with the command under it)
carries Allow and Deny: press and hold the notification to answer without
opening the app. Allow asks for Face ID first. Once the ask is answered
anywhere, on the web, in the app, or by its turn ending, the drive takes the
notification back down (a silent push, or the feed while the app is open).
Asks are time-sensitive, so they come through a Focus.

To turn push on, once:

1. In [developer.apple.com](https://developer.apple.com/account/resources/authkeys/list)
   › Keys, make a key with **Apple Push Notifications service (APNs)** and
   download its `.p8` (Apple offers it once). Note its Key ID and your Team ID.
2. On the computer that runs the drive, keep the key somewhere private and set,
   in the drive's environment:
   ```sh
   MARBLE_APNS_KEY_FILE=/path/to/AuthKey_XXXXXXXXXX.p8
   MARBLE_APNS_KEY_ID=XXXXXXXXXX
   MARBLE_APNS_TEAM_ID=YYYYYYYYYY
   # MARBLE_APNS_TOPIC=app.marbledrive.Marble   (the bundle id, if you changed it)
   ```
   then restart the drive. `GET /drive/notices` says `"pushing": true` once it
   has read the key.
3. Run the app from Xcode with your team chosen. It registers this iPhone with
   the drive the first time notifications are allowed.

With a free Apple ID, Xcode refuses the Push Notifications capability: delete
the `entitlements:` block in `project.yml` and generate the project again. The
app still hears notices while open and in the background.

## The sample drive

Launch with `-MarbleDemo YES` (or press "Look around a sample drive") to open a
drive that lives in the app: four sample pages in `Marble/Resources/Fixtures`
and a few agent conversations. `-MarbleScreen doc:Groceries` (or `today`, `folder:Home`,
`web:Groceries`, `agents`, `chat:c1`, `search`, `signin`) opens a screen at
launch. `-MarbleWrite "words⏎more"` types into the page's note through the
native text view (⏎ a return, ⌫ the delete key) and logs what the page made
of it.

## CI

`.github/workflows/ios.yml` builds the app on a macOS runner, runs the unit
tests and photographs every screen of the sample drive in the Simulator, in
light and dark. The pictures are the `shots` artifact of each run.

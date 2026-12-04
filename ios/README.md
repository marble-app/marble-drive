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
picture of the live page's own drawing, and opens in the page.

A last pass tidies what would read twice on a phone: a short label set
beside a field ("Tempo [107] BPM") becomes the field's own label and unit,
and a table of contents whose rows repeat the page's sections goes, because
the native list of sections already is the contents. The compass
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

Choose your team under Signing & Capabilities for both targets, Marble and
MarbleWidgets (`xcodegen generate` clears the choice, so choose again after
each one), pick your iPhone and press Run. With a free Apple ID the app runs
for seven days before it needs installing again; a paid developer membership
lifts that and allows TestFlight.

To send a build to TestFlight, raise `CURRENT_PROJECT_VERSION` in
`project.yml` above the last build you uploaded (App Store Connect refuses a
number it has seen), generate the project, choose "Any iOS Device" and use
Product › Archive, then Distribute App › TestFlight & App Store. CI makes the
same Release build for a phone on every push, without signing, so a failure
there shows before you archive. `Marble/PrivacyInfo.xcprivacy` gives the
reason the app reads UserDefaults, which App Store Connect asks of every
upload. It says the app collects no data, which holds while it talks only to
your own drive; look at it again before a public release.

Sign in with your drive's address (for example `name.marbledrive.app`, or
`192.168.1.20:4401` on the same network) and its passphrase. The passphrase is
kept in the Keychain and sent as a bearer token; the live pages get the gate's
cookie.

**Sign in with a passkey** does the same without the passphrase, and is the
only way in from outside once the drive's **Only a passkey opens the drive**
is on (its Passkeys page). It opens the drive's `/gate/app` in the system's
sign-in sheet, where Face ID and iCloud Keychain work as in Safari; the owner
allows the app there, and the drive hands back a one-time code on
`marble-drive://signed-in` that the app trades, with the PKCE verifier it kept,
for a key of its own (`Marble/App/PasskeySignIn.swift`). The key takes the
passphrase's place in the Keychain, and the drive lists it under Signed-in apps
with a Sign out.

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

### The day as a story

Today opens the day as a story too: full screens in the day's colours, one
thought to a screen. Tap the right of a screen to go on and the left to go
back, or swipe. The story is the day page's own: the build marks which of its
components are in the story and in what order (`data-story`, `-seq`, `-pack`,
`-view`, `-own`), and `native.js` (`readStory`) reads them off the live page
into units the app packs into screens, a few short rows to a screen and a row
someone has to read on a screen of its own. Rows tick and take a note, papers
and stories open, the draft to push copies, the painting shows whole. Every
one of those presses or types on the page's own control, so the page files it.
A component the app has no drawing of its own for (the projects, the calendar,
a season, a shape the day grew) shows as itself: a copy of its markup with its
controls taken out, in the page's own styles. Until the live page is open, the
story is drawn from the drive's summary of the day, so it opens at once. Which
reading was chosen is filed on the page (`data-read`) as the page's own toggle
files it, and a day last read as a story opens as one.

## Notes

A notes app (the drive's note starter, and every note made from it) is drawn
as Notes is: the list of notes with search, and a page to write in, a note
opening over the list on an iPhone and beside it on an iPad. Opening, making
and deleting a note press the page's own rail; typing goes to the open note
through the native text view, with the page's formatting bar above the keyboard.

## Agents

The Agents tab is a feed of cards, one a conversation, each the widget its
newest turn drew. They are grouped by what is ready for you: a question
waiting, work finished and not yet read, work under way, then the rest. A card
wears the colour of the folder its agent works in, the same colour the Drive
page gives the folder, so work in one folder reads apart from work in another.

A conversation reads turn by turn: what you asked, the work done folded into
one line (the words the agent said on the way, and its steps when they are
shown), the widget it drew, and the answer it ended on, in full. While a turn
runs, how it stands sits above the composer, its live widget with it. The
composer takes pictures (the library, the camera, the clipboard) and sends them
as the drive's own composer does, and its model menu changes the model, the
effort and the Claude login for the next turn.

## How it looks and moves

The app wears the drive's Design System, and `Marble/Design/Theme.swift`
holds it. Every screen is set in the system sans, pages included: a page set
in a serif on the web still reads in the sans here, and weight and size carry
the hierarchy (regular for context, medium for a name, semibold for a
heading). Content sits 16 points from the screen's edge, where the
navigation bar's large title starts, so the title and the first word under
it line up. `Space`, `Radius` and the `surface()` card are the only ways a
screen sets space, corners and cards, and `Motion` the only way it moves: a
press answers in 100 ms, in colour; what arrives or folds settles on one
critically damped spring; a view switch crossfades.

The tab bar is for moving between lists. What a list opens (a page, a
conversation, the day) hides it, so the ask bar or the composer is the only
thing at the foot of the screen. Reading down a page folds the ask bar to a
round button, and turning back up brings it back. A page whose title is too
long for the bar sets it as its heading, and the bar takes the title over
once the heading has scrolled under it.

Today, a recent page and an agent's card open with a zoom out of the card
and close back into it, so the way back is the way in. Rows push as rows do.

## Widgets and the Lock Screen

An agent at work is on the Lock Screen and in the Dynamic Island as a Live
Activity, and the Agents widget keeps the agents in sight on the Home Screen
(small, medium and large) and on the Lock Screen. Each shows the same three
things at its own size: where the work is and how it stands (a dot in the
folder's colour, the caution colour when it waits on you), what the
conversation is called, and the glance of the widget its turn draws.

That widget is HTML, and a Lock Screen or a Home Screen widget draws natively
from a few kilobytes, so each drawing carries its glance: a title, what is
happening now, a count when the work counts ("3 of 4"), and up to four of
its rows, each done, now, next or failed. The drawing skill asks the drawer
for it as an inert JSON block at the end of the drawing
(`<script type="application/json" data-glance>`); the drive reads it, or, for
a drawing without one, reads its first heading, an "n of m" and its list
rows (`server/agent/glance.js`), and keeps it on the event and on the chat.

The app starts a Live Activity for each agent at work, three at most, while
it is open (iOS lets an app start one only then), and keeps it current while
it runs. It ends one with how the turn ended and leaves it on the Lock Screen
for a quarter of an hour. Stop stops the turn without opening the app. Each
activity's push token goes to the drive (`POST /drive/push/live`), which,
once it has an APNs key (see Notifications), pushes each new drawing, a
question waiting and the turn's end to it with the app closed
(`server/live-activities.js`). Without a key the activity's clock still runs,
and its state catches up whenever the app looks.

The widget reads what the app last saw (the app group's `agents.json`,
written whenever the agents change) and, when that is over two minutes old,
asks the drive itself with a copy of the sign-in kept in a keychain group the
widget shares. It looks again every five minutes while an agent works and
every half hour otherwise, within what iOS allows. Settings › Agents at work
on the Lock Screen turns the Live Activities off.

`-MarbleScreen glance` draws every widget size, the Live Activity and the
Dynamic Island in the app from the sample drive's agents, which is how CI
photographs them.

## Colours

Folders and documents wear the Drive page's colours: a folder the tint chosen
for it there (read from the page's `#folder-tints`), else its realm's, else
grey; a document the drive's blue. After dark a folder is lifted to a mid tone
with its hue kept, as the Drive page's grid does.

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
the `aps-environment` and time-sensitive lines from the app's `entitlements:`
in `project.yml` and generate the project again. Keep the app group and the
keychain group, which the widgets read. The app still hears notices while
open and in the background.

## The sample drive

Launch with `-MarbleDemo YES` (or press "Look around a sample drive") to open a
drive that lives in the app: sample pages in `Marble/Resources/Fixtures` (a notes app and a day page among them)
and a few agent conversations. `-MarbleScreen doc:Groceries` (or `today`, `story`, `folder:Home`,
`web:Groceries`, `agents`, `chat:c1`, `search`, `signin`) opens a screen at
launch; `-MarbleStoryAt 3` starts the story at its fourth screen and
`-MarbleOpenNote YES` opens the Notebook's note. `-MarbleWrite "words⏎more"` types into the page's note through the
native text view (⏎ a return, ⌫ the delete key) and logs what the page made
of it.

## CI

`.github/workflows/ios.yml` builds the app on a macOS runner, runs the unit
tests and photographs every screen of the sample drive in the Simulator, in
light and dark. The pictures are the `shots` artifact of each run.

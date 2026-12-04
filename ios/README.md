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

You only need Xcode to try something before it merges: every push to main
that touches `ios/` reaches the phone through TestFlight (below).
`Marble/PrivacyInfo.xcprivacy` gives the reason the app reads UserDefaults,
which App Store Connect asks of every upload. It says the app collects no
data, which holds while it talks only to your own drive; look at it again
before a public release.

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
with a Sign out. A passkey made at the drive's edge address
(`name.marbledrive.app`) works at its PC address (`pc-name.marbledrive.app`)
too, so either address signs the app in.

If the drive turns the saved passphrase or key away (a 401: the switch went
on, or the app was signed out on the Passkeys page), `LiveDriveClient` tells
the session, which signs out, keeps the address and says why, instead of
showing an empty drive. The sign-in asks the drive, as the address is typed,
whether only a passkey opens it from here (`PasskeySignIn.passkeyOnly`); if so
it leads with **Sign in with a passkey** and keeps the passphrase behind
**Use the passphrase**. CI photographs that screen as `signin:passkey`.

## TestFlight

Every push to main that touches `ios/` builds the app, signs it and sends it
to TestFlight (`.github/workflows/ios-testflight.yml`, `ios/fastlane/Fastfile`).
Its build number is one more than the last one App Store Connect has, so
nothing is committed back. The phone gets it from the TestFlight app, by
itself when that app's Automatic Updates is on, usually 15 to 30 minutes after
the merge. Each run's summary names the build. A pull request that changes
the pipeline runs the same archive unsigned. Until the secrets below are set,
a push only leaves a notice on its run.

CI signs by hand with one distribution certificate you export once, because
Xcode's automatic signing would make a new certificate on every run. The App
Store profiles for the app and the widgets extension are made, and renewed
when the app's capabilities change, through the API.

Once, in this order:

1. Join the Apple Developer Program at developer.apple.com/programs/enroll.
   Your Team ID is under developer.apple.com/account › Membership details.
2. Run the app once from Xcode (above) with your team chosen on both targets.
   Automatic signing registers the two bundle ids, the App Group, push and
   time-sensitive notices with Apple, and the pipeline's profiles take them
   from there. Do it again only when the app gains a capability.
3. In appstoreconnect.apple.com › Apps › + › New App: iOS, any name the store
   has free (the Home Screen still says Marble), bundle id
   `app.marbledrive.Marble`, SKU `marble-ios`, Full Access.
4. In that app › TestFlight › Internal Testing › +, make a group with
   automatic distribution on and add yourself. Install TestFlight on the
   iPhone, accept the invite, and turn on Automatic Updates for Marble.
5. In App Store Connect › Users and Access › Integrations › App Store Connect
   API › Team Keys › + (press Request Access first if it asks): name it
   GitHub, access Admin, since it makes the signing profiles. Download the
   `.p8`, which Apple offers once, and note its Key ID and the Issuer ID shown
   above the list.
6. In Xcode › Settings › Accounts › your team › Manage Certificates › + ›
   Apple Distribution. Then in Keychain Access › login › My Certificates,
   right-click "Apple Distribution: …" › Export, as a `.p12` with a password.
7. On the Mac, run `ios/tools/testflight-secrets.sh`. It asks for the Team ID,
   Key ID, Issuer ID, the two files and the password, stores them as the
   repository's Actions secrets (`APPLE_TEAM_ID`, `ASC_KEY_ID`,
   `ASC_ISSUER_ID`, `ASC_KEY_P8`, `IOS_DIST_P12`, `IOS_DIST_P12_PASSWORD`) and
   offers to start the first build. To set them by hand instead: the
   repository › Settings › Secrets and variables › Actions.

The certificate lasts a year. When it runs out, repeat steps 6 and 7.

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

The Agents tab shows today's agents, in four sections by what each needs from
you: Needs you (a question waiting), Working, Ready to read (finished, not yet
read, or stopped with an error), then Done. The day turns at 4 a.m., so a late
night's work is still tonight's until morning, and anything waiting on you or
still running is always today's. Earlier days fold into stacks under Earlier,
newest first, each saying how many conversations it holds and how many are
new; tap one to lay it out like today, and Show less to fold it again.

It shows them at one of three densities, from the toolbar's menu or by pinching:

- **One at a time**: a page per agent, the screen's height, its widget large and
  live (its buttons work), what it said filling the rest. A flick moves exactly
  one page.
- **Grid**: two tiles across (more on an iPad), each the agent's widget drawn
  small, an ask's answers, or its last words.
- **List**: a row per agent. Swipe left to archive, right to mark as read.

Pinch out to come closer (list, grid, one), in to see more; the agent under
your fingers stays in view. Long-press a tile or a page for a preview and
Open, Open the page, Mark as read and Archive. Everything wears the colour of
the folder its agent works in, as the Drive page gives it: a folder with no
colour of its own wears its nearest coloured ancestor's, so work in
`Ai2/AstaUI` is Ai2's pink. The colours are read from the Drive page the host
serves (`/a/drive`, its `#folder-tints` list).

A card opens into its conversation by growing out of it. The conversation is
built around the widget: each turn reads what you asked, the work done folded
into one line (the words the agent said on the way, and its steps when they
are shown), the answer it ended on in full, and then the widget it drew. The
newest widget is the screen's hero, washed in its folder's colour and live
while the turn runs, and the screen opens on it: its foot at the foot of the
screen, or its top when it is taller than the screen. Scroll up for the
history.

The composer waits folded into a glass capsule: Reply when the agent is idle;
what it is doing, for how long, and Stop while it works. Tap it for the full
composer, which takes pictures (the library, the camera, the clipboard) and
sends them as the drive's own composer does, and whose model menu changes the
model, the effort and the Claude login for the next turn. A question the agent
asks waits above the capsule, answered in place. Swipe the capsule left for the
next agent and right for the previous one, in the order the tab showed when
you opened the conversation; going back shrinks into the card of the agent you
ended on. A swipe anywhere else still goes back.

## Projects

The third tab shows what you have to do, project by project. An agent on the
drive compiles it: the app keeps one conversation for this per drive (titled
Projects, and kept out of the Agents tab), and a compile is one turn in it.
The message says only "Compile my projects."; the instructions ride in the
turn's brief (`ProjectsBrief`, which the agent reads and the chat never
shows). They ask the agent to look over its agents, the last two weeks'
pages and any to-do lists, and to answer with a ` ```marble-projects ` block
(JSON: a headline, and per project its folder, state, progress, next step and
items, each linking `doc:<path>` or `chat:<id>`) and a ` ```marble-visual `
picture of the whole board, in the form that fits the week and never a table,
in which each project is a `data-answer="project:<name>"` button. The picture
colour-codes each project by its state and gives each state an icon (needs
you, moving, waiting, stalled, done), shows each project's items as counts
with icons of their own, and says what the icons mean in words.

The board is kept on the phone per drive (`ProjectsCompiler`), so the tab
opens on it at once; it is compiled again when the tab appears and the board
is more than six hours old, or on a pull or the toolbar's button. Every
compile is an agent turn on your Claude account, which is why it is not one
per glance: before it sends one, the tab asks the drive how the last went (a
compile still going is watched, one that finished while the app was away is
read), and after one is sent the tab appearing sends no other for half an
hour, however it ended. A compile's reply that is not a board keeps the last
board and says so, with a link to the conversation; something you write in
that conversation yourself is answered there, and only a board in the answer
changes the tab. The sample drive's board lasts
only as long as the app. Before the first board, the tab
shows the projects the phone can see on its own: the last two weeks' agents
by folder (`ProjectFloor`).

A project opens to its next step, its items under Waiting on you, To do, In
progress and Done (folded), and the agents at work in its folder. Each item
can be acted on. Its ring ticks it done, or back. A swipe right ticks it; a
swipe left takes it off the board (with Undo for a few seconds) or starts an
agent on it; a long press has the same and Copy. A press on its words opens it
in place to what it involves and buttons for its page, its conversation, Ask
an agent (the composer opens on a draft about it, on its page when it has
one) and Done. An item an agent was started on reads as under way and leads
to that conversation. Done has Clear, which takes the done items off.

What you do to items is kept on the phone beside the board, per drive, as
marks (`ItemMark`, keyed by project and item title). They are laid over the
board and over every board after it, and the next compile's brief lists them
(as many as fit under the host's 4,000 characters) so the agent counts what
you ticked as done and leaves out what you took off. A mark goes once a board
no longer lists its item, and after 30 days in any case.

`MarbleUITests` drives that path on the sample drive (open, step both ways,
Stop, compose, back), the tab bar, the top of the tabs, and Projects (a
project, an item, its page; a press on the picture; ticking an item, taking
one off and putting it back; asking an agent about one). It has a scheme of its
own that CI does not run:

```sh
xcodebuild test -project Marble.xcodeproj -scheme MarbleFlow -destination 'platform=iOS Simulator,name=iPhone 17'
```

## How it looks and moves

The app wears the drive's Design System, and `Marble/Design/Theme.swift`
holds it. Every screen is set in the system sans, pages included: a page set
in a serif on the web still reads in the sans here, and weight and size carry
the hierarchy (regular for context, medium for a name, semibold for a
heading). Content sits 16 points from the screen's edge. The top of each
tab (and of a project) is one surface (`paperTop()`): a single row, the title
small between the glass buttons, on paper that runs from the screen's edge to
the foot of the bar and fades into the page over 20 points, so what scrolls up
goes under the paper instead of showing through it. Nothing pins under the
bar: section headings scroll with their section. (iOS 26 draws a large title
under anything laid over the top of the screen, so the tabs' titles stay in
the row.) `Space`, `Radius` and the `surface()` card are the only ways a
screen sets space, corners and cards, and `Motion` the only way it moves: a
press answers in 100 ms, in colour; what arrives or folds settles on one
critically damped spring; a view switch crossfades.

The tab bar (Drive, Agents, Projects) is for moving between lists, and stays
where it is: it never shrinks away on a scroll. What a list opens (a page, a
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
   › Keys, make a key with **Apple Push Notifications service (APNs)**
   (Sandbox & Production, if it asks) and download its `.p8` (Apple offers it
   once). Note its Key ID and your Team ID.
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
3. Open the app, from TestFlight or from Xcode. It registers this iPhone with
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
`web:Groceries`, `agents`, `chat:c1`, `projects`, `project:Kyoto%20trip`,
`signin`) opens a screen at launch; `agents:c3` opens the Agents tab with that agent in view, and
`-agents.density one` (or `grid`, `list`) sets its density and holds it: while
the argument is given, the View menu and a pinch cannot change it. Its
conversations span today, yesterday and three days ago, with one in
`Home/Garden/Seed Plan`, a folder that wears Home's colour, and
`-MarbleOpenDays YES` opens the earlier days. A compile on the sample drive
comes back after a second and a half with a board about its folders;
`-MarbleProjectsDelay 60` holds it, for a picture of the wait. Archiving one hides it until the
app quits, and `chat:c7` has a widget taller than the screen. `-MarbleStoryAt 3` starts the story at its fourth screen and
`-MarbleOpenNote YES` opens the Notebook's note. `-MarbleWrite "words⏎more"` types into the page's note through the
native text view (⏎ a return, ⌫ the delete key) and logs what the page made
of it.

## CI

`.github/workflows/ios.yml` builds the app on a macOS runner, runs the unit
tests and photographs every screen of the sample drive in the Simulator, in
light and dark, the Agents tab at each density (`agents@one`, `agents@grid`,
`agents@list`; `SCREENS="agents@grid chat:c3" tools/screenshots.sh …` takes
just those). The pictures are the `shots` artifact of each run. It also
makes the Release build for a phone, unsigned. `ios-testflight.yml` is the
upload (see TestFlight).

## Marble for Mac

`MarbleMac/` is the Mac app, in this project as the `MarbleMac` target and
scheme (the plan is the drive's Notes and Sketches/Drive and Sharing/Marble
for Mac). The drive stays on the PC: the app opens each page from it in
WebKit, as the web and this app do, under a native frame (a sidebar with the
drive's tree, the page, the title in the toolbar). It shares this app's
drive client and models (`Marble/Net`) and its passkey sign-in, and it runs
no host.

What it will keep offline is applied with the drive's own sync engine:
`MarbleMac/Engine/marble-sync.js` is `@bdhmin/marble/sync` bundled for
JavaScriptCore by `tools/mac-engine/build.mjs` (run it after a new
`@bdhmin/marble` release and commit the result). `.github/workflows/mac.yml`
fails when the bundle is stale, and runs the seeded edits in
`tools/mac-engine/parity.js` in Node and in JavaScriptCore and compares
every byte. The same workflow builds the app, runs `MarbleMacTests` (the
engine in the app, the local server, and the origin check that decides how
the cache is built; look for `SPIKE` lines in the log), makes a sandboxed
Release build and photographs the sample drive (the `mac` artifact).

To run it: `xcodegen generate`, open the project, choose the `MarbleMac`
scheme and My Mac. `-MarbleDemo YES` opens the sample drive and
`-MarblePage Home/Groceries` opens a page at launch. It has the iPhone app's
bundle id, so in App Store Connect it is the same app with macOS added.

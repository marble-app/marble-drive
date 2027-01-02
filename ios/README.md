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

Where a page's author knows better than a reading of it, the page can say so.
`data-marble-phone="picture"` on an element shows that part as the page draws
it, and a tap on it is a tap on the page; `data-marble-phone="skip"` leaves it
out. `<meta name="marble-phone" content="page">` opens the whole document as its
page.

### Keeping it right: the lab

`ios/lab` marks how well pages come across, so that a change to native.js can be
judged on more than the page that prompted it.

- `node ios/lab/mark.mjs` opens every case in `lab/cases` (or the files you
  name) in a phone-sized browser with native.js inside, and holds the tree
  against an independent reading of the page (`seen.js`). Thirteen rules
  (`rules.mjs`), each with its reason, give a mark out of 100 and a list of what
  was lost. `--old` marks it as the app was before, `--native <file>` tries
  another translator, `--least 92` fails when a page drops under that.
  The first rule reads `PageTree.swift` and holds every field against it
  (`fits.mjs`): a browser takes any field, and the app would refuse the page.
- `ios/tools/lab.sh <Marble.app> <out>` draws the same cases in the iPhone
  Simulator, each one whole in a single picture, in light and dark, with the web
  page beside it, and reads the words back off the pictures.
  `node ios/lab/screen.mjs <out> <marks>` says what never made it to the screen.
- `ios-lab.yml` does both on every push that touches `ios/`. On a Mac of your
  own it is `ios/tools/mac-build.sh build lab`, which also sends the pages in
  `lab/private`. Git ignores that folder, so your own documents go to your Mac
  and nowhere else.

To add a case, put a page in `lab/cases` that holds the pattern that went wrong,
in words that are nobody's. It should also work at a desk's width: the same file
is both.

## The four pages

Home, Drive, Agents and Projects sit side by side, and on an iPhone a swipe
moves between them (`App/TabPager.swift`). Only first screens swipe: inside
something you opened, a swipe to the right is the way back. An iPad has the
same four as tabs or a sidebar.

**Home** (`Views/HomeView.swift`) has the day's card, any agent waiting for an
answer, the drive's apps, and the picture of how the projects stand. The apps
are the ones the drive's Apps button opens (`GET /drive/settings`), in the same
order and under the same marks. Agents, Projects, Chat and the day open as the
app's own screens; any other app opens as its page. Home keeps the projects'
board fresh as Projects does: it is compiled again when it is over six hours
old. **Projects** (`Views/ProjectsDeep.swift`) is the same board as work: each
project with what is going on in it and the first things to do.

`MarbleUITests/HomeFlowUITests` does all of this by touch, in CI and in
`ios/tools/mac-build.sh build flow` on a Mac of your own.

## Reading

The drive's Library, its books and its papers have their own native views
(`Marble/Reading`), the way the day and the rating decks do. The Library opens
in place, as shelves: what you were reading, books, papers, and a list of what
to read next. A book or a paper opens over the whole app and shows nothing but
the page: no bars, no clock, no home line. A tap in the middle brings the bars
back; a tap near either edge, or a swipe, turns the page. The compass button
is there too, and closes the book on its web page. The front of Drive has the
book you are in, to pick up in one tap.

`ReadingStore` finds the Library among the drive's documents by what it holds
(`li.book[data-doc]`), and the papers from the folder the Library stands in. A
book opened some other way is recognised by native.js, which answers with one
`reading` node. The page of an open book is stopped, because it would write
its own place over yours.

**Books** are reader documents (`article.book > section.ch`). The app parses
the document's HTML itself (`Book/HTML.swift`, `Book/Book.swift`) and sets each
chapter with TextKit (`Book/Typesetter.swift`), in the same eight faces, sizes,
spacing and colours as the web reader. What the web reader keeps in the file
the app keeps in the file too, as ops on the drive's change list: where you are
(`data-at` on the body), type and colour, and highlights (a
`<mark class="hl">` for each run of text, filed as `setInner` on its
paragraph). So the web, the iPad and the phone open a book where any of them
left it. The page turn, "show page and time left" and "keep the screen on" stay
on the phone.

**Papers** are PDFs, and open re-wrapped to the screen's width
(`Paper/Reflow.swift`). Nothing is read as text: each word stays the ink the
PDF drew. The column cutter drops the running head and foot and cuts the page
into strips in reading order; the word cutter finds lines, words, figures and
paragraph breaks; then the words are set again in one column at the reading
size. "Printed page" shows the PDF as it is. The page you are on goes back to
the paper's row (`data-at`).

Everything on the shelves is kept on the phone once you have looked at them.
Changes made away from the drive wait in an outbox and go in order, once each;
the Library says how many are waiting. The sample drive has a few chapters of
Walden and a paper set from Darwin, which the tests and the screenshots use
(`-MarbleScreen reading:book`).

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

To put Marble on the iPhone plugged into this Mac without opening Xcode's
project, with Xcode signed in to your Apple Account:

```sh
curl -fsSL https://raw.githubusercontent.com/marble-app/marble-drive/main/ios/tools/marble-phone.sh | bash
```

It pulls the code, builds it, signs it with your team and installs it over the
Marble already there. A branch goes at the end: `| bash -s -- my-branch`. With
a free Apple Account it leaves out push and, when Apple refuses it, the group
the app shares with its widgets, which then ask the drive themselves.

### By itself

With two computers, one to write on and a Mac for the phone, nothing needs
pasting after the first time:

1. `ios/tools/phone-release.sh setup`, where the code is written, looks at main
   every five minutes. When `ios/` changed there it runs every check on the Mac
   that tests (`mac-build.sh`, below) and, if they pass, releases that commit
   as `refs/phone/<n>`. Run with no argument, it does the same for the checkout
   it is in, before anything is merged.
2. `ios/tools/phone-release.sh line` prints a line to paste, once, on the Mac
   the phone has been plugged into. From then on that Mac looks for a newer
   release every five minutes while you are logged in, and installs it when the
   phone is on a cable or the same network. It also signs the app again before
   a free account's seven days run out.

`ios/tools/phone-release.sh status` says what the phone has and how the last
install went, and `log` shows why a build failed. The key it uses can ask that
Mac for those two things and for a look now, and nothing else. To stop:
`phone-release.sh off` on one side, `bash ~/.marble-phone/marble-phone.sh off`
on the other.

A computer with no Xcode can check a change on a Mac of yours. There,
`ios/tools/mac-build.sh line` prints a line to paste in the Mac's Terminal
once. After that `ios/tools/mac-build.sh` sends the checkout as it stands,
builds it, runs the tests, photographs the app, and brings the logs and
pictures back to `ios/build-results/`. The Mac needs Xcode 26 or later and
Remote Login, and has to be awake. The key it adds starts only that build. What
it builds still runs as you, so a public repository's Mac is better not made a
GitHub runner, where anyone's pull request could reach it.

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
`/today` opens) shows it at the top of Home as a card in the page's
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
`Acme/Orchard` is Acme's pink. The colours are read from the Drive page the host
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
(JSON: a headline, and per project its folder, color, state, progress, next step and
items, each linking `doc:<path>` or `chat:<id>`) and a ` ```marble-visual `
picture of when each project needs you, on real days with the empty ones
drawn, in which each project is a `data-answer="project:<name>"` button. Most
pictures stay close to one you liked; some try a new form. Colour says which
project and nothing else (its Drive folder's, or the `color` the board gives
it), and the list under the picture wears the same one; how a project stands
is an icon and a word.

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

Every agent shares one Live Activity on the Lock Screen and in the Dynamic
Island, and the Agents widget shows the same agents on the Home Screen
(small, medium, large) and as Lock Screen accessories. A second widget,
Your day, shows what matters now across the day: the next thing on the
calendar, what is left to do (ticked from the widget), the weather, any
agent that needs you, the projects, tomorrow's first thing at night.

Both are **boards**: data in a small vocabulary of blocks that the drive
composes and the phone draws natively (`Marble/Glance/Board.swift`,
`BoardViews.swift`). A headline, a tally, one agent drawn large (its place,
bar, steps, line and Stop), a question waiting, rows, progress rings, chips,
an agent's steps, two columns; for the day, the next event counted down, the
hours left, the sky, to-dos, projects, dates ahead and a front-page line. A
block names agents by id, so the structure can be a minute old while every
bar and clock is current.

The drive composes them (`server/glance-board.js`, `glance-drive.js`,
`glance-keeper.js`, `GET /drive/glance/agents` and `/drive/glance/drive`).
Rules make a sound board at once: a question first, one agent in front when
one stands out, a tally and rings when many work, what is ready to read when
all have finished; for the day, the sky and the shape of it in the morning,
the next thing by day, what is left in the evening, tomorrow at night. When
the work changes shape (an agent starts, asks, finishes) a small model
designs the agents' board with the `glance-boards` skill, and the day's
board now and then; what it answers is checked against each surface's room,
and its headline says what the numbers do not ("The upload test timed out;
Kyoto is planned"). `MARBLE_DRIVE_GLANCE_DESIGN=0` leaves both to the rules;
`MARBLE_DRIVE_GLANCE_MODEL` (haiku) and `MARBLE_DRIVE_GLANCE_DRIVE_MODEL`
(sonnet) pick the models.

Each surface has a room, measured at the smallest phone it is drawn on
(`BoardSurface.room`, and `SURFACES` on the drive): the Lock Screen 315 ×
132 points inside its padding, the island 300 × 84, the widgets 123, 297 ×
123 and 297 × 313 inside their margins. The drive fits every board by an
estimate of each block's height in its type and drops what does not fit
from the end; the app checks again with the real type and drops trailing
blocks rather than clip one. `BoardTests` measures every fixture board on
every surface at the smallest and largest phone and fails when one is over;
CI's log prints each as `fit <board> <surface> <room> <height>`.

The app starts the agents' Live Activity while it is open and an agent works
or waits, updates it whenever the board changes, and once nothing is live
leaves what finished on the Lock Screen for a quarter of an hour. Its push
token and the phone's push-to-start token go to the drive
(`POST /drive/push/live`, `kind: board` or `start`); once the drive has an
APNs key it pushes each new board with the app closed, and starts the
activity by push when work begins with none showing (`AgentsBoardAttributes`
is the type the start names). An activity a build before this one started
for a single agent is ended the next time the app looks.

The widgets read what the app last wrote to the app group (`board-agents.json`,
`board-drive.json`, each agent's folder colour in `tints.json`) and ask the
drive themselves when that is old, with the sign-in kept in a keychain group
they share. A drive from before boards gets an agents' board made on the
phone (`Board.fallback`). Your day redraws itself as each thing on its
calendar starts, and asks the drive again when the board's `until` passes.
The Projects tab sends what it compiled to the drive
(`POST /drive/glance/projects`) for the day's board.

`ios/tools/glance-fixtures.mjs [--model]` writes the boards for made-up
drives (`test/fixtures/glance-scenarios.js`) into `Fixtures/Boards`, with a
model's design of each beside the rules'. `-MarbleScreen board:<fixture>`
draws one at real sizes (Lock Screen, island, small, medium) and
`board-large:<fixture>` its large widget; `glance` and `glance:lock` still
draw the one-agent views. Dispatching the iOS workflow with `screens` set
photographs only those screens.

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

# Sharing a page

The passphrase opens the whole drive: every page, the agents, the shell. A
share link opens one page, at one of four levels, for someone who does not
have the passphrase. The owner makes and turns off links from **Share** in the
bar (`runtime/shell.js`, below); the host keeps them in `server/shares.js` and judges
every change a link files in `server/share-policy.js`.

## The levels

| Level | Can | Cannot |
|---|---|---|
| **Read only** (`view`) | open the page, see every change as it happens, and look around it: step, switch tabs, open notes (below) | file any change, not even an id |
| **Read & write** (`edit`) | change what the page offers to change: anything under an element with an affordance marker (`data-marble-editable`, `-rich`, `-add`, `-sortable`, `-removable`, `-toggle`, `-choose` …; the list is `MARKERS`, and a test fails when Marble's affordances or a starter wire one it lacks), and the element a control points at with `data-marble-of` | change anything else, or add a `<style>` |
| **Read, write & modify** (`modify`) | change any part of the page: rewrite, add or remove sections, restructure, restyle | touch the page's code |
| **Add only** (`drop`) | add an element to the end of a part of the page made for adding to (the same `MARKERS` test as Read & write), with the same markup rules as Read & write; it hears only `{ ok, applied }` back | open the page, hear it, read its blobs, insert anywhere but the end, or change or remove anything already there. Opened in a browser, it shows a page saying what the link is. For collecting from people who must not see what others sent (a skill's reports, sign-ups) |

In the page, an edit link types only where the page is written into, as the
owner does out of build mode (`runtime/writing.js`): text marked
`data-marble-editable="write"`, anything under `data-marble-write`, an editable
with a placeholder, and rich text. A bare `data-marble-editable` (a heading, a
label) is locked for them. The host's check above is still the wider one: it
does not yet refuse an edit link's change to a bare editable that arrives by
some other way than typing.

No level can, ever:

- add a `<script>`, an event handler (`on…=`), an `<iframe>`/`<object>`/`<embed>`,
  a `<meta>`/`<base>`/`<link>`, SVG's `<animate>`/`<set>`, or a host component
  (`<marble-…>`);
- point an address (`href`, `src`, `srcset` …) anywhere but `http(s)`, `mailto`,
  `tel`, a path on this host, or a `data:image/`;
- add an automation (`data-marble-run`, `-scope`, `-on`), which would start one
  of the owner's agents when pressed, or pause or let go of one on a schedule
  (`data-marble-paused`), which decides whether the owner's agents run by
  themselves;
- change, move or remove a `<script>`, or any element that holds one;
- rewrite an element's `data-marble-id`, or reuse one the file already has;
- send markup that is unfinished (an open quote, tag or comment) or that closes
  the elements around where it lands.

Nor can a link open another page, the tree, the agents, the console, history or
restore, uploads, or any `/drive` route. The host allows a link exactly this
(`visitorMay` in `server/app.js`) and refuses everything else before any route
runs: `/a/<its page>`, that page's `/events`, `/presence`, `GET /together` and (from
`edit` up) `/ops`, `/source` and a version of their own ([TOGETHER.md](TOGETHER.md)), `/runtime/*`, `/tab/alive`, and `/blob/<hash>` for blobs its page
names.

## Looking is not changing

Where a person is in a page (the step of a mockup, the open tab, the open
note, a row expanded) is looking. What the page says (the words, the ticks,
the rows, an answer) is changing. A level decides only changing: every level
may look, and a visitor's looking stays in their own tab.
(Design: Notes and Sketches/Drive and Sharing, "Sharing permissions", 7.)

A page says which is which, control by control:

| Control | Is | Unless |
|---|---|---|
| `data-marble-step`, `-expand`, `-choose` | looking | the control carries `data-marble-look="off"`: a choose that records an answer or a status |
| `data-marble-toggle` | changing | the control carries `data-marble-look`: a "hide what's done" |
| a value a part declares (`data-marble-part="deal { step: words }"`) | changing, whatever it is called | it is declared `look` |
| an op the page's own script files | changing | it is filed with `marble.op(op, { look: true })`, as the Note files its open note |

In a visitor's tab, `runtime/share.js` applies a look and never sends it, at
every level: no level refuses it, nothing snaps back, and nobody else moves.
It keeps what the visitor is looking at and puts it back on after anything
returns the page to the file (someone else's change, a refusal, an edit on
disk). In the owner's tab the carrier files a look like any change, so a link
opens where the owner left it. This differs from `marble.pageOnly`, which keeps
an attribute out of the file for everyone, owner included.

The host does not take a link's word for it: a look never reaches it, and
anything that does is judged by the level as before. The marker list it judges
by is `MARKERS` in `server/share-policy.js`, which a test keeps in step with
what Marble's affordances and the starters wire (`data-marble-rich` for the
Note's and Doc's text, `data-marble-code` for a paper's source).

How it settles the questions the design left open:

- **A visitor's looking does not outlast the tab.** A reload opens where the
  file is, which is where the owner left it. Nothing is kept in storage.
- **A visitor follows the owner until they move.** The owner's looking is saved
  and sent, so a visitor's step, tab or note follows the owner's until the
  visitor moves that one control themselves; from then on that one is theirs
  until they reload. There is no Follow switch yet.
- **Looking is not an undo step** in a visitor's tab, so Mod+Z never files one.
  The owner's tab records what it always did.
- **No migration.** A page already shared needs no change for its steps,
  expands and tabs: `share.js` reads them off the controls, so a page whose
  affordance script predates the flag works too. Only a page's own script has
  to say `{ look: true }`. The Note says it for its open note, which it now
  keeps on the notes rather than on `<body>`, and reads from `<body>` in a
  notebook made before.
- **What a visitor sees is unchanged.** Hiding chrome a level cannot use
  (`data-marble-needs`), opening a spot to answers (`data-marble-open`) and
  holding a region (`data-marble-hold`) are later steps of the design.

## The Share panel

**Share** in the bar opens one panel for the page you are on:

- Four levels as a radio group, Read only chosen to begin with. A level whose
  link is out says **Link on** on its row. Opening the panel on a page that
  already has a link out chooses the newest one, ready to copy again.
- One **Copy link** for the chosen level. The first press makes the link and
  copies it; the button says **Copied** where it was pressed. If the browser
  refuses the clipboard, the link is left selected for ⌘C.
- Under it, when that level's link is on: when it was made, when someone last
  came in by it (or "not opened yet"), and **Turn off** (two presses).
- A warning in caution ink when the link would open only here: the drive is
  open at `127.0.0.1`, `localhost` or a private network address and has no
  public address (below).
- **Your own link**, last and quiet: the page's ordinary address, which asks
  for the passphrase.

Each level is its own link on purpose. Handing one person Read & write never
raises what a Read only link already out there can do; to take a level back,
turn that link off.

## The address a link is written at

A link is the drive's, not an account's. When the edge guards a drive
(`worker/src/router.js`, [ACCOUNTS.md](ACCOUNTS.md)), it lets `/s/<token>` and
any request carrying the `marble_share` cookie through without a pass, and the
drive judges them exactly as below; everything else without the owner's pass is
sent to sign in before it reaches the drive.

A link is written against `MARBLE_DRIVE_PUBLIC_URL` when the drive has one
(`server/config.js`; an http(s) origin, anything after it dropped), and
against the address the owner has the drive open at otherwise. A drive at home
on the Mac is opened at `http://127.0.0.1:4401`, which nobody else can reach,
so its `~/.config/marble-drive/mac-<name>.env` sets
`MARBLE_DRIVE_PUBLIC_URL=https://<name>.marbledrive.app`. A sprite is opened at
its own URL, which is already the address to hand out (admin-p2's is private
to the Fly org, so links to it open only for someone signed in to Fly).

## Why "its code stays yours" is the line

A document's scripts run with the authority of whoever is reading it, and the
owner reads with the whole drive in hand, including agents that run commands.
A link that could add a script would be a link to the owner's drive. So the
check is the same at every level, and it is what makes `modify` safe to give.

The check reads the op's own text rather than parsing it in place. The file
parses an insert where it lands; the open tabs parse it in a `<template>` and
revive any script in it (`runtime/marble.js`). Those two can disagree (CDATA in
an `<svg>`, a tag inside a `<style>`), so every tag-shaped run counts, inside
comments too. A few harmless strings are refused so that no harmful one gets
through.

## How a link works

- A link is `/s/<token>`: a 12-byte random id and a 128-bit HMAC of it under
  `.marble/shares.key` (made on the first link, mode 600). `.marble/shares.json`
  holds `{ id, path, role, made, opened }`, with no secret in it, so the owner
  can copy a link again and the list can be read without handing links out.
  `opened` is the last time someone without the passphrase came in by the
  link (noted at most once a minute; the owner following it does not count).
  The file is read once and written one write at a time, so links made at the
  same moment are all kept.
- Opening it trades the token for an HttpOnly, SameSite=Lax cookie
  (`marble_share`, up to 24 links per browser) and redirects to `/a/<path>`, so
  the address bar never keeps the token and the carrier's own requests carry
  the cookie. The owner (who passes the gate) is just redirected.
- A link's changes, like the owner's, have to come from the drive's own pages
  (`fromOwnPage`, `server/sessions.js`), so a page on another drive under the
  same domain can't file ops with a visitor's cookie.
- One link per level per page: **Copy link** hands back the one that is on, or
  makes it.
- **Turn off** (two presses) deletes the id. The token then opens nothing, the
  page's open event streams are ended at once, and its next change is refused
  with "This link was turned off"; its tab shows that too when it is next
  looked at.
- A link follows its page through a move or rename (`followMove`).
- The visitor's page gets no shell and no agents. `runtime/share.js` shows the
  level in the bottom-left corner (pressed, it says what the level lets them
  do), says why a change was refused, keeps the visitor's looking in their tab
  (above), and for a read-only link blocks typing and puts back anything else
  the page's own script tries to file.
- A drive with no passphrase is open to anyone who can reach it, links or not,
  and the Share panel says so.
- When the drive is on the door (`MARBLE_DOOR_*` set, [ACCOUNTS.md](ACCOUNTS.md)),
  the visitor's page ends with one quiet line, "Made in Marble Drive · Ask for
  a drive of your own", after the page's content and in its flow. The link
  goes to Ask for access at `https://marbledrive.app/ask`, which asks someone
  not signed in to sign in first and then offers the button. With no door the
  line is not drawn: there is nowhere live to send them. The owner never sees
  it, because `share.js` is only sent to a link's visitor.

## What a link does not protect against

- **Words.** A Read & write or Modify link writes text into a page the owner's
  agents may later read. Treat such text as you would an email from that
  person: it is content, not instructions.
- **A page that misleads.** A Modify link can put any words, links and layout
  on the page, including a convincing "sign in again" button that goes to
  another site. The passphrase is only ever asked for at `/gate`.
- **Within its level, anything.** An `edit` link can empty every editable
  field; a `modify` link can rewrite the page. History keeps every version
  (the owner can restore one), and the op log records the tab that filed each
  change.
- **Cost.** A link's batch is judged against the page as each op leaves it,
  which parses the page twice per op. Typing files one op at a time, so this
  matters only for a large page and a long batch.

## Sharing one part

A page's link opens the page. A part's link opens a **copy** of one part of it,
or of one answer in a chat, for someone who has no Marble at all: they press
it, type in it, undo, and keep their own version in their browser. Nothing they
do comes back to the drive, and changing the original does not change the copy.

**Selecting.** Whatever is selected offers Copy and Share beside it
(`offer` in `runtime/parts.js`): a part picked with Select in Build mode, a thing
held whole on a page of parts, and any piece of a chat answer. In an answer the
selecting is Marble's own (`lib/records/select.js`): drag across things,
⌥-click the thing under the pointer and again for what holds it, ⌥↑ and ⌥↓ to go
wider and back. Whatever can be seen can be held, down to a link or one bar of a
chart. A drag that starts on a drawing is left to the drawing when the answer has a
script that could be listening. ⌘C in an
answer still copies its words. A whole answer or card has its own Share.

**Taking** (`runtime/part-take.js`). Marble's `copy` brings the look and what a
part leans on. On top of that a row brings its table's head, a shape its whole
drawing, several things the box that held them, and nothing that was not picked.
What was typed in its fields goes along. If a script on the page names anything
in the part, that script and the JSON it reads go too, and the panel says so:
anyone with the link can read them.

**The panel** (`runtime/share-part.js`) shows the part running as they will get
it. A page's script was written for a whole page, so the panel tries it as it
is, then with a stand-in for each thing it cannot find while it starts, and
then without it, as the part looks now. No link exists until Copy link is
pressed. Pictures are put inside the copy; one it cannot fetch is counted.

**Changing what goes.** Edit turns the preview into something to pick things in
(`runtime/part-edit.js`, put in the preview's frame and in no page a link opens).
Click picks a thing, a drag or ⇧-click picks several, Wider (⌥↑) takes what
holds it. What is picked can be removed (Delete), kept alone, or have its words
typed over (double-click). The box below takes a change in words, about what is
picked or the whole part: `POST /drive/parts/ask` (`server/part-ask.js`) asks the
drive's side model once, with no tools, and answers with a list of changes. The
panel makes every change itself, to the copy it holds, as steps over what was
taken, so each can be undone and the page is never touched. After each change the
part is built and tried again as above. A change after a link was made needs
another link, and the panel offers to turn the earlier one off.

What a script draws cannot be taken out of the markup alone. It is hidden, and
the panel says that the script still holds it; leaving the script out takes it
out for good. The same is said of anything removed whose words a script contains.

**What the link opens** (`GET /p/<token>`, `server/part-shares.js`,
`runtime/part-player.js`) is one self-contained page, also what Save as a file
writes. The part runs two frames in, sealed as a chat's visuals are: it can
load nothing, send nothing and go nowhere. Marble's carrier runs in there
unchanged, with its requests answered inside the frame, so affordances, records
and undo are the real ones. The page around it keeps the changed copy in
`localStorage` under the part's id. It is served in front of the gate, sets no
cookie, and reads nothing but `.marble/parts/<id>.json`. It is built when it is
opened, so a fix to the seal reaches links already sent. Turning a link off
(in the panel, or under Share on the page it came from) deletes what was shared.

**Addresses.** Links are written at `MARBLE_DRIVE_PUBLIC_URL`, or else the last
https address the owner opened the drive at (`.marble/address.json`), so one made
at 127.0.0.1 works elsewhere. With neither, the panel says the link opens only
on this computer.

**Pictures.** `/p/<token>.png` is the part, drawn once by the agents' Chromium
with no network, for the app the link is pasted in. `MARBLE_PART_PICTURES=0`
turns this off; without Chromium there is no picture.

### In other apps

| Where | How |
|---|---|
| Messages, mail, anywhere | paste the link; it unfurls with its name and picture, and opens in a browser |
| A web page | `<script src="https://<drive>/p/embed.js" async></script>` and `<marble-part src="https://<drive>/p/<token>"></marble-part>`; or an `<iframe sandbox="allow-scripts">`, which is told the height by `{ marblePart: true, id, height }` |
| A site that knows oEmbed | `/oembed?url=…`, named in the page's head |
| Slack | the app below: the part opens working, in the panel beside the message |

**Slack** (`server/hosts/slack.js`). Slack frames a page with scripts and no
origin, which is what a part's page is written for. The owner makes the app once:

1. Open the drive at its https address, then `/hosts/slack/manifest`, and copy it.
2. At api.slack.com/apps choose Create New App, From a manifest, and paste it.
   Slack checks the events address, which answers only after step 4; if it
   complains, finish and press Retry there afterwards.
3. Install it to the workspace. Copy the Signing Secret (Basic Information) and
   the Bot User OAuth Token (OAuth & Permissions).
4. Set `MARBLE_SLACK_SIGNING_SECRET` and `MARBLE_SLACK_BOT_TOKEN` in the drive's
   environment and restart it.

It asks for `links:read` and `links:write` and reads no messages. A request is
believed with Slack's signature, inside five minutes. Only `/p/` links are
answered; a page's own link is never described to a channel. A workspace where
Slack refuses the Work Object gets a plain card with the picture and the link.

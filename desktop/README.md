# Marble for Mac

Your drive, as it is on the web, in a Mac window with tabs. The plan is the
drive's Notes and Sketches/Drive and Sharing/Marble for Mac.

The drive stays on your PC. This app opens it from there in Chromium, the
engine the drive is built and tested in, so every page, the drive's sidebar
and bar, and the agent drawer look and behave exactly as they do in Chrome.
The app adds the frame around them:

- **One sidebar**, down the left: the window's buttons, back, forward and
  reload at its head, then the four places, then the tabs, New tab and
  Recently closed. It is the drive's own frame, `runtime/frame.js` and
  `frame.css`, copied into `ui/` before the app starts, is tested or is built
  (`scripts/copy-frame.js`), so it draws with no network. ⌃⌘S, or its button,
  puts it away and back. A window that would leave the page under 720 points
  puts it away by itself; there it comes out over the page, and a press on the
  page puts it back. It wears the colour of the open page's bar, light or
  dark.
- **Four places**, always there, never closed and never a second tab: Home
  (⌘1, the drive's Chat page; `MARBLE_DESKTOP_HOME` names another), Agents
  (⌘2), Drive (⌘3) and My Day (⌘4, today's page, asked of `/drive/day` and
  looked at again when the Mac wakes or the window comes back). Each loads the
  first time it is shown. A link to one shows it; any other link from one
  opens in a tab. ⌘T and New tab show Home with the cursor in its box, since
  anything starts there. Agents says what the chats open in no tab are doing:
  how many wait on you, in amber with a ring, else a dot that breathes while
  any is at work.
- **The page's bar** is the drive's own (`runtime/shell.js`), and says where
  the page is, with Build, the chat, Share, Settings and the drive's menu. In
  this app it leaves out what the sidebar has (the tree, Home, New) and drags
  the window. ⌘K searches the drive over the page; ⌘\ puts the bar away.
- **Tabs in project groups, by their whole names** (`lib/groups.js`,
  The Island's "Tabs by project"). A tab's group is its folder two levels
  down (Acme/Orchard, Research/Marble, Dora's Days), in the colour the Drive
  gives that folder; a chat's file sits with the app it works on, else in
  Chats; pages at the top of the drive are in This drive. The app keeps a
  group's tabs together, and no tab's name is ever cut short: a long one takes
  two lines. Press a group's name to fold it; its menu (⌄, or a right-click)
  lists its tabs with what their chats are doing, Move Group to New Window and
  Recently Closed. The sidebar's edge drags it from 208 to 440 points wide
  (double-click: 272), and "2 more below" says what its foot cuts off.
- **A dot on a tab** while its chat works, which breathes, and an amber ring
  while it waits on you. A tab is a chat's when it shows its file in `Chats/`,
  or the app the chat is changing. A reply you haven't read sets the tab's title
  in ink until you look at it. The app reads them from one stream of the drive's
  (`lib/agents.js`: `/agent/conversations`, then `/agent/events?all=1` under a
  tab id of its own, kept open while someone is at the Mac).
- ⌘W closes and goes back to the tab you were on before (past Home, so a
  chat started there closes back to where you were), ⌘⇧T brings back the
  last one closed, ⌘5 to ⌘8 are the tabs as they are drawn and ⌘9 the last
  (a folded group counts once), ⌘⇧] and ⌘⇧[ step through them, ⌃Tab
  goes to the tab you used before (pressed again quickly, the one before
  that), and a tab drags to a new place within its group. A link to
  another page of the drive that asks for a new window (or "Open in New Tab"
  on a link) opens beside the page it came from; a link out of the drive opens
  in your browser.
- **Tabs between windows**, as in Safari and Chrome (`lib/drag.js`). Pull a
  tab out of the sidebar and it leaves for a window of its own that
  follows the pointer; let go and the window stays there. Hold it over
  another window's sidebar (or back over its own) and that one makes room
  where it would land; let go and it joins that window. The only tab of a
  window carries the whole window, so a window drops into another by its
  tab. Escape puts the tab back. The page is never reloaded on the way: its
  view moves between windows as it is, with its scroll, typing and live
  updates. A tab's menu also has Move to New Window, Move to Window and
  Close Tabs Below; the Window menu has Move Tab to New Window and
  Merge All Windows.
- **Windows** come back at launch where they were, with their tabs, every
  window that was open when you quit. Each has the four places of its own, which
  a tab dragged between windows leaves behind.
- **Coming from an earlier version**, the windows, tabs, sign-in and recently
  closed pages carry over. A tab that was one of the four places becomes that
  place. What the earlier app had saved is kept beside the new file, in the
  app's folder in Library, as `marble-before-0.4.json`.
- **Signing in.** A first launch asks for the drive's address. "Sign in with
  a passkey", there or on the drive's own sign-in page, opens the drive's
  `/gate/app` page in the Mac's sign-in sheet (ASWebAuthenticationSession,
  Safari's, the one the iPhone app uses), where your iCloud Keychain passkey
  is: the app's Chromium can't reach it. Allow Marble there and the page
  answers on `marble-drive://` with a one-time code, which the sheet hands
  straight back, so no other app that claims the drive's address (a web app
  added to the Dock) can step in. The app trades the code for a key of its
  own (the iPhone app does the same). The key is kept with the Keychain and
  goes on every request to the drive, and nowhere else. The drive lists the
  Mac on its Passkeys page, with a Sign out. At home, "Open it with the
  passphrase" opens the drive and its own page asks. The sheet is
  `native/signin.m`, built by `npm run native` (Node-API, both chips); where it
  isn't built, sign-in opens in your browser instead.
- **A page that says so** when the PC doesn't answer, which opens the page as
  soon as it does.

## In Finder

File › Show Drive in Finder puts the drive in Finder's sidebar, with every file's
name and none of its contents: a file comes from your PC when you open it. A
Marble page double-clicked there opens in a tab here. It only reads for now.
How it is made is in [finder/README.md](finder/README.md).

## Offline

Pages come through the app on the drive's own address (`lib/offline.js`,
`session.protocol.handle`). While your PC answers, every request goes to it
and what comes back is kept on this Mac (`lib/cache.js`, in the app's folder
in Library, left out of Time Machine). When it doesn't answer (the Mac is
offline, or the PC is asleep, restarting or off its network) pages are
answered from what was kept, and the sidebar says **Offline**.

- **Opened lately.** Pages, scripts and pictures you opened are kept, up to
  2 GB, oldest out first, so they open and read with no connection.
- **Keep offline.** A page (right-click its tab, or File › Keep Page Offline)
  or a folder and everything in it (the **Offline** tab, ⌥⌘O, lists the
  drive's folders) is downloaded with the scripts and pictures it needs, kept
  up to date every 15 minutes and when the PC comes back, and never thrown out
  to make room. It reads without being counted as opened (`Sec-Fetch-Dest:
  empty`). Kept tabs carry a small dot after their title.
- **Editing offline.** The page's runtime posts an edit as always. The app
  keeps it in its outbox, applies it to the kept copy with the drive's own
  engine (`@bdhmin/marble` 0.4, what the PC runs), so the page reopens as
  you left it, and answers 503 so the runtime keeps it too. When the PC
  answers again the outbox goes first, in order, each batch under its own id
  and base version (the PC applies a batch once, and rebases it), then every
  tab that showed a kept copy loads the PC's. An edit the PC turns down is
  listed in the Offline tab with its reason, to try again or let go.
- Every change a page sends goes on with the drive's `Origin`, because the
  drive takes changes only from its own pages (`server/sessions.js`).
- WebSockets don't pass through the app: a page's live updates go straight to
  the PC, on the tab's one socket, with the key like every other request.
  Where a page falls back to an event stream, it does pass through, and the
  PC's few seconds to answer end once it begins to: the stream then runs for
  as long as the page keeps it.

The PC keeps the records it rebases against in its op log (pull request
#109), so an edit made offline days ago, or across a PC restart, is fitted
around newer edits, and one sent twice lands once.

## Run it

```sh
cd desktop
npm install
npm run native                                   # the sign-in sheet and Finder, once
npm start                                        # asks for your drive
MARBLE_DESKTOP_DRIVE=http://127.0.0.1:4401 npm start   # straight to one
```

`MARBLE_DESKTOP_DATA=<dir>` keeps the app's state (drive, key, windows) in
another folder, so a test or a second copy doesn't touch yours.

## Tests

`npm test` runs the app with Playwright's Electron support against a small
stand-in for the drive (`test/fake-drive.js`, which refuses a change that
doesn't come from the drive's own pages, as the drive does): tabs, links,
restoring, the first launch, the key, a drive that doesn't answer, kept pages
and folders, edits made offline and sent later, and the Offline tab. The places,
the buttons, the dots and the sidebar are in `test/frame.test.js`; the
stand-in's chats change with `drive.chat()` and `drive.ask()`. On Linux run it
under `xvfb-run`.

## Builds

`.github/workflows/desktop.yml` runs the tests on a Mac, builds the app for
Apple Silicon and Intel, and photographs the window; the disk images are the
run's `marble-mac` artifact. They are signed ad hoc, not with a Developer ID,
so the first time you open one, macOS asks: open it from Finder with
Control-click › Open, or allow it in System Settings › Privacy & Security.
Signing with a Developer ID, notarizing and updating itself come with your
certificate.

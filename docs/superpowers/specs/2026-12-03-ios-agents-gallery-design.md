# iOS Agents: a gallery you zoom, today first, conversations built around the widget

2026-12-03. The owner asked for it; approved in conversation the same day.

## Why

The Agents tab on the phone is a vertical feed of cards, each drawn as the
widget its newest turn drew, at its natural height (150–600 pt). On a phone
that is one or two agents a screen; a normal day (Dec 3: about fourteen
conversations) is ten screens of flicking. The heights vary, so a flick never
lands anywhere predictable; the section headings scroll away; finding "the
AstaUI one from this morning" means looking at everything. The owner reads
agents with one thumb, and the feed gives the thumb too much scrolling and too
little control.

The conversation screen has the same problem the other way round: the widget,
which is the agent's work made visible, sits above the agent's final words, so
a conversation opens on the words and the widget is scrolled away.

And folders lose their colour: everything in `Ai2/AstaUI` is the drive's blue,
when Ai2 is pink on the Drive page and a folder takes the colour of its nearest
tinted ancestor.

## How each layout would feel (the reasoning behind the choice)

- **A vertical feed of tall widgets** (today): good for the newest one or two,
  poor past that: too much scrolling, no overview, no sense of place.
- **A stacked deck** (swipe one card away to see the next): focused, but
  linear. The ninth agent costs eight swipes, nothing shows what is there, and
  swipe-to-dismiss invites accidents. Wrong as the main view; right for
  something put away, the way Notification Center piles an app's notices. That
  is what earlier days become.
- **Horizontal paging**: one swipe is one agent, but the order is invisible and
  everything else is off-screen. If the grid and the list run vertically and
  the one-at-a-time view runs sideways, zooming between them loses your place.
  Sideways is right for stepping to the next agent from inside one, as Safari
  steps between tabs by swiping its bar.
- **Zooming out, as Safari's tabs and Photos do**: the backbone. A close view
  and an overview of the same ordered set, with a pinch between them.

## Goals

1. Three densities of the same ordered agents, on one vertical axis: **One**
   (one agent per screen, a flick is exactly one agent), **Grid** (two columns
   of same-sized tiles), **List** (compact rows). Pinch out/in to move between
   them; a toolbar menu picks one too. The choice is remembered.
2. In every density, the same sections, in this order, with counts and pinned
   headings: **Needs you** (a question or permission waiting), **Working**,
   **Ready to read** (finished and unread, or stopped with an error), **Done**.
3. **Today only.** The sections hold today's conversations. A conversation
   that is working or waiting on you always shows, whatever day it started.
   Each earlier day is a collapsed stack below ("Yesterday · 14 · 2 new");
   tapping it opens that day in place, in the current density. Older days come
   a few at a time.
4. **A conversation is built around its widget.** A turn reads: what you asked,
   the work folded to a line, the final answer, then the widget, last. The
   screen opens on the widget. Scrolling up is history. The composer starts as a
   small glass capsule and becomes the full composer when tapped; while a turn
   runs, the capsule says what it is doing and has Stop.
5. The card-to-conversation zoom stays smooth: a card grows into its
   conversation and the conversation shrinks back into the card.
6. Swiping the capsule sideways steps to the next or previous agent in the
   gallery's order, without going back to the gallery.
7. Folder colours follow the Drive page: a folder wears its own tint, else its
   nearest tinted ancestor's, else its realm's, else the drive's blue.

## Non-goals

- The web Agents page, the Home Screen widgets' layout and the Lock Screen
  layout are unchanged (they get the colour fix for free).
- No change to the host or its API. Everything here is the iOS app.
- No new way of archiving or deleting; the existing Archive and Mark as read
  are offered in more places.

## Anti-goals

- A gallery that drops frames: tiles are web views, so they must be few at a
  time, lazily made, and sized once.
- Pinching that loses your place.
- Hiding live work: nothing working or waiting on you may fold into a past day.
- Gestures that do something consequential (archive, answer) without a button.

## Constraints

- iOS 26 and up (the app's target), SwiftUI, Xcode 26+. Liquid Glass is
  available and already used.
- A widget is HTML in a `WKWebView` (`LiveCard`), sized by a message from the
  page. Many on screen at once is memory; a web view under a scale transform is
  fine; a web view that reloads on every scroll flashes.
- The colour bug's cause: the app asked for the Drive page's source at
  `/drive/file?path=drive.mrbl`, and the host refuses `.mrbl` there (`readRaw`:
  "a .mrbl is a document, not a file"). The error was swallowed, so the tints
  never arrived and only the five built-in realm colours ever showed. Ai2 is
  tinted `#d067bd` on the live drive.
- The demo drive (`-MarbleDemo YES`) is what CI photographs; it must show the
  new screens.

## Approaches considered

**Gallery.** (a) Keep the feed and add a list toggle: fixes nothing about
scrolling. (b) A horizontal deck: rejected above. (c) **Three densities on one
vertical axis with pinch, the chosen one**: the overview gives control, the
one-up view gives the widget room, and the axis never changes, so the agent
under your fingers is still there after a pinch.

**Grid tiles.** (a) The real widget drawn at tile width, faded at the foot:
each agent is recognised by its own drawing, and it grows straight into the
conversation. (b) A native summary from the drawing's glance, like the Home
Screen widget: crisper, lighter, but it is a different picture from the one the
tile opens into, and some drawings have no glance. **(a), the owner's call.**

**Conversation.** (a) **One scroll, widget last, compact composer**: the owner
described this. (b) Maps' pull-up panel (widget full screen, history in a
sheet): fights the scroll, covers the widget while reading, and sheets do not
ride a zoom transition well. Rejected.

## The design

### Densities

- **One.** A vertical scroll whose pages snap (`scrollTargetBehavior(.viewAligned)`),
  each page one agent, as tall as the visible area. A page is the card at full
  size: the head (the folder's mark and the place in its colour, the age, the
  title), the widget large in the middle (clipped with a soft fade if taller
  than the page; the conversation shows all of it), the foot (how it stands).
  There are no separate section headings here; each page names its section
  and its place in it ("Working · 2 of 3"). Asks are answered on the page.
- **Grid.** `LazyVGrid`, two columns on a phone (adaptive: more on an iPad),
  pinned section headings. Each tile is the same height: the place and title on
  top, the widget at tile width with smaller type, faded at its foot, then one
  status line. A tile is one button; its widget does not take presses. A long
  press shows the widget large as a preview, with Open, Open the page, Mark as
  read and Archive.
- **List.** A `List` of rows, as the app had before cards: the folder mark in
  colour, the title, the place and status on a second line, the age. Swipe for
  Archive (finished work) and Mark as read (unread work).
- **Pinch.** Spreading two fingers goes closer (List → Grid → One); pinching
  goes further out (One → Grid → List). The agent under the fingers (or the
  first one showing) is scrolled to after the change. A toolbar menu ("View")
  picks a density directly, with its symbol showing the current one. Haptic on
  each change.

### Today, and earlier days

- A day starts at **4 a.m.** local (the owner's call, made here): a late night's
  work stays in today until morning.
- Today's sections hold conversations updated since today's start, plus every
  conversation working or waiting on you.
- Below the sections, each earlier day with conversations is a **stack**: a
  card with two edges peeking under it, saying the day ("Yesterday",
  "Tuesday", "Nov 28"), how many, and how many are unread, with the newest
  title on it. A tap opens it in place: a heading for the day with "Show less",
  and its conversations in the current density, newest first. Seven days show
  at first; "Show older days" adds seven.

### The conversation

- **Order.** Each turn: what you asked → the work fold → the final answer →
  the widget. The running turn: what you asked → the work fold (live) → the
  live widget. The newest turn's widget is the **hero**: a little more room,
  on the folder's wash, the last thing in the scroll.
- **Opening.** The screen opens anchored on the hero: the hero's foot at the
  bottom of the screen; if the hero is taller than the screen, its top under the
  bar. With no widget, it opens at the newest words, as now.
- **The capsule.** A glass capsule at the foot in place of the composer:
  "Reply" while idle; a spinner, what it is doing and for how long, and Stop
  while a turn runs. A tap opens the full composer (model, effort, pictures)
  with the keyboard; it folds back to the capsule when the keyboard goes and
  nothing is written. A question waiting shows above it, as now. The widget
  that used to dock above the composer goes: the hero is that widget.
- **Stepping.** A horizontal swipe on the capsule moves to the next (left) or
  previous (right) agent in the gallery's order, the content sliding the way
  the finger went, with a haptic. The gallery scrolls to that agent
  underneath, so going back zooms into the right card.

### Colours

- The app reads the tints from the served Drive page (`/a/drive`), which holds
  the `#folder-tints` list, instead of the refused raw read. The request says
  it is not a visit (`Sec-Fetch-Dest: empty`), so the drive's ledger does not
  count it as an open. Nearest tinted ancestor wins, as on the Drive page.
- When the tints arrive, the Lock Screen and widget snapshot is written again so
  they recolour too.

## Left to the builder

- Exact sizes (tile height, page padding, capsule height), within the app's
  `Space`, `Radius` and `Motion` tokens.
- Whether tiles keep a picture of their widget to avoid reloading on scroll
  (do it if scrolling the grid flashes).
- How the pinch anchor is measured, so long as it does not re-render the
  gallery on every scroll frame.

## Verification

- Unit tests: the 4 a.m. day boundary and day grouping; live work always in
  today; section order; tint parsing from a served page; nearest-ancestor
  colour.
- The simulator, on the demo drive, light and dark: each density, a day stack
  closed and open, a conversation opened on its widget, the capsule idle and
  running, stepping between agents. The demo drive gains conversations on
  earlier days and a nested folder so all of it shows.
- On the owner's iPhone Air, against the real drive: Ai2/AstaUI cards are pink.

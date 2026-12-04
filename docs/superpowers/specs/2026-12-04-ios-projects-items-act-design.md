# iOS Projects: items you can act on, and a picture that says what its colours mean

Date: 2026-12-04. Follows `2026-12-04-ios-projects-tab-design.md` (PR #96).

## What the owner asked

1. The board's picture (the timeline they liked) should be colour-coded, show
   what is still to do more clearly, and use icons instead of bare colour
   dots, which they could not read.
2. A project's items are not interactive on the phone. They want to tick
   them, swipe to delete, tap through to prompt an agent or open its
   conversation, and go to the page an item belongs to, for what they still
   have to do, what they have to review and what is done.

This reverses the first spec's non-goal "no editing of to-dos from the phone".

## The picture

The brief now asks for one visual language whatever form the picture takes:

- each project is coloured by its state and carries an inline SVG icon for
  it, so it never rests on colour alone: needs you (caution, an exclamation
  mark), moving (accent, an arrow), waiting on others (muted, an hourglass),
  stalled (danger, a pause), done (a tick);
- each project's items are counts with icons of their own: waits on you
  (exclamation), to do (an open ring in ink), under way (a half ring), done
  (a tick), so what is left to do stands out;
- a one-line legend says what the icons mean in words.

It still picks the form that fits the week. It no longer has to differ from
every earlier picture: it may keep a form that still fits best, since the
owner liked the timeline.

The native project rows wear the same state icons (in the state's colour) in
place of the bar of folder colour down their left side.

## Acting on items

- **The ring ticks.** Each item's status glyph is a button: it ticks the item
  done, or unticks it. Unticked, an item goes back to what the board said
  (or To do, if the board said done; or In progress, if the owner started an
  agent on it).
- **Swipes.** Right: Done / Not done (a full swipe does it). Left: Remove (a
  full swipe does it) and Ask an agent. A long press offers the same, the
  item's page and conversation, and Copy.
- **A press opens it in place** to its detail and buttons: Open its page,
  Open its conversation, Open the agent started on it, Ask an agent, Done.
- **Ask an agent** opens the usual composer on an editable draft ("Help me
  with this, from my <project> project: <item>." with its detail, due date
  and earlier conversation). The conversation is about the item's page when
  it has one. Once sent, the item reads as under way, leads to that
  conversation, and the app opens it.
- **Removing** shows "Took … off the board" with Undo for five seconds.
  Done has Clear, which takes every done item off at once.

## Where it is kept

The board is the phone's (kept per drive in Application Support, by design:
no server change). What the owner does to it is kept the same way, beside
it, as marks: `ItemMark` (status, removed, the conversation started, when),
keyed by project name and item title.

- Marks are laid over the board and over every board after it, so a tick
  survives a recompile even if the agent missed it.
- The next compile's brief lists them after the usual instructions, newest
  first, as many as fit under the host's 4,000 characters, and asks the agent
  to keep ticked items done, leave out removed ones, and list a started one
  as doing with its chat link.
- A mark goes once a new board no longer lists its item (that board has
  heard), and after 30 days in any case.

**My call: keep marks on the phone, not in the drive.** The board itself is
phone state, and the drive has no place for it without a server change. The
compile conversation is where the drive hears about them.

**My call: no ticking at the source.** A tick does not tick the to-do in the
page it came from (Ai2 Project Notes' timeline, the day's carry list). That
would be an agent turn per tick. The next compile hears about it, and Ask an
agent is one press away for a change that should land in a page.

## A message in the Projects conversation

The owner can write in the compile's conversation (this request was written
there). Before, the tab read any newer turn in it as a compile and, finding
no board, said "The agent answered, but not as a board." Now a turn whose
message is not "Compile my projects." is read quietly: a board in its answer
is taken (so "redraw it with icons" updates the tab), and anything else is no
news. The turn is remembered as read.

## Testing

Unit tests: marks laid over a board; tick, untick, remove, put back, start an
agent, and their persistence; unticking what the board called done; Clear;
marks in the next brief and their pruning; the brief with 300 marks under the
cap; a chat message in the conversation is no failed compile, and a board in
an answer is taken. Flow tests (MarbleFlow, on a simulator): tick an item to
Done; swipe one off, Undo; open one and Ask an agent.

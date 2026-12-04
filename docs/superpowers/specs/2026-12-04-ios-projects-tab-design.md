# iOS: one calm top, a still tab bar, and a Projects tab

Date: 2026-12-04. Follows `2026-12-03-ios-agents-gallery-design.md` (merged as PR #94).

## What the owner asked

From a screenshot of the Agents tab in Grid, on the iPhone Air:

1. **The top of Agents is incoherent.** It stacks the inline title, the glass
   capsule (View, New), a hard rule, a pinned "Yesterday 23 · Show less"
   heading on its own paper, and the cut-off feet of tiles. Content shows
   through the bar. "Make it much smoother", with a real background up there.
2. **The tab bar should stay put.** It collapses on scroll into a bubble at
   the left and Search at the right, then grows back to the middle. It
   shouldn't move. Drive and Agents stay; Search goes.
3. **A Projects tab in Search's place**: active projects, reminders, to-dos.
   It should intelligently compile everything the owner has to do, and show
   it as a very simple collection. Each time, it draws a new visual
   representation of progress that fits what's there. Progressive disclosure
   lets them look further and further into a project.

The owner asked for this work to be done end to end on their own: spec, build,
push, and install on the iPhone Air ([[decide-autonomously-in-design]]). The
calls below are mine, with reasons, for review afterwards.

## Goals, non-goals, anti-goals

- **Goals**
  - The top of every tab is one surface: paper behind the status bar and the
    title, fading softly into the content. There is no rule and nothing
    pinned beneath it.
  - The tab bar never minimizes. It has three tabs: Drive, Agents, Projects.
  - Projects opens on the last board at once. It compiles a fresh board in
    the background when the last one is old, or when asked. A board is a
    headline, one agent-drawn picture and a short list of projects. A project
    opens to its next step, its items by state and its agents. An item opens
    in place to its detail and a link to its page or conversation.
- **Non-goals**
  - No server change. The host runs on the owner's PC and ships only when the
    owner says, so the tab uses only what the drive already serves.
  - No editing of to-dos from the phone (ticking stays on Today).
  - No per-project pictures. Each one would be a separate agent turn; they're
    deferred.
- **Anti-goals**
  - A board that is a table of every conversation.
  - A compile on every visit that quietly spends the owner's Claude usage.
  - A tab that is blank for minutes on its first visit.
  - The compile's conversation cluttering the Agents tab.

## 1. The top: one surface

Today Grid pins its section headings (`pinnedViews: [.sectionHeaders]`), each
on its own paper. iOS 26 then draws a hard edge under the bar and blurs the
content behind the title.

- Headings stop pinning. They scroll with the content in every density.
  "Show less" stays at the head of an opened day.
- A shared modifier, `paperTop()` in `Design/Parts.swift`:
  - It hides the system's top scroll-edge effect.
  - It lays a paper gradient over the top of the scroll view. The gradient is
    opaque from the screen's top edge to the bottom of the bar, then fades to
    clear over `PaperTop.fade` (20 pt) below it.
  - The title and the bar's glass buttons draw above it. Nothing shows
    through behind the title.
  - Content at rest sits below the fade, so nothing is dimmed until it
    scrolls under.
- The modifier goes on every tab root (Drive, Agents in all three densities,
  Projects) and on a folder, so the tabs look alike.

**My call: unpin rather than restyle the pinned heading.** A pinned heading is
a second bar under the first. The owner asked for fewer parts at the top, and
an opened day's "Show less" is one scroll away.

## 2. The tab bar

- `.tabBarMinimizeBehavior(.never)`, so the bar never collapses.
- The Search tab and `SearchView` are removed, along with the `search` launch
  screen and its CI screenshots. Drive keeps its Recent and Folders. The Notes
  app keeps its own search field.
- Tabs: Drive (`square.grid.2x2`), Agents (with its ask dot), and Projects
  (`checklist`).

## 3. Projects

### Where the board comes from

An agent on the drive compiles it. It runs in one long-lived conversation that
the phone owns. Only the phone needs to know which conversation that is: its
id is kept per drive, under `projects.conversation.<drive>`.

- **One compile is one turn.**
  - The visible message is just "Compile my projects."
  - The instructions ride in `context.brief`. The host puts the brief in the
    prompt the agent reads but never in the message, and caps it at 4,000
    characters.
  - The turn is sent with `surface: "chat"`, so the agent answers in its
    reply rather than editing a page.
- **The brief** (`ProjectsBrief.text`, under the cap) asks the agent to:
  - survey the drive within a budget: `list_agents`; the documents changed in
    the last two weeks; the day's page; any document that keeps a to-do list,
    deadlines or a plan; about eight documents read at most;
  - group what the owner has to do into projects, leaving out what is
    finished and quiet;
  - reply with exactly two fenced blocks:
    - ` ```marble-projects `: JSON, as described under "The contract" below.
    - ` ```marble-visual `: one picture of the whole board, about 360 px
      wide. It must be different from every picture earlier in the
      conversation and take whatever form fits this week's work, never a
      table. Every project in it is a `<button data-answer="project:<exact
      name>">`, and it uses only the card's tokens.
- **Keeping the same conversation** lets the agent see its earlier pictures,
  which is what keeps each new one different.
- **New conversations** are created bare (`POST /agent/conversations`, the
  drive's default agent) and titled "Projects" with a PATCH. If the kept
  conversation is gone (archived, deleted, a 404), the next compile starts a
  new one.

### The contract

```json
{"headline": "Two things need you; CHI is moving",
 "projects": [{"name": "CHI 2027 paper", "folder": "Research/CHI2027",
   "state": "needs-you", "progress": 0.6,
   "summary": "Related work is drafted; the study section is open.",
   "next": "Answer the agent's question about the figure order",
   "items": [{"title": "Figure order", "detail": "…", "status": "waiting",
              "due": "2026-12-10", "link": "chat:abc123def456"}]}]}
```

- **Project `state`:** `needs-you`, `moving`, `waiting`, `stalled` or `done`.
  Any other value reads as `moving`.
- **Item `status`:** `waiting` (waiting on the owner), `todo`, `doing` or
  `done`. Any other value reads as `todo`.
- **`link`:**
  - `doc:<drive path>` opens the page.
  - `chat:<12-hex id>` opens the conversation.
  - Anything else is no link.
- **`progress`** is clamped to 0…1. Null means none is shown.
- **Parsing:** at most 8 projects and 10 items each. A project with no name is
  dropped.
- **No board:** a reply with no valid ` ```marble-projects ` block isn't a
  board. The last board stays, and the tab says the compile didn't come back
  as a board, with a link to the conversation. A board without a picture is
  still a board.
- **Which block:** when a reply has several, the last block of each kind wins.

### When it compiles

- A board is kept on disk per drive (Application Support), so the tab opens
  on it at once, even offline.
- The tab compiles on its own when it appears and there is no board, or the
  board is more than **6 hours** old, and nothing is already compiling.
- Pull to refresh, or the toolbar's Compile button, compiles at any time.
- **My call: 6 hours.** Every compile is an agent turn on the owner's Claude
  account and takes a minute or more. Six hours gives a fresh board in the
  morning, the afternoon and the evening without spending usage on every
  glance. Asking for a fresh one is always one pull away.
- **While a compile runs:**
  - The sent turn's id comes back from the POST (`{turnId}`), and the phone
    reads the conversation's newest turn every 3 s until it ends: completed,
    failed, cancelled, error or interrupted.
  - The status line shows the agent's live activity from the conversation
    list, with a spinner.
  - A network error is retried. After 10 minutes the phone stops watching
    and says so. The turn goes on running on the drive, and the next visit
    picks it up.
- **If the app was closed mid-compile:** on the next visit the tab sees the
  kept conversation still running and watches it again.

### What the tab shows

- **Projects** (tab root):
  - A status line: "Made 2 h ago", or the spinner and the agent's activity.
  - The headline.
  - The picture: a `LiveCard` on a card. A press on a
    `data-answer="project:…"` opens that project. Any other answer is ignored.
  - The projects, one row each:
    - the folder's colour (from `DriveTints`, which inherits from the nearest
      tinted ancestor);
    - the name;
    - a state word (Needs you, Moving, Waiting, Stalled, Done);
    - the next step, on one line;
    - a progress ring when there is progress.
- **The floor**, before the first board arrives (or when compiling fails with
  no board yet):
  - Projects are inferred on the phone from the agents: conversations from the
    last 14 days, grouped by top-level folder. The rows are the same rows,
    under "While the board is made: what your agents are on".
  - **My call:** the first visit would otherwise be a spinner for minutes.
    The floor is what the phone already knows, and it costs nothing.
- **A project** (`Route.project(name)`, pushed):
  - The folder path in its colour, then the name, the state, a progress bar
    and the summary.
  - A Next callout.
  - The items, under Waiting on you, To do, In progress and Done. Done is
    folded as "3 done", and a press opens it.
  - An item is a row (status glyph, title, due date). A press opens it in
    place to its detail and an Open button for its page or conversation.
    That is the third level: board, then project, then item, then its source.
  - "Agents on this": the live conversations whose page is in the project's
    folder, each a row that opens the conversation.

### Kept out of the way

- The compile's conversation is kept out of `session.conversations`, which
  feeds Agents, its order and the ask dot. It is held instead as
  `session.projectsConversation`, for the status line.
- Banners for its notices are dropped, the way notices for a conversation on
  screen already are.
- The home-screen widgets read the drive on their own. Leaving the compile
  out of them is deferred: the owner's free-team build has no shared app
  group, so its widgets are empty anyway.

### The sample drive

`DemoDriveClient` answers a projects brief with a reply about two seconds
later. The reply has a board about its sample folders (Trips/Kyoto, Home and
the garden, Reading) and a picture whose projects are buttons. This lets the
tab, its screenshots and the flow tests run with no drive.

## Approaches considered

- **A: an agent-compiled board, rendered natively (chosen).** The agent can
  read pages for to-dos and deadlines that the phone can't see, and it draws
  a different picture each time, as asked. The native rows make drilling in
  fast, simple and accessible. It costs one turn per compile and depends on
  the agent keeping to the contract; validation and keeping the last board
  cover that.
- **B: compiled on the phone only.** It is free and instant, but it can see
  only agents, not the to-dos inside pages, and its "new representation"
  would be a costume. It is used only as the first-visit floor.
- **C: a host endpoint that compiles on a schedule.** This is the better
  long-term shape, since a board would be ready before the tab opens. It
  needs a server change shipped to the owner's PC, which only the owner
  starts. Deferred.

## Testing

Unit tests (the `Marble` scheme, run by CI):

- `ProjectsBoard.parse` covers:
  - a full reply;
  - no picture;
  - malformed JSON;
  - unknown state and status values;
  - the caps;
  - the last block winning;
  - links.
- The brief stays under 4,000 characters.
- `ProjectFloor.build` covers grouping, order, the 14-day cut, links, and
  leaving out root pages.
- `ProjectsCompiler` against the sample drive covers:
  - compiling and saving;
  - loading from disk;
  - the 6-hour staleness;
  - a non-board reply keeping the last board;
  - the compile's conversation kept out of the Agents list.

Flow tests (`MarbleFlow`, run on the Mac):

- The tab bar has Drive, Agents and Projects, and no Search. Projects stays
  hittable after scrolling Agents.
- A Grid heading scrolls away under the bar instead of pinning.
- Projects shows the sample board. A row opens a project, an item opens to
  its detail, and Open opens its page.

Simulator screenshots are taken of the top of Agents mid-scroll in each
density, and of Projects and a project.

## Left to the builder

- Spacing, type and the look of the rows and ring.
- The exact wording of the brief, within the contract above.
- How the ring and progress bar are drawn.

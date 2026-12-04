# iOS Agents Gallery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The phone's Agents tab becomes a gallery of today's agents at three densities (One, Grid, List) with pinch between them and earlier days folded into stacks; a conversation opens on its widget with a compact reply capsule; folder colours follow the Drive page.

**Architecture:** A pure model (`AgentFeed`) sorts conversations into today's sections and earlier days; `AgentsView` draws it in the remembered density, each density its own small view in `AgentGallery.swift`. `ConversationView` reorders each turn so the widget is last, anchors on it, and swaps the composer for `ReplyCapsule` until tapped. Tints come from the served Drive page.

**Tech Stack:** SwiftUI (iOS 26), WebKit, XCTest, XcodeGen.

**Spec:** `docs/superpowers/specs/2026-12-03-ios-agents-gallery-design.md`

## Global Constraints

- iOS 26.0 deployment target; no new dependencies; no host or API change.
- Tokens only: `Space`, `Radius`, `Motion`, `Palette`, `surface()`; fonts from `Theme.swift`.
- A day starts at 4 a.m. local (`AgentDay.rollover = 4 * 3600`).
- Section order and titles: "Needs you", "Working", "Ready to read", "Done".
- Densities and their remembered key: `@AppStorage("agents.density")`, values `one`, `grid`, `list`; default `grid`.
- Earlier days: 7 shown at first, "Show older days" adds 7.
- Copy follows the app's voice (plain, sentence case, no exclamation).
- The demo drive (`-MarbleDemo YES`) must show every new screen.

## Review Focus

- A conversation with an ask but missing from the list (the list lags): it must still show under Needs you (test in Task 2).
- A working conversation last updated yesterday: it must show in today's Working, never in Yesterday's stack (test in Task 2).
- A drawing far taller than the screen in One and in the conversation: clipped with a fade in the gallery; in the conversation the hero's top shows first (checked in the simulator, Task 6).
- No tints yet (first launch, offline): colours fall back to realms and the drive's blue without errors (test in Task 1).
- Stepping past the last agent, or from a conversation not in today's order: the capsule swipe does nothing and gives no haptic (Task 5 logic, `AgentFeed.neighbour`, tested in Task 2).

---

### Task 1: Folder colours from the served Drive page

**Files:**
- Modify: `ios/Marble/Net/LiveDriveClient.swift` (`driveTints()`)
- Modify: `ios/Marble/App/DriveSession.swift` (`refreshTints`)
- Modify: `ios/Marble/Net/DemoDriveClient.swift` (tints)
- Test: `ios/MarbleTests/AgentsGalleryTests.swift`

**Interfaces:**
- Produces: unchanged `DriveTints.parse(_:)`, `DriveTints.tint(for:)`, `DriveColors.accent(for:)`.

- [ ] Write `testTintsParseFromTheServedDrivePage`: a served-page string (head with an injected `<script>`, body with `<ul class="folder-tints" id="folder-tints" data-marble-id="foldtints" hidden>` holding rows for `Ai2` `#d067bd` and `Research/MiniHTML` `#8b5e3c`, `data-marble-removable` attributes after) parses to exactly those two.
- [ ] Write `testANestedFolderWearsItsNearestTintedAncestor`: after `DriveTints.shared.update(["Ai2": "#d067bd"])`, `tint(for: "Ai2/AstaUI/Ai2 Project Notes") == "#d067bd"`, `tint(for: "Ai2/AstaUI") == "#d067bd"`; adding `"Ai2/AstaUI": "#3366cc"` makes the nested one `#3366cc`; `tint(for: "Ai2x/Doc") == nil`. Reset with `forget()` in tearDown.
- [ ] Write `testNoTintsFallsBackWithoutError`: with `forget()`, `DriveColors.hasColour("Ai2/AstaUI/x")` is false and `hasColour("Research/x")` true.
- [ ] Run, expect the first to pass already (parser) or fail on attribute order; fix `parse` only if it fails.
- [ ] Change `driveTints()` to GET `/a/drive` with header `Sec-Fetch-Dest: empty`, parse with `DriveTints.parse`; a 404 returns `[:]`.
- [ ] In `refreshTints`, after `update`, call `LiveAgents.shared.changed(self)` when the tints changed (compare before/after) so the Lock Screen recolours.
- [ ] Demo tints gain a nested case: folder `Home` stays `#c45c3e`; add a demo doc/conversation under `Home/Garden/…` in Task 6 to show inheritance.
- [ ] Run the tests; commit "iOS: folder colours arrive from the Drive page, so a folder wears its nearest tinted ancestor's".

### Task 2: The feed model — today's sections, earlier days, order

**Files:**
- Create: `ios/Marble/App/AgentFeed.swift`
- Test: `ios/MarbleTests/AgentsGalleryTests.swift`

**Interfaces:**
- Produces:
  - `enum AgentDensity: String, CaseIterable { case one, grid, list }` with `var closer: AgentDensity?` (list→grid→one), `var further: AgentDensity?` (one→grid→list), `var label: String` ("One at a time", "Grid", "List"), `var symbol: String` ("rectangle.portrait", "square.grid.2x2", "list.bullet").
  - `enum AgentSection: String, CaseIterable { case needsYou, working, ready, done }` with `var title: String`.
  - `enum AgentDay { static let rollover: TimeInterval; static func start(of: Date, calendar: Calendar = .current) -> Date; static func title(_ start: Date, now: Date, calendar: Calendar = .current) -> String }` — title is "Yesterday", a weekday name within the last 6 days, else "MMM d".
  - `struct EarlierDay: Identifiable, Equatable { let id: Date; let conversations: [Conversation]; var unread: Int }`.
  - `struct AgentFeed: Equatable { var sections: [(section: AgentSection, conversations: [Conversation])]` (only non-empty, in order) `; var earlier: [EarlierDay]; var order: [String]` (today's ids in section order) `; static func build(_ conversations: [Conversation], asks: [Ask], now: Date, calendar: Calendar = .current) -> AgentFeed; func neighbour(of id: String, step: Int) -> String? }`.
- Rules: Needs you = conversations with an ask (plus a synthesized `Conversation` for an ask the list lacks, as `AgentsView.needsYou` does today) or `state == .asking`; Working = `.working`; Ready = `.unread`/`.failed`; Done = `.idle`. Live (needs you, working) always today; others today iff `updatedAt >= AgentDay.start(of: now)`; else into the `EarlierDay` of `AgentDay.start(of: updatedAt)`; nil `updatedAt` counts as earliest. Newest first everywhere. `unread` counts `.unread`/`.failed`.

- [ ] Write tests: `testTheDayTurnsAtFourInTheMorning` (Dec 4 03:59 → Dec 3 04:00; Dec 4 04:00 → Dec 4 04:00, using a fixed `TimeZone(identifier: "America/Los_Angeles")` calendar); `testLiveWorkAlwaysShowsToday` (working + asking updated 2 days ago land in Working / Needs you, not earlier); `testSectionsComeInOrderNewestFirst`; `testEarlierDaysAreNewestFirstWithUnreadCounts`; `testAnAskTheListHasNotCaughtUpWithStillShows`; `testNeighbourStepsWithinTodayOnly` (`neighbour(of: first, step: -1) == nil`, `neighbour(of: last, step: 1) == nil`, unknown id → nil); `testDayTitles` ("Yesterday", weekday, "Nov 20").
- [ ] Run them; expect compile failure.
- [ ] Implement `AgentFeed.swift`.
- [ ] Run them; expect pass. Commit "iOS: the agents feed model — today by sections, earlier days, a day that turns at 4 a.m.".

### Task 3: LiveCard previews

**Files:**
- Modify: `ios/Marble/Views/LiveCard.swift`

**Interfaces:**
- Produces: `LiveCard(html:flush:accent:maxHeight:clips:fontSize:interactive:answer:draft:)` — new `clips: Bool = false` (cap at `maxHeight`, no inner scroll, a bottom fade mask when cut), `fontSize: CGFloat? = nil` (sets `--visual-font-size`), `interactive: Bool = true` (false → `allowsHitTesting(false)`). Height cache key includes `fontSize`. `LiveDocument.page(source:dark:flush:accent:fontSize:)`.
- One shared `WKWebsiteDataStore.nonPersistent()` for every card.

- [ ] Implement; build; commit "iOS: a live card can be a preview — clipped, faded, smaller, not pressable".

### Task 4: The gallery — One, Grid, List, day stacks, pinch

**Files:**
- Create: `ios/Marble/Views/AgentGallery.swift` (`AgentPage`, `AgentTile`, `AgentRow`, `DayStack`, `SectionHeading`, `AgentMenu`)
- Modify: `ios/Marble/Views/AgentsView.swift` (body; `AgentCard` replaced by `AgentPage`; keeps `WorkPlace`, `StatusLine`, `Elapsed`, `AskCard`, `Composer`)
- Modify: `ios/Marble/App/DriveSession.swift` (`var agentOrder: [String] = []`, `var agentFocus: String?`)

**Interfaces:**
- Consumes: `AgentFeed`, `AgentDensity`, `AgentSection`, `EarlierDay` (Task 2); `LiveCard` preview params (Task 3).
- Produces: `session.agentOrder` (written by `AgentsView` whenever `feed.order` changes) and `session.agentFocus` (read by `AgentsView`: scroll to that id without animation).
- Layout values: One page height = container height − `Space.l`; snapping `.viewAligned`. Grid: `GridItem(.adaptive(minimum: 158), spacing: Space.m)`, tile height 252, widget `fontSize: 12`. List: `List` `.insetGrouped`, swipe actions Archive / Mark as read. Pinch: `MagnifyGesture` as `simultaneousGesture`, thresholds `< 0.8` further, `> 1.25` closer, `sensoryFeedback(.selection)`; anchor = the item whose recorded frame contains `startLocation`, else the scroll position's id; frames kept in a non-observed reference box written by `onGeometryChange`.
- Context menu on tiles and pages: Open, Open the page, Mark as read, Archive; preview = `AgentPage` content at 360 × 520.

- [ ] Build `AgentGallery.swift` and the new `AgentsView` body; keep `NoticesOffer`, the empty state, the composer sheet, refresh and `.task { loadSetup }`.
- [ ] Build; run in the simulator demo (`-MarbleScreen agents -agents.density one|grid|list`); fix what looks wrong.
- [ ] Commit "iOS: Agents as a gallery you zoom — one at a time, a grid, a list — with today first and earlier days in stacks".

### Task 5: The conversation, built around its widget

**Files:**
- Create: `ios/Marble/Views/ReplyCapsule.swift`
- Modify: `ios/Marble/Views/ConversationView.swift`
- Modify: `ios/Marble/App/MarbleApp.swift` (`RouteView`: a conversation's zoom source follows the conversation shown)

**Interfaces:**
- Consumes: `session.agentOrder`, `session.agentFocus`, `AgentFeed.neighbour` semantics (index ± 1 in `agentOrder`).
- Produces: `ReplyCapsule(conversation:turn:running:asks:open:stop:step:)` where `step: (Int) -> Void` gets −1/+1; `ConversationView(id:compact:)` unchanged for callers; it holds `@State current` and reports it with `onShown: (String) -> Void`.
- `TurnView` order: prompt, work fold, final answer, drawing. The newest turn's drawing is the hero: `.id("hero")`, padded `Space.l`, `surface(DriveColors.wash(accent))` when the place has a colour. The running turn draws its live drawing inline (the dock no longer shows a widget).
- Opening: after the first transcript load and on each settle tick while not reading, scroll to `"hero"` anchored `.bottom`, or `.top` when the hero's measured height > the scroll view's visible height; with no hero, to `"end"` as now.
- Composer: shows `ReplyCapsule` unless `composing || focused || !draft.isEmpty || !attachments.isEmpty`; tapping the capsule sets `composing = true` and focus; losing focus with nothing written sets `composing = false`. Asks still show above (the `StatusDock` keeps only its ask part).
- Stepping: horizontal drag on the capsule, |dx| > 60 and |dx| > |dy|; next = left. Changes `current` with `Motion.room`, content transition `.push(from:)` matching direction, `sensoryFeedback(.selection)`; sets `session.agentFocus = current`; no-op at either end.

- [ ] Implement; build; check in the simulator: `chat:c1` (running, capsule with Stop), `chat:c3` (finished; widget last, under the answer), stepping left/right, back zooms into the right card.
- [ ] Commit "iOS: a conversation opens on its widget, the answer above it, the composer folded into a capsule you can swipe to the next agent".

### Task 6: Demo drive, screenshots, docs

**Files:**
- Modify: `ios/Marble/Net/DemoDriveClient.swift` (conversations on yesterday and 3 days ago; one under `Home/Garden/Seed Plan` to show the ancestor colour)
- Modify: `ios/tools/screenshots.sh` (screens `agents@one`, `agents@grid`, `agents@list` launch with `-agents.density <d>`)
- Modify: `ios/README.md` (the Agents section; the sample drive's flags)

- [ ] Implement; run the unit tests (all green); run `SCREENS="agents@one agents@grid agents@list chat:c1 chat:c3" tools/screenshots.sh …`; look at every picture, light and dark; fix and repeat.
- [ ] Commit "iOS: the sample drive has earlier days and a nested folder; CI photographs each density; README".

### Task 7: Review, phone, ship

- [ ] Whole-branch review by a fresh reviewer; fix what is real.
- [ ] Build signed for the iPhone Air (`-allowProvisioningUpdates`, the owner's development team), install with `xcrun devicectl device install app`, launch, check Ai2/AstaUI is pink and the densities work against the real drive.
- [ ] Push the branch, open a PR, wait for the iOS CI, merge to main (TestFlight builds from main).

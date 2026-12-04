# iOS Projects Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- One calm paper top on every tab.
- A tab bar that never minimizes: Drive, Agents, Projects.
- A Projects tab whose board an agent on the drive compiles, drawn freshly each time, and opened project by project.

**Architecture:** SwiftUI only, with no host change.
- A compile is a `surface: "chat"` turn in one phone-owned conversation, with its instructions in `context.brief`.
- The reply holds a ` ```marble-projects ` JSON block and a ` ```marble-visual ` picture.
- The phone parses the reply, keeps the board on disk, and draws it natively. The picture goes in a `LiveCard`.

**Tech Stack:** SwiftUI on iOS 26, XcodeGen (`ios/project.yml`), and XCTest. The unit tests run in the `Marble` scheme; the flow tests run in `MarbleFlow` on the Mac only.

**Spec:** `docs/superpowers/specs/2026-12-04-ios-projects-tab-design.md`

## Global Constraints

- Never print, commit or copy a key or secret. Never put the owner's email in anything.
- No change under `server/`, `runtime/` or `templates/`. This is an iOS-only branch.
- Copy in the app's voice: plain sentences, sentence case, no jargon.
- Values:
  - Board staleness 6 h.
  - Poll every 3 s.
  - Give up watching after 10 min.
  - Floor window 14 days.
  - At most 8 projects and 10 items each.
  - Brief at most 4,000 characters.
  - Fade 20 pt.
- Link forms: `doc:<path>` and `chat:<12 hex>`.
- Unit tests: `cd ios && ./tools/test.sh` (or the `xcodebuild test -scheme Marble …` it wraps). Flow tests: `-scheme MarbleFlow`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A reply that is nearly right:**
   - JSON with whitespace or prose around the fence;
   - a fence info string with a caption;
   - two board blocks.

   Expected: a board when the JSON is valid, and no crash or partial board otherwise.
2. **Compile pressed while one runs** (pull to refresh during the automatic compile). Expected: one turn sent, not two.
3. **The kept conversation is gone on the drive.** The send answers 404. Expected: a new conversation, and the compile still goes out.
4. **Switching drive or signing out.** Expected: drive A's board and conversation never show on drive B.
5. **The compile's conversation in lists.** Expected: never in Agents, its order or the ask dot, and no banner for it.

---

### Task 1: A still tab bar with Projects in Search's place

**Files:**
- Modify: `ios/Marble/App/MarbleApp.swift`:
  - `Tabs` gets `.projects` and loses `.search`;
  - `projectsPath`;
  - `.tabBarMinimizeBehavior(.never)`;
  - the `search` start screen goes;
  - a `projects` start screen is added.
- Modify: `ios/Marble/Views/DriveViews.swift`: delete `SearchView`.
- Create: `ios/Marble/Views/ProjectsView.swift`: `struct ProjectsView: View`, a placeholder titled "Projects".
- Modify: `ios/tools/screenshots.sh`: drop `search:kyoto` and `search` from `SCREENS`, add `projects`.
- Test: `ios/MarbleUITests/ProjectsFlowUITests.swift` (new).

**Interfaces:**
- Produces: `RootView.Tabs.projects`; `ProjectsView()`; the `-MarbleScreen projects` start screen.

- [ ] **Step 1: Write the failing flow tests**

  `testTheTabBarHoldsDriveAgentsAndProjects`:
  - Launch the sample drive (`-MarbleDemo YES -MarbleScreen agents`).
  - Assert `app.tabBars.buttons["Drive"]`, `["Agents"]` and `["Projects"]` exist.
  - Assert `app.tabBars.buttons["Search"].exists == false`.

  `testTheTabBarStaysWhenAgentsScrolls`:
  - Swipe the Agents grid up three times.
  - Assert `app.tabBars.buttons["Drive"].isHittable` and `["Projects"].isHittable`.

- [ ] **Step 2: Run them to see them fail**

  Run: `xcodebuild test -project ios/Marble.xcodeproj -scheme MarbleFlow -destination 'platform=iOS Simulator,name=iPhone Air' -only-testing:MarbleUITests/ProjectsFlowUITests`

  Expected: FAIL. There is no "Projects" button, and Drive is not hittable once the bar minimizes.

- [ ] **Step 3: Implement**

  Make the tab, minimize and Search removal changes listed above. The tab is `Tab("Projects", systemImage: "checklist", value: Tabs.projects) { stack($projectsPath) { ProjectsView() } }`. Run `xcodegen generate` so the new files join their targets.

- [ ] **Step 4: Run the flow tests and the unit suite**

  Expected: both new tests PASS; the unit suite is green.

- [ ] **Step 5: Commit** `iOS: the tab bar stays put, and Projects takes Search's place`

### Task 2: One calm top

**Files:**
- Modify: `ios/Marble/Design/Parts.swift`: add `PaperTop` (a `ViewModifier`) and `extension View { func paperTop() -> some View }`.
- Modify: `ios/Marble/Views/AgentsView.swift`: the `LazyVStack` loses `pinnedViews`; apply `.paperTop()` to the Agents root, `DriveHomeView`, `FolderView` and `ProjectsView`.
- Modify: `ios/Marble/Views/AgentGallery.swift`: the `SectionHeading` doc comment drops "pinned".
- Test: `ios/MarbleUITests/ProjectsFlowUITests.swift`.

**Interfaces:**
- Produces: `View.paperTop()` and `PaperTop.fade = 20`.

- [ ] **Step 1: Write the failing flow test**

  `testAGridHeadingScrollsAwayUnderTheBar`:
  - Launch `agents` with `-agents.density grid`.
  - `let heading = app.staticTexts["Needs you"]`.
  - Drag slowly from (0.5, 0.75) to (0.5, 0.5) of the window, using `press(forDuration: 0.1, thenDragTo:, withVelocity: .slow, thenHoldForDuration: 0.5)`.
  - Assert `heading.frame.minY < app.navigationBars.firstMatch.frame.maxY - 4`: it went under the bar rather than pinning at its foot.

- [ ] **Step 2: Run it to see it fail**

  Expected: FAIL. The heading pins at the bar's foot.

- [ ] **Step 3: Implement**

  - Remove `pinnedViews`.
  - `PaperTop`:
    - read the top safe-area inset with `onGeometryChange`;
    - overlay a top-aligned `LinearGradient` of `Palette.paper`:
      - stops: opacity 1 to the inset, then 0 at inset + `fade`;
      - `ignoresSafeArea(edges: .top)`;
      - `allowsHitTesting(false)`;
    - add `.scrollEdgeEffectHidden(true, for: .top)`.
  - Raise Grid and One's top content padding to at least `PaperTop.fade` so nothing is dimmed at rest. The List density gets the same through `contentMargins(.top, …)`.

- [ ] **Step 4: Run the test, then take screenshots to look at**

  Take simulator screenshots of Agents Grid, One and List mid-scroll, in light and dark, and look at each:
  - nothing shows through behind the title;
  - there is no rule;
  - the fade is soft.

  Expected: PASS, and the screenshots read as one surface.

- [ ] **Step 5: Commit** `iOS: one calm top — headings scroll, the bar is paper that fades into the page`

### Task 3: The board: its model, its parse, and its brief

**Files:**
- Create: `ios/Marble/Net/ProjectsBoard.swift`.
- Test: `ios/MarbleTests/ProjectsTests.swift` (new).

**Interfaces:**
- Produces:
  - `enum ProjectState: String, Codable, CaseIterable { case needsYou = "needs-you", moving, waiting, stalled, done }`, with `var label: String`. An unknown value decodes to `.moving`.
  - `enum ItemStatus: String, Codable { case waiting, todo, doing, done }`, with `var label: String`. An unknown value decodes to `.todo`.
  - `enum ProjectLink: Hashable { case document(String), conversation(String) }`, with `static func parse(_ raw: String?) -> ProjectLink?` and `var route: Route`.
  - `struct ProjectItem: Codable, Hashable { title, detail?, status, due?, link? }`.
  - `struct Project: Codable, Hashable, Identifiable { name, folder?, state, progress?, summary, next?, items }`, with `id == name`.
  - `struct ProjectsBoard: Codable, Equatable { headline, projects, visual?, compiledAt, conversation? }`, with `static func parse(_ reply: String, at: Date, conversation: String?) -> ProjectsBoard?`.
  - `enum ProjectsBrief { static let prompt = "Compile my projects."; static let text: String }`. The text holds the literal `marble-projects`.

- [ ] **Step 1: Write the failing tests** (in `ProjectsTests`)
  - `testAFullReplyIsABoard`:
    - **Input:** a reply with one sentence, a ` ```marble-projects ` block (two projects; one has an item linking `chat:abc123def456`) and a ` ```marble-visual Board ` block.
    - **Expect:**
      - the headline;
      - 2 projects;
      - `projects[0].items[0].link` parses to `.conversation("abc123def456")`;
      - `visual` contains `data-answer="project:`.
  - `testABoardWithoutAPictureIsStillABoard`: expect `visual == nil`.
  - `testMalformedJSONIsNoBoard`: a trailing `{` gives nil.
  - `testUnknownStatesReadAsMovingAndTodo`: `"state": "blocked"` reads as `.moving`, and `"status": "later"` reads as `.todo`.
  - `testTheBoardIsCapped`:
    - 12 projects of 15 items each give 8 projects of 10;
    - a project with an empty name is dropped;
    - progress 1.7 is clamped to 1.
  - `testTheLastBlockWins`: two projects blocks give the second.
  - `testLinksParse`:
    - `doc:Home/Garden` parses to `.document("Home/Garden")`;
    - `chat:abc123def456` parses to `.conversation`;
    - `chat:nope`, `https://x` and `nil` parse to nil.
  - `testTheBriefFitsTheHost`: `ProjectsBrief.text.count <= 4000` and it contains `marble-projects`, `marble-visual` and `data-answer="project:`.

- [ ] **Step 2: Run them to see them fail** (the types are missing).

- [ ] **Step 3: Implement `ProjectsBoard.swift`**
  - **Fences:** scan lines, the same way `AgentText` does. A fence opens on a line starting with three backticks; its info string's first word is the tag; the body runs to the next fence line.
  - **Decoding:**
    - The JSON decodes through a private, tolerant `Wire` struct: optional fields, and states and statuses decoded as strings.
    - The board is built from it with the caps, the clamp and empty names dropped.
    - The headline falls back to "Your projects".
  - **The brief:** as in the spec, worded for the agent.

- [ ] **Step 4: Run the tests.** Expected: all PASS.

- [ ] **Step 5: Commit** `iOS: a projects board an agent's reply can be read into`

### Task 4: The floor: what the phone already knows

**Files:**
- Modify: `ios/Marble/Net/ProjectsBoard.swift`: add `enum ProjectFloor`.
- Test: `ios/MarbleTests/ProjectsTests.swift`.

**Interfaces:**
- Produces: `ProjectFloor.build(_ conversations: [Conversation], asks: [Ask], now: Date) -> [Project]`.

- [ ] **Step 1: Write the failing tests**
  - `testTheFloorGroupsAgentsByTopFolder`. Input: `Home/Groceries` (asking), `Home/Garden/Seed Plan` (done), and `Trips/Kyoto Trip` (running). Expect:
    - Home, with 2 items and state `.needsYou`, first;
    - then Trips, with `.moving`;
    - item links `chat:<id>`.
  - `testTheFloorLeavesOutOldWorkAndRootPages`:
    - a conversation finished 20 days ago is out;
    - a page at the root (`Chat`) is out;
    - one asking from 20 days ago is still in.
  - `testTheFloorSaysWhatIsNext`: Home's `next` is "Answer: Tidy the grocery list", and its progress is 1/2.

- [ ] **Step 2: Run them to see them fail.**

- [ ] **Step 3: Implement**
  - **Item status:** asking (`asking == true`, or an `Ask` for the id) is `.waiting`; running is `.doing`; `needsReview` is `.todo`; anything else is `.done`.
  - **Project state:**
    - any waiting or todo is `.needsYou`;
    - else any doing is `.moving`;
    - else `.done`.
  - **Next:**
    - the first waiting item gives "Answer: …";
    - else the first todo gives "Read: …";
    - else nil.
  - **Order:** state rank (needsYou, moving, …), then the newest `updatedAt`.
  - **Summary:** "\(n) conversations in the last two weeks". A single one reads "1 conversation in the last two weeks".

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit** `iOS: before the first board, projects from what the agents are on`

### Task 5: The client can send a brief and say which turn it started

**Files:**
- Modify: `ios/Marble/Net/DriveClient.swift`:
  - `func createConversation() async throws -> String`;
  - `@discardableResult func send(_ prompt: String, in conversation: String, target: String?, brief: String?) async throws -> String?`, returning the turn id;
  - a protocol extension keeps `send(_:in:target:)` calling it with `brief: nil`.
- Modify: `ios/Marble/Net/LiveDriveClient.swift`: implement both. The brief goes in `context.brief`, and the turn id is decoded from `{"turnId"}`. `startConversation` uses `createConversation`.
- Modify: `ios/Marble/Net/DemoDriveClient.swift`:
  - `createConversation()` returns `"cp1"`;
  - a send whose brief contains `marble-projects` returns `"cp1-t\(n)"` and remembers when it was sent;
  - `lastTurn("cp1")` gives `user` and `turn.started`, and after `projectsDelay` (1.5 s; settable) the sample reply as a `text` event plus `turn.completed`.
- Test: `ios/MarbleTests/ProjectsTests.swift`.

**Interfaces:**
- Consumes: `ProjectsBoard.parse`, `ProjectsBrief`.
- Produces: `DriveClient.createConversation()`, `DriveClient.send(_:in:target:brief:) -> String?`, `DemoDriveClient.projectsDelay`, and `DemoDriveClient.projectsReply` (static).

- [ ] **Step 1: Write the failing tests**
  - `testTheLiveClientSendsTheBriefAndReturnsTheTurn`:
    - `StubDrive` answers `POST /agent/conversations/abc123def456/turns` with 202 `{"turnId":"abc123def456-t3","status":"queued"}`.
    - Expect the returned id `abc123def456-t3`.
    - Expect the request body's `context.brief == "B"` and `context.surface == "chat"`.
  - `testTheSampleDriveAnswersABriefWithABoard`:
    - demo with `projectsDelay = 0`;
    - create, then send with `ProjectsBrief.text`;
    - `lastTurn("cp1")` holds `turn.completed`;
    - its text parses to a board of at least 3 projects with a visual.

- [ ] **Step 2: Run them to see them fail.**

- [ ] **Step 3: Implement** as listed above. The sample reply names projects "Kyoto trip" (Trips), "Garden" (Home) and "Reading" (Reading). Each has items linking `doc:` and `chat:` paths from the sample drive. The picture is a small SVG and button layout whose project buttons carry `data-answer="project:<name>"`.

- [ ] **Step 4: Run the tests and the unit suite.** Expected: PASS and green.

- [ ] **Step 5: Commit** `iOS: a turn can carry a brief, and the client says which turn it started`

### Task 6: The compiler: compile, watch, keep, and stay out of the lists

**Files:**
- Create: `ios/Marble/App/ProjectsCompiler.swift`.
- Modify: `ios/Marble/App/DriveSession.swift`:
  - `var projects: ProjectsCompiler`, replaced whenever `address` changes;
  - `var projectsConversation: Conversation?`;
  - both refreshes split the list with `DriveSession.split`.
- Modify: `ios/Marble/App/Notifications.swift`: `post` drops a notice whose `route?.conversation` is in `ProjectsCompiler.knownConversations`.
- Test: `ios/MarbleTests/ProjectsTests.swift`.

**Interfaces:**
- Consumes: Task 5's client methods and Task 3's parse.
- Produces:
  - `@MainActor @Observable final class ProjectsCompiler`, with:
    - `init(drive: String, folder: URL = default, defaults: UserDefaults = .standard)`;
    - `var board: ProjectsBoard?`;
    - `enum Phase: Equatable { case idle, compiling(since: Date), failed(String) }` and `var phase`;
    - `var conversationId: String?`;
    - `var pollEvery: Duration = .seconds(3)` and `var giveUpAfter: TimeInterval = 600`;
    - `static let staleAfter: TimeInterval = 6 * 3600`;
    - `func needsCompile(now: Date) -> Bool`;
    - `func compile(with client: DriveClient) async`;
    - `func resume(_ running: Conversation?, with client: DriveClient) async`;
    - `static func outcome(of transcript: Transcript, turn: String?) -> TurnOutcome?`, where `enum TurnOutcome: Equatable { case reply(String), failed(String) }` and nil means still going;
    - `static var knownConversations: Set<String>`, read from UserDefaults `projects.conversations`.
  - `static func split(_ list: [Conversation], projects id: String?) -> (shown: [Conversation], projects: Conversation?)` on `DriveSession`.

- [ ] **Step 1: Write the failing tests**
  - `testACompileOnTheSampleDriveMakesAndKeepsABoard`:
    - demo with `projectsDelay = 0.1`, a temporary folder, and `pollEvery = .milliseconds(50)`;
    - `await compile` gives `phase == .idle`, a board with "Kyoto trip", and `conversationId == "cp1"`;
    - a new compiler on the same drive and folder has the same board.
  - `testABoardIsStaleAfterSixHours`: `needsCompile` is true for no board and for a 7 h old board, and false at 1 h.
  - `testAReplyThatIsNotABoardKeepsTheLastBoard`:
    - a stub `DriveClient` subclass of the demo, whose reply is plain prose;
    - the old board stays;
    - the phase is `.failed` with text containing "not as a board".
  - `testCompilingTwiceAtOnceSendsOneTurn`: two concurrent `compile` calls give one recorded send.
  - `testAGoneConversationIsReplaced`: a client whose first send throws `DriveError.status(404, …)` creates a second conversation and the send succeeds.
  - `testEachDriveKeepsItsOwnBoard`: drive A's board is not in drive B's compiler.
  - `testTheCompileStaysOutOfTheAgentsList`: `split` of c1, c2 and cp1 with id cp1 gives shown c1 and c2, and projects cp1.
  - `testTheOutcomeOfATurn`:
    - `turn.completed` with text events joins them as `.reply`;
    - `turn.failed` with `error: "Usage limit"` gives `.failed("Usage limit")`;
    - only `turn.started` gives nil;
    - events of another turn are ignored.

- [ ] **Step 2: Run them to see them fail.**

- [ ] **Step 3: Implement**
  - **On disk:** the board is kept at `<folder>/<drive, sanitised>.json`. The conversation id is kept at `projects.conversation.<drive>`, and every id is also added to `projects.conversations`.
  - **Compile:**
    - Guard: a compile already running returns.
    - Find the conversation: the kept one, or create one and PATCH its title to "Projects".
    - Send the brief; on a 404, forget the conversation, create a new one, and send once more.
    - Watch with `lastTurn` every `pollEvery`, through `outcome`, until a reply, a failure, or `giveUpAfter`.
    - A reply that parses: save it and go `.idle`. One that doesn't: `.failed("The agent answered, but not as a board.")`.
    - Errors while polling: keep polling.
    - Timeout: `.failed("Still compiling after ten minutes. It goes on on your drive; look again later.")`.
  - **Resume:** when the given conversation is running and nothing is compiling, watch its newest turn.

- [ ] **Step 4: Run the tests and the unit suite.** Expected: PASS and green.

- [ ] **Step 5: Commit** `iOS: projects compile on the drive, are kept on the phone, and stay out of Agents`

### Task 7: The Projects tab and a project

**Files:**
- Modify: `ios/Marble/Views/ProjectsView.swift`: `ProjectsView`, `ProjectRow`, `ProgressRing`, `ProjectScreen`, `ItemRow`.
- Modify: `ios/Marble/Design/Parts.swift`: `Route.project(String)`, and `isList` true for it.
- Modify: `ios/Marble/App/MarbleApp.swift`:
  - `RouteView` gets `case .project(let name): ProjectScreen(name: name)`;
  - a `project:<name>` start screen;
  - a pending compile resumes when the app comes forward.
- Modify: `ios/tools/screenshots.sh`: add `project:Kyoto%20trip`.
- Test: `ios/MarbleUITests/ProjectsFlowUITests.swift`.

**Interfaces:**
- Consumes: `session.projects` (Task 6), `ProjectFloor.build` (Task 4), and `ProjectLink.route` (Task 3).

- [ ] **Step 1: Write the failing flow tests**
  - `testProjectsOpensOneProjectThenOneItemThenItsPage`:
    - Launch `projects`. Wait up to 15 s for the button "Kyoto trip" (the sample board, compiled on the first visit), then tap it.
    - Expect the static text "Next".
    - Tap the item "Book the tea house". Expect the button "Open Kyoto Trip"; tap it.
    - Expect the document screen: its navigation bar is titled "Kyoto Trip".
  - `testAPressOnThePictureOpensAProject`: launch `projects`, tap `app.webViews.buttons["Garden"]`, and expect the project screen's heading "Garden".

- [ ] **Step 2: Run them to see them fail.**

- [ ] **Step 3: Implement**
  - **`ProjectsView`:**
    - A `ScrollView` with the paper top, holding the status line, the headline (`.title2.weight(.semibold)`), the picture in a `LiveCard` with `.surface()`, and the rows.
    - Before any board, the floor rows go under the floor heading.
    - `.task`: resume, then compile if `needsCompile`. `.refreshable` compiles too.
    - The toolbar's Compile button (`arrow.clockwise`, labelled "Compile again") shows a spinner while compiling.
    - A failure shows its text, plus "Open the conversation" when there is a conversation.
  - **`ProjectRow`:** a 4 pt folder-colour bar, the name, the state word, the next step on one line, and a `ProgressRing` when there is progress. It is a `Button` with `RowPress`.
  - **`ProjectScreen(name:)`:**
    - Look the project up in the board, else in the floor; if it is in neither, show `Quiet`.
    - The sections and folded Done are as in the spec.
    - `ItemRow` expands with `Motion.settle`; its Open button reads "Open <last path component>" or "Open the conversation".
    - "Agents on this" lists `session.conversations` whose target has the prefix `folder + "/"`.
  - **The picture:** its answer handler opens `.project(name)` for `project:<name>` and ignores everything else.

- [ ] **Step 4: Run the flow tests, the unit suite and the screenshots, and look at them**

  Screenshots: Projects with the board, the floor (with `projectsDelay` long), a project, an opened item, in light and dark.

  Expected: PASS and green; the pictures are clean.

- [ ] **Step 5: Commit** `iOS: the Projects tab — the board, a project, an item, its page`

### Task 8: README

**Files:**
- Modify: `ios/README.md`: the tabs; how Projects compiles, its 6 h rule, and that its conversation is hidden; the sample drive's board and `projectsDelay`; the new screens.

- [ ] **Step 1: Write the README section, and run the unit suite.**
- [ ] **Step 2: Commit** `iOS README: the Projects tab`

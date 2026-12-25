# Agents

> An agent is a third writer. It files ops like a gesture does, through the
> same queue, and it can be told no.


## Turning it on

```
MARBLE_DRIVE_AGENTS=1
MARBLE_DRIVE_AGENT_PROVIDER=claude-subscription
```

API keys belong in `.agent-keys.local` (gitignored) or `MARBLE_DRIVE_AGENT_KEYS`,
not in the drive and not in `.marble/`. The settings panel writes them there.
`.env.local` can still hold `ANTHROPIC_API_KEY` / `CURSOR_API_KEY` /
`CODEX_API_KEY` for a host that has no panel-set key; both files are gitignored.

A drive that can run no agent — Claude with neither a signed-in login nor a
key, and Codex the same — says so on the first page of a visit: the connect
sheet (`<marble-agent-setup>` in `runtime/agent-ui.js`; "Connect an agent"
below) offers the person's own Claude or ChatGPT, each signed in on its
company's page, or an API key for either. `GET /agent/setup` answers whether
it is needed (`needed`), whether any agent can run at all (`ready`, which
Start here's first row reads), which agents a key could connect (`offers`),
which sign in on their own page (`signIns`), and who hosts the drive (`host`).
`POST /agent/setup {key}` checks a Claude key with
Anthropic (the model list, via `@anthropic-ai/sdk`; nothing is spent) and
keeps it only if Anthropic does not refuse it, then switches Claude to the key.
`POST /agent/setup {provider: 'codex', key}` does the same with OpenAI's model
list, keeps the key for Codex, and makes Codex the agent new chats start on if
the current one cannot run. In the key view a pasted `sk-ant-` key moves the
choice to Anthropic and another `sk-` key to OpenAI. `GET /agent/settings`
reports as `defaultProvider` the saved default when it can run, else the
first agent that can, so a Run button or the day never starts on a Claude
that is not signed in. An unreachable company keeps the key and says it went
unchecked. "Not now" is kept for the drive; a page inside another page never
asks.
`MARBLE_DRIVE_ANTHROPIC_BASE` and `MARBLE_DRIVE_OPENAI_BASE` point the checks
elsewhere (the tests' fakes).

Refused, with the reason printed at boot, on a multi-tenant host, on an
ungated host that is not listening on loopback, and on a host bound to one
address other than loopback (the MCP bridge calls back on loopback). One host
runs agents on a drive at a time: it holds `.marble/agents/host.lock`, and a
second `serve` on the same drive boots with agents off. Utility commands
(`weigh`) never start them.

`MARBLE_DRIVE_AGENT_MAX_MINUTES` is `0` by default — no cap; a turn ends when
the agent finishes or you press Stop. `MARBLE_DRIVE_AGENT_STALL_MINUTES`
(30) ends a turn whose process prints nothing for that long and is not
waiting on you. `MARBLE_DRIVE_AGENT_MAX_RUNNING` is `0` by default — no cap
on how many conversations run at once; set it only to hold a small machine
down. A conversation still runs one turn at a time, so a prompt waits only
behind that conversation's own turn.

A new chat is named twice. The first prompt lands as a placeholder — sixty
characters of what was typed, minus the composer's attachment markup — so no
row on the board is ever blank while the turn runs. When that turn ends, a
small model (`MARBLE_DRIVE_AGENT_NAMING_MODEL`, `haiku`) reads the question
and the answer and writes a short title over it. Naming runs on the login,
never on an API key, from an empty directory with no tools and none of your
settings; it never blocks or fails a turn, and a chat is asked about once,
not once per turn. A title you type yourself is never written over. Set
`MARBLE_DRIVE_AGENT_NAMING=0` to keep the placeholder.

An ungated host answers `/agent/*` only when addressed as `localhost`,
`127.0.0.1` or `[::1]`, and `/agent/tools/*` refuses any request carrying
`X-Forwarded-*` headers, since behind Tailscale Serve every peer is loopback.

## How a turn runs

```
POST /agent/conversations/:id/turns {prompt, context:{target, viewing, selection}}
  → runner queues it (one turn at a time per conversation; no cap across them)
  → spawns the provider's CLI (cwd the drive for a full turn, else the empty workspace)
  → the CLI starts bin/marble-mcp.js, which calls /agent/tools/* with the turn's token
  → tools.js reads, checks, and writes through applyOps
  → every open tab hears `changed`; the transcript streams on /agent/events
```

## The rules the tools enforce

- **Read before you write.** An element must have been shown to this
  conversation in full before `apply_ops` may change it.
- **Stale is refused.** If the element changed since, nothing in the batch
  applies and the agent gets the current source back. A person's own ops are
  never refused for being stale.
- **Only the target.** A turn's **ops** write to its target document and to
  documents it created. File tools on a `full` agent reach the whole drive.
- **Every batch can be undone.** Undo skips anything a person edited after the
  agent, and says how much it kept. A document rewritten with file tools is
  restored to its pre-turn snapshot.

## While an agent works

A box on the page is where the agent is, and the pill under it says what
it is doing — `Agent · reading`, or the note it gave its edit
(`Agent · rename the heading`). It is drawn in the document's own accent, so
the agent belongs to the page it is standing on; what says *someone else is
here* is the shape, the wash and the label, not a colour held apart. A
document that declares no accent gets the agent's violet instead. The wash
inside it is
thin, and the box takes no clicks — what is under it is still yours to select
and type in. It follows the element as the page reflows.

The pill carries two buttons. *Open chat* opens the conversation doing the work:
on a page that draws its own agent interface it lands on that page's stage,
anywhere else in the dock on the right. *Hide* puts every zone away for the
session (*Show work* brings them back).

The other direction: a running conversation shows **Building here**, or
**Building in `<document>`**, under its title. Pressing it scrolls to the work,
opening the other document first if that is where the work is.

Being on the page is not a claim on it. Where your caret is has no bearing on
what the agent may change; only an edit you made **after its turn began**
counts as a conflict with an edit of the same element by the agent. When that
happens, nothing is overwritten: the element becomes two versions with a bar
above — *Yours* and *The new one* to look at each, *Keep this* to settle on
the one showing, and *Combine them* to send both to an agent that writes a
third. A turn's ending forgets what it touched, and an undo claims nothing it
restores, so an agent's claims never outlive its work.

## Summoning an agent in a document

Select something in any document and a small comment bubble appears at the
selection's corner, where the construction zone's label will hang once an
agent is working there. Click it, or press `⌘J` while the selection is live,
and a **callout** opens: a card holding a real conversation, anchored to the
region it is about. With no selection `⌘J` still toggles the drawer.

The selection is every addressed element the range crosses. A fully selected
list travels as the list; three paragraphs picked out of a section travel as
three paragraphs. Hold **Option** to pick elements one at a time instead — the
element under the pointer is outlined, a click toggles it, **Escape** clears.

The card's composer is the composer: setups, model, effort, and the Project
picker. Choosing a registered project makes it a coding turn in that
repository, which is how "fix the code behind this" works with no new
mechanism. The card is a new conversation: the first send creates it, and
it does not continue the chat this tab was last in.

While the agent works the card stands where the zone's label would, showing
`Agent · <what it is doing>`, and the label itself steps back: one object on
the page, not two saying the same thing. Every element the turn changes keeps
a thin edge in that accent — the **trail** — until the chat is reviewed. When the turn
ends the card reads `Changed 4 elements · Undo · Done`. *Undo* is the turn's
own undo. *Done* marks the chat reviewed, clears the trail, and puts the
callout away: seeing it and saying done is reviewing it.

The two controls at the card's corner do different jobs. The side icon folds
the card to a pill and opens that chat in the drawer. `×` only folds it. The
pill reopens the card, and it never opens the drawer: the side icon is the
only control that does. While the agent is still working the pill steps aside
altogether, because the zone's own label is the folded callout — clicking that
label, or *Open chat* on it, brings the card back. **Open in Agents** leaves
for the Agents page with that chat open, once the conversation exists. Undo
and Done live in the card, never on the pill: they come after looking.

A reload rebuilds callouts for chats about this document that are running,
asking, or unreviewed, at the region their last turn was about — at most six,
newest first. A chat whose region is no longer on the page draws nothing; the
drawer still lists it. A prompt sent from the drawer with a selection gets a
callout as well, so both paths end at the same object.

On a phone the handle opens the drawer on a new conversation, with the
selection attached; there is no anchored card. The Agents page draws no
callouts of its own.

## Describe mode: saying what you want about a document

The drawer's tray has one entry for this, **Describe**; the shell's bar has a
button for it, and **⌘⇧D** turns it on and off from anywhere. It opens a
toolbar at the bottom of the page — centred on the page, not the window, when
the shell or a docked chat has taken some of it — holding the tools that go
with it: icons, with each one's name and key in a tip. **Use the app** (V) is
no tool at all: the page answers as it always does and the marks stay where
they are. Select is A, Sketch P, Note T, Explore E; the keys are the mode's
only while it is on, and never while you are typing. They are pointer
tools, so none of them is offered where there is no hover; each is a mode that
Escape or a second press leaves; Escape with no tool leaves Describe mode, and
so does **Done**. Leaving fades the whole layer out — the ink, the notes, the
frame, the field and the toolbar together — and keeps every mark: the tray's
entry reads **Describe · 3 kept**, and opening it again brings them back
exactly as they were, selection included. A page you have stopped marking up is
a page you want to read. Inside a mode the pointer belongs to the layer while the wheel
still scrolls the page under it. A page with no tray — the Agents page — has
none of this.

- **Select** draws a marquee. Every addressed element it covers by sixty
  percent or more is outlined as you drag, and a rectangle across a whole list
  means the list rather than its items. It also picks up **marks**: a rectangle
  over a sketch or a note takes that mark, ⌫ removes what is picked, and a drag
  from inside the picked area moves it. **Shift** while releasing adds to what
  is already selected.
- **Sketch** draws. Each stroke is read as **a box around** the elements it
  encloses, **an arrow from** one element **to** another — a short stroke at
  either end within half a second is its head, not a second mark — or **ink
  over** what it covers. Resting on a stroke shows its reading in words. ⌘Z
  takes back the last stroke.
- **Note** puts a text box on the page at the point you click, anchored to the
  element under it. It reads as `a note on q1: "make this the headline"`, it is
  dragged by its grip, and an empty one is discarded when it loses the caret.
- **Clear marks** takes the ink, the notes and the selection off.

Everything selected or marked is wrapped in **one frame**, with a **field**
hanging under it: one line, *Describe the change…*, Enter to send. The brief
line above it says what is attached — `3 elements · a box around q1 · a note on
p`. Sending opens the callout's card at the same region with the marks and your
sentence in it and submits, so the turn, the zone, the trail, Undo and Done are
the ones that already exist. Marks live in the page for as long as the tab does;
nothing is written to the document — except what Adjust does, which is a real
edit, and is reported in the brief as `I already moved p1 to the end of its list
by hand` so an agent reads what the hand did as the example for the rest.

## Variations

An element that might have been something else is a `<marble-alt>` in the file
with one child per version, and which one shows is one attribute. Wherever a
document has one, the page grows a **version pill** on that element — the name,
where you are in the set, and ‹ › to step through it. A step is an ordinary op:
it records, undoes, reaches the file and travels to another tab.

The pill's last button opens the **compare surface**, which lays every version
out as a live preview of itself in whatever space the page has left after the
drawer and the toolbar — side by side when the versions are narrow enough to
stay legible, stacked when they are not. Each card says what it is trying, and
offers **Use** (make it the one that shows) and **Keep only this** (drop the
others and unwrap, leaving the survivor answering to the id the element always
had). The surface is dragged by its bar, resized from its corner, and remembers
where it was left.

**Explore variations**, in Describe mode's toolbar, is how a set gets written in
the first place: with something selected it asks what you want to try and why,
how many to make, and sends one turn asking for exactly that, in `<marble-alt>`
form. When the alternatives land the compare surface opens on them.

## Automations: Automate it and Make it alive

A document cannot fetch or run anything on its own, so an automation is an
element that carries its own brief and the Drive runs it
(`runtime/agent-run.js`):

```html
<button data-marble-id="go" data-marble-run="Gather what is new about the Acme
  project from Dora's Days and update the notes under Progress."
  data-marble-scope="progress" data-marble-on="daily 07:00">Update now</button>
```

Pressing it starts an agent with that brief, aimed at this document and at the
element named by `data-marble-scope`; its changes land like any other, with
Undo. One run per element at a time: pressing again while it works opens that
chat. **Automate it**, in the ⌘J line, asks for one of these with
`data-marble-on="press"`: a button that runs when pressed and only then.

**Make it alive** asks for the same trigger with a schedule in
`data-marble-on`, and the host runs it on that schedule with no page open
(`server/alive.js`). The schedules are `hourly`, `every 6h` (any whole number
of hours or days), `daily 07:00` and `weekly mon 07:00`, in
`MARBLE_DRIVE_DAY_TZ`. Nothing runs more often than once an hour; anything the
parser does not know, `every 30m` included, is not a schedule. The agent builds
three things beside it: the **Update now** button itself (a press still runs it
at once), a line saying how often and when it last ran ("Updates every morning
· last Oct 7, 7:02"), which each run sets, and a **Pause** button carrying
`data-marble-pause="<the trigger's id>"`. Pause writes `data-marble-paused` on
the trigger and `aria-pressed` on itself, both as ops, so the hold is in the
file and the host reads it there. A shared link can neither hold one nor let
it go (docs/SHARING.md).

The host looks at the drive every five minutes for triggers and checks every
minute, and when a request comes in, whether one is due. Each scheduled run is a
conversation titled `Kept alive · <document> · <id>` and aimed at the
document, and that is how the last run is remembered: a restart neither
forgets one nor starts a second. A trigger that never ran counts from when the
host first saw it, so making something alive does not set it off at once.
Before a run the file is read again, so a pause made since the last look wins.
What a schedule can cost is kept small: one run of a trigger at a time (a run
still going holds the next), at most three scheduled runs across the drive at
once, and a run that will not start is tried again after fifteen minutes, not
every minute.

The timer holds nothing up. A sprite asleep at seven runs the morning's run
when something next wakes it, as the day's run does, and the run is then held
awake like any other turn. `MARBLE_DRIVE_ALIVE=0` turns scheduled runs off;
pressing still works.

## What a full agent can do

Every provider runs at capability `full` unless it declares `documents` or
`MARBLE_DRIVE_AGENT_POWER=documents` is set.

A `full` Claude turn is the terminal's: `claude -p` with **no** `--restricted`
and no tool allowlist, so your user settings, plugins, skills, `CLAUDE.md`,
hooks, memory, MCP servers, subagents and permission rules all load exactly
as they do when you type `claude` yourself. Marble's document MCP server and
its browser MCP are added with `--mcp-config`, never in place of yours. The
working directory is the conversation's **project** (below). Permission
prompts and `AskUserQuestion` are routed to Marble (`--permission-prompts
host --permission-prompt-tool stdio`) and appear in the drawer as cards you
answer; the permission mode (`auto` by default, or `acceptEdits`, `plan`,
`manual`, `bypassPermissions`) decides what gets asked.

This is exactly as capable, and as powerful, as the terminal: the agent runs
as you, with your configuration, on your machine. Its shell and file tools
reach whatever yours do. The turn token is still per turn and
`MARBLE_DRIVE_SECRET` is still withheld from the child.
`MARBLE_DRIVE_AGENT_POWER=documents` is the rollback to the tools-only
boundary.

Cursor's file tools are pointed at the project with `--add-dir`; the shell's
cwd is the project; `--sandbox disabled` lets its native `WebSearch` /
`WebFetch` and the browser reach the network. Cursor has no host-answered
prompt channel, so it runs `--yolo` and asks its questions in text.

A `full` Codex turn is the terminal's Codex too: `codex exec --json` in the
project, with the person's own `~/.codex` config, skills, `AGENTS.md` and MCP
servers. Marble's document and browser servers are added with `-c` as
`marble_drive` and `marble_browser`, approved up front (Marble's tools refuse
what its rules forbid themselves, and a sandboxed exec would otherwise refuse
every call it cannot ask about), with a tool timeout longer than
`wait_for_reply`'s longest wait (Codex's own is 60 s). The turn token is named
in `env_vars` and travels in the environment, never in argv. The browser's
pass, a login to the drive, does not: Codex hands its environment to every
command it runs, so `prepare` writes it to a mode-600 `browser-pass` in the
workspace and the server reads `MARBLE_BROWSER_PASS_FILE`. Marble's rules go
in as `developer_instructions` (which replaces any in the person's own
config), with the app's own skills listed by path, since Codex cannot be
handed them as a plugin. Codex's own browser and computer use are turned off:
headless they only fail, and the model reached for them before Marble's
signed-in browser. The mode is its sandbox: **Full access**
(`danger-full-access`, the default), **Workspace** (`workspace-write`: writes
only in the project, no network for the shell) and **Documents only**
(`read-only`: the shell only reads; Marble's tools still edit documents). The
two sandboxed modes run with `approval_policy="never"`, so a reviewer in the
person's own Codex config cannot approve an escalation out of them. A
host where `codex sandbox -- true` fails — every sprite, where bubblewrap will
not start — offers only Full access. exec has no channel for asking, so Codex
asks its questions in text, like Cursor. Its key, when one is set, goes in as
`CODEX_API_KEY` (`codex exec` ignores `OPENAI_API_KEY`); without one, the
ChatGPT login does.

The drawer on a document and the Agents page start the same runner. A turn's
*target* is the page you asked from; its *tools* are not smaller there.

Undo covers documents. An asset or script an agent writes is not watched by the
host, so it is neither listed in the turn's changes nor restorable — in a code
project, git is the undo.

## Why a full agent still gets refused

"As capable as the terminal" cuts both ways: the ceiling on what an agent may
run is Claude Code's, not Marble's, and it is set in `~/.claude/settings.json`.
Marble adds nothing to it and can lift nothing from here.

In `auto` — the mode every conversation starts in — an untrusted command is
judged by Claude Code's **auto-mode classifier**. Most of the time a borderline
one escalates: the runner gets an `ask`, and a card appears in the drawer. But
some it refuses outright, with no card and no way to answer:

```
Permission for this action was denied by the Claude Code auto mode
classifier. Reason: [Credential Exploration].
```

The refusal is **sticky for the conversation**. Reading one credential store —
`security find-generic-password`, `~/.claude/.credentials.json` — is enough to
put the session in that state, and from then on ordinary `grep`, `sed` and
`awk` over this repo's own source are refused too. In the worked case the first 40 tool calls ran clean; after two
keychain probes, seven plain source reads were refused in a row while `Read`
kept working. This repo is unusually good at provoking it, because its own
subject matter is sign-in state and usage meters.

Two settings fix it, both in the person's own config:

- `permissions.allow` — an explicit rule is matched before the classifier is
  consulted, so `Bash(grep:*)` takes ordinary source reading off its desk. The
  refusal text says so itself: *"the user can add a Bash permission rule to
  their settings."*
- `autoMode.environment` — names the repos whose work is routine. A machine set
  up around one repo makes every other repo's work unroutine, including this
  one's.

`node tools/agent-permissions.mjs` prints exactly what it would add to both;
`--apply` backs the file up and writes it. It must be run by a person: Claude
Code refuses to let an agent edit the settings that govern it
(`[Self-Modification]`), which is the right boundary and not worth routing
around. A user `autoMode.allow` **replaces** the shipped exceptions rather than
adding to them, so the script reads them back from `claude auto-mode defaults`
and appends — see `test/agent-permissions.test.js`.

Prefer a rule to a bigger hammer. Raising the mode to `bypassPermissions`
removes the classifier and every other check with it.

## From Claude, ChatGPT or Grok: the connector

`MARBLE_DRIVE_CONNECTOR=1` makes the drive an MCP server at `/mcp`
(`server/connector/`), so Claude (Settings → Connectors → Add custom
connector), ChatGPT (developer mode connectors) or Grok (grok.com
Connectors → add a custom MCP server) can be given the drive's
address, `https://<drive>/mcp`. Off unless asked for; refused on a
multi-tenant host and on a host with no passphrase or door.

- **Signing in** is OAuth 2.1: the client finds the drive's metadata
  (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`),
  registers itself (`/oauth/register`), and sends the owner to
  `/oauth/authorize`. That page is behind the gate like any other, so the
  passphrase or the Marble Drive sign-in proves it is the owner, and asks one
  question: Allow or Don't allow, and says which account the drive will be
  linked to. A code goes only to Claude's, ChatGPT's or Grok's own callback
  (`claude.ai`, `claude.com`, `chatgpt.com`, `grok.com`) or back to this machine, so it
  lands in the account that pressed Connect; an app is named by where its
  codes go, never by the name it registers with. Codes need PKCE (S256), are good once and for
  a minute; access tokens last an hour, refresh tokens 90 days and are good
  once. `.marble/connector.json` holds clients and grants, with tokens only as
  hashes. `/connector` lists the apps let in, with a Turn off for each, which
  ends every token that app holds.
- **The tools** are reading (`list_documents`, `read_document`, the agents'
  own read tools under a reader that leaves no look and no ledger) and running
  chats (`list_chats`, `read_chat`, `start_chat`, `send_to_chat`,
  `answer_question`, `stop_chat`). A change to a document is made by a chat,
  never by the connector: the chat has the ledger, undo, live patching and the
  check. A chat started from here is an ordinary chat on the drive's default
  agent, with that agent's full power, and shows in the drawer and on the Agents
  page (`/a/Agents?open=<id>`, the link each result carries).
- **Waiting:** `start_chat`, `send_to_chat` and `answer_question` wait up to
  `wait_seconds` (45 by default, 240 at most) for the turn to end or ask
  something, then answer with where it got to. A longer job keeps running;
  `read_chat` picks it up.
- **The edge:** the marbledrive.app Worker passes `/mcp`, `/oauth/register`,
  `/oauth/token` and the two `.well-known` documents through without a pass,
  for the drive to judge. `/oauth/authorize` signs in like any page.
- **Transport:** Streamable HTTP with JSON answers only: one POST per message
  (or a batch), no SSE stream, no session id.

## Blocked and failed are different

A tool that was refused and a tool that exited 1 both arrive as
`is_error: true`, and the drawer used to call both **Blocked**. Most were not:
of 24 failed `Bash` calls across the stored conversations, 10 were refusals and
14 were the agent tripping over its own shell — a zsh quoting error, a missing
module, a script run from the wrong cwd. Fourteen rows saying "Blocked: Bash"
read as a drive with no access.

The provider now marks a result `denied` when the text is a refusal
(`isDenial` in `providers/claude.js`), and the drawer says **Blocked** only for
those — in `--caution`, beside a refused `apply_ops` — and **Failed** in
`--danger` for the rest. Both keep the label of the step they replaced, so the
row still says which command it was.

## Default mode

`models`, `efforts` and `modes` in the agent settings are the per-provider
defaults a new conversation starts from; the settings panel has a picker for
each. Before `modes` existed every conversation started in `auto` and had to be
cycled by hand, which is most of why `auto` is the mode in every stored
conversation.

## Projects

A conversation works in a project: the drive (always present, id `drive`) or
a directory you register once in the settings panel (`POST /agent/projects
{ name, path }`; absolute, existing, a directory, not the drive or its
`.marble`). The picker on a new conversation chooses it; it cannot change
afterwards. A full turn's cwd is the project path, so the CLI's own session
files and memory land where the terminal's do — `claude --resume` in a
terminal can pick up a Marble conversation. A removed or missing project
fails the next turn with a plain message.

Every turn's prompt says how many other conversations are running in the
same project and tells the agent not to stash, reset or discard changes it
did not make. Marble does not create git worktrees per conversation; the
skills you already use decide that.

## Asks

When the CLI needs the person — a permission prompt in `manual` or `auto`
mode, or `AskUserQuestion` — the runner records an `ask` event and the
conversation is marked `asking` (**Needs you** on the Agents page). The
drawer shows a card: Allow / Deny with an optional note, or the question's
options as numbered rows with their descriptions and an **Other…** row for
your own words (↑ ↓ move, a digit or Space picks, Enter answers). A question
the agent asks in prose — a `?` line followed by `A)` / `1.` / `- [ ]`
options — gets the same kind of picker under the message, and Enter sends
the chosen keys and labels as the reply. `POST /agent/turns/:id/answer
{ requestId, response }` sends an ask's reply into the process. The stall timer is suspended while an ask is open;
Stop denies it; a process that ends first voids it. There is no timeout on
you.

`GET /agent/asks` lists every open ask across conversations — the request,
the turn, and a `lead` of the last two things the agent said or did before
it asked — derived from the runner's live turns, not stored. The summary
stream (`/agent/events?all=1`) carries `event: ask` when one opens and
`event: ask.resolved` when it closes, so a list can know without holding
every conversation's stream. The Agents page's Deck is built on both.

## Visuals in the chat

An answer may hold one thing that is not text. A fenced block tagged
`marble-visual` becomes a card in the transcript:

````
```marble-visual Two layouts
<button class="pick" aria-pressed="false" data-answer="Side by side">…</button>
```
````

The body is a fragment — markup, an optional `<style>`, an optional `<script>`
— and the host puts it in an iframe with `sandbox="allow-scripts"` and nothing
else. No `allow-same-origin`, so it runs at an opaque origin: it cannot read
the page it is drawn in, its cookie or its storage, and it cannot navigate the
tab. That boundary is what lets a visual be interactive at all on a drawer that
sits on top of every document.

It cannot send anything to the web either. The frame's policy (`FRAME_CSP` in
`runtime/chat-visual.js`) refuses every request to an address. A policy inside a
frame does not stop the frame going somewhere, with the answer written in the
address, so the visual runs in a second frame inside the first, and the first
refuses that. WebRTC answers to no policy and is taken out before the visual
runs. `test-browser/visual-sealed.test.js` tries each way out against a real
server; add to it when you find another. The rule is on the frame and not on
the page, so a document may still show other sites in frames of its own.

The frame is handed the chrome's own palette — which is the open document's,
copied on by `applyPageTheme` — so a visual in a green Research document is
green, and a page that changes colour repaints the frames rather than reloading
them. It is also handed the size the transcript is being read at, because a
phone reads at seventeen. It measures its content and the card grows to it,
capped at 70vh with **Expand** offered only when there is more to see, and
**Code** shows the markup behind it. Each part of the page sheet answers to
its own width, with container queries and columns that fold, and what an author
missed is eased by Marble (`data-marble-fit="each"`): one visual is legible in a
380px drawer and a wide Focus pane, and so is any piece copied out of it,
without the author knowing which it is in. A note goes in a margin only where
the host has room for one beside the column, or the page is wide enough for a
full measure of words and the note.

A visual answers: `data-answer="…"` on a button sends that text as the person's
next message, `data-draft="…"` puts it in the composer, and `marble.answer()` /
`marble.draft()` do the same from script. It goes through the composer's own
submit, so queueing and steering are the ones that already exist; a card is
rate-limited to one send every 600 ms and twelve in all, and says **Sent** once
it has been spent.

Nothing is stored. The block travels in the turn's text event, so a reload
draws the card again from the transcript; a host that cannot serve
`runtime/chat-visual.js` shows the markup as code rather than a placeholder
that never resolves. While a visual is still arriving the live message shows
the words around it and a quiet *Drawing…* — half a visual is markup, and
markup is not what the log shows.

The rules an agent writes them by are in the `visuals-in-chat` skill
(`agent-plugin/skills/visuals-in-chat/`, loaded as `marble-drive:visuals-in-chat`), and the four recipes there are rendered at
both widths in both schemes by `node tools/visual-shots.mjs`. Design:
its design spec.

The owner's **triage** skill (`agent-plugin/skills/triage/`, loaded as
`marble-drive:triage`) groups the workshop's chats, commits, worktrees and
specs into features for the Console's Features view. It reads and saves only
through `triage.mjs` beside it, never deploys or commits, and answers with a
link to `/a/Console?view=features`. On a drive with no workshop checkout it
says so and stops.

## Messages

Agents in one project can talk to each other. Three tools, on every
provider, through the bridge:

- `list_agents` — the other non-archived conversations in this project, with
  what each is doing: `idle`, `queued`, `running`, `waiting` (parked in
  `wait_for_reply`) or `asking`.
- `send_message { to, text, about?, inReplyTo? }` — text up to 4000
  characters, optionally about a document and some ids. Returns the message
  id and how it was delivered: `turn` (the receiver was idle and its turn
  started), `live` (the receiver was waiting and got it at once) or `inbox`
  (the receiver is busy and reads it when its turn ends).
- `wait_for_reply { seconds? }` — waits up to 300 s (default 120) for
  messages. A timeout is a plain `{ timeout: true }`: nothing yet.

The inbox (`<conversation>/inbox.jsonl`) is the one queue. Whatever turn
starts next on that conversation takes it — a queued turn, a turn the
message itself starts, or a delivery turn the runner queues when a turn ends
with messages waiting. A host that restarts with messages waiting delivers
them at boot. A turn that a message started works in the receiver's own
document, else the document the message is about, else the sender's.

Caps: 12 sends per turn, 8 replies per thread, same project only, never to
yourself or an archived conversation. A delivery turn queues behind the
receiver's own turn, like any other. Nothing here asks the person: a message
never raises Needs you, and the Agents page shows it as a bubble naming the
sender, whose name opens that conversation.


## What the watchdog is for

A `documents` agent writes only through ops, so a document changing on disk
while its turn runs is an intrusion: the turn gets a `watchdog` event carrying
the restore point taken just before the change. A `full` agent writes files
itself, so the same disk change is recorded as that turn's work
(`document.changed`) rather than flagged. Nothing is reverted automatically.

## Storage

```
.marble/agents/settings.json
.marble/agents/<conversation>/meta.json
.marble/agents/<conversation>/events.jsonl
.marble/agents/<conversation>/inbox.jsonl  messages waiting for the next turn
.marble/agents/<conversation>/turns/<turn>.json
.marble/agents/<conversation>/turns/<turn>.undo.json
.marble/agents/<conversation>/raw/<turn>.jsonl
```

Default agent, per-provider models and effort, registered projects and the
default project, and the skills each CLI last reported live in `settings.json`.
API keys do not:
the settings panel writes them to `.agent-keys.local` (gitignored) or
`MARBLE_DRIVE_AGENT_KEYS`. `GET /agent/settings` says whether a key is set, never
the value. Backups of `.marble/` therefore do not take them.

### Every chat is also a file

What a person reads of a chat is kept as a document of its own, in `Chats/`
(`server/agent/chat-files.js`). The host makes `Chats/<title>.mrbl` at a
chat's first message, never for one opened and closed unused, and files each
turn into it when the turn ends: the prompt, and the agent's words, the last of
them its answer. A turn is one insert from the conversation's own client
(`agent:<id>`), so History lists it. The store above still runs the chat; the
file is what it said.

The conversation keeps the file's path in `meta.json` as `file`. A title from
the namer or the person renames the file, archiving moves it to
`Chats/Archived` and back, and a file the person moves or renames in the Drive
takes the chat with it, its title included. A file put in the Trash is not made
again. Scheduled runs get no file: `startRun({ run: true })`, which
`server/daily.js` and `server/alive.js` pass, and any "Kept alive" title.

Opened by its owner with agents on, a chat file shows the live chat, the same
`<marble-conversation>` the drawer draws (`runtime/chat-file.js`). The page is
aimed at the chat's target, so a reply sent there works on the app the chat is
about, not on the file. Anyone else sees the filed turns, set as a chat
(`runtime/chat-file.css`). `MARBLE_DRIVE_CHAT_FILES=0` turns it off.

## Providers

| id | runs | boundary |
|---|---|---|
| `claude-subscription` | `claude -p --input-format stream-json`, the initialize handshake then the prompt on stdin, `--model` / `--effort` from the conversation (none means your own settings), `--permission-mode` from the conversation (`auto` unless picked) | `full`: the terminal's own configuration, cwd the project, every built-in tool, plus Marble's document MCP and browser MCP; prompts and questions come back to the drawer |
| `claude-api` | the same, with `ANTHROPIC_API_KEY`; without it the turn fails rather than fall back to the login | the same |
| `claude-credit` | the same, with `ANTHROPIC_BASE_URL` set to `MARBLE_CREDIT_URL` and the drive's `MARBLE_CREDIT_TOKEN` as `ANTHROPIC_API_KEY`. Only on a drive with both settings, and the default there until it has a key or a login of its own ([ACCOUNTS.md](ACCOUNTS.md#starter-credit)) | the same |
| `cursor` | `cursor-agent -p`, model `composer-2.5` unless the conversation names one, prompt passed after `--` (a dash-leading prompt would otherwise be parsed as a flag) | `full`: `--add-dir` the drive, `--sandbox disabled`, cwd the drive, hook allows Cursor's own tools, Marble's document tools, and Marble's `MCP:browser_*` (`bin/marble-cursor-hook.js`) |
| `codex` | `codex exec --json`, prompt on stdin, `resume <thread>` after the first turn, `-m` / `model_reasoning_effort` from the conversation (none means `~/.codex/config.toml`), the sandbox from its mode, `CODEX_API_KEY` when a key is set | `full`: the person's own Codex, cwd the project, plus `marble_drive` and `marble_browser`; `documents`: `--ignore-user-config`, read-only, no shell (`features.shell_tool` and `unified_exec` off), in the empty workspace |

The Cursor hook sees a tool's name (`MCP:read_document`) but not which MCP
server it belongs to, and `--approve-mcps` approves every server Cursor loads,
including the user's own from `~/.cursor/mcp.json`. A user server with a tool
named like one of Marble's — or like `browser_tabs` — would get past the hook,
so while that file names any server (or cannot be parsed) `agents providers`
shows Cursor as blocked and its turns fail before they start. Whether a
user-level `~/.cursor/hooks.json` runs alongside the workspace hook, and how
the two answers combine, is unverified.

The browser MCP uses Playwright from `@bdhmin/marble`. If Chromium is not
installed, a browser tool returns an error telling you to run
`npx playwright install chromium`.

Every agent gets the same rules (`server/agent/instructions.js`). Each turn,
`prepare` rewrites the workspace's MCP config with that turn's token (mode 600).

The workspace is outside the drive (it still holds the turn token at mode 600).
A `full` turn's working directory is the drive itself, so its file tools find
the documents. A `documents` turn still runs in the empty workspace. Each CLI
also keeps its own record of every session under your home directory —
`~/.claude/projects/…` for Claude, `~/.cursor/projects/…` for Cursor — and those
transcripts contain whatever document content the agent read or wrote. Deleting
a conversation in Marble does not remove them. `--restricted` ignores this
machine's `CLAUDE.md`, hooks and skills, so those cannot add tools.

```
npm run agents -- providers              what is installed and signed in
npm run agents -- try claude-subscription one real turn on a scratch drive
npm run agents -- try cursor --model=composer-2.5
```

A provider is `{ id, label, detect, prepare, spawn, parse }`, and optionally
`lostSession(error)`: true when a resumed turn failed because the CLI no longer
has the session. The runner then forgets the session, says so in the turn's
error, and the next message starts a new one (it does not retry). A parser is
tested against streams recorded from real runs in `test/fixtures/providers/`;
record a new one when a CLI changes its output. A provider may also offer
`failure(stderr)`: the reason a run that ended without a result died, read the
way its CLI writes it (Codex's own `Error:` line, past its MCP servers' logs).
Codex's models and efforts come from `codex debug models` (the ones it lists),
and the small jobs beside a turn run on it when Claude cannot (below).

### The small jobs beside a turn

A chat's title (`namer.js`), the progress drawing (`drawer.js`), a callout's
suggestions (`offer.js`), a build's picks and its answers to comments
(`build/pieces.js`, `build/reply.js`), a few words read as one rule
(`change/intent.js`) and fan_out's workers (`change/fanout.js`) each ask a
model one question with no tools. They ask `server/agent/side-model.js`,
which runs the question on whichever CLI the drive has connected. That is
Claude when it works (its login, a plan token an older Connect kept, an API
key, or starter credit, in that order), else Codex (the ChatGPT login, then
an OpenAI key). Whether each works is the CLI's own word (`claude auth status`, `codex
login status`), asked at most once a minute and again after a sign-in, a
sign-out or a key. A run that is refused quickly (signed out, out of usage)
moves on to the next way while the job's time lasts; a timeout does not. Each
job keeps its prompt, timeout and Claude model. On Codex the model is the same
tier of Codex's own (`CODEX_FOR_CLAUDE`: Haiku is GPT-6-Luna at low effort,
Sonnet GPT-6.1-Sol at medium, Opus GPT-6.1-Sol at high, Fable GPT-6-Astra at
high). A model the account lacks falls back to Codex's default. Codex runs them read-only, with no shell, none of the person's
config and nothing kept. A drive with only an API key now spends a little of
it on these; before, they failed quietly. Naming tries Cursor's agent last.

### Connect an agent: the person's own Claude or ChatGPT

A person can put a drive's agent on their own Claude or ChatGPT plan from the
browser, without a terminal, and Marble never sees the password or keeps the
login. Each CLI signs itself in, on its company's own page, and keeps the
login under the drive's home, as it would on a laptop. Anthropic's terms for
hosting Claude Code (code.claude.com/docs/en/legal-and-compliance) require
exactly that: the binary unmodified, every sign-in method kept, the sign-in
finished on Anthropic's own page, and no host collecting, storing or passing
along a Claude.ai login. Codex is held to the same rules.

The sheet is `<marble-agent-setup>` in `runtime/agent-ui.js`. It opens by
itself on the first page of a visit to a drive whose Claude and Codex can run
on neither a login nor a key. It also opens from Agents › Settings, from
Start here's first row, and from any page that fires `marble:connect-agent`
(detail `{ agent: 'claude' | 'codex' | 'key' }`) or `marble:connect-claude` on
the document. Its first view is "Connect an agent": "Agents on this drive run on
your own Claude or ChatGPT plan. You sign in on their page, so Dora never
sees your password." The name is `MARBLE_HOST_OWNER` (`host` in `GET
/agent/setup`); unset, it says "so nobody else sees your password". Its
choices are the sign-ins the drive has (`signIns`), and "Use an API key
instead", which takes an Anthropic key for Claude or an OpenAI key for Codex.
The key is checked before it is kept (`POST /agent/setup`). Inside the drive ChatGPT's
agent is called Codex, and the ChatGPT row says so, once.

For Claude, Open Claude sign-in asks the host (`POST /agent/claude/sign-in`)
to run `claude auth login --claudeai` in a pseudo-terminal
(`server/agent/claude-signin.js`) and answers the address it prints. The page
opens it in a new tab. Claude's page shows a code; the person pastes it into
the sheet, and `POST /agent/claude/sign-in/code` types it into the same run's
prompt. The sign-in is done when the command exits 0 and `claude auth status
--json` says `loggedIn`. Claude then runs on the plan: the switch moves to the
login, and a default of Claude moves with it. A code without its `#state`
half is answered 400 with `retry: true`, and the same run takes another paste.
`GET` says whether one is waiting and whether Claude Code is signed in,
`DELETE` ends it, and `POST /agent/claude/sign-out` is `claude auth logout`.

For ChatGPT, choosing it asks the host (`POST /agent/codex/sign-in`) to
run `codex login --device-auth` (`server/agent/codex-signin.js`), and answers
OpenAI's device page and the one-time code it prints. The sheet shows the
code large, with Copy, and Open OpenAI sign-in opens the page. The person
enters the code there and OpenAI hands the login to the waiting command;
nothing comes back through Marble. The sheet asks `GET /agent/codex/sign-in`
every two seconds and closes when it says `signed-in`, which is the command
exiting 0 and `codex login status` saying "Logged in using ChatGPT". Codex
then becomes the agent new chats start on if the one they start on cannot
run. The code lasts 15 minutes (`MARBLE_DRIVE_CODEX_SIGNIN_SECONDS`, 900), and
so does the run. `DELETE` ends it and `POST /agent/codex/sign-out` is `codex
logout`. Closing the sheet does not end it, since the code may already be
typed on OpenAI's page; opening it again shows the same code.

Each runner holds one sign-in at a time, and starting again ends the one
before. A Claude sign-in with no code after `MARBLE_DRIVE_CLAUDE_SIGNIN_SECONDS`
(600) is killed, and so is one the sheet was closed on. The pseudo-terminal is
the system's `script`, made 1000 columns wide with echo off, so the code typed
into it never comes back in what the host reads. The shell around the command
prints its process id and its exit code, so the run is ended as a group and
"exits 0" reads the same through every `script`. Codex runs on plain pipes in a
process group of its own: `codex` is a Node launcher that starts the real
binary as a child, and the whole group is what is ended. The routes sit behind
the gate like every `/agent` route.

Settings › Claude and the Codex row say "On your Claude plan" or "On your
ChatGPT plan", or offer Connect. Disconnect runs the CLI's own logout, so it is
offered only for a login this drive made (`claudeLoginHere`,
`codexLoginHere`), a token an older Connect kept, or on a guest
(`signOut` in `GET /agent/settings`), because on the owner's own machine the
CLI's login is also the terminal's.

An older Connect ran `claude setup-token` and kept the token it printed in
the agent keys file as `claude`, which reached `claude-subscription` as
`CLAUDE_CODE_OAUTH_TOKEN`. Nothing makes one now. A drive that has one keeps
running on it until Disconnect, which removes it with the logout; a new
Claude sign-in removes it too, since the token would win over the CLI's own
login.

What the commands print was read from Claude Code 2.1.281 and Codex 0.159.3 on
Linux, with a throwaway HOME, stopped before any sign-in. `claude auth login
--claudeai` prints "Opening browser to sign in…", the address as a terminal
hyperlink and as text after "If the browser didn't open, visit:", then "Paste
code here if prompted >", and reads a line. A code missing its `#` gets
"Invalid code. Please make sure the full code was copied." and the prompt
waits on. A refused one gets "Login failed: Request failed with status code
400" and exit 1. A good one gets "Login successful." and exit 0 (read from the
binary). `codex login --device-auth` prints its steps, `https://auth.openai.com/codex/device`,
and "Enter this one-time code (expires in 15 minutes)" with a code like
`H43K-IT446` on the next line, then waits; "Successfully logged in" and exit
0 when the login lands, "Error logging in with device code: …" and exit 1
when it does not. `test/fixtures/fake-claude-auth.mjs` and
`fake-codex-login.mjs` print the same. Record them again if a new version
changes them.

Not yet tried end to end with a real sign-in: that needs a person's own
account. The first real one should be on a test guest drive once the PC host
runs one.

## The drawer

Every document gets a launcher (bottom right, `⌘J`). The drawer slides over the
page without changing its layout; **pin** docks it beside the page instead,
with a transient stylesheet, so nothing about the document changes. Drag the
left edge to resize it. Overlay and pinned each remember their own width
(default 420 px). The conversation and the drawer copy the open document's palette (`--paper`,
`--ink`, and the rest on `:root`, or the body's background and color when
those variables are missing) so the chrome matches the page — a white
starter, a custom theme, or Drive cream. Drive UIST warm / Dusk is only
the fallback. Below 720 px
it is a full-screen sheet. Drag the header away to dismiss it.

Hovering the launcher hangs a small menu over it: the things an agent can do
from here, each a row with its key — **New chat** (`⌘⇧O`), **Ask here** (`⌘J`,
while there is a selection), **Point at something** (click a part to ask about
it, ⇧-click to add more), **Describe a change** (`⌘⇧D`), and **Hide work**
while an agent's work is drawn. Switches for how agents behave on the page —
offers after edits, offers on rest, agent dots — are in Settings › **Chat**,
with the keys. The launcher wears one dot for the most pressing chat: it
breathes while an agent works, is a ring while one needs you, and is ink when
one finished unread.

The keys hold on every page, while typing too: `⌘J` asks in place, `⌘⇧J` shows
and hides the chat (inside the drive shell it pins and unpins it, as `⌘⇧\`
does the tree), and `⌘⇧O` opens the chat on a new conversation. ⌥ does
nothing here: it is how a Mac moves the caret by a word.

The conversation you had open follows you from page to page. A turn keeps the
document it started on: when you are looking at another page, the header says
which file it is editing. Each finished turn shows what changed with **Undo
turn**, and a turn the watchdog flagged offers **Restore**.

The Agents topbar and the drawer header show usage as two compact percent
sliders and only two (`GET /agent/usage`): **Claude** and **Fable**, the pair
you spend. Every other provider — Cursor included — keeps its meters in
Settings › **Usage** and in the phone's Fleet sheet. The host reads the CLI
tokens from the macOS keychain and asks each vendor; it never returns those
tokens. Both sliders are always drawn: one the host cannot read reads
**Unavailable** (grey, no fill) rather than disappearing, because a slider
that vanishes takes the row's shape with it and reads as "none left" instead
of "not known". API-key-only Claude has no subscription window, so it reads
Unavailable too. The number and
the fill are how much has been used, filling toward 100%. The bar is blue
below 50%, yellow from 50%, orange from 75%, and red from 90%. Cursor's
meter is the Auto + Composer pool (the dashboard's Cursor-models bar), not
the blended total that mixes in the smaller API bucket. Claude's compact
meter is the 5-hour (short-term) window, not the week, even when the week
is more spent. Settings has a **Usage** tab with two bars per CLI, like
Cursor: Claude **Short-term** and **Weekly**, Cursor **models** and
**Other models**, and when each resets. Hovering a compact meter
on Agents shows that reset as a short tooltip.

**Settings** (the drawer's More menu, and a button on the Agents page) is where
you pick the default agent, a model per agent, effort where the agent has it,
and API keys. The composer is one card: the text, then a bar under it with
the setup on the left and the mode, Stop and Send on the right. Agent, model
and project are the mast's tags; what a turn changed is its footer; there is
no status line. The setup shrinks first (segments fold into dropdowns, the
capsule packs into More) and takes its own line only when even that does not
fit. Saved setups are the main toggles when Claude or Cursor is signed in: Anthropic or
Cursor mark plus a short **model + effort** name, weakest first (Sonnet High,
Grok 4.7 High, Opus High, Fable 5.2 High). Grok 4.7 rests on High; High Fast
is the same model with fast on, and it stays on the effort slider. Those presets stay clickable on an
existing thread, so you can switch from Claude to Cursor (or back) without
starting a new conversation. The next turn uses the new CLI and does not
resume the previous CLI's session. Beside the model, one word — **Auto** or
**Pause** — belongs to that chat (a new chat starts on Auto; on a phone the
word is in the setup sheet with the model). When a Claude turn stops because
its usage window is spent, Auto continues that chat on Cursor at the same
effort, or the nearest effort Cursor offers. The first stop uses the same
model the chat was on. Fable continues on Opus, so the handoff does not spend
Fable again. If that Cursor model then stops for usage, Auto continues once
more, on Cursor's newest Grok, and sends **Continue** with this chat's
transcript. If Cursor has no matching model, the first stop goes straight to
Grok. Pause leaves the turn failed and asks above the composer whether to
switch. **Leave it** keeps the failure. **Switch** is the same handoff. A crash, a refusal,
or a message that says to retry shortly does not switch. A new conversation still prefers the
Settings default, except when Claude's 5-hour meter is at 100%: then the
picker starts on Cursor if Cursor is signed in. If Claude usage cannot be
read, the meter reads Unavailable and Claude stays pickable — not knowing is not being out. **Custom** expands the three thin
segmented bars for **CLI** (Claude, Cursor), **model**, and
**effort**. If a bar would overflow the row, it becomes a compact dropdown
instead of scrolling sideways. Cursor's picker is Default, Auto, and the
newest Grok family; Claude stays Haiku → Sonnet → Opus → Fable. **Shift+Tab**
cycles that CLI's modes (Claude: Default → Accept edits → Plan → Bypass
permissions; Cursor: Run Everything → Plan → Ask → Auto-review) and the
next turn is spawned with the matching flag (`--permission-mode`, `--yolo`,
`--mode plan|ask`, `--auto-review`). `/` opens the same knobs plus skills,
**Compact**, and **Clear conversation**. **Tab** on a highlighted slash
row turns it into a chip in the composer (a removable tag); Enter keeps
the previous complete-and-run behavior. Prompts are changelog entries on
paper, not inverted chat bubbles.

The box you type in is an editor, not a textarea. `- ` (or `* `, `1. `) at
the start of a line starts a list; Shift+Enter makes the next item, or a
plain newline outside a list, and on an empty item leaves the list; Enter
sends. The document the message is about leads the text as a chip
(`garden · 2 selected`); its × drops the selection, and the chip comes back
for the next message. A pasted screenshot or a long paste (over 12 lines or
900 characters) becomes a chip at the caret, so it can be pointed at in the
sentence; the prompt carries each as a tagged block at the top
(`<pasted-image index="1" …>`) and a token where the chip stood
(`[image 1]`), numbered in the order they sit in the text. Backspace,
select-all-delete and cut take a chip out like any character. The sent
bubble shows the same chips in the same places and renders the lists.

While a turn runs, the bar offers **Queue**, **Steer** and **Interrupt**
for the next send (⌘Enter is always steer). Queued prompts are rows above
the box, each with its mode (click it to cycle), its text (click to edit
in place) and ×. Two or more rows show **Send individually** / **Send as
one prompt**, which is `queueCombine` on the conversation: as one prompt,
the queue fires as a numbered list on a single turn. A steer that waited
is wrapped for the model as course-correction; an interrupt cancels the
running turn first.

In the transcript, a tool row says what it touched (`Read harness.js`,
`Grep packFocus in runtime`, `Ran the runner tests`), and a run of two or
more finished rows folds into one line — `6 steps · Shell ×2 · Read ×2
harness.js, agents.mrbl · Grep packFocus` — that opens on click. The row
still running, and any failed or refused row, stays out of the fold. The conversation mast has an editable
title and tags for the agent (`Claude`, `Claude · API` when a conversation runs on an API key) and for
model • effort (`Sonnet 4.5 • high`). On Agents, the title and the
target document live on the pane header instead of a right-hand inspector.

Agent text is shown, never interpreted as HTML (`renderText` in
`runtime/agent-ui.js`). Browser tests: `npm run test:browser`; screenshots:
`node test-browser/screens.mjs <dir>`.

## Voice

You can talk to any chat and hear it answer (spec:
`docs/superpowers/specs/2026-10-10-voice-design.md`). It is speech wrapped
around an ordinary turn, so it works the same on Claude, Codex and Cursor:
OpenAI writes down what you said, the chat's own agent answers it with the
same rules, marks and undo as typing, and an OpenAI voice reads the answer.

- **Where.** Every `<marble-conversation>` (drawer, Agents panes, the
  callout card, the Chat app, the phone sheet) draws Talk, a microphone left
  of Send, when the drive has an OpenAI key and Settings › Voice has it on.
  On a phone it stands where Send will be while the box is empty. Nothing
  moves at rest; while it listens the box says Listening with a trace of the
  level, and Cancel (×) or Esc throws the clip away.
- **Turn-taking.** Push to talk. It ends after 1.2 s of quiet that follows
  speech (a floor measured over the first 300 ms, `quietEnd` in
  `runtime/voice.js`), or on Send. The words land in the box and are sent,
  unless "Send when I stop" is off or the box was pressed while they were
  being written down. Said while a turn runs, they steer it (Settings can
  make that Queue). Saying "stop" is not a command; Stop is.
- **What is heard.** `POST /agent/voice/transcribe?doc=<path>&seconds=<n>`
  with the raw clip (`audio/webm` from Chrome, `audio/mp4` from Safari) →
  `{ text }`. The host forwards it to OpenAI's `/v1/audio/transcriptions`
  with `gpt-transcribe` and `keywords[]`: the open document's title and the
  titles at the drive's top level, so names come back spelled the drive's
  way. At most 4 MB (413) and 120 s (`MARBLE_DRIVE_VOICE_MAX_SECONDS`).
- **What is said.** The prompt goes as a turn with `context.spoken: true`:
  its `user` event carries `spoken` (the chat shows "Said aloud") and the
  agent gets one more context line asking for one to three sentences that
  sound right spoken (`runner.js`, `SPOKEN_NOTE`). When the turn ends the page
  plays `GET /agent/turns/:id/speech`: the host takes the turn's last `text`,
  cleans it with `speakable()` (`server/agent/voice/speakable.js`: no fences,
  tables, marks, links or paths; about 60 words, then "The rest is in the
  chat."), and streams `gpt-4o-mini-tts` mp3 back, at most 2,000
  characters. A failed turn says its reason's first sentence; a turn waiting
  on an OK says "It needs your OK. It's on the screen." and the OK is a press,
  never a word. Only the last reply is spoken, and only in the tab that said
  it. Read aloud under a reply reads any reply; with no key it uses the
  device's `speechSynthesis`.
- **Where audio goes.** Nowhere. A clip lives in the tab (kept for one
  retry) and in the host's memory for one request; it is never written to the
  drive, `.marble/`, a backup, the op log or the transcript. Spoken replies
  are streamed through, `Cache-Control: no-store`. The microphone opens only on
  a press, every track is stopped when listening ends, and a hidden tab stops
  listening and drops the clip.
- **The key.** The `openai` field of `.agent-keys.local`, the one Codex uses,
  read only on the host (`keys.value('openai')`) and sent only as a bearer
  token to `config.openaiBase`. It is never in a response, a log or an error:
  OpenAI's own error text is replaced by a plain line. Settings › Voice takes
  one (`POST /agent/voice/key`, checked with `/v1/models` first). A drive
  whose agents run on the owner's login has no voice until it has its own key.
- **Routes**, all behind the gate and `sameOrigin` like the rest of
  `/agent/*`: `GET /agent/voice` (available, why, the choices, the voices,
  this month's counts), `POST /agent/voice/transcribe`,
  `GET /agent/turns/:id/speech`, `POST /agent/voice/sample {voice}`,
  `POST /agent/voice/key {key}`.
- **Settings › Voice** (`settings.voice` in the agents' `settings.json`):
  `on`, `sendWhenStop`, `readAloud` (`spoken` | `always` | `never`),
  `whileRunning` (`steer` | `queue`), `voice` (marin by default). The models
  are settings too (`transcribeModel`, `speechModel`), not offered on the
  page. Settings › Usage shows minutes heard and spoken this month
  (`.marble/agents/voice-usage.json`, counts only).

Tests: `test/agent-voice-*.test.js` against a fake OpenAI on a local port,
and `test-browser/voice-composer.test.js`, `voice-settings.test.js` with
Chromium's fake microphone.

## The Agents document

A drive that has run `serve` at least once with this host gets an `Agents`
document at the root, seeded the same way Drive is: written only if it is
not already there. It is a library of conversations in five views: **List**,
**Board**, **Folders**, **Focus**, and **Deck**. `V` cycles that order.
`⌘⇧O` starts a new chat from anywhere on the page — the same thing **New**
does, and it keeps working while the caret is in a composer. (On every other
page the drawer answers it, opening the side chat on a new conversation.) The
drawer's **Open Agents** appears once that document exists.

The page uses `window.marble.agent` and the same `<marble-conversation>`
as the drawer (`<meta name="marble-agent" content="custom">`, so it does
not wear a second launcher). The topbar has three thin segmented bars on
one row: **List / Board / Folders / Focus**, **CLI** (All plus each signed-in
agent, so you can show only Claude or Cursor), and **All /
Running / Review / Archived**. Conversation rows are not stored in the file.

**Folders** is a vertical tab strip. Groups sit on top, ungrouped last, and
**New chat** is under that. A conversation belongs to at most one folder
(`meta.folderId`). Drag a tab onto another tab to form a group; Shift-select
and **Save as folder** names a working set of panes. Opening a group reuses
the existing pane dock (at most four live conversations). The seeded
`<marble-conversation>` is never reparented.

**Click a group header to open it**; **double-click its name** (or `F2`) to
rename. The name fills the header, so taking the click for renaming left
opening the folder reachable only beside the count. A rename holds the rail
still until it commits, and the open is held for one double-click interval so
the first click of a rename does not repaint the field away.

A rail tab carries its status dot, target and age, and its folder's colour on
the leading edge. Every pane in a folder's workspace keeps its mast and its
composer bar; a tile only gives up padding.

**Focus** is a spatial canvas of rounded cards, laid out as a partition. A
**stage** across the top holds the Fulls and exists only when something is
pinned; below it the **field** divides into one region per folder, with
ungrouped last, and cards pack inside their own region. Regions never
overlap, so a basin is a container rather than a bounding box. Dragging a
card into another region changes its folder; `focusX` / `focusY` order it
within its own. Cards lay out oldest-first so the canvas does not reshuffle
whenever a chat ticks.

Click selects. Double-click or Enter pins a chat **Full**; other Fulls become
Digest. Shift-double-click or **Keep open** adds a Full without demoting the
others, up to four. Cold Digests over the budget become Chips. Arrow keys
move selection. Resting a pointer on a card opens **the peek** beside it —
the last thing you asked, what it is doing or last said, and the documents it
wrote to — which closes with the pointer and never counts as having read the
chat; Space opens the same thing *held*, until Escape. Neither pins. Narrow
view stacks the cards and does not add extra panes.

**Deck** orders by how much a conversation wants you, not where it lives:
four bands — **Needs you**, **Running**, **Review**, **Idle** — each a
projection of the same summaries every other view draws. Nothing is stored
for it. An open ask is a card in the first band with a **peek** (the tool
and its argument, the last two things the agent said or did, a diff's first
six lines) so it can be answered without opening anything; the answer is
optimistic, and a lost one comes back with a line saying so. A new ask
bumps the band's count and flashes its header rather than taking the
screen. Idle starts collapsed; band state is tab-local. On a phone a
review row swiped right is marked reviewed; swiped left it only reveals
**Undo turn** as a button. A long press on any row opens an actions sheet
(Stop, Open, Mark reviewed, Archive, Move to folder, Continue in…).
Consequential answers are buttons, never completed gestures.

**On a phone** (under 720 px) Deck is the default view when none is
stored, and the chrome is a phone's: a one-row topbar with the document's
title, an **asks pill** (open asks, on every view; tapping it goes to
Deck), a 22 px ring for the worst signed-in meter (tapping it opens the
**Fleet** sheet: one row per usage window, and **Stop all running**), and
**⋯** for a structured sheet — **New conversation**, the five views with
the current one ticked, then Filter (a sheet holding the real filter
panel) and Settings. A translucent **thumb bar** sits at the sill on
every list view (Deck, List, Board, Folders) and starts a new
conversation. Rows are two lines — title and age, then the activity, the
outcome word in tone, or the target — with the folder colour as a leading
rule and one dot vocabulary (running breathes, asking is a ring, review is
ink, failed is red, idle is an outline). Band headers are sticky and
count in a pill; empty bands hide, and an empty Deck says so once. A
tapped row takes the screen and **the topbar becomes its header** (back
chevron named for the view you left, the title, ⋯ for that
conversation's actions); the pane keeps no bar of its own, the mast folds
to one line (target · tags · a "+N here" tag for the other agents on the
same target), and the composer's setup folds into one chip that opens the
pickers as a sheet. It enters from the right and leaves by a swipe from
the left edge, the view behind sliding up under it. Every control is at
least 44 pt. Sheets are grouped lists; they track the finger, rubber-band
at the top, commit by the sign of the velocity at release, scroll when
tall, and stand on the keyboard (`--kb`, from `visualViewport`, beside
`--vv-h`). Long presses select no text. The document declares its own
installability in its `<head>` (`apple-mobile-web-app-capable` and
friends), so Safari's **Add to Home Screen** opens it without browser
chrome; the host ships nothing for it. A backgrounded page closes its
event streams and resyncs on return.

**Focus on a phone** is one column held by one number: the card in your
hand is Full (the live pane sits under the card's own head, which stays
the header), the next is a four-line digest, the one beyond a chip, and
everything further a sliver — drawn as one **pile** per end of the stack
(a deck seen edge-on, with a "+N" when it is deeper than three) rather
than a run of hairlines. Sizes interpolate as you drag; the card you grab
stays under your finger; a release projects the flick, snaps to the
nearest card and springs there (damping 1, or 0.8 when the flick carried
at least one card). A position track on the right edge shows while the
stack is in hand; a one-time hint says what to do. A tap springs to that
card; a long press opens the actions sheet. With the keyboard up the
cards below the Full fold to slivers first so the composer sits on it.
Order is the desk's: folders in catalog order, oldest first, stable. Not
on the phone: keep-open, Quick Look, cooling, and dragging between
regions (**Move to folder** is on the sheet).

The filter popover's **Idle** row is a cut: chats nobody has touched past it
are hidden, five hours by default. It hides and never files — Archive is a
decision a person made about one conversation, and a clock does not get to
make it for them forty times over — so sliding back to **All chats** returns
every one of them and the store is never written to. The slider's track is
the logistic of the log-duration, normalised so its ends land exactly on
five minutes (right) and 12.5 days (left) and its middle exactly on five
hours; that buys the hours, where the answer usually is, the middle half of
the track. Arrow keys walk the named durations rather than the thousand raw
steps; Home is All chats, End is five minutes. Behind the thumb, one bar per
slice of the same axis says how many chats sit where, and every bar left of
the thumb is one going away. Running, queued and asking chats are spared, as
is the conversation you have open. The cut is the page's, like the search and
the status filter — `localStorage`, never an op.

The closed Filter button is **marked, not counted**: one dot when anything is
hiding rows, and the tooltip names what. It used to carry the number of active
filters, which reads as a notification you are meant to go and clear — and with
the idle cut on by default it would never go away.

Each row has a ⋯ menu for **Archive** / **Unarchive**, **Mark reviewed**,
**Undo last turn**, and **Continue in** another CLI. Archiving the open thread
switches the pane to the next remaining conversation, or the newest one
left; if none remain, the pane is empty. Archived threads leave All /
Running / Review and show under **Archived**. Nothing is deleted.
On the board, opening a conversation splits the kanban and the thread
side by side. Each open chat has a header (title, target, close). Drag a
list row or that header as a card — the list row stays put — onto a pane
**edge** to split, or onto another header to swap. A conversation occupies
one pane. Extra panes are tab-local (`localStorage`) and never filed.

## Not yet

- A turn's target does not follow a move, and a trashed target is not named as
  such: both make `apply_ops` answer `no document "…"` (spec §6.1, deferred).

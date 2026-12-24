# Settings

Everything the owner sets is in one window, `<marble-agent-settings>` in
`runtime/agent-ui.js`. The gear in the drive's bar opens it, and so do the
Agents page's Settings button, the drawer's menu, and a click on a usage
meter. The old shell popover is still there for a drive with no agents, so
the gear always opens something.

## How it is built

The window is a modal `<dialog>`. That puts it in the top layer above every
popover (Build mode's handle is one), and makes the page behind it inert.
It is one size whatever section shows: 960 × 700, smaller when the window is.
On a phone, or anything under 720 px wide, it fills the screen. The sections
are then a list, a section opens over it, and Back returns to the list.

On the left are the window's name, a search field, and the sections grouped
under Drive, Agents and Chat. On the right are the section's name, Close,
and the section itself. A section is a short lede, then groups. A group is
a titled card of rows with an optional line under it. A row has a label, one
line on what it does, and its control on the right. A control can be a
switch, a segmented choice, a select, a button, or a key field that spans
the row's width. A pasted key field is a password input with Save and Clear,
and it never shows what is kept. Every setting uses these parts (`group`,
`row`, `switchControl`, `segmented`, `selectControl`, `keyRow`), so two
settings that do the same kind of thing look and behave the same.

## The rules it keeps

**A change applies as it is made.** There is no Save and no Cancel. A switch,
a choice or a select files its change at once, and "Saved" appears beside
it for a moment. It is placed over space the row already has, so nothing
moves. A failure is said in the row that failed, in the danger colour.
Changes that need a reload (Build mode) say so and offer the reload; they
never reload by themselves.

**Nothing moves under the pointer.**
- The window keeps its size between sections.
- The sections that only some drives have (Sign-in, Connectors, Claude
  accounts, Voice) remember whether they were there last time. The sidebar
  does not grow a moment after it opens.
- What was read on the last open is drawn at once, and fresh answers redraw
  in place, keeping the scroll and the focused control.
- A redraw waits while someone is typing in the section or has a menu open.
  What arrived is used on the next draw.

**It opens where it was left.** The last section is kept in `localStorage`
(`marble-settings:section`). `openSettings(name)` opens a named section, and
`settings` still means Agents.

**Search finds a setting, not just a section.** `SETTINGS_INDEX` lists every
setting with other words for it. A result opens its section and marks the
row (`data-key`). Enter takes the first result, and Escape clears the field
before it closes the window.

## Sections

| Section | What is in it | Kept where |
|---|---|---|
| General | Where built-in apps show; Build mode | The Drive's `<body data-builtin>` (through `window.marbleDriveSettings`, from `runtime/shell.js`); `localStorage` |
| Sign-in | Passkeys, with a link to `/gate/passkeys` | `server/passkeys.js` |
| Agents | The agent new chats use; each agent's model, effort and permission mode; what Claude signs in with; keys | `PUT /agent/settings`, the key file |
| Connectors | docs/CONNECTORS.md | |
| Projects | Folders outside the drive a chat can work in | `/agent/projects` |
| Claude accounts | Each Claude login, its folders and limits (only with more than one) | `settings.claudeAccounts` |
| Usage | Limits and their resets, voice minutes, the history charts | read only |
| Chat | How agents show up on the page; the keys | `localStorage`, this browser |
| Voice | Talking to chats and hearing replies; the OpenAI key, checked with OpenAI before it is kept | `settings.voice` |

## Adding a setting

1. Draw it in its section's `draw…()` with `row({ key, label, detail, control })`.
2. Save in the control's change handler with `saveSettings(patch, row)`. It
   says "Saved" or the error in the row.
3. Add a line to `SETTINGS_INDEX` so search finds it.
4. Fire `marble:agent-settings-saved` if another page shows it. `saveSettings`
   already does.

The label names the thing in two to four words. The line under it says what
it does or what happens next, never the label again.

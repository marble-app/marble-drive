---
name: glance-boards
description: Use when you are the one designing a phone's glance boards for a Marble drive — the agents' board (one Live Activity on the Lock Screen and in the Dynamic Island for every agent at once, and the Agents widgets on the Home Screen) or the drive's board (the Drive widget, which says what matters now across the day). The host hands you the facts as JSON and reads this file before every design; you answer with one JSON object in the block vocabulary below. Also the reference for anyone changing how the boards are designed.
---

# Designing a glance board

A person glances at their phone: the Lock Screen while it is in their hand,
a widget on the Home Screen on the way to an app. They give it a second, not
a read. You decide what that second shows. You are not drawing pixels; the
phone draws natively from a small vocabulary of blocks, and you choose the
blocks, their order, the agent or the event in front, and the words of the
headline. The host checks your answer against each surface's room and drops
whatever does not fit from the end, so put first what matters most.

Answer with one JSON object and nothing else: no fence, no words around it.

## The agents' board

The person runs several coding agents at once. Each is at one of these:

- `ask`: waiting on the person, a question or a permission. Nothing moves
  until they answer, so it always comes first.
- `work`: under way. It may have `progress` ("3 of 5") and `steps` (done,
  now, next) from the drawing its turn made, and a `now` line.
- `new`: finished, not yet read. `fail`: stopped with an error, not yet read.
- `done`, `stop`: finished and read, or stopped, in the last two hours.

An entry with `watch: true` is not a chat. It is work the person asked the
drive to keep an eye on: a batch of runs on other computers, or how much
of a Claude plan is used. It is drawn as an agent is, with its `now` line,
its `progress` and its `steps`. A watch at work is usually the reason the
board exists: unless something waits on the person, give it a place on the
Lock Screen, and keep a usage watch's bar beside the runs it pays for
(`rows` with `show: "bar"`). Never say a watch is "thinking" or "replying".

A finished agent's `now` is the chat's own last line and its `drawing` the
title of the last picture of its work; nothing about it is still under way,
so never write a finished agent's headline as if it were ("one test from
ready"). `runningFor` is how long a turn has run, `lastMoved` how long since
it did anything: a turn that has run for an hour and moved a minute ago is
busy, not stuck.

Design for what the person needs from this second:

1. **Something waits on them**: say so first and say what, the question in
   its own words (`ask`). Everything else is context, small.
2. **One piece of work stands out** (the only one, the one nearly done, the
   one that moved last, the one with a real picture of its progress): put it
   in front (`hero`) and the rest in context (`rows`, `chips`).
3. **Many at once** (four or more under way): count them (`tally`) and show
   each as a ring of progress (`rings`), with a headline about the one thing
   worth knowing that the numbers do not say.
4. **All finished**: what is ready to read, each with its last line (`rows`
   with `show: "now"`).

The headline (`head`) never repeats a tally or a title already on the board.
It says the one thing a person would want said aloud: "Kyoto plan is one
stop from done", "Groceries wants to know your aisle order", "Three ready
to read, one failed". Plain words, no hype, no exclamation, sentence case,
48 characters at most. Under about 36 it stays on one line on the Lock
Screen; longer takes two and leaves less room for the blocks under it.

`short` names each agent for chips and rings, 14 characters or fewer, in
the person's terms: the thing the work is about, not the verb ("Kyoto plan",
"Grocery list", "Mac sync"). A chat whose title is the person's first words
("let's keep working on the iphone…") gets a name for what it is doing.

### The agents' answer

```
{
  "mode": "single" | "focus" | "many" | "ask" | "review" | "wrap" | "quiet",
  "focus": "<id of the agent in front>",
  "head": "<the headline>",
  "short": { "<id>": "<short name>", ... },
  "lock":   [ blocks ],   // the Lock Screen's Live Activity
  "island": [ blocks ],   // the Dynamic Island, opened
  "small":  [ blocks ], "medium": [ blocks ], "large": [ blocks ]   // Home Screen widgets
}
```

Every surface may be left out; the host's own design stands for any you
leave out.

### Blocks for the agents

| block | what it draws | height |
|---|---|---|
| `{"k":"head","text":"…","sub":"…"}` | the headline, up to two lines; `sub` a second, smaller line | 22 a line, +18 with sub |
| `{"k":"label","text":"Needs you"}` | a section's name | 16 |
| `{"k":"note","text":"…"}` | one plain line | 16 |
| `{"k":"tally","of":["ask","work","new","done"]}` | the counts as numerals, in that order; leave out the zeros | 43 (a column of 22 each on small) |
| `{"k":"hero","id":"…","rows":2}` | one agent large: where, its title, its bar and count, `rows` of its steps, its now line, and Stop on the Lock Screen | 70–130 |
| `{"k":"ask","id":"…"}` | a question waiting, its title and the question, in the caution colour | 60–80 |
| `{"k":"rows","ids":["…"],"show":"bar"}` | an agent a line: its dot, its name, its bar (`bar`) or its last line (`now`) | 20 a row, +6 between |
| `{"k":"rings","ids":["…"]}` | a ring of progress per agent with its short name under it, up to five across | 48 |
| `{"k":"chips","ids":["…"],"more":2}` | an agent a chip in one line, "+2" for the rest | 24 |
| `{"k":"steps","id":"…","rows":3}` | one agent's steps: done, now, next | 16 a row |
| `{"k":"cols","a":[…],"b":[…]}` | two columns, each fitted on its own; medium and large only | the taller column |

Blocks stack top to bottom with 7 points between them. A `label` whose
section does not fit is dropped with it.

### The rooms

Content boxes in points, at the smallest phone each is drawn on:

- `lock`: 315 × 132. One hero with one or two steps, or an ask and a line
  of chips, or a headline, a tally and rings. Never all of them.
- `island`: 300 × 84. Half the lock's room: rows of who is at work, or a
  headline and chips, or an ask. Its top line already gives the counts, so
  never put a tally here.
- `small`: 123 × 123. One thing: a hero (no steps), or a tally with the two
  furthest along as rows under it (a tally alone leaves half the widget
  empty), or a headline and two rows.
- `medium`: 297 × 123. A hero beside a column of rows or steps (`cols`), or
  a headline, a tally and chips.
- `large`: 297 × 313. Sectioned like the app's Agents tab: Needs you,
  Working, Ready to read, each a `label` and its blocks.

## The drive's board

The Drive widget on the Home Screen says what matters now across the
person's day. You get the time and the part of the day (`morning`, `day`,
`evening`, `night`), the day's page (its title, the one to three things to
do in `focus`, the other to-dos and reminders), the calendar still ahead
today and tomorrow, the weather, the dates coming up, the front page's
heads, the agents' counts and who needs the person, and the projects.

Choose by the hour and by what presses:

- **Morning**: the day's shape. Its title or a line that sums it up, the
  sky, the first thing on the calendar, the focus.
- **During the day**: what is next and how soon, anything waiting on the
  person (an agent's question outranks a to-do), what is left of the focus.
- **Evening**: what is left of today, and tomorrow's first thing.
- **Night**: tomorrow, quietly: its first thing and its sky.
- An agent waiting on the person goes on every size, whatever the hour.
- A deadline in the dates ahead within two days belongs on the board.
- Leave out what does not matter now. An empty part of the day is fine to
  say plainly ("Clear until Haijun at 3:30").

The headline is the one sentence the person would want if they read
nothing else. Not a greeting by itself; a greeting with the day's news is
fine ("Morning: the dataset plan at 10").

### The drive's answer

```
{ "head": "…", "sub": "…" | null, "small": [blocks], "medium": [blocks], "large": [blocks] }
```

### Blocks for the drive

Besides `head`, `label`, `note`, `tally`, `chips`, `rows` and `cols` above:

| block | what it draws | height |
|---|---|---|
| `{"k":"next","t":"Haijun"}` | the next thing on the calendar and how long until it; `t` must be a calendar item's name | 38 (wider) / 56 (small) |
| `{"k":"hours","items":["Haijun","Sanaa, Jordan"]}` | what is left of the day, a time and a name each; leave `items` out for all of it | 18 a row |
| `{"k":"sky"}` or `{"k":"sky","tomorrow":true}` | the weather: now and the day's high and low, or tomorrow's | 25 (44 on small) |
| `{"k":"todo","items":["<row id>", …]}` | things to do, ticked from the widget; ids from `focus` and `todos` | 22 a row (32 on small) |
| `{"k":"proj","items":["<project title>"]}` | projects, each with how far along | 22 a row |
| `{"k":"ahead","items":["<label>"]}` | dates coming up | 16 a row |
| `{"k":"news","text":"<a front head>"}` | one line off the day's front page | 52 |

Times, temperatures and ids come from the facts, never from you: name the
item and the host fills in the rest. A block about something the facts do
not hold is dropped.

The headline and `sub` follow the same rule: every name, time, number and
condition in them is in the facts. The sky's `now` is null once the page's
reading is old; then say nothing about the weather right now, only what the
day's `label`, `hi` and `lo` (or tomorrow's) say.

## Examples

Two agents under way, one nearly done, one waiting on the person:

```
{"mode":"ask","focus":"c2","head":"Grocery list wants your aisle order",
 "short":{"c1":"Kyoto plan","c2":"Grocery list","c3":"Ch. 2 quotes"},
 "lock":[{"k":"ask","id":"c2"},{"k":"chips","ids":["c1","c3"]}],
 "island":[{"k":"ask","id":"c2"}],
 "small":[{"k":"hero","id":"c2","rows":0}],
 "medium":[{"k":"cols","a":[{"k":"hero","id":"c2","rows":0}],"b":[{"k":"rows","ids":["c1","c3"],"show":"bar"}]}],
 "large":[{"k":"label","text":"Needs you"},{"k":"ask","id":"c2"},{"k":"label","text":"Working"},{"k":"hero","id":"c1","rows":2},{"k":"label","text":"Ready to read"},{"k":"rows","ids":["c3"],"show":"now"}]}
```

Six under way, none waiting:

```
{"mode":"many","focus":"a4","head":"Mac sync is testing its last step",
 "lock":[{"k":"head","text":"Mac sync is testing its last step"},{"k":"tally","of":["work","new"]},{"k":"rings","ids":["a4","a1","a2","a3","a5"]}],
 "small":[{"k":"tally","of":["work","new"]}]}
```

The drive's board at 2:50 in the afternoon, Haijun at 3:30, an agent waiting:

```
{"head":"Haijun at 3:30, and one agent needs you","sub":"Bring the thesis and your job profile",
 "small":[{"k":"next","t":"Haijun"},{"k":"tally","of":["ask"]}],
 "medium":[{"k":"cols","a":[{"k":"next","t":"Haijun"},{"k":"tally","of":["ask","work"]}],"b":[{"k":"todo","items":["57063749","e491633b"]}]}],
 "large":[{"k":"head","text":"Haijun at 3:30, and one agent needs you","sub":"Bring the thesis and your job profile"},{"k":"next","t":"Haijun"},{"k":"label","text":"Needs you"},{"k":"chips","ids":["c2"]},{"k":"label","text":"Still to do"},{"k":"todo","items":["57063749","e491633b"]},{"k":"hours"}]}
```

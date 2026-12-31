# Working together in one document

Several people, their devices and their agents can work in one page at once. The
rules and the drawing are Marble's
([Working together](https://github.com/marble-app/marble/blob/main/docs/COLLABORATION.md)
explains them with pictures). This is what the drive adds: who somebody is, what a
share link may do, and where things are kept.

## Who somebody is

Everyone signed in to the drive is one person. Your phone and your computer are both
you: they say nothing about each other, they share a version of your own, and what one
of them does is `mine` on the other. A page is told so with `<meta name="marble-me">`.

Somebody with a share link is told apart by the name their browser keeps for itself,
which never leaves the host. The host decides who is asking (`whoIs` in
`server/together.js`), so a link cannot say it is the owner. An agent is the
conversation it works in.

## What happens to a change

- Words typed in one line by two people are joined.
- Two answers to one thing are both kept. The first stays, the other is written on the
  element (`data-marble-both`), and the page offers it there. An agent's change is kept
  the same way, so it no longer makes a `<marble-alt>`. Ones made before keep their bar.
- A page that cannot show two answers says so by not sending `both=1`, and gets the rules
  it had.
- Typing is sent every 140 ms in a document up to 1 MB and every 300 ms up to 4 MB. In a
  bigger one it goes when you pause. The Drive's own list hears of it every two seconds.

## A version of your own, and a part you hold

"Keep my changes to myself" makes a copy that is asked for as `<name>~<id>`. It takes in
what everybody else does, and is no document of the drive: it is in no list, no search and
no link. A part somebody holds stays as it is. What a visitor, an agent or a program
writing the file changes there is put in a version that is offered to whoever holds it.

| What | Where, in `.marble/` |
|---|---|
| Who holds what, and whose versions there are | `<doc>.together.json` |
| A version | `drafts/<doc>~<id>.mrbl`, and its log `<doc>~<id>.batches.jsonl` |

They are kept over a restart and go along when the document is moved. A part is let go of
soon after the last page of whoever holds it closes.

## Routes

- `GET /together?app=<doc>` says who holds what and which versions you may see. With
  `draft=<id>` it says what is in one.
- `POST /together?app=<doc>` with `{ do }`: `hold`, `let go`, `keep mine`, `offer`,
  `withdraw`, `share`, `take`, `leave`, `drop`.
- `GET /changes?app=<doc>` is the list of what has changed. With `take=<versions>` it is
  the ops that take those back.

## What a share link may do

| | Read only | Read & write | Read, write & modify | Add only |
|---|---|---|---|---|
| See others' changes as they are made | yes | yes | yes | no |
| Keep a version of their own | no | yes | yes | no |
| See somebody else's version | no | no | no | no |
| Hold a part | no | no | no | no |
| See the list of changes | no | no | no | no |

What they change in a version of their own is judged by their link's level as anything
else is.

## In a page

`runtime/people.js` brings Marble's layer in (292 KB) once there is company. A page nobody
else has open never loads it. The page's menu has "Who is here" (⌥P) and "What has
changed" (⌥H). Agents' work is still drawn by the drive, and the layer leaves it alone.

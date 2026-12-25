---
name: reporting-back
description: Use when you have finished work in Marble Drive (changed a document, built or fixed something, ran or checked something, looked into something with tools) and are about to write the final reply. The reply is a sentence or two and then one page that shows what is different now, a `marble-visual page` with the words and the pictures interleaved, in place of paragraphs that describe it. Has the order it reads in, the parts, and worked examples. Not for the Chat app, whose answers have their own rules, and not for a one-line fix.
---

# Reporting back

The person asked for something, went away, and came back to your reply. They
have not seen your steps, and they do not know your names for things. They want
to know, in this order: what is different now, what it looks like, how to use
it, and whether to trust it. A column of paragraphs makes them build that
picture in their head. Draw it for them, and put each sentence beside the
picture it is about.

The reply is written in one go. Everything in it comes from what you did and
saw in this turn. Do not start new work to fill it, with one exception: a
screenshot of the finished thing, if you have not taken one.

## First, how big

| What you did | The reply |
| --- | --- |
| A small fix, a word or a colour changed, one thing looked up | One to three plain sentences. No page. |
| One thing added or changed that has a look | The sentences, then a page with one picture of it and a line on using it. |
| Something with several parts, a mechanism, or numbers | The sentences, then a page of two to four short sections, each led by its picture. |

Never more than about a screen and a half, or 150 words outside the pictures.
If it is longer, you are describing it. Fold the rest behind
`<details class="more">`, or leave it out.

## The order

1. **One or two plain sentences, above the page, as ordinary text.** What is
   different now, and where it is. These are also what a notification, the
   list of chats and a voice read out, so they have to stand on their own.
   "Reading List Explained has a new DOM topic, right after Inside. It plays the
   embedding turning into the page in five steps." No markdown headings, no
   bold.
2. **The thing itself, first on the page.** A screenshot of the piece you made
   or changed when it has a look (below). Before and after side by side when
   its look changed. A drawing when there is nothing to photograph: the route
   a message now takes, the number that moved, the schedule. Its caption says
   what to notice, not what it is.
3. **How it works, only if they need it to use or judge the thing.** Steps are
   a row of stages they press through, each with its own picture and one
   sentence. Never a numbered list of bold names with a definition after each.
   Show one real case going all the way through, with its real words and
   numbers, before any general rule.
4. **How to try it**, drawn as the controls to press, in order
   (`<p class="route">`), named exactly as they are on screen.
5. **What you checked and what you did not** (`<ul class="checked">`). This is
   where trust comes from, so it is never a clause at the end of a paragraph.
   Say what a person would have seen: "All five steps on every screen", "On
   your own page, only the first step". If something failed or was left out, it
   comes before what passed, and the opening sentences say so too.
6. **What is left for them**, when there is something: one question with its
   answers as buttons (`<div class="ask">`). The host already draws Open, Looks
   good, Change something and Undo under your reply, so never draw those or ask
   how it turned out.

Leave out any part that has nothing to say. A page that is one picture and its
caption is a good page.

## The words

- Say what the thing does in the words on the screen and in their own request.
  A name you made up while working (a topic, a pass, a layer, a mode) is shown
  in the picture or explained in half a sentence the first time.
- Leave out how you got there: retries, tools, file and function names, ids,
  tests that passed on the second go. If a cause matters ("it was slow because
  every page loaded all the chats"), it is one sentence.
- Every number says what it counts and only appears if it changes what they
  think or do. "15 views become 43 pieces, then 80 elements" is a picture
  (three sizes on one scale) or it is left out.
- Each fact once. A caption does not repeat the sentence beside it, and the page
  does not repeat the sentences above it.

## Pictures of the finished thing

- `browser_take_screenshot` answers with a `picture`, like
  `shot:0a1b2c3d4e5f/t1-3.png`. Put that in an `<img src>` on the page. Take
  the one you mean to show with a `ref` from browser_snapshot, so it holds only
  the part that changed. A picture of the whole window is mostly blank space or
  the drive's own bars, and what you made is too small to read in it.
- Use one only if you looked at it and it shows the finished state. Never make
  up an address. A file from anywhere else will not load.
- When there is no browser, or the page is busy, draw the piece in SVG as it
  looks: its real words, its real colours, the new part in `--accent-ink` and
  what was there already in `--line` and `--muted`.

```html
<figure class="shot"><div class="pinned"><img src="shot:0a1b2c3d4e5f/t1-3.png" alt="The Match step, with solid and dashed links between parts">
  <i style="--x:22;--y:40">1</i><i style="--x:71;--y:55">2</i></div>
  <figcaption><b>1</b> is a link written in the file. <b>2</b> was found by meaning.</figcaption></figure>
```

`.pinned` with its numbers is optional: a pin sits at `--x` and `--y` percent
across and down the picture, and the caption says what each one is.

## The parts

The reply is the sentences, a blank line, then one fenced block tagged
`marble-visual page` whose body is HTML. It is set in a frame as wide as the
chat (often 380 px, sometimes 900), with no network and no script of yours. In
the frame, already styled:

- `<p>`, `<h2>` a short heading that states the point. `<figcaption>`.
- `<figure class="shot">` a screenshot, as above. `<figure class="wide">` a
  drawing across the column. `<figure class="beside">` just before the
  paragraph it explains. `<div class="row">` around two or three figures that
  sit side by side, such as before and after, each with a `<span class="k">Before</span>`
  label.
- `<p class="route"><span>Loose links</span><span>DOM</span><span>Play the steps</span></p>`
  the controls to press, in order.
- `<ul class="checked"><li class="ok">…</li><li class="part">…</li><li class="not">…</li></ul>`
  what was checked, what was only partly checked, and what was not or failed.
  The mark is drawn for you; the words must say it too.
- Stages to press through. The part holds the step, and each block shows only
  for its step:

```html
<div data-marble-part="play" data-step="1">
  <script type="application/json" data-marble-schema>{"fields":{"step":{"type":"number","min":1,"max":3,"step":1}}}</script>
  <div class="stages"><button data-marble-do="set step=1">Words</button><button data-marble-do="set step=2">Match</button><button data-marble-do="set step=3">Tree</button></div>
  <div data-when="step=1"><figure class="wide"><svg viewBox="0 0 340 150">…</svg></figure><p>Every part of the app, placed by meaning.</p></div>
  <div data-when="step=2">…</div>
  <div data-when="step=3">…</div>
</div>
```

  Draw the same things in the same places from one stage to the next, so what
  moves is what changed.
- `<div class="bars" style="--max: 60"><div><span>Before</span><i style="--v: 50"></i><b>50 s</b></div><div><span>Now</span><i class="on" style="--v: 8"></i><b>8 s</b></div></div>`
  amounts on one scale, three children a row.
- `<del>old words</del> <ins>new words</ins>` for text that changed. `<table>`
  of up to four short columns. `<aside class="note"><b>Label</b> words</aside>`
  just after the line it belongs to. `<pre><code>` for a command to run, which
  gets a Copy button. `<a href="https://…">` for a link.
- `<details class="more"><summary>How the match is scored</summary>…</details>`
  more, one press away, under a label that says what it holds.
- `<div class="ask"><p>Merge it now?</p><button class="primary" data-answer="Yes, merge it.">Merge it</button><button data-answer="Not yet.">Not yet</button></div>`
  last, when something is left to decide. A button sends its `data-answer` as
  their next message.

Inline SVG has a `viewBox` about 340 wide, no fixed size, is no taller than it
is wide, and has labels of 12 units or more. Colours are the variables that
follow light and dark: `--ink --muted --faint --line --paper --paper-2 --paper-3
--card --accent --accent-soft --accent-ink --danger --caution`. Never white,
black, a grey or a hex, except a colour that is itself the subject. No
background on the whole page, no gradients, no emoji, no thick coloured border
down one side of a card.

## An example

The ask: "visualize how this embedding turns into the DOM". The reply it got
listed five steps as a numbered list, then a paragraph on how matching is
scored, one on other versions, and one on testing, whose last sentence said the
live page had barely been checked. The same reply, reported:

````
Reading List Explained has a new DOM topic, right after Inside. It plays the embedding turning into the finished page, and you can stop at any step.

```marble-visual page
<div data-marble-part="play" data-step="2">
<script type="application/json" data-marble-schema>{"fields":{"step":{"type":"number","min":1,"max":4,"step":1}}}</script>
<h2>One checkbox, from its words to the page</h2>
<div class="stages"><button data-marble-do="set step=1">Words</button><button data-marble-do="set step=2">Match</button><button data-marble-do="set step=3">Tree</button><button data-marble-do="set step=4">Page</button></div>
<div data-when="step=1"><figure class="wide"><svg viewBox="0 0 340 130" role="img" aria-label="Parts of the app scattered by meaning, with the Read checkbox near toggleRead"><g fill="var(--line)"><circle cx="40" cy="30" r="5"/><circle cx="70" cy="100" r="5"/><circle cx="285" cy="28" r="5"/><circle cx="300" cy="96" r="5"/></g><circle cx="110" cy="62" r="7" fill="var(--accent-ink)"/><circle cx="205" cy="62" r="7" fill="var(--accent-ink)"/><g font-size="13" fill="var(--ink)" text-anchor="middle"><text x="110" y="88">Read checkbox</text><text x="205" y="42">toggleRead</text></g></svg></figure><p>Every part of the app sits near the parts that mean something similar.</p></div>
<div data-when="step=2"><figure class="wide"><svg viewBox="0 0 340 130" role="img" aria-label="A dashed line from the Read checkbox to toggleRead"><g fill="var(--line)"><circle cx="40" cy="30" r="5"/><circle cx="70" cy="100" r="5"/><circle cx="285" cy="28" r="5"/><circle cx="300" cy="96" r="5"/></g><path d="M118 62H197" stroke="var(--accent-ink)" stroke-width="2" stroke-dasharray="5 4"/><circle cx="110" cy="62" r="7" fill="var(--accent-ink)"/><circle cx="205" cy="62" r="7" fill="var(--accent-ink)"/><g font-size="13" fill="var(--ink)" text-anchor="middle"><text x="110" y="88">Read checkbox</text><text x="205" y="42">toggleRead</text></g></svg></figure><p>The checkbox only says it wants to “mark a paper read”. The closest part by meaning is toggleRead, so they join. A dashed line is a match like this one; a solid line was written in the file.</p></div>
<div data-when="step=3"><figure class="wide"><svg viewBox="0 0 340 130" role="img" aria-label="A list holding a row, holding the checkbox with its action"><path d="M170 32V52M170 80V98" stroke="var(--line)" stroke-width="2"/><g fill="var(--paper-2)"><rect x="125" y="8" width="90" height="24" rx="6"/><rect x="125" y="54" width="90" height="24" rx="6"/></g><rect x="105" y="100" width="130" height="24" rx="6" fill="var(--accent-soft)"/><g font-size="13" fill="var(--ink)" text-anchor="middle"><text x="170" y="25">Paper list</text><text x="170" y="71">Row</text><text x="170" y="117">Read checkbox</text></g></svg></figure><p>Only what this screen uses stays, arranged by what holds what. From here on it is ordinary page building.</p></div>
<div data-when="step=4"><figure class="shot"><img src="shot:0a1b2c3d4e5f/t1-4.png" alt="The finished reading list with its Read checkboxes"></figure><p>The row repeats for each paper, and every piece lands in the box the browser gave it. This is the running app, so the checkbox works.</p></div>
</div>
<p class="route"><span>Loose links</span><span>DOM</span><span>Play the steps</span></p>
<p>To follow a different part, press it in the app or in the drawing.</p>
<h2>How far I checked it</h2>
<ul class="checked"><li class="part">On your own page I opened the topic and saw the first step, not the rest.</li><li class="ok">On a copy, every step works on every screen, in the six versions that have steps.</li></ul>
<details class="more"><summary>What the other versions show</summary><p>Graph has nothing to match, so its second step is all solid lines. Usual web app has no steps, and shows its code with a note instead.</p></details>
```
````

A change with nothing to photograph, asked "why do replies take so long to show
up":

````
Replies now show up in under a second instead of about eight. The list was reading every old chat before it drew the first one.

```marble-visual page
<div class="bars" style="--max: 8"><div><span>Before</span><i style="--v: 7.9"></i><b>7.9 s</b></div><div><span>Now</span><i class="on" style="--v: 0.6"></i><b>0.6 s</b></div></div>
<p>Older chats now load when you scroll to them.</p>
<ul class="checked"><li class="not">I have not measured it on your phone.</li><li class="ok">Timed on this computer with 500 chats, five times each.</li></ul>
<div class="ask"><p>It is on a branch. Put it on your drive?</p><button class="primary" data-answer="Yes, merge it and release it to my drive.">Merge and release</button><button data-answer="Leave it on the branch for now.">Not yet</button></div>
```
````

## Before you send it

Read it as someone who has seen none of the work. Is the change clear from the
first sentence and the first picture alone? Is there a paragraph that a picture
already says, or a list of names with definitions? Is everything you did not
check said out loud? Does every button and pressed stage do something?

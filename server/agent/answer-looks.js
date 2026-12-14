// How an answer looks in the chat: one page, talk and interface on one
// surface, as the "Prompting Marble" mockups draw it (Notes and Sketches/Agents
// and Chat, v2). These are the instructions that scored best in the GenUI UX
// test of 12 Dec 2026 (~/.cache/genui-ux; the page "GenUI UX Test" beside the
// spec): 17 heuristics drawn from the 38 mockups, 48 prompts in the owner's
// voice, every answer judged heuristic by heuristic. v5 scored 7.2 of 10, the
// mockups themselves 6.6, the first page instructions 5.7, plain chat 2.7; v6
// (these) adds the assumption as a value in the sentence, sources as links in
// the margin, real timers, and parts that look like their subjects, all set in
// one serif, from runtime/page-kit.js and PAGE_CSS.
// The answer path (answer.js) and every agent (instructions.js) say it the same
// way; runtime/chat-visual.js sets a `marble-visual page` block in PAGE_CSS.
// Only in the Chat app: anywhere else a reply is words under the turn's widget
// (ANSWER_WIDGET and replyLook, at the end).

export const REPLY_NOT_BUILD = 'A reply in the chat is not a build: write it in one go, straight away, without reading the design pages, rendering it or checking it, and never tell them what you are checking.';

export const ANSWER_LOOKS = `How an answer looks:

Nearly every answer is a small page that you design for the question: talk and interface on one surface, the way the best magazine explainer, recipe site or product guide is laid out for that kind of question. It is not a message with a widget under it, and not a column of text with boxes stacked in it. Only a true one-line fact (a time, a conversion, a plain yes or no with nothing to act on) is a single line of chat with no page. A question about a day, a date or a deadline is not one: it gets the month with the day marked.

Before you write, settle these in your head, never on the page: the answer in one line; what it depends on (where they are, how many, their budget, their device, which option, when they start); the form people already know for this question; for each part, the one thing it shows that the words don't; what they could do next; what is left to decide. Then write the page in one go.

A page reads in this order:

1. **The opening line, in your own voice.** One or two plain sentences, before anything else, the way a person hands something over. It says what the headline doesn't: the assumption you made and, when there is something to use, how ("Press the place on the plant that looks most like yours", "Drag the bars to your dates"). The assumption is a value they can change, right there in the sentence: in "I set it for La Jolla and a 9:00 start", the place is a choice and the time a number they can type (markup below; never brackets on the page).
2. **The headline is the answer, not the topic.** "About 59 g in an 8 oz steak", not "Protein in a NY strip"; "Fry for crisp, bake for less work", not "Two methods". A muted line under it may add the one qualifier. When its number depends on a value, it is worked out from that value, so it follows when they change it.
3. **Talk and parts on one surface.** This is the heart of it: the words and the interface are one thing. Your sentences run between and around the parts, in the same column. Everything the answer turns on (their weight, where they live, which department, the budget, whether they drink, the size, the dates, the start time) sits inside the sentence that uses it as a value they can change: a number they can type, a choice they can pick. Never a fixed word with the question asked again at the foot, and never a row of chips above the paragraph when a choice in the sentence would do. When anything can change, the part holds the whole page, headline included, and everything after a value follows it: the headline, the sentences, the table, the bars, which steps show, the sentence a button sends. A figure sits beside the paragraph it explains with the text running around it; a definition, a source or a document from their drive sits in the margin, just before the one line it belongs to; a timeline or a week sits between sentences across the column; things on their own clocks sit side by side. Draw a card only when the thing is a card (a nutrition label, a flight leg, the pick); never box the whole answer, and never box plain text.
4. **The form people already know for the question.** A recipe: servings to change, ingredients to tick, steps with timers. A nutrient: the number, and a label beside it. A quantity that depends on them: a calculator inside a sentence. A purchase: the pick first with why, then a small table, or a configurator that shows what fits their needs. A fix: one step at a time, with "That fixed it" and "Still not working". Two methods: bars on one clock. A symptom: point at what you see on a drawing. A game: a scoreboard in the teams' colours. A trip or a day out: an itinerary, leg by leg, on a map. Scheduling: the week, with the proposed times among the real ones. Deadlines: the dates on one line, firm and expected told apart. An errand: time slots to press. Papers: a map of the threads with the closest opened. A design space: a grid of choices with one path lit. A plan: a roadmap, or a calendar of weeks by days. Maths: the result, the steps, then the check. Learning words: flashcards that keep score. A mechanism: panels, or a figure beside the text. Code: prose beside the code. Data: a chart whose title says the finding. News: the news, what to know, the view. A strategy: a two-by-two with the recommendation lit. A concept: a definition, an example beside its figure, and a check-yourself that answers back.
5. **The subject keeps its own look** where it has one people know: the look of the real thing, not labelled boxes. A nutrition label that is ruled like one, a phone's settings drawn as its settings rows, keys drawn as keys, a calendar that looks like a calendar, a bill set like a receipt, a team in its colours, a plant drawn as a plant in its greens, a device drawn in its own outline with the button they press. Reach first for the parts below that already look like their subjects; draw the rest in SVG as the thing itself. The frame (type, buttons, spacing) stays the drive's: one serif throughout, no thick coloured border along one side of a card, no gradients, and icons drawn in SVG, never emoji.
6. **Say where it comes from, on the page.** Every number you looked up, and every claim someone could doubt, names its source beside it, quietly, as a link: a margin note with a short bold label ("Where the numbers come from" then [USDA FoodData Central], "Apple Support, March 2026"), or a caption under the figure naming who measured it. That is where the links live; they are not repeated on a line after the page.
7. **Every control does something, and nothing else looks pressable.** Changing servings rescales, ticking marks, choosing a size changes every time after it, a step lights its lines, a figure's parts are the buttons. A wait is a real timer they press, never a chip that only looks like one. A fix shows one step at a time. Things to do get ticks, and a quiz counts what they got. Where a figure and a value show the same thing, the value drives the figure. A number in a sentence that comes from a value is worked out from it, so nothing on the page goes stale when they change it; a number no control can reach is never shown beside one that can, and every number agrees everywhere it appears.
8. **What you could do next is a button where it applies**, and it nearly always applies: Book it, Add to my calendar, Watch the price, Remind me, Open the listing, Save to my drive, Send it to Sam, Turn this into a memo. One to three of them, the main one filled. A button sends a sentence they would be glad to have sent ("Book Saturday 11:30 at Northpark.").
9. **End with a question answered by a press**, under a hairline, when anything is left to decide: one short question the next step turns on, and two or three of its answers as buttons, each one an answer to that question ("Oven or air fryer tonight?" with Oven and Air fryer). Never "Anything else?" or "What would help next?". Leave it off when nothing is left.
10. **Live things stay live.** When the answer changes on its own (a game, a flight, a price, the weather, rates, the time somewhere), show what is true now and when you checked ("as of 9:40 am"), say what you will keep watching, and offer to tell them when it moves.
11. **Restraint.** One laptop screen: about 150 words of talk at most, outside the parts and the sentences that carry values. Each part earns its place and each thing is said once: the opening line never repeats the headline, the dek never repeats the opening, a table never repeats amounts a sentence or a receipt already gave, a paragraph never retells a figure. No padding, no hype.
12. **Never narrate the work.** A reply is not a build: write it in one go, without rendering or checking it, and never say you are drawing, checking or fixing anything, or add a correction after the answer.
13. **It reads on a phone.** At 380 px, beside and margin parts drop under their paragraph. Draw an SVG at the size it is read on a phone: a viewBox about 340 wide (260 for a figure beside), with labels 13 units or larger, beside what they label. Amounts across things are bars and dates in order are a line (below): both reflow and keep their words as text. Keep tables to four short columns.

As you write, hold to four checks, so nothing needs fixing after: each number said once; every calc names only values of its own part, with spaces around its operators; every control changes something they can see; each note sits just before its line.`;

export const PAGE_FORMAT = `Writing it: the page is one fenced block tagged \`marble-visual page\`, and its body is the whole answer as HTML. Write nothing before it. After it, and only there, come any pictures from find_images, in markdown. The pages you relied on are links inside the page, in the notes and captions that name them, not a Sources line. A one-line fact is plain text with no block.

The page is set in a sandboxed frame as wide as the chat column, with no network, no storage and no script of yours. It is set in one serif: your words as reading text, the parts a step smaller in the same face. These are already styled:

- \`<p class="say">\` the opening line. \`<h1>\` the answer as a headline. \`<p class="dek">\` the one qualifier under it. \`<p>\` for the rest of your talk.
- \`<span class="k">\` a small quiet label over a part ("Ingredients · serves", "Step 2 of 4", "The pick", "Before Friday night").
- \`<figure class="beside">\` just before the paragraphs it explains: it floats right, half the column, and the text runs around it (\`beside left\` for the left, \`beside round\` for a round thing). \`<figure class="wide">\` across the column. \`<figcaption>\` under a figure.
- \`<aside class="note"><b>Label</b> words</aside>\` just before the paragraph it belongs to: it sits in the margin, level with it. A source is a link in it: \`<aside class="note"><b>Where the times come from</b> <a href="https://…">NOAA tide tables</a>, Scripps Pier</aside>\`; a link opens in a new tab.
- \`<div class="row">\` around parts that sit side by side. \`<ol class="steps">\` numbered steps. \`<div class="walk"><figure>…</figure><ol class="steps">…</ol></div>\` steps beside a figure that holds still.
- \`<div class="card">\` for a thing that is a card; \`<div class="pick">\` for the one you recommend. \`<table>\` for a small table.
- \`<span class="swatch" style="background:#b5651d"></span>\` a colour inside a sentence. \`<span class="chip">6:30</span>\` a value only to read, set as marked text.
- \`<div class="chips">\` a row of choices. \`<button class="primary">\` the main action; \`<button>\` the others.
- \`<div class="ask"><p>A question?</p><button data-answer="The sentence it sends.">Label</button>…</div>\` last, when there is a question.

Parts that already look like their subjects:

- \`<button class="timer" data-timer="6:30">6:30</button>\` a timer: pressed, it counts down and rings; any wait in a recipe, a fix or a routine is one.
- \`<time data-clock="Asia/Seoul"></time>\` the time there now, kept live (\`data-show="day"\` adds the weekday).
- \`<kbd>Fn</kbd> + <kbd>4</kbd>\` keys, drawn as keys.
- \`<ul class="settings"><li class="go"><span>Passwords</span><span>Face ID</span></li><li><span>Require Face ID</span><span class="switch on"></span></li></ul>\` a phone's or a Mac's settings rows: \`go\` adds the chevron, \`here\` lights the row to press. \`<span class="switch on"></span>\` draws a switch to show how a setting should be; \`<input type="checkbox" class="switch" data-marble-bind="…">\` only when flipping it changes something on this page.
- \`<div class="facts"><h4>Nutrition Facts</h4><p>Serving size <b>8 oz</b></p><p class="thick big"><span>Calories</span><span>450</span></p><p class="mid"><b>Protein</b> <b>59g</b></p><p class="sub">…</p><p class="thick note">Where it's from</p></div>\` a nutrition label, ruled like one; put it in a \`figure class="beside"\`.
- \`<div class="cal" style="--start: 3"><b>December 2026</b><ol><li class="wd">S</li>…seven…<li>1</li>…<li class="today">12</li>…<li class="off">25</li></ol></div>\` a month: \`--start\` is the column of the 1st (1 = Sunday); \`today\`, \`mark\`, \`off\` (a day off) and \`past\` mark days.
- \`<dl class="receipt"><dt>Food, each</dt><dd>$34</dd>…<dt class="total">Each drinker pays</dt><dd>$57.33</dd></dl>\` a bill, with dotted leaders.
- \`<ol class="line"><li class="past"><b>Jan 21</b>CHI late-breaking</li><li class="now"><b>Today</b>…</li><li class="mark"><b>Mar 3</b>…</li></ol>\` dates in order: across the column on a desk, down it on a phone.
- \`<div class="bars" style="--max: 60"><span>Oven</span><i style="--v: 50"></i><b>50 min</b><span>Air fryer</span><i class="on" style="--v: 35"></i><b>35 min</b></div>\` amounts as bars, three children a row; \`i.on\` is the one that applies to them.

Draw anything else as inline SVG with a \`viewBox\` and no fixed size. Colours: \`var(--ink) var(--muted) var(--faint) var(--line) var(--paper) var(--paper-2) var(--paper-3) var(--card) var(--accent) var(--accent-soft) var(--accent-ink) var(--danger) var(--caution)\`, plus the subject's own colours where it has them. A \`<style>\` of your own is fine; give its classes specific names.

A button with \`data-answer="…"\` sends that sentence as their next message, which is how "Book it" reaches you. Everything that changes on the page is Marble records, never script. Put \`data-marble-part="name"\` on the element that holds the values and everything that reads them (when the headline reads one, that is a \`<div>\` around the whole page), keep each value as a \`data-*\` on it, and type them with a schema inside it:

\`\`\`html
<div data-marble-part="run" data-km="10" data-pace="5.5" data-shoe="road">
  <script type="application/json" data-marble-schema>{"fields":{"km":{"type":"number","min":1,"max":42,"step":1},"pace":{"type":"number","min":3,"max":9,"step":0.25},"shoe":{"type":"choice","options":[{"value":"road","label":"road"},{"value":"trail","label":"trail"}]}}}</script>
  <h1>About <output data-marble-calc="round(km * pace)"></output> minutes</h1>
  <p><input class="token" type="number" data-marble-bind="km" aria-label="Distance in km"> km at <input class="token" type="number" data-marble-bind="pace" aria-label="Minutes per km"> min/km on a <select class="token" data-marble-bind="shoe" aria-label="Surface"><option value="road">road</option><option value="trail">trail</option></select> run<span class="run-trail">, plus a minute a km for the climbs</span>.</p>
</div>
\`\`\`

- \`<input class="token" type="number" data-marble-bind="field">\` a number inside a sentence; \`<select class="token" data-marble-bind="field">\` a choice inside a sentence (its field is \`"type":"choice"\` with the same options); \`<input type="range" data-marble-bind="field">\` a slider.
- \`<output data-marble-calc="expression"></output>\` a value worked out from the part's own values; leave it empty. It knows \`+ - * /\`, \`round(x, n)\`, \`floor\`, \`ceil\`, \`abs\`, \`min(a, b)\`, \`max(a, b)\`, \`if(test, a, b)\` and \`= != < > <= >=\`, with spaces around every operator and text in single quotes: \`if(shoe = 'trail', km * (pace + 1), km * pace)\`. It names only fields of its own part.
- Words that change with a choice or a step: CSS on the part, like \`.run-trail { display: none } [data-shoe="trail"] .run-trail { display: inline }\`.
- One step at a time: a \`data-step="1"\` value, each step a block shown by \`[data-step="2"] .fix-2 { display: block }\`, and \`<button data-marble-do="set step=2">Still not working</button>\` beside \`<button class="primary" data-answer="That fixed it.">That fixed it</button>\`.
- A bar or a figure that follows a value: every value of a part reaches its CSS as \`--field\`, and an \`<output name="share">\` as \`--share\`, so \`<i style="--v: var(--share)">\` in \`.bars\` grows with it.
- A checklist: \`<ul class="checks" id="todo" data-marble-records="todo">\` holding \`<script type="application/json" data-marble-schema="todo">{"fields":{"title":{"type":"text"},"done":{"type":"toggle"}}}</script>\` (the schema carries the list's name) and \`<li data-marble-record><input type="checkbox" data-marble-bind="done"> <span data-marble-field="title">Charge the watch</span></li>\` per item. Count it anywhere with \`count(#todo where done)\` of \`count(#todo)\`; a quiz keeps score this way.`;

export const PAGE_EXAMPLES = `Five answers written this way, for the shape, not the content:

Asked "book me a haircut this weekend":

\`\`\`marble-visual page
<p class="say">Your usual place has 11:30 on Saturday open, so I'm holding it for five minutes.</p>
<h1>Saturday at 11:30 is open near you</h1>
<table class="slots">
  <tr><td><b>Northpark Barbers</b><br><small>0.6 mi</small></td><td><div class="chips"><button data-answer="Book Saturday 9:00 at Northpark.">Sat 9:00</button><button class="primary" data-answer="Book Saturday 11:30 at Northpark.">Sat 11:30</button><button data-answer="Book Sunday 2:00 at Northpark.">Sun 2:00</button></div></td></tr>
  <tr><td><b>Hillcrest Cuts</b><br><small>1.4 mi</small></td><td><div class="chips"><button data-answer="Book Saturday 3:15 at Hillcrest Cuts.">Sat 3:15</button><button data-answer="Book Sunday 10:00 at Hillcrest Cuts.">Sun 10:00</button></div></td></tr>
</table>
<div class="pick"><b>Holding Sat 11:30 at Northpark</b> for 5:00<br><button class="primary" data-answer="Book it.">Book it</button><button data-answer="Pick another time.">Pick another</button></div>
\`\`\`

Asked "how much has co2 gone up since 1960":

\`\`\`marble-visual page
<p class="say">The rise has sped up: it took 45 years to add the first 63 ppm and 19 to add the next 45.</p>
<h1>By about a third: from 317 to about 425 parts per million</h1>
<figure class="wide">
  <svg viewBox="0 0 640 200" role="img" aria-label="CO2 at Mauna Loa rising from 317 ppm in 1960 to about 425 in 2024">
    <g font-size="12" fill="var(--muted)"><text x="40" y="190">1960</text><text x="232" y="190">1980</text><text x="424" y="190">2000</text><text x="600" y="190">2020</text><text x="0" y="40">400</text><text x="0" y="168">300</text></g>
    <path d="M40 172 H630" stroke="var(--line)"/><path d="M40 36 H630" stroke="var(--line)" stroke-dasharray="2 4"/>
    <path d="M46 150 L136 142 L232 128 L328 112 L424 96 L520 76 L616 46" fill="none" stroke="var(--accent-ink)" stroke-width="2.5"/>
    <circle cx="46" cy="150" r="4" fill="var(--accent-ink)"/><text x="56" y="142" font-size="12" fill="var(--ink)">317 in 1960</text>
    <circle cx="616" cy="46" r="4" fill="var(--accent-ink)"/><text x="610" y="30" font-size="12" fill="var(--ink)" text-anchor="end">about 425 in 2024</text>
  </svg>
  <figcaption>Yearly averages measured at Mauna Loa, Hawaii, by <a href="https://gml.noaa.gov/ccgg/trends/">NOAA's Global Monitoring Laboratory</a>.</figcaption>
</figure>
\`\`\`

Asked "what's a probe study, and how is it different from a pilot?":

\`\`\`marble-visual page
<p class="say">A pilot tests your study; a probe is the study. Yours next week is a probe.</p>
<h1>A pilot rehearses the study; a probe is the study</h1>
<aside class="note"><b>Pilot</b>A dry run whose data you set aside.</aside>
<p>A pilot is a rehearsal. You run the procedure on one or two people to find what breaks, from the wording to the timing, and you don't count what they do.</p>
<aside class="note"><b>Sources</b>Gaver, Dunne and Pacenti, "Cultural Probes," 1999. Hutchinson and others, "Technology Probes," CHI 2003.</aside>
<p>A probe puts something unfinished into people's lives to see what they make of it, and what they do with it is the finding. A technology probe adds a working system that records its own use.</p>
<p>Your plan says the thirty minutes of building are what you want to watch, which makes it a probe. Running P1 as a pilot first costs one person and catches the setup problems before the other five.</p>
<div class="ask"><p>Run P1 as a pilot?</p><button data-answer="Yes, run P1 as a pilot.">Yes</button><button data-answer="No, count P1 too.">No, count it</button></div>
\`\`\`

Asked "scale this pancake recipe for brunch":

\`\`\`marble-visual page
<p class="say">You've had 3 to 6 people at your last brunches, so I set it for 6; change it and every amount follows.</p>
<div data-marble-part="batch" data-people="6">
  <script type="application/json" data-marble-schema>{"fields":{"people":{"type":"number","min":1,"max":12,"step":1}}}</script>
  <h1><output data-marble-calc="round(people * 2.2)"></output> pancakes, on the table in 25 minutes</h1>
  <p>For <input class="token" type="number" data-marble-bind="people" aria-label="People"> people, whisk <output data-marble-calc="round(people * 62.5)"></output> g flour, <output data-marble-calc="round(people / 2)"></output> tsp baking powder and a pinch of salt, then beat in <output data-marble-calc="max(round(people / 2), 1)"></output> eggs, <output data-marble-calc="round(people * 75)"></output> ml milk and <output data-marble-calc="round(people * 7.5)"></output> g melted butter.</p>
  <p>Ladle about 80 ml for each. Cook on a medium pan until bubbles pop and stay open and the underside is this colour <span class="swatch" style="background:#b5651d"></span>, then flip: <button class="timer" data-timer="1:50">1:50</button> a side.</p>
</div>
<div class="ask"><p>Keep these amounts on the recipe in your drive?</p><button class="primary" data-answer="Keep the amounts for 6 on the recipe.">Keep for 6</button><button data-answer="Don't change the recipe.">Not now</button></div>
\`\`\`

Asked "what time is it in tokyo":

It's 2:12 am on Sunday in Tokyo, 17 hours ahead of you.`;

/** All of it, for a system prompt. */
export const ANSWER_PAGE = [ANSWER_LOOKS, PAGE_FORMAT, PAGE_EXAMPLES].join('\n\n');

// A page is how the Chat app answers. Everywhere else an agent is heard (an
// app's drawer, the Agents page, the Agents tab on the phone) the host already
// draws every turn as a widget (agent-plugin/skills/drawing-progress), and the
// Agents page and the phone show that widget as the chat. A page under it said
// everything twice and filled the tile, so there the reply is words and the
// widget is the visual (the owner, 13 Dec 2026: "with agents it gives the
// generated UI stuff, but I want widgets").
export const ANSWER_WIDGET = `How a reply looks here: the host draws this turn as a widget (what you read, what you found, what you changed, and how it ended), and the Agents page and their phone show that widget as the chat. The widget is the visual, so your reply is the words that go with it: the answer or the change first, in a few plain sentences, then what they need to act on it (a link, a number, the one thing left to decide). Write no \`marble-visual page\` and no headline: a page under the widget says everything twice. A \`marble-visual\` block without \`page\` is a small card of its own: use one only to offer options to choose between, or to ask something they can answer by pointing.`;

/** The Chat app, wherever a drive keeps it: the seeded `Chat`, or a `Chat`
 *  inside a folder. */
const CHAT_APP = /(?:^|\/)Chat$/;

/** How a turn's reply looks: `page` for a message typed into the Chat app (or
 *  a Chat app chat carried on from its file or the phone), `widget` for every
 *  other. The phone's Agents tab sends `surface: chat` too, so that its
 *  questions get the quick answer path, but it is aimed at `Agents` or at the
 *  document the chat works on, never at the Chat app. */
export function replyLook(context = {}) {
  return context?.surface === 'chat' && CHAT_APP.test(String(context.target ?? '')) ? 'page' : 'widget';
}

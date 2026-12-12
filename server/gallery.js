// The template gallery.
//
// "New sheet" is a clone, and the clone is yours to reshape — which is the part
// Drive cannot offer. That sentence is the whole feature, and it is also why
// there is no upgrade path: a fix to the sheet starter never reaches the sheets
// already made from it. That cost is not an oversight, it is the thesis. Your
// spreadsheet is yours, including its bugs.
//
// A starter is markup in `starters/` plus a list of the affordance parts it
// needs. The parts come out of Marble's `lib/affordances.js` at build time,
// with `lib/affordances.drive.js` able to override by name — so a document leaves
// here carrying its own copy of every behaviour it has, and no starter is a
// dependency on this host.
//
// The markup is `starters/<id>.mrbl`, or a folder `starters/<id>/` whose `.html`
// files are concatenated in name order. The folder exists for one reason: a
// starter that carries a typesetter is not a file anybody can read, and two
// starters that carry the same typesetter must not be two copies of it. So a
// part may say `<!-- include: ../latex/05-metrics.html -->` and get one. This
// is a build convenience and nothing more — what leaves here is a single file
// either way, and the seams are gone from it.
//
// A part may also say `<!-- file: vendor/acmart.cls as Source/acmart.cls -->`,
// which turns a file on disk into a file in the project the starter carries.
// That is for the ones nobody here wrote: a document class, a bibliography
// style. They stay whole files in git so a new release can be dropped in, and
// they arrive in the document as text somebody can read.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { enginePath, readParts } from './engine.js';
import { link as iconLink } from './favicon.js';
import { titleize } from './paths.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

// `shared` opens the closure and `tail` closes it, so neither is optional;
// `grip` draws the handle that `sortable` and `removable` hang gestures on.
//
// Four of the starters shipped without `history`, which meant Mod+Z did nothing
// in a sheet, a board, a canvas or a deck — the carrier was keeping a complete
// inverse for every gesture and no key was bound to reach it. They all ask for
// it now, and for `state`, because a checkable row, a switcher, a disclosure and
// a counter are written once in the library and were being hand-rolled (or gone
// without) in each of them. `canvas` also takes `resizable`: a note you can move
// and cannot resize is half an answer to "where".
const ALWAYS = ['shared', 'tail'];
const NEEDS = { sortable: ['grip'], removable: ['grip'] };

/**
 * The starters. Each is a different answer to "what is a document", which is
 * the point of shipping several rather than one good one — and the first six
 * are small enough to read in a sitting, because the first thing anyone does
 * with a starter is change it. The last two are not, and say why where they
 * stand: they carry a typesetter, and they carry the same one.
 *
 * Three fields exist for the gallery rather than for the build, and each is here
 * rather than in the page because a new starter should arrive with its own:
 *
 *   - `accent`, out of the Drive's own folder palette, so a template and a
 *     folder are coloured from one box of pencils. They were all one grey once,
 *     which made the swatch on a card the only cue that distinguished nothing.
 *     `paper` and `latex` share Walnut, because they are one document with two
 *     projects in it and a card that said otherwise would be lying.
 *   - `hint`, the placeholder in "what do you want to build?".
 *   - `ideas`, three of them, concrete. An empty prompt field teaches nothing
 *     about what a starter can become; three examples teach most of it.
 *
 * The order is by family — write, structure, present, publish — so the grid does
 * the grouping and no heading has to.
 */
export const STARTERS = [
  {
    // What New makes in Build mode (runtime/shell.js): an app with nothing in
    // it yet but the drive's tokens and its name, which the first build fills.
    // Not in the gallery: it is where an app starts, not a kind of document.
    id: 'app',
    title: 'Empty app',
    blurb: 'An empty app. Mark up what you want on it and press Build.',
    parts: ['editable', 'state', 'history'],
    listed: false,
    hint: 'A tracker for my review invitations',
    ideas: [],
  },
  {
    // An app written in DPML (the owner's Design Pattern Markup Language): a
    // task board whose records are the markup, with the open task beside it,
    // two numbers worked out from the tasks, and an add. It declares its DPML
    // version and carries no kit: Marble serves the kit for that version to
    // every document that declares it (server/dpml.js), and puts a copy in
    // when the file is downloaded, since a file opened from a disk has no
    // host to ask. Serving it is what keeps a copy out of every app: the kit
    // is about 430 KB, more than an agent can read of a document whole, and
    // every copy is a version that stops getting fixes.
    //
    // No parts: the kit draws and edits everything, and records an inverse
    // for every gesture. It binds Mod+Z itself, on the document; `history`
    // binds it on the window without asking whether it was taken, so with
    // both one press would undo two steps. `undoBy` says who binds it here.
    // Not in the gallery: a preview runs no script, and the kit is a script.
    id: 'dpml',
    title: 'DPML app',
    blurb: 'A task board written as design patterns. The records are the markup, and the kit Marble serves draws them.',
    parts: [],
    undoBy: 'the DPML kit',
    listed: false,
    hint: 'A tracker for my review invitations',
    ideas: [],
  },
  {
    // Not in the gallery for now. The owner reaches for the Note for nearly
    // everything, and two writing templates side by side made "a doc" mean
    // two things; `doc` asked of create_document makes a note (agent/tools.js).
    // The starter stays buildable so documents already made from it, and the
    // tests that build it, keep working; take `listed` out to bring it back.
    id: 'doc',
    title: 'Document',
    blurb: 'Notes on a page. Select words and the toolbar acts on them; the toolbar is in the file.',
    // No sortable, no removable, no adder: neither a word processor nor a
    // notebook has a drag handle beside every paragraph and a button at the
    // bottom that makes one. Enter and Backspace do that work, bound by the
    // document's own script.
    //
    // `editable` is here for the name in the chrome and the widget's labels —
    // plain text, edited with setText. The paragraphs are not: they carry
    // inline markup, so the document defines its own data-marble-rich and
    // edits them with setInner, which is the whole reason that attribute
    // exists rather than reusing this one.
    parts: ['editable', 'history', 'status'],
    listed: false,
    accent: '#3d6b8a',
    hint: 'A weekly research log, with a heading a week and room for links',
    ideas: [
      'A reading log: a section a paper, with my notes',
      'A meeting note that opens with the decisions',
      'A wiki page with its links down the left',
    ],
  },
  {
    id: 'note',
    title: 'Note',
    blurb: 'Notes, one at a time. The toolbar is the keys drawn out, and the list is a reading of the notes.',
    // Several notes in the one file, with the open one an attribute on <body>.
    // It is the other answer to "what is a document": not a page you compose, a
    // place you put text. No ruler, no faces, no colours — but headings,
    // bulleted, numbered and checked lists at four depths, quotes and rules, a
    // toolbar that runs the same keys, rows you drag to reorder, and tables.
    //
    // Same three parts as `doc`, and for the same reasons: `editable` for the
    // name in the rail, `history` for Mod+Z, `status` for the pill. The lines
    // are not editable — they carry inline markup, so the document defines its
    // own data-marble-rich and files them with setInner.
    parts: ['editable', 'history', 'status'],
    accent: '#7e91a3',
    hint: 'A journal I keep adding to, newest at the top',
    ideas: [
      'A journal, a note a day, newest first',
      'A scratchpad where each note carries a tag',
      'A recipe book, ingredients above the method',
    ],
  },
  {
    id: 'chat',
    title: 'Chat',
    blurb: 'A chatbot, with its conversations down the side. It answers; it leaves the page alone.',
    // The third answer in the writing family, and the one where most of the
    // words are not yours: a thread with Claude, over the same conversations
    // Agents runs, filtered to the ones this file started. Each copy talks
    // only about its own, because the file's own path is the key — two chats
    // made from this starter are two rooms, not two doors into one.
    //
    // `removable` is for the idea chips under the greeting; `editable` for the
    // name in the rail; `history` so Mod+Z brings back a chip or a name. The
    // threads are not the document's: they are drawn from the agent store
    // every time the page opens, and archiving one is the agent's business.
    parts: ['editable', 'removable', 'history', 'status'],
    // Violet, the one colour not in the Drive's folder palette, and chosen for
    // that: it is the colour an agent wears everywhere else in this drive, and
    // this is the template that is nothing but one.
    accent: '#7c5ca3',
    hint: 'A tutor that quizzes me on whatever I paste in',
    ideas: [
      'A study buddy that asks me a question after each answer',
      'A chat with a box above the thread for standing instructions',
      'A chat that pins the answers I star into a notes column',
    ],
  },
  {
    id: 'whiteboard',
    title: 'Whiteboard',
    blurb: 'An endless board for sticky notes, sketches, pictures and documents. Every ask to Claude carries the board, and Claude can leave comments on it.',
    // The chat's sibling, for the ideas that are easier drawn than said: a
    // canvas with no edges, talked about in the drive's own chat, where every
    // ask carries the board — a picture of it and a list of what is on it and
    // where — and comments pinned to its things are threads either side can
    // start. Every drive is seeded with one, called Board.
    //
    // The board binds its own gestures and files its own ops through the
    // carrier; the part it needs is `history`, for Mod+Z. `editable` rides
    // along because the composed closure wants one addressable selector to
    // address, and nothing on the board wears it. What it puts
    // on the board from outside goes into "<name> media" beside the file,
    // through `marble.drive`, so the board is a page of references.
    parts: ['editable', 'history'],
    // Raspberry, the one family nothing else here wears: sticky notes and ink
    // are the whole of this one's look.
    accent: '#b0507a',
    hint: 'A board for planning an app, a section for each screen',
    ideas: [
      'A launch plan: a section a week, notes for each task',
      'A mood board for a redesign, with screenshots and notes',
      'A retro board: went well, went badly, try next',
    ],
  },
  {
    id: 'sheet',
    title: 'Sheet',
    blurb: 'A grid of cells. Rows and columns are markup, so both are yours to change.',
    parts: ['editable', 'sortable', 'removable', 'add', 'state', 'history', 'status'],
    accent: '#2f6f5b',
    hint: 'A budget with a column for the plan and one for what I spent',
    ideas: [
      'A reading list with status and rating columns',
      'A budget that totals every column',
      'A habit tracker: a row a week, a tick a day',
    ],
  },
  {
    id: 'board',
    title: 'Board',
    blurb: 'Columns of cards. A card’s column is where it sits and nothing else.',
    parts: ['editable', 'sortable', 'removable', 'add', 'state', 'history', 'status'],
    accent: '#b45309',
    hint: 'A sprint board with columns for triage, doing and shipped',
    ideas: [
      'A paper board: to read, reading, cited',
      'A sprint board with a count on each column',
      'A trip planner, a column a day',
    ],
  },
  {
    id: 'canvas',
    title: 'Canvas',
    blurb: 'Notes placed anywhere. The position is an inline style on the note.',
    parts: ['editable', 'canvas', 'resizable', 'removable', 'add', 'state', 'history', 'status'],
    accent: '#6f8f7d',
    hint: 'A mood board I can drag pictures and notes around on',
    ideas: [
      'A mind map, with lines drawn between the notes',
      'A mood board with a swatch beside each note',
      'A seating plan I can drag people around',
    ],
  },
  {
    id: 'slides',
    title: 'Slides',
    blurb: 'One section per slide, reordered by dragging, presented as it stands.',
    parts: ['editable', 'sortable', 'removable', 'add', 'state', 'history', 'status'],
    accent: '#c45c3e',
    hint: 'A ten-minute talk, with a title slide and my notes under each one',
    ideas: [
      'A talk with speaker notes under each slide',
      'A lecture deck with a progress bar',
      'A pitch with one big number a slide',
    ],
  },
  {
    id: 'paper',
    title: 'ACM paper',
    blurb: 'A CHI or UIST submission, in two columns, with the folders a paper is written in.',
    // The same document as `latex`, with a project in it instead of a tour:
    // acmart's sigconf, a folder tree, a bibliography in ACM-Reference-Format,
    // and a button in the bar that rewrites the class options for the three
    // setups CHI and UIST ask for: camera-ready, UIST review, CHI review.
    parts: ['editable', 'history', 'status'],
    accent: '#8b5e3c',
    hint: 'A CHI submission with the sections I always write and my bibliography',
    ideas: [
      'A CHI paper with the sections stubbed',
      'A UIST draft in one column, sent in two',
      'A rebuttal, each point quoted above my answer',
    ],
  },
  {
    id: 'latex',
    title: 'LaTeX',
    blurb: 'A LaTeX project that typesets itself. Sources, engine and PDF, with nothing behind them.',
    // The odd one out, and deliberately: the other five are small enough to
    // read in a sitting, and this one carries a typesetter. It is here because
    // it is the strongest answer this format has to "what is a document" — the
    // paper, the thing that made the paper, and the editor you made it in, all
    // addressable, all in one file you can mail to somebody.
    //
    // No sortable and no removable: a file list is derived from the sections
    // and gets its own delete, and the code panes are a `data-marble-code` this
    // document defines itself, because Marble's editable ends a line on Enter
    // and a source file needs Enter to mean a new line.
    parts: ['editable', 'history', 'status'],
    accent: '#8b5e3c',
    hint: 'A problem set where every answer typesets on its own',
    ideas: [
      'A problem set with a macro for the answer boxes',
      'A thesis chapter: a file a section',
      'A one-page CV that typesets itself',
    ],
  },
];

const byId = new Map(STARTERS.map((starter) => [starter.id, starter]));

// The same shape the carrier's newId() makes, so an id written at build time and
// an id written by a gesture are not two kinds of thing.
const newId = () => crypto.randomBytes(5).toString('hex').slice(0, 8);

let cache = null;

async function parts() {
  if (cache) return cache;
  const [base, overrides] = await Promise.all([
    fsp.readFile(enginePath('lib/affordances.js'), 'utf8'),
    fsp.readFile(path.join(REPO, 'lib', 'affordances.drive.js'), 'utf8'),
  ]);

  const merged = new Map();
  for (const part of readParts(base)) merged.set(part.name, part);
  // By name, and in the base file's order: the segments are pieces of one
  // closure, so an override that landed at the end would be a syntax error.
  for (const part of readParts(overrides)) {
    if (!merged.has(part.name)) {
      throw new Error(`lib/affordances.drive.js overrides "${part.name}", which Marble has no part for`);
    }
    merged.set(part.name, { ...part, overridden: true });
  }
  cache = merged;
  return merged;
}

export async function composeScript(wanted) {
  const available = await parts();

  const chosen = new Set(wanted);
  for (const name of ALWAYS) chosen.add(name);
  for (const [name, needs] of Object.entries(NEEDS)) {
    if (chosen.has(name)) for (const need of needs) chosen.add(need);
  }
  for (const name of chosen) {
    if (!available.has(name)) {
      throw new Error(`no affordance "${name}" — there is ${[...available.keys()].join(', ')}`);
    }
  }

  return [...available.values()]
    .filter((part) => chosen.has(part.name))
    .map((part) => part.text.replace(/^\n+|\n+$/g, ''))
    .join('\n\n');
}

// A picture of a starter, which is the starter: the gallery shows the document
// rather than describing it, because eight sentences of prose are eight things to
// read and eight thumbnails are one glance. The page mounts this in the same
// `sandbox=""` iframe the grid tiles use, so nothing in it can run — which is
// what makes both transforms here free rather than lossy:
//
//   - **every `<script>` goes.** It is most of the payload — the latex starter
//     carries a typesetter, and 934 KB becomes 50 KB — and none of it would have
//     run behind an empty sandbox anyway.
//   - **every `<pre>` is capped.** `paper` carries acmart.cls as a file in its
//     project; forty lines of it and four thousand are the same grey rectangle at
//     a fifth of scale.
//
// Built once per id, beside the parts cache and for the same reason: the starters
// do not change while this host runs. Nothing is written — a preview is not a
// document, and asking to see one must not leave one behind.
const PREVIEW_PRE = 1200;
const previews = new Map();

export async function preview(id) {
  if (previews.has(id)) return previews.get(id);
  const source = (await build(id, { name: byId.get(id)?.title ?? id }))
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(
      /(<pre\b[^>]*>)([\s\S]*?)(<\/pre>)/gi,
      (_, open, body, close) => open + body.slice(0, PREVIEW_PRE) + close,
    );
  previews.set(id, source);
  return source;
}

export const list = () =>
  STARTERS.filter((starter) => starter.listed !== false)
    .map(({ id, title, blurb, accent, hint, ideas }) => ({ id, title, blurb, accent, hint, ideas }));

// A fresh regex each time it is asked for. A shared one carries `lastIndex`
// between a `test` and a `matchAll`, and the cost of that is one include
// silently dropped per file — which is a missing <!doctype html>, not an error.
const include = () => /^[ \t]*<!--[ \t]*include:[ \t]*([\w./-]+)[ \t]*-->[ \t]*\n?/gm;
const carry = () => /^[ \t]*<!--[ \t]*file:[ \t]*([\w./-]+)[ \t]+as[ \t]+([\w./ -]+?)[ \t]*-->[ \t]*\n?/gm;

const KINDS = { '.cls': 'cls', '.bst': 'bst', '.tex': 'tex', '.bib': 'bib', '.sty': 'cls' };
const escape = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

/** A file on disk, as a file in the project the starter carries. */
function carried(name, body) {
  const kind = KINDS[path.extname(name).toLowerCase()] || 'tex';
  const key = `f${crypto.createHash('sha256').update(name).digest('hex').slice(0, 6)}`;
  return (
    `        <section class="file" data-marble-id="__ID__" data-key="${key}" data-kind="${kind}">\n` +
    `          <header class="fhead" data-marble-id="__ID__">\n` +
    `            <h3 class="fname" data-marble-id="__ID__" data-marble-editable>${escape(name)}</h3>\n` +
    `            <span class="fmeta" data-marble-transient></span>\n` +
    `          </header>\n` +
    `          <div class="codewrap" data-marble-id="__ID__">\n` +
    `            <div class="codebox" data-marble-id="__ID__">\n` +
    `              <pre class="hl" data-marble-transient aria-hidden="true"></pre>\n` +
    `              <pre class="src" data-marble-id="__ID__" data-marble-code>${escape(body)}</pre>\n` +
    `            </div>\n` +
    `          </div>\n` +
    `        </section>\n\n`
  );
}

/** A part, with its includes pulled in. Depth-limited rather than
 *  cycle-detected: a part that includes itself is a mistake, and "too deep" is
 *  the same complaint said sooner. */
async function expand(text, from, depth = 0) {
  const carrying = [...text.matchAll(carry())];
  if (carrying.length) {
    const bodies = new Map(
      await Promise.all(
        carrying.map(async (match) => [match[1], await read(match[1], from)]),
      ),
    );
    text = text.replace(carry(), (_, file, name) => carried(name.trim(), bodies.get(file)));
  }

  const wanted = [...text.matchAll(include())].map((match) => match[1]);
  if (!wanted.length) return text;
  if (depth > 4) throw new Error(`starter parts include each other more than four deep, at ${from}`);

  const bodies = new Map(
    await Promise.all(
      wanted.map(async (relative) => {
        const file = path.resolve(from, relative);
        const body = await read(relative, from);
        return [relative, await expand(body, path.dirname(file), depth + 1)];
      }),
    ),
  );
  return text.replace(include(), (_, relative) => bodies.get(relative));
}

/** A file a part named, read from inside `starters/` and nowhere else. */
async function read(relative, from) {
  const file = path.resolve(from, relative);
  if (!file.startsWith(path.join(REPO, 'starters') + path.sep)) {
    throw new Error(`a starter part may only name a file under starters/, not ${relative}`);
  }
  return fsp.readFile(file, 'utf8').catch(() => {
    throw new Error(`no file ${relative}, named from ${from}`);
  });
}

/** The markup for a starter: one file, or a folder of parts in name order. */
async function template(id) {
  const dir = path.join(REPO, 'starters', id);
  const folder = await fsp.stat(dir).then((s) => s.isDirectory(), () => false);
  if (!folder) return fsp.readFile(`${dir}.mrbl`, 'utf8');

  const names = (await fsp.readdir(dir)).filter((name) => name.endsWith('.html')).sort();
  if (!names.length) throw new Error(`starters/${id}/ holds no parts`);
  const parts = await Promise.all(
    names.map(async (name) => expand(await fsp.readFile(path.join(dir, name), 'utf8'), dir)),
  );
  return parts.join('');
}

/**
 * A starter, built into a document. `name` is the last segment of the path it
 * is about to be written to — it becomes the title, because a document called
 * "Untitled" is a document nobody names. `mark` is the icon line it is made
 * with: its own, drawn from the drive's space (markFor in server/favicon.js),
 * or the bare marble when nobody passes one.
 */
export async function build(id, { name = id, mark = null } = {}) {
  const starter = byId.get(id);
  if (!starter) throw Object.assign(new Error(`no starter "${id}"`), { status: 404 });

  const [source, script] = await Promise.all([
    template(id),
    composeScript(starter.parts),
  ]);

  return source
    .replaceAll('__TITLE__', titleize(name))
    // The mark, inline. Spliced here rather than written into each starter
    // so there is one drawing rather than six copies of it — and inline rather
    // than a URL because a document that leaves this drive still has a tab.
    .replace('__ICON__', () => mark ?? iconLink('doc'))
    // Each placeholder gets its own id. One pass rather than a global replace is
    // what keeps them distinct — no id may appear twice in a document.
    .replace(/__ID__/g, () => newId())
    .replace('__SCRIPT__', `<script>\n${script}\n</script>`);
}

// What an agent can do to a drive, and nothing else.
//
// Every provider — Claude, Cursor, Codex — reaches these through the same MCP
// bridge, so the rules below are the rules whichever model is running:
//
//   - reads are free, and remembered: each element whose full source an agent
//     was shown is recorded in this conversation's ledger, and the version of
//     the document it read is recorded too (its base);
//   - an edit names that base, and the host rebases it over whatever other
//     writers changed since (server/rebase.js): words merge, an element both
//     changed is kept both ways rather than either being lost, and an
//     op whose target somebody removed is dropped — the answer says which. An
//     edit is only refused when it touches an element the agent never read;
//   - the check, the undo record and the write all happen inside the
//     document's queue (`prepare`/`after`), so nothing lands in between.
//
// The ledger and the bases live in memory. A host restart forgets them, which
// costs an agent one "read it first" per element, and is the honest answer:
// after a restart nobody knows what the agent last saw.

import fsp from 'node:fs/promises';
import path from 'node:path';

import { collectSlices, enginePath, guardOps, idsOfOps, OP, repairOps, validateOps } from '../engine.js';
import { IDS_MAX, MODELS, SHARDS_MAX, SHARDS_MIN, runFanOut } from '../change/fanout.js';
import { anchorsOf, MARKS_MAX, marksOf, mergeMarks, PLACES, SHAPES, STATES } from '../change/marks.js';
import { partsOf, parseStep } from '../change/parts.js';
import { dpmlFindings } from '../dpml.js';
import { markFor } from '../favicon.js';
import { parsePath, splitPath } from '../paths.js';
import { FIND_IMAGES_SCHEMA, findImages } from './images.js';
import { inverseSteps } from './inverse.js';
import { MAX_HOP, MAX_SENDS, MAX_TEXT, WAIT_DEFAULT, WAIT_MAX, WAIT_MIN } from './messages.js';
import { hashesOf, idsIn, indexOf, topLevelIds } from './source.js';

const READ_BUDGET = 24_000;
const REFUSAL_BUDGET = 12_000;
const INNER_LIMIT = 12_000;
const REACH_MAX = 200;

// What a change draws while it runs, in the words and tools of the thing it
// changes (server/change/marks.js). Never filed: it is drawn on every open tab
// of the document and lifts when the change ends.
const MARKS = {
  type: 'object',
  description:
    'How the page shows this change while it runs, in the thing\'s own terms — drawn, never saved. ' +
    'verb and unit name the work on the tag ("Picking", ["station","stations"]); measure replaces the count when it is not parts ' +
    '({now:15, of:24, unit:"px"}); draw anchors marks to parts by id: the tool where the work is now (as "now"), what is still to ' +
    'come in its own form (as "ahead"), what was there before (as "before"). A draw given replaces the last one; [] clears it. ' +
    'Use the marble-drive:drawing-the-change skill to decide what to draw.',
  properties: {
    verb: { type: 'string', maxLength: 32, description: 'What the change is doing, in the thing\'s own words: Picking, Transposing, Redlining.' },
    unit: {
      type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 2,
      description: 'What the count counts, one and many: ["bar","bars"], ["well","wells"].',
    },
    measure: {
      type: 'object',
      description: 'A measure in place of the count of parts: how far along, toward what.',
      properties: { now: { type: 'number' }, of: { type: 'number' }, unit: { type: 'string', maxLength: 12 } },
      required: ['now'],
    },
    draw: {
      type: 'array',
      maxItems: MARKS_MAX,
      items: {
        type: 'object',
        required: ['at'],
        properties: {
          at: { type: 'string', description: 'The data-marble-id of the part the mark stands on.' },
          on: { type: 'string', enum: PLACES, description: 'Over the part (default), or just above, below, before or after it.' },
          as: { type: 'string', enum: STATES, description: 'now: the tool at work (solid ink). ahead: still to come (dashed, faint). before: what was there (a faint ghost; its words struck).' },
          shape: { type: 'string', enum: SHAPES, description: 'ring hugs the part; line runs along the side named by on (over: a vertical line at x); dot sits at x,y; fill washes the part.' },
          x: { type: 'number', minimum: 0, maximum: 100, description: 'Across the part, in percent: where a dot, an over line or words sit.' },
          y: { type: 'number', minimum: 0, maximum: 100, description: 'Down the part, in percent.' },
          text: { type: 'string', maxLength: 48, description: 'A few words or a number set small in the ink: "+24 px", "Dm7", "C3".' },
          svg: { type: 'string', maxLength: 2400, description: 'SVG shapes (path, line, polyline, polygon, rect, circle, ellipse, g) in a 0–100 box stretched over the part; strokes keep their width. class may be ahead, before, fill, solid or thin.' },
          key: { type: 'string', maxLength: 24, description: 'The same key on the next call glides this mark to its new place (a cursor moving on).' },
        },
      },
    },
  },
};

export const TOOL_SCHEMAS = [
  {
    name: 'list_documents',
    description: 'List the Marble documents in the drive, optionally under one folder.',
    inputSchema: { type: 'object', properties: { folder: { type: 'string' } } },
  },
  {
    name: 'read_document',
    description:
      'Read a Marble document. Without ids: the whole document, or an outline of it when it is large. ' +
      'With ids: the full source of those elements. You must have read an element in full before apply_ops can change it.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
    },
  },
  {
    name: 'apply_ops',
    description:
      'Change a document with Marble ops (setText, setInner, setAttr, insert, move, remove) addressed by data-marble-id. ' +
      'At most 24 ops per call. Edits are made on the version you last read: if someone changed the same element since, ' +
      'words are merged, a clash keeps theirs on the page with yours beside it for them to choose (both), and an op on something removed is dropped; ' +
      'the answer lists what merged, was kept both ways or was dropped, with the current source of what merged. ' +
      'Inserted elements get ids minted for you. ' +
      'With no ops, reach, total and marks are drawn ahead of the first edit, and nothing is written. ' +
      'Example op: {"type":"setText","id":"h1","text":"New title"}.',
    inputSchema: {
      type: 'object',
      required: ['path', 'note', 'ops'],
      properties: {
        path: { type: 'string' },
        note: { type: 'string', description: 'One sentence: what this change does.' },
        ops: { type: 'array', items: OP, maxItems: 24 },
        reach: {
          type: 'array',
          items: { type: 'string' },
          maxItems: REACH_MAX,
          description: 'Ids this step will touch, sent with its first batch, so the page can show the whole reach before anything changes.',
        },
        total: {
          type: 'integer',
          minimum: 1,
          description: 'How many parts the whole change will touch, when you know it (e.g. 15 stills). The page counts toward it.',
        },
        marks: MARKS,
      },
    },
  },
  {
    name: 'fan_out',
    description:
      'Change many parts that each need their own judgment (a label per row, an icon per item, a rewrite per paragraph) ' +
      'by running one worker per shard in parallel. Every worker gets the same plan and only its shard\'s elements, ' +
      'returns edits that are checked before they land, and lands as soon as it is done. A shard that fails leaves its ' +
      'parts as they were and says why. Use it for six or more parts; for a few, use apply_ops.',
    inputSchema: {
      type: 'object',
      required: ['path', 'note', 'plan', 'shards'],
      properties: {
        path: { type: 'string' },
        note: { type: 'string', description: 'One sentence: what this change does.' },
        plan: { type: 'string', description: 'What every part should become: the one instruction every worker follows.' },
        shards: {
          type: 'array',
          minItems: SHARDS_MIN,
          maxItems: SHARDS_MAX,
          description: 'The parts, split into groups of ids that do not overlap. A worker may change only its ids and what is inside them.',
          items: {
            type: 'object',
            required: ['ids'],
            properties: {
              ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: IDS_MAX },
              brief: { type: 'string', description: 'What only this shard\'s worker needs to know.' },
            },
          },
        },
        model: { type: 'string', enum: MODELS, description: 'The workers\' model: sonnet unless the change is simple.' },
        marks: MARKS,
      },
    },
  },
  {
    name: 'create_document',
    description:
      'Create a new document from a starter (note, sheet, slides, board, canvas, or dpml: an app written in DPML, ' +
      'a task board with records, a stat and an add, whose kit Marble serves). It becomes editable in this turn. ' +
      'A note is what a person means by a doc, a note or the notes app; from "doc" makes one.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string' }, from: { type: 'string' } },
    },
  },
  {
    name: 'read_guide',
    description: 'Read the guide to building in Marble. Without a section: the list of sections.',
    inputSchema: { type: 'object', properties: { section: { type: 'string' } } },
  },
  {
    name: 'check_document',
    description:
      'Check a document against the format\'s own invariants — the ids and structure Marble needs to address it, ' +
      'affordance markers no script wires, and scripts that change the page without saving it — and, for a ' +
      'document written in DPML, against the DPML validator of the version it declares. ' +
      'Call this after rewriting a document with your own tools. No findings means it is well formed.',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: { path: { type: 'string' } },
    },
  },
  {
    name: 'affordance_script',
    description:
      'The script that makes affordance markers work, composed the way starters are. Name every affordance the ' +
      'document uses (editable, sortable, canvas, resizable, removable, add, toggle, choose, expand, step, note, ' +
      'alternatives, status); history is always included. It is one closure: put it whole in one <script> before ' +
      '</body>, and to add an affordance later, call again with the full list and replace that script.',
    inputSchema: {
      type: 'object',
      required: ['affords'],
      properties: { affords: { type: 'array', items: { type: 'string' } } },
    },
  },
  {
    name: 'build_plan',
    description:
      'Build mode only: say the plan of the build you are running, and keep it current. The page draws it as the build\'s status: ' +
      'each part with a few words, which one you are making now, which have landed. Call it before your first edit, and again ' +
      '(with every part) whenever a part starts or lands. Give `title` when the app is still called Untitled, and `folder` ' +
      'when a folder in the drive is plainly where it belongs.',
    inputSchema: {
      type: 'object',
      required: ['parts'],
      properties: {
        parts: {
          type: 'array',
          maxItems: 24,
          items: {
            type: 'object',
            required: ['title'],
            properties: {
              title: { type: 'string', maxLength: 80, description: 'The part, in a few words: "Invitations list".' },
              detail: { type: 'string', maxLength: 120, description: 'Optional: how, in a few words: "one row per invitation", "reads Dora\'s Days".' },
              state: { type: 'string', enum: ['ahead', 'now', 'done'], description: 'ahead: still to come. now: being made. done: landed.' },
              ids: { type: 'array', items: { type: 'string' }, description: 'Optional: the data-marble-ids of the part on the page, once it is there.' },
            },
          },
        },
        title: { type: 'string', maxLength: 80, description: 'A short name for the app, when it is still Untitled.' },
        folder: { type: 'string', maxLength: 300, description: 'A folder of the drive the app belongs in, as a path.' },
        settled: {
          type: 'array',
          maxItems: 60,
          description: 'The comments on the app this build answers or makes moot, by their id from the brief, each with one plain sentence on how. They are resolved and put away when the build finishes. Name only ones the build really settles.',
          items: {
            type: 'object',
            required: ['id'],
            properties: {
              id: { type: 'string', description: 'The comment\'s id, as the brief gives it.' },
              said: { type: 'string', maxLength: 400, description: 'How it was settled: "The list now shows two weeks."' },
            },
          },
        },
      },
    },
  },
  {
    name: 'list_agents',
    description:
      'List the other agent conversations working in this project: id, title, provider, the document each works on, ' +
      'and its status (idle, queued, running, waiting for a reply, asking the person). Use an id with send_message.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'send_message',
    description:
      'Send a message to another agent conversation in this project. If it is idle, this starts its turn; if it is busy, ' +
      `it reads the message when its current turn ends or when it calls wait_for_reply. At most ${MAX_SENDS} messages per turn; ` +
      `a thread of replies stops after ${MAX_HOP}. Returns the message id and how it was delivered. To answer a message, pass its id as inReplyTo.`,
    inputSchema: {
      type: 'object',
      required: ['to', 'text'],
      properties: {
        to: { type: 'string', description: 'The conversation id, from list_agents or from the message you are answering.' },
        text: { type: 'string', maxLength: MAX_TEXT },
        about: {
          type: 'object',
          required: ['path'],
          properties: { path: { type: 'string' }, ids: { type: 'array', items: { type: 'string' } } },
          description: 'The document, and optionally the elements, this message is about.',
        },
        inReplyTo: { type: 'string', description: 'The id of the message you are answering.' },
      },
    },
  },
  {
    name: 'wait_for_reply',
    description:
      `Wait up to \`seconds\` (default ${WAIT_DEFAULT}, at most ${WAIT_MAX}) for messages from other agents. Returns them as soon as one arrives. ` +
      'A timeout means nothing has arrived yet: call again if you are still waiting, or move on.',
    inputSchema: {
      type: 'object',
      properties: { seconds: { type: 'integer', minimum: WAIT_MIN, maximum: WAIT_MAX } },
    },
  },
  FIND_IMAGES_SCHEMA,
];

// The five small interactions are one part of the library, `state`; an agent
// names them by the attribute it wrote, not by where they are kept.
const STATE_KINDS = new Set(['toggle', 'choose', 'expand', 'step', 'note']);

// What the guide's section on parts leaves to a command line, said for here.
const PARTS_HERE = `In this drive, check_document does what \`marble parts check\` does, and apply_ops puts the script the parts need into the page with the first of them. For a file you write with your own tools, run \`node "${enginePath('bin/marble.js')}" parts runtime <file>\`.`;
const DECLARES = /\sdata-marble-part=(?:"[^"]*\{|'[^']*\{)/;
const ID_IN_TAG = /\sdata-marble-id=["']([^"']+)["']/;

export function createTools({ store, writeOps, createDocument, buildStarter, composeAffordances, guidePath, partsRuntime = null, examine, onLook, messaging = null, building = null, exec, side = null, snapshot = null, pictures = null, log = console }) {
  // conversationId → docPath → Map<id, hash>
  const ledgers = new Map();
  // conversationId → docPath → { read, wrote, start }: the versions this
  // conversation read the document at, last wrote it at with its own file
  // tools (an outside write the watcher took in), and found it at when its
  // turn began.
  const bases = new Map();
  const baseEntry = (conversationId, docPath) => {
    if (!bases.has(conversationId)) bases.set(conversationId, new Map());
    const docs = bases.get(conversationId);
    if (!docs.has(docPath)) docs.set(docPath, {});
    return docs.get(docPath);
  };
  const note = (conversationId, docPath, kind, v) => {
    if (!conversationId || !Number.isInteger(v)) return;
    baseEntry(conversationId, docPath)[kind] = v;
  };
  /** The base of an apply_ops: the version the agent last read. */
  const readBase = (conversationId, docPath) => {
    const entry = bases.get(conversationId)?.get(docPath);
    return entry?.read ?? entry?.start ?? null;
  };
  /** The base of a file-tool write: the newest of what it read, wrote, or
   *  found when its turn began — it has seen at least that much. */
  const fileBase = (conversationId, docPath) => {
    const entry = bases.get(conversationId)?.get(docPath);
    const known = [entry?.read, entry?.wrote, entry?.start].filter(Number.isInteger);
    return known.length ? Math.max(...known) : null;
  };

  /** A document's bytes and the version they are. */
  const snap = async (docPath) => {
    if (snapshot) return snapshot(docPath);
    const source = await store.read(docPath);
    return source === null ? null : { source, v: null };
  };

  const ledgerFor = (conversationId, docPath) => {
    if (!ledgers.has(conversationId)) ledgers.set(conversationId, new Map());
    const docs = ledgers.get(conversationId);
    if (!docs.has(docPath)) docs.set(docPath, new Map());
    return docs.get(docPath);
  };

  /** Everything inside a slice shown whole is now known to this conversation. */
  function remember(ledger, source, slices) {
    const shown = slices.filter((s) => !s.shape).flatMap((s) => idsIn(s.html));
    for (const [id, h] of hashesOf(source, shown)) ledger.set(id, h);
  }

  /** What a turn has done so far, for the page: the parts it has touched,
   *  added and removed, the size of the change and the reach of its step.
   *  A turn that fans out also keeps the groups that failed (`lost`, each
   *  with the ids it has yet to land), how many of those are still failed
   *  (`failed`), and the fan out the page was told of last (`fanout`). */
  const tallyOf = (turn) => {
    turn.v5 ??= { parts: new Set(), added: new Set(), removed: new Set(), total: null, reach: null, failed: 0, lost: [], fanout: null, marks: null };
    return turn.v5;
  };

  // Every count of groups the page is told is numbered, across all turns, so
  // a frame that crossed a newer one on the way is known for older; a new
  // fan out is a new `call`, counted from nothing.
  let fanCalls = 0;
  let groupSeq = 0;
  /** The groups of the fan out the page heard of last, as the page is told
   *  them: done and still failed, of how many. */
  const groupsOf = (v5) => {
    const fan = v5.fanout;
    if (!fan) return undefined;
    const failed = v5.lost.filter((group) => group.call === fan.call && group.left.size).length;
    return { call: fan.call, of: fan.of, done: fan.done, failed, seq: ++groupSeq };
  };
  /** A failed group whose every part has since landed, in any batch of the
   *  turn, is not failed any more. A part lands when an op names it or
   *  something inside it: changes, removes or moves it, or inserts into it.
   *  An op beside it (`beforeId`) or on what holds it is not about it. The
   *  page holds to the same rule (runtime/change-marks.js, `recover`). */
  const settleLost = (v5, ops) => {
    if (!v5.lost.length) return;
    const touched = new Set(ops.map((op) => (op.type === 'insert' ? op.parentId : op.id)).filter(Boolean));
    for (const group of v5.lost) {
      for (const id of group.left) {
        if ([...group.inside.get(id)].some((part) => touched.has(part))) group.left.delete(id);
      }
    }
    v5.failed = v5.lost.filter((group) => group.left.size).length;
  };

  /**
   * One batch of an agent's ops, landed the way every agent write lands —
   * apply_ops, and each shard of a fan out. Inside the document's queue
   * (`prepare`/`after`): repaired and validated against the document as it
   * is, refused whole if an element it edits is not what `known` says the
   * writer saw (`refusal(source, { stale, unread, gone, error })` says how —
   * `gone` are elements it saw that are no longer there), refused if the
   * write itself would refuse it, tallied for the page, and said on it
   * before and after the write; then recorded for undo, one record per
   * batch. Nothing is said or counted for a batch that will not land.
   *
   * `known` is the conversation's ledger when the agent wrote the ops itself,
   * and `learn` is that ledger again, brought up to date after the write: the
   * agent knows what it wrote. A worker's ops are checked against what the
   * worker was shown, and teach the agent nothing; it has not seen them.
   * `signal`: a batch still waiting in the queue when it aborts is refused.
   * `group`: the fan out this batch is one landed group of.
   */
  // A part that declares itself runs on the script of Marble's language, which
  // the file carries. A batch that brings the first such part to a page without
  // it brings the script too, as a paste does (runtime/parts.js), and takes the
  // place of the first Marble's, which cannot run it and whose pages it can.
  async function withPartsRuntime(source, ops) {
    if (!partsRuntime || !ops.some((op) => DECLARES.test(op.html ?? '') || (op.type === 'setAttr' && op.name === 'data-marble-part' && /\{/.test(op.value ?? '')))) return ops;
    const has = /<script\b([^>]*)>\s*\/\/ Marble records runtime (\d+)/i.exec(source);
    if (has && Number(has[2]) >= 2) return ops;
    const text = await partsRuntime();
    const old = has && ID_IN_TAG.exec(has[1])?.[1];
    if (old) return [...ops, { type: 'setInner', id: old, html: text }];
    const body = /<body\b[^>]*>/i.exec(source);
    const parentId = body && ID_IN_TAG.exec(body[0])?.[1];
    if (has || !parentId) return ops;
    return [...ops, { type: 'insert', parentId, beforeId: null, html: `<script data-marble-runtime="records@2" data-marble-id="rt${Date.now().toString(36)}">${text}</script>` }];
  }

  async function writeBatch(turn, docPath, { ops: given, note, step = parseStep(note), known, refusal, learn = null, total, reach, marks = null, signal = null, group = null, base = null }) {
    const client = `agent:${turn.conversationId}`;
    let steps = null;
    let introduced = [];
    // Ops on elements the writer saw that are gone since: not a refusal of
    // the rest, but dropped, and said (`removed`), with what they were.
    let gone = [];

    const options = { client, note, base };
    // `again`: the host is deciding this batch a second time, because the
    // file changed under it (server/app.js applyOps). Counters move once.
    options.prepare = async (source, { again = false } = {}) => {
      if (signal?.aborted) return { refused: { reason: 'stopped', current: [], stopped: true } };
      // One parse of the document for every question this batch asks of
      // it: tags, hashes, parts, reach.
      const doc = indexOf(source);
      // An op aimed at an element the writer saw that somebody has removed
      // since is dropped (the host would drop it too) and said; a `before`
      // sibling that went means the end of the parent instead.
      gone = [];
      const list = Array.isArray(given) ? given : [];
      const live = [];
      list.forEach((op, index) => {
        const missing = [op?.id, op?.parentId].filter((id) => typeof id === 'string' && id && known.has(id) && !doc.has(id));
        if (missing.length) gone.push({ index, op: op?.type ?? null, id: missing[0], reason: 'removed' });
        else if (op?.beforeId && known.has(op.beforeId) && !doc.has(op.beforeId)) live.push({ ...op, beforeId: null });
        else live.push(op);
      });
      if (list.length && !live.length) return { ops: [], html: source };
      let ops;
      try {
        // repairOps only knows a setInner payload's own tag — and so only
        // mints ids into markup it is confident is markup — when it is
        // handed the same slices validateOps checks against.
        const slices = doc.tags();
        ops = repairOps(live, source, { slices }).ops;
        ops = validateOps(ops, source, { slices, innerLimit: INNER_LIMIT });
      } catch (err) {
        return { refused: { reason: err.message, current: [] } };
      }

      // Only an element the writer has read may be changed. Whether it has
      // changed since is the host's to settle, by version (server/rebase.js).
      const unread = [];
      for (const op of ops) {
        if (op.type === 'insert' || !op.id) continue;
        if (!known.has(op.id)) unread.push(op.id);
      }
      if (unread.length) return { refused: refusal(source, { stale: [], unread, gone: [] }) };

      // The write's own check, run here so that a batch it would refuse is
      // refused before anything is counted or said; the write uses its
      // result.
      const written = ops;
      let html;
      try {
        ops = await withPartsRuntime(source, ops);
        html = guardOps(source, ops);
      } catch (err) {
        return { refused: { reason: err.message, current: [] } };
      }
      // A batch that changes nothing lands nothing: nothing to count or say.
      if (html === source) {
        if (group && !again) group.done += 1;
        return { ops, html };
      }

      // Which parts this batch touches, the step it says it is (if its note
      // names one), a running count of distinct parts this turn has
      // touched so far, and the two things an agent only has to say once —
      // `total`, the size of the whole change, and `reach`, the ids a
      // multi-batch step is about to touch — repeated here on every later
      // batch of the same turn so the page never has to remember them on
      // its own.
      const { parts, inserts, removes, moves, kind } = partsOf(source, written, { index: doc });
      const v5 = tallyOf(turn);
      for (const id of parts) v5.parts.add(id);
      for (const entry of inserts) for (const id of entry.ids) v5.added.add(id);
      for (const id of removes) v5.removed.add(id);
      // A whole number of parts, one or more, or nothing: a wrong total is
      // never the one the page counts toward.
      if (Number.isInteger(total) && total >= 1 && v5.total === null) v5.total = total;
      if (Array.isArray(reach)) {
        v5.reach = reach.map(String).filter((id) => doc.has(id)).slice(0, REACH_MAX);
      }
      // What the change draws (v6): anchored to parts of the document, or to
      // parts this batch puts in. Given once, repeated on every later batch.
      if (marks) {
        const fresh = new Set(inserts.flatMap((entry) => entry.ids));
        v5.marks = mergeMarks(v5.marks, marksOf(marks, { has: (id) => doc.has(id) || fresh.has(id) }));
      }
      settleLost(v5, ops);
      if (group) v5.fanout = group;
      const before = groupsOf(v5);
      if (group && !again) group.done += 1;
      const after = groupsOf(v5);

      const presence = {
        phase: 'writing',
        note,
        turn: turn.id,
        parts,
        inserts,
        removes,
        moves,
        kind,
        step,
        count: v5.parts.size,
        total: v5.total,
        reach: v5.reach,
        ...(v5.marks ? { marks: v5.marks } : {}),
      };

      steps = inverseSteps(source, ops, { index: doc });
      introduced = ops.filter((op) => op.type === 'insert').flatMap((op) => idsIn(op.html));
      onLook?.(docPath, idsOfOps(written), client, { ...presence, ...(before ? { groups: before } : {}), stage: 'before' });
      options.presence = { ...presence, ...(after ? { groups: after } : {}), stage: 'after' };
      return { ops, html };
    };
    if (learn) {
      options.after = (_before, next) => {
        const ids = [...learn.keys(), ...introduced];
        const now = hashesOf(next, ids);
        for (const id of ids) {
          if (now.has(id)) learn.set(id, now.get(id));
          else learn.delete(id);
        }
      };
    }

    const result = await writeOps(docPath, [], options);

    if (result.refused) {
      // A stop is the turn ending, not something refused.
      if (!result.refused.stopped) turn.onEvent({ type: 'ops.refused', path: docPath, reason: result.refused.reason });
      return { refused: result.refused };
    }
    if (steps && result.applied) {
      turn.undo.push({ path: docPath, steps });
      turn.onEvent({ type: 'ops.applied', path: docPath, count: result.applied });
    }
    return { applied: result.applied, introduced, v: result.v, settled: settledOf(result, gone) };
  }

  /** What the host made of a batch beyond applying it as sent: words merged
   *  with someone else's, elements kept both ways, ops dropped — each with
   *  the element as it now is, so the agent's next edit starts from it. */
  function settledOf(result, gone = []) {
    const out = {};
    const forks = (result.forks ?? []).map((f) => (typeof f === 'string' ? { id: f } : f));
    const forked = new Set(forks.map((f) => f.id));
    const fixes = result.fixes ?? [];
    let budget = REFUSAL_BUDGET;
    const shown = (fix) => {
      if (!fix?.html || fix.html.length > budget) return undefined;
      budget -= fix.html.length;
      return fix.html;
    };
    if (forks.length) {
      out.forked = forks.map((f) => ({
        id: f.id,
        ...(f.wrapper ? { wrapper: f.wrapper } : {}),
        html: shown(fixes.find((fix) => fix.id === f.id)),
      }));
      out.forkNote = 'Someone else changed these since you read them, so both versions are kept side by side in a <marble-alt> for the person to choose. Leave the choice to them.';
    }
    // Two answers to one thing: the first stays in effect, and the other is
    // kept on the element for the person to choose (`data-marble-both`).
    if (result.sides?.length) {
      out.both = [...new Map(result.sides.map((s) => [`${s.id} ${s.of}`, { id: s.id, of: s.of }])).values()];
      out.bothNote = 'Someone else changed these since you read them. What is on the page now is theirs, and yours is kept beside it for the person to choose (data-marble-both). Leave the choice, and that attribute, to them.';
    }
    if (result.drafted) out.offered = `${result.drafted.by ?? 'Somebody'} is working on that part and has asked for it to be left alone, so this was not put in the page. It is offered to them as a version they can take in. Say so, and do not try again another way.`;
    const merged = fixes.filter((fix) => !forked.has(fix.id));
    if (merged.length) out.merged = merged.map((fix) => ({ id: fix.id, html: shown(fix) }));
    const dropped = [...gone, ...(result.dropped ?? []).map((d) => ({ index: d.index, reason: d.reason, ...(d.id ? { id: d.id } : {}) }))];
    if (dropped.length) out.dropped = dropped;
    if (result.stale) out.stale = 'Your read of this document is too old to merge against, so these edits were applied as if made on the current version. Read it again before editing more.';
    return Object.keys(out).length ? out : undefined;
  }

  /** A step's reach, the size of the change and its marks, said ahead of
   *  its first edit (`apply_ops` with no ops): the page tints the reach and
   *  draws the marks before anything moves. Nothing is written, recorded or
   *  counted as changed. */
  async function markAhead(turn, docPath, input) {
    const source = await store.read(docPath);
    if (source === null) return { error: `no document "${docPath}"` };
    const doc = indexOf(source);
    const v5 = tallyOf(turn);
    if (Number.isInteger(input.total) && input.total >= 1 && v5.total === null) v5.total = input.total;
    if (Array.isArray(input.reach)) v5.reach = input.reach.map(String).filter((id) => doc.has(id)).slice(0, REACH_MAX);
    if (input.marks) v5.marks = mergeMarks(v5.marks, marksOf(input.marks, { has: (id) => doc.has(id) }));
    const note = String(input.note ?? '').trim();
    const ids = [...new Set([...(v5.reach ?? []), ...anchorsOf(v5.marks)])];
    onLook?.(docPath, ids, `agent:${turn.conversationId}`, {
      phase: 'writing',
      stage: 'mark',
      note,
      turn: turn.id,
      step: parseStep(note),
      count: v5.parts.size,
      total: v5.total,
      reach: v5.reach,
      ...(v5.marks ? { marks: v5.marks } : {}),
    });
    return { applied: 0, marked: { reach: v5.reach?.length ?? 0, draw: v5.marks?.draw?.length ?? 0 } };
  }

  const readable = async (input) => {
    const docPath = parsePath(String(input.path ?? ''), { allowRoot: false });
    const shot = await snap(docPath);
    if (!shot || shot.source === null) throw new Error(`no document "${docPath}"`);
    return { docPath, source: shot.source, v: shot.v };
  };

  const handlers = {
    async list_documents(input) {
      const folder = input.folder ? parsePath(String(input.folder)) : '';
      const entries = await store.list({ folder, recursive: true });
      return {
        documents: entries.filter((e) => e.kind === 'doc').map((e) => ({ path: e.path, title: e.title })),
      };
    },

    async read_document(input, turn) {
      const { docPath, source, v } = await readable(input);
      // What it read is the version its next edit is made on.
      if (!turn.quiet) note(turn.conversationId, docPath, 'read', v);
      // A reader that is not a turn (server/connector) has nothing to edit
      // with and no end to clear its look, so it is not remembered or drawn.
      const ledger = turn.quiet ? new Map() : ledgerFor(turn.conversationId, docPath);
      const ids = Array.isArray(input.ids) && input.ids.length ? input.ids.map(String) : null;
      const client = turn?.conversationId ? `agent:${turn.conversationId}` : 'agent';
      const look = turn.quiet ? () => {} : onLook ?? (() => {});

      // Small enough to hand over whole, which is also the one read that makes
      // every element in the document known.
      if (!ids && source.length <= READ_BUDGET) {
        const known = hashesOf(source);
        for (const [id, h] of known) ledger.set(id, h);
        look(docPath, [...known.keys()], client, { phase: 'reading', turn: turn.id });
        return { path: docPath, whole: true, source };
      }

      const slices = collectSlices(source, ids ?? topLevelIds(source), { budget: READ_BUDGET });
      remember(ledger, source, slices);
      look(docPath, slices.map((slice) => slice.id), client, { phase: 'reading', turn: turn.id });
      return {
        path: docPath,
        whole: false,
        slices: slices.map(({ id, tag, html, shape }) => ({ id, tag, html, outline: Boolean(shape) })),
        note: slices.some((s) => s.shape)
          ? 'Elements marked outline were shortened. Read them by id before editing anything inside them.'
          : undefined,
      };
    },

    async apply_ops(input, turn) {
      const docPath = parsePath(String(input.path ?? ''), { allowRoot: false });
      if (!turn.writable.has(docPath)) {
        return { error: `"${docPath}" is not writable in this turn — the target is "${turn.target}"` };
      }
      // No ops: the reach, the size and the marks of what comes next, drawn
      // before anything moves. Nothing is written or recorded.
      if (Array.isArray(input.ops) && input.ops.length === 0 && (input.marks || input.reach || input.total)) {
        return markAhead(turn, docPath, input);
      }
      const ledger = ledgerFor(turn.conversationId, docPath);
      const landed = await writeBatch(turn, docPath, {
        ops: input.ops,
        note: input.note,
        known: ledger,
        learn: ledger,
        base: readBase(turn.conversationId, docPath),
        total: input.total,
        reach: input.reach,
        marks: input.marks,
        refusal: (source, { stale, unread, gone, error }) => {
          // Gone since it was read: what the checks said, as before.
          if (gone.length) return { reason: error, current: [] };
          const blocked = [...new Set([...stale, ...unread])];
          const reason = `read ${unread.map((id) => `"${id}"`).join(', ')} before editing — nothing was applied. Here is the current source.`;
          const shown = collectSlices(source, blocked, { budget: REFUSAL_BUDGET });
          // The refusal is a read of what it shows in full, and only that: an
          // element cut to an outline, or left out for budget, is still unread.
          remember(ledger, source, shown);
          return { reason, current: shown.map(({ id, tag, html, shape }) => ({ id, tag, html, outline: Boolean(shape) })) };
        },
      });
      if (landed.refused) return { refused: true, ...landed.refused };
      return { applied: landed.applied, introduced: landed.introduced, ...(landed.settled ? landed.settled : {}) };
    },

    // Many parts that each need their own judgment (server/change/fanout.js):
    // a worker per shard, and each shard landed through `writeBatch` as its
    // own batch the moment its worker is done — checked against what that
    // worker was shown, said on the page as one part of n, undone with the
    // rest of the turn. A shard that fails is said on the page too, so its
    // parts keep their marks.
    async fan_out(input, turn) {
      const docPath = parsePath(String(input.path ?? ''), { allowRoot: false });
      if (!turn.writable.has(docPath)) {
        return { error: `"${docPath}" is not writable in this turn — the target is "${turn.target}"` };
      }
      const shot = await snap(docPath);
      if (!shot || shot.source === null) return { error: `no document "${docPath}"` };
      const { source } = shot;
      // Every worker is shown the document as it is now: their edits are made
      // on this version.
      const fanBase = Number.isInteger(shot.v) ? shot.v : null;
      const client = `agent:${turn.conversationId}`;
      const note = String(input.note ?? '').trim() || 'Change each part.';
      const step = parseStep(note);
      const shards = Array.isArray(input.shards) ? input.shards : [];
      const all = [...new Set(shards.flatMap((shard) => (Array.isArray(shard?.ids) ? shard.ids.map(String) : [])))];
      // This fan out's groups: how many have landed, of how many. Its failed
      // ones are kept on the turn (`lost`), where a later batch can land them.
      const fan = { call: ++fanCalls, of: shards.length, done: 0 };
      const signal = turn.abort?.signal;
      // What the fan out draws while its workers run (v6): the words of its
      // tag, and marks on the parts as they stand now. Every group's frame
      // carries them.
      if (input.marks) {
        const doc = indexOf(source);
        const v5 = tallyOf(turn);
        v5.marks = mergeMarks(v5.marks, marksOf(input.marks, { has: (id) => doc.has(id) }));
      }

      const result = await runFanOut({
        source,
        docPath,
        plan: input.plan,
        note,
        shards: input.shards,
        model: input.model,
        side,
        exec,
        signal,
        log,
        apply: async (k, ops, { known }) => {
          if (!ops.length) {
            fan.done += 1;
            return { applied: 0 };
          }
          const landed = await writeBatch(turn, docPath, {
            ops,
            note: `${note} · part ${k + 1} of ${shards.length}`,
            step,
            known,
            total: all.length,
            reach: all,
            signal,
            group: fan,
            base: fanBase,
            refusal: (_source, { stale, gone }) => ({
              reason: stale.length || gone.length ? 'changed while it worked' : 'edited a part it was not shown whole',
              current: [],
            }),
          });
          return landed.refused ? { error: landed.refused.reason } : { applied: landed.applied, ...(landed.settled ? { settled: landed.settled } : {}) };
        },
        onFailed: (_k, ids, _error, { inside }) => {
          const v5 = tallyOf(turn);
          v5.fanout = fan;
          v5.lost.push({ call: fan.call, ids, left: new Set(ids), inside });
          v5.failed = v5.lost.filter((group) => group.left.size).length;
          v5.total ??= all.length;
          onLook?.(docPath, ids, client, {
            phase: 'writing',
            note,
            turn: turn.id,
            stage: 'after',
            failed: ids,
            count: v5.parts.size,
            total: v5.total,
            reach: v5.reach ?? all.slice(0, REACH_MAX),
            groups: groupsOf(v5),
            ...(v5.marks ? { marks: v5.marks } : {}),
          });
        },
      });

      if (result.error) return { error: result.error };
      if (result.missing && !result.applied) {
        return { error: 'no agent CLI is connected on this host, so no workers can run: make these edits yourself with apply_ops' };
      }
      return { applied: result.applied, shards: result.shards };
    },

    async create_document(input, turn) {
      const docPath = parsePath(String(input.path ?? ''), { allowRoot: false });
      if (await store.has(docPath)) return { error: `"${docPath}" already exists` };
      // Its own mark, from the drive's space, the same as one made with New.
      // The Document starter is out of the gallery for now (server/gallery.js),
      // so a doc is a note, which is what people mean by either word.
      const asked = String(input.from ?? 'note');
      const from = asked === 'doc' ? 'note' : asked;
      const source = await buildStarter(from, { name: splitPath(docPath).name, mark: await markFor(store, docPath, from) });
      await createDocument(docPath, source, { label: `agent:${turn.conversationId}` });
      turn.writable.add(docPath);
      return { path: docPath };
    },

    async read_guide(input) {
      const guide = await fsp.readFile(guidePath, 'utf8');
      const parts = guide.split(/^## /m).slice(1).map((part) => {
        const newline = part.indexOf('\n');
        return { title: part.slice(0, newline).trim(), text: `## ${part}` };
      });
      // The page that teaches parts is a file beside the guide, which a
      // documents agent has no way to open: it comes with its section.
      const language = parts.find((p) => /language\.md/.test(p.text) && /parts/i.test(p.title));
      const page = language ? await fsp.readFile(path.join(path.dirname(guidePath), 'language.md'), 'utf8').catch(() => null) : null;
      if (page) language.text += `\n${PARTS_HERE}\n\n${page}`;
      if (!input.section) return { sections: parts.map((p) => p.title) };
      const wanted = String(input.section).toLowerCase();
      const found = parts.find((p) => p.title.toLowerCase().includes(wanted));
      return found ? { section: found.title, text: found.text } : { error: `no section matching "${input.section}"` };
    },

    async check_document(input) {
      const { docPath, source } = await readable(input);
      // The same question `app.js` asks of a document arriving from outside,
      // asked on demand — a full agent rewriting a file is a document arriving
      // from outside, it just happens to be one we started.
      const found = examine(`${splitPath(docPath).name}.mrbl`, source) ?? [];
      // A document written in DPML is also read the way its kit reads it, and
      // what DPML's validator says comes back in the same shape, by line
      // (server/dpml.js). Asked only here: a write is never refused for it.
      const dpml = await dpmlFindings(source);
      return { path: docPath, findings: dpml.length ? [...found, ...dpml].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)) : found };
    },

    // A document written from scratch has markers and nothing reading them,
    // because the host ships no affordances. This is the starters' own
    // composition, Drive overrides included, handed over as text: the parts are
    // pieces of one closure, so copying one out of lib/affordances.js by hand is
    // how a document ends up with a syntax error instead of a checkbox.
    async affordance_script(input) {
      if (!composeAffordances) return { error: 'this host cannot compose affordances' };
      const affords = (Array.isArray(input.affords) ? input.affords : []).map(String);
      const parts = [...new Set(['history', ...affords.map((a) => (STATE_KINDS.has(a) ? 'state' : a))])];
      const script = await composeAffordances(parts);
      return {
        affords,
        script: `// Affordances: ${parts.join(', ')} — composed from Marble's lib/affordances.js. One closure: replace it whole.\n${script}`,
      };
    },

    // Messaging lives on the runner, which is created after the tools; the
    // host fills `messaging` in once it exists. Until then, and on a host
    // without agents, these answer plainly.
    async list_agents(_input, turn) {
      if (!messaging?.peers) return { error: 'messaging is not available on this host' };
      return messaging.peers(turn);
    },

    async send_message(input, turn) {
      if (!messaging?.deliver) return { error: 'messaging is not available on this host' };
      return messaging.deliver(turn, {
        to: input.to,
        text: input.text,
        about: input.about ?? null,
        inReplyTo: input.inReplyTo ?? null,
      });
    },

    // Build mode's plan (server/build): bound once the builds exist.
    async build_plan(input, turn) {
      if (!building?.plan) return { error: 'Build mode is not available on this host' };
      return building.plan(turn, input);
    },

    async wait_for_reply(input, turn) {
      if (!messaging?.wait) return { error: 'messaging is not available on this host' };
      return messaging.wait(turn, input.seconds);
    },
    async find_images(input) {
      const found = await findImages(input);
      // Only what this tool found is a picture the chat will load (pictures.js).
      await pictures?.remember(found);
      if (!found.length) return { images: [], note: 'No pictures found. Try other words, or pages from a web search.' };
      return { images: found.map(({ image, title, page, width, height }) => ({ image, title, page, ...(width ? { width, height } : {}) })) };
    },
  };

  async function call(name, input, turn) {
    const handler = Object.hasOwn(handlers, name) ? handlers[name] : null;
    if (!handler) return { error: `no tool "${name}"` };
    try {
      return await handler(input ?? {}, turn);
    } catch (err) {
      return { error: err.message };
    }
  }

  return {
    schemas: TOOL_SCHEMAS,
    call,
    forget: (conversationId) => {
      ledgers.delete(conversationId);
      bases.delete(conversationId);
    },
    /** A turn began on this document at this version. */
    noteStart: (conversationId, docPath, v) => note(conversationId, docPath, 'start', v),
    /** This conversation's own file write landed as this version. */
    noteWrote: (conversationId, docPath, v) => note(conversationId, docPath, 'wrote', v),
    /** The base of this conversation's file-tool write (server/app.js, absorb). */
    fileBase,
    readBase,
  };
}

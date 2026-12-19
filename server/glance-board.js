// The agents' board: every agent at work, waiting on the person, or just
// finished, composed into one picture for a phone's Lock Screen, its Dynamic
// Island and its Home Screen widgets.
//
// A phone's widgets and Live Activities cannot run HTML: they are drawn
// natively by a process that gets a few kilobytes of data. So the board is
// data in a small vocabulary of blocks (a headline, a tally, one agent drawn
// large, a question waiting, rows, progress rings, chips, the steps of one
// agent's work), and the app draws each block natively
// (ios/Marble/Glance/Board*.swift). Which blocks, in what order, for which
// agents, is the design: who to put in front, whether to count or to list,
// what to say in the headline. The rules here make a sound board at once and
// for free; a small model (the glance-boards skill) designs one with
// judgement when the shape of the work changes, and the rules check what it
// answers against each surface's room before it is used.
//
// A block names agents by id and never copies their state, so a board the
// model designed a minute ago still shows each agent's newest progress: the
// structure is the model's, the numbers are live.
//
//   Board {
//     v: 1, kind: 'agents', at: unix s, by: 'rules' | 'model',
//     mode: 'quiet' | 'single' | 'focus' | 'many' | 'ask' | 'review' | 'wrap',
//     focus: id | null, head: string | null,
//     n: { ask, work, new, fail, done },          // across every agent listed
//     agents: [Agent],                            // most pressing first
//     lock: [Block], island: [Block], small: [Block], medium: [Block], large: [Block],
//   }
//   Agent { id, t, s, p?, ph: 'ask'|'work'|'new'|'fail'|'done'|'stop', now?, q?, st?, up?, turn?, g?, w? }   (w: a watch, glance-watch.js)
//
// Blocks (`k` is the kind; every other key is optional unless named):
//   head   { text, sub }           a line that says how the work stands
//   label  { text }                a section's name, as the Agents tab has them
//   note   { text }                one plain line
//   tally  { of: ['ask','work','new','done'] }  the counts, as numerals
//   hero   { id, rows }            one agent large: where, what, how far, its rows
//   ask    { id }                  a question waiting, in the caution colour
//   rows   { ids, show: 'bar'|'now' }  an agent a line, with its bar or its line
//   rings  { ids }                 a ring of progress per agent, labelled
//   chips  { ids, more }           an agent a chip, in one line
//   steps  { id, rows }            one agent's rows: done, now, next
//   cols   { a: [Block], b: [Block] }  two columns (medium and large only)
//
// The surfaces' rooms are content boxes in points, after the card's own
// padding, at the smallest phone a surface is drawn on (SURFACES). The
// heights a block takes are estimated here from the type the app draws it
// in (HEIGHTS); the app checks again with the real type and drops trailing
// blocks rather than clip, and its tests measure the rules' boards so these
// estimates stay honest (ios/MarbleTests/BoardTests.swift).

export const BOARD_VERSION = 1;

/** Content boxes, in points, at the smallest size each is drawn. */
export const SURFACES = {
  // The Lock Screen's Live Activity: at most 160 tall, 14 padding around.
  lock: { w: 315, h: 132 },
  // The Dynamic Island opened: the bottom region under the title.
  island: { w: 300, h: 84 },
  // Home Screen widgets on a 375-point phone, after the widget's margins.
  small: { w: 123, h: 123 },
  medium: { w: 297, h: 123 },
  large: { w: 297, h: 313 },
};

const GAP = { lock: 7, island: 6, small: 6, medium: 7, large: 9 };

/** Line heights of the type each part is drawn in (Dynamic Type at its default). */
export const LINE = { caption2: 14, caption: 16, footnote: 18, subheadline: 20, headline: 22, title3: 25, title2: 28 };

const MAX = { title: 60, short: 18, place: 40, now: 90, question: 140, head: 48, sub: 64, note: 64, label: 24, agents: 8, lockAgents: 6 };

const PHASES = ['ask', 'work', 'new', 'fail', 'done', 'stop'];
const KINDS = new Set(['head', 'label', 'note', 'tally', 'hero', 'ask', 'rows', 'rings', 'chips', 'steps', 'cols']);

/** How long a finished, already-read agent stays on the board. */
export const RECENT_DONE_MS = 2 * 3600_000;
/** How long one finished and not yet read stays. */
export const RECENT_NEW_MS = 12 * 3600_000;

// MARK: - words

export const clip = (text, n) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};

const seconds = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number.isFinite(Number(value)) ? Number(value) : Date.parse(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n > 10_000_000_000 ? n / 1000 : n);
};

/** Where the work is: the last two parts of its path. */
export function placeOf(target) {
  const parts = String(target ?? '').split('/').filter(Boolean).map((p) => p.replace(/\.mrbl$/, ''));
  return parts.length ? clip(parts.slice(-2).join(' › '), MAX.place) : null;
}

const SMALL_WORDS = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'to', 'in', 'on', 'my', 'with']);

/** A name short enough for a chip or a ring: the title's first words up to
 *  eighteen characters, leading small words left off. */
export function shortName(title) {
  const words = String(title ?? '').replace(/[·:—–]+|\s-\s/g, ' ').split(/\s+/).map((w) => w.replace(/[,;!?]+$/, '')).filter(Boolean);
  while (words.length > 1 && SMALL_WORDS.has(words[0].toLowerCase())) words.shift();
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > MAX.short) break;
    out = next;
  }
  if (!out) out = clip(words[0] ?? 'Agent', MAX.short);
  out = out.replace(/[,.;:!?'"’)]+$/, '').replace(/^[('"‘“]+/, '');
  // A name that ends on a small word reads cut off.
  const tail = out.split(' ');
  while (tail.length > 1 && SMALL_WORDS.has(tail.at(-1).toLowerCase())) tail.pop();
  return tail.join(' ');
}

// MARK: - the agents

/** A glance with its fields checked (server/agent/glance.js made it). */
function glanceOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const g = {};
  if (raw.title) g.title = clip(raw.title, 40);
  if (raw.now) g.now = clip(raw.now, MAX.now);
  const done = Number(raw.done);
  const of = Number(raw.of);
  if (Number.isFinite(done) && Number.isFinite(of) && of > 0) {
    g.done = Math.max(0, Math.min(Math.round(done), Math.round(of)));
    g.of = Math.round(of);
  }
  const rows = (Array.isArray(raw.rows) ? raw.rows : [])
    .map((r) => ({ t: clip(r?.t ?? r, 48), s: ['done', 'now', 'next', 'failed'].includes(r?.s) ? r.s : 'next' }))
    .filter((r) => r.t)
    .slice(0, 4);
  if (rows.length) g.rows = rows;
  return Object.keys(g).length ? g : null;
}

/** How a conversation stands, as the board says it, or null when it is not
 *  worth a place: long finished and already read. */
export function phaseOf(summary, { asking = false, now = Date.now() } = {}) {
  if (!summary || summary.archived) return null;
  if (asking || summary.asking) return 'ask';
  if (summary.running || summary.status === 'running') return 'work';
  const finished = summary.lastFinishedAt ?? summary.updatedAt ?? 0;
  const age = now - (seconds(finished) ?? 0) * 1000;
  if (summary.needsReview) {
    if (age > RECENT_NEW_MS) return null;
    return summary.lastOutcome === 'failed' || summary.status === 'failed' ? 'fail' : 'new';
  }
  if (age > RECENT_DONE_MS) return null;
  if (summary.lastOutcome === 'cancelled' || summary.lastOutcome === 'interrupted' || summary.status === 'cancelled' || summary.status === 'interrupted') return 'stop';
  return summary.lastOutcome ? 'done' : null;
}

const RANK = { ask: 0, work: 1, fail: 2, new: 3, done: 4, stop: 5 };

/** The conversations as the board's agents, most pressing first: questions
 *  waiting, then work under way, then work to read, then the rest; newest
 *  first within each. */
export function agentEntries(summaries, asks = [], { now = Date.now(), extra = [] } = {}) {
  const questions = new Map();
  for (const ask of asks ?? []) {
    if (!ask?.conversation || questions.has(ask.conversation)) continue;
    questions.set(ask.conversation, questionOf(ask.request ?? ask));
  }
  const out = [];
  for (const s of summaries ?? []) {
    if (!s?.id) continue;
    const ph = phaseOf(s, { asking: questions.has(s.id), now });
    if (!ph) continue;
    const live = ph === 'ask' || ph === 'work';
    const runningTurn = live ? (s.lastStep?.turn ?? null) : null;
    // A working agent's glance is its running turn's, or none yet: the last
    // turn's drawing would show work that is over.
    let glance = !live || !s.glanceTurn || !runningTurn || s.glanceTurn === runningTurn ? glanceOf(s.glance) : null;
    // A finished agent's newest drawing may be from before it finished ("3
    // of 4, waiting on the tests"): what it was about stays, what it was
    // doing and a count short of the whole go.
    if (glance && !live) {
      const { now: _was, done, of, ...rest } = glance;
      glance = { ...rest, ...(done !== undefined && done === of ? { done, of } : {}) };
      if (!Object.keys(glance).length) glance = null;
    }
    const entry = {
      id: s.id,
      t: clip(s.title || 'New conversation', MAX.title),
      s: shortName(s.title || 'New conversation'),
      ph,
    };
    const place = placeOf(s.target);
    if (place) entry.p = place;
    // What it is doing, or, finished, the chat's own last line.
    const said = typeof s.activity === 'string' && s.activity ? s.activity : null;
    const line = live ? (glance?.now ?? said ?? s.lastStep?.words ?? null) : said;
    if (line) entry.now = clip(line, MAX.now);
    if (ph === 'ask') entry.q = clip(questions.get(s.id) ?? 'It has a question for you.', MAX.question);
    const started = live ? seconds(s.turnStartedAt) : null;
    if (started) entry.st = started;
    const updated = seconds(live ? s.updatedAt : (s.lastFinishedAt ?? s.updatedAt));
    if (updated) entry.up = updated;
    if (runningTurn) entry.turn = runningTurn;
    if (glance) entry.g = glance;
    out.push(entry);
  }
  // Watches (glance-watch.js): outside work drawn as agents are.
  for (const entry of extra ?? []) if (entry?.id && RANK[entry.ph] !== undefined) out.push(entry);
  out.sort((a, b) => (RANK[a.ph] - RANK[b.ph]) || ((b.up ?? 0) - (a.up ?? 0)));
  return out.slice(0, MAX.agents);
}

/** The words of a question an ask puts (live-activities.js has the same). */
export function questionOf(request) {
  const r = request ?? {};
  const q = r.input?.questions?.[0]?.question ?? r.questions?.[0]?.question;
  if (q) return clip(q, MAX.question);
  if (r.tool === 'ExitPlanMode') return 'Go ahead with the plan?';
  if (r.tool) return `Allow ${String(r.displayName ?? r.tool).split('__').pop().replace(/_/g, ' ')}?`;
  return 'It has a question for you.';
}

export function countsOf(agents) {
  const n = { ask: 0, work: 0, new: 0, fail: 0, done: 0 };
  for (const a of agents) {
    if (a.ph === 'stop') n.done += 1;
    else n[a.ph] += 1;
  }
  return n;
}

const fraction = (a) => (a?.g?.of ? a.g.done / a.g.of : null);

/** The line a hero shows under an agent (BoardViews.swift HeroBlock.statusLine). */
function statusOf(a) {
  switch (a.ph) {
    case 'work': return a.g?.now ?? a.now ?? 'Working';
    case 'new': return a.now ? `Finished · ${a.now}` : 'Finished · ready to read';
    case 'fail': return 'Stopped with an error';
    case 'stop': return 'Stopped';
    default: return a.now ?? 'Finished';
  }
}

// MARK: - the plan, by rule

/** Which agent goes in front: a question first; else the work with a
 *  drawing that moved last; else the longest running. */
export function focusOf(agents) {
  const asking = agents.find((a) => a.ph === 'ask');
  if (asking) return asking.id;
  const working = agents.filter((a) => a.ph === 'work');
  if (working.length) {
    const drawn = working.filter((a) => a.g);
    const pick = (drawn.length ? drawn : working).slice().sort((a, b) => (b.up ?? 0) - (a.up ?? 0))[0];
    return pick.id;
  }
  return agents[0]?.id ?? null;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The mode, the focus and the headline the rules choose. */
export function planRules(agents) {
  const n = countsOf(agents);
  const live = n.ask + n.work;
  const review = n.new + n.fail;
  const focus = focusOf(agents);
  const lead = agents.find((a) => a.id === focus);
  let mode;
  if (!agents.length) mode = 'quiet';
  else if (n.ask) mode = 'ask';
  else if (!live) mode = review ? 'review' : 'wrap';
  else if (n.work === 1) mode = 'single';
  else if (n.work <= 3) mode = 'focus';
  else mode = 'many';
  const parts = [];
  if (n.ask) parts.push(n.ask === 1 && lead?.ph === 'ask' ? `${lead.s} needs you` : `${n.ask} need you`);
  if (n.work) parts.push(`${n.work} at work`);
  if (review) parts.push(`${review} to read`);
  let head = parts.join(' · ') || null;
  // Where a tally carries the counts, the headline says what they do not.
  if (mode === 'many') {
    const read = agents.find((a) => a.ph === 'new' || a.ph === 'fail');
    head = read ? `${read.s} is ready to read` : lead?.now ? `${lead.s}: ${lead.now}` : head;
  }
  if (mode === 'wrap') head = n.done === 1 ? 'Finished' : `All ${n.done} finished`;
  if (mode === 'quiet') head = 'No agents at work';
  return { mode, focus, head: head && clip(head, MAX.head) };
}

// MARK: - room

// Average widths of a letter in each type, set from what BoardTests measured
// on the phone: a little wide, so a line wraps here no later than there.
const charW = { caption2: 5.9, caption: 6.5, footnote: 7.6, subheadline: 8.4, headline: 9.0 };
/** Points left unfilled at the foot of every surface, for what an estimate misses. */
const SLACK = 4;

/** Lines a text takes at a width, in a type, up to `most`: words laid
 *  into lines one by one, as the phone wraps them, so a narrow column loses
 *  the end of each line to the word that did not fit. */
export function linesOf(text, width, font, most) {
  const per = charW[font] ?? 6.5;
  const room = Math.max(1, width);
  const space = per * 0.55;
  let lines = 1;
  let used = 0;
  for (const word of String(text ?? '').split(/\s+/).filter(Boolean)) {
    const w = word.length * per;
    if (used === 0) used = w;
    else if (used + space + w <= room) used += space + w;
    else {
      lines += 1;
      used = w;
    }
    // A word longer than the line is broken across lines.
    while (used > room) {
      lines += 1;
      used -= room;
    }
  }
  return Math.max(1, Math.min(most, lines));
}

const narrow = (surface) => SURFACES[surface].w < 200;

/** Points a block takes on a surface, by the type the app draws it in. */
export function heightOf(block, board, surface, width = SURFACES[surface].w) {
  const agent = (id) => board.agents.find((a) => a.id === id);
  const small = width < 200;
  switch (block.k) {
    case 'head': {
      const text = linesOf(block.text, width, small ? 'subheadline' : 'headline', 2) * (small ? LINE.subheadline : LINE.headline);
      return text + (block.sub ? 2 + linesOf(block.sub, width, 'caption', small ? 2 : 1) * LINE.caption : 0);
    }
    case 'label': return LINE.caption;
    case 'note': return linesOf(block.text, width, 'caption', small ? 2 : 1) * LINE.caption;
    case 'tally': {
      const items = (block.of ?? ['ask', 'work', 'new']).length;
      return small ? items * 22 + (items - 1) * 2 : LINE.title2 + 1 + LINE.caption2;
    }
    case 'hero': {
      const a = agent(block.id);
      if (!a) return 0;
      const titleFont = small || surface === 'medium' ? 'subheadline' : 'headline';
      // (The phone draws the title in the same type: roomy only on a wide Lock Screen, island or large widget.)
      let h = 18; // where, and the clock
      // A question takes the room on a small widget: its title gets one line.
      h += 4 + linesOf(a.t, width, titleFont, small && a.ph !== 'ask' ? 2 : 1) * LINE[titleFont];
      if (a.ph === 'ask') return h + 4 + linesOf(a.q, width, 'caption', small ? 3 : 2) * LINE.caption + 4 + LINE.caption;
      if (fraction(a) !== null) h += 4 + LINE.caption;
      const rows = Math.min(block.rows ?? 0, a.g?.rows?.length ?? 0);
      if (rows) h += 4 + rows * LINE.caption + (rows - 1) * 4 + 1;
      if (a.ph === 'work' && surface === 'lock' && a.turn && !small) h += 4 + 25; // its line, and Stop (measured)
      // Narrow, the line may wrap to two, unless a bar already says how far.
      else if (a.now || a.g?.now || a.ph !== 'work') h += 4 + linesOf(statusOf(a), width, 'caption', small && fraction(a) === null ? 2 : 1) * LINE.caption;
      return h;
    }
    case 'ask': {
      const a = agent(block.id);
      if (!a) return 0;
      const most = surface === 'island' ? 1 : small ? 3 : 2;
      // Narrow, the mark sits beside the title and the question takes the
      // card's width; wide, the mark has a column of its own.
      return LINE.footnote + 3 + linesOf(a.q, width - (small ? 16 : 43), 'footnote', most) * LINE.footnote + 3 + LINE.caption + 16;
    }
    case 'rows': {
      const n = (block.ids ?? []).filter(agent).length;
      return n ? n * (small ? 32 : 20) + (n - 1) * 6 : 0;
    }
    case 'rings': return (block.ids ?? []).some(agent) ? 30 + 4 + LINE.caption2 : 0;
    case 'chips': return (block.ids ?? []).some(agent) || block.more ? 24 : 0;
    case 'steps': {
      const a = agent(block.id);
      const rows = Math.min(block.rows ?? 3, a?.g?.rows?.length ?? 0);
      return rows ? rows * LINE.caption + (rows - 1) * 4 : 0;
    }
    case 'cols': {
      const half = (width - 14) / 2;
      const col = (list) => stackHeight(list ?? [], board, surface, half);
      return Math.max(col(block.a), col(block.b));
    }
    default: return 0;
  }
}

function stackHeight(blocks, board, surface, width = SURFACES[surface].w) {
  const hs = blocks.map((b) => heightOf(b, board, surface, width)).filter((h) => h > 0);
  return hs.reduce((s, h) => s + h, 0) + Math.max(0, hs.length - 1) * GAP[surface];
}

/** How many rings and chips fit across a width. */
export const ringsAcross = (width) => Math.max(1, Math.floor((width + 8) / 64));
function chipsAcross(agents, width, more) {
  let used = more ? 34 : 0;
  let n = 0;
  for (const a of agents) {
    const count = a.ph === 'work' && a.g?.of ? 5 + `${a.g.done}/${a.g.of}`.length * charW.caption2 : 0;
    const w = 22 + a.s.length * charW.caption + count;
    if (used + w > width) break;
    used += w + 6;
    n += 1;
  }
  return n;
}

/** The blocks with every one checked: known kinds, agents that exist, counts
 *  that fit across, and as many as fit down; the rest are dropped from the
 *  end, the way the app would. */
export function fitBlocks(blocks, board, surface, width = SURFACES[surface].w, height = SURFACES[surface].h - SLACK, { orphans = true } = {}) {
  const ids = new Set(board.agents.map((a) => a.id));
  const tidy = [];
  for (const raw of Array.isArray(blocks) ? blocks : []) {
    const b = tidyBlock(raw, ids, surface, width, board);
    if (b) tidy.push(b);
  }
  const out = [];
  for (const b of tidy) {
    const next = [...out, b];
    if (stackHeight(next, board, surface, width) <= height) out.push(b);
    else if (b.k === 'rows' && b.ids.length > 1) {
      // Fewer rows may fit where all of them do not.
      for (let n = b.ids.length - 1; n >= 1; n -= 1) {
        const fewer = { ...b, ids: b.ids.slice(0, n) };
        if (stackHeight([...out, fewer], board, surface, width) <= height) { out.push(fewer); break; }
      }
    } else if (b.k === 'hero' && (b.rows ?? 0) > 0) {
      for (let n = b.rows - 1; n >= 0; n -= 1) {
        const fewer = { ...b, rows: n };
        if (stackHeight([...out, fewer], board, surface, width) <= height) { out.push(fewer); break; }
      }
    }
  }
  return orphans ? dropOrphanLabels(out) : out;
}

/** A section's name with nothing of its section under it goes too. */
export function dropOrphanLabels(blocks) {
  return blocks.filter((b, i) => b.k !== 'label' || (blocks[i + 1] && blocks[i + 1].k !== 'label'));
}

function tidyBlock(raw, ids, surface, width, board) {
  if (!raw || typeof raw !== 'object' || !KINDS.has(raw.k)) return null;
  const known = (id) => typeof id === 'string' && ids.has(id);
  const list = (v) => [...new Set((Array.isArray(v) ? v : []).filter(known))];
  switch (raw.k) {
    case 'head': {
      const text = clip(raw.text, MAX.head);
      if (!text) return null;
      const sub = clip(raw.sub, MAX.sub);
      return sub ? { k: 'head', text, sub } : { k: 'head', text };
    }
    case 'label': {
      const text = clip(raw.text, MAX.label);
      return text ? { k: 'label', text } : null;
    }
    case 'note': {
      const text = clip(raw.text, MAX.note);
      return text ? { k: 'note', text } : null;
    }
    case 'tally': {
      const of = (Array.isArray(raw.of) ? raw.of : ['ask', 'work', 'new']).filter((k) => ['ask', 'work', 'new', 'done'].includes(k));
      return { k: 'tally', of: of.length ? [...new Set(of)] : ['ask', 'work', 'new'] };
    }
    case 'hero':
      return known(raw.id) ? { k: 'hero', id: raw.id, rows: Math.max(0, Math.min(4, Math.round(Number(raw.rows) || 0))) } : null;
    case 'ask': {
      const a = board.agents.find((x) => x.id === raw.id);
      return a && a.ph === 'ask' ? { k: 'ask', id: a.id } : null;
    }
    case 'rows': {
      const ids2 = list(raw.ids).slice(0, 6);
      return ids2.length ? { k: 'rows', ids: ids2, show: raw.show === 'now' ? 'now' : 'bar' } : null;
    }
    case 'rings': {
      const ids2 = list(raw.ids).slice(0, ringsAcross(width));
      return ids2.length ? { k: 'rings', ids: ids2 } : null;
    }
    case 'chips': {
      const wanted = list(raw.ids);
      const agents = wanted.map((id) => board.agents.find((a) => a.id === id));
      let more = Math.max(0, Math.round(Number(raw.more) || 0));
      const fit = chipsAcross(agents, width, more || wanted.length > 1);
      more += wanted.length - fit;
      const ids2 = wanted.slice(0, fit);
      if (!ids2.length && !more) return null;
      return more ? { k: 'chips', ids: ids2, more } : { k: 'chips', ids: ids2 };
    }
    case 'steps': {
      const a = board.agents.find((x) => x.id === raw.id);
      return a?.g?.rows?.length ? { k: 'steps', id: a.id, rows: Math.max(1, Math.min(4, Math.round(Number(raw.rows) || 3))) } : null;
    }
    case 'cols': {
      if (narrow(surface) || surface === 'island') return null;
      const half = (width - 14) / 2;
      // Each column is fitted to the room on its own, the way it is drawn.
      const col = (v) => fitBlocks((Array.isArray(v) ? v : []).filter((b) => b?.k !== 'cols'), board, surface, half);
      const a = col(raw.a);
      const b = col(raw.b);
      if (!a.length && !b.length) return null;
      return { k: 'cols', a, b };
    }
    default: return null;
  }
}

// MARK: - layouts, by rule

/** The counts worth a numeral: the ones above nothing, needs-you first. */
export function tallyOf(n) {
  const of = ['ask', 'work', 'new'].filter((k) => (k === 'new' ? (n?.new ?? 0) + (n?.fail ?? 0) : n?.[k] ?? 0) > 0);
  return of.length ? of : ['work'];
}

/** The rules' blocks for each surface, from the plan. */
export function layoutRules(plan, agents, surface) {
  const by = (ph) => agents.filter((a) => ph.includes(a.ph));
  const lead = agents.find((a) => a.id === plan.focus) ?? agents[0];
  const others = agents.filter((a) => a.id !== lead?.id);
  const live = by(['ask', 'work']);
  const review = by(['new', 'fail']);
  const done = by(['done', 'stop']);
  const head = plan.head ? [{ k: 'head', text: plan.head }] : [];
  const ids = (list) => list.map((a) => a.id);
  const rowsFor = (a) => (a?.g?.rows?.length ? (fraction(a) !== null ? 1 : 2) : 0);

  if (!agents.length) return [{ k: 'note', text: 'No agents at work' }];

  switch (surface) {
    case 'island': {
      // Half the Lock Screen's room: a line an agent, or the counts.
      switch (plan.mode) {
        case 'single':
          return [{ k: 'rows', ids: [lead.id], show: 'bar' }, ...(lead.g?.rows?.length ? [{ k: 'steps', id: lead.id, rows: 2 }] : others.length ? [{ k: 'chips', ids: ids(others) }] : [])];
        case 'focus':
          return [{ k: 'rows', ids: ids(live).slice(0, 3), show: 'bar' }];
        case 'many':
          return [...head, { k: 'chips', ids: ids(by(['work'])) }];
        case 'ask':
          return [{ k: 'ask', id: lead.id }];
        case 'review':
          return [...head, { k: 'rows', ids: ids(review).slice(0, 2), show: 'now' }];
        case 'wrap':
          return [...head, { k: 'rows', ids: ids(done).slice(0, 2), show: 'now' }];
        default:
          return [{ k: 'note', text: plan.head ?? 'No agents at work' }];
      }
    }
    case 'lock': {
      switch (plan.mode) {
        case 'single':
          return [{ k: 'hero', id: lead.id, rows: rowsFor(lead) + 1 }, ...(others.length ? [{ k: 'chips', ids: ids(others) }] : [])];
        case 'focus': {
          // One other at work gets a row with its bar; more, and everyone
          // else is a chip, so no one falls off the Lock Screen.
          const rest = live.filter((a) => a.id !== lead.id);
          return rest.length === 1 && !review.length
            ? [{ k: 'hero', id: lead.id, rows: 0 }, { k: 'rows', ids: ids(rest), show: 'bar' }]
            : [{ k: 'hero', id: lead.id, rows: 0 }, { k: 'chips', ids: ids([...rest, ...review]) }];
        }
        case 'many':
          return [...head, { k: 'tally', of: tallyOf(plan.n) }, { k: 'rings', ids: ids(by(['work'])) }];
        case 'ask':
          return [{ k: 'ask', id: lead.id }, ...(others.length ? [{ k: 'chips', ids: ids(others) }] : [])];
        case 'review':
          return [...head, { k: 'rows', ids: ids(review), show: 'now' }];
        case 'wrap':
          return [...head, { k: 'rows', ids: ids(done), show: 'now' }];
        default:
          return [{ k: 'note', text: plan.head ?? 'No agents at work' }];
      }
    }
    case 'small': {
      switch (plan.mode) {
        case 'single':
        case 'focus':
        case 'ask':
          return [{ k: 'hero', id: lead.id, rows: 0 }];
        case 'many':
          return [{ k: 'tally', of: tallyOf(plan.n) }, { k: 'rows', ids: ids(by(['work'])).slice(0, 2), show: 'bar' }];
        default:
          return [...head, { k: 'rows', ids: ids(plan.mode === 'wrap' ? done : review).slice(0, 2), show: 'bar' }];
      }
    }
    case 'medium': {
      switch (plan.mode) {
        case 'single':
          return lead.g?.rows?.length
            ? [{ k: 'cols', a: [{ k: 'hero', id: lead.id, rows: 0 }], b: [{ k: 'steps', id: lead.id, rows: 4 }] }]
            : [{ k: 'hero', id: lead.id, rows: 0 }, ...(others.length ? [{ k: 'chips', ids: ids(others) }] : [])];
        case 'focus':
        case 'ask':
          return [{ k: 'cols', a: [{ k: 'hero', id: lead.id, rows: 0 }], b: [{ k: 'rows', ids: ids(others).slice(0, 3), show: 'bar' }] }];
        case 'many':
          return [...head, { k: 'tally', of: tallyOf(plan.n) }, { k: 'chips', ids: ids(live) }];
        default:
          return [...head, { k: 'rows', ids: ids(plan.mode === 'wrap' ? done : review).slice(0, 3), show: 'now' }];
      }
    }
    case 'large': {
      // As the Agents tab has them: what needs you, what is under way, what
      // is ready to read.
      const out = [];
      const asking = by(['ask']);
      const working = by(['work']);
      if (asking.length) {
        out.push({ k: 'label', text: 'Needs you' });
        out.push({ k: 'ask', id: asking[0].id });
        if (asking.length > 1) out.push({ k: 'rows', ids: ids(asking.slice(1)), show: 'now' });
      }
      if (working.length) {
        out.push({ k: 'label', text: 'Working' });
        const front = working.find((a) => a.id === lead.id) ?? working[0];
        if (working.length >= 4) out.push({ k: 'rings', ids: ids(working) });
        else out.push({ k: 'hero', id: front.id, rows: rowsFor(front) });
        const rest = working.filter((a) => a.id !== front.id);
        if (rest.length && working.length < 4) out.push({ k: 'rows', ids: ids(rest), show: 'bar' });
      }
      if (review.length) {
        out.push({ k: 'label', text: 'Ready to read' });
        out.push({ k: 'rows', ids: ids(review), show: 'now' });
      }
      if (!out.length && done.length) {
        out.push({ k: 'label', text: 'Done' });
        out.push({ k: 'rows', ids: ids(done), show: 'now' });
      }
      return out;
    }
    default:
      return [];
  }
}

// MARK: - the board

export const BOARD_SURFACES = ['lock', 'island', 'small', 'medium', 'large'];

/** Every agent a surface's blocks name, in its columns too. */
function namedOn(blocks) {
  return new Set(blocks.flatMap((b) => [b.id, ...(b.ids ?? []), ...namedOn(b.a ?? []), ...namedOn(b.b ?? [])]).filter(Boolean));
}

/** The blocks and, where there is room, a line of chips for the agents
 *  they leave out; a tally already counts every agent, so none then. */
export function fillWithChips(blocks, board, surface) {
  if (!blocks.length || blocks.some((b) => b.k === 'tally' || b.k === 'chips' || b.k === 'note')) return blocks;
  const named = namedOn(blocks);
  const left = board.agents.filter((a) => !named.has(a.id)).map((a) => a.id);
  if (!left.length) return blocks;
  const chips = { k: 'chips', ids: left };
  const filled = fitBlocks([...blocks, chips], board, surface);
  if (filled.length > blocks.length) return filled;
  // Every agent in sight is worth more than one more step of one of them:
  // the heroes give up their steps for the chips, if that makes room.
  const lighter = blocks.map((b) => (b.k === 'hero' && b.rows ? { ...b, rows: 0 } : b));
  const roomier = fitBlocks([...lighter, chips], board, surface);
  return roomier.length > blocks.length ? roomier : blocks;
}

/** A board for these agents: the model's design where it gave one that
 *  holds, the rules' everywhere else. */
export function composeBoard(agents, { now = Date.now(), design = null } = {}) {
  const rules = planRules(agents);
  const n = countsOf(agents);
  const ids = new Set(agents.map((a) => a.id));
  const usable = design && (!design.focus || ids.has(design.focus)) ? design : null;
  // Names the model chose for chips and rings.
  const named = agents.map((a) => (usable?.short?.[a.id] ? { ...a, s: clip(usable.short[a.id], MAX.short) } : a));
  const board = {
    v: BOARD_VERSION,
    kind: 'agents',
    at: Math.round(now / 1000),
    by: 'rules',
    mode: rules.mode,
    focus: rules.focus,
    head: rules.head,
    n,
    agents: named,
  };
  if (usable) {
    if (usable.mode && ['quiet', 'single', 'focus', 'many', 'ask', 'review', 'wrap'].includes(usable.mode)) board.mode = usable.mode;
    if (usable.focus) board.focus = usable.focus;
    if (usable.head) board.head = clip(usable.head, MAX.head);
  }
  const plan = { mode: rules.mode, focus: board.focus, head: board.head, n };
  let fromModel = 0;
  for (const surface of BOARD_SURFACES) {
    const designed = usable?.[surface] ? fitBlocks(usable[surface], board, surface) : [];
    // A design that lost its first block to the room, or every block, is not the design.
    const kept = designed.length && designed[0].k === usable[surface]?.[0]?.k ? designed : null;
    if (kept) fromModel += 1;
    board[surface] = kept ?? fitBlocks(layoutRules(plan, named, surface), board, surface);
    // Whatever else, a surface says how the work stands.
    if (!board[surface].length) board[surface] = fitBlocks([{ k: 'head', text: board.head ?? 'Agents' }], board, surface);
    // The Live Activity is every agent's: room left over names the ones a
    // design left out, as chips.
    if (surface === 'lock' || surface === 'island') board[surface] = fillWithChips(board[surface], board, surface);
  }
  if (fromModel) board.by = 'model';
  return board;
}

/** The part of a board a Live Activity carries: Apple delivers at most 4 KB,
 *  so only the agents the lock and the island name, and fewer rows when it is
 *  still too long. */
export function lockState(board, limit = 3_600) {
  const named = new Set();
  const walk = (blocks) => {
    for (const b of blocks ?? []) {
      if (b.id) named.add(b.id);
      for (const id of b.ids ?? []) named.add(id);
      if (b.k === 'cols') { walk(b.a); walk(b.b); }
    }
  };
  walk(board.lock);
  walk(board.island);
  if (board.focus) named.add(board.focus);
  const state = {
    v: board.v,
    kind: board.kind,
    at: board.at,
    by: board.by,
    mode: board.mode,
    focus: board.focus,
    head: board.head,
    n: board.n,
    agents: board.agents.filter((a) => named.has(a.id)).slice(0, MAX.lockAgents),
    lock: board.lock,
    island: board.island,
  };
  const size = () => Buffer.byteLength(JSON.stringify({ aps: { 'content-state': { board: state } } }));
  // Lighter and lighter until it fits: rows first, then the lines.
  const steps = [
    (a) => (a.g?.rows?.length > 2 ? { ...a, g: { ...a.g, rows: a.g.rows.slice(0, 2) } } : a),
    (a) => (a.g?.title ? { ...a, g: { ...a.g, title: undefined } } : a),
    (a) => (a.now && a.now.length > 48 ? { ...a, now: clip(a.now, 48) } : a),
    (a) => (a.t.length > 36 ? { ...a, t: clip(a.t, 36) } : a),
    (a) => (a.g?.rows ? { ...a, g: { ...a.g, rows: undefined } } : a),
    (a) => (a.p ? { ...a, p: undefined } : a),
  ];
  for (const step of steps) {
    if (size() <= limit) break;
    state.agents = state.agents.map(step).map((a) => JSON.parse(JSON.stringify(a)));
  }
  return state;
}

/** What a design is about: who is listed and how each stands. A new shape is
 *  worth a new design; a moved bar is not. */
export function shapeOf(agents) {
  return agents.map((a) => `${a.id}:${a.ph}`).sort().join(',');
}

/** The few facts the model is given to design from. */
export function designBrief(agents, { now = Date.now(), zone = 'America/Los_Angeles', last = null } = {}) {
  const when = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(now));
  const ago = (s) => {
    if (!s) return null;
    const m = Math.max(0, Math.round((now / 1000 - s) / 60));
    return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.round(m / 6) / 10} h`;
  };
  return {
    now: when,
    surfaces: SURFACES,
    agents: agents.map((a) => ({
      id: a.id,
      title: a.t,
      short: a.s,
      place: a.p ?? null,
      phase: a.ph,
      ...(a.w ? { watch: true } : {}),
      ...(a.q ? { question: a.q } : {}),
      ...(a.now ? { now: a.now } : {}),
      ...(a.st ? { runningFor: ago(a.st) } : {}),
      ...(a.st && a.up ? { lastMoved: a.up >= now / 1000 - 60 ? 'just now' : `${ago(a.up)} ago` } : {}),
      ...(!a.st && a.up ? { finished: `${ago(a.up)} ago` } : {}),
      ...(a.g?.of ? { progress: `${a.g.done} of ${a.g.of}` } : {}),
      ...(a.g?.title ? { drawing: a.g.title } : {}),
      ...(a.g?.rows?.length && (a.ph === 'work' || a.ph === 'ask') ? { steps: a.g.rows.map((r) => `${r.s}: ${r.t}`) } : {}),
    })),
    counts: countsOf(agents),
    ...(last ? { last: { mode: last.mode, focus: last.focus, head: last.head } } : {}),
  };
}

/** A model's answer, as a design, or null when there is none in it. */
export function readDesign(text) {
  const raw = String(text ?? '');
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw);
  const body = fenced ? fenced[1] : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  try {
    const design = JSON.parse(body);
    if (!design || typeof design !== 'object' || Array.isArray(design)) return null;
    const out = {};
    if (typeof design.mode === 'string') out.mode = design.mode;
    if (typeof design.focus === 'string') out.focus = design.focus;
    if (typeof design.head === 'string') out.head = design.head;
    if (design.short && typeof design.short === 'object') out.short = Object.fromEntries(Object.entries(design.short).filter(([, v]) => typeof v === 'string' && v.trim()));
    for (const s of BOARD_SURFACES) if (Array.isArray(design[s])) out[s] = design[s];
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

export { PHASES };

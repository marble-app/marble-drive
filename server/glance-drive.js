// The drive's board: one widget that says what matters now, across the day.
//
// What it can show is what the drive knows: the day's page (its title, the
// one to three things to do, the other to-dos and reminders, the day's hours
// and tomorrow's, the weather, the dates ahead, the front page), the agents'
// board (who needs the person, what is under way), and the projects the
// phone last compiled. What it should show depends on the hour and on what
// is pressing: the morning wants the day's shape and the sky, the hour
// before a meeting wants the meeting, an agent waiting on the person wants
// saying wherever it is, the evening wants what is left and tomorrow's
// first thing. The rules here make that choice plainly; a model (the
// glance-boards skill) makes it with judgement and writes the headline, and
// its answer is checked against each widget's room as the agents' is.
//
// Like the agents' board, it is data in a vocabulary of blocks the app
// draws natively (ios/Marble/Glance/BoardViews.swift). Times are Unix
// seconds, so a widget can tell for itself, entry by entry, which of the
// day's hours are still to come.
//
//   DriveBoard {
//     v: 1, kind: 'drive', at, by, part: 'morning'|'day'|'evening'|'night',
//     head, sub, until,
//     n, agents,                                  // as the agents' board has them
//     small: [Block], medium: [Block], large: [Block], rect: [Block],
//   }
//
// Blocks, besides the agents' board's head, label, note, tally, chips, rows, cols:
//   next   { t, at, end?, where? }          the next thing on the calendar, counted down
//   hours  { items: [{ at, t }] }           what is left of the day, or of tomorrow
//   sky    { now, hi, lo, label, sky, rain, city }   the weather
//   todo   { items: [{ id, t, done }] }     things to do, tickable
//   proj   { items: [{ t, state, f }] }     projects, with how far each is
//   ahead  { items: [{ date, t }] }         dates coming up
//   news   { kicker, text }                 one line off the front page

import { clip, countsOf, dropOrphanLabels, fitBlocks as fitAgentBlocks, heightOf as agentHeight, LINE, linesOf, SURFACES, tallyOf } from './glance-board.js';

const DRIVE_SURFACES = ['small', 'medium', 'large'];
const KINDS = new Set(['head', 'label', 'note', 'tally', 'chips', 'rows', 'cols', 'next', 'hours', 'sky', 'todo', 'proj', 'ahead', 'news']);
const GAP = { small: 6, medium: 7, large: 9 };

// MARK: - time

/** The parts of a moment in a time zone. */
export function zoned(ms, zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), h: Number(parts.hour), min: Number(parts.minute), weekday: parts.weekday };
}

/** Unix ms of a wall-clock time on a date in a zone. */
export function wallTime(date, hour, minute, zone) {
  const [y, m, d] = date.split('-').map(Number);
  // Guess as if UTC, then correct by the zone's offset at that moment (twice,
  // for a guess that crossed a change of offset).
  let t = Date.UTC(y, m - 1, d, hour, minute);
  for (let i = 0; i < 2; i += 1) {
    const z = zoned(t, zone);
    const shown = Date.UTC(z.y, z.m - 1, z.d, z.h, z.min);
    t += Date.UTC(y, m - 1, d, hour, minute) - shown;
  }
  return t;
}

/** "10am", "2:30pm", "14:00", "noon" → hour and minute, or null. */
export function clockOf(text) {
  const s = String(text ?? '').trim().toLowerCase();
  if (s === 'noon') return { h: 12, m: 0 };
  if (s === 'midnight') return { h: 0, m: 0 };
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const half = m[3]?.[0];
  if (half === 'p' && h < 12) h += 12;
  if (half === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return { h, m: min };
}

const addDays = (date, n) => {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};

/** The day's hours and tomorrow's as moments, in order. */
export function hoursOf(day, zone) {
  if (!day?.date) return [];
  const out = [];
  for (const column of day.hours ?? []) {
    const offset = /tomorrow/i.test(column.day) ? 1 : /today/i.test(column.day) ? 0 : null;
    if (offset === null) continue;
    const date = addDays(day.date, offset);
    for (const item of column.items ?? []) {
      const clock = clockOf(item.time);
      if (!clock) continue;
      out.push({ at: Math.round(wallTime(date, clock.h, clock.m, zone) / 1000), t: clip(item.what, 48), day: offset });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Which part of the day a moment is in. */
export function partOf(hour) {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 18) return 'day';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

// MARK: - what the drive knows

/** How long the weather the day's page read when it was made stands for now. */
export const SKY_FRESH_MS = 2.5 * 3600_000;

/** Everything the board may show, read off the day, the agents' board and
 *  the projects, as of `now`. */
export function driveFacts({ day = null, agents = null, projects = null, now = Date.now(), zone = 'America/Los_Angeles' } = {}) {
  const z = zoned(now, zone);
  const nowS = Math.round(now / 1000);
  const hours = hoursOf(day, zone);
  const upcoming = hours.filter((h) => h.at > nowS - 10 * 60);
  const rows = (list) => (list ?? []).map((r) => ({ id: r.id, t: clip(r.title, 64), done: Boolean(r.done), ...(r.key ? { key: r.key } : {}) }));
  const focus = rows(day?.focus);
  const todos = rows(day?.todos);
  const w = day?.brief?.weather ?? null;
  const today = day?.date ?? null;
  const tomorrowSky = w?.days?.find((d) => today && d.date === addDays(today, 1)) ?? null;
  return {
    part: partOf(z.h),
    clock: `${z.weekday} ${String(z.h).padStart(2, '0')}:${String(z.min).padStart(2, '0')}`,
    stale: Boolean(today) && today !== `${z.y}-${String(z.m).padStart(2, '0')}-${String(z.d).padStart(2, '0')}`,
    title: day?.title ?? null,
    greeting: day?.greeting ?? null,
    summary: day?.summary ? clip(day.summary, 200) : null,
    hours,
    upcoming,
    focus,
    todos,
    // The page reads the weather once, when it is made: "now" is only now
    // for a couple of hours after, and a night sky is not the day's.
    sky: w ? {
      now: day?.modified && now - day.modified < SKY_FRESH_MS ? (w.now ?? null) : null,
      hi: w.hi ?? null, lo: w.lo ?? null, label: w.label ?? null,
      sky: partOf(z.h) === 'night' ? (w.sky ?? null) : String(w.sky ?? '').replace(/-?night/, '') || null,
      rain: w.rain ?? null, city: w.city ?? null,
      ...(tomorrowSky ? { tomorrow: { hi: tomorrowSky.hi, lo: tomorrowSky.lo, label: tomorrowSky.label, sky: tomorrowSky.sky, rain: tomorrowSky.rain } } : {}),
    } : null,
    ahead: (day?.brief?.ahead ?? []).filter((a) => !today || a.date > today).slice(0, 6).map((a) => ({ date: a.date, t: clip(a.label, 48) })),
    front: (day?.brief?.front ?? []).slice(0, 3).map((f) => ({ kicker: clip(f.kicker, 20), text: clip(f.head, 80) })),
    agents: agents ? { n: agents.n, focus: agents.focus, head: agents.head, list: agents.agents.slice(0, 4) } : null,
    projects: (projects?.items ?? []).slice(0, 6).map((p) => ({ t: clip(p.t ?? p.title, 40), state: p.state ?? 'moving', ...(Number.isFinite(p.f ?? p.progress) ? { f: Math.max(0, Math.min(1, p.f ?? p.progress)) } : {}), ...(p.next ? { next: clip(p.next, 60) } : {}) })),
  };
}

// MARK: - room


/** Points a drive block takes; the agents' kinds are measured as there. */
export function driveHeight(block, board, surface, width) {
  const small = width < 200;
  switch (block.k) {
    case 'next': return LINE.caption2 + 2 + linesOf(block.t, width, small ? 'subheadline' : 'headline', small ? 2 : 1) * (small ? LINE.subheadline : LINE.headline) + (block.where ? 2 + LINE.caption : 0);
    case 'hours': return (block.items?.length ?? 0) * LINE.footnote + Math.max(0, (block.items?.length ?? 0) - 1) * 3;
    case 'sky': return small ? LINE.title2 + LINE.caption : LINE.title3;
    case 'todo': return (block.items ?? []).reduce((h, i) => h + (small ? Math.max(18, linesOf(i.t, width - 23, 'caption', 2) * LINE.caption) : LINE.footnote + 4), 0) + Math.max(0, (block.items?.length ?? 0) - 1) * 4;
    case 'proj': return (block.items?.length ?? 0) * (LINE.caption + 6) + Math.max(0, (block.items?.length ?? 0) - 1) * 5;
    case 'ahead': return (block.items?.length ?? 0) * LINE.caption + Math.max(0, (block.items?.length ?? 0) - 1) * 3;
    case 'news': return LINE.caption2 + 1 + linesOf(block.text, width, 'footnote', 2) * LINE.footnote;
    case 'head': {
      const text = linesOf(block.text, width, small ? 'subheadline' : 'headline', 2) * (small ? LINE.subheadline : LINE.headline);
      return text + (block.sub ? 2 + linesOf(block.sub, width, 'caption', small ? 2 : 1) * LINE.caption : 0);
    }
    case 'cols': {
      const half = (width - 14) / 2;
      return Math.max(stack(block.a ?? [], board, surface, half), stack(block.b ?? [], board, surface, half));
    }
    default: {
      // The agents' kinds, by their own measure: fit one alone and see.
      const kept = fitAgentBlocks([block], board, surface === 'large' ? 'large' : surface, width, 10_000, { orphans: false });
      return kept.length ? agentHeight(kept[0], board, surface, width) : 0;
    }
  }
}

function stack(blocks, board, surface, width) {
  const hs = blocks.map((b) => driveHeight(b, board, surface, width)).filter((h) => h > 0);
  return hs.reduce((s, h) => s + h, 0) + Math.max(0, hs.length - 1) * GAP[surface];
}

function tidyDrive(raw, board, surface, width, facts) {
  if (!raw || typeof raw !== 'object' || !KINDS.has(raw.k)) return null;
  const items = (v, n) => (Array.isArray(v) ? v : []).slice(0, n);
  const small = width < 200;
  switch (raw.k) {
    case 'next': {
      // The model names the next thing; the time is the calendar's, never its own.
      const match = facts.upcoming.find((h) => h.t === raw.t) ?? facts.upcoming.find((h) => raw.at && Math.abs(h.at - raw.at) < 60) ?? facts.upcoming[0];
      if (!match) return null;
      return { k: 'next', t: match.t, at: match.at, ...(raw.where ? { where: clip(raw.where, 40) } : {}) };
    }
    case 'hours': {
      // Named hours are those; unnamed, what is left of today, never tomorrow's.
      const list = items(raw.items?.length ? raw.items : facts.upcoming.filter((h) => h.day === 0), 5)
        .map((h) => facts.hours.find((x) => x.t === (h.t ?? h) || (h.at && x.at === h.at)))
        .filter(Boolean)
        .map((h) => ({ at: h.at, t: h.t }));
      return list.length ? { k: 'hours', items: list.slice(0, small ? 3 : 5) } : null;
    }
    case 'sky':
      return facts.sky ? { k: 'sky', ...Object.fromEntries(Object.entries(facts.sky).filter(([, v]) => v !== null && v !== undefined)), ...(raw.tomorrow && facts.sky.tomorrow ? { show: 'tomorrow' } : {}) } : null;
    case 'todo': {
      const all = [...facts.focus, ...facts.todos];
      const wanted = items(raw.items?.length ? raw.items : facts.focus, small ? 3 : 5)
        .map((r) => all.find((x) => x.id === (r.id ?? r) || x.t === (r.t ?? r) || (r.key && x.key === r.key)))
        .filter(Boolean);
      const list = [...new Map(wanted.map((r) => [r.id, r])).values()].map((r) => ({ id: r.id, t: r.t, done: r.done }));
      return list.length ? { k: 'todo', items: list } : null;
    }
    case 'proj': {
      const list = items(raw.items?.length ? raw.items : facts.projects, small ? 2 : 4)
        .map((p) => facts.projects.find((x) => x.t === (p.t ?? p)))
        .filter(Boolean);
      return list.length ? { k: 'proj', items: list } : null;
    }
    case 'ahead': {
      const list = items(raw.items?.length ? raw.items : facts.ahead, small ? 2 : 4)
        .map((a) => facts.ahead.find((x) => x.t === (a.t ?? a)) ?? null)
        .filter(Boolean);
      return list.length ? { k: 'ahead', items: list } : null;
    }
    case 'news': {
      const f = facts.front.find((x) => x.text === raw.text) ?? (raw.text ? null : facts.front[0]);
      return f ? { k: 'news', kicker: f.kicker, text: f.text } : null;
    }
    case 'head': {
      const text = clip(raw.text, 48);
      if (!text) return null;
      const sub = clip(raw.sub, 72);
      return sub ? { k: 'head', text, sub } : { k: 'head', text };
    }
    case 'cols': {
      if (small) return null;
      const half = (width - 14) / 2;
      const col = (v) => fitDrive((Array.isArray(v) ? v : []).filter((b) => b?.k !== 'cols'), board, surface, facts, half);
      const a = col(raw.a);
      const b = col(raw.b);
      return a.length || b.length ? { k: 'cols', a, b } : null;
    }
    default: {
      const [kept] = fitAgentBlocks([raw], board, surface, width, 10_000, { orphans: false });
      return kept ?? null;
    }
  }
}

/** The blocks that are true and fit, in order; the rest dropped from the end. */
export function fitDrive(blocks, board, surface, facts, width = SURFACES[surface].w, height = SURFACES[surface].h - 4) {
  const out = [];
  for (const raw of Array.isArray(blocks) ? blocks : []) {
    const b = tidyDrive(raw, board, surface, width, facts);
    if (!b) continue;
    if (stack([...out, b], board, surface, width) <= height) {
      out.push(b);
      continue;
    }
    // A list that does not fit whole may fit shorter.
    if (Array.isArray(b.items) && b.items.length > 1) {
      for (let n = b.items.length - 1; n >= 1; n -= 1) {
        const fewer = { ...b, items: b.items.slice(0, n) };
        if (stack([...out, fewer], board, surface, width) <= height) { out.push(fewer); break; }
      }
    }
  }
  return dropOrphanLabels(out);
}

// MARK: - the rules

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The rules' headline and blocks for each surface. */
export function driveRules(facts) {
  const open = facts.focus.filter((r) => !r.done);
  const openTodos = facts.todos.filter((r) => !r.done);
  const next = facts.upcoming.find((h) => h.day === 0) ?? null;
  const tomorrowFirst = facts.hours.find((h) => h.day === 1) ?? null;
  const n = facts.agents?.n ?? { ask: 0, work: 0, new: 0, fail: 0, done: 0 };
  const waiting = n.ask;
  const doneFocus = facts.focus.filter((r) => r.done).length;

  let head;
  let sub = null;
  switch (facts.part) {
    case 'morning':
      head = facts.title ?? 'Good morning';
      sub = next ? `First: ${next.t}` : open.length ? `${plural(open.length, 'thing', 'things')} to do today` : null;
      break;
    case 'day':
      head = waiting ? `${plural(waiting, 'agent needs', 'agents need')} you` : next ? `Next: ${next.t}` : open.length ? open[0].t : 'The afternoon is clear';
      sub = facts.title;
      break;
    case 'evening':
      head = open.length ? `${plural(open.length, 'thing', 'things')} left today` : doneFocus ? 'Today’s list is done' : (facts.title ?? 'Evening');
      sub = tomorrowFirst ? `Tomorrow: ${tomorrowFirst.t}` : null;
      break;
    default:
      head = tomorrowFirst ? `Tomorrow starts with ${tomorrowFirst.t}` : 'Nothing on tomorrow’s calendar yet';
      sub = null;
  }
  if (facts.stale && facts.part !== 'night') {
    head = 'Today’s page isn’t made yet';
    sub = facts.title ? `Yesterday: ${facts.title}` : null;
  }

  const agentLine = (n.ask || n.work || n.new || n.fail) ? [{ k: 'tally', of: tallyOf(n) }] : [];
  const todo = open.length ? [{ k: 'todo', items: open.map((r) => r.id) }] : openTodos.length ? [{ k: 'todo', items: openTodos.slice(0, 3).map((r) => r.id) }] : [];
  const nextBlock = next ? [{ k: 'next', t: next.t }] : [];
  const sky = facts.sky ? [{ k: 'sky', ...(facts.part === 'evening' || facts.part === 'night' ? { tomorrow: true } : {}) }] : [];
  const proj = facts.projects.length ? [{ k: 'proj' }] : [];
  const headBlock = [{ k: 'head', text: head, ...(sub ? { sub } : {}) }];

  const out = {};
  switch (facts.part) {
    case 'morning':
      out.small = [...headBlock.map((h) => ({ k: 'head', text: h.text })), ...sky];
      out.medium = [{ k: 'cols', a: [...headBlock, ...sky], b: [...nextBlock, ...todo] }];
      out.large = [...headBlock, ...sky, ...nextBlock, { k: 'label', text: 'Today' }, ...todo, ...(waiting ? agentLine : []), { k: 'hours' }];
      break;
    case 'day':
      out.small = waiting ? [{ k: 'head', text: head }, ...agentLine] : [...(nextBlock.length ? nextBlock : [{ k: 'head', text: head }]), ...todo.map((t) => ({ ...t, items: t.items.slice(0, 1) }))];
      out.medium = [{ k: 'cols', a: [...(nextBlock.length ? nextBlock : [{ k: 'head', text: head }]), ...agentLine], b: [...todo] }];
      out.large = [...headBlock, ...nextBlock, ...agentLine, { k: 'label', text: 'Still to do' }, ...todo, ...proj, { k: 'hours' }];
      break;
    case 'evening':
      out.small = [{ k: 'head', text: head }, ...(open.length ? todo : sky)];
      out.medium = [{ k: 'cols', a: [...headBlock, ...agentLine], b: [...(open.length ? todo : []), ...sky] }];
      out.large = [...headBlock, ...todo, ...agentLine, ...proj, { k: 'label', text: 'Tomorrow' }, { k: 'hours', items: facts.hours.filter((h) => h.day === 1).map((h) => h.t) }, ...sky];
      break;
    default:
      out.small = [{ k: 'head', text: head }, ...sky];
      out.medium = [{ k: 'cols', a: [{ k: 'head', text: head }], b: [...sky, { k: 'ahead' }] }];
      out.large = [...headBlock, ...sky, { k: 'label', text: 'Tomorrow' }, { k: 'hours', items: facts.hours.filter((h) => h.day === 1).map((h) => h.t) }, { k: 'label', text: 'Coming up' }, { k: 'ahead' }];
  }
  return { head, sub, ...out };
}

/** The board: the model's design where it holds, the rules' elsewhere. */
export function composeDrive(facts, { now = Date.now(), design = null } = {}) {
  const rules = driveRules(facts);
  const board = {
    v: 1,
    kind: 'drive',
    at: Math.round(now / 1000),
    by: 'rules',
    part: facts.part,
    head: rules.head,
    sub: rules.sub,
    n: facts.agents?.n ?? countsOf([]),
    agents: facts.agents?.list ?? [],
  };
  if (design?.head) board.head = clip(design.head, 48);
  if (design && 'sub' in design) board.sub = design.sub ? clip(design.sub, 72) : null;
  let fromModel = 0;
  for (const surface of DRIVE_SURFACES) {
    const designed = design?.[surface] ? fitDrive(design[surface], board, surface, facts) : [];
    const kept = designed.length && designed[0].k === design[surface][0]?.k ? designed : null;
    if (kept) fromModel += 1;
    board[surface] = kept ?? fitDrive(rules[surface], board, surface, facts);
  }
  if (fromModel) board.by = 'model';
  // Good until the next thing on the calendar starts, or the hour turns.
  const nextAt = facts.upcoming.find((h) => h.at > board.at)?.at ?? null;
  const hourOn = (Math.floor(now / 3_600_000) + 1) * 3600;
  board.until = Math.min(nextAt ?? Infinity, hourOn);
  return board;
}

/** The few facts a model designs the drive's board from. */
export function driveBrief(facts, { last = null } = {}) {
  return {
    now: facts.clock,
    part: facts.part,
    ...(facts.stale ? { note: 'The day page is from an earlier day; today’s has not been made yet.' } : {}),
    day: { title: facts.title, greeting: facts.greeting, summary: facts.summary },
    calendar: facts.upcoming.map((h) => ({ t: h.t, at: new Date(h.at * 1000).toISOString(), day: h.day ? 'tomorrow' : 'today' })),
    focus: facts.focus,
    todos: facts.todos.slice(0, 10),
    sky: facts.sky,
    ahead: facts.ahead,
    front: facts.front,
    agents: facts.agents ? { counts: facts.agents.n, head: facts.agents.head, list: facts.agents.list.map((a) => ({ title: a.t, phase: a.ph, ...(a.q ? { question: a.q } : {}) })) } : null,
    projects: facts.projects,
    surfaces: { small: SURFACES.small, medium: SURFACES.medium, large: SURFACES.large },
    ...(last ? { last: { head: last.head, sub: last.sub } } : {}),
  };
}

/** A model's answer for the drive's board, or null. */
export function readDriveDesign(text) {
  const raw = String(text ?? '');
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw);
  const body = fenced ? fenced[1] : raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  try {
    const d = JSON.parse(body);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const out = {};
    if (typeof d.head === 'string') out.head = d.head;
    if (typeof d.sub === 'string' || d.sub === null) out.sub = d.sub;
    for (const s of DRIVE_SURFACES) if (Array.isArray(d[s])) out[s] = d[s];
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

export { DRIVE_SURFACES };

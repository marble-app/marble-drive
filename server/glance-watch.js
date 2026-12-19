// Watches: work the drive keeps an eye on that no chat is doing. A batch of
// runs on other computers, a plan's usage, a long job started from a shell.
// Whatever does that work writes a small file to `.marble/watch/<name>.json`,
// and the agents' board (glance-board.js) shows it beside the agents, so the
// phone's Lock Screen, its Dynamic Island and the Agents widgets carry it
// without the phone knowing anything new: a watch is drawn as an agent is,
// with its line, its bar and its steps.
//
//   {
//     title: 'Phase search runs',          the board's name for it
//     short?: 'Phase runs',                a chip's or a ring's name
//     place?: 'Ai2/AstaUI/Building the Knowledge Base',   where to read more
//     state?: 'work' | 'ask' | 'fail' | 'done' | 'stop',  default 'work'
//     now?: 'PC 5 · Pro 7 · Air 3 running',
//     done?: 212, of?: 640,                how far along: a bar
//     rows?: [{ t: 'PC: 5 of 5 running', s: 'now' }],      up to four
//     since?: unix s,                      when the work started
//     at: unix s,                          when this was written
//     stale?: s,                           how long a line holds (default 600)
//     meter?: 'login:max',                 a usage meter instead of done/of
//   }
//
// A watch that has not been written for longer than `stale` is shown as
// stopped, saying when it last spoke; after two hours more it leaves the
// board. A meter watch reads the drive's own usage reading (agent/usage.js)
// and shows the window nearest its limit as the bar, so the numbers are the
// drive's and never the writer's guess.

import fsp from 'node:fs/promises';
import path from 'node:path';

import { clip, shortName } from './glance-board.js';

const STATES = new Set(['work', 'ask', 'fail', 'done', 'stop']);
const ROW_STATES = new Set(['done', 'now', 'next', 'failed']);
const GONE_AFTER_S = 2 * 3600;
const MAX_FILES = 6;
const MAX_BYTES = 16_384;

const seconds = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n > 10_000_000_000 ? n / 1000 : n);
};

/** The watch files as written, newest first; unreadable ones are skipped. */
export async function readWatchFiles(dir) {
  let names;
  try {
    names = (await fsp.readdir(dir)).filter((n) => n.endsWith('.json') && !n.startsWith('.'));
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    try {
      const file = path.join(dir, name);
      const stat = await fsp.stat(file);
      if (!stat.isFile() || stat.size > MAX_BYTES) continue;
      const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (raw && typeof raw === 'object') out.push({ ...raw, name: name.slice(0, -5) });
    } catch { /* a file being written, or not a watch */ }
  }
  return out.sort((a, b) => (seconds(b.at) ?? 0) - (seconds(a.at) ?? 0)).slice(0, MAX_FILES);
}

/** Does any watch need the usage reading? Saves asking for it when none does. */
export const wantsMeters = (watches) => (watches ?? []).some((w) => typeof w?.meter === 'string' && w.meter);

const WINDOW_NAMES = { '5h': 'the 5-hour window', week: 'the week', fable: 'Fable this week' };

/** A meter's window nearest its limit, as a bar and a line. */
export function meterGlance(meter, { zone = 'America/Los_Angeles', now = Date.now() } = {}) {
  const windows = (Array.isArray(meter?.windows) ? meter.windows : [])
    .filter((w) => w && w.id !== 'fable' && Number.isFinite(Number(w.used)));
  if (!windows.length) return null;
  const top = windows.reduce((a, b) => (Number(b.used) > Number(a.used) ? b : a));
  const used = Math.max(0, Math.min(100, Math.round(Number(top.used))));
  const reset = top.resetsAt ? Date.parse(top.resetsAt) || Number(top.resetsAt) : null;
  let when = null;
  if (reset && reset > now) {
    const sameDay = reset - now < 20 * 3600_000;
    when = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      ...(sameDay ? {} : { weekday: 'short' }),
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(reset));
  }
  const line = `${used}% of ${WINDOW_NAMES[top.id] ?? top.id} used${when ? ` · resets ${when}` : ''}`;
  const rows = windows.slice(0, 3).map((w) => ({
    t: `${w.id === '5h' ? '5 hours' : w.id === 'week' ? 'Week' : w.id}: ${Math.round(Number(w.used))}%`,
    s: w === top ? 'now' : 'next',
  }));
  return { done: used, of: 100, now: line, rows, stale: Boolean(meter?.stale) };
}

/** The watches as the board's agents (glance-board.js `Agent`). */
export function watchEntries(watches, { meters = [], now = Date.now(), zone = 'America/Los_Angeles' } = {}) {
  const nowS = Math.round(now / 1000);
  const byId = new Map((Array.isArray(meters) ? meters : []).filter((m) => m?.id).map((m) => [m.id, m]));
  const out = [];
  for (const w of watches ?? []) {
    const at = seconds(w?.at);
    const title = clip(w?.title, 60);
    if (!at || !title) continue;
    const holds = Math.max(60, Math.min(24 * 3600, Number(w.stale) || 600));
    const quiet = nowS - at;
    if (quiet > holds + GONE_AFTER_S) continue;
    let ph = STATES.has(w.state) ? w.state : 'work';
    const g = { title: clip(title, 40) };
    let line = clip(w.now, 90);
    if (w.meter) {
      const m = meterGlance(byId.get(w.meter), { zone, now });
      if (!m) continue;
      Object.assign(g, { done: m.done, of: m.of, rows: m.rows });
      line = m.now;
    } else {
      const done = Number(w.done);
      const of = Number(w.of);
      if (Number.isFinite(done) && Number.isFinite(of) && of > 0) {
        g.done = Math.max(0, Math.min(Math.round(done), Math.round(of)));
        g.of = Math.round(of);
      }
      const rows = (Array.isArray(w.rows) ? w.rows : [])
        .map((r) => ({ t: clip(r?.t ?? r, 48), s: ROW_STATES.has(r?.s) ? r.s : 'next' }))
        .filter((r) => r.t)
        .slice(0, 4);
      if (rows.length) g.rows = rows;
    }
    if (quiet > holds && (ph === 'work' || ph === 'ask')) {
      // The writer went quiet: say so rather than show old numbers as live.
      ph = 'stop';
      const said = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(new Date(at * 1000));
      line = `No word since ${said}`;
    }
    if (line) g.now = line;
    const entry = {
      id: `watch:${String(w.name ?? title).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 40)}`,
      t: title,
      s: w.short ? clip(w.short, 18) : shortName(title),
      ph,
      w: 1,
    };
    if (w.place) entry.p = clip(String(w.place).split('/').filter(Boolean).slice(-2).join(' › ').replace(/\.mrbl$/, ''), 40);
    if (line) entry.now = line;
    const since = seconds(w.since);
    if (since && (ph === 'work' || ph === 'ask')) entry.st = since;
    entry.up = at;
    entry.g = g;
    out.push(entry);
  }
  return out;
}

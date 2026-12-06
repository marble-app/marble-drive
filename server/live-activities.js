// Live Activities: an agent at work, kept current on a phone's lock screen
// and in its Dynamic Island with the app closed.
//
// The phone starts one when it sees a turn running, and gives the drive the
// token Apple issued for it (POST /drive/push/live). From then on the drive
// pushes the activity's state as the turn moves: each new drawing's glance
// (server/agent/glance.js), the line saying what the agent is doing, a
// question waiting on the person, and, when the turn ends, how it ended.
//
// The state pushed is the app's `AgentActivityAttributes.ContentState`
// (ios/Marble/Glance/AgentActivity.swift), key for key: Apple hands the JSON
// to the activity as it is. Times are Unix seconds.
//
// Apple budgets how often an activity may be woken, so a turn's routine news
// (a new drawing, a new line) is sent at most every fifteen seconds and at
// low priority, the newest state winning; a question and the turn's end go at
// once, at high priority. Kept in `.marble/live-activities.json`.

import fsp from 'node:fs/promises';
import path from 'node:path';

const ROUTINE_MS = 15_000;
/** How long a finished turn stays on the lock screen. */
const LINGER_S = 15 * 60;
/** An activity Apple will have ended by itself after eight hours. */
const MAX_AGE_MS = 8 * 3600_000;

const seconds = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number.isFinite(Number(value)) ? Number(value) : Date.parse(value);
  if (!Number.isFinite(n)) return null;
  return n > 10_000_000_000 ? n / 1000 : n;
};

/** The words of a question an ask puts, for the lock screen. */
export function questionOf(request) {
  const r = request ?? {};
  const q = r.input?.questions?.[0]?.question;
  if (q) return String(q).slice(0, 140);
  if (r.tool === 'ExitPlanMode') return 'Go ahead with the plan?';
  if (r.tool) return `Allow ${String(r.displayName ?? r.tool).split('__').pop().replace(/_/g, ' ')}?`;
  return 'It has a question for you.';
}

/** The activity's state as the app decodes it. */
export function contentState({ state, summary = null, glance = null, question = null, turn = null }) {
  const out = { state };
  const now = summary?.activity ?? null;
  if (now) out.now = String(now).slice(0, 120);
  const started = seconds(summary?.turnStartedAt);
  if (started) out.startedAt = started;
  const drawn = glance ?? summary?.glance ?? null;
  if (drawn) out.glance = drawn;
  if (question) out.question = question;
  if (turn) out.turn = turn;
  return out;
}

/** The body Apple delivers to a Live Activity. */
export function livePayload({ event = 'update', state, at = Date.now(), dismissAt = null, staleAt = null, alert = null }) {
  const aps = { timestamp: Math.floor(at / 1000), event, 'content-state': state };
  if (dismissAt) aps['dismissal-date'] = Math.floor(dismissAt / 1000);
  if (staleAt) aps['stale-date'] = Math.floor(staleAt / 1000);
  // An alert lights the screen and opens the island: a score, a turnover.
  if (alert?.title) aps.alert = { title: String(alert.title).slice(0, 80), body: String(alert.body ?? '').slice(0, 160), sound: 'default' };
  return { aps };
}

/** The push that starts a followed team's game on a phone (server/game-watch.js). */
export function gameStartPayload({ attributes, state, title, body = '', at = Date.now() }) {
  return {
    aps: {
      timestamp: Math.floor(at / 1000),
      event: 'start',
      'attributes-type': 'GameActivityAttributes',
      attributes,
      'content-state': state,
      'stale-date': Math.floor((at + 30 * 60_000) / 1000),
      alert: { title: String(title).slice(0, 80), body: String(body).slice(0, 140) },
    },
  };
}

/** The push that starts the agents' board on a phone (iOS 17.2 and later):
 *  the activity's type and its fixed attributes, its first state, and the
 *  alert Apple requires a start to carry. */
export function startPayload({ state, title, body = '', at = Date.now() }) {
  return {
    aps: {
      timestamp: Math.floor(at / 1000),
      event: 'start',
      'attributes-type': 'AgentsBoardAttributes',
      attributes: { drive: 'Marble' },
      'content-state': state,
      'stale-date': Math.floor((at + 15 * 60_000) / 1000),
      alert: { title: String(title).slice(0, 80), body: String(body).slice(0, 140) },
    },
  };
}

export function createLiveActivities({ dir, apns = null, log = console, now = Date.now }) {
  const file = path.join(dir, 'live-activities.json');
  let list = null;
  let chain = Promise.resolve();
  const queue = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch((err) => log.error?.(`[live] ${err.message}`));
    return next;
  };
  const loaded = async () => {
    if (list) return list;
    try {
      list = JSON.parse(await fsp.readFile(file, 'utf8')).activities ?? [];
    } catch {
      list = [];
    }
    // Apple ends an activity after eight hours; its token is no use after.
    // A start token lasts until the phone gives a new one.
    list = list.filter((a) => a.kind === 'start' || a.kind === 'game-start' || now() - (a.since ?? 0) < MAX_AGE_MS);
    return list;
  };
  const save = () => queue(async () => {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file, `${JSON.stringify({ activities: list }, null, 2)}\n`);
  });

  async function send(conversation, body, priority) {
    return sendTo((a) => !a.kind && a.conversation === conversation, body, priority);
  }

  async function sendTo(which, body, priority) {
    if (!apns?.live) return;
    const mine = (await loaded()).filter(which);
    let changed = false;
    for (const activity of mine) {
      const r = await apns.live(activity, body, priority);
      if (r.gone) {
        list = list.filter((a) => a.token !== activity.token);
        changed = true;
      } else if (r.ok && activity.env !== r.env) {
        activity.env = r.env;
        changed = true;
      }
    }
    if (changed) await save();
  }

  return {
    get pushing() {
      return Boolean(apns?.live);
    },

    /** A token from the phone: an activity's own (one conversation's, the
     *  agents' board's with `kind: 'board'`, a game's with `kind: 'game'`
     *  and its `event`), or, with `kind: 'start'` / `'game-start'`, the
     *  token that lets the drive start the board's or a game's activity by
     *  push. */
    async register({ token, conversation = null, turn = null, env = 'production', kind = 'conversation', device = null, event = null } = {}) {
      if (!token || typeof token !== 'string' || !/^[0-9a-f]{16,512}$/i.test(token)) throw new Error('a Live Activity needs its push token');
      if (kind === 'game' && (!event || typeof event !== 'string')) throw new Error('a game’s Live Activity names its game');
      if (!['board', 'start', 'game', 'game-start'].includes(kind) && (!conversation || typeof conversation !== 'string')) throw new Error('a Live Activity belongs to a conversation');
      await loaded();
      const where = env === 'sandbox' ? 'sandbox' : 'production';
      list = list.filter((a) => a.token !== token);
      if (kind === 'start' || kind === 'game-start') {
        // One start token per phone: a new one replaces the one before it from the same server.
        const phone = typeof device === 'string' && device ? device.slice(0, 64) : null;
        if (phone) list = list.filter((a) => !(a.kind === kind && a.device === phone));
        list.push({ token, kind, env: where, since: now(), ...(phone ? { device: phone } : {}) });
      } else if (kind === 'game') {
        list.push({ token, kind: 'game', event: event.slice(0, 32), env: where, since: now() });
      } else if (kind === 'board') {
        list.push({ token, kind: 'board', env: where, since: now() });
      } else {
        list.push({ token, conversation, turn, env: where, since: now() });
      }
      await save();
      return { ok: true, pushing: Boolean(apns?.live) };
    },

    /** Whether a board activity is showing that the drive can reach. */
    async hasBoard() {
      return (await loaded()).some((a) => a.kind === 'board');
    },

    /** The agents' board, to every board activity. */
    async updateBoard(state, { urgent = false } = {}) {
      await sendTo((a) => a.kind === 'board', livePayload({ state: { board: state }, at: now(), staleAt: now() + 15 * 60_000 }), urgent ? 10 : 5);
    },

    async endBoard(state) {
      await sendTo((a) => a.kind === 'board', livePayload({ event: 'end', state: { board: state }, at: now(), dismissAt: now() + 60_000 }), 10);
      await loaded();
      list = list.filter((a) => a.kind !== 'board');
      await save();
    },

    /** Starts the board's activity on every phone that gave a start token. */
    async startBoard(state, { title = 'Agents at work', body = null } = {}) {
      const payload = startPayload({ state: { board: state }, title, body: body ?? state.head ?? '', at: now() });
      await sendTo((a) => a.kind === 'start', payload, 10);
    },

    /** Whether the phone gave a token for this game's activity. */
    async hasGame(event) {
      return (await loaded()).some((a) => a.kind === 'game' && a.event === event);
    },

    /** A play, to every activity showing this game; a score or a turnover
     *  at high priority with its alert, anything else at low. */
    async updateGame(event, state, { urgent = false, alert = null } = {}) {
      await sendTo((a) => a.kind === 'game' && a.event === event, livePayload({ state, at: now(), staleAt: now() + 20 * 60_000, alert }), urgent ? 10 : 5);
    },

    /** The final: shown for an hour on the Lock Screen, then gone. */
    async endGame(event, state, alert = null) {
      await sendTo((a) => a.kind === 'game' && a.event === event, livePayload({ event: 'end', state, at: now(), dismissAt: now() + 60 * 60_000, alert }), 10);
      await loaded();
      list = list.filter((a) => !(a.kind === 'game' && a.event === event));
      await save();
    },

    /** Starts a game's activity on every phone that gave a game start token. */
    async startGame(attributes, state, { title, body = '' } = {}) {
      await sendTo((a) => a.kind === 'game-start', gameStartPayload({ attributes, state, title, body, at: now() }), 10);
    },

    async unregister(token) {
      await loaded();
      const before = list.length;
      list = list.filter((a) => a.token !== token);
      if (list.length !== before) await save();
      return before !== list.length;
    },

    async watched(conversation) {
      return (await loaded()).some((a) => a.conversation === conversation);
    },

    /** Routine news (a drawing, a line) is collapsed; asks and ends are not. */
    async update(conversation, state, { urgent = false } = {}) {
      await send(conversation, livePayload({ state, at: now(), staleAt: now() + 10 * 60_000 }), urgent ? 10 : 5);
    },

    async end(conversation, state) {
      await send(conversation, livePayload({ event: 'end', state, at: now(), dismissAt: now() + LINGER_S * 1000 }), 10);
      await loaded();
      const before = list.length;
      list = list.filter((a) => a.kind || a.conversation !== conversation);
      if (list.length !== before) await save();
    },
  };
}

/** Hears the agents' events (as notice-taps.js does) and keeps the
 *  conversations' Live Activities current. */
export function createLiveTaps({ live, log = console, now = Date.now, routineMs = ROUTINE_MS }) {
  const pending = new Map(); // conversation → { timer, state, lastAt }
  const asking = new Map(); // conversation → question

  function routine(conversation, state) {
    const slot = pending.get(conversation) ?? { timer: null, state: null, lastAt: 0 };
    pending.set(conversation, slot);
    slot.state = state;
    if (slot.timer) return;
    const wait = Math.max(0, routineMs - (now() - slot.lastAt));
    slot.timer = setTimeout(() => {
      slot.timer = null;
      slot.lastAt = now();
      live.update(conversation, slot.state).catch((err) => log.error?.(`[live] ${err.message}`));
    }, wait);
    slot.timer.unref?.();
  }

  function urgent(conversation, state) {
    const slot = pending.get(conversation);
    if (slot?.timer) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
    if (slot) slot.lastAt = now();
    live.update(conversation, state, { urgent: true }).catch((err) => log.error?.(`[live] ${err.message}`));
  }

  return {
    event(conversationId, event, summary) {
      if (!event?.turn || typeof event.type !== 'string' || !live.pushing) return;
      const question = asking.get(conversationId) ?? null;
      switch (event.type) {
        case 'turn.completed':
        case 'turn.failed':
        case 'turn.cancelled':
        case 'turn.interrupted': {
          const slot = pending.get(conversationId);
          if (slot?.timer) clearTimeout(slot.timer);
          pending.delete(conversationId);
          asking.delete(conversationId);
          const ended = { 'turn.completed': 'done', 'turn.failed': 'failed' }[event.type] ?? 'stopped';
          const state = contentState({ state: ended, summary: { ...summary, activity: event.type === 'turn.failed' ? (event.error ?? summary?.activity) : summary?.activity }, turn: event.turn });
          live.end(conversationId, state).catch((err) => log.error?.(`[live] ${err.message}`));
          return;
        }
        case 'progress.drawn':
        case 'tool.call':
        case 'ops.applied':
        case 'document.changed':
        case 'text':
          routine(conversationId, contentState({ state: question ? 'asking' : 'working', summary, glance: event.glance ?? null, question, turn: event.turn }));
          return;
        default:
      }
    },

    ask(kind, payload, meta = null) {
      const conversation = payload?.conversation;
      if (!conversation || !live.pushing) return;
      if (kind === 'ask') {
        const question = questionOf(payload.request);
        asking.set(conversation, question);
        urgent(conversation, contentState({ state: 'asking', summary: meta, question, turn: payload.turn ?? null }));
      } else if (kind === 'ask.resolved') {
        asking.delete(conversation);
        urgent(conversation, contentState({ state: 'working', summary: meta, turn: payload.turn ?? null }));
      }
    },
  };
}

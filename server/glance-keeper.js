// Keeps the phone's two boards current: the agents' (glance-board.js) and
// the drive's (glance-drive.js).
//
// The agents' board is recomposed whenever an agent's events say something
// changed, a moment after the burst; when the shape of the work changes (an
// agent starts, asks, finishes), the small model is asked for a new design,
// at most once every `designGapMs`, and the board wears it once it comes
// back. Each new board is pushed to the phone's one Live Activity for the
// agents (live-activities.js), routine news at most every fifteen seconds and
// questions and endings at once; when the work starts again with no activity
// showing, the phone is asked to start one by push.
//
// The drive's board is composed when a phone asks for it. Its design is
// asked of a model at most every `driveGapMs`, sooner when the day's page or
// the agents' shape changed; until it comes back the rules' board stands.
// Neither board ever waits on a model: a slow or missing model only means the
// rules' design for a little longer.

import fsp from 'node:fs/promises';
import path from 'node:path';

import { PLUGIN_DIR } from './agent/skills.js';
import { agentEntries, composeBoard, designBrief, lockState, readDesign, shapeOf } from './glance-board.js';
import { composeDrive, driveBrief, driveFacts, readDriveDesign } from './glance-drive.js';

export const BOARD_SKILL = path.join(PLUGIN_DIR, 'skills', 'glance-boards', 'SKILL.md');

export async function readBoardSkill(file = BOARD_SKILL) {
  const text = await fsp.readFile(file, 'utf8');
  return text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim();
}

const live = (board) => (board?.n?.ask ?? 0) + (board?.n?.work ?? 0) > 0;

/** A summary worth keeping in mind for the board: anything that could be on
 *  it now or soon. */
const keepable = (s, at) => s && !s.archived && (s.running || s.asking || s.needsReview || at - (s.lastFinishedAt ?? s.updatedAt ?? 0) < 24 * 3600_000);

export function createGlanceKeeper({
  readAll,
  openAsks = () => [],
  fullEveryMs = 15 * 60_000,
  readDay = async () => null,
  readProjects = async () => null,
  readWatches = async () => [],
  design = null,
  designDrive = null,
  skill = readBoardSkill,
  activities = null,
  zone = 'America/Los_Angeles',
  log = console,
  now = Date.now,
  settleMs = 1_200,
  designGapMs = 45_000,
  driveGapMs = 40 * 60_000,
  routineMs = 15_000,
  lingerMs = 15 * 60_000,
}) {
  let board = null;
  let entries = [];
  let designed = null; // { shape, value }
  let tried = null; // the shape last asked about, answered or not
  let designing = null;
  let lastDesignAt = 0;
  let designTimer = null;
  let settleTimer = null;
  let pushTimer = null;
  let lastPushAt = 0;
  let pushedLive = false;
  let endTimer = null;
  let urgentPending = false;
  let drive = null; // { board, designed: { key, value, at }, designing }
  let driveDesigning = null;
  // Every conversation that could be on the board, as its summary was last
  // published; read whole once, and again now and then for what was missed.
  const known = new Map();
  let fullAt = 0;
  let reading = null;

  async function summaries() {
    if (!fullAt || now() - fullAt > fullEveryMs) {
      reading ??= (async () => {
        const all = await readAll();
        if (!all) return;
        known.clear();
        for (const s of all) if (keepable(s, now())) known.set(s.id, s);
        fullAt = now();
      })().finally(() => { reading = null; });
      await reading;
    }
    return [...known.values()];
  }

  async function compose() {
    // A drive whose agents are not up (or not on this host) has none to show.
    const list = await summaries();
    const extra = await readWatches().catch((err) => {
      log.error?.(`[glance] watches: ${err.message}`);
      return [];
    });
    entries = agentEntries(list, openAsks() ?? [], { now: now(), extra });
    const shape = shapeOf(entries);
    const next = composeBoard(entries, { now: now(), design: designed?.shape === shape ? designed.value : null });
    const changed = !board || JSON.stringify({ ...next, at: 0 }) !== JSON.stringify({ ...board, at: 0 });
    board = next;
    if (design && designed?.shape !== shape && tried !== shape) scheduleDesign();
    return changed ? board : null;
  }

  function scheduleDesign() {
    if (!design || designing || designTimer) return;
    const wait = Math.max(0, designGapMs - (now() - lastDesignAt));
    designTimer = setTimeout(() => {
      designTimer = null;
      runDesign().catch((err) => log.error?.(`[glance] design: ${err.message}`));
    }, wait);
    designTimer.unref?.();
  }

  async function runDesign() {
    if (designing) return designing;
    const shape = shapeOf(entries);
    if (designed?.shape === shape || tried === shape || !entries.length) return null;
    tried = shape;
    lastDesignAt = now();
    designing = (async () => {
      const system = await skill();
      const prompt = [
        'Design the agents’ board for the phone. The agents, as of now:',
        '```json',
        JSON.stringify(designBrief(entries, { now: now(), zone, last: board }), null, 1),
        '```',
        'Answer with the design as one JSON object (mode, focus, head, short, lock, island, small, medium, large), nothing else.',
        'Every name, number and state you write must be in the facts above; say nothing about an agent that they do not say.',
      ].join('\n');
      const text = await design({ system, prompt });
      const value = readDesign(text);
      if (!value) return null;
      // The work may have moved on while the model thought; a design for an
      // older shape waits for the next.
      designed = { shape, value };
      return value;
    })();
    try {
      const value = await designing;
      if (value) await refresh({ reason: 'design' });
    } finally {
      designing = null;
      const shape2 = shapeOf(entries);
      if (shape2 !== designed?.shape && shape2 !== tried) scheduleDesign();
    }
    return null;
  }

  async function push(urgent) {
    if (!activities?.pushing) return;
    const state = lockState(board);
    const isLive = live(board);
    clearTimeout(endTimer);
    endTimer = null;
    if (isLive && !pushedLive && !(await activities.hasBoard())) {
      // The work started with nothing on the Lock Screen: ask the phone to start it.
      await activities.startBoard(state, { title: board.head ?? 'Agents at work' });
    } else {
      await activities.updateBoard(state, { urgent });
    }
    if (!isLive && pushedLive) {
      // Finished work stays a while, then goes.
      endTimer = setTimeout(() => {
        endTimer = null;
        if (!live(board)) activities.endBoard(lockState(board)).catch((err) => log.error?.(`[glance] ${err.message}`));
      }, lingerMs);
      endTimer.unref?.();
    }
    pushedLive = isLive;
    lastPushAt = now();
  }

  function schedulePush(urgent) {
    urgentPending = urgentPending || urgent;
    if (pushTimer && !urgent) return;
    clearTimeout(pushTimer);
    const wait = urgentPending ? 0 : Math.max(0, routineMs - (now() - lastPushAt));
    pushTimer = setTimeout(() => {
      pushTimer = null;
      const u = urgentPending;
      urgentPending = false;
      push(u).catch((err) => log.error?.(`[glance] push: ${err.message}`));
    }, wait);
    pushTimer.unref?.();
  }

  async function refresh({ urgent = false } = {}) {
    const wasLive = live(board);
    const changed = await compose();
    if (changed) schedulePush(urgent || wasLive !== live(board));
    return board;
  }

  function poke({ urgent = false } = {}) {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      refresh({ urgent }).catch((err) => log.error?.(`[glance] ${err.message}`));
    }, urgent ? Math.min(150, settleMs) : settleMs);
    settleTimer.unref?.();
  }

  return {
    /** A summary or an ask the agents' hub published (hub.watch). */
    hear(summary, event = {}) {
      if (summary?.id) {
        const before = known.get(summary.id);
        if (keepable(summary, now())) known.set(summary.id, summary);
        else known.delete(summary.id);
        const moved = !before || before.running !== summary.running || before.asking !== summary.asking || before.needsReview !== summary.needsReview;
        poke({ urgent: moved && (summary.asking || before?.running !== summary.running) });
      } else if (event.type === 'ask' || event.type === 'ask.resolved') {
        poke({ urgent: true });
      }
    },

    /** Something happened in a conversation: look again once the burst settles. */
    poke,

    /** The agents' board as it stands; composed afresh when it is old. */
    async agents({ fresh = false } = {}) {
      if (!board || fresh || now() / 1000 - board.at > 20) await refresh();
      return board;
    },

    /** The drive's board, with the model's newest design when it holds. */
    async drive({ wait = 0 } = {}) {
      const agentsBoard = await this.agents();
      const [day, projects] = await Promise.all([readDay().catch(() => null), readProjects().catch(() => null)]);
      const facts = driveFacts({ day, agents: agentsBoard, projects, now: now(), zone });
      // A new day, a changed page, new projects or a new shape of work is
      // worth a new design; the hour turning is worth one now and then.
      const key = JSON.stringify([day?.date, day?.modified ?? null, facts.part, shapeOf(entries), projects?.at ?? null]);
      const old = drive?.designed;
      const due = designDrive && (!old || (old.key !== key && now() - old.at > 10 * 60_000) || now() - old.at > driveGapMs);
      if (due && !driveDesigning) {
        driveDesigning = (async () => {
          const system = await skill();
          const prompt = [
            'Design the drive’s board for the phone’s Home Screen. What the drive knows, as of now:',
            '```json',
            JSON.stringify(driveBrief(facts, { last: drive?.board ?? null }), null, 1),
            '```',
            'Answer with the design as one JSON object (head, sub, small, medium, large), nothing else.',
            'Every name, time, number and condition you write must be in the facts above: no weather, event or deadline they do not give.',
          ].join('\n');
          const value = readDriveDesign(await designDrive({ system, prompt }));
          drive = { ...(drive ?? {}), designed: value ? { key, value, at: now() } : { key, value: old?.value ?? null, at: now() } };
        })().catch((err) => log.error?.(`[glance] drive design: ${err.message}`)).finally(() => { driveDesigning = null; });
      }
      if (wait && driveDesigning) {
        await Promise.race([driveDesigning, new Promise((resolve) => setTimeout(resolve, wait).unref?.())]);
      }
      const value = drive?.designed?.value ?? null;
      const composed = composeDrive(facts, { now: now(), design: value });
      drive = { ...(drive ?? {}), board: composed };
      return composed;
    },

    /** For tests: wait for a design in flight. */
    async settled() {
      await designing;
      await driveDesigning;
    },

    stop() {
      for (const t of [designTimer, settleTimer, pushTimer, endTimer]) clearTimeout(t);
    },
  };
}

// What one element has been, and going back to it: `GET /element` (Marble 0.4,
// docs/LANGUAGE.md, "State, undo and versions").
//
// Marble's own host keeps the document before every batch, so an element's
// versions are the moments its slice of those copies changed. The drive keeps
// a copy every few minutes of typing (server/store/fs-store.js) and every
// batch's ops in between (server/oplog.js), which together say the same thing:
// the worker (server/element-worker.js) plays the ops on from each copy, and
// Marble's own code says what the versions are and how to go back.
//
// The work is done in a worker, one at a time, because it reads old copies of
// the whole document: with an 11 MB page that is seconds of parsing and
// hundreds of megabytes, which the host's own thread and heap must not carry.
// The worker has a time and a memory of its own, and is gone when it answers.

import { Worker } from 'node:worker_threads';

import { docKey } from './paths.js';

const WAITING_MAX = 8;
const HINTS = 2000;

const envNumber = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 && process.env[name] !== '' ? n : fallback;
};

const fail = (status, message, reason) => Object.assign(new Error(message), { status, reason });

/** `ask({ docPath, source, id, sha, plan })` → `{ versions }`, `{ html }`, or
 *  `{ ops, undo, returned, kept }`. `nameOf(client)` puts a name to an agent. */
export function createElementPast({ root, marbleDir, nameOf = async () => null }) {
  let tail = Promise.resolve();
  let waiting = 0;
  // A version between two kept copies → the copy it is played on from, so
  // going back to one just listed does not search for it.
  const hints = new Map();

  function run(job) {
    const heap = envNumber('MARBLE_ELEMENT_HEAP_MB', 1024);
    const ms = envNumber('MARBLE_ELEMENT_MS', 8000);
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./element-worker.js', import.meta.url), {
        workerData: { ...job, root, marbleDir, ms },
        env: { MARBLE_APPS: root },
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: heap },
      });
      // The worker stops looking further back at `ms`. This is for one step
      // that takes far longer than it should.
      const clock = setTimeout(() => {
        worker.terminate();
        reject(fail(503, 'looking back took too long on this page', 'too-long'));
      }, ms * 4);
      const done = (settle, value) => {
        clearTimeout(clock);
        worker.terminate();
        settle(value);
      };
      worker.once('message', (said) => (said.error ? done(reject, fail(said.status ?? 422, said.error, 'refused')) : done(resolve, said.answer)));
      worker.once('error', (err) => done(reject, err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? fail(413, 'this page is too large to look back through', 'too-large') : err));
      worker.once('exit', () => done(reject, fail(500, 'looking back stopped early', 'internal')));
    });
  }

  async function ask({ docPath, source, id, sha = null, plan = false }) {
    if (waiting >= WAITING_MAX) throw fail(503, 'too many pages are looking back at once; try again', 'busy');
    waiting += 1;
    const key = docKey(docPath);
    const turn = tail.then(() => run({ docPath, key, source, id, sha, plan, hint: hints.get(`${key} ${sha}`) ?? null }));
    tail = turn.catch(() => {});
    let answer;
    try {
      answer = await turn;
    } finally {
      waiting -= 1;
    }
    if (!answer.versions) return answer;
    for (const [at, from] of Object.entries(answer.hints)) {
      hints.delete(`${key} ${at}`);
      hints.set(`${key} ${at}`, from);
    }
    while (hints.size > HINTS) hints.delete(hints.keys().next().value);
    const names = new Map();
    for (const client of new Set(answer.versions.flatMap((v) => v.by))) {
      // A chat is known by its id, a tool's agent by the name it gave.
      if (!/^agent:[0-9a-f]{12}$/.test(client)) continue;
      const name = String((await nameOf(client).catch(() => null)) ?? '').replace(/[^\p{L}\p{M}\p{N}_ .-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
      names.set(client, name ? `agent:${name}` : 'agent');
    }
    const versions = answer.versions.map((v) => ({ ...v, by: [...new Set(v.by.map((who) => names.get(who) ?? who))] }));
    return { versions, ...(answer.more ? { more: true } : {}) };
  }

  return { ask };
}

// What the drive tells the owner's phone: a chat answered, an agent is waiting
// on you, a scheduled run changed a page, the day's page is ready.
//
// One list of notices, newest last, kept in `.marble/notices.json` so a phone
// that was off can read what it missed (GET /drive/notices?since=). Each new
// notice is also announced on the agents' feed (`event: notice` on
// /agent/events?all=1), which an open app is already listening to, and pushed
// through Apple (server/apns.js) to every phone that registered for its kind.
// An ask's notice is taken down again once it is answered (`notice.retract`
// on the feed, a silent push to the phones).
//
// What makes a notice is in app.js, at the three places the drive already
// knows: a turn ending, an ask opening, the day's run ending. This file only
// keeps, dedupes and delivers.
//
// Phones: `.marble/push-devices.json`, one entry per device token, each with
// the kinds it wants. A token Apple says is dead is dropped.

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const KINDS = ['reply', 'ask', 'scheduled', 'today'];
const KEEP = 200;
const KEEP_DEVICES = 20;

async function readList(file, field) {
  try {
    const raw = JSON.parse(await fsp.readFile(file, 'utf8'));
    return Array.isArray(raw?.[field]) ? raw[field] : [];
  } catch {
    return [];
  }
}

async function writeList(file, field, list) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  await fsp.writeFile(tmp, JSON.stringify({ [field]: list }, null, 1));
  await fsp.rename(tmp, file);
}

/** Up to `n` characters, cut at a word, with an ellipsis when cut. */
export function clip(text, n = 180) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.—-]+$/, '')}…`;
}

/** A reply as a notification shows it: its first lines, without markdown's marks. */
export function plainReply(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)(?=\S)([^*_~]+?)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim();
}

const cleanKinds = (kinds) => {
  const out = {};
  for (const kind of KINDS) out[kind] = kinds && typeof kinds === 'object' && kind in kinds ? Boolean(kinds[kind]) : true;
  return out;
};

/** `announce(event, payload)` says `notice` and `notice.retract` on the agents' feed. */
export function createNotices({ dir, apns = null, announce = () => {}, log = console, now = Date.now }) {
  const noticesFile = path.join(dir, 'notices.json');
  const devicesFile = path.join(dir, 'push-devices.json');
  let notices = null;
  let devices = null;
  // Writes in order, one at a time; a burst of notices is a few small writes.
  let chain = Promise.resolve();
  const queue = (fn) => {
    const next = chain.then(fn, fn);
    chain = next.catch((err) => log.error?.(`[notices] ${err.message}`));
    return next;
  };

  const loaded = async () => {
    notices ??= await readList(noticesFile, 'notices');
    devices ??= await readList(devicesFile, 'devices');
  };

  async function deliver(notice) {
    if (!apns) return;
    const wanting = devices.filter((d) => d.kinds?.[notice.kind] !== false);
    if (!wanting.length) return;
    let changed = false;
    for (const device of wanting) {
      const r = await apns.send(device, notice);
      if (r.gone) {
        devices = devices.filter((d) => d.token !== device.token);
        changed = true;
        log.info?.(`[notices] forgot a phone Apple no longer knows (${device.name ?? device.token.slice(0, 8)})`);
      } else if (r.ok && device.env !== r.env) {
        device.env = r.env;
        changed = true;
      }
    }
    if (changed) await queue(() => writeList(devicesFile, 'devices', devices));
  }

  return {
    /** Whether phones can hear with the app closed. */
    get pushing() {
      return Boolean(apns);
    },

    /**
     * Keep a notice, tell the open apps, push it to the phones. `key` makes
     * it once-only: a second notice with the same key is dropped (an ask
     * announced twice, the day's page finishing twice). Returns the notice,
     * or null when it was a repeat.
     */
    async add({ kind, title, subtitle = null, body = '', route = null, thread = null, key = null, category = null, ask = null }) {
      if (!KINDS.includes(kind) || !title) return null;
      await loaded();
      if (key && notices.some((n) => n.key === key)) return null;
      const notice = {
        id: crypto.randomUUID(),
        at: now(),
        kind,
        title: clip(title, 90),
        ...(subtitle ? { subtitle: clip(subtitle, 90) } : {}),
        body: clip(body, 240),
        route,
        thread: thread ?? kind,
        ...(key ? { key } : {}),
        // `permission` and `question` are the phone's notification
        // categories: a permission carries Allow and Deny, answered with `ask`.
        ...(category ? { category } : {}),
        ...(ask ? { ask } : {}),
      };
      notices = [...notices, notice].slice(-KEEP);
      await queue(() => writeList(noticesFile, 'notices', notices));
      try {
        announce('notice', notice);
      } catch (err) {
        log.error?.(`[notices] ${err.message}`);
      }
      deliver(notice).catch((err) => log.error?.(`[notices] ${err.message}`));
      return notice;
    },

    /**
     * The notice with this key no longer stands (an ask answered): kept, but
     * marked, said on the feed, and taken off the phones' lock screens with a
     * silent push. Returns the notice, or null when there was none to take down.
     */
    async retract(key) {
      await loaded();
      const notice = notices.find((n) => n.key === key);
      if (!notice || notice.retractedAt) return null;
      notice.retractedAt = now();
      await queue(() => writeList(noticesFile, 'notices', notices));
      try {
        announce('notice.retract', { id: notice.id, key, ...(notice.ask ? { ask: notice.ask } : {}) });
      } catch (err) {
        log.error?.(`[notices] ${err.message}`);
      }
      if (apns?.retract) {
        (async () => {
          for (const device of devices.filter((d) => d.kinds?.[notice.kind] !== false)) await apns.retract(device, notice);
        })().catch((err) => log.error?.(`[notices] ${err.message}`));
      }
      return notice;
    },

    /** Notices after `since` (ms), oldest first, at most `limit`. */
    async list({ since = 0, limit = 50 } = {}) {
      await loaded();
      const after = notices.filter((n) => n.at > (Number(since) || 0));
      return after.slice(-Math.max(1, Math.min(KEEP, Number(limit) || 50)));
    },

    /** A phone says where to reach it and what it wants to hear. */
    async register({ token, env = 'production', topic = null, kinds = null, name = null }) {
      const clean = String(token ?? '').trim().toLowerCase();
      if (!/^[0-9a-f]{32,200}$/.test(clean)) throw new Error('a device token is hex');
      await loaded();
      const known = devices.find((d) => d.token === clean);
      const device = {
        token: clean,
        env: env === 'sandbox' ? 'sandbox' : 'production',
        ...(topic ? { topic: String(topic).slice(0, 200) } : {}),
        kinds: cleanKinds(kinds ?? known?.kinds),
        name: name ? String(name).slice(0, 80) : known?.name ?? null,
        addedAt: known?.addedAt ?? now(),
        seenAt: now(),
      };
      devices = [...devices.filter((d) => d.token !== clean), device].slice(-KEEP_DEVICES);
      await queue(() => writeList(devicesFile, 'devices', devices));
      return { ...device, pushing: Boolean(apns) };
    },

    async unregister(token) {
      await loaded();
      const clean = String(token ?? '').trim().toLowerCase();
      const before = devices.length;
      devices = devices.filter((d) => d.token !== clean);
      if (devices.length !== before) await queue(() => writeList(devicesFile, 'devices', devices));
      return before !== devices.length;
    },

    async devices() {
      await loaded();
      return devices.map(({ token, ...rest }) => ({ ...rest, token: `${token.slice(0, 8)}…` }));
    },

    /** Everything written so far is on disk (tests). */
    settled: () => chain,
  };
}

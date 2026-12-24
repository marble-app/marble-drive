// Screenshots a reply may show.
//
// An agent that built something looks at it in its browser, and the picture it
// looked at is the best answer to "what is different now". So each one its
// browser takes is kept in the conversation's workspace while the turn runs,
// under a name the agent is given with it (`shot:<conversation>/t3-2.png`). A
// reply that shows one names it in an <img>, and the chat asks the drive for it
// by the same door as any other picture (/agent/picture). When the turn ends,
// the ones its replies show move in beside the conversation, and the rest are
// deleted: a long turn takes dozens and shows one or two.

import fsp from 'node:fs/promises';
import path from 'node:path';

const NAME = /^shot:([\w-]{1,80})\/(t\d{1,6}-\d{1,4}\.png)$/;
const IN_TEXT = /shot:([\w-]{1,80})\/(t\d{1,6}-\d{1,4}\.png)/g;

/** `shot:<conversation>/<file>` → its two halves, or null. */
export function readShot(address) {
  const m = NAME.exec(String(address ?? ''));
  return m ? { conversation: m[1], file: m[2] } : null;
}

/** The files a reply shows, of one conversation. */
export function shotsIn(text, conversation) {
  return [...new Set([...String(text ?? '').matchAll(IN_TEXT)].filter((m) => m[1] === conversation).map((m) => m[2]))];
}

export function createShots({ dir, workdir, log = console }) {
  const taken = (conversation) => path.join(workdir, conversation, 'shots');
  const kept = (conversation) => path.join(dir, conversation, 'shots');
  /** What this turn's replies have shown so far. */
  const shown = new Map();

  return {
    /** What the browser of a turn is told: where to put them, and the name
     *  each address starts with. */
    env(turn) {
      return {
        MARBLE_BROWSER_SHOTS: taken(turn.conversationId),
        MARBLE_BROWSER_SHOT_NAME: `shot:${turn.conversationId}/t${turn.n}`,
      };
    },

    /** A reply of a running turn. */
    said(turn, text) {
      const files = shotsIn(text, turn.conversationId);
      if (files.length) shown.set(turn.id, new Set([...(shown.get(turn.id) ?? []), ...files]));
    },

    /** The turn is over: keep what was shown, delete the rest of its own. */
    async end(turn) {
      const files = shown.get(turn.id) ?? new Set();
      shown.delete(turn.id);
      const from = taken(turn.conversationId);
      const mine = (await fsp.readdir(from).catch(() => [])).filter((name) => name.startsWith(`t${turn.n}-`));
      for (const name of mine) {
        try {
          if (files.has(name)) {
            await fsp.mkdir(kept(turn.conversationId), { recursive: true });
            await fsp.copyFile(path.join(from, name), path.join(kept(turn.conversationId), name));
          }
          await fsp.rm(path.join(from, name), { force: true });
        } catch (err) {
          log.warn?.(`[shots] ${err.message}`);
        }
      }
    },

    /** The bytes, or null when there is no such shot. */
    async read(address) {
      const shot = readShot(address);
      if (!shot) return null;
      for (const at of [kept, taken]) {
        const body = await fsp.readFile(path.join(at(shot.conversation), shot.file)).catch(() => null);
        if (body) return body;
      }
      return null;
    },

    async serve(res, address) {
      const body = await this.read(address);
      if (!body) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('no such screenshot');
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': body.length,
        'Cache-Control': 'private, max-age=604800, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      });
      return res.end(body);
    },
  };
}

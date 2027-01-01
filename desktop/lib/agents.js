// What the drive's chats are doing, for the dots on the tabs (Marble around
// Home, stage 3): one stream for the whole app, not one per page.
//
// The drive lists its conversations at GET /agent/conversations and tells of
// every change on GET /agent/events?all=1 (an event stream: `summary`, `ask`
// and `ask.resolved`). A chat is at a tab when the tab shows its file in
// Chats/ (`file`, server/agent/chat-files.js) or the app it works on
// (`target`). Home takes no chat by its target, since every chat asked there
// names Home as its target; it counts the chats that wait on you and are open
// in no tab.
//
// The stream carries a tab id of the app's own and says it is in use while
// the Mac is (POST /tab/alive): a stream nobody has said that of is closed by
// the drive after a while (server/streams.js), and is opened again here once
// someone is at the Mac. When it ends otherwise, it opens again after a wait
// that doubles, up to five minutes, so a drive that keeps refusing it isn't
// asked over and over.

const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { ownName } = require('./own-pages');

const ALIVE_MS = 4 * 60_000;
const IDLE_MS = 10 * 60_000;
const RETRY_MS = 5_000;
const RETRY_MAX_MS = 5 * 60_000;

class AgentWatch extends EventEmitter {
  /** `fetch(url, init)` reaches the drive with its key; `idle()` is how long
   *  the Mac has been left, in seconds (powerMonitor.getSystemIdleTime). */
  constructor({ origin, fetch, idle = () => 0, log = () => {} }) {
    super();
    this.origin = origin;
    this.fetch = fetch;
    this.idle = idle;
    this.log = log;
    this.tab = `mac-${crypto.randomBytes(6).toString('hex')}`;
    this.convs = new Map();
    this.asks = new Map();
    this.wait = RETRY_MS;
    this.abort = null;
    this.timer = null;
    this.beat = null;
    this.stopped = true;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.beat = setInterval(() => this.alive(), ALIVE_MS);
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.beat);
    this.abort?.abort();
    this.abort = null;
  }

  /** The drive changed (another drive, signed in or out): start over. */
  restart() {
    this.stop();
    this.convs.clear();
    this.asks.clear();
    this.emit('changed');
    this.wait = RETRY_MS;
    if (this.origin()) this.start();
  }

  /** Someone is at the Mac: the drive hears so, and a stream it closed opens. */
  async alive() {
    if (this.stopped || !this.origin()) return;
    if (this.idle() * 1000 > IDLE_MS) return;
    try {
      await this.fetch(`${this.origin()}/tab/alive`, {
        method: 'POST',
        // The drive takes a change only from its own pages and apps.
        headers: { 'Content-Type': 'application/json', Origin: this.origin() },
        body: JSON.stringify({ tab: this.tab, page: 'Marble for Mac' }),
      });
    } catch {
      // Not reachable: the stream's own retry finds out when it is.
    }
    if (!this.abort && !this.timer) this.connect();
  }

  later() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      // Nobody at the Mac: nothing to draw dots for. alive() opens it again.
      if (this.idle() * 1000 > IDLE_MS) return;
      this.connect();
    }, this.wait);
    this.wait = Math.min(this.wait * 2, RETRY_MAX_MS);
  }

  async connect() {
    const origin = this.origin();
    if (this.stopped || !origin || this.abort) return;
    const abort = new AbortController();
    this.abort = abort;
    try {
      await this.fetch(`${origin}/tab/alive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ tab: this.tab, page: 'Marble for Mac' }),
        signal: abort.signal,
      }).catch(() => null);
      const listed = await this.fetch(`${origin}/agent/conversations`, { signal: abort.signal });
      if (!listed.ok) throw new Error(`conversations answered ${listed.status}`);
      const list = await listed.json();
      this.convs.clear();
      for (const c of Array.isArray(list) ? list : []) if (c?.id) this.convs.set(c.id, c);
      this.emit('changed');
      const res = await this.fetch(`${origin}/agent/events?all=1&tab=${this.tab}`, { headers: { Accept: 'text/event-stream' }, signal: abort.signal });
      // 204: the drive closed this tab's streams for want of use; alive()
      // opens it again once someone is here.
      if (res.status === 204) {
        this.abort = null;
        return;
      }
      if (!res.ok || !res.body) throw new Error(`events answered ${res.status}`);
      this.wait = RETRY_MS;
      await this.read(res.body);
    } catch (error) {
      if (abort.signal.aborted && this.stopped) return;
      this.log(`[agents] ${error.message}`);
    } finally {
      if (this.abort === abort) this.abort = null;
    }
    this.later();
  }

  async read(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = 'message';
        const data = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (!data.length) continue;
        try {
          this.hear(event, JSON.parse(data.join('\n')));
        } catch {
          // A frame that isn't JSON: not one of these.
        }
      }
    }
  }

  hear(event, payload) {
    if (event === 'ask' || event === 'ask.resolved') {
      if (payload?.conversation) this.asks.set(payload.conversation, event === 'ask');
    } else if (event === 'summary' && payload?.id) {
      this.asks.delete(payload.id);
      if (payload.removed) this.convs.delete(payload.id);
      else this.convs.set(payload.id, payload);
    } else {
      return;
    }
    this.emit('changed');
  }

  asking(c) {
    return this.asks.has(c.id) ? this.asks.get(c.id) : Boolean(c.asking);
  }

  /** The chats at a drive path: its file, or (not for Home) its target. */
  at(doc, { home = false } = {}) {
    if (!doc) return [];
    return [...this.convs.values()].filter((c) => !c.archived && (c.file === doc || (!home && c.target === doc)));
  }

  /** The app a chat's file in Chats/ works on (its target), for the group
   *  its tab sits in; null for a chat that isn't known yet. */
  aboutFor(doc) {
    for (const c of this.convs.values()) if (c.file === doc) return c.target ?? null;
    return null;
  }

  /** What a tab showing `doc` wears: `waiting` over `working`; and whether a
   *  reply finished since `seenAt` hasn't been read. */
  markFor(doc, { seenAt = 0, active = false } = {}) {
    const chats = this.at(doc);
    const mark = chats.some((c) => this.asking(c)) ? 'waiting' : chats.some((c) => c.running || c.queued) ? 'working' : null;
    const unread = !active && chats.some((c) => c.needsReview && (c.lastFinishedAt ?? 0) > seenAt);
    return { mark, unread };
  }

  /** What the chats open in none of these drive paths are doing, for the
   *  Agents tab: how many wait on you, and how many are at work. */
  elsewhere(open) {
    let waiting = 0;
    let working = 0;
    for (const c of this.convs.values()) {
      if (c.archived) continue;
      if ((c.file && open.has(c.file)) || (c.target && open.has(c.target) && ownName(c.target) !== ownName(this.homeDoc?.()))) continue;
      if (this.asking(c)) waiting += 1;
      else if (c.running || c.queued) working += 1;
    }
    return { waiting, working };
  }

  /** How many chats wait on you and are open in none of these drive paths. */
  waitingElsewhere(open) {
    let n = 0;
    for (const c of this.convs.values()) {
      if (c.archived || !this.asking(c)) continue;
      if ((c.file && open.has(c.file)) || (c.target && open.has(c.target) && ownName(c.target) !== ownName(this.homeDoc?.()))) continue;
      n += 1;
    }
    return n;
  }
}

module.exports = { AgentWatch, ALIVE_MS, IDLE_MS };

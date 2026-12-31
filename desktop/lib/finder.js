// The drive in Finder: File › Show Drive in Finder.
//
// The folder is a File Provider extension the app carries (finder/), which
// macOS runs by itself, so it works while Marble is closed. This turns the
// folder on and off, hands the extension the drive's address and this Mac's
// key, and, while Marble is open, has macOS look for changes now and then.
// Finder asks by itself while a window of it shows the drive.

const { EventEmitter } = require('node:events');
const path = require('node:path');

const CHECK_MS = 60_000;
const WAIT_MS = 3_000;

/** native/finder.node, or null where it isn't built (off a Mac). */
function load() {
  try {
    return process.platform === 'darwin' ? require(path.join(__dirname, '../native/finder.node')).finder : null;
  } catch {
    return null;
  }
}

/** The folder's name to macOS: one for each drive, so another drive's files
 *  are never taken for this one's. */
const domainOf = (origin) => new URL(origin).host.replace(/[^a-z0-9.-]/gi, '_');

/** Where a file in the folder opens: a page by its drive path; anything else
 *  is not Marble's to open. */
const docOf = (id) => (/\.mrbl$/i.test(id) ? id.slice(0, -5) : null);

class FinderFolder extends EventEmitter {
  /** `origin()` and `key()` say which drive; `native` stands in for macOS in tests. */
  constructor({ store, origin, key, native = load(), log = console.log, wait = WAIT_MS, every = CHECK_MS }) {
    super();
    Object.assign(this, { store, origin, key, native, log, wait, every });
    // off · starting · waiting (for the person to turn it on in Finder) · on ·
    // signed-out · unreachable
    this.state = 'off';
    this.turn = 0;
  }

  get available() {
    return Boolean(this.native);
  }

  get wanted() {
    return Boolean(this.store.data.finder);
  }

  say(state) {
    if (state === this.state) return;
    this.state = state;
    this.log(`[finder] ${state}`);
    this.emit('changed', state);
  }

  /** At launch, on signing in, and when the drive changes. */
  async start() {
    if (!this.available) return;
    if (!this.wanted) return;
    if (!this.origin() || !this.key()) return this.signedOut();
    await this.show();
  }

  /** Puts the folder in Finder and connects it. Goes on by itself once the
   *  person turns it on there. */
  async show() {
    const turn = (this.turn += 1);
    const id = domainOf(this.origin());
    this.store.data.finder = true;
    this.store.saveSoon();
    this.say('starting');
    try {
      // Another drive's folder, from before, goes first.
      for (const was of await this.domains()) if (was.id !== id) await this.drop(was.id);
      await this.native('add', id, 'Drive');
      while (turn === this.turn) {
        const mine = (await this.domains()).find((d) => d.id === id);
        if (mine?.enabled) break;
        this.say('waiting');
        await new Promise((go) => setTimeout(go, this.wait));
      }
      if (turn !== this.turn) return;
      await this.connect(id, turn);
    } catch (error) {
      if (turn !== this.turn) return;
      this.log(`[finder] ${error.message}`);
      this.say('unreachable');
      this.again(turn);
    }
  }

  async connect(id, turn) {
    const problem = await this.native('connect', id, this.origin(), this.key());
    if (turn !== this.turn) return;
    if (problem && !['signed-out', 'unreachable'].includes(problem)) throw new Error(problem);
    this.say(problem || 'on');
    this.again(turn);
  }

  /** Looks for changes now and then; an unreachable drive is tried again. */
  again(turn) {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (turn !== this.turn) return;
      const id = domainOf(this.origin());
      try {
        if (this.state === 'unreachable') return await this.connect(id, turn);
        if (this.state === 'on') await this.native('check', id);
      } catch (error) {
        this.log(`[finder] ${error.message}`);
      }
      if (turn === this.turn) this.again(turn);
    }, this.every);
    this.timer.unref?.();
  }

  async domains() {
    return JSON.parse(await this.native('list'));
  }

  /** One folder away, its key and index first. Files somebody put in it by
   *  hand never reached the drive; macOS keeps them and says where. */
  async drop(id) {
    await this.native('forget', id).catch((error) => this.log(`[finder] forget: ${error.message}`));
    const kept = await this.native('remove', id);
    if (kept) this.emit('kept', kept);
  }

  /** Out of Finder, and off until it is asked for again. */
  async hide() {
    this.store.data.finder = false;
    this.store.saveSoon();
    await this.clear();
  }

  /** This Mac was signed out: the folder and its key go, and signing in again
   *  brings the folder back. */
  signedOut() {
    return this.available && this.wanted ? this.clear() : Promise.resolve();
  }

  async clear() {
    this.turn += 1;
    clearTimeout(this.timer);
    for (const d of await this.domains()) await this.drop(d.id);
    this.say('off');
  }

  async where() {
    return this.native('where', domainOf(this.origin()));
  }

  /** The drive page a file opened in Finder is, or null for a file that isn't
   *  in this drive's folder. */
  async docAt(file) {
    if (!this.available || !this.origin()) return null;
    const said = await this.native('identify', file).catch(() => '');
    if (!said) return null;
    const { domain, id } = JSON.parse(said);
    return domain === domainOf(this.origin()) ? docOf(id) : null;
  }
}

module.exports = { FinderFolder, domainOf, docOf };

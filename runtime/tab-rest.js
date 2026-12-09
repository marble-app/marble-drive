// A tab nobody is using lets its sprite sleep.
//
// On a Fly Sprite an open connection is activity, and every page keeps live
// streams open (its document, the drive, agents). So a tab left open and
// forgotten would keep the sprite awake, and billing, for days. This script
// runs before any other on the page and stands in for EventSource: every
// stream the page opens goes through it, and underneath each one it holds a
// real EventSource, or none while the tab rests.
//
// The tab rests when it has been hidden for a minute, or visible with no input
// for ten (the host's limits, on this script's tag). Resting closes every
// stream underneath. The next input, or the tab being shown, wakes it: each
// stream reopens at the same address and catches up. An agent stream reopens
// after the last event it saw (the host replays the rest). Any other stream is
// told once that its document or folder changed, so it re-reads. A stream the
// page closes itself stays closed.
//
// While used, the tab says so (POST /tab/alive, at most once a minute) and
// tags its streams with its id; the host closes the streams of a tab that
// stopped saying so (server/streams.js).
//
// Streams that end while the tab is in use (the host refused them, or the
// browser gave up) are opened again at the next input, with that ping first.
// After that, the tab waits before it reopens again: RETRY_MS, then twice as
// long each round, up to RETRY_MAX_MS. The wait counts for the whole tab, not
// per stream, because copies the host refuses (server/streams.js, copiesMax)
// take turns pushing each other out, so each one on its own always looks new.
// The wait starts over once the tab has gone STEADY_MS with nothing to
// reopen, and at a wake from a rest. Before this, every pointermove reopened
// them. On 2026-12-08 such a tab sent a ping and two stream requests every
// few seconds while the mouse moved. Each request passed through the front
// door Worker, the Worker's daily quota ran out, and the drive answered
// Cloudflare's 1027 until midnight UTC.
//
// A tab left open across a release keeps the code it was loaded with: on
// 2026-12-08 tabs loaded days before still ran a stream leak fixed that
// morning, and one of them sent 6,500 requests in two minutes and took the
// drive down. So the page is stamped with the code it runs (this tag's
// data-release, server/app.js pageRelease) and every ping is answered with
// the code the host serves now (X-Marble-Release). A tab that finds itself
// behind reloads itself when nobody is using it: as it rests (hidden for a
// minute, or idle), or when it is shown again after resting, before it
// reopens anything. Never while a person is using it, never with an edit not
// yet saved or words typed and not sent (`unsaved` below; a page adds its own
// with marbleTabRest.hold), and once per release, so a host still serving the
// old page cannot make it reload over and over.
//
// Underneath, a stream rides the tab's one socket when the carrier offers it
// (`marble.stream`, @bdhmin/marble's runtime/marble.js: every stream of the
// tab over one WebSocket, server/socket.js), and is a native EventSource
// otherwise. So every page script that opens `new EventSource(url)` shares
// that one connection and still rests. `marble.stream` falls back to an
// EventSource itself when the socket cannot open; that one is let through as
// native (its address already carries this tab's id), not wrapped again.

(() => {
  if (window.marbleTabRest || typeof window.EventSource !== 'function') return;
  const Native = window.EventSource;
  const tag = document.currentScript?.dataset ?? {};
  const HIDDEN_MS = Number(tag.hiddenMs) || 60_000;
  const IDLE_MS = Number(tag.idleMs) || 10 * 60_000;
  const PING_MS = 60_000;
  const RETRY_MS = 5_000;
  const RETRY_MAX_MS = 5 * 60_000;
  const STEADY_MS = 60_000;
  const TAB = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  // The page code this tab runs, and the code the host last said it serves.
  const RELEASE = tag.release || '';
  const FOLLOWED = 'marble-tab-followed';
  let live = '';
  const holds = new Set();

  const all = new Set();
  let resting = false;
  let lastInput = Date.now();
  let lastPing = 0;
  let hiddenTimer = null;
  let idleTimer = null;
  // Rounds of reopening (above): when the last was, the wait after it, and
  // when the next may be.
  let lastRound = -Infinity;
  let gap = 0;
  let nextRound = 0;

  function ping() {
    lastPing = Date.now();
    return fetch('/tab/alive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tab: TAB, release: RELEASE, page: location.pathname }),
      keepalive: true,
      credentials: 'same-origin',
    }).then((res) => {
      const serving = res.headers.get('X-Marble-Release');
      if (serving) live = serving;
    }).catch(() => {});
  }

  const stale = () => Boolean(RELEASE && live && live !== RELEASE);

  // The element that has the focus, inside any shadow root it is in.
  const focused = () => {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return at;
  };
  // Part of the document, which the carrier saves as it is edited: under an
  // element of it other than <html>, <head> and <body> (which carry ids too),
  // and not in what the runtime adds and never saves. Nothing in a shadow root
  // is: closest() stops at its edge.
  const inDocument = (el) => {
    if (el.closest('[data-marble-transient]')) return false;
    const owner = el.closest('[data-marble-id]');
    return Boolean(owner && !/^(?:HTML|HEAD|BODY)$/.test(owner.tagName));
  };
  const TYPED = /^(?:|text|search|email|url|tel|number|password)$/;
  // Words typed and not sent, here or in an open shadow root: a textarea or
  // text input whose value is not the one the page gave it (a document's own
  // form too: its value is the page's, not the file's), or a box written
  // in (a contenteditable textbox: a chat's message, a mark's note, a reply)
  // that is on screen, holds words, and is not the document's own.
  const typed = (root) => {
    for (const field of root.querySelectorAll('textarea, input')) {
      if (field.tagName === 'INPUT' && !TYPED.test(field.getAttribute('type') ?? '')) continue;
      if (field.value.trim() && field.value !== field.defaultValue) return true;
    }
    for (const box of root.querySelectorAll('[contenteditable][role="textbox"]')) {
      if (box.isContentEditable && box.textContent.trim() && !box.closest('[hidden]') && !inDocument(box)) return true;
    }
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot && typed(el.shadowRoot)) return true;
    return false;
  };

  /** Would reloading lose anything? An edit the carrier has not saved, a
   *  check a page added (marbleTabRest.hold), words typed and not sent, or a
   *  field outside the document being written in. The document's own text
   *  is the carrier's to save, so being in it holds nothing once saved. */
  function unsaved() {
    const status = window.marble?.status;
    if (status && ((status.sync ? status.sync !== 'saved' : status.state !== 'saved') || status.pending > 0)) return true;
    for (const check of holds) {
      try {
        if (check()) return true;
      } catch {
        return true;
      }
    }
    const at = focused();
    if (at && (at.isContentEditable || /^(?:TEXTAREA|INPUT)$/.test(at.tagName)) && !inDocument(at)) return true;
    return typed(document);
  }

  /** Reload onto the code the host serves now, if this tab is behind and
   *  reloading loses nothing. Once per release (sessionStorage is the tab's
   *  own and outlives the reload). True when the reload has begun. */
  function follow() {
    if (!stale() || unsaved()) return false;
    try {
      if (sessionStorage.getItem(FOLLOWED) === live) return false;
      sessionStorage.setItem(FOLLOWED, live);
    } catch {
      // No storage: still once, for this load.
      if (follow.done) return false;
      follow.done = true;
    }
    location.reload();
    return true;
  }

  // Is this address one this script made (it names this tab)? Then it is
  // `marble.stream` falling back to an EventSource underneath one of ours.
  const ours = (url) => {
    try {
      return new URL(url, location.href).searchParams.get('tab') === TAB;
    } catch {
      return false;
    }
  };

  // The carrier's one-socket stream, once it is there.
  const carried = () => (typeof window.marble?.stream === 'function' ? window.marble.stream : null);

  class RestingEventSource extends EventTarget {
    constructor(url, init = {}) {
      if (ours(url)) return new Native(url, init);
      super();
      this.url = new URL(url, location.href).href;
      this.withCredentials = Boolean(init.withCredentials);
      this.lastEventId = '';
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      this._init = init;
      this._types = new Set(['open', 'message', 'error']);
      this._native = null;
      this._closed = false;
      this._catchUp = false;
      all.add(this);
      if (!resting) this._open(false);
    }

    get readyState() {
      if (this._closed) return 2;
      return this._native ? this._native.readyState : 0;
    }

    addEventListener(type, listener, options) {
      super.addEventListener(type, listener, options);
      if (!this._types.has(type)) {
        this._types.add(type);
        const under = this._native;
        under?.addEventListener(type, (event) => this._forward(event, under));
      }
    }

    close() {
      this._closed = true;
      all.delete(this);
      this._native?.close();
      this._native = null;
    }

    _address(wake) {
      const url = new URL(this.url);
      url.searchParams.set('tab', TAB);
      if (wake && /^\d+$/.test(this.lastEventId)) url.searchParams.set('after', this.lastEventId);
      return url.href;
    }

    _open(wake) {
      // The one underneath is let go first. A refused EventSource is over
      // already, but a refused carrier stream is not: the socket would open it
      // again at its next wake, unheard (221 of them in one tab, 2026-12-08).
      this._rest();
      const address = this._address(wake);
      const stream = carried();
      let native = null;
      if (stream) {
        try {
          native = stream(address, { lastEventId: this.lastEventId || undefined, withCredentials: this.withCredentials });
        } catch {
          native = null;
        }
      }
      native ??= new Native(address, this._init);
      this._native = native;
      this._catchUp = wake && !/^\d+$/.test(this.lastEventId);
      for (const type of this._types) native.addEventListener(type, (event) => this._forward(event, native));
    }

    _rest() {
      this._native?.close();
      this._native = null;
    }

    _forward(event, from) {
      if (from !== this._native) return;
      if (event.lastEventId) this.lastEventId = event.lastEventId;
      const copy = event.type === 'error' || event.type === 'open'
        ? new Event(event.type)
        : new MessageEvent(event.type, { data: event.data, lastEventId: event.lastEventId, origin: event.origin });
      this._dispatch(copy);
      if (event.type === 'open' && this._catchUp) {
        this._catchUp = false;
        // Nothing to replay from: say the file or folder changed, the way the
        // host would have, so the page re-reads what it missed.
        if (this._types.has('changed')) this._dispatch(new MessageEvent('changed', { data: '{}' }));
        else this._dispatch(new MessageEvent('message', { data: 'changed' }));
      }
    }

    _dispatch(event) {
      this.dispatchEvent(event);
      const handler = this[`on${event.type}`];
      if (typeof handler === 'function') handler.call(this, event);
    }
  }
  RestingEventSource.CONNECTING = 0;
  RestingEventSource.OPEN = 1;
  RestingEventSource.CLOSED = 2;
  window.EventSource = RestingEventSource;

  function rest() {
    if (resting) return;
    resting = true;
    // Nobody is using it: the moment to catch up with a release.
    if (follow()) return;
    for (const source of all) source._rest();
    // The carrier's socket is not one of ours to close: it is asked.
    try {
      window.marble?.stream?.rest?.();
    } catch {
      // A carrier without it polls `marbleTabRest.resting` itself.
    }
  }

  // A stream with nothing open underneath: rested, or given up on by the
  // browser (the host refused a tab it took for forgotten, say after a laptop
  // slept with the page open). Never one the page closed itself.
  const idle = (source) => !source._closed && (!source._native || source._native.readyState === 2);

  let reopening = null;
  function reopen() {
    if (reopening) return reopening;
    const now = Date.now();
    lastRound = now;
    gap = gap ? Math.min(RETRY_MAX_MS, gap * 2) : RETRY_MS;
    nextRound = now + gap;
    // Said first, so the host lets this tab's streams back in. One at a time:
    // every pointermove until it lands would otherwise send another.
    reopening = ping().then(() => {
      reopening = null;
      if (resting) return;
      for (const source of all) if (idle(source)) source._open(true);
      // The carrier's own streams (the document's) are not ours to reopen:
      // it is asked to try again the ones the host refused.
      try {
        window.marble?.stream?.wake?.();
      } catch {
        // A carrier without it tries them at its next wake.
      }
    });
    return reopening;
  }

  async function wake({ fromIdle }) {
    if (!resting) return;
    resting = false;
    gap = 0;
    // Shown again after resting: a tab that has fallen behind reloads now,
    // before it reopens anything. The host says which code it serves at the
    // ping; a tab woken by input instead waits for its next rest.
    if (!fromIdle && RELEASE) {
      await ping();
      if (follow()) return;
    }
    await reopen();
    if (resting) return;
    // After the ping, so the host lets the tab's streams back in.
    try {
      window.marble?.stream?.wake?.();
    } catch {
      // As above.
    }
    // A page that resyncs when it is shown again (the Agents page does) had
    // not been hidden, so it is told the same way.
    if (fromIdle) document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new CustomEvent('marble:tab-woke'));
  }

  // One timer, not one per input: when it fires it checks the last input and
  // sets itself again for the rest of the wait.
  const armIdle = () => {
    if (idleTimer) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (resting) return;
      if (document.visibilityState !== 'hidden' && Date.now() - lastInput >= IDLE_MS) rest();
      else armIdle();
    }, Math.max(50, IDLE_MS - (Date.now() - lastInput)));
  };

  function used() {
    lastInput = Date.now();
    if (document.visibilityState === 'hidden') return;
    const ended = !resting && [...all].some(idle);
    if (!ended && lastInput - lastRound >= STEADY_MS) gap = 0;
    if (resting) wake({ fromIdle: true });
    else if (ended && lastInput >= nextRound) reopen();
    else if (Date.now() - lastPing >= PING_MS) ping();
    armIdle();
  }

  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus']) {
    addEventListener(type, used, { capture: true, passive: true });
  }
  // The wake below sends one of these itself, when the tab was already shown
  // and awake by then; it changes nothing here.
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hiddenTimer);
    if (document.visibilityState === 'hidden') {
      hiddenTimer = setTimeout(rest, HIDDEN_MS);
      return;
    }
    lastInput = Date.now();
    armIdle();
    wake({ fromIdle: false });
  });

  window.marbleTabRest = {
    tab: TAB,
    release: RELEASE,
    get resting() {
      return resting;
    },
    /** Is the host serving newer page code than this tab runs? */
    get stale() {
      return stale();
    },
    /** A page's own "reloading now would lose something": `check` returns
     *  true while it does. Returns a function that takes it back. */
    hold(check) {
      if (typeof check !== 'function') return () => {};
      holds.add(check);
      return () => holds.delete(check);
    },
  };
  ping();
  armIdle();
  if (document.visibilityState === 'hidden') hiddenTimer = setTimeout(rest, HIDDEN_MS);
})();

// Copy and paste a part of any app in the drive: Marble's parts
// (lib/records/parts.js and tools.js in @bdhmin/marble), on every page.
//
// Copying reads the page and writes nothing. A part picked with Select in
// Build mode copies with ⌘C, or with Copy beside Save as piece; what it leans
// on comes with it, its look too, and it lands on the clipboard as its own
// markup. Pasting is the page's: a note takes a part as one of its blocks
// (starters/note.mrbl asks prepare() here), Build mode puts it after the part
// picked, and an app's own place marked data-marble-paste takes it. Every
// paste is checked, unless it is a copy made in this drive and the owner has
// left the check off for those (Settings, "Check parts I copy myself"); and
// when what arrives holds records and the file carries no records runtime,
// the runtime goes into the file and starts.
//
// The host still injects no affordance. This file is the Drive's tool, like
// Describe; what a pasted part does is written in the file it lands in.
//
// Sharing sends a part to someone with no Marble (runtime/share-part.js, the
// panel; server/part-shares.js, the link). Whatever is selected offers it: a
// part picked in Build mode, a thing selected on a page of parts, a piece of a
// chat answer (runtime/chat-visual.js, which calls offer() here).
//
// The tools (marble-parts.js, about 120 KB) load the first time a part is
// picked or pasted.

(() => {
  if (window.marbleDriveParts) return;
  const me = document.currentScript;
  const TOOLS = me?.dataset.tools || '/runtime/marble-parts.js';
  const RECORDS = me?.dataset.records || '/runtime/marble-records.js';
  const isPartMarkup = (s) => /^\s*<[a-z][\w-]*\b[^>]*\sdata-marble-part[\s=>]/i.test(s || '');

  const loading = new Map();
  const load = (src, name) => {
    if (window[name]) return Promise.resolve(window[name]);
    if (!loading.has(name)) {
      loading.set(name, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.setAttribute('data-marble-transient', '');
        s.onload = () => (window[name] ? resolve(window[name]) : reject(new Error(`${name} did not start`)));
        s.onerror = () => { loading.delete(name); s.remove(); reject(new Error(`${name} could not load`)); };
        document.head.append(s);
      }));
    }
    return loading.get(name);
  };
  const tools = () => load(TOOLS, 'marbleParts');
  const say = (words) => {
    const shell = document.querySelector('marble-shell');
    if (shell?.say) shell.say(words, 2600);
  };
  const byId = (id) => (id ? document.querySelector(`[data-marble-id="${CSS.escape(id)}"]`) : null);

  // The owner's switch (Settings, runtime/agent-ui.js PAGE_PREFS), written
  // where the tools and any page's records runtime read it.
  const syncPolicy = () => {
    try { localStorage.setItem('marble:paste-own', localStorage.getItem('marble-check-own-parts') === '1' ? 'check' : 'trust'); } catch { /* private mode */ }
  };
  syncPolicy();
  addEventListener('marble-agent-prefs', syncPolicy);
  addEventListener('storage', (event) => { if (event.key === 'marble-check-own-parts') syncPolicy(); });

  // ------------------------------------------------------------ copy

  const picked = () => {
    const M = window.marbleMarks;
    return M?.describing ? (M.parts?.() ?? []).map(byId).filter(Boolean) : [];
  };

  async function copyEls(els) {
    const T = await tools();
    const from = window.marble?.app || document.title || null;
    const outs = els.map((el) => T.copy(el, { from }));
    // Several parts: side by side in one.
    const html = outs.length === 1 ? outs[0].html : `<div data-marble-part="parts">${outs.map((o) => o.html).join('')}</div>`;
    if (outs.length > 1) T.rememberCopy(html);
    const blob = (type) => new Blob([html], { type });
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob('text/plain'), 'text/html': blob('text/html') })]);
    return { html, outs };
  }
  async function copy(els) {
    if (!els.length) return null;
    try {
      const done = await copyEls(els);
      say(els.length === 1 ? 'Copied. Paste it into a note or another app.' : `Copied ${els.length} parts.`);
      return done;
    } catch (err) {
      console.error('[marble parts]', err);
      say('That part could not be copied.');
      return null;
    }
  }
  addEventListener('marble-parts:copy', (event) => { copy((event.detail?.ids ?? []).map(byId).filter(Boolean)); });

  // ⌘C with parts picked in Build mode and no words selected.
  const inChrome = (event) => {
    const t = event.composedPath?.()[0] ?? event.target;
    return Boolean(t?.closest?.('input, textarea, select, [data-marble-transient]')) || /^marble-/.test(event.target?.localName ?? '');
  };
  addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'c') return;
    if (inChrome(event)) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed) return;
    const els = picked();
    if (!els.length) return;
    event.preventDefault();
    copy(els);
  }, true);

  // ------------------------------------------------------------ share

  const beside = (name) => TOOLS.replace(/marble-parts\.js.*$/, name);
  /** Elements of this page, or a whole visual from a chat (a spec), or a
   *  function that takes the part when it is asked: into the Share panel. */
  async function share(what) {
    try {
      const panel = load(me?.dataset.share || beside('share-part.js'), 'marbleSharePart');
      let take = what;
      if (Array.isArray(what)) {
        if (!what.length) return;
        await Promise.all([tools(), load(me?.dataset.take || beside('part-take.js'), 'marbleTakePart')]);
        take = async ({ code }) => window.marbleTakePart(what, { code });
      } else if (typeof what !== 'function') take = async () => what;
      await (await panel).open(take);
    } catch (err) {
      console.error('[marble parts]', err);
      say('That part could not be shared.');
    }
  }
  addEventListener('marble-parts:share', (event) => { share((event.detail?.ids ?? []).map(byId).filter(Boolean)); });

  // The two things to do with what is selected, beside it.
  const BAR = `
    :host { all: initial; color-scheme: light dark; }
    div {
      position: fixed; inset: auto; margin: 0; padding: 3px; display: flex; gap: 1px; border-radius: 10px; border: 1px solid light-dark(#e6e2d8, #272c30);
      background: light-dark(#ffffff, #1c1f22); color: light-dark(#111111, #e8e6e1); font: 500 13px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      box-shadow: 0 1px 2px light-dark(rgba(60, 50, 30, .06), rgba(0, 0, 0, .4)), 0 6px 18px light-dark(rgba(60, 50, 30, .12), rgba(0, 0, 0, .4));
      animation: rise 140ms cubic-bezier(.22, 1, .36, 1);
    }
    @keyframes rise { from { opacity: 0; transform: translateY(3px); } }
    button { font: inherit; color: inherit; background: none; border: 0; border-radius: 7px; min-height: 28px; padding: 0 10px; cursor: pointer; }
    button:hover { background: light-dark(#f3f1ea, #262a2e); }
    button:active { color: light-dark(#738698, #9dc0dc); }
    button:focus-visible { outline: 2px solid light-dark(#738698, #9dc0dc); outline-offset: -2px; }
    @media (pointer: coarse) { button { min-height: 44px; padding: 0 14px; } }
    @media (prefers-reduced-motion: reduce) { div { animation: none; } }
  `;
  let shown = null;
  /** `at()` is where the selection is now, or null when it is gone; `take()`
   *  gives the part; `inside` a frame whose own presses are not "away". */
  function offer({ at, take, els = null, inside = null, onClose = null }) {
    shown?.close(true);
    const node = document.createElement('marble-part-bar');
    node.setAttribute('data-marble-transient', '');
    const root = node.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${BAR}</style><div role="toolbar" aria-label="Selection"><button type="button" class="c">Copy</button><button type="button" class="s">Share</button></div>`;
    const bar = root.querySelector('div');
    if ('popover' in bar) bar.popover = 'manual';
    let frame = 0;
    const place = () => {
      frame = 0;
      const r = at();
      if (!r) { self.close(); return; }
      const w = bar.offsetWidth, h = bar.offsetHeight;
      const y = r.top - h - 8 >= 8 ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - 8);
      bar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, (r.left + r.right - w) / 2))}px`;
      bar.style.top = `${Math.max(8, y)}px`;
    };
    const soon = () => { frame ||= requestAnimationFrame(place); };
    const away = (event) => { if (!event.composedPath().includes(node)) self.close(); };
    const esc = (event) => { if (event.key === 'Escape') self.close(); };
    const self = {
      close(quiet = false) {
        if (shown !== self) return;
        shown = null;
        cancelAnimationFrame(frame);
        removeEventListener('scroll', soon, true);
        removeEventListener('resize', soon);
        removeEventListener('pointerdown', away, true);
        removeEventListener('keydown', esc, true);
        node.remove();
        if (!quiet) onClose?.();
      },
    };
    shown = self;
    root.querySelector('.c').addEventListener('click', async () => {
      if (els) await copy(els);
      else {
        try {
          const T = await tools();
          // The clipboard is handed a promise inside the press (Safari).
          const html = take({ code: false }).then((part) => { T.rememberCopy(part.html); return part.html; });
          const blob = (type) => html.then((text) => new Blob([text], { type }));
          await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob('text/plain'), 'text/html': blob('text/html') })]);
          say('Copied. Paste it into a note or another app.');
        } catch (err) { console.error('[marble parts]', err); say('That part could not be copied.'); }
      }
      self.close();
    });
    root.querySelector('.s').addEventListener('click', () => { self.close(true); share(els ?? take); });
    document.body.append(node);
    bar.showPopover?.();
    place();
    addEventListener('scroll', soon, true);
    addEventListener('resize', soon);
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', esc, true);
    return self;
  }

  // On a page of parts, selecting is Marble's (lib/records/select.js). Words
  // alone are left to the browser; a thing held whole can go somewhere.
  let mine = null;
  document.addEventListener('marble:select', (event) => {
    const d = event.detail;
    mine?.close(true);
    mine = null;
    if (!d || d.level === 'text' || window.marbleMarks?.describing) return;
    const els = d.things.map((t) => t.element).filter((el) => el?.isConnected);
    if (!els.length) return;
    mine = offer({
      els,
      at: () => {
        const all = els.filter((el) => el.isConnected).map((el) => el.getBoundingClientRect());
        return all.length ? { left: Math.min(...all.map((r) => r.left)), top: Math.min(...all.map((r) => r.top)), right: Math.max(...all.map((r) => r.right)), bottom: Math.max(...all.map((r) => r.bottom)) } : null;
      },
    });
  });

  // A part picked: the tools load now, so ⌘C is quick.
  const watchPicks = () => window.marbleMarks?.onPicked?.((detail) => { if (detail?.parts?.length) tools().catch(() => {}); });
  if (document.readyState === 'complete') watchPicks();
  else addEventListener('load', watchPicks, { once: true });

  // ------------------------------------------------------------ paste

  function report(p) {
    if (!p || p.refused) { if (p?.says) say(p.says); return; }
    const out = p.trust === 'check' ? p.safety?.stripped || 0 : 0;
    const left = out ? ` ${out === 1 ? 'One thing' : `${out} things`} in it would have run by itself, so ${out === 1 ? 'it was' : 'they were'} left out.` : '';
    const held = p.trust === 'check' && p.safety?.held ? ' Its script waits until you allow it.' : '';
    // The page still runs the first Marble's script, which cannot run this part.
    const again = p.reload ? ' Reload the page to start it.' : '';
    say(`Pasted.${left}${held}${again}`);
  }
  async function paste(html, at) {
    try {
      const T = await tools();
      const p = await T.paste(html, { ...at, runtime: RECORDS });
      report(p);
      return p;
    } catch (err) {
      console.error('[marble parts]', err);
      say('That part could not be pasted.');
      return null;
    }
  }
  const nextAddressed = (el) => {
    for (let n = el.nextElementSibling; n; n = n.nextElementSibling) if (n.hasAttribute('data-marble-id') && !n.hasAttribute('data-marble-transient')) return n;
    return null;
  };
  // Where a part on the clipboard goes, or null to leave the paste alone.
  function placeFor(event) {
    const els = picked();
    if (els.length) {
      const last = els.at(-1);
      if (last.parentElement && last !== document.body) return { parent: last.parentElement, before: nextAddressed(last) };
    }
    // A page that runs the records runtime pastes into its own places.
    const place = event.target?.closest?.('[data-marble-paste]');
    if (place && !window.marbleRecords) return { parent: place, before: null };
    return null;
  }
  addEventListener('paste', (event) => {
    if (event.defaultPrevented || inChrome(event)) return;
    const text = (event.clipboardData?.getData('text/plain') || '').trim();
    if (!isPartMarkup(text)) return;
    const at = placeFor(event);
    if (!at) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    paste(text, at);
  }, true);

  window.marbleDriveParts = {
    isPartMarkup,
    tools,
    /** Copy elements (or ids) as one part, onto the clipboard. */
    copy: (els) => copy([].concat(els).map((x) => (typeof x === 'string' ? byId(x) : x)).filter(Boolean)),
    /** Share elements (or ids), or a visual from a chat, with someone else. */
    share: (what) => share(Array.isArray(what) ? what.map((x) => (typeof x === 'string' ? byId(x) : x)).filter(Boolean) : what),
    /** Copy and Share, beside something selected. */
    offer,
    /** Paste a part's markup at { parent, before }: checked, one undo step. */
    paste,
    /** For an editor that puts blocks in itself (a note): the part checked
     *  and given ids, nothing filed. */
    prepare: async (html) => (await tools()).prepare(html),
    /** After such an editor put it in: the runtime if the file needs it, and
     *  the words that say how the paste went. */
    pasted: async (made) => {
      try { if (await (await tools()).ensureRuntime({ runtime: RECORDS }) === 'reload') made = { ...made, reload: true }; } catch (err) { console.error('[marble parts]', err); }
      report(made);
    },
  };
})();

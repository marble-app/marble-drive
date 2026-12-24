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
// The tools (marble-parts.js, about 120 KB) load the first time a part is
// picked or pasted.

(() => {
  if (window.marbleDriveParts) return;
  const me = document.currentScript;
  const TOOLS = me?.dataset.tools || '/runtime/marble-parts.js';
  const RECORDS = me?.dataset.records || '/runtime/marble-records.js';
  const isPartMarkup = (s) => /^\s*<[a-z][\w-]*\b[^>]*\sdata-marble-part[\s=>]/i.test(s || '');

  let loading = null;
  const tools = () => {
    if (window.marbleParts) return Promise.resolve(window.marbleParts);
    loading ??= new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TOOLS;
      s.setAttribute('data-marble-transient', '');
      s.onload = () => (window.marbleParts ? resolve(window.marbleParts) : reject(new Error('the parts tools did not start')));
      s.onerror = () => { loading = null; reject(new Error('the parts tools could not load')); };
      document.head.append(s);
    });
    return loading;
  };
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

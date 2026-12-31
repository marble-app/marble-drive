// Other people in the page.
//
// The marks, the choices between two answers and the panels are Marble's
// (`@bdhmin/marble`, lib/records/marble-people.js). A page made of parts carries
// them in its own runtime. Every other page here, a note or a board with a script
// of its own, gets them from this file, and only once there is somebody to show:
// a page nobody else has open never loads them.
//
// What it does at once is say that this page will show two answers to one thing
// (`marble.together.shows`), so the host keeps both sides of a clash from the
// first save. The agents' work is drawn by the drive (change-marks.js,
// agent-text.js), and the layer leaves it alone (`data-marble-draws="agents"`).
//
//   alt P   who is here, and keeping changes or a part to yourself
//   alt H   what has changed here, and taking it back

(() => {
  const src = document.currentScript?.dataset.layer;
  const off = /^(off|none)$/.test(document.documentElement.getAttribute('data-marble-together') ?? '');
  if (!src || off || window.marbleDrivePeople) return;

  const own = () => window.marbleRecords?.people ? window.marbleRecords : null;
  let coming = null;
  function layer() {
    if (own() || window.marblePeople) return Promise.resolve(own() ?? window.marblePeople);
    return (coming ??= new Promise((done, failed) => {
      const tag = document.createElement('script');
      tag.src = src;
      tag.setAttribute('data-marble-transient', '');
      tag.onload = () => done(own() ?? window.marblePeople ?? null);
      tag.onerror = () => { coming = null; tag.remove(); failed(new Error('the people layer did not load')); };
      document.head.append(tag);
    }));
  }
  const bring = () => layer().catch((err) => console.error(`[drive] ${err.message}`));

  function attach(marble) {
    const together = marble.together;
    if (!together?.available) return;
    if (own()) return;
    together.shows = true;
    const person = (d) => !d?.by || d.by === 'person' || d.by === 'page';
    const settled = () => { if (document.querySelector('[data-marble-both]')) bring(); };
    document.addEventListener('marble:presence', ({ detail }) => { if (!detail?.mine && !detail?.gone && person(detail) && !/^agent/.test(detail?.client ?? '')) bring(); });
    // A name the host gave a part is nobody's change.
    const did = (d) => d?.ops?.some((op) => op.type !== 'assignId');
    document.addEventListener('marble:ops', ({ detail }) => { if (person(detail) && did(detail) && !detail.mine) bring(); else settled(); });
    document.addEventListener('marble:together', ({ detail }) => { if (detail.areas.length || detail.drafts.length) bring(); });
    document.addEventListener('marble:waiting', ({ detail }) => { if (detail.waiting.length || detail.writing?.length) bring(); });
    // The page as it was opened, and what the host's answer to a save put here.
    marble.register(settled);
    const now = together.state;
    if (now.areas.length || now.drafts.length) bring();

    addEventListener('keydown', (event) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented || !/^Key[HP]$/.test(event.code)) return;
      if (own() || window.marblePeople) return; // it has the keys from here on
      const at = event.composedPath()[0];
      if (at?.isContentEditable || /^(input|textarea|select)$/i.test(at?.localName ?? '')) return;
      event.preventDefault();
      show(event.code === 'KeyP' ? 'people' : 'changes');
    });
  }

  /** The panel somebody asked for, from a key or from the drive's own menu. */
  async function show(what) {
    const l = await bring();
    if (!l) return;
    if (what === 'changes') l.changes();
    else if (typeof l.people === 'function') l.people();
  }
  window.marbleDrivePeople = { show, get available() { return Boolean(window.marble?.together?.available); } };

  if (window.marble?.op) attach(window.marble);
  else addEventListener('marble:ready', (event) => attach(event.detail ?? window.marble), { once: true });
})();

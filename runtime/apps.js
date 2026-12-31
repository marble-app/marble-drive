// The way to your apps, from any page, and the screen above the Drive.
//
// A drive holds two kinds of thing: what its person makes, and the pages they
// run it with (their chats, their agents, the day's page). Kept together, the
// second kind sits among the first; kept apart, it needs a way back. This is
// that way, twice:
//
//   the Apps button   opens a small panel of the drive's apps, on every page.
//                     The shell's bar carries one; a page that draws its own
//                     bar carries one by marking a button `data-marble-apps`.
//   the home screen   the Drive page at `#/~`: the same apps, large, the drive
//                     itself, and what the system keeps. It is a layer over
//                     the Drive's listing, drawn here and never in the file.
//
// Both read `.marble/drive.json` through `marble.drive.settings()`: `apps`
// (what is on them), `root` (the drive's name, which turns the home screen on)
// and `workspace` (the folder the person's work is in, once it has one of its
// own). A drive that sets none of these shows neither.

(() => {
  if (window.top !== window || window.marbleApps) return;

  const SCRIPT = document.currentScript;
  const HOME_DOC = SCRIPT?.dataset.home ?? null;
  const HERE = SCRIPT?.dataset.app ?? null;
  const ROOT = SCRIPT?.dataset.root || null;
  const WORK = SCRIPT?.dataset.workspace ?? '';
  const ON_DRIVE = Boolean(HOME_DOC) && HERE === HOME_DOC;
  /** The home screen's place on the Drive page, beside `#/<folder>`. */
  const TOP = '~';
  const KEPT = 'marble-drive:apps';
  const PHONE = '(max-width: 640px)';

  // Drawn for a page with no mark of its own, by the glyph drive.json names or
  // the app the host knows it as.
  const GLYPHS = {
    apps: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.75"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.75"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.75"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.75"/>',
    doc: '<path d="M7 3.75h6.5L18 8.25v11a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-14.5a1 1 0 0 1 1-1z"/><path d="M13.25 4v4.5h4.5M9 12.5h6M9 16h4"/>',
    folder: '<path d="M3.75 7.25a1.5 1.5 0 0 1 1.5-1.5h3.9l2 2.25h7.6a1.5 1.5 0 0 1 1.5 1.5v7.75a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5z"/>',
    home: '<path d="M4.5 10.75 12 4.5l7.5 6.25v8a1 1 0 0 1-1 1h-4v-5.5h-5v5.5h-4a1 1 0 0 1-1-1z"/>',
    chat: '<path d="M5.5 4.75h13a1.75 1.75 0 0 1 1.75 1.75v8a1.75 1.75 0 0 1-1.75 1.75h-7L7 20v-3.75H5.5a1.75 1.75 0 0 1-1.75-1.75v-8A1.75 1.75 0 0 1 5.5 4.75z"/>',
    day: '<circle cx="12" cy="12" r="3.75"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18"/>',
    agents: '<path d="M10.5 4.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/><path d="M18 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    projects: '<path d="M12 4.25 20 8l-8 3.75L4 8z"/><path d="m4 12 8 3.75L20 12M4 16l8 3.75L20 16"/>',
    machines: '<rect x="3.75" y="5" width="16.5" height="10.5" rx="1.5"/><path d="M9 19.25h6M12 15.5v3.75"/>',
    automations: '<path d="M19.25 12a7.25 7.25 0 1 1-2.4-5.4"/><path d="M17.25 3.5v3.6h-3.6M12 8v4.25l2.75 1.75"/>',
    board: '<rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2"/><path d="M7.5 15.25c1.6-4 2.9-6 3.8-6 1.3 0 .2 5.5 1.6 5.5.9 0 1.7-1.2 2.4-3.5"/>',
    console: '<rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2"/><path d="m7.5 9.5 2.75 2.5-2.75 2.5M12.5 14.75h4"/>',
    system: '<path d="M4 7.5h9.5M17.5 7.5H20M4 16.5h2.5M10.5 16.5H20"/><circle cx="15.5" cy="7.5" r="2"/><circle cx="8.5" cy="16.5" r="2"/>',
  };
  const SEEDED = { chat: 'chat', agents: 'agents', projects: 'projects', whiteboard: 'board', console: 'console', drive: 'folder' };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name] ?? GLYPHS.doc}</svg>`;

  const TOKENS = window.marbleAgentUI?.TOKENS ?? `
    :host { --ink: #111111; --muted: #5a5a5a; --faint: #8a8a8a; --line: #ddd9cf; --paper: #fafaf7; --paper-2: #f3f1ea; --paper-3: #eceae1; --card: #ffffff;
      --accent: #9bb6cf; --accent-soft: #f1f5f8; --accent-ink: #738698;
      --shadow-lift: 0 4px 10px rgba(74,66,52,.10), 0 14px 28px rgba(74,66,52,.12); --settle: cubic-bezier(.22, 1, .36, 1);
      font: 14px/1.5 var(--ui-font, "Google Sans", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif); color: var(--ink); -webkit-font-smoothing: antialiased; }
    @media (prefers-color-scheme: dark) { :host { --ink: #e8e6e1; --muted: #a3a7ab; --faint: #71767a; --line: #2f3438; --paper: #16181a; --paper-2: #1e2124; --paper-3: #262a2e; --card: #1c1f22;
      --accent: #7fa8c9; --accent-soft: #1d2932; --accent-ink: #9dc0dc; --shadow-lift: 0 6px 16px rgba(0,0,0,.45), 0 18px 36px rgba(0,0,0,.35); } }`;

  const PARTS = `
    * { box-sizing: border-box; }
    a { color: inherit; text-decoration: none; }
    a:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .sub { margin: 0; color: var(--muted); font-size: 12px; font-weight: 500; }
    .grid { display: grid; }
    .app { display: flex; flex-direction: column; align-items: center; min-width: 0; border-radius: 10px; text-align: center; color: var(--ink); -webkit-touch-callout: none; }
    .app > span { max-width: 100%; }
    .app > span:last-child { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; text-wrap: balance; }
    .ic { display: grid; place-items: center; color: var(--accent-ink); }
    .ic img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .ic.drawn { background: var(--accent-soft); border-radius: 26%; }
    .ic.drawn svg { width: 62%; height: 62%; }
    @media (hover: hover) { .app:hover, .go:hover { background: var(--paper-2); } }
    .app:active, .go:active { background: var(--paper-3); }
    .app[aria-current] > span { font-weight: 600; }
    .go { display: flex; align-items: center; gap: 10px; min-width: 0; border-radius: 8px; }
    .go .ic { flex: none; color: var(--muted); }
    .go b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .go small { color: var(--muted); font-size: 12.5px; white-space: nowrap; }
  `;

  const PANEL = `
    :host { position: fixed; inset: 0; z-index: 2147483002; pointer-events: none; }
    .pop { position: fixed; width: min(320px, calc(100vw - 16px)); padding: 10px; overflow-y: auto; overscroll-behavior: contain; pointer-events: auto;
      background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-lift);
      transform-origin: var(--from, left top); transition: opacity 200ms var(--settle), transform 200ms var(--settle), visibility 0s; -webkit-app-region: no-drag; }
    .pop[hidden] { display: block; visibility: hidden; opacity: 0; transform: scale(.94); pointer-events: none;
      transition: opacity 140ms ease, transform 140ms ease, visibility 0s linear 140ms; }
    .pop .grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; }
    .pop .app { gap: 6px; padding: 10px 2px 8px; font-size: 12px; line-height: 1.3; }
    .pop .app .ic { width: 32px; height: 32px; }
    .pop hr { border: 0; border-top: 1px solid var(--line); margin: 8px 4px; }
    .pop .go { padding: 7px 8px; font-size: 13px; }
    .pop .go .ic { width: 20px; height: 20px; }
    .pop .none { margin: 6px 8px; color: var(--muted); font-size: 13px; text-wrap: pretty; }
    @media ${PHONE} {
      .pop { left: 0 !important; right: 0; top: auto !important; bottom: 0; width: auto; max-height: calc(100dvh - 48px) !important; border-width: 1px 0 0; border-radius: 16px 16px 0 0;
        padding: 14px max(12px, env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px)); }
      .pop[hidden] { transform: translateY(24px); }
      .pop .go { min-height: 44px; font-size: 15px; }
      .pop .app { font-size: 12.5px; }
      .pop .app .ic { width: 40px; height: 40px; }
    }
    @media (prefers-reduced-motion: reduce) { .pop, .pop[hidden] { transform: none; transition: opacity 150ms linear; } }
  `;

  const SCREEN = `
    :host { display: block; flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; background: var(--card); color: var(--ink); }
    .in { max-width: 820px; margin: 0 auto; padding: clamp(24px, 6vh, 64px) 24px 48px; }
    h1 { margin: 0 0 28px; font-size: 26px; line-height: 1.2; font-weight: 600; letter-spacing: -.01em; }
    section + section { margin-top: 32px; }
    .sub { margin: 0 0 8px; font-size: 13px; }
    .grid.apps { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; margin: 0 -10px; }
    .in .app { gap: 9px; padding: 14px 6px 12px; font-size: 13.5px; line-height: 1.35; }
    .in .app .ic { width: 48px; height: 48px; }
    .places { list-style: none; margin: 0 -10px; padding: 0; }
    .in .go { min-height: 44px; padding: 8px 10px; font-size: 14.5px; }
    .in .go .ic { width: 22px; height: 22px; }
    .in .go small { margin-left: auto; padding-left: 16px; }
    .work .ic { color: var(--accent-ink); }
    @media ${PHONE} {
      .in { padding: 20px 16px calc(32px + env(safe-area-inset-bottom, 0px)); }
      .grid.apps { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .in .app { font-size: 12.5px; }
      .grid.apps, .places { margin: 0 -6px; }
    }
  `;

  // Said on the page itself, not in a shadow: an own-bar page's button is not
  // there until there are apps to open, and the Drive's listing gives its
  // place to the home screen while that is up.
  const PAGE = `
    html:not(.marble-has-apps) [data-marble-apps] { display: none !important; }
    html.marble-at-root .main > :not(marble-root) { display: none !important; }
  `;

  const h = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const nameOf = (p) => String(p ?? '').split('/').pop();

  // ---------------------------------------------------------------- what is there

  const readKept = () => {
    try { return JSON.parse(localStorage.getItem(KEPT) ?? 'null'); } catch { return null; }
  };
  // The last answer, so a page has its button before it has asked.
  let known = readKept() ?? { apps: [], seeded: {} };
  let asked = null;

  function take(settings) {
    known = { apps: settings.apps ?? [], seeded: settings.seeded ?? {}, latest: settings.latest ?? null };
    try { localStorage.setItem(KEPT, JSON.stringify(known)); } catch { /* private mode: asked again next page */ }
    draw();
  }
  const refresh = () => (asked ??= Promise.resolve(window.marble?.drive?.settings?.())
    .then((settings) => { if (settings?.apps) take(settings); })
    .catch(() => {})
    .finally(() => { asked = null; }));

  // ---------------------------------------------------------------- drawing

  const hrefOf = (path) => window.marble?.href?.(path) ?? `/a/${encodeURIComponent(path)}`;
  const folderHref = (folder) => `${ON_DRIVE ? '' : '/'}#/${encodeURIComponent(folder)}`;
  // The Drive's own work: its folder, or its whole listing before it has one.
  // From another page `/` lands there by itself.
  const workHref = () => (WORK ? folderHref(WORK) : ON_DRIVE ? '#/' : '/');
  const workName = () => (WORK ? nameOf(WORK) : 'Drive');
  const glyphFor = (app) => {
    if (app.glyph && GLYPHS[app.glyph]) return app.glyph;
    const seed = Object.keys(known.seeded).find((id) => known.seeded[id] === app.path);
    return SEEDED[seed] ?? 'doc';
  };

  function mark(app) {
    const box = h('span', 'ic');
    if (app.icon && !app.glyph) {
      const img = h('img');
      img.src = app.icon;
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      box.append(img);
    } else {
      box.classList.add('drawn');
      box.innerHTML = svg(glyphFor(app));
    }
    return box;
  }

  function tile(app) {
    const a = h('a', 'app');
    a.href = hrefOf(app.path);
    a.title = app.name;
    if (app.path === HERE) a.setAttribute('aria-current', 'page');
    a.append(mark(app), h('span', '', app.name));
    return a;
  }

  function line(href, glyph, name, says = '') {
    const a = h('a', 'go');
    a.href = href;
    const box = h('span', 'ic');
    box.innerHTML = svg(glyph);
    a.append(box, h('b', '', name));
    if (says) a.append(h('small', '', says));
    return a;
  }

  /** Arrows walk a grid of tiles by where they are on the screen, so Down goes
   *  to the one below however many columns there is room for. */
  function walk(root, event) {
    const step = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
    if (!step || event.altKey || event.metaKey || event.ctrlKey) return;
    const at = root.activeElement;
    const all = [...root.querySelectorAll('a')];
    if (!all.includes(at)) return;
    event.preventDefault();
    const i = all.indexOf(at);
    if (step[0]) { all[(i + step[0] + all.length) % all.length].focus(); return; }
    const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [x, y] = mid(at);
    const past = all.map((el) => [el, ...mid(el)]).filter(([, , ey]) => (ey - y) * step[1] > 8);
    past.sort((a, b) => Math.abs(a[2] - y) - Math.abs(b[2] - y) || Math.abs(a[1] - x) - Math.abs(b[1] - x));
    past[0]?.[0].focus();
  }

  // ---------------------------------------------------------------- the panel

  const panel = h('marble-apps');
  panel.setAttribute('data-marble-transient', '');
  const inside = panel.attachShadow({ mode: 'open' });
  inside.innerHTML = `<style>${TOKENS}${PARTS}${PANEL}</style><div class="pop" role="dialog" aria-label="Apps" hidden></div>`;
  const pop = inside.querySelector('.pop');
  let anchor = null;

  function fill() {
    const grid = h('div', 'grid');
    grid.append(...known.apps.map(tile));
    pop.replaceChildren();
    if (known.apps.length) pop.append(grid, h('hr'));
    else pop.append(h('p', 'none', 'No apps here yet. Open a page and choose Show in Apps from the menu on its name.'));
    pop.append(line(workHref(), 'folder', workName()));
    if (ROOT) pop.append(line(folderHref(TOP), 'apps', 'Home screen'));
  }

  function place() {
    if (matchMedia(PHONE).matches || !anchor?.isConnected) {
      pop.style.top = pop.style.left = pop.style.maxHeight = '';
      pop.style.setProperty('--from', 'center bottom');
      return;
    }
    const r = anchor.getBoundingClientRect();
    const right = r.left + r.width / 2 > innerWidth / 2;
    const left = right ? r.right - pop.offsetWidth : r.left;
    pop.style.left = `${Math.max(8, Math.min(left, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${r.bottom + 6}px`;
    pop.style.maxHeight = `${Math.max(160, innerHeight - r.bottom - 14)}px`;
    pop.style.setProperty('--from', `${right ? 'right' : 'left'} top`);
  }

  function hide({ focus = false } = {}) {
    if (pop.hidden) return;
    pop.hidden = true;
    anchor?.setAttribute('aria-expanded', 'false');
    if (focus) anchor?.focus({ preventScroll: true });
  }

  function show(from) {
    anchor = from;
    fill();
    place();
    pop.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    pop.querySelector('a')?.focus({ preventScroll: true });
    refresh();
  }

  pop.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hide({ focus: true });
    } else walk(inside, event);
  });
  // A link on the Drive page may only change the folder, and leave this up.
  pop.addEventListener('click', (event) => {
    if (event.target.closest('a') && !event.metaKey && !event.ctrlKey && !event.shiftKey) hide();
  });
  addEventListener('pointerdown', (event) => {
    const path = event.composedPath();
    if (!pop.hidden && !path.includes(pop) && !path.includes(anchor)) hide();
  }, true);
  addEventListener('resize', () => { if (!pop.hidden) place(); });
  addEventListener('hashchange', () => hide());

  // ---------------------------------------------------------------- the home screen

  let screen = null;
  let tree = null;

  const folderNow = () => {
    try { return decodeURIComponent(location.hash.replace(/^#\/?/, '')); } catch { return ''; }
  };
  /** The home screen is `#/~`; and once the work has a folder of its own, the
   *  top of the drive is it too, since the listing there would be the same
   *  things without their names. */
  const atRoot = () => ON_DRIVE && Boolean(ROOT) && (folderNow() === TOP || (Boolean(WORK) && folderNow() === ''));

  const count = (entry) => {
    const n = entry.children?.length ?? 0;
    return n ? `${n} ${n === 1 ? 'item' : 'items'}` : '';
  };

  /** What the system keeps: at the top of the drive and neither the person's
   *  folder nor an app. Before the work has a folder, everything at the top is
   *  theirs but the pages the host knows and the folders it writes. */
  function keptBySystem() {
    if (!tree) return [];
    const apps = new Set(known.apps.map((app) => app.path));
    const seeded = new Set(Object.values(known.seeded).filter(Boolean));
    const top = (tree.children ?? []).filter((e) => !apps.has(e.path) && e.path !== HOME_DOC && e.path !== WORK);
    if (WORK) return top.filter((e) => e.kind !== 'file');
    const days = known.latest?.includes('/') ? known.latest.split('/')[0] : null;
    return top.filter((e) => (e.kind === 'folder' ? ['Chats', 'System', days].includes(e.path) : seeded.has(e.path)));
  }

  function drawScreen() {
    if (!screen) return;
    const box = h('div', 'in');
    box.append(h('h1', '', ROOT));
    const section = (title, body, className = '') => {
      const s = h('section', className);
      const head = h('h2', 'sub', title);
      s.append(head, body);
      box.append(s);
    };
    if (known.apps.length) {
      const grid = h('div', 'grid apps');
      grid.append(...known.apps.map(tile));
      section('Apps', grid);
    }
    const list = (rows) => {
      const ul = h('ul', 'places');
      for (const row of rows) { const li = h('li'); li.append(row); ul.append(li); }
      return ul;
    };
    const work = WORK ? tree?.children?.find((e) => e.path === WORK) : null;
    section('Your work', list([line(workHref(), 'folder', workName(), work ? count(work) : '')]), 'work');
    const kept = keptBySystem();
    if (kept.length) {
      section('Kept by the system', list(kept.map((e) => (e.kind === 'folder'
        ? line(folderHref(e.path), 'folder', nameOf(e.path), count(e))
        : line(hrefOf(e.path), 'doc', nameOf(e.path))))));
    }
    const root = screen.shadowRoot;
    const at = root.activeElement?.getAttribute?.('href');
    root.querySelector('.in')?.remove();
    root.append(box);
    if (at) [...root.querySelectorAll('a')].find((a) => a.getAttribute('href') === at)?.focus({ preventScroll: true });
  }

  function showScreen() {
    const main = document.querySelector('.main');
    const up = atRoot() && Boolean(main);
    document.documentElement.classList.toggle('marble-at-root', up);
    if (!up) { screen?.remove(); screen = null; return; }
    if (!screen) {
      screen = h('marble-root');
      screen.setAttribute('data-marble-transient', '');
      screen.attachShadow({ mode: 'open' }).innerHTML = `<style>${TOKENS}${PARTS}${SCREEN}</style>`;
      screen.shadowRoot.addEventListener('keydown', (event) => walk(screen.shadowRoot, event));
      window.marbleAgentUI?.watchPageTheme?.(screen);
      main.append(screen);
    }
    drawScreen();
    readTree();
    refresh();
  }

  let reading = false;
  function readTree() {
    if (reading || !screen) return;
    reading = true;
    Promise.resolve(window.marble?.drive?.tree?.('', { files: false }))
      .then((next) => { if (next?.children?.length) { tree = next; drawScreen(); } }, () => {})
      .finally(() => { reading = false; });
  }

  // ---------------------------------------------------------------- the page

  const any = () => known.apps.length > 0 || Boolean(ROOT);

  function draw() {
    document.documentElement.classList.toggle('marble-has-apps', any());
    document.querySelector('marble-shell')?.toggleAttribute('data-apps', any());
    if (!pop.hidden) {
      const at = [...pop.querySelectorAll('a')].indexOf(inside.activeElement);
      fill();
      if (at >= 0) pop.querySelectorAll('a')[at]?.focus({ preventScroll: true });
      place();
    }
    drawScreen();
  }

  window.marbleApps = {
    /** Open the panel under `from`, or put it away. */
    toggle(from) {
      if (pop.hidden || anchor !== from) show(from);
      else hide();
    },
    hide,
    get any() { return any(); },
    has: (path) => known.apps.some((app) => app.path === path),
    /** Put a page among the apps, or take it out. */
    async set(path, on) {
      const answer = await window.marble.drive.setApp(path, on);
      await refresh();
      return answer;
    },
    top: TOP,
  };

  const mount = () => {
    const style = h('style', '', PAGE);
    style.setAttribute('data-marble-transient', '');
    document.head.append(style);
    document.body.append(panel);
    window.marbleAgentUI?.watchPageTheme?.(panel);
    draw();
    // On the document, so a button the page draws later works too.
    document.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-marble-apps]');
      if (!button) return;
      event.preventDefault();
      window.marbleApps.toggle(button);
    });
    if (ON_DRIVE) {
      showScreen();
      addEventListener('hashchange', showScreen);
    }
    const listen = () => {
      refresh();
      // Only the Drive page listens: it has the drive's stream open already,
      // and a browser has few enough of those (runtime/tab-rest.js). Any other
      // page asks again when the panel is opened.
      if (!ON_DRIVE) return;
      let queued = 0;
      window.marble?.drive?.on?.('settings', refresh);
      window.marble?.drive?.on?.('*', () => { clearTimeout(queued); queued = setTimeout(readTree, 400); });
    };
    if (window.marble?.drive) listen();
    else addEventListener('marble:ready', listen, { once: true });
  };
  if (document.body) mount();
  else addEventListener('DOMContentLoaded', mount, { once: true });
})();

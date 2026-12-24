// The file viewer: a file in the drive that is not a document, drawn as what
// it is (server/file-view.js serves the page and says which file, and which
// kind, from runtime/file-kinds.js).
//
//   JSON      a tree you fold, filter and copy paths out of; or its source.
//   Markdown  the page it describes, with an outline beside it and its task
//             boxes tickable; or its source.
//   HTML      the page itself, running in a sandbox that holds nothing of the
//             drive's; or its source.
//   the rest  drawn by a viewer of its own (runtime/viewers/index.js), loaded
//             when it is needed; or, for a file that is words, its source.
//
// Edit (the bar, or E) opens the text in an editor; Save writes it over the
// file, if the file is still the version this page read. JSON is checked as
// you type, Markdown is drawn beside you as you type, HTML is redrawn when you
// save. The page keeps no state of its own worth keeping: the file is the
// state, and the page watches it, so an edit made anywhere else shows up here.

(() => {
  const main = document.getElementById('fv');
  if (!main) return;
  const D = main.dataset;
  const PATH = D.path;
  const NAME = D.name;
  const VIEW = D.view;
  const HOME = D.home || 'drive';
  const EDITABLE = D.editable === '1';
  const MAX = Number(D.max) || 8 * 1024 * 1024;
  const FOLDER = PATH.includes('/') ? PATH.slice(0, PATH.lastIndexOf('/')) : '';
  let site = { base: D.siteBase || '', scope: D.siteScope || '', at: Date.now() };

  const TEXT = D.text === '1';
  const TAG = { json: 'JSON', md: 'MD', html: 'HTML' }[VIEW] || (D.ext || '').toUpperCase().slice(0, 8) || (TEXT ? 'TEXT' : 'FILE');
  const MODES = {
    json: [['tree', 'Tree'], ['source', 'Source']],
    md: [['preview', 'Preview'], ['source', 'Source']],
    html: [['page', 'Page'], ['source', 'Source']],
    text: [['source', 'Source']],
  }[VIEW] || (TEXT ? [['app', D.label || 'View'], ['source', 'Source']] : [['app', D.label || 'View']]);
  // A page this long as one block of text stops a tab. The start is shown,
  // and the whole file is a download away.
  const SHOW_MAX = 6 * 1024 * 1024;

  // ------------------------------------------------------------------ bits

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  function el(tag, attrs = {}, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
    return node;
  }
  const svg = (d, extra = '') =>
    `<svg class="i" viewBox="0 0 20 20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}${extra}</svg>`;
  const ICON = {
    drive: svg('<path d="M3 6.2a1.7 1.7 0 0 1 1.7-1.7h3l1.6 1.8h6a1.7 1.7 0 0 1 1.7 1.7v6.6a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 14.6z"/>'),
    edit: svg('<path d="M12.6 4.2a1.8 1.8 0 0 1 2.6 2.6L7.7 14.3 4.5 15.1l.8-3.2z"/><path d="m11.4 5.4 2.6 2.6"/>'),
    open: svg('<path d="M8.2 4.6H5.4a1.4 1.4 0 0 0-1.4 1.4v8.6A1.4 1.4 0 0 0 5.4 16H14a1.4 1.4 0 0 0 1.4-1.4v-2.8"/><path d="M11.4 4h4.6v4.6M16 4l-6.6 6.6"/>'),
    download: svg('<path d="M10 3.8v8.4M6.6 8.9 10 12.3l3.4-3.4"/><path d="M4.2 13.6v1.2A1.4 1.4 0 0 0 5.6 16.2h8.8a1.4 1.4 0 0 0 1.4-1.4v-1.2"/>'),
    search: svg('<circle cx="8.8" cy="8.8" r="4.6"/><path d="m12.3 12.3 3.9 3.9"/>'),
    copy: svg('<rect x="7" y="7" width="9" height="9" rx="1.8"/><path d="M13 7V5.4A1.4 1.4 0 0 0 11.6 4H5.4A1.4 1.4 0 0 0 4 5.4v6.2A1.4 1.4 0 0 0 5.4 13H7"/>'),
    reload: svg('<path d="M15.6 10a5.6 5.6 0 1 1-1.7-4"/><path d="M14.4 3.4v3.2h-3.2"/>'),
  };
  const fileHref = (p, extra = '') => `/drive/file?path=${encodeURIComponent(p)}${extra}`;
  const viewHref = (p) => '/view/' + p.split('/').map(encodeURIComponent).join('/');
  const driveHref = (folder) => `/a/${encodeURIComponent(HOME)}#/${folder}`;
  const bytes = (n) =>
    n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;
  function ago(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    if (s < 86400 * 6) return `${Math.round(s / 86400)} d ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  /** A link in the file, as a path from the drive's root: `../a.png` from
   *  `docs/` is `a.png`. Null for one that climbs out of the drive. */
  function resolvePath(rel) {
    const parts = rel.startsWith('/') ? [] : FOLDER ? FOLDER.split('/') : [];
    for (const seg of rel.split('/')) {
      if (seg === '' || seg === '.') continue;
      if (seg === '..') {
        if (!parts.length) return null;
        parts.pop();
      } else parts.push(seg);
    }
    return parts.join('/');
  }
  const siteHrefFor = (drivePath) => {
    if (!site.base) return null;
    if (site.scope && !(drivePath === site.scope || drivePath.startsWith(site.scope + '/'))) return null;
    const rest = site.scope ? drivePath.slice(site.scope.length + 1) : drivePath;
    return site.base + rest.split('/').map(encodeURIComponent).join('/');
  };
  /** A fresh sandbox address once the one this page was handed is near its
   *  twelve hours. */
  async function freshSite() {
    if (Date.now() - site.at < 11 * 3600 * 1000) return;
    const r = await fetch(`/drive/site-href?path=${encodeURIComponent(PATH)}`, { cache: 'no-store' }).catch(() => null);
    if (r?.ok) {
      const j = await r.json();
      site = { base: j.base, scope: j.scope, at: Date.now() };
    }
  }

  // ------------------------------------------------------------------ state

  const state = {
    text: '',
    bom: false,
    crlf: false,
    version: D.version,
    bytes: Number(D.bytes) || 0,
    modified: Number(D.modified) || 0,
    mode: MODES[0][0],
    editing: false,
    saving: false,
    data: undefined,
    error: null,
    gone: false,
    // Words in an encoding a save would change, and a start without its end,
    // are read here and not edited.
    encoding: 'utf-8',
    cut: false,
  };
  const canEdit = () => EDITABLE && state.encoding === 'utf-8' && !state.cut;
  try {
    const kept = localStorage.getItem(`fv:mode:${VIEW}`);
    if (MODES.some(([m]) => m === kept)) state.mode = kept;
  } catch {}

  // ------------------------------------------------------------------ the bar

  const crumbs = el('nav', { class: 'fv-crumbs', 'aria-label': 'Where this file is' });
  crumbs.append(el('a', { href: driveHref(''), 'data-tip': 'The Drive' }, 'Drive'));
  if (FOLDER) {
    let at = '';
    for (const seg of FOLDER.split('/')) {
      at = at ? `${at}/${seg}` : seg;
      crumbs.append(el('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }), el('a', { href: driveHref(at), text: seg }));
    }
  }
  crumbs.append(el('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }), el('h1', { text: NAME, title: PATH }));
  const tag = el('span', { class: 'tag', text: TAG, title: `${TAG} file` });
  const meta = el('span', { class: 'fv-meta' });
  const say = el('span', { class: 'fv-state', role: 'status', 'aria-live': 'polite' });
  const where = el('div', { class: 'fv-where' }, crumbs, tag, meta, say);

  const seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Show the file as' });
  for (const [mode, label] of MODES) {
    seg.append(el('button', { type: 'button', 'data-mode': mode, 'aria-pressed': String(mode === state.mode), onclick: () => setMode(mode) }, label));
  }
  const editBtn = el('button', { type: 'button', class: 'btn-line', 'data-tip': VIEW === 'html' ? 'Edit the page’s HTML' : 'Edit this file', 'data-key': 'E', onclick: () => startEdit() });
  editBtn.innerHTML = ICON.edit + '<span>Edit</span>';
  function paintEdit() {
    editBtn.hidden = !TEXT;
    editBtn.disabled = !canEdit();
    editBtn.dataset.tip = canEdit()
      ? VIEW === 'html' ? 'Edit the page’s HTML' : 'Edit this file'
      : state.encoding !== 'utf-8' ? `Saved as ${state.encoding}, which can’t be edited here` : `Too large to edit here (over ${bytes(Math.min(MAX, SHOW_MAX))})`;
  }
  paintEdit();
  seg.hidden = MODES.length < 2;
  const openBtn = el('a', {
    class: 'btn-icon',
    target: '_blank',
    rel: 'noopener',
    'data-tip': VIEW === 'html' ? 'Open the page in a tab of its own' : 'Open the plain file in a new tab',
    hidden: !['html', 'pdf', 'image', 'video', 'audio'].includes(VIEW) && !TEXT,
    html: ICON.open,
    'aria-label': VIEW === 'html' ? 'Open the page in a tab of its own' : 'Open the plain file',
  });
  const dlBtn = el('a', { class: 'btn-icon', href: fileHref(PATH, '&download=1'), download: NAME, 'data-tip': 'Download', 'aria-label': 'Download', html: ICON.download });
  const viewActions = el('div', { class: 'fv-actions' }, seg, editBtn, openBtn, dlBtn);

  const cancelBtn = el('button', { type: 'button', class: 'btn-line', onclick: () => cancelEdit() }, 'Cancel');
  const saveBtn = el('button', { type: 'button', class: 'btn-fill', 'data-tip': 'Save and go back to reading', 'data-key': '⌘↵', onclick: () => save({ close: true }) }, 'Save');
  const writeSeg = el('div', { class: 'seg only-phone', role: 'group', 'aria-label': 'Show' });
  const editActions = el('div', { class: 'fv-actions', hidden: true }, writeSeg, cancelBtn, saveBtn);

  const bar = el('header', { class: 'fv-bar' }, where, viewActions, editActions);
  const note = el('div', { class: 'fv-note', hidden: true, role: 'alert' });
  const stage = el('div', { class: 'fv-stage' });
  main.append(bar, note, stage);

  // Everything under the bar is measured from it, and on a phone it wraps.
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${bar.offsetHeight}px`)).observe(bar);

  function paintMeta() {
    meta.textContent = `${bytes(state.bytes)}${state.modified ? ` · Edited ${ago(state.modified)}` : ''}`;
    openBtn.href = VIEW === 'html' ? siteHrefFor(PATH) || fileHref(PATH, '&raw=1') : fileHref(PATH, '&raw=1');
  }
  setInterval(paintMeta, 60_000);

  function setSay(words, tone = '') {
    say.textContent = words;
    if (tone) say.dataset.tone = tone;
    else delete say.dataset.tone;
  }

  function showNote(words, buttons = [], tone = '') {
    note.replaceChildren(el('p', { text: words }), ...buttons);
    if (tone) note.dataset.tone = tone;
    else delete note.dataset.tone;
    note.hidden = false;
  }
  const hideNote = () => {
    note.hidden = true;
    note.replaceChildren();
  };

  // A tip for a control whose word is not enough: after a rest, or at once on
  // keyboard focus. The title it may also carry is left for the assistive kind.
  const tip = el('div', { class: 'tip', role: 'tooltip' });
  document.body.append(tip);
  let tipTimer = 0;
  function tipFor(node, now) {
    clearTimeout(tipTimer);
    const show = () => {
      tip.innerHTML = esc(node.dataset.tip) + (node.dataset.key ? `<kbd>${esc(node.dataset.key)}</kbd>` : '');
      const r = node.getBoundingClientRect();
      tip.style.left = '0px';
      tip.style.top = '0px';
      tip.dataset.on = '';
      const w = tip.offsetWidth;
      tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
      tip.style.top = `${r.bottom + 8}px`;
    };
    if (now) show();
    else tipTimer = setTimeout(show, 750);
  }
  const tipOff = () => {
    clearTimeout(tipTimer);
    delete tip.dataset.on;
  };
  document.addEventListener('pointerover', (e) => {
    const node = e.target.closest?.('[data-tip]');
    if (node && e.pointerType === 'mouse') tipFor(node, false);
    else if (!node) tipOff();
  });
  document.addEventListener('focusin', (e) => {
    const node = e.target.closest?.('[data-tip]');
    if (node && node.matches(':focus-visible')) tipFor(node, true);
    else tipOff();
  });
  document.addEventListener('pointerdown', tipOff, true);
  document.addEventListener('scroll', tipOff, true);

  // ------------------------------------------------------------------ reading

  function decode(buf) {
    const b = new Uint8Array(buf);
    state.encoding = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
    if (state.encoding === 'utf-8') {
      try {
        // `stream`: a file cut at the limit may end inside a character.
        new TextDecoder('utf-8', { fatal: true }).decode(b, { stream: state.cut });
      } catch {
        state.encoding = 'windows-1252';
      }
    }
    let text = new TextDecoder(state.encoding, { ignoreBOM: true }).decode(buf);
    state.bom = text.charCodeAt(0) === 0xfeff;
    if (state.bom) text = text.slice(1);
    state.crlf = /\r\n/.test(text.slice(0, 20000));
    return state.crlf ? text.replace(/\r\n/g, '\n') : text;
  }

  async function load() {
    // Bytes are the viewer's to fetch: all of a photo, a few KB of a film.
    // Here only the version is asked for.
    const want = !TEXT ? 'bytes=0-0' : !['json', 'md', 'html'].includes(VIEW) && state.bytes > SHOW_MAX ? `bytes=0-${SHOW_MAX - 1}` : null;
    const r = await fetch(fileHref(PATH, '&raw=1'), { cache: 'no-store', headers: want && state.bytes ? { Range: want } : {} }).catch(() => null);
    if (!r || !r.ok) {
      stage.replaceChildren(el('div', { class: 'fv-empty' }, el('strong', { text: r?.status === 404 ? 'This file is not there any more' : 'This file could not be read' }), r?.status === 404 ? 'It was moved, renamed or deleted.' : 'Try reloading the page.'));
      return false;
    }
    state.version = r.headers.get('X-Marble-File-Version') || state.version;
    const total = /\/(\d+)$/.exec(r.headers.get('Content-Range') || '');
    state.cut = TEXT && r.status === 206 && Boolean(total) && Number(total[1]) > SHOW_MAX;
    const got = await r.arrayBuffer();
    if (TEXT) state.text = decode(got);
    state.bytes = total ? Number(total[1]) : Number(r.headers.get('Content-Length')) || got.byteLength;
    paintEdit();
    const [, mtime] = /-(\d+)$/.exec(state.version) || [];
    if (mtime) state.modified = Number(mtime);
    parse();
    paintMeta();
    return true;
  }

  function parse() {
    state.data = undefined;
    state.error = null;
    if (VIEW !== 'json') return;
    try {
      state.data = JSON.parse(state.text);
    } catch (err) {
      state.error = jsonError(err, state.text);
    }
  }

  /** Where JSON first goes wrong, and why, in words: read through the way a
   *  parser would, only when JSON.parse has already said no (which browsers
   *  say with or without a place). Null if it reads as valid after all. */
  function jsonFault(text) {
    let i = 0;
    const n = text.length;
    const ws = () => {
      while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++;
    };
    const fail = (why) => {
      throw { at: i, why };
    };
    function string() {
      i++;
      while (i < n) {
        const c = text[i];
        if (c === '"') return void i++;
        if (c === '\\') i += 2;
        else if (c === '\n') fail('A line break inside a string');
        else i++;
      }
      fail('A string that never ends');
    }
    function value() {
      ws();
      const c = text[i];
      if (c === '{') {
        i++;
        ws();
        if (text[i] === '}') return void i++;
        for (;;) {
          ws();
          if (text[i] !== '"') fail(text[i] === undefined ? 'The text ends inside an object' : text[i] === "'" ? 'Keys take double quotes' : 'Expected a key in double quotes');
          string();
          ws();
          if (text[i] !== ':') fail('Expected a colon after the key');
          i++;
          value();
          ws();
          if (text[i] === ',') {
            i++;
            ws();
            if (text[i] === '}') fail('A comma before the closing brace');
            continue;
          }
          if (text[i] === '}') return void i++;
          fail(text[i] === undefined ? 'The text ends inside an object' : 'Expected a comma or a closing brace');
        }
      }
      if (c === '[') {
        i++;
        ws();
        if (text[i] === ']') return void i++;
        for (;;) {
          ws();
          if (text[i] === ',') fail('A missing value between commas');
          value();
          ws();
          if (text[i] === ',') {
            i++;
            ws();
            if (text[i] === ']') fail('A comma before the closing bracket');
            continue;
          }
          if (text[i] === ']') return void i++;
          fail(text[i] === undefined ? 'The text ends inside a list' : 'Expected a comma or a closing bracket');
        }
      }
      if (c === '"') return string();
      if (c === "'") fail('Strings take double quotes');
      if (c === '-' || (c >= '0' && c <= '9')) {
        const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
        if (!m) fail('Not a number');
        i += m[0].length;
        return;
      }
      for (const w of ['true', 'false', 'null']) if (text.startsWith(w, i)) return void (i += w.length);
      if (i >= n) fail('The text ends before a value');
      if (text.startsWith('//', i) || text.startsWith('/*', i)) fail('JSON has no comments');
      fail(`Unexpected ${JSON.stringify(c)}`);
    }
    try {
      value();
      ws();
      if (i < n) fail('More text after the end');
      return null;
    } catch (e) {
      return e && e.at !== undefined ? e : null;
    }
  }

  /** Where a JSON.parse failure is, as a line and column and a reason. */
  function jsonError(err, text) {
    const fault = text.length < 20_000_000 ? jsonFault(text) : null;
    if (fault) {
      const before = text.slice(0, fault.at);
      return { line: before.split('\n').length, col: before.length - before.lastIndexOf('\n'), why: fault.why };
    }
    const msg = String(err.message || err);
    let line = 0;
    let col = 0;
    const lc = /line (\d+) column (\d+)/i.exec(msg);
    const pos = /position (\d+)/i.exec(msg);
    if (lc) {
      line = Number(lc[1]);
      col = Number(lc[2]);
    } else if (pos) {
      const before = text.slice(0, Number(pos[1]));
      line = before.split('\n').length;
      col = before.length - before.lastIndexOf('\n');
    } else if (/end of (JSON )?(data|input)/i.test(msg)) {
      line = text.split('\n').length;
      col = 1;
    }
    const why = msg
      .replace(/^JSON\.parse: /, '')
      .replace(/ in JSON at position \d+.*$/, '')
      .replace(/ at line \d+ column \d+ of the JSON data$/, '')
      .replace(/^SyntaxError: /, '')
      .replace(/, ".*" is not valid JSON$/s, '');
    return { line, col, why: why.charAt(0).toUpperCase() + why.slice(1) };
  }

  // -------------------------------------------------------------- highlight

  const KW = {
    js: 'await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async true false null undefined',
    ts: 'interface type enum implements private public protected readonly as declare namespace abstract keyof satisfies',
    py: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
    sh: 'if then else elif fi for while in do done case esac function return local export exit set unset source echo cd',
    go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false',
    rust: 'as async await break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    java: 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long new null package private protected public return short static super switch this throw throws try void while true false',
    c: 'auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define class namespace public private template typename nullptr true false',
    rb: 'begin break case class def do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require',
    sql: 'select from where and or not insert into values update set delete create table drop alter join left right inner outer on group by order having limit as distinct union null is in like',
    css: '',
    json: 'true false null',
    yaml: 'true false null yes no',
  };
  const ALIAS = { javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js', typescript: 'ts', tsx: 'ts', python: 'py', bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', golang: 'go', rs: 'rust', kotlin: 'java', swift: 'java', scala: 'java', cpp: 'c', 'c++': 'c', h: 'c', cs: 'c', csharp: 'c', ruby: 'rb', yml: 'yaml', scss: 'css', less: 'css', jsonc: 'json', json5: 'json', htm: 'html', xml: 'html', svg: 'html', vue: 'html', markdown: 'md' };
  const kwCache = {};
  function kwSet(lang) {
    if (!kwCache[lang]) {
      const words = (KW[lang] || '') + (lang === 'ts' ? ' ' + KW.js : '');
      kwCache[lang] = new Set(words.split(/\s+/).filter(Boolean).map((w) => (lang === 'sql' ? w.toUpperCase() : w)));
    }
    return kwCache[lang];
  }
  const span = (cls, text) => `<span class="${cls}">${esc(text)}</span>`;

  /** Code as HTML with its parts marked — quietly, and only by what a
   *  tokenizer this size can be sure of. Past 1.5 MB it is left plain. */
  // Every language the small one below does not know, coloured by highlight.js
  // once it has arrived (`draw` waits for it).
  let hljs = null;
  const HL = { keyword: 't-k', built_in: 't-k', type: 't-k', 'selector-tag': 't-k', section: 't-k', string: 't-s', regexp: 't-s', link: 't-s', addition: 't-s', symbol: 't-s', bullet: 't-p', number: 't-n', literal: 't-n', deletion: 't-n', comment: 't-c', quote: 't-c', doctag: 't-c', meta: 't-c', tag: 't-p', name: 't-tag', attr: 't-attr', attribute: 't-attr', property: 't-attr', 'selector-class': 't-tag', 'selector-id': 't-tag', punctuation: 't-p' };
  function highlight(text, langIn) {
    if (hljs && langIn && text.length < 1_500_000 && hljs.getLanguage(langIn)) {
      return hljs.highlight(text, { language: langIn, ignoreIllegals: true }).value.replace(/class="hljs-([\w-]+)[^"]*"/g, (all, name) => `class="${HL[name] || ''}"`);
    }
    const lang = ALIAS[String(langIn || '').toLowerCase()] || String(langIn || '').toLowerCase();
    if (text.length > 1_500_000) return esc(text);
    if (lang === 'html') return hlHtml(text);
    if (lang === 'md') return hlMd(text);
    if (!(lang in KW)) return esc(text);
    const hash = ['py', 'sh', 'rb', 'yaml'].includes(lang);
    const parts = [];
    if (lang === 'py') parts.push(String.raw`(?<s>"""[\s\S]*?"""|'''[\s\S]*?''')`);
    parts.push(hash ? String.raw`(?<c>#[^\n]*)` : lang === 'sql' ? String.raw`(?<c>--[^\n]*|\/\*[\s\S]*?\*\/)` : lang === 'json' ? '(?<c>(?!))' : String.raw`(?<c>\/\/[^\n]*|\/\*[\s\S]*?\*\/)`);
    parts.push(String.raw`(?<q>"(?:[^"\\\n]|\\.)*"(?<key>\s*:)?|'(?:[^'\\\n]|\\.)*'` + (['js', 'ts', 'go'].includes(lang) ? '|`(?:[^`\\\\]|\\\\[\\s\\S])*`' : '') + ')');
    parts.push(String.raw`(?<n>-?\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b)`);
    parts.push(String.raw`(?<w>[A-Za-z_$][\w$]*)`);
    const re = new RegExp(parts.join('|'), 'g');
    const kws = kwSet(lang);
    let out = '';
    let at = 0;
    for (const m of text.matchAll(re)) {
      out += esc(text.slice(at, m.index));
      const g = m.groups;
      if (g.c !== undefined) out += span('t-c', m[0]);
      else if (g.s !== undefined) out += span('t-s', m[0]);
      else if (g.q !== undefined) {
        if (g.key && (lang === 'json' || lang === 'yaml')) out += span('jt-k', m[0].slice(0, m[0].length - g.key.length)) + esc(g.key);
        else out += span('t-s', m[0]);
      } else if (g.n !== undefined) out += span('t-n', m[0]);
      else if (g.w !== undefined) {
        const w = lang === 'sql' ? m[0].toUpperCase() : m[0];
        out += kws.has(w) ? span(['true', 'false', 'null', 'None', 'True', 'False', 'nil', 'undefined'].includes(m[0]) ? 't-n' : 't-k', m[0]) : esc(m[0]);
      }
      at = m.index + m[0].length;
    }
    return out + esc(text.slice(at));
  }

  function hlHtml(text) {
    const re = /<!--[\s\S]*?-->|<![^>]*>|<\/?[A-Za-z][^>]*>/g;
    let out = '';
    let at = 0;
    let m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(at, m.index));
      const tok = m[0];
      at = m.index + tok.length;
      if (tok.startsWith('<!')) {
        out += span('t-c', tok);
        continue;
      }
      const t = /^(<\/?)([A-Za-z][\w:-]*)([\s\S]*?)(\/?>)$/.exec(tok);
      if (!t) {
        out += esc(tok);
        continue;
      }
      out += span('t-p', t[1]) + span('t-tag', t[2]);
      out += t[3].replace(/([^\s=]+)(\s*=\s*)?("[^"]*"|'[^']*'|[^\s"'>]+)?|([\s\S])/g, (all, name, eq, val, other) =>
        other !== undefined ? esc(other) : span('t-attr', name) + (eq ? esc(eq) : '') + (val ? span('t-s', val) : ''),
      );
      out += span('t-p', t[4]);
      const raw = /^<(script|style)\b/i.exec(tok);
      if (raw && !tok.endsWith('/>')) {
        const end = new RegExp(`</${raw[1]}\\s*>`, 'ig');
        end.lastIndex = at;
        const e = end.exec(text);
        const stop = e ? e.index : text.length;
        out += highlight(text.slice(at, stop), raw[1].toLowerCase() === 'script' ? 'js' : 'css');
        at = stop;
        re.lastIndex = stop;
      }
    }
    return out + esc(text.slice(at));
  }

  function hlMd(text) {
    let fence = null;
    return text
      .split('\n')
      .map((line) => {
        const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (fence) {
          if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
          return span('t-c', line);
        }
        if (f) {
          fence = f[1];
          return span('t-c', line);
        }
        if (/^ {0,3}#{1,6}\s/.test(line)) return span('t-k', line);
        if (/^ {0,3}>/.test(line)) return span('t-c', line);
        return esc(line)
          .replace(/^(\s*)([-*+]|\d+[.)])(\s)/, (a, s, mark, sp) => `${s}<span class="t-p">${mark}</span>${sp}`)
          .replace(/`[^`\n]+`/g, (c) => `<span class="t-s">${c}</span>`)
          .replace(/\]\(([^)\s]+)\)/g, (a, u) => `](<span class="t-s">${u}</span>)`);
      })
      .join('\n');
  }

  // ------------------------------------------------------------- the source

  function sourceView(text, lang, { badLine = 0, wrap = false } = {}) {
    const lines = text.split('\n').length;
    const nums = el('pre', { class: 'src-nums', 'aria-hidden': 'true' });
    if (badLine) {
      const n = [];
      for (let i = 1; i <= lines; i++) n.push(i === badLine ? `<span class="bad">${i}</span>` : String(i));
      nums.innerHTML = n.join('\n');
    } else {
      let s = '';
      for (let i = 1; i <= lines; i++) s += i === lines ? i : `${i}\n`;
      nums.textContent = s;
    }
    const code = el('pre', { class: 'src-code', tabindex: '0', 'aria-label': `${NAME}, as text` });
    let body = highlight(text, lang);
    if (badLine) {
      const all = body.split('\n');
      if (all[badLine - 1] !== undefined) all[badLine - 1] = `<span class="src-line-bad">${all[badLine - 1] || ' '}</span>`;
      body = all.join('\n');
    }
    code.innerHTML = body;
    const box = el('div', { class: 'src' }, nums, code);
    if (wrap) {
      box.dataset.wrap = '';
      nums.remove();
      box.style.gridTemplateColumns = 'minmax(0, 1fr)';
    }
    return box;
  }

  // -------------------------------------------------------------------- JSON

  const isObj = (v) => v !== null && typeof v === 'object';
  const KEY_RE = /^[A-Za-z_$][\w$]*$/;
  const pathText = (path) =>
    '$' + path.map((k) => (typeof k === 'number' ? `[${k}]` : KEY_RE.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`)).join('');
  const pathKey = (path) => path.map(String).join('\u0000');
  const CHUNK = 200;
  let unpick = null;

  function jsonView() {
    if (state.error) {
      const box = el('div');
      box.append(
        el('div', { class: 'src-hint' }, el('span', { text: `Not valid JSON: ${state.error.why}${state.error.line ? ` (line ${state.error.line}, column ${state.error.col})` : ''}.` }), EDITABLE ? el('button', { type: 'button', class: 'btn-quiet', onclick: () => startEdit(state.error.line) }, 'Fix it') : null),
        sourceView(state.text, 'json', { badLine: state.error.line }),
      );
      return box;
    }
    const data = state.data;
    const rows = new Map();
    const tree = el('div', { class: 'jt', role: 'tree', 'aria-label': NAME });
    let picked = null;
    let query = '';
    let hits = [];
    let hitAt = -1;

    const count = (v) => (Array.isArray(v) ? v.length : Object.keys(v).length);
    const summary = (v) =>
      Array.isArray(v) ? `[${count(v) ? ` <b>${count(v).toLocaleString()}</b> ${count(v) === 1 ? 'item' : 'items'} ` : ''}]` : `{${count(v) ? ` <b>${count(v).toLocaleString()}</b> ${count(v) === 1 ? 'key' : 'keys'} ` : ''}}`;
    function peek(v) {
      if (Array.isArray(v)) return '';
      const keys = Object.keys(v);
      return keys.slice(0, 6).join(', ') + (keys.length > 6 ? ', …' : '');
    }
    function mark(text) {
      if (!query) return esc(text);
      const lower = text.toLowerCase();
      let out = '';
      let at = 0;
      let i;
      while ((i = lower.indexOf(query, at)) >= 0) {
        out += esc(text.slice(at, i)) + `<mark>${esc(text.slice(i, i + query.length))}</mark>`;
        at = i + query.length;
      }
      return out + esc(text.slice(at));
    }
    function valueHtml(v) {
      if (typeof v === 'string') {
        const shown = JSON.stringify(v);
        if (/^https?:\/\/\S+$/.test(v) && v.length < 2000) return `<span class="jt-v t-s">"<a class="jt-url" href="${esc(v)}" target="_blank" rel="noopener noreferrer">${mark(v)}</a>"</span>`;
        return `<span class="jt-v t-s">${mark(shown)}</span>`;
      }
      if (v === null) return `<span class="jt-v t-null">null</span>`;
      return `<span class="jt-v t-n">${mark(String(v))}</span>`;
    }

    function makeRow(key, v, path, depth) {
      const row = el('div', { class: 'jt-row', role: 'treeitem', tabindex: '-1', 'aria-level': String(depth + 1) });
      row.style.setProperty('--d', depth);
      row._path = path;
      row._v = v;
      let html = isObj(v) && count(v) ? '<button class="jt-tw" type="button" tabindex="-1" aria-hidden="true"></button>' : '<span class="jt-pad"></span>';
      if (key !== undefined) {
        html += typeof key === 'number' ? `<span class="jt-i">${key}</span>` : `<span class="jt-k">${mark(key)}</span>`;
        html += '<span class="jt-colon">:</span>';
      }
      if (isObj(v)) {
        html += `<span class="jt-sum">${summary(v)}</span>`;
        const p = peek(v);
        if (p) html += `<span class="jt-peek">${esc(p)}</span>`;
        if (count(v)) row.setAttribute('aria-expanded', 'false');
      } else html += valueHtml(v);
      row.innerHTML = html;
      rows.set(pathKey(path), row);
      return row;
    }

    function kidsOf(row) {
      let kids = row._kids;
      if (!kids) {
        kids = row._kids = el('div', { class: 'jt-kids', role: 'group' });
        kids._shown = 0;
        row.after(kids);
        moreKids(row, CHUNK);
      }
      return kids;
    }
    function moreKids(row, n) {
      const kids = row._kids;
      const v = row._v;
      const depth = row._path.length + 1;
      const keys = Array.isArray(v) ? null : Object.keys(v);
      const total = keys ? keys.length : v.length;
      const end = Math.min(total, kids._shown + n);
      kids.querySelector(':scope > .jt-more')?.remove();
      const frag = document.createDocumentFragment();
      for (let i = kids._shown; i < end; i++) {
        const key = keys ? keys[i] : i;
        const child = makeRow(key, v[key], [...row._path, key], depth);
        frag.append(child);
      }
      kids.append(frag);
      kids._shown = end;
      if (end < total) {
        const more = el('div', { class: 'jt-more' });
        more.style.setProperty('--d', depth);
        more.append(el('button', { type: 'button', class: 'btn-quiet', onclick: () => moreKids(row, CHUNK * 5) }, `Show ${Math.min(CHUNK * 5, total - end).toLocaleString()} more of ${total.toLocaleString()}`));
        kids.append(more);
      }
    }
    function open(row, on = true) {
      if (!row.hasAttribute('aria-expanded')) return;
      row.setAttribute('aria-expanded', String(on));
      if (on) kidsOf(row).hidden = false;
      else if (row._kids) row._kids.hidden = true;
    }
    const isOpen = (row) => row.getAttribute('aria-expanded') === 'true';

    function pick(row, focus = true) {
      if (picked) picked.removeAttribute('aria-selected');
      picked = row;
      if (!row) {
        pickBar.hidden = true;
        return;
      }
      row.setAttribute('aria-selected', 'true');
      if (focus) row.focus({ preventScroll: true });
      pickPath.textContent = pathText(row._path);
      pickBar.hidden = false;
    }

    // The root, and as much of it open as reads at a glance: whole levels,
    // while they come to a few hundred rows.
    const root = makeRow(undefined, data, [], 0);
    tree.append(root);
    if (isObj(data)) {
      let level = [root];
      let budget = 400;
      for (let depth = 0; depth < 4 && level.length; depth++) {
        const n = level.reduce((s, r) => s + (isObj(r._v) ? Math.min(count(r._v), CHUNK) : 0), 0);
        if (depth > 0 && n > budget) break;
        budget -= n;
        const next = [];
        for (const r of level) {
          if (!isObj(r._v) || !count(r._v)) continue;
          open(r);
          next.push(...r._kids.querySelectorAll(':scope > .jt-row'));
        }
        level = next;
      }
    }

    // A press on the chevron, the key or the count opens or closes; anywhere
    // on the row picks it. Selecting text picks without moving the focus.
    tree.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const row = e.target.closest('.jt-row');
      if (!row) return;
      const selecting = Boolean(window.getSelection()?.toString());
      if (!selecting && e.target.closest('.jt-tw, .jt-sum, .jt-peek, .jt-k, .jt-i')) open(row, !isOpen(row));
      pick(row, !selecting);
    });
    // A tree, by the keyboard: up and down through what is showing, right to
    // open or step in, left to close or step out.
    const visible = () => [...tree.querySelectorAll('.jt-row')].filter((r) => r.offsetParent !== null);
    tree.addEventListener('keydown', (e) => {
      const row = e.target.closest('.jt-row');
      if (!row) return;
      const all = visible();
      const i = all.indexOf(row);
      let to = null;
      if (e.key === 'ArrowDown') to = all[i + 1];
      else if (e.key === 'ArrowUp') to = all[i - 1];
      else if (e.key === 'Home') to = all[0];
      else if (e.key === 'End') to = all[all.length - 1];
      else if (e.key === 'ArrowRight') {
        if (row.hasAttribute('aria-expanded') && !isOpen(row)) open(row);
        else to = all[i + 1];
      } else if (e.key === 'ArrowLeft') {
        if (isOpen(row)) open(row, false);
        else to = rows.get(pathKey(row._path.slice(0, -1)));
      } else if (e.key === 'Enter' || e.key === ' ') open(row, !isOpen(row));
      else if ((e.metaKey || e.ctrlKey) && e.key === 'c' && !window.getSelection()?.toString()) {
        copyValue();
      } else return;
      e.preventDefault();
      if (to) {
        pick(to);
        to.scrollIntoView({ block: 'nearest' });
      }
    });

    // Find: every key and value that holds the words, opened to and marked.
    function search(q) {
      query = q.trim().toLowerCase();
      hits = [];
      hitAt = -1;
      const found = [];
      if (query) {
        const walk = (v, path) => {
          if (found.length >= 2000) return;
          if (isObj(v)) {
            const keys = Array.isArray(v) ? null : Object.keys(v);
            const n = keys ? keys.length : v.length;
            for (let i = 0; i < n; i++) {
              const k = keys ? keys[i] : i;
              const at = [...path, k];
              if (keys && k.toLowerCase().includes(query)) found.push(at);
              else if (!isObj(v[k]) && String(v[k]).toLowerCase().includes(query)) found.push(at);
              walk(v[k], at);
            }
          }
        };
        walk(data, []);
      }
      // Redrawn with the marks, keeping what was open.
      const was = [...rows.values()].filter(isOpen).map((r) => pathKey(r._path));
      rows.clear();
      tree.replaceChildren();
      const r0 = makeRow(undefined, data, [], 0);
      tree.append(r0);
      if (isObj(data) && count(data)) open(r0);
      for (const key of was) {
        const r = rows.get(key);
        if (r) open(r);
      }
      for (const path of found) {
        const r = reveal(path);
        if (r) hits.push(r);
      }
      countEl.textContent = query ? (found.length ? `${found.length >= 2000 ? '2,000+' : found.length.toLocaleString()} found` : 'Nothing found') : '';
      if (hits.length) step(1);
    }
    function reveal(path) {
      let row = rows.get('');
      for (let i = 0; i < path.length && row; i++) {
        open(row);
        const key = pathKey(path.slice(0, i + 1));
        let next = rows.get(key);
        if (!next && row._kids) {
          const keys = Array.isArray(row._v) ? null : Object.keys(row._v);
          const index = keys ? keys.indexOf(path[i]) : path[i];
          if (index >= row._kids._shown) moreKids(row, index - row._kids._shown + 1);
          next = rows.get(key);
        }
        row = next;
      }
      return row;
    }
    function step(dir) {
      if (!hits.length) return;
      hits[hitAt]?.querySelectorAll('mark').forEach((m) => m.removeAttribute('data-now'));
      hitAt = (hitAt + dir + hits.length) % hits.length;
      const r = hits[hitAt];
      r.querySelectorAll('mark').forEach((m) => m.setAttribute('data-now', ''));
      pick(r, false);
      r.scrollIntoView({ block: 'center' });
      countEl.textContent = `${hitAt + 1} of ${hits.length.toLocaleString()}`;
    }

    const input = el('input', { type: 'text', enterkeyhint: 'search', placeholder: 'Find a key or value', 'aria-label': 'Find a key or value', autocomplete: 'off', spellcheck: 'false' });
    let searchTimer = 0;
    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => search(input.value), 160);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(searchTimer);
        if (query !== input.value.trim().toLowerCase()) search(input.value);
        else step(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        input.value = '';
        search('');
      }
    });
    const field = el('label', { class: 'field', html: ICON.search });
    field.append(input);
    const countEl = el('span', { class: 'jv-count', 'aria-live': 'polite' });

    function setAll(on) {
      if (!on) {
        for (const r of rows.values()) if (r._path.length) open(r, false);
        const r0 = rows.get('');
        if (r0) open(r0);
        return;
      }
      // Everything, as far as a page can hold: past 5,000 rows it stops.
      let made = rows.size;
      const queue = [rows.get('')];
      while (queue.length && made < 5000) {
        const r = queue.shift();
        if (!r || !isObj(r._v) || !count(r._v)) continue;
        const before = rows.size;
        open(r);
        made += rows.size - before;
        queue.push(...r._kids.querySelectorAll(':scope > .jt-row'));
      }
      if (queue.length) countEl.textContent = 'Opened the first 5,000 rows';
    }

    const tools = el('div', { class: 'jv-tools' }, field, countEl, el('span', { class: 'grow' }),
      el('button', { type: 'button', class: 'btn-quiet', onclick: () => setAll(true) }, 'Open all'),
      el('button', { type: 'button', class: 'btn-quiet', onclick: () => setAll(false) }, 'Close all'));

    // What is picked: its path, and copying it or its value.
    const pickPath = el('code');
    async function copy(text, btn, done) {
      try {
        await navigator.clipboard.writeText(text);
        const was = btn.textContent;
        btn.textContent = done;
        setTimeout(() => (btn.textContent = was), 1200);
      } catch {}
    }
    const copyPathBtn = el('button', { type: 'button', class: 'btn-quiet', onclick: () => picked && copy(pathText(picked._path), copyPathBtn, 'Copied') }, 'Copy path');
    const copyValueBtn = el('button', { type: 'button', class: 'btn-quiet', onclick: () => copyValue() }, 'Copy value');
    function copyValue() {
      if (!picked) return;
      const v = picked._v;
      copy(isObj(v) ? JSON.stringify(v, null, 2) : typeof v === 'string' ? v : String(v), copyValueBtn, 'Copied');
    }
    const pickBar = el('div', { class: 'jv-pick', hidden: true }, pickPath, copyPathBtn, copyValueBtn);
    unpick = () => pick(null);

    const box = el('div', { class: 'jv' }, tools, tree, pickBar);
    box._focusFind = () => input.focus();
    if (!isObj(data)) tools.hidden = true;
    return box;
  }

  function jsonSourceView() {
    const oneLine = state.text.length > 2000 && state.text.indexOf('\n') > state.text.length - 3;
    if (!oneLine || state.error) return sourceView(state.text, 'json', { badLine: state.error?.line || 0 });
    const box = el('div');
    const body = el('div');
    let pretty = true;
    const toggle = el('button', { type: 'button', class: 'btn-quiet' });
    const paint = () => {
      body.replaceChildren(sourceView(pretty ? JSON.stringify(state.data, null, 2) : state.text, 'json', { wrap: !pretty }));
      toggle.textContent = pretty ? 'Show it as saved' : 'Show it laid out';
    };
    toggle.addEventListener('click', () => {
      pretty = !pretty;
      paint();
    });
    box.append(el('div', { class: 'src-hint' }, el('span', { text: 'This file is saved on one line; shown here laid out.' }), toggle), body);
    paint();
    return box;
  }

  // ---------------------------------------------------------------- Markdown

  function splitFront(text) {
    const m = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
    if (!m) return { front: null, body: text, offset: 0 };
    const front = [];
    for (const line of m[1].split('\n')) {
      const kv = /^([A-Za-z0-9_.-]+):\s*(.*)$/.exec(line);
      if (kv) front.push([kv[1], kv[2].replace(/^["']|["']$/g, '')]);
      else if (front.length && /^\s+/.test(line)) front[front.length - 1][1] += ' ' + line.trim();
    }
    return { front, body: text.slice(m[0].length), offset: m[0].length };
  }

  /** Where each task box's mark is in the text, in the order they are drawn,
   *  so ticking one writes the one character it stands for. */
  function taskMarks(text) {
    const out = [];
    let fence = null;
    let offset = 0;
    for (const line of text.split('\n')) {
      const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      } else if (f) fence = f[1];
      else {
        const m = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/.exec(line);
        if (m) out.push(offset + m[1].length);
      }
      offset += line.length + 1;
    }
    return out;
  }

  function slugger() {
    const seen = new Map();
    return (text) => {
      let s = text.toLowerCase().trim().replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s+/g, '-');
      if (!s) s = 'section';
      const n = seen.get(s) || 0;
      seen.set(s, n + 1);
      return n ? `${s}-${n}` : s;
    };
  }

  function mdHtml(text) {
    const { front, body } = splitFront(text);
    const slug = slugger();
    let task = 0;
    const md = new window.marked.Marked({ gfm: true, breaks: false });
    md.use({
      renderer: {
        heading({ tokens, depth }) {
          const inner = this.parser.parseInline(tokens);
          const id = slug(inner.replace(/<[^>]+>/g, ''));
          return `<h${depth} id="${esc(id)}"><a class="md-anchor" href="#${esc(id)}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${depth}>\n`;
        },
        code({ text: code, lang }) {
          const l = String(lang || '').split(/\s/)[0];
          return `<pre data-lang="${esc(l)}"><code>${highlight(code, l)}</code></pre>\n`;
        },
        checkbox({ checked }) {
          return `<input type="checkbox" class="md-task" data-task="${task++}"${checked ? ' checked' : ''}> `;
        },
      },
    });
    let html = md.parse(body);
    if (front?.length) {
      html = `<dl class="front">${front.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` + html;
    }
    return window.DOMPurify.sanitize(html, {
      ADD_ATTR: ['data-task', 'data-lang', 'aria-hidden', 'tabindex'],
      FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select'],
      FORBID_ATTR: ['style'],
    });
  }

  /** The drawn page, its links pointed at what they name in this drive. */
  function mdArticle(text, { live = true } = {}) {
    const article = el('article', { class: 'md' });
    article.innerHTML = mdHtml(text);
    for (const a of article.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href');
      if (href.startsWith('#')) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        continue;
      }
      const [pathPart, hash = ''] = href.split('#');
      const target = resolvePath(decodeURIComponent(pathPart.split('?')[0]));
      if (target === null) continue;
      const ext = (/\.([A-Za-z0-9]+)$/.exec(target)?.[1] || '').toLowerCase();
      if (!pathPart) continue;
      if (['md', 'markdown', 'json', 'html', 'htm'].includes(ext)) a.href = viewHref(target) + (hash ? `#${hash}` : '');
      else if (ext === 'mrbl') a.href = `/a/${encodeURIComponent(target.slice(0, -5))}`;
      else if (!ext || pathPart.endsWith('/')) a.href = driveHref(target);
      else a.href = fileHref(target);
    }
    for (const img of article.querySelectorAll('img[src]')) {
      const src = img.getAttribute('src');
      img.loading = 'lazy';
      if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) continue;
      const target = resolvePath(decodeURIComponent(src.split(/[?#]/)[0]));
      if (target === null) continue;
      img.src = siteHrefFor(target) || fileHref(target);
    }
    for (const li of article.querySelectorAll('li')) if (li.querySelector(':scope > input.md-task, :scope > p > input.md-task')) li.classList.add('task');
    const boxes = [...article.querySelectorAll('input.md-task')];
    const marks = taskMarks(text);
    const tickable = live && EDITABLE && marks.length === boxes.length;
    for (const box of boxes) {
      box.disabled = !tickable;
      box.setAttribute('aria-label', 'Done');
    }
    if (tickable) {
      article.addEventListener('change', (e) => {
        const box = e.target.closest('input.md-task');
        if (box) tick(Number(box.dataset.task), box.checked, box);
      });
    }
    for (const pre of article.querySelectorAll('pre')) {
      const lang = pre.dataset.lang;
      if (lang) pre.prepend(el('span', { class: 'lang', 'aria-hidden': 'true', text: lang }));
      const btn = el('button', { type: 'button', class: 'btn-quiet copy' }, 'Copy');
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(pre.querySelector('code')?.textContent ?? '');
          btn.textContent = 'Copied';
          setTimeout(() => (btn.textContent = 'Copy'), 1200);
        } catch {}
      });
      pre.append(btn);
    }
    return article;
  }

  // Ticking a box writes the one character it stands for, straight to the file.
  async function tick(index, on, box) {
    const marks = taskMarks(state.text);
    const at = marks[index];
    if (at === undefined) return;
    const next = state.text.slice(0, at) + (on ? 'x' : ' ') + state.text.slice(at + 1);
    box.disabled = true;
    const ok = await write(next);
    box.disabled = false;
    if (!ok) box.checked = !on;
  }

  function mdView() {
    const wrap = el('div', { class: 'md-wrap' });
    const article = mdArticle(state.text);
    wrap.append(article);
    const heads = [...article.querySelectorAll('h2, h3')];
    if (heads.length >= 3) {
      const toc = el('nav', { class: 'md-toc', 'aria-label': 'On this page' }, el('p', { text: 'On this page' }));
      const links = new Map();
      for (const h of heads) {
        const a = el('a', { href: `#${h.id}`, 'data-l': h.tagName[1] });
        a.textContent = h.textContent.replace(/^#/, '');
        toc.append(a);
        links.set(h, a);
      }
      wrap.dataset.toc = '';
      wrap.prepend(toc);
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            for (const a of links.values()) a.removeAttribute('aria-current');
            links.get(e.target)?.setAttribute('aria-current', 'true');
          }
        },
        { rootMargin: '-10% 0px -75% 0px' },
      );
      heads.forEach((h) => io.observe(h));
    }
    return wrap;
  }

  // -------------------------------------------------------------------- HTML

  function htmlFrame() {
    const box = el('div', { class: 'hv' });
    const src = siteHrefFor(PATH);
    if (!src) {
      box.append(el('div', { class: 'fv-empty' }, el('strong', { text: 'This page can’t be shown here' }), 'Open the plain file from the bar instead.'));
      return box;
    }
    const frame = el('iframe', {
      src,
      title: NAME,
      sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock allow-presentation',
      allow: 'fullscreen; clipboard-write',
      referrerpolicy: 'no-referrer',
    });
    box.append(frame);
    return box;
  }

  // ----------------------------------------------------------------- drawing

  function setMode(mode) {
    state.mode = mode;
    try {
      localStorage.setItem(`fv:mode:${VIEW}`, mode);
    } catch {}
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    draw();
  }

  // ------------------------------------------------- the other kinds of file

  let drawing = 0;
  let closeApp = null;
  const cutNote = () => (state.cut ? el('div', { class: 'src-hint' }, el('span', { text: `The first ${bytes(SHOW_MAX)} of ${bytes(state.bytes)}. Download the file for the rest.` })) : null);

  /** A viewer of its own, from runtime/viewers. One that cannot read the file
   *  says so and shows what can be shown: its words, or its bytes. */
  async function drawApp(turn, y) {
    document.body.dataset.mode = 'app';
    const box = el('div', { class: 'fa' });
    const waiting = setTimeout(() => turn === drawing && stage.replaceChildren(el('div', { class: 'fv-empty', text: 'Opening…' })), 250);
    try {
      const { open } = await import(D.app);
      const close = await open(box, {
        name: NAME, path: PATH, folder: FOLDER, kind: VIEW, ext: D.ext, size: state.bytes, version: state.version,
        text: TEXT ? state.text : null, cut: state.cut, converts: D.convert === '1',
        url: fileHref(PATH, '&raw=1'), el, svg, ICON, bytes, showNote, hideNote, highlight, sourceView, mdArticle,
        jsonTree: (data) => { state.data = data; return jsonView(); },
        write: (text) => (canEdit() ? write(text) : false),
      });
      if (turn !== drawing) return close?.();
      closeApp = close;
      clearTimeout(waiting);
      stage.replaceChildren(...[cutNote(), box].filter(Boolean));
      if (y) scrollTo(0, y);
    } catch (err) {
      clearTimeout(waiting);
      if (turn !== drawing) return;
      console.error(err);
      const why = el('div', { class: 'fv-empty' }, el('strong', { text: 'This file could not be drawn' }), err?.plain || `It may be damaged, or a version of the format this viewer does not read. ${err?.message ? `(${err.message})` : ''}`);
      const below = el('div');
      stage.replaceChildren(why, below);
      if (TEXT) below.append(sourceView(state.text, D.lang));
      else {
        const { open } = await import(D.app);
        await open(below, { name: NAME, path: PATH, folder: FOLDER, kind: 'bytes', ext: D.ext, size: state.bytes, version: state.version, url: fileHref(PATH, '&raw=1'), el, svg, ICON, bytes, showNote, hideNote });
      }
    }
  }

  async function draw({ keep = false } = {}) {
    if (state.editing) return;
    const y = keep ? scrollY : 0;
    let view;
    const turn = (drawing += 1);
    closeApp?.();
    closeApp = null;
    if (!['json', 'md', 'html'].includes(VIEW)) {
      if (state.mode === 'app') return drawApp(turn, y);
      if (!hljs && D.lang && state.text.length < 1_500_000) {
        hljs = await import('/runtime/lib/highlight.js').then((m) => m.default, () => null);
        if (turn !== drawing) return;
      }
      view = el('div', {}, cutNote(), sourceView(state.text, D.lang, { wrap: !D.lang && VIEW === 'text' }));
    } else if (state.mode === 'source') view = VIEW === 'json' ? jsonSourceView() : sourceView(state.text, VIEW === 'md' ? 'md' : 'html', { wrap: VIEW === 'md' });
    else if (VIEW === 'json') view = jsonView();
    else if (VIEW === 'md') view = mdView();
    else {
      await freshSite();
      view = htmlFrame();
    }
    stage.replaceChildren(view);
    document.body.dataset.mode = state.mode;
    if (keep) scrollTo(0, y);
    else if (location.hash && VIEW === 'md') document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }

  // ------------------------------------------------------------------ editing

  let editor = null;

  function lineCount(text) {
    let n = 1;
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++;
    return n;
  }

  function startEdit(line = 0) {
    if (!canEdit() || state.editing || state.gone) return;
    state.editing = true;
    scrollTo(0, 0);
    hideNote();
    viewActions.hidden = true;
    editActions.hidden = false;
    document.body.dataset.editing = '';
    const wrap = VIEW === 'md' || (VIEW === 'text' && !D.lang);
    const split = VIEW === 'md' || VIEW === 'html';
    closeApp?.();
    closeApp = null;
    drawing += 1;
    const area = el('textarea', { spellcheck: VIEW === 'md' ? 'true' : 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': `${NAME}, editing` });
    if (wrap) area.dataset.wrap = '';
    area.value = state.text;
    const nums = el('pre', { class: 'ed-nums', 'aria-hidden': 'true' });
    const box = el('div', { class: 'ed-box' }, wrap ? null : nums, area);
    if (wrap) box.style.gridTemplateColumns = 'minmax(0, 1fr)';
    const foot = el('div', { class: 'ed-foot' });
    const check = el('span', { 'aria-live': 'polite' });
    const where = el('span');
    foot.append(check, el('span', { class: 'grow' }), where);
    if (VIEW === 'json') {
      foot.append(el('button', { type: 'button', class: 'btn-quiet', onclick: () => format() }, 'Lay out'));
    }
    const pane = el('div', { class: 'ed-pane' }, box, foot);
    const root = el('div', { class: 'ed' }, pane);
    let view = null;
    if (split) {
      view = el('div', { class: 'ed-view', 'aria-label': 'How it will look' });
      root.append(view);
      root.dataset.split = '';
      root.dataset.show = 'write';
      writeSeg.replaceChildren(
        el('button', { type: 'button', 'aria-pressed': 'true', 'data-show': 'write', onclick: () => showSide('write') }, 'Write'),
        el('button', { type: 'button', 'aria-pressed': 'false', 'data-show': 'read', onclick: () => showSide('read') }, VIEW === 'md' ? 'Preview' : 'Page'),
      );
      writeSeg.hidden = false;
    } else writeSeg.hidden = true;
    function showSide(side) {
      root.dataset.show = side;
      for (const b of writeSeg.children) b.setAttribute('aria-pressed', String(b.dataset.show === side));
      if (side === 'write') area.focus();
    }
    stage.replaceChildren(root);

    let lastLines = 0;
    let bad = 0;
    function paintNums() {
      if (wrap) return;
      const n = lineCount(area.value);
      if (n === lastLines && !bad && !nums.querySelector('.bad')) return;
      lastLines = n;
      if (bad) {
        const parts = [];
        for (let i = 1; i <= n; i++) parts.push(i === bad ? `<span class="bad">${i}</span>` : String(i));
        nums.innerHTML = parts.join('\n') + '\n';
      } else {
        let s = '';
        for (let i = 1; i <= n; i++) s += `${i}\n`;
        nums.textContent = s;
      }
      nums.scrollTop = area.scrollTop;
    }
    area.addEventListener('scroll', () => {
      nums.scrollTop = area.scrollTop;
      if (view && VIEW === 'md') {
        const f = area.scrollTop / Math.max(1, area.scrollHeight - area.clientHeight);
        view.scrollTop = f * (view.scrollHeight - view.clientHeight);
      }
    });
    function paintWhere() {
      const before = area.value.slice(0, area.selectionStart);
      const ln = lineCount(before);
      where.textContent = `Line ${ln}, column ${before.length - before.lastIndexOf('\n')}`;
    }
    let checkTimer = 0;
    function validate() {
      if (VIEW !== 'json') return;
      try {
        JSON.parse(area.value);
        bad = 0;
        check.textContent = 'Valid JSON';
        check.dataset.tone = 'ok';
        editor.valid = true;
      } catch (err) {
        const e = jsonError(err, area.value);
        bad = e.line;
        check.textContent = `${e.why}${e.line ? ` · line ${e.line}, column ${e.col}` : ''}`;
        check.dataset.tone = 'danger';
        editor.valid = false;
      }
      lastLines = -1;
      paintNums();
    }
    let previewTimer = 0;
    function preview() {
      if (VIEW !== 'md' || !view) return;
      const y = view.scrollTop;
      const wrapEl = el('div', { class: 'md-wrap' }, mdArticle(area.value, { live: false }));
      view.replaceChildren(wrapEl);
      view.scrollTop = y;
    }
    function refreshPage() {
      if (VIEW !== 'html' || !view) return;
      view.replaceChildren(htmlFrame());
    }
    function changed() {
      const dirty = area.value !== state.text;
      if (dirty !== editor.dirty) {
        editor.dirty = dirty;
        saveBtn.disabled = false;
      }
      setSay(dirty ? 'Unsaved changes' : '', dirty ? 'caution' : '');
      paintNums();
      clearTimeout(checkTimer);
      checkTimer = setTimeout(validate, 180);
      clearTimeout(previewTimer);
      previewTimer = setTimeout(preview, 160);
    }
    area.addEventListener('input', changed);
    area.addEventListener('keyup', paintWhere);
    area.addEventListener('click', paintWhere);
    area.addEventListener('keydown', (e) => onKey(e, area));

    function format() {
      try {
        const laid = JSON.stringify(JSON.parse(area.value), null, 2) + (area.value.endsWith('\n') ? '\n' : '');
        area.focus();
        area.select();
        if (!document.execCommand('insertText', false, laid)) area.value = laid;
        changed();
      } catch {
        validate();
      }
    }

    editor = { area, dirty: false, valid: true, validate, refreshPage, preview, format };
    paintNums();
    validate();
    preview();
    refreshPage();
    setSay('');
    saveBtn.disabled = false;
    // The caret first, then the focus, so the browser does not carry the box
    // to the end of the text on its way in.
    if (line > 0) {
      const lines = area.value.split('\n');
      const at = lines.slice(0, line - 1).reduce((s, l) => s + l.length + 1, 0);
      area.setSelectionRange(at, at + (lines[line - 1]?.length ?? 0));
      area.focus({ preventScroll: true });
      const lh = parseFloat(getComputedStyle(area).lineHeight) || 20;
      area.scrollTop = Math.max(0, (line - 6) * lh);
    } else {
      area.setSelectionRange(0, 0);
      area.focus({ preventScroll: true });
      area.scrollTop = 0;
    }
    paintWhere();
  }

  // Keys a code editor is expected to have: Tab indents, Shift-Tab takes it
  // back, Enter keeps the line's indent (and a list going), ⌘S saves.
  function onKey(e, area) {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save({ close: false });
      return;
    }
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      save({ close: true });
      return;
    }
    if (e.key === 'Escape') {
      if (!editor.dirty) {
        e.preventDefault();
        cancelEdit();
      }
      return;
    }
    const v = area.value;
    const s = area.selectionStart;
    const t = area.selectionEnd;
    const insert = (text, from = s, to = t) => {
      area.setSelectionRange(from, to);
      if (!document.execCommand('insertText', false, text)) area.setRangeText(text, from, to, 'end');
    };
    if (e.key === 'Tab' && !mod && !e.altKey) {
      e.preventDefault();
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      if (!e.shiftKey && !v.slice(s, t).includes('\n')) {
        insert('  ');
        return;
      }
      const end = t > s && v[t - 1] === '\n' ? t - 1 : t;
      const block = v.slice(lineStart, end);
      const lines = block.split('\n');
      const out = e.shiftKey ? lines.map((l) => l.replace(/^( {1,2}|\t)/, '')) : lines.map((l) => '  ' + l);
      const next = out.join('\n');
      insert(next, lineStart, end);
      area.setSelectionRange(lineStart, lineStart + next.length);
      return;
    }
    if (e.key === 'Enter' && !mod && !e.shiftKey && !e.isComposing && s === t) {
      const lineStart = v.lastIndexOf('\n', s - 1) + 1;
      const line = v.slice(lineStart, s);
      let indent = /^[ \t]*/.exec(line)[0];
      if (VIEW === 'md') {
        const m = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?/.exec(line);
        if (m) {
          if (line.slice(m[0].length).trim() === '') {
            e.preventDefault();
            insert('', lineStart, s);
            return;
          }
          const mark = m[3] ? `${Number(m[3]) + 1}${m[4]}` : m[2];
          indent = `${m[1]}${mark}${m[5]}${m[6] ? '[ ] ' : ''}`;
        }
      } else if (/[{[(]\s*$/.test(line) || (VIEW === 'html' && /<[A-Za-z][^/>]*>\s*$/.test(line) && !/<(br|img|input|meta|link|hr)\b/i.test(line))) {
        const close = v[s];
        if ((close === '}' || close === ']' || close === ')') || (VIEW === 'html' && v.slice(s, s + 2) === '</')) {
          e.preventDefault();
          insert(`\n${indent}  \n${indent}`);
          const at = s + 1 + indent.length + 2;
          area.setSelectionRange(at, at);
          return;
        }
        indent += '  ';
      }
      e.preventDefault();
      insert(`\n${indent}`);
    }
  }

  function endEdit() {
    state.editing = false;
    editor = null;
    viewActions.hidden = false;
    editActions.hidden = true;
    delete document.body.dataset.editing;
    setSay('');
    draw();
  }

  let discardArmed = 0;
  function cancelEdit() {
    if (editor?.dirty && Date.now() - discardArmed > 3000) {
      discardArmed = Date.now();
      cancelBtn.textContent = 'Discard changes';
      setTimeout(() => (cancelBtn.textContent = 'Cancel'), 3000);
      return;
    }
    discardArmed = 0;
    cancelBtn.textContent = 'Cancel';
    hideNote();
    endEdit();
  }

  /** Writes `text` over the file, if it is still the version read. Answers
   *  whether it went. A refusal says why, under the bar, with what to do. */
  async function write(text, { force = false } = {}) {
    if (state.saving) return false;
    state.saving = true;
    saveBtn.disabled = true;
    setSay('Saving…');
    let out = state.crlf ? text.replace(/\n/g, '\r\n') : text;
    if (state.bom) out = '﻿' + out;
    let r = null;
    let body = {};
    try {
      r = await fetch('/drive/file/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: PATH, text: out, was: force ? null : state.version }),
      });
      body = await r.json().catch(() => ({}));
    } catch {}
    state.saving = false;
    saveBtn.disabled = false;
    if (r?.ok) {
      state.text = text;
      state.version = body.version;
      state.bytes = body.bytes;
      state.modified = body.modified;
      parse();
      paintMeta();
      hideNote();
      setSay('Saved', 'ok');
      setTimeout(() => {
        if (say.textContent === 'Saved') setSay('');
      }, 2000);
      return true;
    }
    if (r?.status === 409) {
      setSay('Not saved', 'danger');
      showNote(
        'This file was changed somewhere else since you opened it.',
        [
          el('button', { type: 'button', class: 'btn-line', onclick: () => reloadTheirs() }, 'Show their version'),
          el('button', { type: 'button', class: 'btn-fill', onclick: () => write(text, { force: true }).then((ok) => ok && state.editing && editor && afterSave(false)) }, 'Save mine over it'),
        ],
        'danger',
      );
      return false;
    }
    setSay('Not saved', 'danger');
    showNote(body.error ? `Not saved: ${body.error}.` : 'Not saved: the drive did not answer. Your text is still here.', [], 'danger');
    return false;
  }

  function afterSave(close) {
    if (!editor) return;
    editor.dirty = editor.area.value !== state.text;
    if (close) endEdit();
    else editor.refreshPage();
  }

  let invalidArmed = 0;
  async function save({ close }) {
    if (!editor || state.saving) return;
    const text = editor.area.value;
    if (VIEW === 'json' && !editor.valid && Date.now() - invalidArmed > 4000) {
      invalidArmed = Date.now();
      setSay('This is not valid JSON. Save again to save it anyway.', 'danger');
      return;
    }
    invalidArmed = 0;
    if (text === state.text) {
      if (close) endEdit();
      return;
    }
    if (await write(text)) afterSave(close);
  }

  async function reloadTheirs() {
    hideNote();
    if (state.editing) {
      state.editing = false;
      editor = null;
      viewActions.hidden = false;
      editActions.hidden = true;
      delete document.body.dataset.editing;
    }
    if (await load()) draw();
    setSay('Showing the version on the drive');
  }

  // ------------------------------------------------------------- watching

  // The file is the state: an edit made anywhere else (an agent, a script,
  // another tab) is drawn here too. Asked for one byte, every few seconds,
  // only while the tab is in front.
  async function watch() {
    if (document.hidden || state.saving) return;
    const r = await fetch(fileHref(PATH, '&raw=1'), { headers: { Range: 'bytes=0-0' }, cache: 'no-store' }).catch(() => null);
    if (!r) return;
    if (r.status === 404) {
      if (!state.gone) {
        state.gone = true;
        showNote('This file was moved, renamed or deleted.', [el('a', { class: 'btn-line', href: driveHref(FOLDER) }, 'Open its folder')], 'danger');
      }
      return;
    }
    const v = r.headers.get('X-Marble-File-Version');
    if (state.gone && r.ok) {
      state.gone = false;
      hideNote();
    }
    if (!v || v === state.version) return;
    if (state.editing) {
      if (note.hidden) {
        showNote('This file was changed somewhere else while you were editing.', [
          el('button', { type: 'button', class: 'btn-line', onclick: () => reloadTheirs() }, 'Show their version'),
        ]);
      }
      return;
    }
    if (await load()) draw({ keep: true });
  }
  setInterval(watch, 4000);
  document.addEventListener('visibilitychange', () => !document.hidden && watch());

  addEventListener('beforeunload', (e) => {
    if (editor?.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !state.editing && !e.target.closest?.('input, textarea')) unpick?.();
    if (e.target.closest?.('input, textarea, [contenteditable]')) return;
    const mod = e.metaKey || e.ctrlKey || e.altKey;
    if (!mod && (e.key === 'e' || e.key === 'E') && !state.editing) {
      e.preventDefault();
      startEdit();
    } else if (!mod && e.key === '/' && VIEW === 'json' && state.mode === 'tree' && !state.editing) {
      e.preventDefault();
      stage.firstChild?._focusFind?.();
    }
  });

  // ------------------------------------------------------------------ start

  paintMeta();
  stage.append(el('div', { class: 'fv-empty', text: 'Opening…' }));
  load().then((ok) => ok && draw());
})();

// The day's page, read for a phone (GET /drive/day).
//
// A drive with a daily run (server/daily.js) has one page that is the day:
// MARBLE_DRIVE_DAY_TARGET. The web opens that page. The iPhone app draws its
// own Today from what the page says, so this reads the page for the few things
// a Today screen is made of: the title, the date and the sky, the one to three
// things to do, the day's hours, the draft to push, and the page's colours.
//
// Read from the live page, not from what the run meant to write: a row ticked
// on the web, retitled, or added by hand reads as it is now. Whatever else the
// run wants a phone to have (the front page, the papers, the weather) it puts
// in `<meta name="day:brief" content="{…}">`, which is passed through as
// `brief`. A page with neither reads as a title and a link.
//
// Nothing here is particular to one person's page. It reads the classes the
// my-day skill writes; another page that writes them reads the same way.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', middot: '·' };

export function decode(text) {
  return String(text ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

/** Visible text of a slice of markup: tags dropped, entities read, space folded. */
export function textOf(markup) {
  return decode(String(markup ?? '').replace(/<svg[\s\S]*?<\/svg>/gi, '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** A start tag's attributes, in a map. A bare attribute reads as ''. */
export function attrsOf(tag) {
  const out = new Map();
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = String(tag).replace(/^<\s*[a-z0-9-]+/i, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(inner))) out.set(m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4] ?? ''));
  return out;
}

const hasClass = (attrs, name) => (attrs.get('class') ?? '').split(/\s+/).includes(name);

/** Every element `tag` whose class list holds `cls`: its attributes and its inner markup. */
function elements(source, tag, cls) {
  const found = [];
  const open = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  let m;
  while ((m = open.exec(source))) {
    const attrs = attrsOf(m[0]);
    if (cls && !hasClass(attrs, cls)) continue;
    const start = m.index + m[0].length;
    const end = closeOf(source, tag, start);
    found.push({ attrs, inner: source.slice(start, end), at: m.index });
  }
  return found;
}

/** Where the element opened just before `from` closes, counting nested ones of the same tag. */
function closeOf(source, tag, from) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  let m;
  while ((m = re.exec(source))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return source.length;
}

const first = (source, tag, cls) => elements(source, tag, cls)[0] ?? null;
const metaOf = (source, name) => {
  const m = new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, 'i').exec(source);
  return m ? decode(m[1]) : null;
};

/** A row the page ticks (`li.row`): what it says and whether it is done. */
function rowOf({ attrs, inner }) {
  const title = textOf(first(inner, 'div', 'title')?.inner ?? '');
  if (!title) return null;
  const why = textOf(first(inner, 'div', 'why')?.inner ?? '');
  const tips = [...inner.matchAll(/data-tip="([^"]*)"/g)].map((t) => decode(t[1]));
  const meta = textOf(first(inner, 'div', 'meta')?.inner ?? '');
  return {
    id: attrs.get('data-marble-id') ?? null,
    key: attrs.get('data-key') ?? null,
    title,
    ...(why ? { why } : {}),
    ...(tips.length ? { source: tips[0] } : {}),
    ...(meta ? { meta } : {}),
    done: attrs.has('data-done'),
    ...(attrs.has('data-pin') ? { pinned: true } : {}),
    ...(attrs.has('data-snooze') ? { snoozed: true } : {}),
  };
}

const ROLES = { bg: 'bg', panel: 'panel', ink: 'ink', muted: 'muted', faint: 'faint', line: 'line', accent: 'accent', 'accent-soft': 'accentSoft', 'accent-ink': 'accentInk', warm: 'warm', c1: 'c1', c2: 'c2', c3: 'c3', c4: 'c4' };

function rolesOf(block) {
  const out = {};
  for (const m of String(block ?? '').matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-f]{3,8})/gi)) {
    const role = ROLES[m[1].toLowerCase()];
    if (role) out[role] = m[2].toLowerCase();
  }
  return Object.keys(out).length ? out : null;
}

/** The page's colours: the light roles, and the dark ones where it has them. */
export function paletteOf(source) {
  const style = /<style id="nl-palette">([\s\S]*?)<\/style>/i.exec(source)?.[1];
  if (!style) return null;
  const light = rolesOf(/:root\s*\{([^}]*)\}/.exec(style)?.[1]);
  const dark = rolesOf(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/.exec(style)?.[1]);
  if (!light) return null;
  return { name: metaOf(source, 'day:palette'), light, ...(dark ? { dark } : {}) };
}

/** The day's hours, as the sheet shows them: a column per day, a time and a few words each. */
function hoursOf(source) {
  const section = elements(source, 'section').find((el) => el.attrs.get('data-comp') === 'today');
  if (!section) return [];
  return elements(section.inner, 'div', 'fx-day').map((day) => ({
    day: textOf(first(day.inner, 'p', 'fx-k')?.inner ?? ''),
    items: elements(day.inner, 'li').map((li) => ({
      time: textOf(first(li.inner, 'span', 'fx-t')?.inner ?? ''),
      what: textOf(first(li.inner, 'span', 'fx-w')?.inner ?? ''),
    })).filter((item) => item.what),
  })).filter((day) => day.items.length);
}

function briefOf(source) {
  const raw = metaOf(source, 'day:brief');
  if (!raw) return null;
  try {
    const brief = JSON.parse(raw);
    return brief && typeof brief === 'object' ? brief : null;
  } catch {
    return null;
  }
}

/**
 * The day, read off its page's source. `path` is the page's drive path.
 * Returns null when the source is not a day's page (no `day:date`).
 */
export function readDay(source, { path = null, modified = null } = {}) {
  const text = String(source ?? '');
  const date = metaOf(text, 'day:date') ?? metaOf(text, 'newsletter:date');
  if (!date) return null;
  const rows = elements(text, 'li', 'row');
  const listed = (kind) => rows.filter((row) => hasClass(row.attrs, kind)).map(rowOf).filter(Boolean);
  const pushTitle = textOf(first(text, 'h3', 'push-h')?.inner ?? '');
  const pushBody = textOf(first(text, 'p', 'push-b')?.inner ?? '');
  const rest = (() => {
    const nav = elements(text, 'nav').find((el) => el.attrs.get('data-comp') === 'rest');
    return nav ? elements(nav.inner, 'li').map((li) => textOf(li.inner)).filter(Boolean) : [];
  })();
  return {
    path,
    date,
    title: metaOf(text, 'day:title') || textOf(first(text, 'h1', 'fx-title')?.inner ?? '') || date,
    app: metaOf(text, 'day:app'),
    dateLine: textOf(first(text, 'span', 'date')?.inner ?? '') || null,
    edition: textOf(first(text, 'span', 'np-no')?.inner ?? '') || null,
    ear: textOf(first(text, 'span', 'np-ear')?.inner ?? '') || null,
    greeting: textOf(first(text, 'span', 'greet')?.inner ?? '') || null,
    summary: textOf(first(text, 'p', 'sub')?.inner ?? '') || null,
    focus: listed('focus'),
    todos: listed('todo'),
    hours: hoursOf(text),
    push: pushTitle ? { title: pushTitle, body: pushBody } : null,
    rest,
    palette: paletteOf(text),
    brief: briefOf(text),
    // How the day was last read on a phone, page or story: the page's own
    // reading toggle files it on <main class="page">.
    read: /<main\b[^>]*\bclass="page"[^>]*\sdata-read="(page|story)"/.exec(text)?.[1]
      ?? /<main\b[^>]*\sdata-read="(page|story)"[^>]*\bclass="page"/.exec(text)?.[1] ?? null,
    modified,
  };
}

/** The one-line form of a day, for a notification: its title and what to do. */
export function dayLine(day) {
  if (!day) return null;
  const open = (day.focus ?? []).filter((row) => !row.done).map((row) => row.title);
  return { title: day.title, body: open.length ? open.join(' · ') : (day.summary ?? '') };
}

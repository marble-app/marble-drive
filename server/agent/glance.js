// A drawing's glance: the few facts of a turn's progress widget that a
// surface smaller than the widget can carry.
//
// The widget a chat's turn draws (drawer.js) is HTML, with its own styles and
// sometimes a script, and only a web view can show it. A phone's lock screen,
// its Dynamic Island and its home-screen widgets cannot: they are drawn
// natively, from a few kilobytes of data, by a process that runs no HTML. So
// each drawing also carries its glance, as the drawing-progress skill asks:
//
//   <script type="application/json" data-glance>
//   {"title":"April 10","now":"Placing the tea house","done":3,"of":4,
//    "rows":[{"t":"Nishiki market","s":"done"},{"t":"Tea at Hakusasonso","s":"now"}]}
//   </script>
//
// A script of that type never runs, so the widget is unchanged. A drawing
// made before the skill asked for one, or one whose glance did not parse, is
// read for what it says plainly instead: its first heading, an "n of m", and
// its first few list rows.

const LIMITS = { title: 60, now: 90, row: 60, rows: 4 };
const STATES = new Set(['done', 'now', 'next', 'failed']);

const words = (text, n) => {
  const s = String(text ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};

const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100_000 ? Math.round(n) : null;
};

/** A glance with every field checked and cut to what a lock screen holds,
 *  or null when nothing in it is worth showing. */
export function tidyGlance(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  const title = words(raw.title, LIMITS.title);
  const now = words(raw.now, LIMITS.now);
  if (title) out.title = title;
  if (now) out.now = now;
  const done = count(raw.done);
  const of = count(raw.of);
  if (done !== null && of !== null && of > 0) {
    out.done = Math.min(done, of);
    out.of = of;
  }
  const rows = (Array.isArray(raw.rows) ? raw.rows : [])
    .map((row) => ({ t: words(typeof row === 'string' ? row : row?.t, LIMITS.row), s: STATES.has(row?.s) ? row.s : 'next' }))
    .filter((row) => row.t)
    .slice(0, LIMITS.rows);
  if (rows.length) out.rows = rows;
  return Object.keys(out).length ? out : null;
}

const GLANCE_SCRIPT = /<script\b[^>]*\bdata-glance\b[^>]*>([\s\S]*?)<\/script>/i;

/** What a row's markup says about it: done, under way, or still to come. */
function rowState(attrs, text) {
  const said = `${attrs} ${text.slice(0, 3)}`.toLowerCase();
  if (/\b(fail|failed|error|broken)\b/.test(said) || /^[✗✕×]/.test(text)) return 'failed';
  if (/\b(done|ok|pass|passed|complete|completed|checked|placed)\b/.test(said) || /^[✓✔☑]/.test(text)) return 'done';
  if (/\b(now|active|current|running|doing)\b/.test(said)) return 'now';
  return 'next';
}

/** The glance a drawing gives, or one read off what it plainly says. */
export function glanceOf(html) {
  const source = String(html ?? '');
  if (!source.trim()) return null;
  const marked = GLANCE_SCRIPT.exec(source);
  if (marked) {
    try {
      const tidy = tidyGlance(JSON.parse(marked[1]));
      if (tidy) return tidy;
    } catch {
      // A glance that does not parse is read like a drawing without one.
    }
  }
  const body = source
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const raw = {};
  const heading = /<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(body) ?? /<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/i.exec(body);
  if (heading) raw.title = heading[1];
  const fraction = /\b(\d{1,5})\s*(?:of|\/)\s*(\d{1,5})\b/i.exec(words(body, 2_000));
  if (fraction && Number(fraction[2]) > 0 && Number(fraction[1]) <= Number(fraction[2])) {
    raw.done = fraction[1];
    raw.of = fraction[2];
  }
  const rows = [];
  for (const m of body.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi)) {
    const text = words(m[2], LIMITS.row);
    if (text) rows.push({ t: text, s: rowState(m[1], text) });
    if (rows.length >= LIMITS.rows) break;
  }
  if (rows.length) raw.rows = rows;
  return tidyGlance(raw);
}

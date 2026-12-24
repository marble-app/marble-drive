// Pictures for an answer (the find_images tool).
//
// By words, from two free, keyless libraries of openly licensed pictures:
// Wikimedia Commons and Openverse (Flickr and other open collections). From
// pages, the picture a page says stands for it (og:image, twitter:image, its
// structured data) and, failing that, its largest pictures — which is how a
// product or a recipe gets its own photo rather than a lookalike. Every
// result is a direct https image URL with the page it came from, so the chat
// can show it and the person can go to its source.

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const API_UA = 'marble-drive/1.0 (answers)';
export const TIMEOUT_MS = 6_000;
const PAGE_MAX = 1_500_000;
export const COUNT_MAX = 12;
export const PAGES_MAX = 6;

async function get(url, { json = false, fetchImpl = fetch, timeout = TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'user-agent': json ? API_UA : UA } });
    if (!res.ok) return null;
    if (json) return await res.json();
    if (!/html|xml/.test(res.headers.get('content-type') || '')) return null;
    return { text: (await res.text()).slice(0, PAGE_MAX), url: res.url || url };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const httpsOnly = (src, base) => {
  try {
    const u = new URL(String(src).replace(/&amp;/g, '&'), base);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};
const NOT_A_PICTURE = /\.(svg|ico|gif)(\?|$)|logo|favicon|sprite|icon|avatar|placeholder|blank\.|pixel|spacer|badge/i;

async function openverse(query, n, opts) {
  const d = await get(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(20, n * 2)}&mature=false`, { ...opts, json: true });
  return (d?.results ?? [])
    .filter((r) => httpsOnly(r.url) && !/\.(svg|gif)(\?|$)/i.test(r.url))
    .map((r) => ({ image: r.url, title: String(r.title || query).slice(0, 120), page: r.foreign_landing_url || r.url, source: r.source || 'openverse', width: r.width || null, height: r.height || null }));
}

async function commons(query, n, opts) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6'
    + `&gsrlimit=${Math.min(20, n * 2)}&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=640`;
  const d = await get(url, { ...opts, json: true });
  return Object.values(d?.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => ({ p, info: p.imageinfo?.[0] }))
    .filter(({ info }) => info && /image\/(jpeg|png|webp)/.test(info.mime || '') && (info.width || 0) >= 300)
    .map(({ p, info }) => ({
      image: info.thumburl || info.url,
      title: String(p.title).replace(/^File:/, '').replace(/\.[a-z]+$/i, '').slice(0, 120),
      page: info.descriptionurl,
      source: 'wikimedia',
      width: info.thumbwidth || info.width || null,
      height: info.thumbheight || info.height || null,
    }));
}

/** The pictures a page offers: what it declares first, then its large <img>s. */
export function picturesInPage(html, pageUrl, n = 3) {
  const title = (/<title[^>]*>([^<]{1,160})/i.exec(html)?.[1] || pageUrl).trim();
  let source = '';
  try { source = new URL(pageUrl).hostname.replace(/^www\./, ''); } catch {}
  const found = [];
  const push = (src) => {
    const image = httpsOnly(src, pageUrl);
    if (!image || NOT_A_PICTURE.test(image) || found.some((f) => f.image === image)) return;
    found.push({ image, title, page: pageUrl, source, width: null, height: null });
  };
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!/(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']/i.test(m[0])) continue;
    const content = /content=["']([^"']+)["']/i.exec(m[0]);
    if (content) push(content[1]);
  }
  for (const m of html.matchAll(/"image"\s*:\s*(?:\[\s*)?(?:\{[^}]*?"url"\s*:\s*)?"(https?:[^"]+)"/gi)) push(m[1].replace(/\\\//g, '/'));
  const imgs = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = /\s(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i.exec(tag)?.[1] || /\ssrcset=["']([^"'\s]+)/i.exec(tag)?.[1];
    if (!src || src.startsWith('data:')) continue;
    imgs.push({ src, w: Number(/\swidth=["']?(\d+)/i.exec(tag)?.[1] || 0) });
  }
  imgs.sort((a, b) => b.w - a.w);
  for (const im of imgs.filter((im) => im.w >= 400 || (!im.w && /\.(jpe?g|webp|png)(\?|$)/i.test(im.src))).slice(0, 8)) push(im.src);
  return found.slice(0, n);
}

async function fromPage(page, n, opts) {
  const got = await get(page, opts);
  return got ? picturesInPage(got.text, got.url, n) : [];
}

const FILLER = new Set(['a', 'an', 'the', 'of', 'with', 'and', 'in', 'on', 'for', 'to', 'photo', 'photos', 'picture', 'pictures', 'image', 'images', 'pic', 'pics']);
/** The first two words that name the thing, when the query is longer than that. */
export function shorter(query) {
  const words = String(query).toLowerCase().split(/\s+/).filter((w) => w && !FILLER.has(w));
  return words.length > 2 ? words.slice(0, 2).join(' ') : null;
}

// Tracking parameters (utm_source and the rest) are not part of a picture's
// address. Wikimedia hands its thumbnails out with three of them, and an agent
// copying the address into a reply tends to drop them, after which the chat no
// longer knows it as a picture this tool found (pictures.js matches the address
// exactly). So they come off here, before the address is handed out or recorded.
export function withoutTracking(url) {
  try {
    const u = new URL(url);
    let dropped = false;
    for (const key of [...u.searchParams.keys()]) {
      if (/^utm_/i.test(key)) { u.searchParams.delete(key); dropped = true; }
    }
    return dropped ? u.href : url;
  } catch {
    return url;
  }
}

/** Pictures for `query` and/or `pages`, interleaved so no one source fills the answer. */
export async function findImages({ query = '', pages = [], count = 6 } = {}, opts = {}) {
  const n = Math.max(1, Math.min(COUNT_MAX, Number(count) || 6));
  const q = String(query ?? '').trim().slice(0, 200);
  const urls = (Array.isArray(pages) ? pages : []).map((p) => httpsOnly(p)).filter(Boolean).slice(0, PAGES_MAX);
  const jobs = urls.map((p) => fromPage(p, 3, opts));
  if (q) {
    jobs.push(commons(q, n, opts), openverse(q, n, opts));
    // Both libraries match every word: "steak pizzaiola tomato sauce" finds
    // nothing where "steak pizzaiola" finds plenty. The name, asked at once
    // beside the whole phrase, is what a long query falls back to.
    const short = shorter(q);
    if (short) jobs.push(commons(short, n, opts), openverse(short, n, opts));
  }
  const lists = await Promise.all(jobs.map((job) => job.catch(() => [])));
  const out = [];
  const seen = new Set();
  for (let i = 0; out.length < n && lists.some((l) => l[i]); i += 1) {
    for (const list of lists) {
      const found = list[i];
      const item = found ? { ...found, image: withoutTracking(found.image) } : null;
      if (item && !seen.has(item.image) && out.length < n) {
        seen.add(item.image);
        out.push(item);
      }
    }
  }
  return out;
}

export const FIND_IMAGES_SCHEMA = {
  name: 'find_images',
  // As the GenUI UX test's v13 described it: pictures sit inside a page,
  // beside the words about their thing; in a plain reply, as markdown.
  description:
    "Find photos of real things to show inside an answer. Give `query`, the short name of one thing (a restaurant, a dish, a place, a plant, a product, a landmark: \"Tartine Bakery\", \"kouign-amann\", not a description), and/or `pages` (URLs from a web search, such as the place's own site or a review) to take the pictures those pages show, best for a specific restaurant, shop or product. Call it once per thing, all calls side by side in one message. Returns direct https image URLs, each with the page it came from. In a page, put each chosen picture inside the page beside the words about its thing, as <img src=\"the image url\" alt=\"what it shows\">, with the page it came from in its caption; in a plain answer, as markdown ![what it shows](image url), one per line.",
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Words for what the pictures should show.' },
      pages: { type: 'array', items: { type: 'string' }, maxItems: PAGES_MAX, description: 'Page URLs to take pictures from.' },
      count: { type: 'number', description: `How many pictures, 1-${COUNT_MAX} (default 6).` },
    },
  },
};

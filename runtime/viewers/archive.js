// An archive: what is in it, any one of them opened where it lies, and all of
// it unpacked into the drive. A zip is read from its directory; everything
// else (7z, rar, tar, iso, cab, deb…) goes through libarchive.
import { LIB, extOf, gunzip, lib, openZip, plain, plural } from './kit.js';

/** Bookkeeping a desktop leaves in an archive that nobody put there. */
const NOISE = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;
const cleanPath = (p) => p.replace(/^(\.?\/)+/, '').split('/').filter((s) => s && s !== '.' && s !== '..').join('/');

async function viaLibarchive(ctx, src, name, password) {
  const { Archive } = await lib('libarchive/libarchive.js');
  Archive.init({ workerUrl: `${LIB}libarchive/worker-bundle.js` });
  const archive = await Archive.open(new File([await src.blob()], name));
  ctx.onClose(() => archive.close?.());
  if (password) await archive.usePassword(password);
  const locked = (await archive.hasEncryptedData()) === true;
  const list = await archive.getFilesArray();
  if (!list.length && !locked) throw new Error('nothing in it that could be read');
  return {
    locked: locked && !password,
    entries: list.map(({ file, path }) => ({ name: path + file.name, size: file.size, modified: file.lastModified ? file.lastModified / (file.lastModified > 1e14 ? 1e6 : 1) : null, get: () => file.extract() })),
  };
}

/** Reads an archive whichever way its bytes ask for. */
export async function read(ctx, src = ctx.src, name = ctx.name, password = '') {
  const head = await src.range(0, 512);
  const at = (...sig) => sig.every((b, i) => head[i] === b);
  if (at(0x50, 0x4b) || /\.(crx|xpi)$/i.test(name)) {
    const zip = await openZip(src).catch(() => null);
    if (zip && !(password && zip.entries.some((e) => e.locked)) && zip.entries.every((e) => e.dir || e.method === 0 || e.method === 8)) {
      return { locked: zip.entries.some((e) => e.locked), entries: zip.entries.filter((e) => !e.dir).map((e) => ({ name: e.name, size: e.size, modified: e.modified, get: () => zip.blob(e) })) };
    }
  }
  // One file squeezed on its own (notes.txt.gz) has no list inside it.
  const alone = (blob) => ({ entries: [{ name: name.split('/').pop().replace(/\.[^.]+$/, '') || 'file', size: blob.size, get: async () => blob }] });
  if (at(0x1f, 0x8b) && !/\.(tgz|tar\.gz|gem|crate|unitypackage)$/i.test(name)) {
    const inner = await gunzip(await src.bytes());
    if (new TextDecoder('latin1').decode(inner.subarray(257, 262)) !== 'ustar') return alone(new Blob([inner]));
  }
  try {
    return await viaLibarchive(ctx, src, name, password);
  } catch (err) {
    if (/pass(word|phrase)|encrypt/i.test(err?.message ?? '')) return { locked: true, entries: [] };
    throw plain(`This archive could not be read${extOf(name) ? ` as ${extOf(name)}` : ''}. It may be damaged or cut short.`);
  }
}

export async function archive(box, ctx) {
  const { el, bytes } = ctx;
  let found = await read(ctx);
  const main = el('div', { class: 'ar' });
  box.append(main);

  function draw() {
    if (found.locked && !found.entries.some((e) => !e.locked && found.password)) {
      if (!found.password) return askPassword(found.entries.length);
    }
    const entries = found.entries.map((e) => ({ ...e, path: cleanPath(e.name) })).filter((e) => e.path && !NOISE.test(e.path));
    const root = { dirs: new Map(), files: [], size: 0, count: 0 };
    for (const e of entries) {
      let at = root;
      const parts = e.path.split('/');
      const leaf = parts.pop();
      root.size += e.size; root.count += 1;
      for (const part of parts) {
        if (!at.dirs.has(part)) at.dirs.set(part, { dirs: new Map(), files: [], size: 0, count: 0 });
        at = at.dirs.get(part);
        at.size += e.size; at.count += 1;
      }
      at.files.push({ ...e, leaf });
    }
    const list = el('div', { class: 'ar-list', role: 'tree', 'aria-label': ctx.name });
    const by = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const MORE = 400;
    function fill(into, node, depth) {
      for (const [name, dir] of [...node.dirs].sort((a, b) => by.compare(a[0], b[0]))) {
        const row = el('details', { class: 'ar-dir' });
        row.append(el('summary', { class: 'ar-row', style: `--d:${depth}` }, el('span', { class: 'ar-name', text: name }), el('span', { class: 'ar-n', text: plural(dir.count, 'file') }), el('span', { class: 'ar-s', text: bytes(dir.size) })));
        let filled = false;
        const inside = () => { if (!filled) { filled = true; fill(row, dir, depth + 1); } };
        row.addEventListener('toggle', inside);
        if (depth === 0 && node.dirs.size + node.files.length <= 3) { row.open = true; inside(); }
        into.append(row);
      }
      const files = node.files.sort((a, b) => by.compare(a.leaf, b.leaf));
      const some = (from) => {
        for (const f of files.slice(from, from + MORE)) {
          into.append(el('button', { type: 'button', class: 'ar-row ar-file', style: `--d:${depth}`, onclick: () => look(f) }, el('span', { class: 'ar-name', text: f.leaf }), el('span', { class: 'ar-n', text: f.modified ? new Date(f.modified).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '' }), el('span', { class: 'ar-s', text: bytes(f.size) })));
        }
        if (files.length > from + MORE) {
          const more = ctx.btn(`Show ${Math.min(MORE, files.length - from - MORE)} more of ${(files.length - from - MORE).toLocaleString()}`, () => { more.remove(); some(from + MORE); });
          into.append(more);
        }
      };
      some(0);
    }
    const unpack = ctx.path !== null && ctx.path !== undefined ? el('button', { type: 'button', class: 'btn-line', onclick: () => unpackAll(entries, unpack, say) }, 'Unpack into the drive') : null;
    const say = ctx.count(`${plural(entries.length, 'file')}, ${bytes(root.size)} unpacked`);
    const filter = ctx.find('Find a file', (q) => {
      list.replaceChildren();
      if (!q.trim()) return fill(list, root, 0);
      const hits = entries.filter((e) => e.path.toLowerCase().includes(q.trim().toLowerCase()));
      for (const f of hits.slice(0, 500)) list.append(el('button', { type: 'button', class: 'ar-row ar-file', onclick: () => look(f) }, el('span', { class: 'ar-name', text: f.path }), el('span', { class: 'ar-s', text: bytes(f.size) })));
      if (!hits.length) list.append(ctx.empty('No file by that name'));
    });
    fill(list, root, 0);
    if (!entries.length) list.append(ctx.empty('Nothing in this archive'));
    main.replaceChildren(ctx.bar(filter, say, ctx.grow(), unpack), list);
  }

  let closeInner = null;
  ctx.onClose(() => closeInner?.());
  async function look(entry) {
    const y = scrollY;
    const kept = [...main.childNodes];
    const stage = el('div', { class: 'ar-look' }, ctx.empty('Opening…'));
    const back = () => { closeInner?.(); closeInner = null; main.replaceChildren(...kept); scrollTo(0, y); };
    const name = entry.path.split('/').pop();
    const keep = ctx.path ? ctx.btn('Put in the drive', async () => {
      keep.disabled = true;
      try {
        const put = await ctx.keep(await entry.get(), name);
        keep.replaceWith(el('a', { class: 'btn-quiet', href: `/view/${put.path.split('/').map(encodeURIComponent).join('/')}` }, 'Open it in the drive'));
      } catch (err) { keep.disabled = false; ctx.showNote(`Not added: ${err.message}.`, [], 'danger'); }
    }) : null;
    main.replaceChildren(ctx.bar(el('button', { type: 'button', class: 'btn-line', onclick: back }, 'Back to the list'), el('span', { class: 'fa-title', text: entry.path }), ctx.count(bytes(entry.size)), ctx.grow(), keep, ctx.btn('Download', async () => ctx.download(await entry.get(), name))), stage);
    scrollTo(0, 0);
    try {
      const blob = await entry.get();
      closeInner = await ctx.inside(stage, name, blob);
    } catch (err) {
      stage.replaceChildren(ctx.empty('This file could not be taken out', err.plain ?? err.message));
    }
  }

  async function unpackAll(entries, button, say) {
    const total = entries.reduce((n, e) => n + e.size, 0);
    // Two presses for a lot: hundreds of files in a folder are hard to unsee.
    if ((entries.length > 500 || total > 2 * 1024 ** 3) && !button.dataset.sure) {
      button.dataset.sure = '1';
      button.textContent = `Unpack all ${entries.length.toLocaleString()} files, ${bytes(total)}`;
      return;
    }
    const folder = ctx.name.replace(/\.(tar\.\w+|[^.]+)$/i, '') || 'Unpacked';
    // An archive that already holds one folder of its own is not given another.
    const tops = new Set(entries.map((e) => (e.path.includes('/') ? e.path.split('/')[0] : '')));
    const under = tops.size === 1 && !tops.has('') ? '' : folder;
    button.disabled = true;
    let done = 0;
    const missed = [];
    const left = [...entries];
    // Four at a time: small files are mostly waiting on the round trip.
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let e = left.shift(); e; e = left.shift()) {
        const parts = e.path.split('/');
        const leaf = parts.pop();
        try {
          if (parts.some((p) => p.startsWith('.'))) throw new Error('in a hidden folder');
          if (/\.mrbl$/i.test(leaf)) {
            const r = await fetch(`/drive/upload?folder=${encodeURIComponent([ctx.folder, under, ...parts].filter(Boolean).join('/'))}&name=${encodeURIComponent(leaf)}`, { method: 'POST', body: await (await e.get()).text() });
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'refused');
          } else await ctx.keep(await e.get(), leaf, [under, ...parts].filter(Boolean).join('/'));
          done += 1;
        } catch (err) { missed.push(`${leaf} (${err.plain ?? err.message})`); }
        say.textContent = `Unpacked ${done.toLocaleString()} of ${entries.length.toLocaleString()}`;
      }
    }));
    const where = [ctx.folder, under || [...tops][0]].filter(Boolean).join('/');
    const home = document.getElementById('fv')?.dataset.home || 'drive';
    button.replaceWith(el('a', { class: 'btn-line', href: `/a/${encodeURIComponent(home)}#/${where}` }, 'Open the folder'));
    if (missed.length) ctx.showNote(`${plural(missed.length, 'file')} left out: ${missed.slice(0, 3).join(', ')}${missed.length > 3 ? ', …' : ''}.`);
  }

  function askPassword(known, wrong = false) {
    const input = el('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Password', placeholder: 'Password' });
    const form = el('form', { class: 'ar-lock', onsubmit: async (e) => {
      e.preventDefault();
      try {
        found = await read(ctx, ctx.src, ctx.name, input.value);
        if (!found.entries.length) throw new Error('locked');
        // The list opens without one; only a file says whether it is right.
        const small = [...found.entries].filter((x) => x.size > 0).sort((a, b) => a.size - b.size)[0];
        if (small) await small.get();
        found.password = true;
        found.locked = false;
        draw();
      } catch { askPassword(known, true); }
    } }, el('strong', { text: 'This archive has a password' }), el('label', { class: 'field' }, input), el('button', { type: 'submit', class: 'btn-fill' }, 'Open'), wrong ? el('p', { class: 'fa-bad', role: 'alert', text: 'That password did not open it.' }) : null);
    main.replaceChildren(form);
    input.focus();
  }
  draw();
}

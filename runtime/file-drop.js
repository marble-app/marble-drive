// A file let go over a page that has no use for it.
//
// The browser's own answer is to leave the page and show the file, or save a
// second copy of it: never what anyone meant. So on every page of the owner's
// drive a file nobody else took goes into the folder the page is in, and a
// line at the foot of the page says where it went, with a way to open it.
//
// What the page takes itself (a note's pictures, the chat's box, the Drive's
// whole window) comes first: this listens last, on the window, and only to
// drops nobody has answered.
(() => {
  const DOCUMENT = /\.(mrbl|html?)$/i;
  const carriesFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const drive = () => window.marble?.drive;
  const folder = () => String(window.marble?.app ?? '').split('/').slice(0, -1).join('/');

  let foot = null;
  let timer = 0;
  function line(words, { links = [], stay = 0, bad = false } = {}) {
    if (!foot) {
      const host = document.createElement('div');
      host.setAttribute('data-marble-transient', '');
      host.id = 'marble-file-drop';
      foot = host.attachShadow({ mode: 'open' });
      // Its own colours in its own shadow: the page under it can be anything.
      foot.innerHTML = `<style>
        :host { all: initial; color-scheme: light dark; position: fixed; z-index: 2147482000; left: 0; right: 0; bottom: max(20px, env(safe-area-inset-bottom)); display: flex; justify-content: center; pointer-events: none; }
        p { pointer-events: auto; display: flex; align-items: center; gap: 12px; max-width: min(34rem, calc(100vw - 32px)); box-sizing: border-box; margin: 0; padding: 9px 16px; border-radius: 999px; font: 13px/1.45 system-ui, -apple-system, sans-serif; color: light-dark(#111, #f1f1ef); background: light-dark(#fff, #26292c); border: 1px solid light-dark(#e6e4dd, #3a3d40); box-shadow: 0 6px 24px rgb(0 0 0 / .14); }
        p[data-bad] { border-radius: 14px; }
        span { min-width: 0; overflow-wrap: anywhere; }
        a, button { flex: none; font: inherit; font-weight: 600; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
        p:not([data-go]) { display: none; }
      </style><p role="status"><span></span></p>`;
      document.documentElement.append(host);
    }
    const p = foot.querySelector('p');
    p.toggleAttribute('data-bad', bad);
    p.setAttribute('data-go', '');
    p.replaceChildren(Object.assign(document.createElement('span'), { textContent: words }), ...links);
    clearTimeout(timer);
    if (stay) timer = setTimeout(clear, stay);
  }
  const clear = () => foot?.querySelector('p').removeAttribute('data-go');
  const link = (words, href) => Object.assign(document.createElement('a'), { textContent: words, href, target: '_blank', rel: 'noopener' });
  const press = (words, onclick) => Object.assign(document.createElement('button'), { type: 'button', textContent: words, onclick });

  /** Every file in what was dropped, a folder's own files included. What a
   *  computer hides (.DS_Store, .git) was not what anyone meant to bring. */
  async function walk(entry, into, out) {
    if (entry.name.startsWith('.')) return;
    if (entry.isFile) { out.push({ into, file: await new Promise((ok, no) => entry.file(ok, no)) }); return; }
    const reader = entry.createReader();
    const inside = [into, entry.name].filter(Boolean).join('/');
    for (;;) {
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return;
      for (const child of batch) await walk(child, inside, out);
    }
  }

  let busy = false;
  /** Puts files in this page's folder. Also `marble.drive.takeFiles`, for a
   *  page that answers a drop itself and has no place for some of it. */
  async function take(entries, files) {
    if (busy) { line('Still adding the last files. Drop these again when it is done.', { stay: 5000 }); return; }
    busy = true;
    const at = folder();
    const added = [];
    const failed = [];
    const stop = new AbortController();
    try {
      let list = files.map((file) => ({ into: at, file }));
      if (entries.some((e) => e.isDirectory)) { list = []; for (const e of entries) await walk(e, at, list); }
      if (!list.length) { line('Nothing to add in that folder.', { stay: 4000 }); return; }
      const cancel = press('Cancel', () => stop.abort());
      for (const [i, { into, file }] of list.entries()) {
        if (stop.signal.aborted) break;
        const say = (part) => line(`Adding ${file.name}${list.length > 1 ? ` (${i + 1} of ${list.length})` : ''}${part}`, { links: [cancel] });
        say('');
        try {
          added.push(DOCUMENT.test(file.name)
            ? await drive().upload({ folder: into, name: file.name, source: await file.text() })
            : await drive().uploadFile({ folder: into, name: file.name, file, signal: stop.signal, onProgress: (n) => say(`, ${Math.floor((n / (file.size || 1)) * 100)}%`) }));
        } catch (err) {
          if (err?.name !== 'AbortError') failed.push(`${file.name}: ${err?.message ?? err}`);
        }
      }
    } catch (err) {
      failed.push(String(err?.message ?? err));
    } finally {
      busy = false;
      const where = at || 'your drive';
      const did = added.length === 1 ? `Added ${added[0].path.split('/').pop()} to ${where}.` : added.length ? `Added ${added.length} files to ${where}.` : '';
      const lost = failed.length ? `Not added: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? `, and ${failed.length - 3} more` : ''}.` : '';
      if (did || lost) line([did, lost].filter(Boolean).join(' '), { bad: Boolean(lost), stay: lost ? 0 : 7000, links: [added.length === 1 ? link('Open', added[0].href) : null, lost ? press('Close', clear) : null].filter(Boolean) });
      else if (stop.signal.aborted) line('Stopped. Nothing was added.', { stay: 4000 });
    }
  }

  let gone = 0;
  addEventListener('dragover', (event) => {
    if (event.defaultPrevented || !carriesFiles(event) || !drive()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (!busy) line(`Drop to add to ${folder() || 'your drive'}`);
    // A drag that leaves the window, or ends with Escape, says nothing.
    clearTimeout(gone);
    gone = setTimeout(() => { if (!busy) clear(); }, 400);
  });
  addEventListener('drop', (event) => {
    if (event.defaultPrevented || !carriesFiles(event) || !drive()) return;
    event.preventDefault();
    clearTimeout(gone);
    // Both now: a DataTransfer is empty once this handler returns.
    const entries = [...(event.dataTransfer.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    take(entries, [...event.dataTransfer.files]);
  });

  const attach = () => { if (drive()) drive().takeFiles ??= (files) => take([], [...files]); };
  if (window.marble?.drive) attach();
  else addEventListener('marble:drive', attach, { once: true });
})();

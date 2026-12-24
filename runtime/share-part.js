// The Share panel for one part: what they will get, working, and the ways to
// hand it over.
//
// It opens on a preview that is the real thing, sealed as the link's page is,
// so whoever is sharing can press it before anyone else does. A link is made
// when Copy link is pressed and not before. Loaded by runtime/parts.js the
// first time something is shared.
(() => {
  if (window.marbleSharePart) return;

  const PIC_MAX = 400_000;   // past this a picture is drawn again, smaller
  const PIC_SIDE = 1600;
  const MEDIA_MAX = 3_000_000;

  const ask = async (route, body) => {
    const res = await fetch(route, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(answer.error || `the drive answered ${res.status}`), { status: res.status });
    return answer;
  };

  // ------------------------------------------------------------ its pictures

  const dataOf = (blob) => new Promise((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(r.result);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(blob);
  });
  async function smaller(blob) {
    if (blob.size <= PIC_MAX || /svg|gif/.test(blob.type)) return blob;
    const bmp = await createImageBitmap(blob);
    const by = Math.min(1, PIC_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * by);
    canvas.height = Math.round(bmp.height * by);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise((done) => canvas.toBlob(done, 'image/webp', 0.85));
    return out && out.size < blob.size ? out : blob;
  }
  const kept = new Map();
  /** An address as bytes the copy can carry, or null. One from this drive is
   *  read here; one from the web is asked for through the drive, which only
   *  gives the pictures it found itself. */
  function bytesOf(address) {
    let url;
    try { url = new URL(address, document.baseURI); } catch { return Promise.resolve(null); }
    const own = url.origin === location.origin || url.protocol === 'blob:';
    const from = own ? url.href : /^(?:https|shot):$/.test(url.protocol) ? `/agent/picture?u=${encodeURIComponent(address)}` : null;
    if (!from) return Promise.resolve(null);
    if (!kept.has(from)) {
      kept.set(from, fetch(from).then(async (r) => {
        const type = r.headers.get('content-type') || '';
        if (!r.ok || !/^(image|audio|video|font)\//.test(type)) return null;
        const blob = await r.blob();
        if (/^image\//.test(blob.type)) return dataOf(await smaller(blob));
        return blob.size <= MEDIA_MAX ? dataOf(blob) : null;
      }).catch(() => null));
    }
    return kept.get(from);
  }

  const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  /** The same part with what it showed inside it, and how many it could not. */
  async function carry(spec) {
    let left = 0;
    const bring = async (address) => { const d = await bytesOf(address); if (!d) left += 1; return d; };
    if (spec.kind !== 'part') {
      let html = spec.html;
      for (const url of spec.pictures ?? []) {
        const d = await bring(url);
        html = html.replaceAll(`data-picture="${attr(url)}"`, d ? `src="${d}"` : 'hidden');
      }
      return { ...spec, html, left };
    }
    const t = document.createElement('template');
    t.innerHTML = spec.html;
    for (const el of t.content.querySelectorAll('img, video, audio, source, image, use, iframe, embed, object')) {
      if (el.matches('iframe, embed, object')) { left += 1; el.remove(); continue; }
      if (el.localName === 'use') continue;
      for (const name of ['src', 'href', 'poster']) {
        const wanted = (name === 'src' && el.getAttribute('data-picture')) || el.getAttribute(name);
        if (!wanted || /^(?:data:|#)/i.test(wanted)) continue;
        const d = await bring(wanted);
        if (d) el.setAttribute(name, d); else el.removeAttribute(name);
      }
      for (const name of ['srcset', 'data-picture', 'loading']) el.removeAttribute(name);
    }
    // Pictures its look paints. Its style reaches only it, so all are its own.
    const inCss = async (css) => {
      const found = [...new Set([...css.matchAll(/url\(\s*(["']?)(?!data:|#)([^"')]+)\1\s*\)/gi)].map((m) => m[2]))];
      for (const address of found) {
        const d = await bring(address);
        css = css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, _q, at) => (at === address ? (d ? `url("${d}")` : 'none') : all));
      }
      return css;
    };
    for (const style of t.content.querySelectorAll('style')) style.textContent = await inCss(style.textContent);
    for (const el of t.content.querySelectorAll('[style*="url("]')) el.setAttribute('style', await inCss(el.getAttribute('style')));
    return { ...spec, html: t.innerHTML, left };
  }

  // ------------------------------------------------------------ the panel

  const CSS_TEXT = `
    :host {
      color-scheme: light dark;
      --ink: light-dark(#111111, #e8e6e1); --muted: light-dark(#5a5a5a, #a3a7ab); --line: light-dark(#e6e2d8, #272c30);
      --paper: light-dark(#fafaf7, #16181a); --paper-2: light-dark(#f3f1ea, #1e2124); --card: light-dark(#ffffff, #1c1f22);
      --accent: light-dark(#9bb6cf, #7fa8c9); --accent-ink: light-dark(#738698, #9dc0dc); --caution: light-dark(#a07a2c, #d9b25e);
      --ease-out: cubic-bezier(.22, 1, .36, 1);
    }
    * { box-sizing: border-box; }
    dialog {
      width: min(560px, calc(100vw - 24px)); max-height: min(var(--vv-h, 100dvh) - 24px, 760px); margin: auto; padding: 0; overflow: hidden;
      border: 1px solid var(--line); border-radius: 14px; background: var(--paper); color: var(--ink);
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      box-shadow: 0 1px 2px light-dark(rgba(60, 50, 30, .06), rgba(0, 0, 0, .4)), 0 18px 48px light-dark(rgba(60, 50, 30, .18), rgba(0, 0, 0, .55));
    }
    dialog[open] { display: flex; flex-direction: column; animation: rise 200ms var(--ease-out); }
    dialog::backdrop { background: light-dark(rgba(40, 36, 28, .22), rgba(0, 0, 0, .5)); }
    @keyframes rise { from { opacity: 0; transform: translateY(3px) scale(.98); } }
    button, input { font: inherit; color: inherit; }
    button { background: none; border: 0; cursor: pointer; }
    header { display: flex; align-items: center; gap: 8px; padding: 10px 10px 10px 16px; }
    .title { flex: 1; min-width: 0; height: 32px; margin-left: -8px; padding: 0 8px; border: 1px solid transparent; border-radius: 8px; background: none; font-weight: 500; font-size: 15px; text-overflow: ellipsis; }
    .title:hover { background: var(--paper-2); }
    .title:focus { outline: none; background: var(--card); border-color: var(--accent); }
    .close { width: 32px; height: 32px; padding: 6px; border-radius: 8px; color: var(--muted); flex: none; }
    .close:hover { background: var(--paper-2); color: var(--ink); }
    .stage { flex: 1 1 auto; min-height: 120px; overflow: auto; overscroll-behavior: contain; border-block: 1px solid var(--line); background: var(--card); }
    .stage iframe { display: block; width: 100%; height: 160px; border: 0; color-scheme: light; }
    .stage p { margin: 0; padding: 48px 16px; text-align: center; color: var(--muted); }
    .foot { padding: 12px 16px 14px; display: grid; gap: 8px; }
    .foot p { margin: 0; color: var(--muted); font-size: 13px; text-wrap: pretty; }
    .foot p.warn { color: var(--caution); }
    .foot [hidden] { display: none; }
    label.code { display: flex; align-items: center; gap: 8px; min-height: 28px; font-size: 13px; }
    label.code input { width: 16px; height: 16px; margin: 0; accent-color: var(--accent-ink); }
    .link { display: flex; align-items: center; gap: 6px; }
    .url { flex: 1; min-width: 0; height: 32px; padding: 0 9px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 2px; }
    .acts button, .link button { min-height: 32px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-weight: 500; white-space: nowrap; }
    .acts button:hover, .link button:hover { background: var(--paper-2); }
    .acts .main { background: var(--ink); color: var(--paper); font-weight: 600; }
    .acts .main:hover { background: color-mix(in srgb, var(--ink) 86%, var(--paper)); }
    .acts .main:active { background: var(--accent-ink); }
    button:disabled { opacity: .5; cursor: default; }
    .link .off { color: var(--muted); }
    :focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 1px; }
    @media (pointer: coarse) {
      .title, .url { font-size: 16px; }
      .title, .url, .acts button, .link button { height: auto; min-height: 44px; }
      .close { width: 44px; height: 44px; padding: 12px; }
      label.code { min-height: 44px; }
    }
    @media (prefers-reduced-motion: reduce) { dialog[open] { animation: none; } }
  `;
  const kb = (n) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);
  const LOCAL = /^(?:localhost|127\.|\[::1\]|0\.0\.0\.0)/;

  /**
   * open(take, { from }): `take({ code })` gives the part (runtime/part-take.js)
   * or a whole visual; it is asked again when its script is left out or let in.
   */
  async function open(take, { from = window.marble?.app ?? null } = {}) {
    document.querySelector('marble-share-part')?.remove();
    const host = document.createElement('marble-share-part');
    host.setAttribute('data-marble-transient', '');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS_TEXT}</style>
      <dialog aria-label="Share">
        <header><input class="title" aria-label="Name" maxlength="120" autocomplete="off" enterkeyhint="done">
          <button type="button" class="close" aria-label="Close"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button></header>
        <div class="stage"><p role="status">Getting it ready…</p></div>
        <div class="foot">
          <label class="code" hidden><input type="checkbox" checked><span></span></label>
          <p class="left" hidden></p>
          <p class="says">Anyone with the link can open it and use their own copy. Yours stays as it is.</p>
          <div class="link" hidden><input class="url" readonly aria-label="Link"><button type="button" class="off">Turn off</button></div>
          <p class="warn" role="status" hidden></p>
          <div class="acts"><button type="button" class="main copy" disabled>Copy link</button><button type="button" class="send" disabled hidden>Send…</button><button type="button" class="file" disabled>Save as a file</button></div>
        </div>
      </dialog>`;
    document.body.append(host);
    const $ = (s) => root.querySelector(s);
    const dialog = $('dialog');
    const title = $('.title');
    const code = $('label.code');
    const stage = $('.stage');
    let spec = null;
    let link = null;
    let asked = 0;
    let broke = false;
    let seen = null;
    let begun = null;

    const close = () => { removeEventListener('message', hear); host.remove(); };
    const warn = (words) => { $('.warn').textContent = words || ''; $('.warn').hidden = !words; };
    const ready = (on) => { for (const b of root.querySelectorAll('.acts button')) b.disabled = !on; };
    const hear = (event) => {
      const frame = stage.querySelector('iframe');
      if (!frame || event.source !== frame.contentWindow || event.data?.marblePart !== true) return;
      if ('broke' in event.data) {
        // Ran, and drew next to nothing of what was there: it did not work.
        const words = spec?.notes?.words ?? 0;
        broke = event.data.broke || (words > 20 && event.data.words < words / 4);
        begun?.();
        return;
      }
      seen?.();
      frame.style.height = `${Math.max(60, Math.min(20000, Number(event.data.height) || 0))}px`;
    };
    /** Put a page up and wait until it has drawn; true if its script ran. */
    const show = async (html) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.title = 'What they will get';
      frame.srcdoc = html;
      broke = false;
      const until = (set) => new Promise((done) => { set(done); setTimeout(done, 4000); });
      const drawn = until((done) => { seen = done; });
      const ran = spec.scripts?.length ? until((done) => { begun = done; }) : null;
      stage.replaceChildren(frame);
      await Promise.all([drawn, ran]);
      seen = null;
      begun = null;
      return !broke;
    };
    addEventListener('message', hear);
    const body = () => { const { notes: _n, pictures: _p, left: _l, ...rest } = spec; return { ...rest, title: title.value.trim() || spec.title }; };
    // A link is a copy of the part as it was: another part, another link.
    const changed = () => { link = null; $('.link').hidden = true; $('.copy').textContent = 'Copy link'; };

    async function load() {
      const mine = (asked += 1);
      ready(false);
      warn('');
      try {
        const box = $('label.code input');
        // Asked for with its script, it is tried as it was written, then with
        // stand-ins for what it cannot find, then without it.
        let stayed = false;
        for (const way of box.checked ? [{ code: true }, { code: true, loose: true }, { code: false }] : [{ code: false }]) {
          const got = await carry(await take({ code: way.code }));
          if (mine !== asked || !host.isConnected) return;
          const size = got.notes?.code || 0;
          spec = { ...got, loose: Boolean(way.loose) };
          if (!title.value) title.value = spec.title;
          const { html } = await ask('/drive/parts/build', body());
          if (mine !== asked || !host.isConnected) return;
          const ran = await show(html);
          if (mine !== asked || !host.isConnected) return;
          stayed = box.checked && !way.code && size > 0;
          code.hidden = !size || stayed;
          code.querySelector('span').textContent = `Include the script that runs it (${kb(size)}). Anyone with the link can read it.`;
          if (ran || !size) break;
        }
        const out = [
          stayed ? 'The page’s script needs the rest of the page, so this goes as it looks now.' : '',
          spec.notes?.unseen > 20 ? `${spec.notes.unseen.toLocaleString()} words that aren’t showing go along too, such as other tabs.` : '',
          spec.left ? `${spec.left === 1 ? 'One picture or embed' : `${spec.left} pictures or embeds`} couldn’t come along.` : '',
          spec.notes?.agents ? 'Buttons that start your agents are left out.' : '',
        ].filter(Boolean).join(' ');
        $('.left').textContent = out;
        $('.left').hidden = !out;
        ready(true);
      } catch (err) {
        console.error('[marble parts]', err);
        if (mine !== asked) return;
        stage.innerHTML = '<p role="status"></p>';
        stage.firstChild.textContent = err.status === 413 ? 'That is too big to share. Try a smaller part of it.' : 'That could not be copied off this page.';
      }
    }

    async function make() {
      if (!link) {
        const made = await ask('/drive/parts', { ...body(), from });
        link = { id: made.link.id, href: new URL(made.link.href, made.base || location.origin).href };
        $('.url').value = link.href;
        $('.link').hidden = false;
        if (LOCAL.test(new URL(link.href).host)) warn('This link opens only on this computer. Open your drive once at its web address, and new links will use that.');
      }
      return link.href;
    }
    const failed = (err) => { console.error('[marble parts]', err); warn('The link could not be made. Try again.'); };

    $('.copy').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      ready(false);
      const making = make();
      try {
        // The clipboard is handed a promise inside the press: Safari takes
        // nothing that arrives after a request has gone out and come back.
        const text = making.then((href) => new Blob([href], { type: 'text/plain' }));
        await (window.ClipboardItem ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]) : making.then((href) => navigator.clipboard.writeText(href)));
        button.textContent = 'Link copied';
      } catch (err) {
        // Made, though this browser would not copy it: it is there to be read.
        await making.then(() => { $('.url').focus(); $('.url').select(); }, failed);
      }
      ready(true);
    });
    if (navigator.share && matchMedia('(pointer: coarse)').matches) $('.send').hidden = false;
    $('.send').addEventListener('click', async () => {
      try { await navigator.share({ title: title.value, url: await make() }); } catch (err) { if (err.name !== 'AbortError') failed(err); }
    });
    $('.file').addEventListener('click', async () => {
      try {
        const { title: name, html } = await ask('/drive/parts/build', body());
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        a.download = `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Part'}.html`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (err) { console.error('[marble parts]', err); warn('The file could not be made. Try again.'); }
    });
    $('.off').addEventListener('click', async () => {
      try {
        await ask('/drive/parts/off', { id: link.id });
        changed();
        warn('That link is off. It opens nothing now.');
      } catch (err) { console.error('[marble parts]', err); warn('The link is still on. Try again.'); }
    });
    $('.url').addEventListener('focus', (event) => event.currentTarget.select());
    title.addEventListener('input', changed);
    title.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); title.blur(); } });
    code.querySelector('input').addEventListener('change', () => { changed(); load(); });
    $('.close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    // Its keys are its own, not the page's shortcuts.
    host.addEventListener('keydown', (event) => event.stopPropagation());
    dialog.showModal();
    $('.close').focus({ preventScroll: true });
    await load();
  }

  window.marbleSharePart = { open };
})();

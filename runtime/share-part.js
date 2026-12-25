// The Share panel for one part: what they will get, working, and the ways to
// hand it over.
//
// It opens on a preview that is the real thing, sealed as the link's page is,
// so whoever is sharing can press it before anyone else does. A link is made
// when Copy link is pressed and not before. Loaded by runtime/parts.js the
// first time something is shared.
//
// What goes can be changed first. Edit turns the preview into something to pick
// things in (runtime/part-edit.js, inside the frame): take them out, keep only
// them, write their words again. The box under it asks for a change in words
// (server/part-ask.js). All of it is done to the copy held here, as a list of
// steps over what was taken, so any of them can be undone and the page the part
// came from never hears of it.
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

  // ------------------------------------------------------------ its changes

  const ID = 'data-marble-id';
  const tidy = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
  const isJs = (el) => el.localName === 'script' && (!el.type || /^(?:module|text\/javascript|application\/javascript)$/i.test(el.type));
  const inert = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t; };
  const newId = () => `p${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
  /** Every element by a name, so a change can say which. A part arrives named;
   *  a whole answer is named here, in order, the same each time it is asked. */
  function named(spec) {
    if (spec.kind === 'part') return spec;
    const t = inert(spec.html);
    let n = 0;
    for (const el of t.content.querySelectorAll('*')) if (!el.hasAttribute(ID)) el.setAttribute(ID, `s${(n += 1)}`);
    return { ...spec, html: t.innerHTML };
  }
  const idsIn = (html) => [...inert(html).content.querySelectorAll(`[${ID}]`)].filter((el) => !el.matches('style, script')).map((el) => el.getAttribute(ID));

  /**
   * What was taken, with the steps made to it since. A step is a list of:
   *   remove  { id }                  hide  { at, path, tag, text }: drawn by a
   *   bare    { id }: its loose words        script, so there is no markup to take
   *   words   { id, html }            replace { id, html }
   *   style   { css }                 script  { id, text }
   * `hidden` counts what is only out of sight, `gone` holds the words removed.
   */
  function changed(spec, steps) {
    const out = { ...spec, hidden: 0, gone: [] };
    if (!steps.length) return out;
    const t = inert(spec.html);
    const scripts = [...(spec.scripts ?? [])];
    const css = [];
    const cut = [];
    const find = (id) => t.content.querySelector(`[${ID}="${CSS.escape(id)}"]`);
    const runs = scripts.length > 0 || [...t.content.querySelectorAll('script')].some(isJs);
    const lose = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!w.currentNode.parentElement?.matches('style, script')) out.gone.push(tidy(w.currentNode.data)); };
    for (const op of steps.flatMap((s) => s.ops)) {
      if (op.type === 'style') { css.push(op.css); continue; }
      if (op.type === 'script') {
        const text = op.text.replace(/<\/script/gi, '<\\/script');
        const own = /^own-(\d+)$/.exec(op.id);
        if (own) { if (scripts[own[1]] !== undefined) scripts[own[1]] = text; }
        else if (op.id === 'new' && spec.kind === 'part') scripts.push(text);
        else {
          let el = op.id === 'new' ? null : find(op.id);
          if (op.id === 'new') { el = document.createElement('script'); t.content.append(el); }
          if (el && isJs(el)) el.textContent = text;
        }
        continue;
      }
      if (op.type === 'hide') {
        const top = op.at ? find(op.at) : null;
        const root = top ?? (op.at ? null : t.content);
        // What the script had drawn when this was taken is markup here too. That
        // goes for good; with the script along it will be drawn again, and hidden.
        const same = (el) => el && el.localName === op.tag && tidy(el.textContent).slice(0, 200) === op.text;
        let el = root;
        for (const i of op.path) el = el?.children[i];
        if (!same(el)) el = root ? [...root.querySelectorAll(op.tag)].find((one) => op.text && same(one)) : null;
        if (el) cut.push(el);
        if (el && !runs) continue;
        if (op.text) out.gone.push(op.text);
        out.hidden += 1;
        css.push(`${op.at ? `[${ID}="${CSS.escape(op.at)}"]` : '.marble-fit'}${op.path.map((i) => ` > :nth-child(${i + 1})`).join('')} { display: none !important; }`);
        continue;
      }
      const el = find(op.id);
      if (!el) continue;
      if (op.type === 'remove') { lose(el); el.remove(); }
      if (op.type === 'bare') for (const n of [...el.childNodes]) if (n.nodeType === 3 && n.data.trim()) { out.gone.push(tidy(n.data)); n.remove(); }
      if (op.type === 'words') { lose(el); el.innerHTML = op.html; }
      if (op.type === 'replace') {
        const next = inert(op.html).content.firstElementChild;
        if (!next) continue;
        lose(el);
        // Its look and its scripts were not in what was asked about, so they
        // were not in what came back.
        const kept = [...el.querySelectorAll('style, script')].filter((k) => !next.querySelector(`[${ID}="${CSS.escape(k.getAttribute(ID) ?? '')}"]`));
        for (const k of kept.reverse()) next.prepend(k);
        next.setAttribute(ID, op.id);
        el.replaceWith(next);
      }
    }
    for (const el of cut) { lose(el); el.remove(); }
    if (css.length) {
      const style = document.createElement('style');
      style.textContent = css.join('\n').replace(/<\/style/gi, '');
      t.content.append(style);
    }
    return { ...out, html: t.innerHTML, scripts };
  }

  const without = (html, ids) => { const t = inert(html); for (const id of ids) t.content.querySelector(`[${ID}="${CSS.escape(id)}"]`)?.remove(); return t.innerHTML; };

  /** Words taken out that something going along still holds: a script, or the
   *  data it reads. Short ones would be found by chance. */
  function stillIn(spec) {
    if (!spec.gone.length) return false;
    const t = inert(spec.html);
    const flat = tidy([...(spec.scripts ?? []), ...[...t.content.querySelectorAll('script')].map((el) => el.textContent)].join('\n'));
    if (!flat) return false;
    for (const el of t.content.querySelectorAll('style, script')) el.remove();
    // Written again, or said elsewhere in what goes: not taken out.
    const kept = tidy(t.content.textContent);
    return spec.gone.some((w) => !kept.includes(w) && (w.length > 7 || /^\S*\d\S*$/.test(w) && w.length > 4) && flat.includes(w));
  }

  /** The copy as a model reads it: pictures as a word each, its look and its
   *  scripts apart, and only what is picked when the whole is long. */
  function readable(spec, picks) {
    const pictures = [];
    const blank = (text) => text.replace(/data:[a-z]+\/[^"'()\s]{120,}/gi, (d) => { let i = pictures.indexOf(d); if (i < 0) i = pictures.push(d) - 1; return `kept:${i}`; });
    const t = inert(blank(spec.html));
    const styles = [...t.content.querySelectorAll('style')];
    const look = styles.map((el) => el.textContent).join('\n');
    const code = [...(spec.scripts ?? []).map((text, i) => ({ id: `own-${i}`, text })), ...[...t.content.querySelectorAll('script')].filter(isJs).map((el) => ({ id: el.getAttribute(ID), text: el.textContent }))];
    for (const el of t.content.querySelectorAll('style, script')) el.remove();
    let html = t.innerHTML;
    let some = false;
    if (html.length > 50_000 && picks.length) {
      const held = [...new Set(picks.map((p) => p.id ?? p.at).filter(Boolean))].map((id) => t.content.querySelector(`[${ID}="${CSS.escape(id)}"]`)).filter(Boolean);
      if (held.length) { html = held.map((el) => el.outerHTML).join('\n'); some = true; }
    }
    const fits = code.reduce((n, c) => n + c.text.length, 0) <= 30_000;
    const back = (text) => text.replace(/kept:(\d+)/g, (all, i) => pictures[i] ?? all);
    return { send: { look: look.slice(0, 26_000), html, some, scripts: fits ? code : [], hidden: !fits }, back };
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
      width: min(clamp(560px, var(--part, 560px), 880px), calc(100vw - 24px)); max-height: min(var(--vv-h, 100dvh) - 24px, 820px); margin: auto; padding: 0; overflow: hidden;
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
    .edit { flex: none; min-height: 32px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-weight: 500; }
    .edit:hover { background: var(--paper-2); }
    .edit:active { color: var(--accent-ink); }
    .stage { position: relative; flex: 1 1 auto; min-height: 120px; overflow: auto; overscroll-behavior: contain; border-block: 1px solid var(--line); background: var(--card); }
    .stage iframe { display: block; width: 100%; height: 160px; border: 0; color-scheme: light; }
    .stage iframe[data-coming] { position: absolute; inset-inline: 0; opacity: 0; pointer-events: none; }
    .stage p { margin: 0; padding: 48px 16px; text-align: center; color: var(--muted); }
    .change { flex: none; padding: 8px 16px; border-bottom: 1px solid var(--line); display: grid; gap: 6px; }
    .change [hidden], .change[hidden] { display: none; }
    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-height: 32px; }
    .what { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--muted); }
    .what[data-on] { color: var(--ink); font-weight: 500; }
    .tools button { min-height: 32px; padding: 0 9px; border-radius: 8px; font-size: 13px; white-space: nowrap; }
    .tools button:hover:enabled { background: var(--paper-2); }
    .tools button:active:enabled { color: var(--accent-ink); }
    .tools .icon { width: 32px; padding: 7px; }
    .icon svg, .go svg { display: block; width: 18px; height: 18px; }
    .ask { display: flex; align-items: flex-end; gap: 6px; margin: 0; }
    .ask textarea { flex: 1; min-width: 0; height: 34px; max-height: 120px; padding: 6px 9px; resize: none; field-sizing: content; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; font: inherit; line-height: 20px; }
    .ask textarea::placeholder { white-space: nowrap; color: light-dark(#767676, #8d9296); }
    .ask textarea:focus { outline: none; border-color: var(--accent); }
    .go { flex: none; min-height: 34px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-weight: 500; }
    .go:hover:enabled { background: var(--paper-2); }
    .change .said { margin: 0; font-size: 13px; color: var(--muted); text-wrap: pretty; }
    .change .said[data-bad] { color: var(--caution); }
    .foot { padding: 12px 16px 14px; display: grid; gap: 8px; }
    .foot p { margin: 0; color: var(--muted); font-size: 13px; text-wrap: pretty; }
    .foot p.warn { color: var(--caution); }
    .foot [hidden] { display: none; }
    label.code { display: flex; align-items: center; gap: 8px; min-height: 28px; font-size: 13px; }
    label.code input { width: 16px; height: 16px; margin: 0; accent-color: var(--accent-ink); }
    .link { display: flex; align-items: center; gap: 6px; }
    .old p { flex: 1; }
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
      .title, .url, .ask textarea { font-size: 16px; }
      .edit, .tools button, .go, .ask textarea { min-height: 44px; }
      .ask textarea { height: 44px; padding-block: 11px; }
      .tools .icon { width: 44px; padding: 13px; }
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
          <button type="button" class="edit" disabled>Edit</button>
          <button type="button" class="close" aria-label="Close"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button></header>
        <div class="stage"><p role="status">Getting it ready…</p></div>
        <div class="change" hidden>
          <div class="tools" role="toolbar" aria-label="Edit what is sent" hidden>
            <span class="what" role="status"></span>
            <button type="button" class="wider">Wider</button><button type="button" class="words">Edit words</button><button type="button" class="only">Keep only this</button><button type="button" class="remove">Remove</button>
            <button type="button" class="icon undo" aria-label="Undo" title="Undo"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4L3.5 7.5 7 11M4 7.5h7.5a4.25 4.25 0 0 1 0 8.5H8"/></svg></button><button type="button" class="icon redo" aria-label="Redo" title="Redo"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 4l3.5 3.5L13 11M16 7.5H8.5a4.25 4.25 0 0 0 0 8.5H12"/></svg></button>
          </div>
          <form class="ask"><textarea rows="1" maxlength="2000" enterkeyhint="send" aria-label="Ask for a change"></textarea><button class="go">Change it</button></form>
          <p class="said" role="status" hidden></p>
        </div>
        <div class="foot">
          <label class="code" hidden><input type="checkbox" checked><span></span></label>
          <p class="left" hidden></p>
          <p class="warn held" role="status" hidden></p>
          <p class="says">Anyone with the link can open it and use their own copy. Yours stays as it is.</p>
          <div class="link" hidden><input class="url" readonly aria-label="Link"><button type="button" class="off">Turn off</button></div>
          <div class="link old" hidden><p></p><button type="button" class="offold">Turn it off</button></div>
          <p class="warn link-says" role="status" hidden></p>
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
    let shown = false;         // a preview has been up
    let coming = null;         // the one being drawn behind it
    let from0 = 0;             // the first way its script ran, before any change
    const taken = new Map();   // the part as it came off the page, by way
    const steps = [];          // what was changed since, in order
    const undone = [];
    const old = [];            // links to an earlier version of it
    let editing = false;
    let picked = { picks: [] };
    let want = [];             // to be picked in the next preview
    let asking = null;
    let sure = false;

    const close = () => { asking?.abort(); removeEventListener('message', hear); host.remove(); };
    const warn = (words) => { $('.warn.link-says').textContent = words || ''; $('.warn.link-says').hidden = !words; };
    let loaded = false;
    const ready = (on = loaded) => { loaded = on; for (const b of root.querySelectorAll('.acts button')) b.disabled = !on || Boolean(asking); };
    const showing = () => stage.querySelector('iframe:not([data-coming])');
    // What each preview has said so far, and who is waiting to hear it.
    const waits = new WeakMap();
    const hear = (event) => {
      const frame = [coming, showing()].find((f) => f && f.contentWindow === event.source);
      if (!frame || event.data?.marblePart !== true) return;
      const { edit, height, broke, words } = event.data;
      const wait = waits.get(frame);
      if (edit?.did === 'absent') { wait.absent?.(edit.ids); return; }
      if (edit) { if (frame === showing()) heard(edit); return; }
      if (broke !== undefined) {
        // Ran, and drew next to nothing of what was there: it did not work.
        // Once things are taken out there is no saying how much that is.
        const had = steps.length ? 0 : spec?.notes?.words ?? 0;
        wait.broke = broke || (had > 20 && words < had / 4);
        wait.ran();
        return;
      }
      wait.drawn();
      frame.style.height = `${Math.max(60, Math.min(20000, Number(height) || 0))}px`;
    };
    /** Put a page up and wait until it has drawn; true if its script ran. */
    const show = async (html) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.title = 'What they will get';
      frame.srcdoc = html;
      const wait = { broke: false };
      waits.set(frame, wait);
      const until = (name) => new Promise((done) => { wait[name] = done; setTimeout(done, 4000); });
      const both = [until('drawn'), until('ran')];
      // The first is seen as it comes. After that the one that shows stays up
      // until the next is drawn, so a change does not blink.
      coming?.remove();
      coming = null;
      if (shown && showing()) {
        coming = frame;
        frame.dataset.coming = '';
        frame.style.top = `${stage.scrollTop}px`;
        stage.append(frame);
      } else stage.replaceChildren(frame);
      await Promise.all(spec.scripts?.length ? both : both.slice(0, 1));
      return !wait.broke;
    };
    const tellFrame = (frame, tell, more = {}) => frame?.contentWindow?.postMessage({ marblePart: true, tell, ...(tell === 'on' ? { known: idsIn(spec.html), picks: want.length ? want : picked.picks.map((p) => p.id).filter(Boolean) } : {}), ...more }, '*');
    /** What the copy holds that is not there once its script has run. */
    const absent = (frame) => new Promise((done) => { waits.get(frame).absent = done; setTimeout(() => done([]), 2000); tellFrame(frame, 'absent?', { known: idsIn(spec.html) }); });
    /** The one drawn behind takes its place. */
    const settle = () => {
      if (coming) {
        for (const f of stage.querySelectorAll('iframe')) if (f !== coming) f.remove();
        delete coming.dataset.coming;
        coming.style.top = '';
        coming = null;
      }
      shown = true;
      if (editing) tellFrame(showing(), 'on');
      want = [];
    };
    addEventListener('message', hear);
    const body = () => { const { notes: _n, pictures: _p, left: _l, hidden: _h, gone: _g, ...rest } = spec; return { ...rest, title: title.value.trim() || spec.title }; };
    // A link is a copy of the part as it was: another part, another link.
    const newer = () => {
      sure = false;
      if (link) old.push(link.id);
      link = null;
      $('.link').hidden = true;
      $('.copy').textContent = 'Copy link';
      $('.old').hidden = !old.length;
      $('.old p').textContent = old.length === 1 ? 'The link you made before still opens the earlier version.' : `The ${old.length} links you made before still open earlier versions.`;
      $('.offold').textContent = old.length === 1 ? 'Turn it off' : 'Turn them off';
    };

    async function load() {
      const mine = (asked += 1);
      ready(false);
      warn('');
      try {
        const box = $('label.code input');
        // Asked for with its script, it is tried as it was written, then with
        // stand-ins for what it cannot find, then without it.
        let stayed = false;
        const ways = [{ code: true }, { code: true, loose: true }, { code: false }];
        for (const way of ways.slice(!box.checked ? 2 : steps.length ? from0 : 0)) {
          // Taken once: the page can move on while its copy is being changed.
          if (!taken.has(way.code)) taken.set(way.code, take({ code: way.code }).then(carry).then(named));
          const got = await taken.get(way.code).catch((err) => { taken.delete(way.code); throw err; });
          if (mine !== asked || !host.isConnected) return;
          const size = got.notes?.code || 0;
          spec = { ...changed(got, steps), loose: Boolean(way.loose) };
          if (!title.value) title.value = spec.title;
          // As wide as it was, so it is picked at in the shape it has.
          if (spec.width) dialog.style.setProperty('--part', `${spec.width + 34}px`);
          const { html } = await ask('/drive/parts/build', { ...body(), edit: true });
          if (mine !== asked || !host.isConnected) return;
          const ran = await show(html);
          if (mine !== asked || !host.isConnected) return;
          // A script asked to draw something else leaves what it drew before in
          // the markup, unseen. It goes, if the script starts without it.
          if (ran && spec.scripts?.length && steps.some((s) => s.ops.some((op) => op.type === 'script'))) {
            const dead = await absent(coming ?? showing());
            if (dead.length) {
              const full = spec;
              spec = { ...full, html: without(full.html, dead) };
              const lean = await ask('/drive/parts/build', { ...body(), edit: true });
              if (mine !== asked || !host.isConnected) return;
              if (!(await show(lean.html))) { spec = full; await show(html); }
              if (mine !== asked || !host.isConnected) return;
            }
          }
          stayed = box.checked && !way.code && size > 0;
          code.hidden = !size || stayed;
          code.querySelector('span').textContent = `Include the script that runs it (${kb(size)}). Anyone with the link can read it.`;
          if (ran || !size) { if (box.checked && !steps.length) from0 = ways.indexOf(way); break; }
        }
        const out = [
          stayed ? 'The page’s script needs the rest of the page, so this goes as it looks now.' : '',
          spec.notes?.unseen > 20 ? `${spec.notes.unseen.toLocaleString()} words that aren’t showing go along too, such as other tabs.` : '',
          spec.left ? `${spec.left === 1 ? 'One picture or embed' : `${spec.left} pictures or embeds`} couldn’t come along.` : '',
          spec.notes?.agents ? 'Buttons that start your agents are left out.' : '',
        ].filter(Boolean).join(' ');
        $('.left').textContent = out;
        $('.left').hidden = !out;
        // Removed is a promise. Where the script still holds it, say so.
        const held = spec.hidden || stillIn(spec);
        $('.held').textContent = !held ? '' : `Something you took out is still written in the script, where someone could find it.${code.hidden ? '' : ' Leave the script out to take it out for good.'}`;
        $('.held').hidden = !held;
        settle();
        $('.edit').disabled = false;
        $('.change').hidden = false;
        tools();
        ready(true);
      } catch (err) {
        console.error('[marble parts]', err);
        if (mine !== asked) return;
        coming = null;
        shown = false;
        stage.innerHTML = '<p role="status"></p>';
        stage.firstChild.textContent = err.status === 413 ? 'That is too big to share. Try a smaller part of it.' : 'That could not be copied off this page.';
      }
    }

    // ---------------------------------------------------------- changing it

    const tell = (words, bad = false) => { $('.said').textContent = words || ''; $('.said').hidden = !words; $('.said').toggleAttribute('data-bad', bad); };
    const called = (p) => (!p ? '' : p.words ? `“${p.words}”` : `the ${p.kind}`);
    const touch = matchMedia('(pointer: coarse)').matches;
    function tools() {
      const { picks } = picked;
      const n = picks.length;
      $('.tools').hidden = !editing;
      $('.edit').textContent = editing ? 'Done' : 'Edit';
      const what = $('.what');
      what.toggleAttribute('data-on', n > 0);
      what.textContent = n > 1 ? `${n} things picked` : n ? `${picks[0].kind[0].toUpperCase()}${picks[0].kind.slice(1)}${picks[0].words ? ` “${picks[0].words}”` : ''}` : touch ? 'Tap a thing to pick it.' : 'Click a thing to pick it. Drag for several.';
      $('.wider').disabled = !picked.wider;
      $('.words').disabled = !picked.words;
      $('.only').disabled = $('.remove').disabled = !n;
      $('.only').textContent = n > 1 ? 'Keep only these' : 'Keep only this';
      $('.undo').disabled = !steps.length;
      $('.redo').disabled = !undone.length;
      $('.ask textarea').placeholder = !editing || !n ? 'Ask for a change' : touch ? 'Ask for a change to this' : `Ask for a change to ${n > 1 ? `these ${n} things` : called(picks[0])}`;
      $('.go').textContent = asking ? 'Stop' : 'Change it';
    }
    function redraw(select = []) {
      want = select;
      newer();
      tools();
      return load();
    }
    function step(ops, words, select = [], asked = null) {
      steps.push({ ops, words, asked, select });
      undone.length = 0;
      return redraw(select);
    }
    function undo(back = true) {
      const one = asking ? null : (back ? steps : undone).pop();
      if (!one) return;
      (back ? undone : steps).push(one);
      tell(back ? `Undone: ${one.words}` : one.words);
      redraw(one.select ?? []);
    }
    const goes = (p) => (p.id ? { type: 'remove', id: p.id } : { type: 'hide', at: p.at, path: p.path, tag: p.tag, text: p.text });
    /** What the preview says was done in it. */
    function heard(said) {
      if (said.did === 'picked') { picked = { picks: said.picks ?? [], wider: said.wider, words: said.words }; tools(); }
      else if (said.did === 'undo' || said.did === 'redo') undo(said.did === 'undo');
      else if (said.did === 'escape') dialog.requestClose ? dialog.requestClose() : leave();
      else if (said.did === 'remove') { const n = said.gone.length; const words = `Removed ${n > 1 ? `${n} things` : called(said.gone[0])}.`; tell(words); step(said.gone.map(goes), words); }
      else if (said.did === 'only') {
        const n = said.names.length;
        const words = `Kept only ${n > 1 ? `${n} things` : called(said.names[0])}.`;
        tell(words);
        step([...said.loose.map((id) => ({ type: 'bare', id })), ...said.gone.map(goes)], words, said.keep.map((p) => p.id).filter(Boolean));
      } else if (said.did === 'words') { tell('Words changed.'); step([{ type: 'words', id: said.id, html: said.html }], 'Words changed.', [said.id]); }
      else if (said.did === 'write?') {
        const el = said.id ? inert(spec.html).content.querySelector(`[${ID}="${CSS.escape(said.id)}"]`) : null;
        // Words a script or a sum writes would be written over again.
        if (el && tidy(el.textContent) === said.text) { tell(''); tellFrame(showing(), 'write', { id: said.id }); } else tell('The page works these words out, so they can’t be typed over. Ask for the change below.', true);
      }
    }
    async function request() {
      if (asking) { asking.abort(); return; }
      const box = $('.ask textarea');
      const words = box.value.trim();
      if (!words || !spec) { box.focus(); return; }
      const picks = editing ? picked.picks : [];
      const { send, back } = readable(spec, picks);
      const mine = (asking = new AbortController());
      ready();
      tools();
      tell(picks.length === 1 ? `Changing ${called(picks[0])}…` : 'Changing it…');
      try {
        const res = await fetch('/drive/parts/ask', { method: 'POST', signal: mine.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...send, title: title.value, ask: words, picks, earlier: steps.map((s) => s.asked).filter(Boolean) }) });
        const answer = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(answer.error || 'The change could not be made. Try again.'), { said: true });
        const has = new Set([...inert(spec.html).content.querySelectorAll(`[${ID}]`)].map((el) => el.getAttribute(ID)));
        const ops = (answer.ops ?? []).filter((op) => op.type === 'style' || op.type === 'script' || has.has(op.id)).map((op) => {
          if (op.type === 'style') return { ...op, css: back(op.css) };
          if (op.type !== 'replace') return op;
          // Named once, here, so an undo and a redo speak of the same things.
          const t = inert(back(op.html));
          const held = new Set();
          for (const el of t.content.querySelectorAll('*')) { const id = el.getAttribute(ID); if (!id || held.has(id)) el.setAttribute(ID, newId()); held.add(el.getAttribute(ID)); }
          return { ...op, html: t.innerHTML };
        });
        asking = null;
        if (!ops.length) { tell(answer.say || 'Nothing came back that could be used. Try saying it another way.', true); return; }
        box.value = '';
        const done = answer.say || 'Changed.';
        tell(done);
        await step(ops, done, picks.map((p) => p.id).filter(Boolean), words);
      } catch (err) {
        if (err.name === 'AbortError') tell('Stopped. Nothing was changed.');
        else { if (!err.said) console.error('[marble parts]', err); tell(err.said ? err.message : 'The change could not be made. Try again.', true); }
      } finally {
        if (asking === mine) asking = null;
        if (host.isConnected) { ready(); tools(); }
      }
    }
    $('.edit').addEventListener('click', () => {
      editing = !editing;
      picked = { picks: [] };
      tell('');
      tellFrame(showing(), editing ? 'on' : 'off');
      tools();
    });
    for (const [name, said] of [['wider', 'wider'], ['words', 'words'], ['only', 'only'], ['remove', 'remove']]) $(`.${name}`).addEventListener('click', () => tellFrame(showing(), said));
    $('.undo').addEventListener('click', () => undo());
    $('.redo').addEventListener('click', () => undo(false));
    $('.ask').addEventListener('submit', (event) => { event.preventDefault(); request(); });
    $('.ask textarea').addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!asking) request(); } });
    // The keys the preview answers, pressed out here.
    root.addEventListener('keydown', (event) => {
      if (event.target.matches('input, textarea')) return;
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'z') { event.preventDefault(); undo(!event.shiftKey); }
      else if (editing && (key === 'delete' || key === 'backspace') && picked.picks.length) { event.preventDefault(); tellFrame(showing(), 'remove'); }
    });
    $('.offold').addEventListener('click', async () => {
      try {
        while (old.length) { await ask('/drive/parts/off', { id: old[0] }); old.shift(); }
        $('.old').hidden = true;
        warn('The earlier version is off. Its link opens nothing now.');
      } catch (err) { console.error('[marble parts]', err); warn('The earlier link is still on. Try again.'); }
    });
    /** Changes with no link yet are lost with the panel, so that is asked twice. */
    const leave = () => {
      if (steps.length && !link && !sure) { sure = true; warn('Your changes aren’t in a link yet. Close again to drop them.'); return false; }
      dialog.close();
      return true;
    };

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
        sure = true;
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch (err) { console.error('[marble parts]', err); warn('The file could not be made. Try again.'); }
    });
    $('.off').addEventListener('click', async () => {
      try {
        await ask('/drive/parts/off', { id: link.id });
        link = null;
        newer();
        warn('That link is off. It opens nothing now.');
      } catch (err) { console.error('[marble parts]', err); warn('The link is still on. Try again.'); }
    });
    $('.url').addEventListener('focus', (event) => event.currentTarget.select());
    title.addEventListener('input', newer);
    title.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); title.blur(); } });
    code.querySelector('input').addEventListener('change', () => { newer(); load(); });
    $('.close').addEventListener('click', leave);
    dialog.addEventListener('cancel', (event) => {
      if (editing && picked.picks.length) { event.preventDefault(); tellFrame(showing(), 'none'); return; }
      if (steps.length && !link && !sure) { event.preventDefault(); leave(); }
    });
    dialog.addEventListener('close', close);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) leave(); });
    // Its keys are its own, not the page's shortcuts.
    host.addEventListener('keydown', (event) => event.stopPropagation());
    dialog.showModal();
    $('.close').focus({ preventScroll: true });
    await load();
  }

  window.marbleSharePart = { open };
})();

// Take a part off the page it is on, whole enough to work somewhere else.
//
// Marble's parts tools (marble-parts.js) copy an element with its look and what
// it leans on in the records language. This adds what a copy for a person with
// no Marble needs besides: something that can stand alone (a row brings its
// table's head, a shape its drawing), several things as they sat together, what
// was typed in its fields, and the page's own script when the part is worked by
// one. It reads the page and changes nothing.
//
// Runs in a document (runtime/parts.js) and inside a chat answer's sealed frame
// (runtime/chat-visual.js), so it asks neither for anything but the tools.
(() => {
  if (window.marbleTakePart) return;
  const ID = 'data-marble-id';
  const HOLDS = { tr: 'table', td: 'table', th: 'table', tbody: 'table', thead: 'table', tfoot: 'table', caption: 'table', colgroup: 'table', col: 'table', li: 'ul, ol, menu', dt: 'dl', dd: 'dl', option: 'select', optgroup: 'select', summary: 'details', legend: 'fieldset', source: 'picture, video, audio', track: 'video, audio' };
  const DECLARED = '[data-marble-part*="{"], [data-marble-records], [data-marble-record]';
  const declared = (el) => Boolean(el.closest(DECLARED));

  /** The nearest thing around it that a browser will draw by itself. */
  function standing(el) {
    if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
      let svg = el.closest('svg');
      while (svg?.parentElement?.closest('svg')) svg = svg.parentElement.closest('svg');
      return svg ?? el;
    }
    return (HOLDS[el.localName] && el.closest(HOLDS[el.localName])) || el;
  }

  // A thing with no name on its page is given one, the same each time it is
  // taken: the Share panel changes a copy by name, with its script or without.
  const names = new WeakMap();
  const nameFor = (source) => {
    if (source && !names.has(source)) names.set(source, `p${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`);
    return source ? names.get(source) : null;
  };

  const topmost = (els) => [...new Set(els)].filter((el) => !els.some((o) => o !== el && o.contains(el)))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

  function around(els) {
    let at = els[0];
    while (at && !els.every((el) => at.contains(el))) at = at.parentElement;
    return at;
  }

  // The items of one list, which copy as a list of those.
  const sameList = (els) => {
    const list = els[0].parentElement;
    return list?.matches('[data-marble-records], [data-marble-field]') && els.every((el) => el.parentElement === list && el.matches('[data-marble-record], [data-marble-part*="{"]'));
  };

  // Leave out of a copy everything around what was asked for. What only held
  // it stays, so a card keeps its place in the grid; words of its holders that
  // nobody picked do not go along.
  function prune(out, els) {
    for (const [copy, source] of out.sources) {
      // What holds the part's values goes with whatever is taken from it.
      if (copy === out.root || source.closest('thead') || source.matches('script[data-marble-schema], template')) continue;
      if (!els.some((el) => el.contains(source) || source.contains(el))) copy.remove();
    }
    for (const [copy, source] of out.sources) {
      if (source.closest('thead') || !els.some((el) => el !== source && source.contains(el))) continue;
      for (const node of [...copy.childNodes]) if (node.nodeType === 3 && node.data.trim()) node.remove();
    }
  }

  // What a person set in a field is not in its markup.
  function keepValues(sources) {
    for (const [copy, source] of sources) {
      if (source.localName === 'input') {
        if (source.type === 'password' || source.type === 'file') continue;
        if (source.type === 'checkbox' || source.type === 'radio') copy.toggleAttribute('checked', source.checked);
        else if (source.value !== source.defaultValue) copy.setAttribute('value', source.value);
      } else if (source.localName === 'textarea' && !source.hasAttribute('data-marble-bind')) copy.textContent = source.value;
      else if (source.localName === 'option') copy.toggleAttribute('selected', source.selected);
    }
  }
  // Words shown by a value of the part around them (data-when) bring the value,
  // or the copy would be waiting for one that is not coming.
  function keepShown(root, sources) {
    for (const [copy, source] of sources) {
      if (!source.hasAttribute('data-when') || !root.contains(copy)) continue;
      const held = source.closest('[data-marble-part], [data-marble-record]');
      if (!held || [...sources.values()].includes(held)) continue;
      const at = copy.closest('[data-marble-part], [data-marble-record]') ?? root;
      for (const [, name] of source.getAttribute('data-when').matchAll(/([\w-]+)\s*!?=/g)) {
        if (held.hasAttribute(`data-${name}`) && !at.hasAttribute(`data-${name}`)) at.setAttribute(`data-${name}`, held.getAttribute(`data-${name}`));
      }
    }
  }
  // What a page's script drew, and draws again, is marked as the page's alone
  // and never copied. Taken without the script nothing would draw it again, so
  // it is copied as it stands: the mark is lifted while the copy is made, and
  // put back before anything else can look. What Marble draws itself it will
  // draw again there, and a host's own chrome stays out.
  function withDrawn(els, make) {
    const T = 'data-marble-transient';
    const lifted = els.flatMap((el) => [...el.querySelectorAll(`[${T}]`)])
      .filter((el) => !el.matches('style, script, link, [data-marble-drawn], [data-marble-layer], [data-marble-layer] *') && !/^marble-/.test(el.localName))
      .map((el) => [el, el.getAttribute(T)]);
    for (const [el] of lifted) el.removeAttribute(T);
    try { return make(); } finally { for (const [el, was] of lifted) el.setAttribute(T, was); }
  }

  const NEVER = 'style, script, template, option, optgroup, source, track, title, desc, defs, defs *, marble-alt, marble-alt *';
  const hiddenIn = (els) => els.flatMap((el) => [...el.querySelectorAll('*')]).filter((el) => !el.matches(NEVER) && getComputedStyle(el).display === 'none');
  // Without the script that shows one tab and hides the rest, the page's rules
  // for what is hidden mean nothing: what was showing shows, and what was not
  // stays behind.
  function asShown(sources) {
    for (const [copy, source] of [...sources]) {
      if (source.matches(NEVER) || !source.isConnected) continue;
      const cs = getComputedStyle(source);
      if (cs.display === 'none') { copy.remove(); continue; }
      const beside = [...(source.parentElement?.children ?? [])].some((o) => o !== source && !o.matches(NEVER) && getComputedStyle(o).display === 'none');
      if (beside) copy.style.display = cs.display;
      if (cs.visibility === 'visible' && cs.opacity === '1' && beside) Object.assign(copy.style, { visibility: 'visible', opacity: '1' });
    }
  }

  // A thing placed on a board, or pinned to a corner, is not on it any more.
  function unplace(root, source) {
    const cs = getComputedStyle(source);
    if (!/^(?:absolute|fixed|sticky)$/.test(cs.position)) return;
    Object.assign(root.style, { position: 'relative', inset: 'auto', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto', margin: '0' });
    if (!root.style.width && source.offsetWidth) Object.assign(root.style, { width: `${source.offsetWidth}px`, maxWidth: '100%' });
    // Moved there by a transform that only moves.
    if (/^matrix\(1, 0, 0, 1,/.test(cs.transform)) root.style.transform = 'none';
    if (cs.translate !== 'none') root.style.translate = 'none';
  }

  // A drawing made by a script, taken without the script, is a picture.
  function still(sources) {
    for (const [copy, source] of [...sources]) {
      if (source.localName !== 'canvas') continue;
      try {
        const img = document.createElement('img');
        img.src = source.toDataURL('image/png');
        img.alt = source.getAttribute('aria-label') || '';
        for (const name of ['class', 'id', 'style']) if (source.hasAttribute(name)) img.setAttribute(name, source.getAttribute(name));
        copy.replaceWith(img);
        sources.set(img, source);
      } catch { /* drawn from another site's picture: it stays a canvas */ }
    }
  }

  // ------------------------------------------------------------ its script

  const isJs = (s) => !s.type || /^(?:module|text\/javascript|application\/javascript)$/i.test(s.type);
  const OURS = /^\s*(?:\/\/ Marble records runtime|\/\/ The page kit)|const begin = \(marble\) =>/;
  // In a chat's frame only what is in the answer is its author's.
  const pageScripts = (skip, chat) => [...((chat && document.querySelector('.marble-fit')) || document).querySelectorAll('script')].filter((s) =>
    isJs(s) && !s.src && s.textContent.trim() && !s.closest('[data-marble-transient], [data-rig], template')
    && !s.hasAttribute('data-marble-app') && !s.matches('[data-marble-runtime], [data-marble-records-runtime]')
    && !OURS.test(s.textContent.slice(0, 200)) && !skip.some((el) => el.contains(s)));

  const COMMON = new Set(['data-marble-id', 'data-marble-part', 'data-marble-select']);
  /** What a script would call these elements by. */
  function namesOf(els) {
    const names = new Set();
    for (const top of els) {
      for (const el of [top, ...top.querySelectorAll('*')]) {
        if (el.id) names.add(el.id);
        for (const c of el.classList) if (!c.startsWith('marble-')) names.add(c);
        for (const { name, value } of el.attributes) {
          if (name === ID) names.add(value);
          if (name.startsWith('data-') && !COMMON.has(name)) names.add(name);
          if (name.startsWith('on')) for (const m of value.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)) names.add(m[1]);
        }
        if (el.localName.includes('-')) names.add(el.localName);
      }
    }
    return [...names].filter((n) => n.length > 1);
  }
  const mentions = (text, names) => {
    const words = new Set(text.match(/[\w$-]+/g));
    return names.some((n) => words.has(n)
      // dataset.name for data-name
      || (n.startsWith('data-') && words.has(n.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())) && text.includes('dataset')));
  };
  function scriptOf(els, chat = false) {
    const names = namesOf(els);
    const scripts = pageScripts(els, chat).filter((s) => mentions(s.textContent, names)).map((s) => s.textContent);
    const all = scripts.join('\n');
    // The data such a script reads by name, kept in the page as JSON.
    const data = all ? [...document.querySelectorAll('script[type="application/json"][id]')].filter((s) => !els.some((el) => el.contains(s)) && mentions(all, [s.id])) : [];
    return { scripts, data: data.map((s) => { const c = s.cloneNode(true); c.removeAttribute(ID); return c; }), size: all.length + data.reduce((n, s) => n + s.textContent.length, 0) };
  }

  // ------------------------------------------------------------ the page's light

  /** The colour behind it, by day and by night. */
  function paperOf(el) {
    const root = document.documentElement;
    const says = `${getComputedStyle(root).colorScheme} ${getComputedStyle(document.body).colorScheme}`;
    const both = /light/.test(says) && /dark/.test(says);
    const behind = (at) => {
      for (; at; at = at.parentElement) {
        const c = getComputedStyle(at).backgroundColor;
        if (c && c !== 'transparent' && !/[,/]\s*0(?:\.0+)?\s*\)$/.test(c)) return c;
      }
      return null;
    };
    const now = behind(el.parentElement);
    if (!both) return { scheme: /dark/.test(says) ? 'dark' : 'light', paper: { light: now ?? '#ffffff', dark: now ?? '#171717' } };
    // The page's paper is a pair only where the page wrote one. Read it once
    // in each light, on an element that is never drawn.
    const probe = document.createElement('div');
    probe.setAttribute('data-marble-transient', '');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;background-color:var(--paper, Canvas)';
    document.body.append(probe);
    const paper = {};
    for (const light of ['light', 'dark']) { probe.style.colorScheme = light; paper[light] = getComputedStyle(probe).backgroundColor; }
    probe.remove();
    const showing = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    if (now) paper[showing] = now;
    return { scheme: 'both', paper };
  }

  // ------------------------------------------------------------ what to call it

  function titleOf(els) {
    const said = (n) => (n?.textContent ?? '').replace(/\s+/g, ' ').trim();
    for (const el of els) {
      const own = el.getAttribute('aria-label') || said(el.matches('h1, h2, h3, h4, h5, h6, caption, figcaption, legend') ? el : el.querySelector('h1, h2, h3, h4, h5, h6, caption, figcaption, legend, [data-marble-field="title"], [data-marble-field="name"]'));
      if (own) return own.slice(0, 80);
    }
    const page = document.title.replace(/\s+/g, ' ').trim();
    return page && page !== 'Visual' ? page.slice(0, 80) : said(els[0]).slice(0, 60) || 'Part';
  }

  // A bar is as long as a number its part works out, and the number may be said
  // somewhere else on the page (<output name="pay"> in the headline, --pay in
  // the bars). It comes along unseen, still working itself out where the copy
  // is that same part, and as it was where it is not.
  function keepWorked(root, els) {
    const part = els[0].closest('[data-marble-part]');
    if (!part) return;
    const wants = new Set([...root.outerHTML.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1]));
    for (const said of part.querySelectorAll('output[name]')) {
      const name = said.getAttribute('name');
      if (!wants.has(name) || root.querySelector(`output[name="${CSS.escape(name)}"]`)) continue;
      wants.delete(name);
      const out = said.cloneNode(true);
      out.removeAttribute(ID);
      out.hidden = true;
      if (root.getAttribute('data-marble-part') !== part.getAttribute('data-marble-part')) out.removeAttribute('data-marble-calc');
      root.append(out);
    }
  }

  // ------------------------------------------------------------ all of it

  /**
   * take(els, { code, chat }) → what runtime/part-player.js builds from.
   * `code: false` leaves the page's own script behind. `chat`: the page is an
   * answer in a chat, drawn in the chat's palette and helped by its page kit.
   */
  window.marbleTakePart = (picked, options = {}) => {
    const left = options.code === false && scriptOf(picked, options.chat).scripts.length > 0;
    return left ? withDrawn(picked, () => takePart(picked, options)) : takePart(picked, options);
  };

  function takePart(picked, { code = true, chat = false, from = null } = {}) {
    const T = window.marbleParts;
    // The line that opens something is nothing without what it opens.
    const els = topmost(picked.filter((el) => el?.isConnected).map((el) => (el.localName === 'summary' && el.parentElement?.localName === 'details' ? el.parentElement : el)));
    if (!T || !els.length) return null;
    const own = scriptOf(els, chat);
    const bring = code && own.scripts.length > 0;
    let root = null;
    const sources = new Map();
    const note = (out) => { for (const [c, s] of out.sources) sources.set(c, s); return out; };
    const one = (el) => {
      if (declared(el)) return note(T.copy(el, { from })).root;
      const top = standing(el);
      const out = note(T.copy(top, { from }));
      if (top !== el) prune(out, [el]);
      return out.root;
    };
    if (els.length === 1) root = one(els[0]);
    // The items of a list go as a list of those; two lists shown in one place
    // are not one, and go the way anything else does.
    else if (els.every(declared) && sameList(els)) {
      try { root = note(T.copy(els, { from })).root; } catch { root = null; }
    }
    if (!root) {
      // Several things of one part go as that part with the rest left out, so
      // a number and the sentence that reads it still answer to each other.
      const top = around(els);
      if (top && top !== document.body && top !== document.documentElement) {
        const out = note(T.copy(standing(top), { from }));
        prune(out, els);
        root = out.root;
      } else {
        root = document.createElement('div');
        root.setAttribute('data-marble-part', 'parts');
        for (const el of els) root.append(one(el));
      }
    }
    keepValues(sources);
    keepShown(root, sources);
    if (chat) keepWorked(root, els);
    if (!bring) still(sources);
    if (!bring && own.scripts.length) asShown(sources);
    const unseen = !bring && own.scripts.length ? 0 : hiddenIn(els).filter((el, _i, all) => !all.some((o) => o !== el && o.contains(el)))
      .reduce((n, el) => n + (el.textContent.trim().match(/\S+/g)?.length ?? 0), 0);
    // Its elements keep the names they had, which its script may use, and any
    // the carrier would have to name to file a change.
    const taken = new Set();
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (chat && el.getAttribute('data-marble-select') === '') el.removeAttribute('data-marble-select');
      if (el.matches('style, script, template *')) continue;
      let id = sources.get(el)?.getAttribute(ID) || nameFor(sources.get(el));
      while (!id || taken.has(id)) id = `p${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;
      taken.add(id);
      el.setAttribute(ID, id);
    }
    if (els.length === 1 && sources.get(root)) unplace(root, sources.get(root));
    root.removeAttribute('data-marble-copied-from');
    const agents = root.querySelectorAll('[data-marble-run]').length + (root.matches('[data-marble-run]') ? 1 : 0);
    const box = document.createElement('div');
    box.append(root);
    if (bring) for (const s of own.data) box.append(s);
    const html = document.documentElement;
    const page = getComputedStyle(html);
    // Its own width, not how wide a zoomed board shows it.
    const box0 = els.length === 1 ? standing(els[0]) : around(els) ?? els[0];
    return {
      kind: 'part',
      chat,
      title: titleOf(els),
      html: box.innerHTML,
      scripts: bring ? own.scripts : [],
      width: Math.ceil(box0.offsetWidth || box0.getBoundingClientRect().width) || null,
      ...paperOf(els[0]),
      rem: Math.round(parseFloat(page.fontSize)) || null,
      room: page.containerType && page.containerType !== 'normal' ? { name: page.containerName, sized: true } : null,
      // For the person sharing it, not for the copy.
      notes: { code: own.size, agents, unseen, words: els.reduce((n, el) => n + (el.innerText ?? el.textContent ?? '').trim().length, 0) },
    };
  }
})();

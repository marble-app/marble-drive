// What a page shows a person, read without native.js, so the translator is
// never marked by its own reading. Runs inside the page; returns words in the
// order they sit on screen, controls, pictures and how tall it all is.
(() => {
  // The drive's own layer over a page: its bar, and the handle, cross and
  // version switch it lays on a row. The app has its own for each.
  const CHROME = (el) => Boolean(el.closest?.('marble-shell, [data-marble-native-skip], [data-marble-phone=skip], .marble-grip, .marble-handle, .marble-remove, .marble-alts'));
  const CONTROL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=option], [role=menuitem], [data-marble-toggle], [data-marble-add], [data-marble-run], [data-marble-step], [data-marble-expand], [data-marble-value]';
  const visible = (el) => {
    if (!el || CHROME(el)) return false;
    if (el.closest('[aria-hidden=true]')) return false;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return getComputedStyle(el).display === 'contents';
    if (r.right + scrollX < -50 || r.bottom + scrollY < -50) return false;
    const cs = getComputedStyle(el);
    return !(cs.clipPath === 'inset(50%)' || (cs.clip && cs.clip.startsWith('rect(')));
  };
  // Cut off for good by a box that neither scrolls nor lets it out.
  const clipped = (r, el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.overflowX !== 'hidden' && cs.overflowY !== 'hidden' && cs.overflowX !== 'clip') continue;
      const b = n.getBoundingClientRect();
      if (r.left >= b.right - 1 || r.right <= b.left + 1 || r.top >= b.bottom - 1 || r.bottom <= b.top + 1) return true;
    }
    return false;
  };
  const seen = (tree) => {
    // A calendar that scrolls on through the year: the weeks of its other
    // months are a press away, on the page and on the phone alike.
    const turned = [];
    const find = (ns) => { for (const n of ns ?? []) { if (n.month) { const el = window.__marbleNative.elementOf(n.key); const days = n.month.days.map((d) => window.__marbleNative.elementOf(d.key)).filter(Boolean).map((d) => d.getBoundingClientRect()); if (el && days.length) turned.push({ el, top: Math.min(...days.map((d) => d.top)) - 1, bottom: Math.max(...days.map((d) => d.bottom)) + 1, head: days[0].height }); } find(n.c); find(n.side); } };
    find(tree?.nodes);
    const elsewhere = (el) => turned.some((t) => { if (!t.el.contains(el)) return false; const r = el.getBoundingClientRect(); const mid = r.top + Math.min(r.height / 2, 8); return mid >= t.bottom || (mid < t.top && r.top > t.el.getBoundingClientRect().top + 60); });
    const words = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    const range = document.createRange();
    while (tw.nextNode() && words.length < 6000) {
      const node = tw.currentNode;
      if (node.nodeType === 1) {
        // A label the stylesheet writes into an empty box is read like any other.
        if (node.childNodes.length || /^(INPUT|TEXTAREA|IMG|BR|HR)$/.test(node.tagName) || node.isContentEditable || ['data-ph', 'data-placeholder', 'aria-placeholder', 'data-marble-field', 'data-marble-editable'].some((n) => node.hasAttribute(n))) continue;
        const ps = getComputedStyle(node, '::before');
        const from = /^attr\(([\w-]+)\)/.exec(ps.content);
        const label = (from ? node.getAttribute(from[1]) ?? '' : /^"(.*)"$/.exec(ps.content)?.[1] ?? '').trim();
        if (!/\p{L}{3,}/u.test(label) || label.length > 24 || !visible(node)) continue;
        const b = node.getBoundingClientRect();
        if (!b.width || clipped(b, node)) continue;
        words.push({ t: label, x: Math.round(b.left + scrollX), y: Math.round(b.top + scrollY), w: Math.round(b.width), h: Math.round(b.height), s: parseFloat(ps.fontSize), b: Number(ps.fontWeight) >= 600 });
        continue;
      }
      const t = node.data.replace(/\s+/g, ' ').trim();
      const el = node.parentElement;
      if (!t || !el || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|OPTION|TITLE)$/.test(el.tagName) || el.closest('svg, canvas') || !visible(el) || elsewhere(el)) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (!r.width || clipped(r, el)) continue;
      const cs = getComputedStyle(el);
      words.push({ jump: el.closest('a[href^="#"]') ? true : undefined, t, x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), s: parseFloat(cs.fontSize), b: Number(cs.fontWeight) >= 600 });
    }
    const controls = [];
    for (const el of document.querySelectorAll(CONTROL)) {
      if (controls.length > 2500) break;
      if (!visible(el) && !(el.tagName === 'INPUT' && el.labels?.[0] && visible(el.labels[0]))) continue;
      if (elsewhere(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width && clipped(r, el)) continue;
      // A control inside another (a link's own button) is one thing to press.
      if (el.parentElement?.closest('button, a[href]')) continue;
      const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
      const said = el.getAttribute('aria-label') || el.getAttribute('title') || '';
      // A jump down the same page is the app's Contents menu.
      const jump = el.tagName === 'A' && /^#./.test(el.getAttribute('href') || '') || undefined;
      controls.push({ jump, key: window.__marbleNative?.keyOf(el), tag: el.tagName.toLowerCase(), type: el.type || '', t: (text || said).slice(0, 80), x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) });
    }
    const editable = [...document.querySelectorAll('[contenteditable]')].filter((el) => el.isContentEditable && !el.parentElement?.isContentEditable && visible(el)).map((el) => window.__marbleNative?.keyOf(el));
    const media = [...document.querySelectorAll('img, canvas, svg, video, iframe')].filter((el) => visible(el) && !el.parentElement.closest('svg')).map((el) => { const r = el.getBoundingClientRect(); return { key: window.__marbleNative?.keyOf(el), tag: el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(r.top + scrollY) }; }).filter((m) => m.w >= 48 && m.h >= 40);
    return { words, controls, editable, media, height: document.documentElement.scrollHeight, width: innerWidth, over: Math.max(0, document.documentElement.scrollWidth - innerWidth) };
  };
  window.__labSeen = seen;
})();

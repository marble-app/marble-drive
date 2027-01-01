// The same page at a desk: the file the phone is drawn from is also the app on
// a computer, so a change that suits one must not spoil the other. Runs in the
// page, beside seen.js.
(() => {
  const words = () => {
    const out = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (tw.nextNode() && out.length < 6000) {
      const el = tw.currentNode.parentElement;
      const t = tw.currentNode.data.trim();
      if (!t || !el || el.closest('script, style, svg, template, noscript, [aria-hidden=true], marble-shell') || (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) continue;
      range.selectNodeContents(tw.currentNode);
      const r = range.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) out.push({ t, el, r, s: parseFloat(getComputedStyle(el).fontSize) });
    }
    return out;
  };
  // Words a box ends in the middle of, with no dots and no way to scroll.
  const cut = ({ el, r }) => {
    for (let n = el, d = 0; n && n !== document.body && d < 6; n = n.parentElement, d += 1) {
      const cs = getComputedStyle(n);
      if (cs.textOverflow === 'ellipsis') return false;
      if (!/hidden|clip/.test(cs.overflowX)) { if (/auto|scroll/.test(cs.overflowX)) return false; continue; }
      const b = n.getBoundingClientRect();
      return b.width > 2 && r.left < b.right - 2 && r.right > b.right + 3;
    }
    return false;
  };
  window.__labDesk = () => {
    const all = words();
    const n = Math.max(1, all.length);
    const over = Math.max(0, document.documentElement.scrollWidth - innerWidth);
    const lost = all.filter(cut);
    const tiny = all.filter((w) => w.s < 10.5);
    const long = all.filter((w) => w.r.width > w.s * 62 && w.t.length > 140);
    const prose = Math.max(1, all.filter((w) => w.t.length > 140).length);
    const v = [over > 2 ? 0 : 1, 1 - lost.length / n, 1 - tiny.length / n, 1 - long.length / prose];
    return {
      score: Math.round(100 * (v[0] * 3 + v[1] * 3 + v[2] * 2 + v[3]) / 9),
      over, cut: lost.slice(0, 8).map((w) => w.t.slice(0, 60)), tiny: tiny.slice(0, 8).map((w) => `${w.s}px ${w.t.slice(0, 40)}`), long: long.length,
    };
  };
})();

// The agent drawer and the conversation view it shows.
//
// Both are custom elements with open shadow roots: no document's stylesheet
// reaches in, and nothing in here reaches out, which is what lets the same
// drawer sit on top of a slide deck, a spreadsheet and the Drive itself. The
// chrome still copies the page's palette so it matches what you are looking
// at. Both are transient — nothing they draw is ever the document — and the
// file on disk only changes when an agent edits it.
//
// Agent text is shown, never interpreted: renderText builds nodes from a small
// safe subset of Markdown with textContent, and only http(s) links become links.

(() => {
  if (customElements.get('marble-conversation')) return;

  // ------------------------------------------------------------------ tokens

  // Drive UIST warm / Dusk stay as fallbacks. When the open document names a
  // palette (--paper, --ink, … on :root) or paints the body, the chrome copies
  // those colors so a conversation on a white starter or a custom theme matches
  // the page it is sitting on — not a second, Drive-only sheet. Colors only:
  // the type is the design system's own UI stack on every page (see
  // applyPageTheme).
  const TOKENS = `
    :host {
      --ink: #111111; --muted: #5a5a5a; --faint: #8a8a8a; --line: #ddd9cf;
      /* Read, not glanced at: the faint tone the chrome uses for marks does
         not clear 4.5:1, and a placeholder is body text until you type. */
      --placeholder: #767676;
      --paper: #fafaf7; --paper-2: #f3f1ea; --paper-3: #eceae1; --card: #ffffff;
      --accent: #9bb6cf; --accent-soft: #f1f5f8; --accent-ink: #738698;
      --danger: #b4533e; --caution: #a07a2c;
      --shadow-lift: 0 4px 10px rgba(74,66,52,.10), 0 14px 28px rgba(74,66,52,.12);
      /* Lift is for a thing held above the page — a menu, a peek. Rest is for
         a thing lying on it: the composer's card is a millimetre off the
         paper, not a floor above it. */
      --shadow-rest: 0 1px 2px rgba(74,66,52,.06), 0 6px 16px rgba(74,66,52,.08);
      --settle: cubic-bezier(.22, 1, .36, 1); --snap: cubic-bezier(.4, 0, .2, 1);
      --radius: 12px;
      font: 14px/1.5 var(--ui-font, "Google Sans", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      color: var(--ink);
      -webkit-font-smoothing: antialiased;
    }
    @media (prefers-color-scheme: dark) {
      .scrub {
        --e-low: #8b9096; --e-medium: #7d9dc4; --e-high: #5d9bf0;
        --e-xhigh: #8a7ff0; --e-max: #c07ff0;
      }
      :host {
        --ink: #e8e6e1; --muted: #a3a7ab; --faint: #71767a; --line: #2f3438;
        --placeholder: #8d9296;
        --paper: #16181a; --paper-2: #1e2124; --paper-3: #262a2e; --card: #1c1f22;
        --accent: #7fa8c9; --accent-soft: #1d2932; --accent-ink: #9dc0dc;
        --danger: #e08a74; --caution: #d9b25e;
        --shadow-lift: 0 6px 16px rgba(0,0,0,.45), 0 18px 36px rgba(0,0,0,.35);
        --shadow-rest: 0 1px 2px rgba(0,0,0,.40), 0 8px 20px rgba(0,0,0,.28);
      }
    }
  `;

  const PAGE_TOKEN_NAMES = [
    'ink', 'muted', 'faint', 'line', 'paper', 'paper-2', 'paper-3', 'card',
    'accent', 'accent-soft', 'accent-ink', 'danger', 'caution', 'radius',
  ];

  function parseRgb(color) {
    if (!color) return null;
    const s = String(color).trim();
    const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (rgba) {
      let alpha = rgba[4] === undefined ? 1 : String(rgba[4]).endsWith('%') ? Number.parseFloat(rgba[4]) / 100 : Number(rgba[4]);
      if (alpha > 1) alpha /= 255;
      if (alpha < 0.08) return null;
      return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
    }
    const hex = s.match(/^#([0-9a-f]{3,8})$/i);
    if (!hex) return null;
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const alpha = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    if (alpha < 0.08) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function mixRgb(a, b, t) {
    return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)}, ${Math.round(a[1] + (b[1] - a[1]) * t)}, ${Math.round(a[2] + (b[2] - a[2]) * t)})`;
  }

  function pageTheme(rootStyle, bodyStyle) {
    const theme = {};
    for (const name of PAGE_TOKEN_NAMES) {
      const value = (rootStyle.getPropertyValue?.(`--${name}`) || '').trim();
      if (value) theme[name] = value;
    }
    if (!theme.paper) {
      const bg = parseRgb(bodyStyle.backgroundColor) || parseRgb(rootStyle.backgroundColor);
      if (bg) theme.paper = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`;
    }
    if (!theme.ink && theme.paper) {
      const fg = parseRgb(bodyStyle.color);
      if (fg) theme.ink = `rgb(${fg[0]}, ${fg[1]}, ${fg[2]})`;
    }
    const paper = parseRgb(theme.paper);
    const ink = parseRgb(theme.ink);
    if (paper && ink) {
      if (!theme['paper-2']) theme['paper-2'] = mixRgb(paper, ink, 0.06);
      if (!theme['paper-3']) theme['paper-3'] = mixRgb(paper, ink, 0.11);
      if (!theme.card) theme.card = mixRgb(paper, ink, 0.035);
      if (!theme.line) theme.line = mixRgb(paper, ink, 0.16);
      if (!theme.muted) theme.muted = mixRgb(ink, paper, 0.38);
      if (!theme.faint) theme.faint = mixRgb(ink, paper, 0.58);
    }
    const accent = parseRgb(theme['accent-ink'] || theme.accent);
    if (paper && accent && !theme['accent-soft']) theme['accent-soft'] = mixRgb(paper, accent, 0.14);
    if (ink && !theme['shadow-lift']) {
      theme['shadow-lift'] = `0 4px 10px rgba(${ink[0]}, ${ink[1]}, ${ink[2]}, .12), 0 14px 28px rgba(${ink[0]}, ${ink[1]}, ${ink[2]}, .16)`;
    }
    return theme;
  }

  function applyPageTheme(el, theme) {
    const next = theme || pageTheme(getComputedStyle(document.documentElement), getComputedStyle(document.body));
    for (const [name, value] of Object.entries(next)) el.style.setProperty(`--${name}`, value);
    // Colour is the page's, type is not. A document picks its body face to be
    // read in — Avenir, a serif, whatever it was written in — and the chrome is
    // not the document: a log, a composer and a row of buttons set in the
    // page's reading face stop being the same piece of furniture from one
    // document to the next. The chrome keeps the design system's UI stack. A
    // page that really means to restyle it can still say so by declaring
    // --ui-font, which this no longer overwrites.
    el.style.removeProperty('--ui-font');
  }

  function watchPageTheme(el) {
    // A visual is a frame, so the palette does not cascade into it: a page that
    // changes colour has to be told to it. Nothing reloads — the frame swaps
    // one stylesheet.
    const paint = () => {
      applyPageTheme(el);
      el.repaintVisuals?.();
    };
    paint();
    const mo = new MutationObserver(paint);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    addEventListener('marble:ready', paint);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', paint);
    return () => {
      mo.disconnect();
      removeEventListener('marble:ready', paint);
      mq.removeEventListener?.('change', paint);
    };
  }

  // ------------------------------------------------------------ safe text

  // An image in a sentence (group 5) reads as a link to it; a picture worth
  // showing stands on its own line, and pictureRow draws it.
  const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(~~[^~\n]+~~)|(!\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\))|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+|\/a\/[^\s)]+)\))/g;

  /** Inline marks, and — when a `chip` hook is given — the `[image n]` /
   *  `[pasted text n]` tokens a sent message carries, as the chips they name. */
  function inline(parent, text, chip = null) {
    if (!chip) {
      inlineMarks(parent, text);
      return;
    }
    let last = 0;
    TOKEN.lastIndex = 0;
    for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
      const node = chip(m[1], Number(m[2]));
      if (!node) continue;
      inlineMarks(parent, text.slice(last, m.index));
      parent.append(node);
      last = m.index + m[0].length;
    }
    inlineMarks(parent, text.slice(last));
  }

  function inlineMarks(parent, text) {
    let last = 0;
    // matchAll walks its own copy of the regex: marks nest, so this recurses,
    // and a shared lastIndex reset by the inner call re-found the same `**…**`
    // forever.
    for (const match of text.matchAll(INLINE)) {
      if (match.index > last) parent.append(text.slice(last, match.index));
      const [whole] = match;
      let node;
      if (match[1]) {
        node = document.createElement('code');
        node.textContent = whole.slice(1, -1);
      } else if (match[2]) {
        // Marks nest: `**the \`.mrbl\` file**` is bold with code in it.
        node = document.createElement('strong');
        inlineMarks(node, whole.slice(2, -2));
      } else if (match[3]) {
        node = document.createElement('em');
        inlineMarks(node, whole.slice(1, -1));
      } else if (match[4]) {
        node = document.createElement('del');
        inlineMarks(node, whole.slice(2, -2));
      } else if (match[5]) {
        node = document.createElement('a');
        node.textContent = /^!\[([^\]]*)\]/.exec(whole)[1] || siteOf(match[6]);
        node.href = match[6];
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      } else {
        node = document.createElement('a');
        inlineMarks(node, /^\[([^\]]+)\]/.exec(whole)[1]);
        node.href = match[8];
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      }
      parent.append(node);
      last = match.index + whole.length;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  // Three or more backticks or tildes open a fence; a bare run of the same mark
  // at least as long closes it (runtime/chat-visual.js, closesFence).
  const FENCE = /^\s*(`{3,}|~{3,})/;
  const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
  const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
  const QUOTE = /^\s{0,3}>\s?(.*)$/;
  // The row under a table's header: pipes, dashes, and a colon where a column
  // says how it is aligned. Nothing else looks like it.
  const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  // The whole protocol for a visual: what the info string says. The caption
  // after it, and everything done with the block, is chat-visual.js's.
  const VISUAL_FENCE = /^marble-visual\b/i;
  // The same fence, found in a message that is still arriving.
  const VISUAL_OPEN = /(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*marble-visual\b/i;
  // A page among them: a report, or an answer in the Chat app.
  const PAGE_OPEN = /(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*marble-visual[ \t]+page\b/i;

  const indentOf = (line) => /^\s*/.exec(line)[0].replace(/\t/g, '    ').length;
  /** The cells of one table row. A pipe inside backticks is the code's, and
   *  `\|` is a pipe the writer meant as a character. */
  function cellsOf(line) {
    let row = line.trim();
    if (row.startsWith('|')) row = row.slice(1);
    if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
    const cells = [];
    let cell = '';
    let code = false;
    for (let k = 0; k < row.length; k += 1) {
      const c = row[k];
      if (c === '\\' && row[k + 1] === '|') { cell += '|'; k += 1; continue; }
      if (c === '`') code = !code;
      if (c === '|' && !code) { cells.push(cell.trim()); cell = ''; continue; }
      cell += c;
    }
    cells.push(cell.trim());
    return cells;
  }
  const isTableStart = (lines, i) => lines[i].includes('|') && i + 1 < lines.length
    && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-')
    && (lines[i + 1].includes('|') || cellsOf(lines[i]).length > 1);
  /** Where a paragraph stops: at a blank line, or where another block begins. */
  const startsBlock = (lines, i) => FENCE.test(lines[i]) || HEADING.test(lines[i])
    || RULE.test(lines[i]) || QUOTE.test(lines[i]) || LIST_ITEM.test(lines[i]) || isTableStart(lines, i);

  // A picture on a line of its own: ![what it shows](https://…). Lines of
  // them, blank lines between allowed, are one row of pictures.
  const IMAGE_LINE = /^\s*!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)\s*$/;
  // The line an answer ends on: "Sources:" and the pages it used, on the line
  // or as a list under it.
  const SOURCES_HEAD = /^\s{0,3}(?:#{1,6}\s+)?(?:\*\*|__)?(?:sources?|references)(?:\*\*|__)?\s*:?\s*(?:\*\*|__)?\s*(.*)$/i;
  const LINKS = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const siteOf = (href) => {
    try { return new URL(href).hostname.replace(/^www\./, ''); } catch { return href; }
  };
  // The chat never loads a picture from its own address: the drive fetches
  // it, and only one an answer's find_images found (server/agent/pictures.js).
  const pictureUrl = (href, go = '') => `/agent/picture?u=${encodeURIComponent(href)}${go ? `&go=${go}` : ''}`;

  function pictureRow(items) {
    const row = document.createElement('div');
    row.className = 'md-pics';
    row.dataset.count = String(items.length);
    // Inline so a page that styles replies itself (the Chat app) draws it too.
    row.style.cssText = 'display:flex;gap:6px;overflow-x:auto;margin:.3em 0 .8em;padding-bottom:2px;scrollbar-width:thin';
    const one = items.length === 1;
    for (const { alt, href } of items) {
      const link = document.createElement('a');
      link.className = 'md-pic';
      link.href = pictureUrl(href, 'page');
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = alt ? `${alt} · ${siteOf(href)}` : siteOf(href);
      link.style.cssText = 'flex:0 0 auto;display:block;min-width:96px;border-radius:12px;overflow:hidden;'
        + 'border:1px solid var(--line, rgba(127,127,127,.25));background:var(--paper-2, rgba(127,127,127,.1))';
      const img = document.createElement('img');
      img.alt = alt;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = pictureUrl(href);
      img.style.cssText = `display:block;height:${one ? 260 : 168}px;width:auto;max-width:${one ? '100%' : '300px'};object-fit:cover`;
      // Not one the drive found, or gone: the words, as a link, in its place.
      img.addEventListener('error', () => {
        const words = document.createElement('a');
        words.href = href;
        words.target = '_blank';
        words.rel = 'noopener noreferrer';
        words.textContent = alt || siteOf(href);
        words.style.cssText = 'align-self:center;font-size:13px';
        link.replaceWith(words);
      }, { once: true });
      link.append(img);
      row.append(link);
    }
    return row;
  }

  function sourcesLine(links) {
    const line = document.createElement('p');
    line.className = 'md-sources';
    line.style.cssText = 'font-size:13px;line-height:1.55;color:var(--muted, inherit)';
    const label = document.createElement('span');
    label.textContent = 'Sources';
    line.append(label);
    for (const [text, href] of links) {
      line.append(' · ');
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = siteOf(href);
      a.textContent = /^https?:\/\//.test(text) ? siteOf(text) : text;
      line.append(a);
    }
    return line;
  }

  function renderText(text, { chip = null, visual = null } = {}) {
    const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
    return renderBlocks(lines, { chip, visual });
  }

  function renderBlocks(lines, opts) {
    const { chip, visual } = opts;
    const out = document.createDocumentFragment();
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (FENCE.test(line)) {
        const opener = FENCE.exec(line)[1];
        const info = line.replace(FENCE, '').trim();
        const body = [];
        const closes = (l) => { const m = /^\s*(`{3,}|~{3,})\s*$/.exec(l); return Boolean(m) && m[1][0] === opener[0] && m[1].length >= opener.length; };
        for (i += 1; i < lines.length && !closes(lines[i]); i += 1) body.push(lines[i]);
        i += 1;
        // A fence the agent tagged `marble-visual` is the one piece of its text
        // that is not read as text. It is not read by this page either: the
        // card hands it to a sandboxed frame. Anything else is code.
        const card = VISUAL_FENCE.test(info) ? visual?.(info, body.join('\n')) : null;
        if (card) {
          out.append(card);
          continue;
        }
        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = body.join('\n');
        pre.append(code);
        out.append(pre);
        continue;
      }
      if (!line.trim()) {
        i += 1;
        continue;
      }
      if (IMAGE_LINE.test(line)) {
        const items = [];
        while (i < lines.length && (IMAGE_LINE.test(lines[i]) || (!lines[i].trim() && IMAGE_LINE.test(lines[i + 1] ?? '')))) {
          const m = IMAGE_LINE.exec(lines[i]);
          if (m) items.push({ alt: m[1].trim(), href: m[2] });
          i += 1;
        }
        out.append(pictureRow(items));
        continue;
      }
      const sources = SOURCES_HEAD.exec(line);
      if (sources) {
        // The head's own line, then a list of links under it.
        const links = [...sources[1].matchAll(LINKS)].map((m) => [m[1], m[2]]);
        let j = i + 1;
        while (j < lines.length) {
          if (!lines[j].trim()) {
            if (LIST_ITEM.test(lines[j + 1] ?? '')) { j += 1; continue; }
            break;
          }
          const item = LIST_ITEM.exec(lines[j]);
          const found = [...(item ? item[3] : lines[j]).matchAll(LINKS)];
          if (!found.length || (!item && !/^\s*\[/.test(lines[j]))) break;
          for (const m of found) links.push([m[1], m[2]]);
          j += 1;
        }
        if (links.length && (sources[1].replace(LINKS, '').replace(/[\s,;·|•\-–—]+/g, '') === '')) {
          out.append(sourcesLine(links));
          i = j;
          continue;
        }
      }
      // A heading in a chat is a section of one reply, not a page title: `#`
      // and `##` both land on the reply's largest step, and the rest step down
      // from there. The level the agent wrote survives as aria-level.
      const heading = HEADING.exec(line);
      if (heading) {
        const level = heading[1].length;
        const node = document.createElement(`h${Math.min(6, Math.max(3, level + 1))}`);
        node.className = 'md-h';
        node.dataset.level = String(Math.min(level, 4));
        inline(node, heading[2], chip);
        out.append(node);
        i += 1;
        continue;
      }
      // A rule is checked before a list: `* * *` is a rule, not an item.
      if (RULE.test(line)) {
        out.append(document.createElement('hr'));
        i += 1;
        continue;
      }
      if (QUOTE.test(line)) {
        const body = [];
        for (; i < lines.length && lines[i].trim() && (QUOTE.test(lines[i]) || !startsBlock(lines, i)); i += 1) {
          const m = QUOTE.exec(lines[i]);
          body.push(m ? m[1] : lines[i]);
        }
        const quote = document.createElement('blockquote');
        quote.append(renderBlocks(body, opts));
        out.append(quote);
        continue;
      }
      if (isTableStart(lines, i)) {
        const head = cellsOf(line);
        const align = cellsOf(lines[i + 1]).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
        const table = document.createElement('table');
        const thead = document.createElement('thead');
        const tbody = document.createElement('tbody');
        const row = (cells, tag) => {
          const tr = document.createElement('tr');
          head.forEach((_, k) => {
            const cell = document.createElement(tag);
            if (align[k]) cell.style.textAlign = align[k];
            inline(cell, cells[k] ?? '', chip);
            tr.append(cell);
          });
          return tr;
        };
        thead.append(row(head, 'th'));
        for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|') && !FENCE.test(lines[i]); i += 1) {
          tbody.append(row(cellsOf(lines[i]), 'td'));
        }
        table.append(thead, tbody);
        // The frame scrolls, not the reply: a wide table in a narrow pane
        // keeps its columns and slides.
        const wrap = document.createElement('div');
        wrap.className = 'md-table';
        wrap.append(table);
        out.append(wrap);
        continue;
      }
      if (LIST_ITEM.test(line)) {
        out.append(renderList(lines, i, opts, (next) => { i = next; }));
        continue;
      }
      const paragraph = document.createElement('p');
      let first = true;
      for (; i < lines.length && lines[i].trim() && (first || !startsBlock(lines, i)); i += 1) {
        if (!first) paragraph.append(document.createElement('br'));
        inline(paragraph, lines[i].trim(), chip);
        first = false;
      }
      out.append(paragraph);
    }
    return out;
  }

  /** One list, from the item at `start`. An item owns every line indented
   *  past its marker — a second paragraph, a nested list, a fence — and a
   *  blank line between two items of the same kind does not end the list
   *  (so `1.` … `2.` with space between them stays one list, numbered on). */
  function renderList(lines, start, opts, done) {
    const first = LIST_ITEM.exec(lines[start]);
    const base = indentOf(lines[start]);
    const ordered = /\d/.test(first[2]);
    const list = document.createElement(ordered ? 'ol' : 'ul');
    if (ordered) {
      const n = parseInt(first[2], 10);
      if (n !== 1) list.start = n;
    }
    const sameKind = (m) => m && indentOf(m[0]) <= base + 1 && /\d/.test(m[2]) === ordered;
    let i = start;
    let loose = false;
    while (i < lines.length) {
      const m = LIST_ITEM.exec(lines[i]);
      if (!sameKind(m)) break;
      const body = [m[3]];
      const inset = indentOf(lines[i]) + m[2].length + 1;
      let gap = false;
      for (i += 1; i < lines.length; i += 1) {
        const l = lines[i];
        if (!l.trim()) {
          gap = true;
          body.push('');
          continue;
        }
        const ind = indentOf(l);
        if (ind > base && (ind >= Math.min(inset, base + 2) || !gap)) {
          // Indented past the marker: this item's. A lazy line straight under
          // it (no blank between, no indent) continues its paragraph too.
          body.push(l.replace(new RegExp(`^\\s{0,${Math.min(ind, inset)}}`), ''));
          gap = false;
          continue;
        }
        if (!gap && ind <= base && !startsBlock(lines, i)) {
          body.push(l.trim());
          continue;
        }
        break;
      }
      while (body.length && !body[body.length - 1].trim()) body.pop();
      // A blank line before the next item of this list makes it loose.
      if (gap && sameKind(LIST_ITEM.exec(lines[i] ?? ''))) loose = true;
      const item = document.createElement('li');
      const task = /^\[([ xX])\]\s+/.exec(body[0]);
      if (task) {
        body[0] = body[0].slice(task[0].length);
        item.className = 'md-task';
        item.dataset.done = String(task[1] !== ' ');
      }
      const content = renderBlocks(body, opts);
      // A tight item is its words, not a paragraph holding them.
      if (content.firstChild?.nodeName === 'P') {
        const p = content.firstChild;
        p.replaceWith(...p.childNodes);
      }
      item.append(content);
      list.append(item);
      if (gap && !sameKind(LIST_ITEM.exec(lines[i] ?? ''))) break;
    }
    if (loose) list.classList.add('loose');
    done(i);
    return list;
  }

  // ------------------------------------------------------------ motion

  /** A critically damped spring on one number. It starts from wherever the
   *  value is now and at whatever velocity it is moving, which is what makes an
   *  animation interruptible: a new target is a new spring from the present.
   *  A frame is walked in steps of a millisecond, whatever it took. One step
   *  per frame is only stable while the frame is short against the spring:
   *  the sidebar's 0.16s leave, on a 30ms frame, swung past the edge and back
   *  every frame (in, out, in) rather than sliding, and its 0.25s arrival
   *  bounced short of its place and over it. */
  function spring({ from, to, velocity = 0, response = 0.34, damping = 1, onFrame, onDone }) {
    const omega = (2 * Math.PI) / response;
    const STEP = 0.001;
    let x = from;
    let v = velocity;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      let dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
      last = now;
      // Damping 1 settles without overshoot; below it, a release that
      // carried momentum is allowed a little bounce.
      while (dt > 0) {
        const h = Math.min(STEP, dt);
        v += (-omega * omega * (x - to) - 2 * damping * omega * v) * h;
        x += v * h;
        dt -= h;
      }
      if (Math.abs(x - to) < 0.0005 && Math.abs(v) < 0.01) {
        onFrame(to, 0);
        onDone?.();
        return;
      }
      onFrame(x, v);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }

  /** Where a released gesture would come to rest (Apple's projection). */
  const project = (velocity, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate);

  /** Past a boundary, things resist rather than stop: the further you drag, the
   *  less of the drag the thing takes. A hard stop reads as frozen. */
  const rubberband = (overshoot, dimension, constant = 0.55) =>
    (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));

  // ------------------------------------------------------------ helpers

  /** Keys typed into a field in chrome belong to the field. A page listens for
   *  its shortcuts on the document, and an event from inside a shadow root
   *  reaches it retargeted to the host — so to the page, V typed into the
   *  composer is V pressed on the page, and ⌘Z there is the page's undo.
   *  Stopped at the shadow root, the key never gets that far. The drive's own
   *  chords (⌘J, ⌘K, ⌘\) are heard in the capture phase on window, before
   *  this; Escape and Tab still travel, since leaving a field is not typing in
   *  it; and ⌘⇧O and ⌘⇧D, which a page may answer itself, go through. */
  const typingIn = (event) => {
    const node = event.composedPath?.()[0];
    return Boolean(node?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName ?? ''));
  };
  function keepKeys(root) {
    const keep = (event) => {
      if (!typingIn(event) || event.key === 'Escape' || event.key === 'Tab') return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && /^[odj]$/i.test(event.key)) return;
      event.stopPropagation();
    };
    for (const type of ['keydown', 'keypress', 'keyup']) root.addEventListener(type, keep);
  }

  const h = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const fillSelect = (select, items, { empty = 'Default', value = '' } = {}) => {
    select.replaceChildren();
    const blank = h('option', '', empty);
    blank.value = '';
    select.append(blank);
    for (const item of items) {
      const option = h('option', '', item.label ?? item);
      option.value = item.id ?? item;
      select.append(option);
    }
    if (value && ![...select.options].some((option) => option.value === value)) {
      const extra = h('option', '', value);
      extra.value = value;
      select.append(extra);
    }
    select.value = value ?? '';
  };

  const radioValue = (root, name) => root.querySelector(`input[type="radio"][name="${name}"]:checked`)?.value ?? '';
  const setRadioValue = (root, name, id) => {
    const match = [...root.querySelectorAll(`input[type="radio"][name="${name}"]`)].find((input) => input.value === (id ?? ''));
    const pick = match ?? root.querySelector(`input[type="radio"][name="${name}"]`);
    if (pick) pick.checked = true;
  };
  const syncSegCurrent = (box) => {
    const current = box.querySelector('.seg-current');
    const checked = box.querySelector('input:checked + span');
    if (current) {
      const tag = checked?.querySelector('.seg-tag');
      if (tag) current.replaceChildren(String(checked.firstChild?.textContent ?? '').trim(), tag.cloneNode(true));
      else current.textContent = checked?.textContent?.trim() || 'Choose';
      current.hidden = !box.classList.contains('is-drop');
    }
  };
  /** These sheets are popovers, which is how they get out from under the chat
   *  next door. Fixed positioning escapes the pane's clip but not its paint
   *  order: the dock places every conversation as `position: absolute;
   *  z-index: 2`, so each one is its own stacking context and the sheet's
   *  z-index only ever competes inside the chat that opened it. A later
   *  sibling covers the whole subtree, fixed children included. The top layer
   *  is above every stacking context on the page by definition, and a popover
   *  gets there while staying in its own shadow root — so the markup, the
   *  styles, the radios and the listeners are all untouched.
   *
   *  `manual`, not `auto`: auto popovers light-dismiss on their own schedule
   *  and would fight armSegDismiss, which already closes these correctly and
   *  knows about the trigger. An engine without popovers keeps the old
   *  behaviour, which is right everywhere except under a second pane. */
  const asPopover = (menu) => {
    if (menu && 'popover' in menu && menu.popover !== 'manual') menu.popover = 'manual';
    return menu;
  };
  const inTopLayer = (menu) => {
    try {
      return Boolean(menu?.matches?.(':popover-open'));
    } catch {
      return false;
    }
  };
  const raiseMenu = (menu) => {
    if (!menu?.showPopover || inTopLayer(menu)) return;
    try {
      menu.showPopover();
    } catch { /* not connected, or no popover on this engine */ }
  };
  const dropMenu = (menu) => {
    if (!menu?.hidePopover || !inTopLayer(menu)) return;
    try {
      menu.hidePopover();
    } catch { /* already gone */ }
  };
  /** A menu inside a pane is inside that pane's `overflow: hidden`, so an
   *  absolutely positioned one gets its edges shaved off by the frame — which
   *  is what clipped the first letter of every setup. Fixed positioning leaves
   *  the clip behind; the position has to be measured, and clamped so the menu
   *  never hangs off the window either. Called on open, and cleared on close so
   *  the sheet goes back to its own stylesheet. */
  const floatMenu = (anchor, menu, { align = 'end', hug = true } = {}) => {
    if (!anchor || !menu) return;
    menu.style.position = 'fixed';
    menu.style.bottom = 'auto';
    menu.style.top = '0px';
    menu.style.left = '0px';
    menu.style.right = 'auto';
    menu.style.maxHeight = '';
    const a = anchor.getBoundingClientRect();
    // The sheet's `min-width: max(100%, …)` resolves against the containing
    // block, which once fixed is the viewport — so it has to be told what
    // 100% means out here, or the menu spans the window. A sheet that does
    // not hug its trigger keeps its own width instead.
    menu.style.minWidth = hug ? `${Math.max(Math.round(a.width), 176)}px` : '';
    menu.style.width = 'max-content';
    menu.style.maxWidth = `${Math.round(Math.min(innerWidth - 16, 360))}px`;
    // The layout box, not a client rect: this runs on the frame the sheet
    // starts growing, and a client rect carries the entry transform with it —
    // the menu would be measured 4% small and placed a few pixels off, then
    // slide to the wrong resting spot. offsetWidth/Height have no transform.
    const m = { width: menu.offsetWidth, height: menu.offsetHeight };
    const pad = 8;
    // The strip of the window a person can see. With a phone's keyboard up
    // it is the visual viewport, slid some way down the layout one; a menu
    // clamped to the layout viewport opened under the keys.
    const vv = window.visualViewport;
    const seenTop = vv ? Math.max(0, vv.offsetTop) : 0;
    const seenBottom = vv ? Math.min(innerHeight, vv.offsetTop + vv.height) : innerHeight;
    // Above the trigger when there is room, below when there is not.
    const above = a.top - pad - m.height;
    const fitsAbove = above >= seenTop + pad;
    const top = fitsAbove ? above : Math.min(a.bottom + pad, seenBottom - pad - m.height);
    const want = align === 'center' ? a.left + a.width / 2 - m.width / 2
      : align === 'start' ? a.left
        : a.right - m.width;
    const left = Math.min(Math.max(pad, want), innerWidth - pad - m.width);
    menu.style.top = `${Math.max(seenTop + pad, Math.round(top))}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.maxHeight = `${Math.round(Math.max(120, seenBottom - seenTop - 2 * pad))}px`;
    // It grows out of the control that opened it: the origin is the trigger's
    // middle, on the edge the sheet actually opened from. A sheet that scales
    // up from its own centre reads as a thing that appeared; one that scales
    // up from the button reads as that button opening.
    const originX = Math.round(Math.min(Math.max(a.left + a.width / 2 - left, 0), m.width));
    menu.style.transformOrigin = `${originX}px ${fitsAbove ? '100%' : '0%'}`;
  };
  const unfloatMenu = (menu) => {
    if (!menu) return;
    for (const prop of ['position', 'top', 'left', 'right', 'bottom', 'maxHeight', 'minWidth', 'width', 'maxWidth', 'transformOrigin']) menu.style[prop] = '';
  };
  /** How long the sheet takes to leave, in ms — the exit half of the rules
   *  under `.seg-menu`. Only the unfloat delay reads it; the animation itself
   *  is CSS, and shortening it there without changing this only unfloats a
   *  little late. */
  const MENU_MS = 180;
  const segMenuOf = (box) => box?.querySelector(':scope > .seg-menu, :scope > .presets-menu') ?? null;
  const segTriggerOf = (box) => box?.querySelector(':scope > .seg-current, :scope > .presets-more') ?? null;
  /** The one sheet open on this page, if any. Page-wide and not per
   *  conversation on purpose: every one of these is fixed-positioned and
   *  floats over every pane, so two open at once — one per chat — are two
   *  menus over one document with no way to say which a click belongs to.
   *  A pointerdown inside one conversation's shadow root never reaches
   *  another's, so no conversation can police this for itself. */
  let openSeg = null;
  let segDismissArmed = false;
  const armSegDismiss = () => {
    if (segDismissArmed || typeof document === 'undefined') return;
    segDismissArmed = true;
    // Capture on the document: pointer and key events are composed, so one
    // listener here sees every click in every conversation, in the drawer,
    // and in the page behind them. Out here `event.target` has retargeted to
    // the host element — composedPath() is the only honest way to ask whether
    // the click landed inside the sheet that is open.
    document.addEventListener('pointerdown', (event) => {
      if (!openSeg) return;
      const path = event.composedPath?.() ?? [];
      if (path.includes(openSeg.menu) || path.includes(openSeg.trigger)) return;
      closeOpenSeg();
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeOpenSeg();
    }, true);
    // A menu left hanging over a window you have tabbed away from is a menu
    // nobody asked for when they come back.
    addEventListener('blur', () => closeOpenSeg());
  };

  /** Hold ⌃⌥ and the setups come up as a scrubber; the arrows walk it; letting
   *  go commits. Held on the module rather than per conversation for the same
   *  reason the dismiss is: the keys have to be heard wherever focus is, and
   *  only one scrubber may be up at a time.
   *
   *  Two shortcuts share this pair and neither is ours to win. ⌃⌥ is
   *  VoiceOver's own modifier on macOS, so with VoiceOver running the arrows
   *  move its cursor and never reach the page. On a European keyboard layout
   *  AltGr reports as ctrl+alt, so typing one of its characters raises the
   *  scrubber for as long as the key is down. Both are the cost of the
   *  gesture the shortcut is; changing either means changing the pair. */
  const SCRUB_KEYS = {
    ArrowLeft: { axis: 'model', delta: -1 },
    ArrowRight: { axis: 'model', delta: 1 },
    ArrowDown: { axis: 'effort', delta: -1 },
    ArrowUp: { axis: 'effort', delta: 1 },
  };
  let scrubOpen = null;
  let scrubArmed = false;
  let lastFocusedChat = null;
  /** The chat a ⌃⌥ belongs to. Focus inside an open shadow root retargets to
   *  the host, so a composer being typed in reads as its own conversation.
   *  Failing that, the last one that held focus — you often click out onto
   *  the canvas between writing and choosing, and the keys should still go
   *  where you were. Failing that, the only chat on the page, which is the
   *  drawer and the single pane. Two idle chats and no history is the one
   *  case with no answer, and it does nothing rather than guess. */
  const scrubTarget = () => {
    if (scrubOpen) return scrubOpen;
    const active = document.activeElement;
    if (active?.tagName === 'MARBLE-CONVERSATION') return active;
    if (lastFocusedChat?.isConnected) return lastFocusedChat;
    const all = document.querySelectorAll('marble-conversation');
    return all.length === 1 ? all[0] : null;
  };
  const armScrubKeys = () => {
    if (scrubArmed || typeof document === 'undefined') return;
    scrubArmed = true;
    document.addEventListener('focusin', (event) => {
      const chat = (event.composedPath?.() ?? []).find((node) => node?.tagName === 'MARBLE-CONVERSATION');
      if (chat) lastFocusedChat = chat;
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.metaKey || !event.ctrlKey || !event.altKey) return;
      // Sideways is the model, up and down is how hard it works.
      const step = SCRUB_KEYS[event.key];
      // Anything else held with the pair is somebody else's shortcut.
      if (!step && event.key !== 'Control' && event.key !== 'Alt') return;
      const target = scrubTarget();
      if (!target?.openScrub?.()) return;
      if (!step) return;
      // Or the caret walks the prompt underneath while the scrubber moves.
      event.preventDefault();
      event.stopPropagation();
      if (step.axis === 'model') target.moveScrub(step.delta);
      else target.tuneScrub(step.delta);
    }, true);
    document.addEventListener('keyup', (event) => {
      if (!scrubOpen) return;
      if (!event.ctrlKey || !event.altKey) scrubOpen.closeScrub();
    }, true);
    document.addEventListener('keydown', (event) => {
      if (scrubOpen && event.key === 'Escape') scrubOpen.closeScrub({ commit: false });
    }, true);
    // Tabbing away never delivers the keyup, so without this the scrubber is
    // still up — and still holding the keys down — when you come back.
    addEventListener('blur', () => scrubOpen?.closeScrub());
  };
  /** A shortcut nobody can see is a shortcut nobody uses, and a line of help
   *  standing permanently under the bar would cost more than it teaches. So
   *  it waits: rest on the setup button long enough to have been looking for
   *  something, and the keys are named. Moving on takes it away.
   *  Raised like the sheets are, for the same reason — it has the pane next
   *  door to clear. */
  const HINT_DELAY = 750;
  let hintEl = null;
  const hideHint = () => {
    if (!hintEl) return;
    const tip = hintEl;
    hintEl = null;
    tip.classList.remove('is-open');
    clearTimeout(tip._unfloat);
    tip._unfloat = setTimeout(() => {
      if (tip.classList.contains('is-open')) return;
      dropMenu(tip);
      unfloatMenu(tip);
    }, reduceMotion() ? 0 : MENU_MS + 60);
  };
  const showHint = (anchor, tip) => {
    if (!anchor?.isConnected || hintEl === tip) return;
    hideHint();
    hintEl = tip;
    tip.classList.add('is-open');
    clearTimeout(tip._unfloat);
    raiseMenu(tip);
    // Left edges together, not centred: a tip wider than the little button it
    // describes would otherwise hang off the pane beside it.
    floatMenu(anchor, tip, { align: 'start', hug: false });
  };
  /** Hook a trigger up to its own tip. The tip lives beside the trigger so it
   *  keeps the conversation's styles; only the top layer is borrowed. */
  const armHint = (anchor, text) => {
    if (!anchor || anchor.dataset.hinted) return;
    anchor.dataset.hinted = '1';
    const tip = asPopover(h('div', 'keytip'));
    tip.setAttribute('role', 'tooltip');
    // A tip on a toggle has to say what the toggle is now, so the text is read
    // when it opens rather than when it was hooked up.
    const say = typeof text === 'function' ? text : () => text;
    const word = () => {
      const said = say();
      tip.textContent = said;
      tip.classList.toggle('is-multi', said.includes('\n'));
    };
    word();
    anchor.after(tip);
    let timer = null;
    const cancel = () => {
      clearTimeout(timer);
      timer = null;
      if (hintEl === tip) hideHint();
    };
    anchor.addEventListener('pointerenter', (event) => {
      // A finger has no hover, and a tip it cannot dismiss would sit there.
      if (event.pointerType === 'touch') return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        word();
        showHint(anchor, tip);
      }, HINT_DELAY);
    });
    anchor.addEventListener('pointerleave', cancel);
    anchor.addEventListener('pointerdown', cancel);
    anchor.addEventListener('blur', cancel);
  };
  const collapseSegBox = (box) => {
    if (!box) return;
    if (openSeg?.box === box) openSeg = null;
    if (!box.classList.contains('is-open')) return;
    box.classList.remove('is-open');
    segTriggerOf(box)?.setAttribute('aria-expanded', 'false');
    const menu = segMenuOf(box);
    if (!menu) return;
    // Fixed while it is open, and it has to stay fixed until it has finished
    // leaving: stripping the geometry on the same frame teleports the sheet
    // back to its anchor and plays the fade somewhere else on the screen.
    // The same goes for the top layer, which is why `overlay` is in the
    // transition — the browser holds the sheet up there until the fade ends.
    clearTimeout(menu._unfloat);
    const settle = () => {
      if (box.classList.contains('is-open')) return;
      dropMenu(menu);
      unfloatMenu(menu);
    };
    if (reduceMotion()) settle();
    else menu._unfloat = setTimeout(settle, MENU_MS + 60);
  };
  const closeSegMenus = (root) => {
    const host = root?.querySelectorAll ? root : root?.shadowRoot;
    if (!host) return;
    for (const box of host.querySelectorAll('.seg-opts.is-open, .presets.is-open')) collapseSegBox(box);
  };
  const closeOpenSeg = () => collapseSegBox(openSeg?.box);
  const openSegBox = (box) => {
    if (!box) return;
    const trigger = segTriggerOf(box);
    const menu = segMenuOf(box);
    closeOpenSeg();
    closeSegMenus(box.getRootNode());
    box.classList.add('is-open');
    trigger?.setAttribute('aria-expanded', 'true');
    if (menu) {
      clearTimeout(menu._unfloat);
      // Into the top layer first: floatMenu measures the sheet, and it can
      // only be measured once it is rendered somewhere.
      raiseMenu(menu);
      floatMenu(trigger, menu);
    }
    openSeg = { box, menu, trigger };
    armSegDismiss();
  };
  const toggleSegBox = (box) => {
    if (box?.classList.contains('is-open')) collapseSegBox(box);
    else openSegBox(box);
  };
  const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Typing with thumbs: a touchscreen at a phone's width (the width every
   *  phone layout here folds at). There Return is a new line and the send
   *  button sends, as in Messages and every chat app on a phone: a soft
   *  keyboard has no Shift-Return within reach, and a message sent half
   *  written by the key beside the space bar cannot be taken back. A
   *  hardware keyboard on a tablet is wider than this and keeps Return. */
  const THUMBS = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse) and (max-width: 719px)') : { matches: false };
  /** Whether a soft keyboard is up. runtime/phone.js says so on most phones,
   *  but it measures the keys as the part of the window under the visible
   *  strip, and iOS, sliding that strip all the way down to a composer at
   *  the foot of the window, leaves nothing under it: the keys are up and
   *  read as none. So a strip shorter than the window while a field has the
   *  caret counts too, at a zoom of 1 (a pinch shrinks the strip with no
   *  keys anywhere). */
  const keysUp = () => {
    if (window.marblePhone?.keyboard) return true;
    const vv = window.visualViewport;
    if (!vv || !matchMedia('(pointer: coarse)').matches || Math.abs((vv.scale ?? 1) - 1) > 0.01) return false;
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    const typing = Boolean(el && (el.isContentEditable || el.tagName === 'TEXTAREA'
      || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(el.type))));
    return typing && window.innerHeight - vv.height >= 80;
  };
  /** Calls fn(up) whenever the keyboard comes up or goes. Returns the off. */
  const watchKeys = (fn) => {
    let last = null;
    const check = () => {
      const up = keysUp();
      if (up !== last) fn((last = up));
    };
    // Now, and again a frame later: whichever of this and the phone layer
    // hears a resize first, the second look has both.
    const twice = () => {
      check();
      requestAnimationFrame(check);
    };
    const soon = () => requestAnimationFrame(check);
    const late = () => setTimeout(check, 60);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', twice);
    vv?.addEventListener('scroll', twice);
    addEventListener('resize', twice);
    document.addEventListener('focusin', soon, true);
    document.addEventListener('focusout', late, true);
    const offPhone = window.marblePhone?.onKeyboard?.(check);
    check();
    return () => {
      vv?.removeEventListener('resize', twice);
      vv?.removeEventListener('scroll', twice);
      removeEventListener('resize', twice);
      document.removeEventListener('focusin', soon, true);
      document.removeEventListener('focusout', late, true);
      offPhone?.();
    };
  };
  const ensureThumb = (track) => {
    let thumb = track.querySelector(':scope > .seg-thumb');
    if (!thumb) {
      thumb = document.createElement('div');
      thumb.className = 'seg-thumb';
      thumb.setAttribute('aria-hidden', 'true');
      track.prepend(thumb);
    }
    return thumb;
  };
  const slideThumb = (track, { animate = true } = {}) => {
    if (!track || track.hidden || track.classList.contains('is-drop')) {
      const hidden = track?.querySelector?.(':scope > .seg-thumb');
      if (hidden) hidden.style.opacity = '0';
      return;
    }
    const thumb = ensureThumb(track);
    const checked = track.classList.contains('presets')
      ? track.querySelector(':scope > .preset input:checked + span')
      : track.querySelector('input:checked + span');
    if (!checked) {
      thumb.style.opacity = '0';
      return;
    }
    const trackBox = track.getBoundingClientRect();
    const box = checked.getBoundingClientRect();
    if (!trackBox.width || !box.width) {
      thumb.style.opacity = '0';
      return;
    }
    const to = {
      x: box.left - trackBox.left,
      y: box.top - trackBox.top,
      w: box.width,
      h: box.height,
    };
    const apply = (at) => {
      track._thumbAt = at;
      thumb.style.opacity = '1';
      thumb.style.width = `${at.w}px`;
      thumb.style.height = `${at.h}px`;
      thumb.style.transform = `translate(${at.x}px, ${at.y}px)`;
    };
    if (track._thumbStop) {
      for (const stop of track._thumbStop) stop();
      track._thumbStop = null;
    }
    const from = track._thumbAt;
    const skip = !animate || !from || reduceMotion()
      || (Math.abs(from.x - to.x) < 0.5 && Math.abs(from.y - to.y) < 0.5 && Math.abs(from.w - to.w) < 0.5 && Math.abs(from.h - to.h) < 0.5);
    if (skip) {
      apply(to);
      return;
    }
    const now = { ...from };
    const stops = [];
    let pending = 4;
    const tick = () => apply({ ...now });
    for (const key of ['x', 'y', 'w', 'h']) {
      stops.push(spring({
        from: from[key],
        to: to[key],
        velocity: track._thumbVel?.[key] ?? 0,
        response: 0.34,
        onFrame: (value, velocity) => {
          now[key] = value;
          track._thumbVel = { ...(track._thumbVel ?? {}), [key]: velocity };
          tick();
        },
        onDone: () => {
          now[key] = to[key];
          pending -= 1;
          if (pending <= 0) {
            apply(to);
            track._thumbStop = null;
          }
        },
      }));
    }
    track._thumbStop = stops;
  };
  const armSeg = (track) => {
    if (!track || track.dataset.armed) return;
    track.dataset.armed = '1';
    track.addEventListener('pointerdown', (event) => {
      const input = event.target.closest?.('label')?.querySelector('input[type="radio"]');
      if (!input || input.disabled) return;
      if (!input.checked) {
        input.checked = true;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      slideThumb(track, { animate: true });
    });
  };
  const fillRadios = (box, name, items, { empty = 'Default', value = '', disabled = new Set() } = {}) => {
    const list = [];
    if (empty != null) list.push({ id: '', label: empty });
    for (const item of items ?? []) {
      list.push(item && typeof item === 'object' ? { id: item.id, label: item.label ?? item.id, tag: item.tag ?? '', hint: item.hint ?? '' } : { id: item, label: String(item) });
    }
    if (value && !list.some((item) => item.id === value)) list.push({ id: value, label: value });
    box.classList.remove('is-drop', 'is-open');
    box.replaceChildren();
    box._thumbAt = null;
    box._thumbVel = null;
    const thumb = ensureThumb(box);
    thumb.style.opacity = '0';
    const current = document.createElement('button');
    current.type = 'button';
    current.className = 'seg-current';
    current.setAttribute('aria-haspopup', 'listbox');
    current.setAttribute('aria-expanded', 'false');
    current.hidden = true;
    const menu = asPopover(document.createElement('div'));
    menu.className = 'seg-menu';
    menu.setAttribute('role', 'listbox');
    let selected = list.some((item) => item.id === (value ?? '')) ? (value ?? '') : list[0]?.id ?? '';
    for (const item of list) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = item.id;
      input.checked = item.id === selected;
      input.disabled = disabled.has(item.id);
      const text = document.createElement('span');
      text.textContent = item.label;
      if (item.tag) {
        const tag = document.createElement('span');
        tag.className = 'seg-tag';
        tag.textContent = item.tag;
        text.append(tag);
      }
      if (item.hint) label.title = item.hint;
      label.append(input, text);
      menu.append(label);
    }
    box.append(current, menu);
    current.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleSegBox(box);
    });
    armSeg(box);
    syncSegCurrent(box);
    requestAnimationFrame(() => slideThumb(box, { animate: false }));
  };
  /** When even every segment folded into a dropdown does not fit beside the
   *  bar's buttons, the setup takes its own line. Set here, cleared by
   *  fitSetup before each pass, so a wider box gets its one row back. */
  const wrapBarFor = (node) => {
    const bar = node.closest('.bar');
    if (!bar || bar.dataset.wrap) return false;
    bar.dataset.wrap = '1';
    return true;
  };
  /** The last thing to give. Saved setups and the Custom toggle ride together
   *  so that a squeeze folds the track rather than stranding one word on a row
   *  of its own — but in a pane narrow enough that the track cannot hold even
   *  the chosen setup's name beside Custom, the name is worth more than the
   *  line, and Custom steps below. Cleared by fitSetup before each pass. */
  const wrapRowFor = (node) => {
    const row = node.closest('.setup-row');
    if (!row || row.dataset.wrap) return false;
    row.dataset.wrap = '1';
    return true;
  };
  const fitPicker = (picker) => {
    if (!picker || picker.hidden) return;
    const segs = [...picker.querySelectorAll('.seg-opts')].filter((box) => !box.closest('.seg')?.hidden);
    const overflowed = () => picker.scrollWidth > picker.clientWidth + 1;
    // Measuring unfolds every sheet and folds it back, and a fold left to its
    // transition plays the sheet's exit: the options hang over the composer
    // for a moment each time. Nothing here is a sheet opening or closing, so
    // the closed ones measure without motion.
    for (const box of segs) {
      const menu = box.classList.contains('is-open') ? null : segMenuOf(box);
      if (!menu) continue;
      menu.style.transition = 'none';
      requestAnimationFrame(() => requestAnimationFrame(() => { menu.style.transition = ''; }));
    }
    for (const box of segs) {
      collapseSegBox(box);
      box.classList.remove('is-drop');
    }
    for (const box of [...segs].reverse()) {
      if (!overflowed()) break;
      box.classList.add('is-drop');
      syncSegCurrent(box);
    }
    if (overflowed() && wrapBarFor(picker)) {
      fitPicker(picker);
      return;
    }
    for (const box of segs) {
      syncSegCurrent(box);
      slideThumb(box, { animate: false });
    }
  };
  const MORE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3.2" cy="7" r="1.15" fill="currentColor"/><circle cx="7" cy="7" r="1.15" fill="currentColor"/><circle cx="10.8" cy="7" r="1.15" fill="currentColor"/></svg>';
  const ensurePresetOverflow = (track) => {
    let more = track.querySelector(':scope > .presets-more');
    let menu = track.querySelector(':scope > .presets-menu');
    if (!more) {
      more = document.createElement('button');
      more.type = 'button';
      more.className = 'presets-more';
      more.setAttribute('aria-haspopup', 'listbox');
      more.setAttribute('aria-label', 'More setups');
      more.innerHTML = MORE_ICON;
      more.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleSegBox(track);
      });
      track.append(more);
      armHint(more, 'Hold ⌃⌥ · ← → model, ↑ ↓ effort');
    }
    if (!menu) {
      menu = asPopover(document.createElement('div'));
      menu.className = 'presets-menu';
      menu.setAttribute('role', 'listbox');
      track.append(menu);
    }
    return { more, menu };
  };
  const restorePresetOrder = (track, more, menu) => {
    const chips = [...track.querySelectorAll('.preset'), ...menu.querySelectorAll('.preset')]
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
    for (const chip of chips) track.insertBefore(chip, more);
  };
  /** The one word the packed control wears. The checked setup names itself;
   *  nothing checked means the setup is not one of the saved ones — a model
   *  tuned off its resting effort, or one chosen in the custom row — and the
   *  word then has to be the model actually set. It used to fall back to the
   *  first chip in the menu, which told everybody they were on Sonnet High
   *  whatever they had picked. `data-custom` is written by markCustomSetup
   *  just before this runs. */
  const nameCurrentPreset = (track, more, menu) => {
    const span = menu.querySelector('input:checked + span');
    if (span) {
      more.replaceChildren(span.cloneNode(true));
      more.classList.add('is-current');
      more.setAttribute('aria-label', `Setup: ${span.textContent.trim()}`);
      return;
    }
    const label = track.dataset.custom || '';
    if (!label) return;
    // The same node a chip wears — a span holding the brand mark and the name
    // — so a setup nobody saved reads at exactly the weight and size of one
    // that is. BRAND is this file's own constant; the name is text.
    const wrap = h('span');
    wrap.innerHTML = BRAND[track.dataset.customBrand] ?? '';
    wrap.append(document.createTextNode(label));
    more.replaceChildren(wrap);
    more.classList.add('is-current');
    more.setAttribute('aria-label', `Setup: ${label}`);
  };
  const fitPresets = (track) => {
    if (!track || track.hidden) return;
    const { more, menu } = ensurePresetOverflow(track);
    restorePresetOrder(track, more, menu);
    more.hidden = true;
    more.classList.remove('is-current');
    more.innerHTML = MORE_ICON;
    more.setAttribute('aria-label', 'More setups');
    // Through the close rather than by dropping the class: a repaint with the
    // sheet open has to take it out of the top layer too, or it lingers up
    // there invisible and the next open thinks it is already raised.
    collapseSegBox(track);
    more.setAttribute('aria-expanded', 'false');
    track.classList.remove('is-packed');
    const overflowed = () => track.scrollWidth > track.clientWidth + 1;
    // A row of setups laid out as capsules is a row of decisions competing
    // with the one that matters, which is the prompt. The setup you are on is
    // a word; the rest are a menu away. It also ends the packing problem for
    // good — one word cannot overflow, at any pane width.
    const all = [...track.querySelectorAll(':scope > .preset')];
    if (all.length) {
      more.hidden = false;
      track.classList.add('is-packed');
      for (const chip of all) menu.append(chip);
      nameCurrentPreset(track, more, menu);
      slideThumb(track, { animate: false });
      return;
    }
    if (!overflowed()) {
      slideThumb(track, { animate: false });
      return;
    }
    more.hidden = false;
    track.classList.add('is-packed');
    const chips = [...track.querySelectorAll(':scope > .preset')];
    const pack = (chip) => menu.append(chip);
    const visible = (chip) => chip.parentElement === track;
    const skipSelected = (chip) => chip.querySelector('input')?.checked;
    for (const chip of [...chips].reverse()) {
      if (!overflowed()) break;
      if (visible(chip) && !skipSelected(chip)) pack(chip);
    }
    for (const chip of chips) {
      if (!overflowed()) break;
      if (visible(chip) && !skipSelected(chip)) pack(chip);
    }
    if (overflowed()) {
      for (const chip of chips) {
        if (visible(chip)) pack(chip);
      }
    }
    if (overflowed() && wrapBarFor(track)) {
      fitPresets(track);
      return;
    }
    if (!track.querySelector(':scope > .preset input:checked') && menu.querySelector('input:checked')) {
      // Even the chosen setup had to go into the menu: the row is too short
      // for a capsule at all. On its own line it may keep the name in view.
      if (wrapBarFor(track)) {
        fitPresets(track);
        return;
      }
      // Still nothing but a nub. Custom is the only thing left to move.
      if (wrapRowFor(track)) {
        fitPresets(track);
        return;
      }
      nameCurrentPreset(track, more, menu);
    }
    slideThumb(track, { animate: false });
  };
  const PICKER_PROVIDER_ORDER = ['claude-subscription', 'claude-credit', 'codex', 'cursor', 'claude-api'];
  // Starter credit (docs/ACCOUNTS.md). Connect your Claude is the sheet that
  // signs a drive in to its person's own Claude plan; whatever draws it
  // listens for this event and calls preventDefault. Answers whether it did.
  const connectClaude = () => !document.dispatchEvent(new CustomEvent('marble:connect-claude', { cancelable: true }));
  const dollars = (n) => {
    const v = Math.max(0, Number(n) || 0);
    return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
  };
  /** "On Dora's starter credit", or without a name when the drive has none. */
  const creditWhose = (credit) => (credit?.by ? `On ${credit.by}\u2019s starter credit` : 'On starter credit');
  const creditUsed = (credit) => (credit?.known ? `${dollars(credit.spent)} of ${dollars(credit.cap)} used` : 'How much is used can\u2019t be read right now.');
  // Said once on this drive, the first time less than a dollar is left.
  const CREDIT_LOW_SAID = 'marble-credit-low-said';
  // At zero the sheet opens by itself, once a page: the note stays for later.
  let creditSheetOpened = false;
  const sortProviders = (list) => {
    const rank = (id) => {
      const index = PICKER_PROVIDER_ORDER.indexOf(id);
      return index < 0 ? PICKER_PROVIDER_ORDER.length + 1 : index;
    };
    return [...(list ?? [])].sort((a, b) => rank(a.id) - rank(b.id) || String(a.id).localeCompare(String(b.id)));
  };
  const pickCursorPickerModels = (models) => {
    const grouped = models ?? [];
    const auto = grouped.find((item) => item.id === 'auto');
    const groks = grouped.filter((item) => /grok/i.test(item.id) || /grok/i.test(item.label ?? ''));
    const version = (id) => {
      const hit = String(id).match(/grok[^\d]*(\d+(?:\.\d+)?)/i);
      return hit ? Number(hit[1]) : 0;
    };
    const best = [...groks].sort((a, b) => version(b.id) - version(a.id))[0];
    return [auto, best].filter(Boolean);
  };
  const BRAND = {
    // Claude's own mark, not Anthropic's wordmark A: these name a model you
    // are about to talk to, not the company that made it.
    anthropic: '<svg class="brand" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.6c.5 0 .9.4.9.9v6.06l4.29-4.28a.9.9 0 0 1 1.27 1.27l-4.28 4.29h6.06a.9.9 0 0 1 0 1.8h-6.06l4.28 4.29a.9.9 0 1 1-1.27 1.27l-4.29-4.28v6.06a.9.9 0 0 1-1.8 0v-6.06l-4.29 4.28a.9.9 0 0 1-1.27-1.27l4.28-4.29H3.76a.9.9 0 0 1 0-1.8h6.06L5.54 5.55a.9.9 0 0 1 1.27-1.27l4.29 4.28V2.5c0-.5.4-.9.9-.9z"/></svg>',
    cursor: '<svg class="brand" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.2 2.4 20.6 12 11.4 13.7 9.5 21.6z"/></svg>',
    // Codex's own mark, a prompt in a cloud: like Claude's, it names the agent
    // you are about to talk to rather than the company behind it.
    codex: '<svg class="brand" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M8.086.457a6.105 6.105 0 0 1 3.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 0 0 .107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198a5.62 5.62 0 0 1 .421 2.126 5.655 5.655 0 0 1-.18 1.631.167.167 0 0 0 .04.155 5.982 5.982 0 0 1 1.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 0 1-2.934 1.851.162.162 0 0 0-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 0 0-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 0 1-2.595-.622 6.058 6.058 0 0 1-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 0 1-.495-1.283 6.11 6.11 0 0 1-.017-3.064.166.166 0 0 0 .008-.074.115.115 0 0 0-.037-.064 5.958 5.958 0 0 1-1.38-2.202 5.196 5.196 0 0 1-.333-1.589 6.915 6.915 0 0 1 .188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 0 0 .087-.087A6.016 6.016 0 0 1 5.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 0 0-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 0 0 1.46.864l1.94-3.272a.849.849 0 0 0 .007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 0 0 0 1.695h4.848a.849.849 0 0 0 0-1.696h-4.848z"/></svg>',
  };
  const PRESETS = [
    // Weakest first, which is the menu and the scrubber: a slider is pushed
    // right to turn something up, so Fable sits at the right-hand end.
    // Opus Extra High is not a setup of its own any more: the scrubber tunes
    // effort on its own axis, so it is Opus with one press of ↑.
    // Grok 4.7 rests on High. High Fast is the same model with fast on, and
    // that stays a step on the effort slider rather than the saved setup.
    { id: 'sonnet-high', provider: 'claude-subscription', model: 'sonnet', effort: 'high', name: 'Sonnet High', brand: 'anthropic' },
    { id: 'grok-high', provider: 'cursor', model: 'grok-4.7', effort: 'high', name: 'Grok 4.7 High', brand: 'cursor' },
    // Codex's setup is the first model its catalog lists, which is the one it
    // leads with; the name comes from the catalog too, so it moves with it.
    { id: 'codex-high', provider: 'codex', model: '', effort: 'high', name: 'Codex High', brand: 'codex' },
    // Only where the host's catalog has it: an older host would be asked for a
    // model it cannot name.
    { id: 'opus-5-5-high', provider: 'claude-subscription', model: 'opus-5-5', effort: 'high', name: 'Opus 5.5 High', brand: 'anthropic', listed: true },
    { id: 'opus-high', provider: 'claude-subscription', model: 'opus', effort: 'high', name: 'Opus 5.6 High', brand: 'anthropic' },
    { id: 'fable-high', provider: 'claude-subscription', model: 'fable', effort: 'high', name: 'Fable 5.2 High', brand: 'anthropic' },
  ];
  const EFFORT_WORD = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max', ultra: 'Ultra' };
  /** Every effort word stacked in one grid cell, only the current one lit.
   *  Two things fall out of that. The cell is always as wide as the longest
   *  word, so "Low" and "Extra High" take the same room and the model name
   *  beside them never shifts — which is what it did when this was one span
   *  being rewritten. And both words are on screen at the switch, so the old
   *  one can leave while the new one arrives instead of blinking. */
  const effortStack = (efforts, className = 'scrub-effort') => {
    const stack = h('span', className);
    for (const id of efforts ?? []) {
      const word = h('i', `e-${id}`, EFFORT_WORD[id] ?? id);
      word.dataset.effort = id;
      stack.append(word);
    }
    return stack;
  };
  /** Light a stack or a gauge at `effort`. A stack lights exactly one child;
   *  a gauge lights every bar up to it, so `steps` says which those are. */
  const lightEffort = (el, effort, steps = null) => {
    if (!el) return;
    el.dataset.at = effort ?? '';
    const upto = steps ? steps.indexOf(effort) : -1;
    [...el.children].forEach((child, index) => {
      child.classList.toggle('is-on', steps ? index <= upto : child.dataset.effort === effort);
    });
  };
  /** Five bars, lit to the effort. `--i` staggers them so the gauge fills
   *  along its length rather than all at once. */
  const effortGauge = (efforts) => {
    const gauge = h('span', 'scrub-gauge');
    (efforts ?? []).forEach((id, index) => {
      const bar = h('i', `e-${id}`);
      bar.dataset.effort = id;
      bar.style.setProperty('--i', String(index));
      bar.style.height = `${3 + index * 1.6}px`;
      gauge.append(bar);
    });
    return gauge;
  };
  /** A preset's name with its effort taken off the end, so a scrubber stop can
   *  set the model over the effort on two tight lines. "Opus Extra High" is
   *  "Opus" over "Extra High"; a name that does not end in its own effort is
   *  left whole. */
  const presetHead = (preset) => {
    const word = EFFORT_WORD[preset?.effort] ?? '';
    const name = String(preset?.name ?? '');
    return word && name.endsWith(` ${word}`) ? name.slice(0, -(word.length + 1)) : name;
  };
  /** The same trim done to a catalog label. Cursor spells effort into the
   *  model's own name ("Grok 4.7 High Fast"); effort is the other axis here
   *  and says itself, so the model keeps only what names the model. */
  const modelHead = (label) => String(label ?? '')
    .replace(/\s+(Extra High|High|Medium|Low)(\s+Fast)?$/i, '')
    .replace(/\s+Fast$/i, '')
    .trim();
  const nextMode = (modes, current) => {
    const ids = (modes ?? []).map((item) => item.id);
    if (!ids.length) return current ?? '';
    const index = ids.indexOf(current);
    return ids[(index < 0 ? 0 : index + 1) % ids.length];
  };
  const splitCursorModel = (id) => {
    if (!id) return { family: '', effort: '' };
    let rest = String(id);
    let fast = false;
    if (rest.endsWith('-fast')) {
      fast = true;
      rest = rest.slice(0, -5);
    }
    for (const key of ['xhigh', 'high', 'medium', 'low']) {
      const suffix = `-${key}`;
      if (rest.endsWith(suffix)) return { family: rest.slice(0, -suffix.length), effort: fast ? `${key}-fast` : key };
    }
    if (fast) return { family: rest, effort: 'fast' };
    return { family: rest, effort: '' };
  };

  const TAG_COUNT = 6;

  const hueIndex = (key) => {
    let hash = 2166136261;
    for (const ch of String(key ?? '')) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return Math.abs(hash) % TAG_COUNT;
  };

  const providerHue = (id) => {
    if (String(id).startsWith('claude')) return 1;
    if (id === 'cursor') return 0;
    if (id === 'codex') return 3;
    return hueIndex(id);
  };

  const KNOWN_PROVIDERS = {
    'claude-subscription': 'Claude',
    'claude-api': 'Claude',
    'cursor': 'Cursor',
    'codex': 'Codex',
  };

  const KNOWN_MODELS = [
    ['sonnet', 'Sonnet 5'],
    ['opus-5-5', 'Opus 5.5'],
    ['opus', 'Opus 5.6'],
    ['haiku', 'Haiku 4.5'],
    ['fable', 'Fable 5.2'],
  ];

  const providerLabel = (summary, labels) => {
    const id = summary?.provider;
    if (!id) return '';
    const listed = labels instanceof Map ? labels.get(id)?.label : '';
    const name = listed || KNOWN_PROVIDERS[id] || id;
    // One Claude either way; a conversation paid for by an API key says so.
    return id === 'claude-api' ? `${name} · API` : name;
  };

  const modelLabel = (summary, labels) => {
    const id = summary?.model;
    if (!id) return '';
    const models = labels instanceof Map ? labels.get(summary.provider)?.models : null;
    const named = models?.find((item) => item.id === id)?.label;
    if (named) return modelHead(named) || named;
    const lower = String(id).toLowerCase();
    const grok = lower.match(/grok[^\d]*(\d+(?:\.\d+)?)/);
    if (grok) return `Grok ${grok[1]}`;
    // Written the way Codex's catalog writes them: gpt-6-astra is GPT-6-Astra.
    if (lower.startsWith('gpt-')) return `GPT-${String(id).slice(4).split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('-')}`;
    for (const [key, name] of KNOWN_MODELS) {
      if (lower === key || lower.includes(key)) return name;
    }
    return String(id);
  };

  // Which Claude login a chat runs on next, as the host picks it
  // (server/agent/claude-accounts.js): the chat's own pick, else the deepest
  // folder that holds the page (a paused login gives its folders up), else
  // Personal. A login that ran out stands aside for its fallback. Null with
  // only one login.
  const accountFor = (accounts, { choice = null, target = '' } = {}) => {
    if (!Array.isArray(accounts) || accounts.length < 2) return null;
    // Out: held out by the host after a turn hit its limit, or its meter full.
    const isOut = (item) => Boolean(item?.outUntil && item.outUntil > Date.now())
      || Boolean(item?.meter && usageAvailable(item.meter) && Number(item.meter.used) >= 100);
    // A fallback that is out too hands on to its own, never round to one passed.
    const standIn = (item, how) => {
      if (!isOut(item)) return { ...item, how };
      const seen = new Set([item.id]);
      let at = item;
      while (at?.fallback && !seen.has(at.fallback)) {
        seen.add(at.fallback);
        const next = accounts.find((other) => other.id === at.fallback && other.present !== false);
        if (!next) break;
        if (!isOut(next)) return { ...next, how: 'fallback', from: item.id };
        at = next;
      }
      return { ...item, how };
    };
    if (choice === 'personal') return standIn(accounts[0], 'chosen');
    const picked = choice ? accounts.find((item) => item.id === choice && item.present !== false) : null;
    if (picked) return standIn(picked, 'chosen');
    const doc = String(target ?? '').replace(/^\/+/, '');
    let best = null;
    let depth = -1;
    for (const item of accounts) {
      if (item.present === false || item.paused) continue;
      for (const folder of item.folders ?? []) {
        if (doc.startsWith(`${folder}/`) && folder.length > depth) {
          best = item;
          depth = folder.length;
        }
      }
    }
    return standIn(best ?? accounts[0], best ? 'folder' : 'default');
  };

  // What a person reads about a login: who it is signed in as, and on what.
  const PLAN_WORD = { max: 'Max', pro: 'Pro', team: 'Team', enterprise: 'Enterprise', free: 'Free' };
  const accountWho = (account) => {
    if (!account) return '';
    if (account.kind === 'key') return account.signedIn === false ? 'Its API key file has no key in it' : 'Pays with an API key, billed by the token';
    if (account.signedIn === false) return 'Not signed in on this computer';
    if (account.signedIn == null) return '';
    const plan = PLAN_WORD[account.plan] ?? account.plan ?? '';
    return [account.email, plan && `${plan} plan`].filter(Boolean).join(' · ');
  };

  const conversationTags = (summary, labels, projects = null) => {
    const tags = [];
    // The drive is the default and goes unsaid; any other project is named.
    if (summary?.project && summary.project !== 'drive') {
      tags.push({ kind: 'project', label: projects?.get?.(summary.project)?.name ?? summary.project, hue: 200 });
    }
    const agent = providerLabel(summary, labels);
    if (agent) {
      tags.push({ kind: 'agent', label: agent, hue: providerHue(summary.provider) });
    }
    const model = modelLabel(summary, labels);
    const effort = summary?.effort ? String(summary.effort) : '';
    const bits = [model];
    if (effort && !String(model).toLowerCase().includes(effort.toLowerCase())) bits.push(effort);
    const catalog = bits.filter(Boolean).join(' • ');
    if (catalog) tags.push({ kind: 'model', label: catalog, hue: providerHue(summary.provider) });
    return tags;
  };

  /** A transcript event belongs to a conversation if it has no turn (meta /
   *  handoff on this stream) or its turn id is this conversation's. Turn ids
   *  are `${conversationId}-t${n}`. The hyphen is required so a neighbouring
   *  id cannot prefix-match. */
  function eventBelongsToConversation(event, conversationId) {
    if (!conversationId) return false;
    if (!event?.turn) return true;
    const turn = String(event.turn);
    return turn === conversationId || turn.startsWith(`${conversationId}-`);
  }

  const TAG_CSS = `
    .tag, .chip {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 11.5px; line-height: 1.35; font-weight: 500;
      padding: 2px 8px; border-radius: 999px; max-width: 100%;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .tag[data-hue="0"], .chip[data-hue="0"] { background: #e4edf4; color: #3d5a70; }
    .tag[data-hue="1"], .chip[data-hue="1"] { background: #f0e6dc; color: #6b4f3a; }
    .tag[data-hue="2"], .chip[data-hue="2"] { background: #e4efe8; color: #3d5c4a; }
    .tag[data-hue="3"], .chip[data-hue="3"] { background: #f3ead8; color: #6d5630; }
    .tag[data-hue="4"], .chip[data-hue="4"] { background: #eee4ee; color: #5c4560; }
    .tag[data-hue="5"], .chip[data-hue="5"] { background: #e6e8ea; color: #454c52; }
    @media (prefers-color-scheme: dark) {
      .tag[data-hue="0"], .chip[data-hue="0"] { background: #243038; color: #9dc0dc; }
      .tag[data-hue="1"], .chip[data-hue="1"] { background: #322820; color: #e0c4a8; }
      .tag[data-hue="2"], .chip[data-hue="2"] { background: #1f2c26; color: #a8c9b6; }
      .tag[data-hue="3"], .chip[data-hue="3"] { background: #322c1e; color: #d9c08a; }
      .tag[data-hue="4"], .chip[data-hue="4"] { background: #2c2430; color: #c8b0c8; }
      .tag[data-hue="5"], .chip[data-hue="5"] { background: #26282a; color: #b4b8bc; }
    }
  `;

  /** Five words for what a conversation is doing, shared by every view. The
   *  dot is the only thing that reads them; its colours are the same tokens
   *  the status buckets already use. */
  const stateOf = (summary) => {
    if (summary?.asking) return 'waiting';
    if (summary?.running || summary?.queued || summary?.status === 'running') return 'working';
    if (summary?.needsReview) {
      return summary.lastOutcome === 'failed' || summary.lastOutcome === 'watchdog' ? 'failed' : 'unseen';
    }
    return 'idle';
  };

  const STATE_CSS = `
    .dot {
      flex: none; width: 8px; height: 8px; border-radius: 999px;
      background: var(--faint); box-sizing: border-box;
    }
    [data-state="idle"] .dot { background: transparent; border: 1.5px solid var(--faint); }
    [data-state="unseen"] .dot { background: var(--ink); }
    [data-state="failed"] .dot { background: var(--danger); }
    [data-state="working"] .dot { background: var(--accent-ink); animation: dot-breathe 1.6s ease-in-out infinite; }
    /* A ring, not a dot: needs you has to read apart from working by shape,
       not only by colour. Heavier than idle's hairline, and it pulses. */
    [data-state="waiting"] .dot { background: transparent; border: 2px solid var(--caution); animation: dot-ring 1.8s ease-out infinite; }
    @keyframes dot-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
    @keyframes dot-ring {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--caution) 55%, transparent); }
      70%, 100% { box-shadow: 0 0 0 7px transparent; }
    }
    @media (prefers-reduced-motion: reduce) {
      [data-state="working"] .dot, [data-state="waiting"] .dot { animation: none; }
    }
  `;

  const USAGE_CSS = `
    .usage {
      display: flex; align-items: center; gap: .7rem; min-width: 0;
      user-select: none;
    }
    .meter {
      display: flex; align-items: center; gap: .4rem; min-width: 0; cursor: pointer;
    }
    .meter-label {
      font-size: 12.5px; font-weight: 500; color: var(--muted); letter-spacing: -.01em;
    }
    .meter-bar {
      display: block; width: 5.5rem; height: 8px; flex: none;
      border-radius: 999px; background: var(--paper-3);
      box-shadow: inset 0 0 0 1px var(--line); overflow: hidden;
    }
    .meter-bar i {
      display: block; height: 100%; width: 0;
      background: var(--accent-ink); border-radius: inherit;
      transition: width 200ms var(--settle, ease), background 200ms var(--settle, ease);
    }
    .meter[data-tone="blue"] .meter-bar i { background: var(--accent-ink); }
    .meter[data-tone="yellow"] .meter-bar i { background: #c4a02a; }
    .meter[data-tone="orange"] .meter-bar i { background: #c46a28; }
    .meter[data-tone="red"] .meter-bar i { background: var(--danger); }
    .meter[data-tone="unavailable"] .meter-label,
    .meter[data-tone="unavailable"] .meter-pct { color: var(--faint); }
    .meter[data-tone="unavailable"] .meter-bar { background: var(--paper-2); }
    .meter[data-tone="unavailable"] .meter-bar i { width: 0 !important; background: var(--faint); }
    .meter-pct {
      font-size: 12.5px; font-weight: 500; font-variant-numeric: tabular-nums;
      color: var(--ink); min-width: 2.35em;
    }
    @media (prefers-color-scheme: dark) {
      .meter[data-tone="yellow"] .meter-bar i { background: #e0c056; }
      .meter[data-tone="orange"] .meter-bar i { background: #e08a4a; }
    }
    /* Held, not live: the number is real but nobody could refresh it. */
    .meter[data-stale] .meter-pct { opacity: .65; }
    .meter[data-stale] .meter-bar i { opacity: .55; }
    @media (prefers-reduced-motion: reduce) {
      .meter-bar i { transition: none; }
    }
  `;

  const usageAvailable = (meter) => {
    if (!meter || meter.available === false) return false;
    if (meter.used == null || meter.used === '') return false;
    return Number.isFinite(Number(meter.used));
  };

  const usageTone = (used) => {
    const n = Math.max(0, Math.min(100, Number(used) || 0));
    if (n >= 90) return 'red';
    if (n >= 75) return 'orange';
    if (n >= 50) return 'yellow';
    return 'blue';
  };

  const parseReset = (value) => {
    if (value == null || value === '') return null;
    const raw = String(value).trim();
    if (/^\d+$/.test(raw)) {
      const n = Number(raw);
      if (!Number.isFinite(n)) return null;
      return new Date(n > 1e11 ? n : n * 1000);
    }
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const formatReset = (value, now = new Date()) => {
    const date = parseReset(value);
    if (!date) return '';
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const start = (item) => new Date(item.getFullYear(), item.getMonth(), item.getDate()).getTime();
    const diff = start(date) - start(now);
    const day = 86_400_000;
    if (diff === 0) return `Resets today, ${time}`;
    if (diff === day) return `Resets tomorrow, ${time}`;
    const when = date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return `Resets ${when}, ${time}`;
  };

  // A remembered reading is still a reading; it just needs a date on it. The
  // host serves the last good numbers when the usage API refuses to answer,
  // so the bar keeps its shape and the tooltip says how old it is.
  const formatAsOf = (value, now = new Date()) => {
    const date = parseReset(value);
    if (!date) return 'Last known';
    const mins = Math.round((now - date) / 60_000);
    if (mins < 2) return 'As of just now';
    if (mins < 60) return `As of ${mins} min ago`;
    const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return mins < 60 * 20 ? `As of ${time}` : `As of ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
  };

  const TIP_CSS = `
    #marble-usage-tip {
      position: fixed; z-index: 2147483646; padding: 6px 10px;
      font: 12.5px/1.35 "Google Sans", Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--ink, #111); background: var(--card, #fff);
      border: 1px solid var(--line, #ddd9cf); border-radius: 8px;
      box-shadow: 0 4px 10px rgba(74,66,52,.10), 0 14px 28px rgba(74,66,52,.12);
      pointer-events: none; max-width: 16rem; white-space: nowrap;
    }
    #marble-usage-tip[hidden] { display: none; }
  `;

  const ensureTip = () => {
    let tip = document.getElementById('marble-usage-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'marble-usage-tip';
      tip.setAttribute('data-marble-transient', '');
      tip.setAttribute('role', 'tooltip');
      tip.hidden = true;
      document.body.append(tip);
    }
    if (!document.getElementById('marble-usage-tip-css')) {
      const style = document.createElement('style');
      style.id = 'marble-usage-tip-css';
      style.setAttribute('data-marble-transient', '');
      style.textContent = TIP_CSS;
      document.head.append(style);
    }
    return tip;
  };

  const placeTip = (meter) => {
    const text = meter?.dataset?.resetText;
    const tip = ensureTip();
    if (!text) {
      tip.hidden = true;
      return;
    }
    tip.textContent = text;
    tip.hidden = false;
    const box = meter.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    let left = box.left + box.width / 2 - size.width / 2;
    left = Math.max(8, Math.min(left, innerWidth - size.width - 8));
    let top = box.top - size.height - 8;
    if (top < 8) top = box.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };

  const hideTip = () => {
    const tip = document.getElementById('marble-usage-tip');
    if (tip) tip.hidden = true;
  };

  const tipped = new WeakSet();
  const bindMeterTips = (host) => {
    if (!host || tipped.has(host)) return;
    tipped.add(host);
    host.addEventListener('pointerover', (event) => {
      const meter = event.target.closest?.('.meter');
      if (meter && host.contains(meter)) placeTip(meter);
    });
    host.addEventListener('pointerleave', hideTip);
    // A meter is a summary; the Usage tab is where the rest of it lives.
    host.addEventListener('click', (event) => {
      if (event.target.closest?.('.meter')) window.marble?.agent?.openSettings?.('usage');
    });
  };

  // The strip is two sliders and always two: Claude's own window and Fable's
  // beside it. They are the pair you spend, so they are the pair that belongs
  // in the chrome — every other provider keeps its meters in Settings › Usage
  // and in the phone's Fleet sheet. Drawing both even when the host cannot
  // read one is the point: a slider that disappears takes the row's shape with
  // it, and "no Claude bar" reads as "no usage" rather than "not known".
  // Fable's id is 'fable', not 'claude-*': the composer finds the Claude meter
  // by that prefix. The popup reads the window off the Claude meter.
  const claudeMeterOf = (meters) => (meters ?? [])
    .find((meter) => meter?.id === 'claude-subscription' || String(meter?.id ?? '').startsWith('claude'));

  const compactMeters = (meters) => {
    const claude = claudeMeterOf(meters)
      ?? { id: 'claude-subscription', label: 'Claude', available: false, detail: 'Unavailable' };
    const fable = usageAvailable(claude) ? (claude.windows ?? []).find((item) => item.id === 'fable') : null;
    // Fable rides on the Claude reading, so it is exactly as stale as that one.
    return [claude, fable ? {
      id: 'fable', label: fable.label || 'Fable', available: true, used: fable.used, left: fable.left, window: 'week', resetsAt: fable.resetsAt,
      ...(claude.stale ? { stale: true, at: claude.at ?? null } : {}),
    } : { id: 'fable', label: 'Fable', available: false, detail: claude.detail || 'Unavailable' }];
  };

  const fillMeters = (host, meters) => {
    if (!host) return;
    host.replaceChildren();
    for (const meter of compactMeters(meters)) {
      const ready = usageAvailable(meter);
      const used = ready ? Math.max(0, Math.min(100, Number(meter.used) || 0)) : 0;
      const el = h('div', 'meter');
      el.dataset.id = meter.id;
      el.dataset.tone = ready ? usageTone(used) : 'unavailable';
      el.setAttribute('role', 'meter');
      el.setAttribute('aria-label', ready ? `${meter.label} ${used}% used` : `${meter.label} unavailable`);
      el.setAttribute('aria-valuemin', '0');
      el.setAttribute('aria-valuemax', '100');
      if (ready) el.setAttribute('aria-valuenow', String(used));
      else el.setAttribute('aria-disabled', 'true');
      if (meter.stale) el.dataset.stale = '1';
      const reset = !ready
        ? (meter.detail || 'Unavailable')
        : (meter.stale
          ? [formatAsOf(meter.at), formatReset(meter.resetsAt)].filter(Boolean).join(' · ')
          : formatReset(meter.resetsAt));
      if (reset) el.dataset.resetText = reset;
      const bar = h('span', 'meter-bar');
      const fill = document.createElement('i');
      fill.style.width = ready ? `${used}%` : '0%';
      bar.append(fill);
      el.append(h('span', 'meter-label', meter.label), bar, h('span', 'meter-pct', ready ? `${used}%` : 'Unavailable'));
      host.append(el);
    }
    bindMeterTips(host);
  };

  const usageRow = (window) => {
    const used = Math.max(0, Math.min(100, Number(window.used) || 0));
    const el = h('div', 'meter');
    el.dataset.id = window.id;
    el.dataset.kind = window.kind === 'share' ? 'share' : 'quota';
    el.dataset.tone = window.kind === 'share' ? 'share' : usageTone(used);
    el.setAttribute('role', 'meter');
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.setAttribute('aria-valuenow', String(used));
    el.setAttribute('aria-label', `${window.label} ${used}% used`);
    const bar = h('span', 'meter-bar');
    const fill = document.createElement('i');
    fill.style.width = `${used}%`;
    bar.append(fill);
    el.append(h('span', 'meter-label', window.label), bar, h('span', 'meter-pct', `${used}%`));
    if (window.kind !== 'share') {
      el.append(h('span', 'reset', formatReset(window.resetsAt) || 'Reset time unknown'));
    }
    return el;
  };

  const fillUsageDetail = (host, meters) => {
    if (!host) return;
    host.replaceChildren();
    if (!meters?.length) {
      host.append(h('p', 'empty', 'No usage to show. Sign in to Claude Code or Cursor on this computer.'));
      return;
    }
    for (const meter of meters) {
      const group = h('section', 'usage-group');
      group.append(h('h3', '', meter.accountLabel ? `${meter.label} \u00b7 ${meter.accountLabel}` : meter.label));
      if (!usageAvailable(meter)) {
        group.append(h('p', 'empty', meter.detail || 'Unavailable'));
        host.append(group);
        continue;
      }
      const windows = meter.windows ?? [];
      const quotas = windows.filter((item) => item.kind !== 'share');
      const shares = windows.filter((item) => item.kind === 'share');
      const rows = quotas.length ? quotas : [{
        id: meter.id, label: meter.window || meter.label, used: meter.used, resetsAt: meter.resetsAt, kind: 'quota',
      }];
      for (const window of rows) group.append(usageRow(window));
      if (shares.length) {
        group.append(h('p', 'subhead', 'This week'));
        for (const window of shares) group.append(usageRow(window));
      }
      host.append(group);
    }
  };

  const watchUsage = (host) => {
    if (!host || host.dataset.usageBound) return () => {};
    host.dataset.usageBound = '1';
    let timer = 0;
    const load = async () => {
      const api = window.marble?.agent;
      if (!api?.usage) return;
      try {
        const { meters } = await api.usage();
        fillMeters(host, meters);
      } catch {
        fillMeters(host, []);
      }
    };
    load();
    // Only while someone is using the tab: a request is activity, and a meter
    // polling from a forgotten tab would keep its sprite awake.
    timer = setInterval(() => {
      if (document.visibilityState === 'hidden' || window.marbleTabRest?.resting) return;
      load();
    }, 120_000);
    const onSaved = () => load();
    addEventListener('marble:agent-settings-saved', onSaved);
    return () => {
      clearInterval(timer);
      removeEventListener('marble:agent-settings-saved', onSaved);
      delete host.dataset.usageBound;
    };
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const seconds = (ms) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);
  // What the progress card says (runtime/agent-words.js, loaded first). The
  // host reads the same words into a chat's one-line status, so its row in
  // every list says what its card says.
  const {
    firstSentence, docName, CHECK_WORDS, BUILD_WORDS, plainStep, askSay, askClosedSay, endSay, stuckWhy, failedLine,
  } = globalThis.marbleAgentWords;

  /** What to send back for an ask. `picks` is a Map question → Set of labels.
   *  For a permission, `note === null` is Allow; any string is Deny with that
   *  reason (or a stock one). */
  // A pick that stands for "the typed answer" until the response is built.
  const OTHER = Symbol('other');

  function askResponse(kind, input, picks = new Map(), note = '') {
    if (kind === 'question') {
      const answers = {};
      for (const q of input?.questions ?? []) {
        const chosen = [...(picks.get(q.question) ?? [])];
        if (chosen.length) answers[q.question] = q.multiSelect ? chosen.join(', ') : chosen[0];
      }
      return { behavior: 'allow', updatedInput: { ...input, answers } };
    }
    return note === null ? { behavior: 'allow' } : { behavior: 'deny', message: note || 'Denied from Marble' };
  }

  // Kept identical to TOOL_ALIASES in runtime/choice-question.js, which is
  // the node-tested copy; this file is a classic script and cannot import it.
  const SHORT_NAMES = new Map([
    ['shell', 'Shell'], ['bash', 'Shell'], ['read_document', 'Read'], ['read', 'Read'],
    ['apply_ops', 'Edit'], ['edit', 'Edit'], ['updatetodos', 'Todos'], ['todowrite', 'Todos'], ['task', 'Task'],
    ['fan_out', 'Change'],
  ]);
  const toolShortName = (name) => {
    if (!name) return 'Tool';
    const alias = SHORT_NAMES.get(String(name).toLowerCase());
    if (alias) return alias;
    const segment = String(name).split(/[/:]/).pop() || '';
    return segment ? segment.charAt(0).toUpperCase() + segment.slice(1) : 'Tool';
  };
  const tail = (p) => String(p ?? '').replace(/\/+$/, '').split('/').pop() || String(p ?? '');
  const trimTo = (s, n = 60) => {
    const one = String(s ?? '').replace(/\s+/g, ' ').trim();
    return one.length > n ? `${one.slice(0, n - 1)}…` : one;
  };
  const hostOf = (url) => { try { return new URL(url).host; } catch { return String(url ?? ''); } };
  const firstString = (input) => Object.values(input ?? {}).find((v) => typeof v === 'string' && v.trim()) ?? '';

  const ACT_GERUND = {
    press: 'Pressing', type: 'Typing in', set: 'Setting', move: 'Moving',
    size: 'Resizing', remove: 'Removing', pick: 'Picking',
  };

  /** One line per call: a verb, and the thing it touched. `source` is what a
   *  folded run lists; `short` is the kind it counts by. */
  function toolLabel(name, input = {}) {
    const where = input.path ? ` ${input.path}` : '';
    const short = toolShortName(name);
    const out = (label, source = '') => ({ label, short, source });
    switch (name) {
      case 'read_document':
        return out(`Read${where}${Array.isArray(input.ids) && input.ids.length ? ` · ${plural(input.ids.length, 'element')}` : ''}`, input.path ?? '');
      case 'apply_ops':
        return out(`Editing${where}${input.note ? ` — ${input.note}` : ''}`, input.path ?? '');
      case 'fan_out': {
        const n = Array.isArray(input.shards)
          ? input.shards.reduce((sum, s) => sum + (Array.isArray(s?.ids) ? s.ids.length : 0), 0)
          : 0;
        return out(`Changing${where} · ${n ? plural(n, 'part') : 'parts'} side by side`, input.path ?? '');
      }
      // Operating, not authoring. The gesture vocabulary is closed, so the
      // verb is a lookup; the control is an id until the act has run, and the
      // app says its own name back in the result (see toolResult).
      case 'act': {
        const doing = ACT_GERUND[input.gesture] ?? 'Acting on';
        return out(`${doing} ${input.id ?? 'a control'}`, input.path ?? '');
      }
      case 'read_affordances':
        return out(`What${where} affords${Array.isArray(input.ids) && input.ids.length ? ` · ${plural(input.ids.length, 'element')}` : ''}`, input.path ?? '');
      case 'list_documents': return out('Listed documents');
      case 'create_document': return out(`Creating${where}`, input.path ?? '');
      case 'read_guide': return out(input.section ? `Read the guide · ${input.section}` : 'Read the guide', input.section ?? '');
      case 'check_document': return out(`Check${where}`, input.path ?? '');
      case 'affordance_script': return out('Affordance script', Array.isArray(input.affords) ? input.affords.join(', ') : '');
      case 'browser_navigate': return out(input.url ? `Open ${input.url}` : 'Open page', hostOf(input.url));
      case 'browser_snapshot': return out('Snapshot page');
      case 'browser_click': return out(input.ref ? `Click ${input.ref}` : 'Click', input.ref ?? '');
      case 'browser_type': return out('Type in page');
      case 'browser_tabs': return out(input.action === 'new' ? 'New tab' : input.action === 'close' ? 'Close tab' : 'Tabs');
      case 'browser_take_screenshot': return out('Screenshot');
      case 'browser_close': return out('Close browser');
      case 'browser_navigate_back': return out('Back');
      case 'WebSearch':
      case 'web_search': {
        const q = input.search_term || input.query || '';
        return out(q ? `Search ${q}` : 'Web search', q);
      }
      case 'Bash':
      case 'Shell':
      case 'shell': {
        const what = trimTo(input.description || input.command || input.cmd || '');
        return out(what ? `Ran ${what}` : 'Ran a command', what);
      }
      case 'Read':
      case 'read_file': { const t = tail(input.file_path ?? input.path); return out(`Read ${t}`, t); }
      case 'Grep': {
        const p = trimTo(input.pattern, 40);
        return out(`Grep ${p}${input.path ? ` in ${tail(input.path)}` : ''}`, p);
      }
      case 'Glob': { const p = trimTo(input.pattern, 40); return out(`Glob ${p}`, p); }
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit': { const t = tail(input.file_path ?? input.notebook_path); return out(`Edited ${t}`, t); }
      case 'Write': { const t = tail(input.file_path); return out(`Wrote ${t}`, t); }
      case 'LS': { const t = tail(input.path); return out(`Listed ${t}`, t); }
      case 'WebFetch': { const hst = hostOf(input.url); return out(`Fetched ${hst}`, hst); }
      case 'Task':
      case 'Agent': { const d = trimTo(input.description || input.prompt || ''); return out(d ? `Agent · ${d}` : 'Agent', d); }
      case 'TodoWrite':
      case 'updateTodos': return out('Updated todos');
      case 'Skill': return out(`Skill /${input.skill ?? input.name ?? ''}`, input.skill ?? '');
      default: {
        const arg = trimTo(firstString(input));
        return out(arg ? `${short} ${arg}` : short, arg);
      }
    }
  }

  // ------------------------------------------------------------ prose questions

  // The parser lives in runtime/choice-question.js so node can test it; this
  // classic script loads it once, the first time a turn finishes.
  let choiceModule = null;
  const loadChoice = () => {
    choiceModule ??= import('/runtime/choice-question.js').then((mod) => {
      Object.assign(window.marbleAgentUI, { parseChoiceQuestion: mod.parseChoiceQuestion });
      return mod;
    }).catch(() => null);
    return choiceModule;
  };

  // ------------------------------------------------------------ visuals

  // The same arrangement for the card a ```marble-visual block becomes. The
  // shell is built the moment the text renders; runtime/chat-visual.js — the
  // sandboxed frame, the palette, the wire back to the composer — follows.
  let visualModule = null;
  const loadVisual = () => {
    visualModule ??= import('/runtime/chat-visual.js').then((mod) => {
      Object.assign(window.marbleAgentUI, {
        readVisualInfo: mod.readVisualInfo,
        maskStreamingVisuals: mod.maskStreamingVisuals,
        visualDocument: mod.visualDocument,
        VISUAL_CSS: mod.VISUAL_CSS,
      });
      return mod;
    }).catch(() => null);
    return visualModule;
  };

  // ------------------------------------------------------------ tool runs

  // A run of finished steps folds into "7 steps" because reads and greps are
  // the agent's own business. An act is not: it happened in the person's
  // document, by the person's app, and it keeps its line.
  const foldable = (node) => node?.classList?.contains('tool')
    && node.dataset.state === 'done'
    && node.dataset.kind !== 'act';

  /** `Shell ×2 · Read harness.js, agents.mrbl +1 · Grep packFocus`. */
  function groupLabel(rows) {
    const kinds = new Map();
    for (const row of rows) {
      const short = row.dataset.short || 'Tool';
      const entry = kinds.get(short) ?? { n: 0, sources: [] };
      entry.n += 1;
      // A command is too long to be a summary; a file or a pattern is one.
      const source = short === 'Shell' ? '' : row.dataset.source;
      if (source && !entry.sources.includes(source)) entry.sources.push(source);
      kinds.set(short, entry);
    }
    return [...kinds].map(([short, { n, sources }]) => {
      const named = sources.slice(0, 2).join(', ');
      const more = sources.length > 2 ? ` +${sources.length - 2}` : '';
      const count = n > 1 ? ` ×${n}` : '';
      return `${short}${count}${named ? ` ${named}${more}` : ''}`;
    }).join(' · ');
  }

  function makeGroup(rows) {
    const group = h('div', 'tool-group');
    group.dataset.open = 'false';
    const head = h('button', 'tool-group-head');
    head.type = 'button';
    head.setAttribute('aria-expanded', 'false');
    head.append(h('span', 'tool-group-count'), h('span', 'tool-group-kinds'));
    const body = h('div', 'tool-group-body');
    body.hidden = true;
    head.addEventListener('click', () => {
      const open = group.dataset.open !== 'true';
      group.dataset.open = String(open);
      head.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
    });
    group.append(head, body);
    rows[0].before(group);
    for (const row of rows) body.append(row);
    return group;
  }

  function paintGroup(group) {
    const rows = [...group.querySelectorAll(':scope > .tool-group-body > .tool')];
    group.querySelector('.tool-group-count').textContent = `${rows.length} steps`;
    const kinds = group.querySelector('.tool-group-kinds');
    kinds.textContent = groupLabel(rows);
    group.querySelector('.tool-group-head').title = kinds.textContent;
  }

  /** Fold every run of two or more finished rows in `nodes` (siblings, in
   *  order). A finished row right after a group joins it. Pending, failed and
   *  refused rows stand alone and end a run. */
  function collapseToolRows(nodes) {
    let run = [];
    let group = null;
    const flush = () => {
      if (group) {
        for (const row of run) group.querySelector('.tool-group-body').append(row);
        paintGroup(group);
      } else if (run.length >= 2) {
        paintGroup(makeGroup(run));
      }
      run = [];
      group = null;
    };
    for (const node of nodes) {
      if (node.classList?.contains('tool-group')) {
        flush();
        group = node;
        continue;
      }
      if (foldable(node)) {
        run.push(node);
        continue;
      }
      flush();
    }
    flush();
  }

  // ------------------------------------------------------------ progress in plain words

  // Two ways to watch a turn. Technical is the log above: every call, in the
  // agent's own words. Simple — the default — is one card per turn that says
  // where the work is (Explore, Build, Check, Done), what is happening now in
  // a sentence anyone can read, and what is being made. The rows are still
  // built underneath, so switching is a style, not a re-render. It is the
  // reader's choice, not the conversation's: kept per browser, and every
  // conversation on the page follows it.
  // A chat opens on its last few turns; the rest arrive a few at a time as
  // the reader scrolls up to them (server/agent/slice.js).
  const TAIL_TURNS = 3;
  const EARLIER_TURNS = 6;

  // The end of each chat this tab has had open, as its last page left it.
  // Every click in the tree is a new page, and a chat drawn from here appears
  // with the page instead of a round trip later; what happened since arrives
  // as events after the copy's last seq (the log is append-only, so that is
  // the whole difference). Per tab, a few chats, none large.
  const TAIL_KEY = 'marble-chat-tail:';
  const TAILS_KEY = 'marble-chat-tails';
  const TAIL_KEEP = 8;
  const TAIL_MAX = 300_000;
  // More new events than this since the copy, and the chat is drawn from its
  // new end instead: laid over the copy they would be most of the work.
  const CATCH_UP_MAX = 400;

  const readTail = (id) => {
    try {
      const tail = JSON.parse(sessionStorage.getItem(TAIL_KEY + id) ?? 'null');
      return tail?.v === 1 && tail.meta && Array.isArray(tail.events) && Number.isFinite(tail.seq) ? tail : null;
    } catch {
      return null;
    }
  };
  const writeTail = (id, tail) => {
    try {
      const ids = JSON.parse(sessionStorage.getItem(TAILS_KEY) ?? '[]').filter((other) => other !== id);
      const text = tail ? JSON.stringify({ v: 1, ...tail }) : '';
      if (!text || text.length > TAIL_MAX) {
        sessionStorage.removeItem(TAIL_KEY + id);
      } else {
        ids.push(id);
        while (ids.length > TAIL_KEEP) sessionStorage.removeItem(TAIL_KEY + ids.shift());
        sessionStorage.setItem(TAIL_KEY + id, text);
      }
      sessionStorage.setItem(TAILS_KEY, JSON.stringify(ids));
    } catch { /* full, or private: the next page asks, as it always did */ }
  };

  const DETAIL_KEY = 'marble:chat-detail';
  const readDetail = () => {
    try { return localStorage.getItem(DETAIL_KEY) === 'technical' ? 'technical' : 'simple'; } catch { return 'simple'; }
  };
  const writeDetail = (mode) => {
    try { localStorage.setItem(DETAIL_KEY, mode); } catch { /* private browsing: this page still follows */ }
    dispatchEvent(new CustomEvent('marble:chat-detail', { detail: mode }));
  };
  addEventListener('storage', (event) => {
    if (event.key === DETAIL_KEY) dispatchEvent(new CustomEvent('marble:chat-detail', { detail: readDetail() }));
  });

  const STAGES = [
    { key: 'look', name: 'Explore', gist: 'Getting to know what is there' },
    { key: 'build', name: 'Build', gist: 'Making the changes you asked for' },
    { key: 'check', name: 'Check', gist: 'Making sure it works' },
    { key: 'done', name: 'Done', gist: '' },
  ];
  const stageIndex = (key) => STAGES.findIndex((s) => s.key === key);

  /** A plan the agent wrote down, as `{ text, status }` rows: Claude's
   *  TodoWrite hands the list itself, Cursor's updateTodos a JSON preview. */
  function readTodos(input = {}) {
    let todos = input.todos;
    let merge = Boolean(input.merge);
    if (!Array.isArray(todos) && typeof input.preview === 'string') {
      try {
        const parsed = JSON.parse(input.preview);
        todos = parsed.todos;
        merge = Boolean(parsed.merge);
      } catch { return null; }
    }
    if (!Array.isArray(todos)) return null;
    const status = (s) => {
      const word = String(s ?? '').toLowerCase();
      if (word.includes('complet') || word === 'done') return 'done';
      if (word.includes('progress') || word === 'active') return 'now';
      if (word.includes('cancel')) return 'dropped';
      return 'next';
    };
    return {
      merge,
      todos: todos.map((t) => ({
        id: t.id ?? t.content,
        text: String((status(t.status) === 'now' && t.activeForm) || t.content || '').trim(),
        status: status(t.status),
      })).filter((t) => t.text),
    };
  }

  // Drawn, not named: a lens while it explores, blocks going up while it
  // builds, a tick being drawn while it checks. CSS moves them.
  const STAGE_GLYPHS = {
    look: '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="g-lens"><circle cx="10.5" cy="10.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14.6 14.6 19 19" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></g></svg>',
    build: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="g-b1" x="4" y="14" width="7" height="6" rx="1.4" fill="currentColor"/><rect class="g-b2" x="13" y="14" width="7" height="6" rx="1.4" fill="currentColor"/><rect class="g-b3" x="8.5" y="6.5" width="7" height="6" rx="1.4" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".35"/><path class="g-tick" d="M7.8 12.4l2.8 2.8 5.6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    done: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="M7.8 12.4l2.8 2.8 5.6-6" fill="none" stroke="var(--card)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    failed: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor"/><path d="M12 7.5v5.5" stroke="var(--card)" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="16.4" r="1.3" fill="var(--card)"/></svg>',
    stopped: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor"/><rect x="8.6" y="8.6" width="6.8" height="6.8" rx="1.2" fill="var(--card)"/></svg>',
  };
  STAGE_GLYPHS.ask = '<svg viewBox="0 0 24 24" aria-hidden="true"><g class="g-ask"><path d="M7 4h10a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3h-6l-4 3.5V15a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" fill="currentColor"/><path d="M10.3 7.6a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.3" fill="none" stroke="var(--card)" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="12.4" r=".95" fill="var(--card)"/></g></svg>';
  const DOC_GLYPH = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5h4l2.5 2.5v6.5H3z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M7 1.5V4h2.5" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>';
  const DETAIL_ICONS = {
    simple: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.6" fill="currentColor"/><circle cx="7" cy="7" r="1.6" fill="currentColor" opacity=".6"/><circle cx="11" cy="7" r="1.6" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>',
    technical: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 4l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 10.5h4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  };


  // What an apply_ops call changes, read off its own ops: the few elements,
  // each in the simplest words that still say what it is. An insert is named
  // by its first heading or line and sized by what it holds; a style that
  // sets a colour is that colour; a removal is a removal.
  const COLOR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi;
  const colorsIn = (text) => [...new Set(String(text ?? '').match(COLOR) ?? [])].slice(0, 3);
  const plainCount = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  function sketchHtml(html) {
    const box = document.createElement('template');
    box.innerHTML = String(html ?? '');
    const root = box.content;
    const heading = root.querySelector('h1, h2, h3, h4, h5, h6, legend, summary, [aria-label], label');
    const lead = heading?.getAttribute?.('aria-label') || heading?.textContent || root.textContent || '';
    const name = trimTo(lead, 40) || 'A new element';
    const count = (sel) => root.querySelectorAll(sel).length;
    const parts = [];
    // The wrapper an insert arrives in is the element itself, not a group in it.
    const top = new Set(root.children);
    const groups = [...root.querySelectorAll('section, fieldset, ul, ol, table, .group, [class*="group"]')].filter((el) => !top.has(el)).length;
    const items = count('li, tr, .item, [class*="item"]');
    const boxes = count('input[type="checkbox"]');
    const controls = count('button, input:not([type="checkbox"]), select, textarea');
    const pictures = count('img, svg, canvas, video');
    if (groups > 1) parts.push(plainCount(groups, 'group'));
    if (items) parts.push(plainCount(items, 'item'));
    if (boxes) parts.push(plainCount(boxes, 'tick box', 'tick boxes'));
    if (controls) parts.push(plainCount(controls, 'control'));
    if (pictures) parts.push(plainCount(pictures, 'picture'));
    return { name, parts, colors: colorsIn(html) };
  }

  /** One apply_ops call → rows of `{ op: '+'|'~'|'-', text, colors, parts }`.
   *  `nameOf(id)` names an element the page can see ("Research Garden"),
   *  so a change to it says whose it was; it answers '' for any other. */
  function readOps(ops, nameOf = () => '') {
    const rows = [];
    const removed = [];
    let moved = 0;
    const of = (id) => {
      const name = nameOf(id);
      return name ? ` of “${name}”` : '';
    };
    for (const op of Array.isArray(ops) ? ops : []) {
      switch (op?.type) {
        case 'insert': {
          const { name, parts, colors } = sketchHtml(op.html);
          rows.push({ op: '+', text: name, parts, colors });
          break;
        }
        case 'setText': rows.push({ op: '~', text: `Text: “${trimTo(op.text, 48)}”` }); break;
        case 'setInner': {
          const { name, parts, colors } = sketchHtml(op.html);
          const whose = nameOf(op.id);
          rows.push({ op: '~', text: whose ? `Rewrote “${whose}”` : name === 'A new element' ? 'Rewrote an element' : `Rewrote ${name}`, parts, colors });
          break;
        }
        case 'setAttr': {
          const colors = colorsIn(op.value);
          if (op.name === 'style' && colors.length) rows.push({ op: '~', text: `Colour${of(op.id)}`, colors });
          else if (op.name === 'style') rows.push({ op: '~', text: `Look${of(op.id)}` });
          else if (op.name === 'hidden') rows.push({ op: '~', text: `${op.value == null ? 'Showed' : 'Hid'}${of(op.id) ? ` “${nameOf(op.id)}”` : ' an element'}` });
          else rows.push({ op: '~', text: `Setting: ${op.name}${of(op.id)}` });
          break;
        }
        case 'remove': removed.push(nameOf(op.id)); break;
        case 'move': moved += 1; break;
        default:
      }
    }
    if (moved) rows.push({ op: '~', text: `Moved ${plainCount(moved, 'element')}` });
    if (removed.length === 1 && removed[0]) rows.push({ op: '-', text: `Took away “${removed[0]}”` });
    else if (removed.length) rows.push({ op: '-', text: `Took away ${plainCount(removed.length, 'element')}` });
    return rows;
  }

  /** What a permission would let the agent do, in a sentence. */
  function plainAskOf(event) {
    const input = event.input ?? {};
    const tool = String(event.tool ?? '');
    const what = input.description || '';
    if (/^(Bash|Shell|shell)$/.test(tool)) return what ? `Run: ${trimTo(what, 70)}` : 'Run a command on your computer';
    if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return `Change ${tail(input.file_path ?? input.notebook_path ?? '')}`;
    if (tool === 'WebFetch') return `Open ${hostOf(input.url)}`;
    if (/send|email|message/i.test(tool)) return 'Send a message for you';
    if (/delete|trash|remove/i.test(tool)) return 'Delete something';
    return `Use ${event.displayName || toolShortName(tool)}`;
  }

  // What the person can do next, by how the turn stands. `send` says it for
  // them, `draft` puts the caret in the box with a question, the rest act.
  function nextSteps(state, ctx = {}) {
    const doc = ctx.docs?.[0];
    switch (state) {
      case 'running': return { quiet: true, acts: [
        { label: 'Add a note', kind: 'draft', placeholder: 'Tell it something while it works…' },
        { label: 'Stop', kind: 'stop' },
      ] };
      case 'asking': return { q: 'Is that OK?', acts: [
        { label: 'Allow once', kind: 'choose', value: 'allow', primary: true },
        { label: 'Don’t allow', kind: 'choose', value: 'deny' },
        { label: 'Ask why first', kind: 'send', text: 'Why do you need to do that, and what happens if I say no?' },
      ] };
      case 'completed': return doc
        ? { q: 'How did it turn out?', acts: [
          { label: `Open ${docName(doc)}`, kind: 'open', value: doc, primary: true },
          { label: 'Looks good', kind: 'send', text: 'Looks good, thanks!' },
          { label: 'Change something…', kind: 'draft', placeholder: 'What should be different?' },
          ...(ctx.undoable ? [{ label: 'Undo', kind: 'undo' }] : []),
        ] }
        : { q: 'Was this what you needed?', acts: [
          { label: 'Yes, thanks', kind: 'send', text: 'Yes, thanks!', primary: true },
          { label: 'Save it as a note', kind: 'send', text: 'Save this as a note in my drive.' },
          { label: 'Dig deeper…', kind: 'draft', placeholder: 'What should it look into more?' },
        ] };
      case 'declined': return { q: 'You said no, so it stopped there. What would you like instead?', acts: [
        { label: 'Allow it and try again', kind: 'send', text: 'Go ahead, you can do that. Try again.', primary: true },
        { label: 'Do it another way…', kind: 'draft', placeholder: 'How should it go about it instead?' },
        { label: 'Leave it', kind: 'send', text: 'Let’s leave it there.' },
      ] };
      case 'failed': return { q: 'It hit a problem it couldn’t fix on its own. What would you like to do?', acts: [
        { label: 'Try again', kind: 'send', text: 'Try that again.', primary: true },
        { label: 'What went wrong?', kind: 'send', text: 'What went wrong, in plain words?' },
        { label: 'Give it a hint…', kind: 'draft', placeholder: 'What should it try?' },
        ...(ctx.undoable ? [{ label: 'Undo its changes', kind: 'undo' }] : []),
      ] };
      case 'cancelled': return { q: 'You stopped it partway. What next?', acts: [
        { label: 'Keep going', kind: 'send', text: 'Keep going from where you stopped.', primary: true },
        ...(ctx.undoable ? [{ label: 'Undo what it did', kind: 'undo' }] : []),
        { label: 'Do something else…', kind: 'draft', placeholder: 'What should it do instead?' },
      ] };
      case 'interrupted': return { q: 'Marble restarted before it finished.', acts: [
        { label: 'Pick up where it left off', kind: 'send', text: 'Pick up where you left off.', primary: true },
        { label: 'What got done?', kind: 'send', text: 'What did you get done before you stopped?' },
      ] };
      default: return null;
    }
  }

  // Patch a preview in place rather than redraw it. What is on screen stays
  // put, a changed word is swapped where it stands, and only a node that was
  // not there before gets data-enter, the one thing entrances key on.
  const kindOf = (n) => (n.nodeType === 1 ? `${n.tagName}.${n.classList[0] ?? ''}#${n.dataset.k ?? ''}` : `#${n.nodeType}`);
  function patchNode(have, want, enter) {
    if (have.nodeType === 3) { if (have.data !== want.data) have.data = want.data; return; }
    if (have.nodeType !== 1) return;
    for (const a of [...have.attributes]) if (a.name !== 'data-enter' && !want.hasAttribute(a.name)) have.removeAttribute(a.name);
    for (const a of [...want.attributes]) if (have.getAttribute(a.name) !== a.value) have.setAttribute(a.name, a.value);
    patchChildren(have, want, enter);
  }
  function patchChildren(from, to, enter) {
    const wanted = [...to.childNodes];
    wanted.forEach((want, i) => {
      const have = from.childNodes[i];
      if (have && kindOf(have) === kindOf(want)) { patchNode(have, want, enter); return; }
      const key = want.nodeType === 1 ? want.dataset.k : '';
      const moved = key ? [...from.children].find((c, j) => j >= i && c.dataset.k === key) : null;
      if (moved) { from.insertBefore(moved, have ?? null); patchNode(moved, want, enter); return; }
      if (enter && want.nodeType === 1) want.setAttribute('data-enter', '');
      from.insertBefore(want, have ?? null);
    });
    while (from.childNodes.length > wanted.length) from.lastChild.remove();
  }
  /** `build(root)` fills a scratch node; `el` is patched to match it. */
  function morph(el, build, enter) {
    const next = document.createElement('div');
    build(next);
    patchChildren(el, next, enter);
  }


  // ------------------------------------------------------------ v2: the work, shown
  // The card is one line while it works (glyph, sentence, four stops, time),
  // a live view under it drawn from what the agent is doing, a strip of
  // frames for the steps it has finished, and at the end a receipt: what
  // changed, what was checked, where the time went, and your call. Each view
  // makes itself from its data and sets itself in place, so only what is new
  // moves. The kit is small on purpose: the same kind of work always gets the
  // same picture.
  const wsvg = (d) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const WI = {
    doc: wsvg('<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3"/>'),
    search: wsvg('<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/>'),
    globe: wsvg('<circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6M8 2.2c-1.8 1.7-2.6 3.6-2.6 5.8s.8 4.1 2.6 5.8c1.8-1.7 2.6-3.6 2.6-5.8S9.8 3.9 8 2.2"/>'),
    lock: wsvg('<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>'),
    tick: wsvg('<path d="m3.5 8.5 3 3 6-7"/>'),
    alert: wsvg('<circle cx="8" cy="8" r="5.8"/><path d="M8 5v3.6M8 11h0"/>'),
    x: wsvg('<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>'),
    arrowR: wsvg('<path d="M3 8h9.5M9.5 5l3 3-3 3"/>'),
    reply: wsvg('<path d="M6.5 4 3 7.5 6.5 11"/><path d="M3.5 7.5h5.5a4 4 0 0 1 4 4v1"/>'),
    drop: wsvg('<path d="M8 2.2c2.4 3 4 5.1 4 7.1a4 4 0 0 1-8 0c0-2 1.6-4.1 4-7.1z"/>'),
    words: wsvg('<path d="M3 4.5h10M3 8h10M3 11.5h6"/>'),
    layout: wsvg('<rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M5.5 5h5M5.5 7.5h5M5.5 10h3"/>'),
    dots: wsvg('<circle cx="4" cy="5" r="1" fill="currentColor"/><circle cx="8" cy="5" r="1" fill="currentColor"/><circle cx="12" cy="5" r="1" fill="currentColor"/><circle cx="4" cy="11" r="1" fill="currentColor"/><circle cx="8" cy="11" r="1" fill="currentColor"/><circle cx="12" cy="11" r="1" fill="currentColor"/>'),
    choose: wsvg('<path d="M5.5 2.5v7.2l1.8-1.6 1.3 3.2 1.5-.6-1.3-3.2 2.4-.2z"/>'),
    pause: wsvg('<path d="M6 4v8M10 4v8"/>'),
    plus: wsvg('<path d="M8 3.5v9M3.5 8h9"/>'),
  };
  const wesc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wel = (html) => { const t = document.createElement('template'); t.innerHTML = String(html).trim(); return t.content.firstElementChild; };
  const wflag = (n, name, on, value = '') => { if (!n) return; if (on) n.setAttribute(name, value); else n.removeAttribute(name); };
  const wclock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  // Contrast is computed, never typed: a ratio on the screen is a claim.
  const rgbCache = new Map();
  function toRgb(color) {
    const key = String(color ?? '').trim();
    if (!key) return null;
    if (rgbCache.has(key)) return rgbCache.get(key);
    const probe = document.createElement('span');
    probe.style.color = key;
    if (!probe.style.color) { rgbCache.set(key, null); return null; }
    probe.style.display = 'none';
    document.documentElement.append(probe);
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(getComputedStyle(probe).color);
    probe.remove();
    const rgb = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    rgbCache.set(key, rgb);
    return rgb;
  }
  const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  function contrast(a, b) {
    const x = toRgb(a); const y = toRgb(b);
    if (!x || !y) return null;
    const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
    return (hi + 0.05) / (lo + 0.05);
  }
  const verdict = (r) => (r == null ? '' : r >= 4.5 ? 'reads as text' : r >= 3 ? 'large text only' : 'too faint');

  // Words, not characters: what a redline shows is which words went and came.
  function wordDiff(before, after) {
    const a = String(before ?? '').split(/(\s+)/).filter(Boolean);
    const b = String(after ?? '').split(/(\s+)/).filter(Boolean);
    if (a.length * b.length > 40000) return [['-', before], ['+', after]];
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    const out = [];
    const push = (op, t) => { const last = out[out.length - 1]; if (last && last[0] === op) last[1] += t; else out.push([op, t]); };
    let i = 0; let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { push('=', a[i]); i += 1; j += 1; } else if (dp[i + 1][j] >= dp[i][j + 1]) { push('-', a[i]); i += 1; } else { push('+', b[j]); j += 1; }
    }
    while (i < a.length) { push('-', a[i]); i += 1; }
    while (j < b.length) { push('+', b[j]); j += 1; }
    // Long unchanged runs are cut to their ends, so the change is the line.
    return out.map(([op, t]) => (op === '=' && t.length > 60 ? ['=', `${t.slice(0, 24)} … ${t.slice(-24)}`] : [op, t]));
  }

  // Test output, read for its counts. Node's runner, mocha, jest and pytest
  // all say how many passed and failed in a line of their own.
  function readTests(text) {
    const s = String(text ?? '');
    const num = (re) => { const m = re.exec(s); return m ? Number(m[1]) : null; };
    const pass = num(/ℹ pass (\d+)/) ?? num(/(\d+) passing/) ?? num(/Tests?:\s+(?:\d+ failed, )?(\d+) passed/) ?? num(/(\d+) passed/);
    const fail = num(/ℹ fail (\d+)/) ?? num(/(\d+) failing/) ?? num(/(\d+) failed/) ?? 0;
    if (pass == null) return null;
    const failLine = /✖ (?!failing tests)([^\n(]+)/.exec(s)?.[1]?.trim() ?? '';
    return { passed: pass, failed: fail, total: pass + fail, failLine };
  }

  const WV = {};
  WV.read = {
    icon: 'doc', label: 'Reading',
    make: (d) => wel(`<div class="v v-read">${d.items.map((x) => `<span class="v-read-c" data-k="${wesc(x)}">${WI.doc}${wesc(x)}</span>`).join('')}</div>`),
    set(n, d, enter) { d.items.slice(n.children.length).forEach((x) => { const c = wel(`<span class="v-read-c" data-k="${wesc(x)}">${WI.doc}${wesc(x)}</span>`); wflag(c, 'data-enter', enter); n.append(c); }); },
  };
  // A colour is a swatch with the words on it and whether they read.
  WV.swatch = {
    icon: 'drop', label: 'Colour',
    row(c) {
      const chip = (color, isNew) => {
        if (!color) return '<span class="v-sw-chip" data-none>—</span>';
        const r = contrast(color, c.on || '#ffffff');
        const inkOn = (contrast(color, '#ffffff') ?? 0) >= (contrast(color, '#111111') ?? 0) ? '#ffffff' : '#111111';
        const asText = c.prop === 'color';
        return `<span class="v-sw-chip"${isNew ? ' data-new' : ''} style="--c:${wesc(asText ? (c.on || '#ffffff') : color)};--t:${wesc(asText ? color : inkOn)}" title="${wesc(color)}">Aa<small>${r == null ? '' : `${r.toFixed(1)}:1<span class="v-sw-verdict"> ${verdict(r)}</span>`}</small></span>`;
      };
      return `<span class="v-sw-lab">${wesc(c.name)}</span>${chip(c.from)}<span class="v-sw-arrow">${WI.arrowR}</span>${chip(c.to, true)}`;
    },
    make: (d) => wel(`<div class="v v-sw"><div class="v-sw-rows">${d.rows.map((c) => WV.swatch.row(c)).join('')}</div></div>`),
    set(n, d, enter) {
      const rows = n.querySelector('.v-sw-rows');
      const have = rows.children.length / 4;
      d.rows.slice(have).forEach((c) => { const t = document.createElement('template'); t.innerHTML = WV.swatch.row(c); for (const x of [...t.content.children]) { wflag(x, 'data-enter', enter); rows.append(x); } });
    },
  };
  WV.redline = {
    icon: 'words', label: 'Words',
    line: (l) => `<div class="v-red-item" data-k="${wesc(l.where)}${wesc(l.after).slice(0, 24)}">${l.where ? `<div class="v-red-where">${wesc(l.where)}</div>` : ''}<p class="v-red-text">${(l.before == null ? [['+', l.after]] : wordDiff(l.before, l.after)).map(([op, t]) => (op === '-' ? `<del>${wesc(t)}</del>` : op === '+' ? `<ins>${wesc(t)}</ins>` : wesc(t))).join('')}</p></div>`,
    make: (d) => wel(`<div class="v v-red">${d.lines.slice(-3).map((l) => WV.redline.line(l)).join('')}</div>`),
    set(n, d, enter) {
      const want = d.lines.slice(-3).map((l) => wel(WV.redline.line(l)));
      const next = document.createElement('div');
      next.append(...want);
      for (const node of next.children) if (![...n.children].some((c) => c.dataset.k === node.dataset.k)) wflag(node, 'data-enter', enter);
      n.replaceChildren(...next.children);
    },
  };
  // The page, drawn as blocks: what the agent added glows, the newest named.
  WV.map = {
    icon: 'layout', label: 'The page',
    make(d) { const n = wel('<div class="v v-map"><div class="v-map-page"></div><ul class="v-map-list"></ul></div>'); WV.map.set(n, d, false); return n; },
    set(n, d, enter) {
      const page = n.querySelector('.v-map-page');
      const list = n.querySelector('.v-map-list');
      if (d.blocks) {
        const have = new Map([...page.children].map((i) => [i.dataset.k, i]));
        let prev = null;
        for (const b of d.blocks) {
          let i = have.get(b.k);
          if (!i) { i = document.createElement('i'); i.dataset.k = b.k; wflag(i, 'data-enter', enter && b.fresh); }
          i.style.setProperty('--h', `${b.h}px`);
          wflag(i, 'data-fresh', b.fresh);
          if (prev ? prev.nextElementSibling !== i : page.firstElementChild !== i) (prev ? prev.after(i) : page.prepend(i));
          prev = i;
          have.delete(b.k);
        }
        for (const gone of have.values()) gone.remove();
      }
      page.hidden = !d.blocks?.length;
      const names = d.added.slice(-4);
      const got = new Map([...list.querySelectorAll('li[data-k]')].map((li) => [li.dataset.k, li]));
      for (const [k, li] of got) if (!names.some((a) => a.name === k)) li.remove();
      for (const a of names) {
        if (got.has(a.name)) continue;
        const li = wel(`<li data-k="${wesc(a.name)}">${WI.plus}<span>${wesc(a.name)}</span>${a.parts?.length ? `<small>${wesc(a.parts.join(' · '))}</small>` : ''}</li>`);
        wflag(li, 'data-enter', enter);
        list.append(li);
      }
      let more = list.querySelector('.v-map-more');
      if (d.added.length > names.length) { if (!more) { more = wel('<li class="v-map-more"></li>'); list.prepend(more); } more.textContent = `${d.added.length - names.length} earlier`; } else more?.remove();
    },
  };
  WV.sources = {
    icon: 'globe', label: 'Sources',
    row: (r) => (r.q
      ? `<div class="v-src-q" data-k="q${wesc(r.q)}">${WI.search}<span>${wesc(r.q)}</span></div>`
      : `<div class="v-src-r" data-k="${wesc(r.site)}${wesc(r.t)}" data-st="${r.st}"><span class="v-fav" style="--h:${r.hue}">${wesc(r.site[0] ?? '?').toUpperCase()}</span><span class="v-src-t"><b>${wesc(r.t || r.site)}</b><small>${wesc(r.site)}</small></span><span class="v-src-st">${r.st === 'skip' ? `${WI.lock}Couldn’t open` : r.st === 'read' ? WI.tick : ''}</span></div>`),
    make(d) { const n = wel('<div class="v v-src"></div>'); WV.sources.set(n, d, false); return n; },
    set(n, d, enter) {
      d.rows.slice(-5).forEach((r, i) => {
        const next = wel(WV.sources.row(r));
        const have = [...n.children].find((c) => c.dataset.k === next.dataset.k);
        if (!have) { wflag(next, 'data-enter', enter); n.append(next); } else if (have.dataset.st !== next.dataset.st) { have.replaceWith(next); }
      });
      while (n.children.length > 5) n.firstElementChild.remove();
    },
  };
  WV.tests = {
    icon: 'dots', label: 'Tests',
    make(d) {
      const shown = Math.min(d.total, 120);
      const n = wel(`<div class="v v-ts"><div class="v-ts-h"><b>${d.passed}</b> of ${d.total} passed${d.total > shown ? ` <small>(${shown} shown)</small>` : ''}</div><div class="v-ts-dots">${Array.from({ length: shown }, (_, i) => `<i data-st="${i < d.failed ? 'fail' : 'pass'}"></i>`).join('')}</div>${d.failed ? `<div class="v-ts-fail">${WI.x}<span>${wesc(d.failLine || `${plural(d.failed, 'test')} failed`)}</span></div>` : ''}</div>`);
      return n;
    },
    set(n, d) { n.replaceWith(WV.tests.make(d)); },
  };
  WV.perm = {
    icon: 'lock', label: 'Permission',
    make: (d) => wel(`<div class="v v-pm"><p class="v-pm-t">${wesc(d.t)}</p>${d.rows.length ? `<div class="v-pm-rows">${d.rows.map((r) => `<div class="v-pm-r"><b>${wesc(r.k)}</b><span>${wesc(r.v)}</span></div>`).join('')}</div>` : ''}</div>`),
    set() {},
  };
  WV.halt = {
    icon: 'pause', label: 'Stopped',
    make: (d) => wel(`<div class="v v-halt">${d.path ? `<div class="f-path"><span class="f-node">Agent</span><span class="f-link"><span>✕</span></span><span class="f-node stuck">${wesc(d.path)}</span></div>` : ''}<p>${wesc(d.line)}</p></div>`),
    set() {},
  };

  /** A prompt another chat sent (server/agent/messages.js renders it): each
   *  block's sender and body, without the reply instructions meant for the agent. */
  function parseRelayed(text) {
    const raw = String(text ?? '');
    if (!raw.startsWith('Message from the conversation "')) return null;
    const blocks = raw.split(/\n\n---\n\n/).map((block) => {
      const m = /^Message from the conversation "([^"]*)" \(([^,)]+)[^)]*\):\n\n([\s\S]*?)\n\n(?:\[About: [^\]]*\]\n)?Reply with send_message[^\n]*$/.exec(block.trim());
      return m ? { title: m[1], id: m[2], body: m[3].trim() } : null;
    });
    return blocks.every(Boolean) ? blocks : null;
  }

  /** The page this chat is on, as blocks: its top-level parts, sized by how
   *  tall they are, each keyed by its id. Only for the document open here. */
  function pageOutline() {
    const root = document.querySelector('main[data-marble-id], article[data-marble-id]') ?? document.body;
    let parts = [...root.children].filter((el) => el.dataset?.marbleId && !el.matches('script, style, marble-conversation, marble-agent-drawer') && el.getBoundingClientRect().height > 4);
    // A page wrapped in one container is outlined by what is in it.
    if (parts.length === 1 && parts[0].children.length > 1) parts = [...parts[0].children].filter((el) => el.dataset?.marbleId && el.getBoundingClientRect().height > 4);
    const heights = parts.map((el) => el.getBoundingClientRect().height);
    const total = heights.reduce((a, b) => a + b, 0) || 1;
    return parts.slice(0, 24).map((el, i) => ({ k: el.dataset.marbleId, el, h: Math.max(3, Math.round((heights[i] / total) * 110)) }));
  }

  /** An element in the words it goes by: its label, its heading, or the start
   *  of what it says, and what kind of thing it is when it says nothing. */
  function partName(el) {
    if (!el) return '';
    const own = el.getAttribute?.('aria-label') || (el.matches?.('h1,h2,h3,h4,h5,h6') ? el.textContent : '') || el.querySelector?.('h1,h2,h3,h4,h5,h6,legend,summary')?.textContent || el.textContent || '';
    const text = trimTo(own, 36);
    if (text) return `“${text}”`;
    return { H1: 'the heading', H2: 'a heading', H3: 'a heading', P: 'a paragraph', UL: 'a list', OL: 'a list', LI: 'a list item', IMG: 'a picture', BUTTON: 'a button', SECTION: 'a section', TABLE: 'a table', BODY: 'the page' }[el.tagName] ?? 'an element';
  }
  const styleColors = (value) => {
    const out = [];
    for (const m of String(value ?? '').matchAll(/(^|;)\s*(color|background(?:-color)?|border(?:-color)?|fill|stroke)\s*:\s*([^;]+)/gi)) {
      const c = colorsIn(m[3])[0] ?? (toRgb(m[3].trim()) ? m[3].trim() : null);
      if (c) out.push({ prop: m[2].toLowerCase().startsWith('background') ? 'background' : m[2].toLowerCase(), color: c });
    }
    return out;
  };
  const cssProp = { background: 'backgroundColor', color: 'color', border: 'borderTopColor', 'border-color': 'borderTopColor', fill: 'fill', stroke: 'stroke' };

  /** One apply_ops call, read for what it changes. `find(id)` is the element
   *  on this page, before the ops land, or null for another document's.
   *  Returns rows for the receipt and the data the live views draw. */
  function readWork(ops, find = () => null) {
    const work = { rows: [], added: [], colors: [], lines: [] };
    for (const op of Array.isArray(ops) ? ops : []) {
      const el = op?.id ? find(op.id) : null;
      const name = partName(el);
      switch (op?.type) {
        case 'insert': {
          const { name: added, parts } = sketchHtml(op.html);
          work.added.push({ name: added, parts });
          work.rows.push({ key: `+${added}`, op: '+', label: `Added ${added}`, parts });
          break;
        }
        case 'setText':
        case 'setInner': {
          const before = el ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : null;
          const after = op.type === 'setText' ? String(op.text ?? '') : (() => { const t = document.createElement('template'); t.innerHTML = String(op.html ?? ''); return t.content.textContent ?? ''; })().replace(/\s+/g, ' ').trim();
          if (before === after) break;
          const where = name || 'Some words';
          work.lines.push({ where, before, after });
          work.rows.push({ key: `~w${op.id}`, op: '~', label: `Words in ${where}`, before, after });
          break;
        }
        case 'setAttr': {
          const found = op.name === 'style' ? styleColors(op.value) : [];
          if (found.length) {
            const style = el ? getComputedStyle(el) : null;
            for (const { prop, color } of found) {
              const from = style ? style[cssProp[prop] ?? 'color'] : null;
              const on = prop === 'color' && el ? getComputedStyle(el.parentElement ?? el).backgroundColor : null;
              const onColor = on && !/rgba\(0, 0, 0, 0\)|transparent/.test(on) ? on : '#ffffff';
              const label = `${prop === 'background' ? 'Fill' : prop === 'color' ? 'Text colour' : 'Colour'} of ${name || 'an element'}`;
              work.colors.push({ name: name || 'Colour', prop, from, to: color, on: onColor });
              work.rows.push({ key: `~c${op.id}${prop}`, op: '~', label, from, to: color });
            }
          } else {
            const what = op.name === 'style' ? 'Look' : op.name === 'hidden' ? (op.value == null ? 'Showed' : 'Hid') : `Setting “${op.name}”`;
            work.rows.push({ key: `~a${op.id}${op.name}`, op: '~', label: op.name === 'hidden' ? `${what} ${name || 'an element'}` : `${what} of ${name || 'an element'}` });
          }
          break;
        }
        case 'remove': work.rows.push({ key: `-${op.id}`, op: '-', label: `Took away ${name || 'an element'}` }); break;
        case 'move': work.rows.push({ key: `m${op.id}`, op: '~', label: `Moved ${name || 'an element'}` }); break;
        default:
      }
    }
    return work;
  }

  // The kit's rules stand alone, so the island a page shows while the chat
  // is closed can draw a live view with the same look.
  const WORK_VIEW_CSS = `
    .v { --agent: color-mix(in srgb, #6d55d4 78%, var(--ink)); }
    /* The kit. Every view is rows or a picture, never a box in the card. */
    .v { display: flex; flex-direction: column; gap: 6px; min-width: 0; font-size: 12.5px; }
    .v-read { flex-direction: row; flex-wrap: wrap; gap: 4px 6px; }
    .v-read-c { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px 2px 6px; border-radius: 999px; background: var(--paper-2); font-size: 12px; }
    .v-read-c svg { width: 11px; height: 11px; color: var(--accent-ink); }
    .v-sw-rows { display: grid; grid-template-columns: minmax(0, auto) minmax(0, 1fr) 16px minmax(0, 1fr); gap: 6px 8px; align-items: center; }
    .v-sw-lab { font-size: 12px; color: var(--muted); max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .v-sw-chip { display: flex; align-items: center; justify-content: space-between; gap: 6px; height: 34px; padding: 0 9px; border-radius: 8px; background: var(--c); color: var(--t); font-weight: 600; font-size: 14px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.08); min-width: 0; }
    .v-sw-chip[data-none] { background: none; color: var(--faint); box-shadow: inset 0 0 0 1px var(--line); font-weight: 400; }
    .v-sw-chip small { font-weight: 500; font-size: 10.5px; text-align: right; opacity: .95; overflow: hidden; }
    .v-sw-verdict { display: block; }
    .v-sw-arrow { color: var(--faint); display: grid; place-items: center; }
    .v-sw-arrow svg { width: 14px; height: 14px; }
    .v-red-item { display: flex; flex-direction: column; gap: 2px; }
    .v-red-item + .v-red-item { border-top: 1px solid var(--paper-3); padding-top: 6px; }
    .v-red-where { font-size: 12px; color: var(--muted); }
    .v-red-text { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .v-map { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 10px; align-items: start; }
    .v-map-page { display: flex; flex-direction: column; gap: 3px; padding: 6px 5px; border-radius: 5px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); }
    .v-map-page[hidden] { display: none; }
    .v-map:has(.v-map-page[hidden]) { grid-template-columns: minmax(0, 1fr); }
    .v-map-page i { display: block; height: var(--h, 4px); border-radius: 2px; background: var(--paper-3); transition: background-color .4s var(--settle), box-shadow .4s var(--settle); }
    .v-map-page i[data-fresh] { background: color-mix(in srgb, var(--agent) 32%, var(--card)); box-shadow: inset 0 0 0 1.5px var(--agent); }
    .v-map-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .v-map-list li { display: flex; align-items: baseline; gap: 6px; padding: 3px 0; font-size: 12.5px; flex-wrap: wrap; }
    .v-map-list li + li { border-top: 1px solid var(--paper-3); }
    .v-map-list li svg { width: 11px; height: 11px; color: #3f8a5c; flex: none; transform: translateY(1px); }
    .v-map-list small { color: var(--muted); font-size: 12px; }
    .v-map-more { color: var(--faint); font-size: 12px; }
    .v-src { gap: 0; }
    .v-src-r, .v-src-q { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 4px 0; }
    .v-src > * + * { border-top: 1px solid var(--paper-3); }
    .v-src-q { grid-template-columns: 22px minmax(0, 1fr); color: var(--muted); }
    .v-src-q svg { width: 13px; height: 13px; justify-self: center; }
    .v-fav { width: 22px; height: 22px; border-radius: 6px; display: grid; place-items: center; background: hsl(var(--h) 45% 48%); color: #fff; font-weight: 700; font-size: 11px; }
    .v-src-t { min-width: 0; display: flex; flex-direction: column; }
    .v-src-t b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .v-src-t small { color: var(--faint); font-size: 12px; }
    .v-src-st { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--faint); }
    .v-src-st svg { width: 12px; height: 12px; }
    .v-src-r[data-st="skip"] .v-src-st { color: var(--danger); }
    .v-src-r[data-st="read"] .v-src-st { color: #3f8a5c; }
    .v-ts-h { font-size: 12.5px; color: var(--muted); }
    .v-ts-h b { color: var(--ink); font-size: 15px; margin-right: 2px; }
    .v-ts-dots { display: flex; flex-wrap: wrap; gap: 3px; }
    .v-ts-dots i { width: 8px; height: 8px; border-radius: 50%; background: #3f8a5c; }
    .v-ts-dots i[data-st="fail"] { background: var(--danger); }
    .v-ts-fail { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; color: var(--danger); }
    .v-ts-fail svg { width: 12px; height: 12px; flex: none; margin-top: 2px; }
    .v-pm-t { margin: 0; font-size: 13px; color: var(--ink); }
    .v-pm-rows { display: flex; flex-direction: column; }
    .v-pm-r { display: grid; grid-template-columns: 70px minmax(0, 1fr); gap: 8px; padding: 3px 0; font-size: 12px; }
    .v-pm-r + .v-pm-r { border-top: 1px solid var(--paper-3); }
    .v-pm-r b { font-weight: 500; color: var(--muted); }
    .v-pm-r span { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .v-halt p { margin: 0; font-size: 12.5px; color: var(--muted); }
    .f-path { display: flex; align-items: center; }
    .f-node { display: inline-flex; align-items: center; padding: 4px 9px; border-radius: 8px; background: var(--paper-2); font-weight: 500; font-size: 12px; }
    .f-node.stuck { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, var(--card)); }
    .f-link { flex: 1; min-width: 24px; position: relative; height: 2px; margin: 0 6px; background: repeating-linear-gradient(90deg, var(--faint) 0 4px, transparent 4px 8px); }
    .f-link span { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; background: var(--danger); color: var(--card); }
    .v-red-text del { color: var(--danger); text-decoration-color: color-mix(in srgb, var(--danger) 55%, transparent); }
    .v-red-text ins { text-decoration: none; color: var(--ink); background: color-mix(in srgb, #3f8a5c 16%, transparent); border-radius: 3px; padding: 0 2px; }
  `;

  // ------------------------------------------------------------ the view

  // The ask card's rules stand alone so a page drawing the card outside a
  // conversation's shadow root (the Agents page's Deck) can carry them too.
  const ASK_CSS = `
    .ask { margin: 8px 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); display: grid; gap: 10px; box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 6%, transparent); }
    .ask .ask-q { display: grid; gap: 6px; }
    .ask .ask-title { font-weight: 600; font-size: 13px; }
    .ask pre { margin: 0; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; word-break: break-word; background: var(--paper-2); padding: 6px 8px; border-radius: 8px; }
    .ask .ask-options { display: grid; gap: 3px; }
    .ask .ask-options button {
      display: grid; grid-template-columns: 18px 1fr; column-gap: 8px; align-items: baseline; text-align: left;
      font: inherit; font-size: 12.5px; padding: 6px 8px; border: 1px solid transparent; border-radius: 8px; background: none; color: inherit; cursor: pointer;
    }
    .ask .ask-options button:hover, .ask .ask-options button:focus-visible { background: var(--paper-2); outline: none; }
    .ask .ask-options button[aria-checked="true"] { border-color: var(--accent-ink); background: color-mix(in srgb, var(--accent-ink) 10%, transparent); }
    /* Longhands, not the shorthand: inherit is a CSS-wide keyword and cannot
       stand in for the family component, so "font: 11px/1.4 inherit" is invalid
       and the whole declaration is dropped — these kbds were rendering at the
       UA's 14px monospace default, not 11px in the UI's own face. */
    .ask .ask-options kbd { font-family: inherit; font-size: 11px; line-height: 1.4; color: var(--faint); text-align: center; border: 1px solid var(--line); border-radius: 4px; }
    .ask .ask-options b { font-weight: 500; }
    .ask .ask-options small { grid-column: 2; color: var(--muted); font-size: 11.5px; }
    .ask .ask-other-text { font: inherit; font-size: 12.5px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: none; color: inherit; margin-left: 26px; }
    .ask .ask-other-text[hidden] { display: none; }
    .ask .ask-actions { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .ask .ask-actions button { font: inherit; font-size: 12.5px; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--line); background: none; color: inherit; cursor: pointer; }
    .ask .ask-actions button.allow, .ask .ask-actions button.answer { background: var(--accent-ink); color: var(--paper); border-color: var(--accent-ink); }
    .ask .ask-actions button:disabled { opacity: .5; cursor: default; }
    .ask .deny-note { flex: 1; min-width: 8em; font: inherit; font-size: 12.5px; padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: none; color: inherit; }
  `;

  const CONVERSATION_CSS = `
    /* --conv-surface is the page's handle on this conversation's paper: a
       pane sets it to tint the whole card — chrome, transcript and composer
       together — when focus lands on it. Unset, it is the page's own paper. */
    :host { display: flex; flex-direction: column; min-height: 0; background: var(--conv-surface, var(--paper)); overflow: visible; }
    /* In a pane, focus moving is a change of light, not a cut. Only there: a
       lone conversation takes the page's palette the instant it mounts. */
    :host([data-focused]) { transition: background-color 200ms var(--settle), opacity 200ms var(--settle); }
    .mast { flex: none; padding: 10px 18px 8px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 6px; background: var(--conv-surface, var(--paper)); }
    .mast[hidden] { display: none; }
    :host([data-chrome="pane"]) .heading { display: none; }
    :host([data-chrome="pane"]) .mast:not(:has(.tag)) { display: none; }
    :host([data-chrome="pane"]) .mast { padding-top: 8px; }
    /* A tile is a pane sharing the screen with others. It keeps its mast and
       its bar — two panes side by side should both say what they are — and
       only gives up padding. */
    :host([data-chrome="tile"]) .composer { --edge: 8px; --foot: 8px; padding-top: 4px; }
    :host([data-chrome="tile"]) .log { padding: 6px 12px calc(12px + var(--queued-space, 0px) + var(--under, 0px)); }
    :host([data-chrome="tile"]) .mast { padding: 6px 12px 6px; }
    /* A callout is the conversation drawn at the region it is about. The
       card around it carries the title, the status and the moves, so the
       mast keeps only its tags — the model and the target read once — and
       the log folds behind a one-line ticker. The card has no height of its
       own, so the log sizes to its content and stops at half the window. */
    :host([data-chrome="callout"]) .mast { padding: 2px 12px 0; border-bottom: 0; }
    :host([data-chrome="callout"]) .mast:not(:has(.tag)) { display: none; }
    :host([data-chrome="callout"]) .heading,
    :host([data-chrome="callout"]) .target-jump,
    :host([data-chrome="callout"]) .zone-row,
    :host([data-chrome="callout"]) .also { display: none; }
    :host([data-chrome="callout"]) .log { flex: 0 1 auto; padding: 6px 12px calc(10px + var(--queued-space, 0px)); max-height: min(50vh, 360px); margin-bottom: 0; overflow-y: auto; }
    :host([data-chrome="callout"][data-folded]) .log { display: none; }
    .ticker { display: none; }
    :host([data-chrome="callout"]) .ticker:not([hidden]) {
      display: block; flex: none; width: 100%; text-align: left; font: inherit; font-size: 12.5px; line-height: 1.4;
      color: var(--muted); background: none; border: 0; padding: 4px 12px; cursor: pointer;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    :host([data-chrome="callout"]) .ticker:hover { color: var(--ink); }
    :host([data-chrome="callout"]) .composer { --edge: 10px; --foot: 10px; padding-top: 4px; }
    /* A phone shows one conversation, full screen. The mast folds to one line
       — the fold and the thumb-sized controls are at the foot of this sheet,
       after the rules they override — the transcript takes the width, and
       type is the size a thumb reads. */
    :host([data-chrome="phone"]) .log { padding: 8px 14px calc(12px + var(--queued-space, 0px) + var(--under, 0px)); font-size: 17px; line-height: 1.45; }
    :host([data-chrome="phone"]) .composer { --edge: 10px; --foot: calc(8px + env(safe-area-inset-bottom, 0px)); }
    :host([data-chrome="phone"]) .msg { max-width: none; }
    /* A pane that is not the focused one steps back: the page dims its
       surface, and the transcript loses a little colour with it. */
    :host([data-focused="false"]) .log { filter: saturate(.85); }
    :host([data-focused]) .log { transition: filter 200ms var(--settle); }
    :host([data-focused]) .mast { transition: background-color 200ms var(--settle); }
    /* Longhands, not the font shorthand: "inherit" is a CSS-wide keyword and
       cannot stand in for one component of it, so "font: 500 15px/1.3 inherit"
       was dropped whole and this h2 rendered at the UA's 1.5em bold — 21px,
       which is what read as "the title is too big". */
    .heading { margin: 0; font-weight: 500; font-size: 13px; line-height: 1.3; letter-spacing: -.015em; outline: none; min-height: 1.3em; border-radius: 6px; padding: 2px 4px; margin-left: -4px; }
    .heading:hover { background: var(--paper-2); }
    .heading:focus { background: var(--card); box-shadow: 0 0 0 1px var(--accent), 0 0 0 4px var(--accent-soft); }
    .tags { display: flex; flex-wrap: wrap; gap: 4px; }
    .tags:empty { display: none; }
    /* Tags and the document this chat is working in share one line: they are
       the same kind of fact about the conversation — what it is running as,
       and where it lands. The link wraps to its own line before it truncates
       away, so a deep path is still readable. */
    .mast-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-width: 0; }
    /* A way out of this chat, so it wears a link's colour and the arrow that
       leaves its box. It is the document the agent is working in — the one
       name in the mast that is somewhere else. */
    .target-jump {
      display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 100%;
      font-size: 11.5px; line-height: 1.35; color: var(--accent-ink); text-decoration: none;
      padding: 1px 5px; margin: -1px -5px; border-radius: 6px;
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .target-jump[hidden] { display: none; }
    .target-jump .target-what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .target-jump .target-out { flex: none; display: inline-flex; opacity: .7; }
    .target-jump .target-out[hidden] { display: none; }
    .target-jump:hover, .target-jump:focus-visible { background: var(--paper-2); color: var(--ink); outline: none; }
    .target-jump:hover .target-out, .target-jump:focus-visible .target-out { opacity: 1; }
    /* A pane hides its mast when there is nothing on it; the target is something. */
    :host([data-chrome="pane"]) .mast:not([hidden]):has(.target-jump:not([hidden])) { display: flex; }
    ${TAG_CSS}
    /* --queued-space is how tall the floating queue is at this moment. The
       stack hovers over the foot of the log, so the log has to end that much
       higher: without the room, the last thing said sits under the stack and
       there is nothing left to scroll. --under is the same for the composer
       itself: the log runs on beneath it to the foot of the pane, so what is
       said passes behind the field instead of stopping at a strip. */
    .log { flex: 1; min-height: 0; overflow-y: auto; margin-bottom: calc(-1 * var(--under, 0px)); padding: 8px 18px calc(16px + var(--queued-space, 0px) + var(--under, 0px)); scroll-padding-bottom: var(--under, 0px); display: flex; flex-direction: column; gap: 0; overscroll-behavior: contain; }
    .msg { max-width: none; overflow-wrap: anywhere; }
    /* A prompt still waiting is the floating row and nothing else. Its bubble
       is made here, in log order, and held back until the turn starts. */
    .msg.me[data-waiting] { display: none; }
    .msg.me {
      align-self: stretch; background: var(--paper-2); color: var(--ink);
      padding: 10px 12px; border-radius: 10px; margin: 14px 0 8px; font-weight: 500;
      white-space: pre-wrap; border: 1px solid var(--line);
    }
    .msg.me:first-child { margin-top: 4px; }
    /* A bubble that another agent wrote, not the person: same paper, marked
       down its edge so the transcript reads as one column with a visible
       seam where someone else spoke. The mark is a clean bar, not a border:
       a border-left on a 10px bubble bent round both corners, and a corner
       belongs to the bubble, not to what is drawn on it. So it is a straight
       bar with square ends, lifted inside the edge and stopped a radius short
       of each end — the same rule a library row wears for its folder. The
       words' indent is derived from the bar, never typed. */
    .msg.me.from-agent {
      --rule-w: 3px; --rule-in: 6px; --rule-gap: 8px;
      padding-left: calc(var(--rule-in) + var(--rule-w) + var(--rule-gap));
      background-image: linear-gradient(var(--accent-ink), var(--accent-ink));
      background-repeat: no-repeat;
      background-size: var(--rule-w) calc(100% - 20px);
      background-position: var(--rule-in) center;
    }
    /* The whole row opens the sending conversation, not just the name in it. */
    .msg.me .from { display: block; font-size: 12px; color: var(--muted); margin-bottom: 2px; cursor: pointer; }
    .msg.me .from button { all: unset; cursor: pointer; text-decoration: underline; text-decoration-color: var(--line); }
    .msg.me .from button:hover { color: var(--ink); }
    .msg.agent { align-self: stretch; color: var(--ink); padding: 2px 2px 10px; }
    .msg.agent.live { color: var(--muted); white-space: pre-wrap; }
    .msg.agent p { margin: 0 0 .5em; } .msg.agent p:last-child { margin-bottom: 0; }
    .msg.agent ul, .msg.agent ol { margin: .25em 0 .5em; padding-left: 1.25em; }
    .msg.agent code { font: 12.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--paper-2); padding: 1px 4px; border-radius: 4px; }
    .msg.agent pre { background: var(--paper-2); padding: 10px 12px; border-radius: 8px; overflow-x: auto; }
    .msg.agent pre code { background: none; padding: 0; }
    .msg.agent li + li { margin-top: .15em; }
    .msg.agent .loose > li + li { margin-top: .5em; }
    .msg.agent li > ul, .msg.agent li > ol { margin: .15em 0 .25em; }
    .msg.agent li > p { margin: .35em 0 0; }
    .md-task { list-style: none; margin-left: -1.25em; }
    .md-task::before { content: '☐'; display: inline-block; width: 1.25em; color: var(--muted); }
    .md-task[data-done="true"]::before { content: '☑'; }
    /* A heading is a section of one reply: a step of weight and a little air
       above, never a title. */
    .msg .md-h { font-size: 1em; font-weight: 600; line-height: 1.35; margin: 1em 0 .35em; color: var(--ink); }
    .msg .md-h[data-level="1"] { font-size: 1.14em; }
    .msg .md-h[data-level="2"] { font-size: 1.07em; }
    .msg .md-h[data-level="4"] { color: var(--muted); }
    .msg .md-h:first-child { margin-top: 0; }
    .msg.agent hr { border: 0; border-top: 1px solid var(--line); margin: .9em 0; }
    .msg.agent blockquote { margin: .25em 0 .6em; padding: 0 0 0 12px; color: var(--muted); box-shadow: inset 3px 0 0 var(--line); }
    .msg.agent del { color: var(--muted); }
    .md-table { overflow-x: auto; margin: .35em 0 .7em; border: 1px solid var(--line); border-radius: 8px; }
    .md-table table { border-collapse: collapse; width: 100%; font-size: 13px; line-height: 1.45; }
    .md-table th, .md-table td { text-align: left; vertical-align: top; padding: 6px 10px; overflow-wrap: normal; min-width: 8ch; }
    .md-table th { font-weight: 600; background: var(--paper-2); border-bottom: 1px solid var(--line); }
    .md-table tr + tr td { border-top: 1px solid var(--line); }
    .md-table th + th, .md-table td + td { border-left: 1px solid var(--line); }
    .msg.agent a { color: var(--accent-ink); }
    .tool { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; color: var(--muted); padding: 1px 2px 1px 2px; }
    .tool::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--faint); transform: translateY(-1px); }
    .tool[data-state="pending"]::before { background: var(--accent); animation: pulse 1.2s var(--snap) infinite; }
    .tool[data-state="done"]::before { background: var(--accent-ink); }
    .tool[data-state="refused"] { color: var(--caution); } .tool[data-state="refused"]::before { background: var(--caution); }
    /* A line of text you can tap. It is a button because on a phone it opens
       the list of who else is in here — everywhere else it is just the line,
       so none of the UA's button chrome comes with it. */
    .also { appearance: none; -webkit-appearance: none; border: 0; background: none; padding: 0; margin: 0; font: inherit; text-align: left; cursor: default; }
    .mast .also { font-size: 11.5px; color: var(--faint); margin-top: 2px; }
    .mast .also[hidden] { display: none; }
    .also-short { display: none; }
    /* Where this conversation's hands are. It wears the agent's own violet —
       the same one the construction zone draws itself in on the document — so
       the row and the box on the page are visibly one thing, and neither is
       mistaken for a control of the app's. */
    .zone-jump {
      --zone-mark: var(--accent-ink, color-mix(in srgb, #6d55d4 78%, var(--ink)));
      align-self: flex-start; display: inline-flex; align-items: center; gap: 6px;
      max-width: 100%; margin-top: 1px; padding: 3px 9px 3px 8px;
      appearance: none; cursor: pointer;
      border: 1px solid color-mix(in srgb, var(--zone-mark) 30%, transparent);
      border-radius: 999px;
      background: color-mix(in srgb, var(--zone-mark) 10%, transparent);
      color: color-mix(in srgb, var(--zone-mark) 64%, var(--ink));
      font: 500 11.5px/1.3 inherit; letter-spacing: -.01em; text-align: left;
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .zone-jump[hidden] { display: none; }
    .zone-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .zone-row[hidden] { display: none; }
    .zone-row .zone-jump { min-width: 0; }
    .zone-jump:hover { background: color-mix(in srgb, var(--zone-mark) 18%, transparent); color: var(--zone-mark); }
    .zone-jump:focus-visible { outline: 2px solid var(--zone-mark); outline-offset: 2px; }
    .zone-jump .zone-live { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--zone-mark); animation: pulse 1.2s var(--snap) infinite; }
    .zone-jump .zone-what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .zone-jump .zone-go { flex: none; opacity: .72; }
    /* A pane hides its mast when there is nothing on it; a live zone is something. */
    :host([data-chrome="pane"]) .mast:not([hidden]):has(.zone-row:not([hidden])) { display: flex; }
    @media (prefers-reduced-motion: reduce) { .zone-jump .zone-live { animation: none; } }
    ${ASK_CSS}
    .tool[data-state="failed"] { color: var(--danger); } .tool[data-state="failed"]::before { background: var(--danger); }
    .turn-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12px; color: var(--faint); padding: 4px 2px 10px; }
    .turn-footer[data-status="failed"] .status { color: var(--danger); }
    .turn-footer .pulse { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); animation: pulse 1.2s var(--snap) infinite; }
    .turn-footer button { font: inherit; color: var(--accent-ink); background: none; border: 0; padding: 2px 6px; margin: -2px -6px; border-radius: 6px; cursor: pointer; }
    .turn-footer button:hover { background: var(--accent-soft); }
    .turn-footer button:disabled { color: var(--faint); cursor: default; }
    /* Above the first turn drawn, when there are turns above it: the footer's
       text button, set where a system line sits. Usually fetched before it
       is reached; there for a reader who gets there first. */
    .earlier { align-self: center; font: inherit; font-size: 12px; color: var(--accent-ink); background: none; border: 0; padding: 4px 8px; margin: 2px 0 10px; border-radius: 6px; cursor: pointer; }
    .earlier:hover { background: var(--accent-soft); }
    .earlier:disabled { color: var(--faint); background: none; cursor: default; }
    .turn-footer .watch { color: var(--caution); }
    /* Simple: the rows are still built and stand back behind the card. An
       act keeps its line, because it happened in the person's own app. A
       refusal and a permission prompt are said by the card, in words, with
       what to do about them; so is Undo, which is one of the card's answers. */
    .log[data-detail="simple"] > .tool:not([data-reveal]):not([data-kind="act"]),
    .log[data-detail="simple"] > .tool-group:not([data-reveal]),
    .log[data-detail="simple"] > .ask:not([data-kind="question"]):not([data-reveal]) { display: none; }
    .log[data-detail="technical"] > .progress { display: none; }
    .log[data-detail="simple"] > .turn-footer[data-plain] > :not(.watch, .restore) { display: none; }
    .log[data-detail="simple"] > .turn-footer[data-plain]:not(:has(.watch)) { display: none; }
    /* Another chat's message is its words; in Simple, three lines, and a tap for the rest. */
    .log[data-detail="simple"] .msg.me[data-relayed]:not([data-open]) .msg-text { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer; }
    /* The turn is the card: one surface, nothing boxed inside it. Live, it is
       a white sheet with an edge; done, it sits down into the log as the
       prompt's paper-2, with no edge, and what is inside steps to paper. */
    .progress {
      --p-ink: var(--accent-ink);
      --agent: color-mix(in srgb, #6d55d4 78%, var(--ink));
      container-type: inline-size;
      display: flex; flex-direction: column; gap: 9px;
      margin: 4px 0 8px; padding: 10px 11px 11px;
      border: 1px solid var(--line); border-radius: var(--radius);
      background: var(--card); box-shadow: var(--shadow-rest);
      font-size: 13px; line-height: 1.4;
      transition: background-color .3s var(--settle), border-color .3s var(--settle), box-shadow .3s var(--settle);
    }
    .progress:not([data-state="running"]):not([data-state="asking"]) {
      box-shadow: none; border-color: transparent; background: var(--paper-2);
    }
    .progress[data-state="failed"] { --p-ink: var(--danger); }
    .progress:is([data-state="cancelled"], [data-state="interrupted"], [data-state="declined"]) { --p-ink: var(--faint); }
    .progress[data-state="asking"] {
      --p-ink: var(--caution);
      border-color: color-mix(in srgb, var(--caution) 55%, var(--line));
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--caution) 14%, transparent), var(--shadow-rest);
    }

    /* One line: the glyph, what is happening, the four stops, the time. */
    .w-tick { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .w-glyph { flex: none; width: 22px; height: 22px; display: grid; place-items: center; color: var(--p-ink); }
    .w-glyph svg { width: 18px; height: 18px; overflow: visible; display: block; }
    .w-say { flex: 1; min-width: 0; font-weight: 500; font-size: 13px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .w-time { flex: none; font-size: 12px; color: var(--faint); font-variant-numeric: tabular-nums; }
    .w-stops { flex: none; display: grid; grid-template-columns: repeat(4, 9px); gap: 2px; }
    .w-stops i { height: 4px; border-radius: 2px; background: var(--line); transition: background-color .4s var(--snap); }
    .w-stops i[data-at="past"] { background: var(--p-ink); }
    .w-stops i[data-at="now"] { background: var(--p-ink); animation: w-breathe 1.6s var(--snap) infinite; }
    .progress:not([data-state="running"]):not([data-state="asking"]) .w-stops { display: none; }
    @keyframes w-breathe { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }
    .progress[data-state="running"] .g-lens { animation: lens-scan 2.6s ease-in-out infinite; }
    .progress[data-state="running"] :is(.g-b1, .g-b2, .g-b3) { transform-box: fill-box; animation: block-drop 2.4s var(--settle) infinite; }
    .progress[data-state="running"] .g-b2 { animation-delay: .22s; }
    .progress[data-state="running"] .g-b3 { animation-delay: .44s; }
    .g-tick { stroke-dasharray: 16; }
    .progress[data-state="running"] .g-tick { animation: tick-draw 1.9s var(--snap) infinite; }
    .progress[data-state="asking"] .g-ask { transform-box: fill-box; transform-origin: 30% 100%; animation: ask-nudge 2s var(--settle) infinite; }
    @keyframes lens-scan { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(2px, -1.5px); } 50% { transform: translate(0, -2.5px); } 75% { transform: translate(-2px, -1px); } }
    @keyframes block-drop { 0% { transform: translateY(-8px); opacity: 0; } 22%, 78% { transform: none; opacity: 1; } 100% { transform: none; opacity: 0; } }
    @keyframes tick-draw { 0% { stroke-dashoffset: 16; } 45%, 85% { stroke-dashoffset: 0; opacity: 1; } 100% { stroke-dashoffset: 0; opacity: 0; } }
    @keyframes ask-nudge { 0%, 60%, 100% { transform: none; } 70% { transform: rotate(-8deg); } 80% { transform: rotate(6deg); } 90% { transform: rotate(-3deg); } }

    /* The live view: what is happening now, on the card, no taller than it needs. */
    .w-live { display: flex; flex-direction: column; gap: 7px; max-height: 260px; overflow: hidden; }
    .w-live[hidden] { display: none; }
    .w-vh { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 12px; color: var(--muted); }
    .w-vh svg { flex: none; width: 13px; height: 13px; color: var(--p-ink); }
    .w-vh b { font-weight: 600; color: var(--ink); white-space: nowrap; }
    .w-vname { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .w-vbtns { margin-left: auto; display: flex; gap: 2px; }
    .w-vb { appearance: none; border: 0; background: none; color: var(--faint); font: inherit; font-size: 12px; padding: 2px 6px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
    .w-vb svg { width: 11px; height: 11px; color: currentColor; }
    .w-vb:hover { background: var(--paper-2); color: var(--ink); }
    .w-cap { margin: 0; font-size: 12px; color: var(--muted); }
    .w-cap:empty { display: none; }
    .w-back { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
    .w-back[hidden] { display: none; }
    .w-back button { appearance: none; border: 0; background: none; color: var(--accent-ink); font: inherit; font-size: 12px; padding: 0; cursor: pointer; }

    /* A drawing: the widget a small model draws from the turn's steps
       (server/agent/drawer.js). Once there is one it is the card's picture,
       and the kit's own view gives way to it. */
    .w-drawn { min-height: 0; }
    .w-drawn[hidden] { display: none; }
    .w-drawn .visual-frame { display: block; width: 100%; height: 72px; max-height: 300px; border: 0; border-radius: 0; background: transparent; transition: height 300ms var(--settle); }
    .progress[data-drawn] .w-live { display: none; }
    .progress[data-drawn]:not([data-state="running"]):not([data-state="asking"]) .w-receipt { display: none; }
    /* A turn that ended on a report (a page above the card): the page is the
       picture, so the card is its one line and what to do next. What the
       agent said along the way is a step like any other, behind Details. A
       tile on the Agents page shows the drawing and no page, so it keeps it. */
    :host(:not([data-chrome="widget"])) .progress[data-reported]:not([data-state="running"]):not([data-state="asking"]) :is(.w-drawn, .w-live, .w-receipt) { display: none; }
    .log[data-detail="simple"] > .msg.agent[data-along]:not([data-reveal]) { display: none; }

    /* Frames: each finished step, the size of a thumbnail. Not shown: the
       card is the latest state, never a strip of earlier ones. The plan they
       hold still steers the live view. */
    .w-strip, .progress .w-strip-h { display: none !important; }
    .w-strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(58px, 1fr)); gap: 6px; }
    /* "Steps" names the strip only once the turn is over and it is a record. */
    .w-strip:empty, .progress .w-strip-h { display: none; }
    .progress:not([data-state="running"]):not([data-state="asking"]):not([data-old]) .w-strip-h:has(+ .w-strip:not(:empty)) { display: flex; }
    .w-frame { appearance: none; border: 0; padding: 0; background: none; font: inherit; color: var(--muted); cursor: pointer; display: flex; flex-direction: column; gap: 3px; text-align: left; min-width: 0; }
    .w-thumb { position: relative; height: 40px; border-radius: 6px; background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
    .w-thumb > .w-shrink { position: absolute; left: 4px; top: 4px; width: 280px; zoom: .19; pointer-events: none; }
    .w-frame:hover .w-thumb { box-shadow: inset 0 0 0 1px var(--muted); }
    .w-frame[data-on] .w-thumb { box-shadow: inset 0 0 0 2px var(--p-ink); }
    .w-frame[data-st="todo"] { cursor: default; }
    .w-frame[data-st="todo"] .w-thumb { background: none; box-shadow: inset 0 0 0 1px var(--line); }
    .w-frame[data-st="now"] .w-thumb { box-shadow: inset 0 0 0 1.5px var(--p-ink); }
    .w-frame[data-st="halt"] .w-thumb { box-shadow: inset 0 0 0 1px var(--faint); }
    .w-flab { font-size: 12px; line-height: 1.25; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .w-frame[data-st="todo"] .w-flab { color: var(--faint); }
    .w-fnum { font-variant-numeric: tabular-nums; color: var(--faint); margin-right: 3px; }
    .w-foot { display: flex; align-items: center; gap: 2px; margin: -4px -4px -4px -6px; }
    .w-steer { display: flex; gap: 2px; margin-left: auto; }
    .w-quiet { flex: none; appearance: none; border: 0; background: none; color: var(--faint); font: inherit; font-size: 12px; padding: 3px 6px; border-radius: 6px; cursor: pointer; }
    .w-quiet:hover { background: var(--paper-2); color: var(--ink); }
    .w-quiet[aria-expanded="true"] { color: var(--accent-ink); background: var(--accent-soft); }
    .w-quiet:focus-visible, .w-vb:focus-visible, .w-frame:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 1px; }

    /* The receipt: sections of rows with a hairline between, nothing boxed. */
    .w-receipt { display: flex; flex-direction: column; gap: 12px; }
    .w-receipt[hidden] { display: none; }
    .w-sec { display: flex; flex-direction: column; gap: 6px; }
    .w-sec-h { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: var(--muted); }
    .w-docs { display: inline-flex; flex-wrap: wrap; gap: 4px; margin-left: auto; font-weight: 400; }
    .w-sec-h .w-review { font-weight: 400; margin-left: auto; }
    .w-docs + .w-review { margin-left: 0; }
    .w-cm { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 10px; align-items: start; }
    .w-cm.w-cm-flat { grid-template-columns: minmax(0, 1fr); }
    .w-mini { display: flex; flex-direction: column; gap: 3px; padding: 5px 4px; border-radius: 4px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); }
    .w-mini i { display: block; height: var(--h, 4px); border-radius: 2px; background: var(--paper-3); }
    .w-mini i[data-pin] { background: color-mix(in srgb, var(--agent) 32%, var(--card)); box-shadow: inset 0 0 0 1.5px var(--agent); }
    .w-changes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .w-change { display: flex; align-items: flex-start; gap: 7px; margin: 0; padding: 4px 0; font-size: 12.5px; min-width: 0; }
    .w-change + .w-change { border-top: 1px solid var(--paper-3); }
    .w-cn { flex: none; width: 16px; height: 16px; margin-top: 1px; border-radius: 50%; display: grid; place-items: center; font-size: 10px; font-weight: 600; background: color-mix(in srgb, var(--agent) 16%, var(--card)); color: var(--agent); }
    .w-change[data-op="minus"] .w-cn { background: color-mix(in srgb, var(--danger) 12%, var(--card)); color: var(--danger); }
    .w-ct { flex: 1; min-width: 0; line-height: 1.35; display: flex; flex-direction: column; gap: 1px; }
    .w-cwords { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .w-cwords del, .v-red-text del { color: var(--danger); text-decoration-color: color-mix(in srgb, var(--danger) 55%, transparent); }
    .w-cwords ins, .v-red-text ins { text-decoration: none; color: var(--ink); background: color-mix(in srgb, #3f8a5c 16%, transparent); border-radius: 3px; padding: 0 2px; }
    .w-cfig { flex: none; display: inline-flex; align-items: center; gap: 3px; margin-top: 2px; }
    .w-cfig svg { width: 10px; height: 10px; color: var(--faint); }
    .w-dot { width: 12px; height: 12px; border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 1px rgba(0,0,0,.1); display: inline-block; }
    .w-kept { margin: 0; font-size: 12px; color: var(--muted); }
    .w-proof { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px; align-items: center; }
    .w-proof-fig { position: relative; height: 58px; border-radius: 6px; background: var(--card); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
    .w-proof-fig > .w-shrink { position: absolute; left: 4px; top: 4px; width: 280px; zoom: .315; pointer-events: none; }
    .w-proof-line { font-size: 12.5px; color: var(--ink); }
    .w-bar { display: flex; height: 6px; border-radius: 3px; overflow: hidden; gap: 2px; }
    .w-bar i { display: block; height: 100%; border-radius: 2px; }
    .w-bar i[data-k="look"] { background: var(--paper-3); box-shadow: inset 0 0 0 1px var(--line); }
    .w-bar i[data-k="build"] { background: var(--accent); }
    .w-bar i[data-k="check"] { background: var(--accent-ink); }
    .w-bar-key { display: flex; flex-wrap: wrap; gap: 2px 12px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .w-bar-key span { display: inline-flex; align-items: center; gap: 5px; }
    .w-bar-key span::before { content: ''; width: 8px; height: 8px; border-radius: 2px; background: var(--paper-3); box-shadow: inset 0 0 0 1px var(--line); }
    .w-bar-key span[data-k="build"]::before { background: var(--accent); box-shadow: none; }
    .w-bar-key span[data-k="check"]::before { background: var(--accent-ink); box-shadow: none; }

    /* Your call: the question, set apart, as buttons. */
    .progress-next { display: flex; flex-direction: column; gap: 8px; padding-top: 10px; border-top: 1px solid var(--paper-3); }
    .progress-next[hidden], .progress-said[hidden] { display: none; }
    .progress-q { margin: 0; font-size: 13px; line-height: 1.4; color: var(--ink); }
    .progress-acts { display: flex; flex-wrap: wrap; gap: 6px; }
    .act {
      appearance: none; border: 0; font: inherit; font-size: 12.5px; font-weight: 500; line-height: 1; padding: 7px 11px; border-radius: 8px; cursor: pointer;
      background: var(--paper-2); color: var(--ink); box-shadow: inset 0 0 0 1px var(--line);
      transition: background-color .13s var(--snap);
    }
    .act:hover { background: var(--paper-3); }
    .act:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
    .act.primary { background: var(--ink); color: var(--paper); box-shadow: none; }
    .act.primary:hover { background: color-mix(in srgb, var(--ink) 85%, var(--paper)); }
    .progress[data-state="asking"] .act.primary { background: var(--caution); color: var(--card); }
    .progress-said { font-size: 12px; color: var(--muted); padding-top: 8px; border-top: 1px solid var(--paper-3); }
    .progress-said::before { content: '↳ '; color: var(--faint); }
    .composer.is-drafting .field { box-shadow: 0 0 0 2px var(--accent-ink); }
    .progress-chip {
      display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
      padding: 2px 9px 2px 7px; border-radius: 999px;
      background: var(--paper-2); color: var(--ink); font-size: 12px; text-decoration: none;
    }
    a.progress-chip:hover { background: var(--accent-soft); color: var(--accent-ink); }
    .progress-chip svg { flex: none; width: 12px; height: 12px; color: var(--accent-ink); }
    /* Sat down on paper-2, what was paper-2 inside it steps up to paper. */
    .progress:not([data-state="running"]):not([data-state="asking"]) :is(.progress-chip, .act:not(.primary), .w-thumb, .v-read-c, .v-src-q) { background: var(--paper); }
    .progress:not([data-state="running"]):not([data-state="asking"]) :is(.act:not(.primary), .w-quiet, .w-vb):hover { background: var(--paper-3); }
    .progress:not([data-state="running"]):not([data-state="asking"]) :is(.progress-said, .progress-next) { border-top-color: var(--paper-3); }

    ${WORK_VIEW_CSS}

    /* Older turns keep what changed, and small frames. */
    .progress[data-old] :is(.w-live, .w-drawn, .w-proof-sec, .w-time-sec, .progress-next, .w-steer) { display: none; }
    .progress[data-old] .w-strip { grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); }
    .progress[data-old] .w-thumb { height: 28px; }
    .progress[data-old] .w-flab { display: none; }
    :host([data-chrome="phone"]) .w-say { font-size: 15px; }
    /* Only what is new moves: views patch in place, and a node that arrives
       wears data-enter; nothing already on screen replays. */
    .progress :is(.w-slot > .v, .v [data-enter], .w-frame[data-enter] .w-thumb, .w-receipt[data-enter])[data-enter],
    .progress .w-frame[data-enter] .w-thumb { animation: plain-enter .38s var(--settle) both; }
    @media (prefers-reduced-motion: reduce) { .progress *, .progress { animation: none !important; transition: none !important; } }
    @keyframes plain-enter { from { opacity: 0; transform: translateY(3px) scale(.98); } }
    .system { align-self: center; font-size: 12px; color: var(--faint); text-align: center; max-width: 90%; padding: 8px 0; }
    .system.error { color: var(--danger); }
    /* Prompts waiting their turn hover over the composer rather than pushing
       it down the pane. The box you are typing in must not move because
       something you already sent is still queued, so the stack lifts off the
       top of the card, lined up with its sides and casting the same shadow. */
    .queued {
      position: absolute; left: var(--edge); right: var(--edge); bottom: 100%; z-index: 2;
      display: flex; flex-direction: column; gap: 4px;
      /* About five rows, then it scrolls: a long queue floating over a short
         pane would otherwise reach up past the mast and out of the card. */
      max-height: min(40vh, 190px); overflow-y: auto; overscroll-behavior: contain;
      /* Padding the scroller keeps it from cutting the rows' shadows off at
         its own edges; the negative margin puts the rows back on the card's. */
      padding: 6px; margin: 0 -6px;
    }
    .queued[hidden] { display: none; }
    .queued-bar { display: flex; align-items: center; align-self: flex-start; background: var(--paper-3); border: 1px solid var(--line); border-radius: 999px; padding: 1px; box-shadow: var(--shadow-rest); }
    .queued-bar[hidden] { display: none; }
    .queued-bar button { font: inherit; font-size: 11px; font-weight: 500; border: 0; background: none; color: var(--muted); padding: 3px 9px; border-radius: 999px; cursor: pointer; }
    .queued-bar button[aria-pressed="true"] { color: var(--ink); background: var(--card); box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 12%, transparent); }
    .queued-item { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 3px 4px 3px 6px; box-shadow: var(--shadow-rest); }
    .queued-dispatch { flex: none; font: inherit; font-size: 11px; font-weight: 500; color: var(--accent-ink); background: var(--paper-2); border: 1px solid var(--line); border-radius: 999px; padding: 1px 8px; cursor: pointer; }
    .queued-item[data-dispatch="interrupt"] .queued-dispatch { color: var(--caution); }
    .queued-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: text; border-radius: 6px; padding: 2px 4px; outline: none; }
    .queued-text[contenteditable] { white-space: normal; background: var(--paper-2); box-shadow: 0 0 0 1px var(--accent); color: var(--ink); }
    .queued-item button.dequeue { font: inherit; border: 0; background: none; color: var(--muted); width: 22px; height: 22px; border-radius: 6px; cursor: pointer; flex: none; }
    .queued-item button.dequeue:hover { background: var(--line); }
    /* The composer draws no strip of its own: the field is one floating card,
       and the log passes behind it (see .log). --edge is how far that card is
       held off the pane's sides, so the floating queue can line up with it;
       --foot is the space below. That stays: the drawer's launcher floats in
       the bottom-right corner of the page, and the send button is the last
       thing that should end up under it. */
    .composer { --edge: 10px; --foot: calc(var(--edge) + env(safe-area-inset-bottom, 0px)); position: relative; z-index: 1; flex: none; padding: 6px var(--edge) var(--foot); display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
    .composer > * { pointer-events: auto; }
    /* The settings under the field are words on the pane itself, so what
       passes behind them fades out first, the whole width of the pane. */
    .bar::before {
      content: ''; position: absolute; z-index: -1; inset: -34px calc(-1 * var(--edge)) calc(-1 * var(--foot)); pointer-events: none;
      background: linear-gradient(to bottom, transparent, var(--conv-surface, var(--paper)) 38px);
    }
    :host([data-chrome="callout"]) .bar::before { content: none; }
    .picker { display: flex; flex-flow: row nowrap; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); overflow: visible; flex: 0 0 auto; width: fit-content; max-width: 100%; min-width: 0; }
    .picker[hidden] { display: none; }
    /* The setup takes what the buttons leave, so a crowded picker folds its
       trailing segments into dropdowns instead of wrapping the bar. It may
       wrap — on a phone-width pane the pickers genuinely want their own line —
       but the saved setups and the Custom toggle wrap as one thing. Left to
       themselves they came apart under a squeeze, and Custom alone on a second
       row was a line of bar spent on a word: what should give there is the
       track, which has a ••• to fold into and a fitter that knows when. */
    .setup { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 1 1 0; min-width: 0; position: relative; z-index: 3; }
    .setup[hidden] { display: none; }
    .setup-row { display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; flex: 0 1 auto; min-width: 0; }
    .setup-row[data-wrap] { flex-wrap: wrap; }
    .setup-row:not(:has(> :not([hidden]))) { display: none; }
    .presets {
      display: inline-flex; flex-wrap: nowrap; align-items: center; gap: 0;
      flex: 0 1 auto; width: max-content; max-width: 100%; min-width: 0;
      position: relative; isolation: isolate;
      background: none; border: 0; border-radius: 0; padding: 0;
    }
    .presets[hidden] { display: none; }
    .preset { position: relative; display: inline-flex; align-items: center; cursor: pointer; margin: 0; z-index: 1; flex: none; }
    .preset input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; z-index: 2; }
    .preset span {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px;
      color: var(--muted); font-size: 11px; font-weight: 500; white-space: nowrap; position: relative; z-index: 1; pointer-events: none;
    }
    .preset input:checked + span { color: var(--ink); background: transparent; box-shadow: none; }
    .preset input:focus-visible + span { box-shadow: 0 0 0 3px var(--accent-soft); }
    .preset input:disabled + span { opacity: .45; cursor: default; }
    .preset .brand { width: 11px; height: 11px; flex: none; }
    .presets-more {
      appearance: none; border: 0; background: none; color: var(--ink);
      font: inherit; min-width: 28px; height: 22px; padding: 0 6px; border-radius: 7px;
      cursor: pointer; flex: none; display: inline-flex; align-items: center; justify-content: center;
      position: relative; z-index: 1;
    }
    .presets-more:not(.is-current) { width: 28px; }
    .presets-more:hover, .presets.is-open .presets-more { color: var(--ink); background: var(--paper-2); }
    .presets-more, .seg-current, .custom-toggle, .failover, .mode { transition: background-color .13s var(--snap), color .13s var(--snap); }
    .presets-more[hidden] { display: none; }
    .presets-more.is-current {
      width: auto; max-width: 100%; min-width: 0; height: auto;
      padding: 3px 6px; gap: 5px; color: var(--ink);
      background: none; box-shadow: none;
    }
    .presets-more.is-current::after {
      content: ''; width: 0; height: 0; flex: none;
      border-left: 3.5px solid transparent; border-right: 3.5px solid transparent;
      border-top: 4px solid var(--muted);
    }
    .presets-more span { display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: 11px; font-weight: 500; white-space: nowrap; padding: 0; background: none; border-radius: 0; box-shadow: none; width: auto; }
    .presets-more.is-current span { overflow: hidden; }
    .presets-more .brand { width: 11px; height: 11px; flex: none; }
    /* margin and color reset the popover UA sheet, which centres [popover] in
       the viewport with an auto margin and paints it in system colours. */
    .presets-menu {
      display: none; position: absolute; bottom: calc(100% + 6px); top: auto; right: 0; left: auto; z-index: 12;
      margin: 0; color: inherit; width: auto; height: auto;
      min-width: max(100%, 11rem); max-height: min(16rem, 45vh); overflow: auto; flex-direction: column; gap: 1px; padding: 5px;
      background: color-mix(in srgb, var(--card) 92%, transparent); border: 1px solid var(--line); border-radius: 14px;
      box-shadow: var(--shadow-lift); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      opacity: 0; transform: translateY(4px) scale(.96); transform-origin: 50% 100%;
      transition: opacity .12s var(--snap), transform .12s var(--snap), display .12s allow-discrete, overlay .12s allow-discrete;
    }
    .presets.is-open .presets-menu {
      display: flex; opacity: 1; transform: none;
      transition: opacity .15s var(--settle), transform .19s var(--settle), display .19s allow-discrete, overlay .19s allow-discrete;
    }
    @starting-style {
      .presets.is-open .presets-menu { opacity: 0; transform: translateY(4px) scale(.96); }
    }
    .presets-menu .preset { width: 100%; }
    .presets-menu .preset span {
      width: 100%; border-radius: 9px; padding: 7px 10px; justify-content: flex-start;
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .presets-menu input:checked + span { background: var(--paper-2); }
    /* The row under the pointer says so. The span is pointer-events: none so
       the radio underneath can take the click, which is why the hover is read
       off the label rather than the span. */
    .presets-menu .preset:hover input:not(:disabled) + span { background: var(--paper-2); color: var(--ink); }
    .presets-menu .preset:hover input:checked + span { background: var(--paper-3); }
    /* ⌃⌥ raises the same setups as a scrubber. A menu is for reading a list
       and picking out of it; this is for moving along one, which is what a
       held modifier and two arrows are. So it is a line with stops on it and
       the one you are on named above — the choice as a position, not as a
       row of options, and the same four names either way.
       Absolutely positioned pieces inside a flex track: the rail spans dot
       centre to dot centre, which is half a stop in from each end, and the
       knob and fill are moved in pixels off that same origin (paintScrub
       measures the track) so both animate on transform and width rather than
       on a calc nobody can interpolate. */
    .scrub {
      display: none; position: fixed; z-index: 13;
      margin: 0; color: inherit; width: auto; height: auto;
      flex-direction: column; gap: 7px; padding: 8px 12px 7px; overflow: visible;
      background: var(--card);
      border: 1px solid var(--line); border-radius: 11px;
      box-shadow: var(--shadow-rest);
      opacity: 0; transform: translateY(6px) scale(.94); transform-origin: 50% 100%;
      transition: opacity .12s var(--snap), transform .12s var(--snap), display .12s allow-discrete, overlay .12s allow-discrete;
    }
    .scrub.is-open {
      display: flex; opacity: 1; transform: none;
      transition: opacity .16s var(--settle), transform .22s var(--settle), display .22s allow-discrete, overlay .22s allow-discrete;
    }
    @starting-style {
      .scrub.is-open { opacity: 0; transform: translateY(6px) scale(.94); }
    }
    .scrub-now {
      display: flex; align-items: center; justify-content: center; gap: 5px;
      font-size: 11px; white-space: nowrap; line-height: 1.3;
    }
    .scrub-model { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--ink); }
    .scrub-model .brand { width: 11px; height: 11px; flex: none; }
    /* Effort has a colour, and the colour is the scale: grey at the bottom,
       through a true blue, into indigo, and out at a weighted purple. The
       word, the bars beside it and the word under each model name all read
       from the same five, so "how hard" is one thing you learn once. */
    .scrub {
      --e-low: #8a8a8a; --e-medium: #5b7fa6; --e-high: #2f6fd0;
      --e-xhigh: #4b3fbd; --e-max: #7b2fb8;
    }
    .scrub [data-at="low"] { --e: var(--e-low); --e-weight: 500; }
    .scrub [data-at="medium"] { --e: var(--e-medium); --e-weight: 500; }
    .scrub [data-at="high"] { --e: var(--e-high); --e-weight: 600; }
    .scrub [data-at="xhigh"] { --e: var(--e-xhigh); --e-weight: 600; }
    .scrub [data-at="max"] { --e: var(--e-max); --e-weight: 700; }
    /* Every word of the scale in one grid cell, so the cell is as wide as the
       longest of them whichever is showing and the model name beside it never
       moves — which is what it did when this was one span being rewritten.
       Both words are also on screen at the switch, so the one being replaced
       can sink out while the new one rises in. */
    .scrub-effort, .scrub-stop-effort { display: inline-grid; justify-items: center; align-items: center; }
    .scrub-effort[hidden], .scrub-stop-effort[hidden] { display: none; }
    .scrub-effort > i, .scrub-stop-effort > i {
      grid-area: 1 / 1; font-style: normal; white-space: nowrap;
      color: var(--e, var(--muted));
      /* The words that are not showing still size the cell, and they hold it
         at the heaviest weight on the scale. Bolder text is wider text, so
         without this the cell breathed by a pixel as the weight animated and
         the model name walked along with it. */
      font-weight: 700;
      opacity: 0; transform: translateY(3px);
      transition: opacity .16s var(--settle), transform .18s var(--settle),
        color .2s var(--snap), font-weight .2s var(--snap);
    }
    .scrub-effort > i.is-on, .scrub-stop-effort > i.is-on {
      opacity: 1; transform: none; font-weight: var(--e-weight, 500);
    }
    .scrub-stop-effort > i { font-size: 9px; }
    /* A stop you are not on still says what it is remembering, but quietly:
       at full strength a purple Max two stops away pulls harder than the
       choice you are actually making. */
    .scrub-stop-effort { opacity: .5; transition: opacity .16s var(--snap); }
    .scrub-stop.is-at .scrub-stop-effort { opacity: 1; }
    /* The second axis, said in the smallest thing that can say it: five bars,
       filled to where the effort is. Up and down are legible from a shape
       that already means more and less; a line of prose would be louder than
       the control. They light along their length rather than all at once. */
    .scrub-gauge { display: inline-flex; align-items: flex-end; gap: 1px; height: 11px; margin-left: 1px; }
    .scrub-gauge[hidden] { display: none; }
    .scrub-gauge > i {
      width: 2px; border-radius: 1px; background: var(--paper-3);
      transition: background-color .2s var(--snap) calc(var(--i, 0) * 22ms);
    }
    .scrub-gauge > i.is-on { background: var(--e, var(--accent-ink)); }
    .scrub-track { position: relative; display: flex; align-items: flex-start; min-width: 198px; }
    .scrub-rail, .scrub-fill { position: absolute; top: 2px; height: 2px; border-radius: 2px; left: calc(50% / var(--n)); }
    .scrub-rail { right: calc(50% / var(--n)); background: var(--paper-3); }
    .scrub-fill { width: 0; background: var(--accent); transition: width .24s var(--settle); }
    .scrub-knob {
      position: absolute; top: -1px; left: calc(50% / var(--n)); margin-left: -3px;
      width: 6px; height: 6px; border-radius: 999px; background: var(--ink);
      box-shadow: 0 0 0 2.5px var(--card);
      transition: transform .24s var(--settle);
    }
    .scrub-stop { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 0 3px; }
    .scrub-dot { width: 4px; height: 4px; margin-top: 1px; border-radius: 999px; background: var(--paper-3); transition: background-color .16s var(--snap); }
    /* The knob is standing on it. */
    .scrub-stop.is-at .scrub-dot { background: transparent; }
    .scrub-name { font-size: 10px; font-weight: 500; color: var(--faint); white-space: nowrap; transition: color .16s var(--snap); }
    .scrub-stop.is-at .scrub-name { color: var(--ink); }
    .keytip {
      display: none; position: fixed; z-index: 14;
      margin: 0; width: auto; height: auto; overflow: visible;
      padding: 4px 8px; border: 1px solid var(--line); border-radius: 7px;
      background: var(--card); color: var(--muted); box-shadow: var(--shadow-rest);
      font-size: 10px; font-weight: 500; white-space: nowrap; pointer-events: none;
      text-align: left;
      opacity: 0; transform: translateY(3px); transform-origin: 50% 100%;
      transition: opacity .1s var(--snap), transform .1s var(--snap), display .1s allow-discrete, overlay .1s allow-discrete;
    }
    /* A tip that names a mode wants its second line, so newlines survive —
       and a tip is still never wide enough to wrap on its own. */
    .keytip.is-multi { white-space: pre-line; }
    .keytip.is-open {
      display: block; opacity: 1; transform: none;
      transition: opacity .14s var(--settle), transform .14s var(--settle), display .14s allow-discrete, overlay .14s allow-discrete;
    }
    @starting-style {
      .keytip.is-open { opacity: 0; transform: translateY(3px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .scrub, .scrub.is-open { transition: none; transform: none; }
      .scrub-fill, .scrub-knob { transition: none; }
      .keytip, .keytip.is-open { transition: none; transform: none; }
    }
    .custom-toggle {
      appearance: none; border: 0; background: none; color: var(--muted);
      font: inherit; font-size: 11px; font-weight: 500; padding: 3px 6px; border-radius: 7px; cursor: pointer; flex: none;
    }
    .custom-toggle:hover { color: var(--ink); background: var(--paper-2); }
    .custom-toggle[aria-expanded="true"] { color: var(--ink); background: var(--paper-2); }
    .custom-toggle[hidden] { display: none; }
    /* Nothing is a capsule any more, so there is no capsule to slide inside. */
    .seg-thumb { display: none; }
    /* The settings strip. Now that the send button is not standing in it, the
       bar owns its whole width honestly: setups from the left edge, mode at
       the right. The hairline that used to run above it is gone with the one
       over the composer — being outside the card is what says these configure
       the next turn rather than belonging to the message, and a rule under a
       floating card only puts it back on a shelf. */
    .bar {
      position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      min-height: 28px; min-width: 0;
      padding: 6px 0 0;
    }
    /* Nothing to configure — no provider, no modes — so there is no strip and
       no rule floating under the message. */
    .bar:not(:has(> :not([hidden]):not(.bar-space))) { display: none; }
    /* Everything after the spacer is the send end of the bar. On one row the
       setup already pushes it to the right edge; on the second row a wrapped
       setup leaves behind, the spacer is what holds it there. */
    .bar-space { flex: 0 0 0; min-width: 0; }
    .bar[data-wrap] .setup { flex-basis: 100%; }
    .bar[data-wrap] .bar-space { flex: 1 1 0; }
    /* Pinned to the setup's first row rather than centred against it: when
       Custom opens a second row of pickers, a centred label floats in the
       gutter beside them instead of sitting on a line with anything. The 2px
       is what centres it against a single row, so one rule serves both. */
    .mode { flex: none; align-self: flex-start; margin-top: 2px; font: inherit; font-size: 11px; font-weight: 500; color: var(--accent-ink); background: none; border: 0; padding: 3px 6px; border-radius: 999px; cursor: pointer; }
    /* Two modes, drawn rather than named. "Auto" read as the Auto permission
       mode standing in the wrong row, and a bordered capsule made the quietest
       setting in the strip the loudest thing in it. So it borrows the preset
       overflow's borderless 22px slot: a baton handed to the next CLI, or a
       pause. The glyph says which mode is on; the hover tip says its name. */
    .failover {
      appearance: none; border: 0; background: none; color: var(--muted);
      flex: none; align-self: center; margin: 0; font: inherit;
      min-width: 22px; height: 22px; padding: 0 4px; border-radius: 7px; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    }
    .failover:hover { color: var(--ink); background: var(--paper-2); }
    .failover-mark { display: inline-flex; flex: none; }
    .failover svg { display: block; flex: none; }
    /* Its neighbour and its twin: how much of the work to show, drawn — three
       dots for the stops, a prompt for the steps — with its name in the tip. */
    .detail {
      appearance: none; border: 0; background: none; color: var(--muted);
      flex: none; align-self: center; margin: 0; font: inherit;
      min-width: 22px; height: 22px; padding: 0 4px; border-radius: 7px; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .detail:hover { color: var(--ink); background: var(--paper-2); }
    .detail-mark { display: inline-flex; flex: none; }
    .detail svg { display: block; flex: none; }
    .detail-word { display: none; font-size: 11px; font-weight: 500; }
    /* The word rides along only where nothing can be hovered to ask: the phone
       sheet has the room, and a bare glyph there names nothing. */
    .failover-word { display: none; font-size: 11px; font-weight: 500; }
    .usage-note {
      margin: 0 0 8px; padding: 12px; border: 1px solid var(--line); border-radius: 10px;
      background: var(--paper); color: var(--ink); font-size: 12px; line-height: 1.4;
    }
    .usage-note[hidden] { display: none; }
    .usage-note p { margin: 0 0 10px; }
    .usage-note .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .usage-note button {
      height: 28px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--ink);
      background: var(--ink); color: var(--paper); font: inherit; font-size: 12px; cursor: pointer;
    }
    .usage-note button.quiet { background: transparent; color: var(--ink); }
    .mode:hover { color: var(--ink); background: var(--paper-2); }
    .mode[hidden] { display: none; }
    .dispatch[hidden] { display: none; }
    .seg { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex: none; align-items: center; position: relative; }
    .seg legend {
      position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0;
    }
    /* The settings bar is a line of words, not a row of capsules. Marble's
       chrome had a fill, a border and a radius on every control in it, so five
       rarely-touched choices carried more weight than the prompt above them.
       What is left is the label, its state, and a chevron where there is more.
       The fills come back only where a control has to look pressable in place:
       the Custom toggle when it is open, and the send button when it is armed. */
    .seg-opts {
      display: flex; flex-wrap: nowrap; gap: 0; flex: none; position: relative; isolation: isolate;
      background: none; border: 0; border-radius: 0; padding: 0;
    }
    /* This element is two things: the segmented row you see when the picker
       has room, and the sheet it folds into when it does not. Only the sheet
       is ever raised, but the popover attribute is on it either way — so the
       row has to undo the [popover] UA sheet in full. Left alone it is a
       fixed, centred, bordered box in system colours, taken out of flow,
       which is what stopped fitPicker from ever seeing the picker overflow.
       The is-drop rules further down put the sheet's own box back. */
    .seg-menu {
      display: flex; flex-wrap: nowrap; gap: 0;
      position: static; inset: auto; margin: 0; padding: 0; border: 0;
      width: auto; height: auto; overflow: visible; background: none; color: inherit;
    }
    .seg-current {
      display: none; appearance: none; border: 0; background: none; color: var(--ink);
      padding: 3px 6px; border-radius: 7px; font: inherit; font-size: 11px; font-weight: 500;
      cursor: pointer; align-items: center; gap: 5px;
    }
    .seg-current:hover, .seg-opts.is-open .seg-current { background: var(--paper-2); }
    .seg-current::after {
      content: ''; width: 0; height: 0;
      border-left: 3.5px solid transparent; border-right: 3.5px solid transparent;
      border-top: 4px solid var(--muted);
    }
    .seg-opts.is-drop { overflow: visible; padding: 1px; }
    .seg-opts.is-drop .seg-current { display: inline-flex; }
    /* A sheet is a thing that arrives, not a thing that blinks on: it grows a
       little out of the control that opened it (floatMenu sets the origin)
       and shrinks back into it on the way out, a touch quicker than it came.
       Transitioning display itself is what lets a display: none menu animate
       at all, and @starting-style is the state it enters from; a browser with
       neither still shows and hides it, which is where this started. */
    .seg-opts.is-drop .seg-menu {
      display: none; position: absolute; bottom: calc(100% + 6px); top: auto; left: 0; right: auto; z-index: 12;
      margin: 0; color: inherit;
      min-width: max(100%, 10.5rem); max-height: min(16rem, 45vh); overflow: auto; flex-direction: column; gap: 1px; padding: 5px;
      background: color-mix(in srgb, var(--card) 92%, transparent); border: 1px solid var(--line); border-radius: 14px;
      box-shadow: var(--shadow-lift); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
      opacity: 0; transform: translateY(4px) scale(.96); transform-origin: 50% 100%;
      transition: opacity .12s var(--snap), transform .12s var(--snap), display .12s allow-discrete, overlay .12s allow-discrete;
    }
    .seg:last-child .seg-opts.is-drop .seg-menu { left: auto; right: 0; }
    .seg-opts.is-drop.is-open .seg-menu {
      display: flex; opacity: 1; transform: none;
      transition: opacity .15s var(--settle), transform .19s var(--settle), display .19s allow-discrete, overlay .19s allow-discrete;
    }
    @starting-style {
      .seg-opts.is-drop.is-open .seg-menu { opacity: 0; transform: translateY(4px) scale(.96); }
    }
    /* Nothing should crawl for someone who asked it not to: the sheet still
       opens and closes, it just does it on one frame. */
    @media (prefers-reduced-motion: reduce) {
      .seg-opts.is-drop .seg-menu, .seg-opts.is-drop.is-open .seg-menu,
      .presets-menu, .presets.is-open .presets-menu { transition: none; transform: none; }
    }
    .seg-opts.is-drop .seg-menu label { width: 100%; }
    .seg-opts.is-drop .seg-menu span {
      width: 100%; border-radius: 9px; padding: 7px 10px; justify-content: space-between;
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .seg-opts.is-drop input:checked + span::after {
      content: ''; width: 5px; height: 9px; margin-right: 2px;
      border-right: 1.6px solid var(--ink); border-bottom: 1.6px solid var(--ink);
      transform: rotate(45deg) translate(-1px, -1px);
    }
    .seg-opts label { position: relative; display: inline-flex; align-items: center; cursor: pointer; margin: 0; z-index: 1; }
    .seg-opts input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; z-index: 2; }
    .seg-opts span {
      display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
      border: 0; background: transparent; color: var(--muted); font-size: 11px; font-weight: 500; white-space: nowrap;
      position: relative; z-index: 1; pointer-events: none;
    }
    /* With no sliding capsule behind it, the chosen segment says so in the
       type: full ink against its muted neighbours, and a shade heavier. */
    .seg-opts input:checked + span { color: var(--ink); background: transparent; box-shadow: none; font-weight: 600; }
    .seg-opts.is-drop .seg-thumb { display: none; }
    .seg-opts.is-drop input:checked + span { box-shadow: none; background: var(--paper-2); }
    .seg-opts.is-drop .seg-menu label:hover input:not(:disabled) + span { background: var(--paper-2); color: var(--ink); }
    .seg-opts.is-drop .seg-menu label:hover input:checked + span { background: var(--paper-3); }
    .seg-opts input:focus-visible + span { box-shadow: 0 0 0 3px var(--accent-soft); }
    .seg-opts input:disabled + span { opacity: .45; cursor: default; }
    /* The plan an account is on (Personal: Ultra or Max), small beside its
       name. On the chosen account it is also the switch to the other plan. */
    .seg-opts span.seg-tag, .seg-opts.is-drop .seg-menu span.seg-tag {
      width: auto; margin: 0 0 0 5px; padding: 1px 5px; border-radius: 5px;
      font-size: 9.5px; font-weight: 600; letter-spacing: .02em; line-height: 1.3;
      background: var(--paper-2); color: var(--muted);
      transition: background-color .13s var(--snap), color .13s var(--snap);
    }
    .seg-opts input:checked + span .seg-tag, .seg-current .seg-tag { background: var(--paper-3); color: var(--ink); }
    .seg-opts label:hover input:checked + span .seg-tag { background: var(--line); }
    .seg-opts.is-drop .seg-menu span:has(> .seg-tag) { justify-content: flex-start; }
    .seg-opts.is-drop .seg-menu span:has(> .seg-tag)::after { margin-left: auto; }
    .seg[hidden] { display: none; }
    .slash { max-height: 12rem; overflow: auto; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-lift); padding: 4px; }
    .slash[hidden] { display: none; }
    .slash button { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; font: inherit; text-align: left; color: var(--ink); background: none; border: 0; border-radius: 8px; padding: 6px 8px; cursor: pointer; }
    .slash button[aria-selected="true"], .slash button:hover { background: var(--accent-soft); }
    .slash button small { color: var(--faint); font-size: 11px; }
    /* A chip in the text: a pasted thing, or the document the message is
       about. Non-editable, so the caret steps over it and Backspace takes it
       out whole. */
    /* Every chip is the same object whatever it carries. An inline-flex box
       takes its baseline from its first item, so a chip holding a thumbnail
       took it from the image and one holding words took it from the words —
       two chips on the same line of prose, five pixels apart in height and ten
       apart in position. A fixed height and vertical-align: middle make the
       box's alignment a property of the chip rather than of its contents. */
    .ichip {
      display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
      height: 20px; box-sizing: border-box; vertical-align: middle;
      margin: 0 1px; padding: 0 4px 0 6px; border-radius: 999px;
      font-size: 12px; font-weight: 500; line-height: 1; color: var(--muted);
      background: var(--paper-2); border: 1px solid var(--line); cursor: pointer; user-select: none;
      transition: border-color 160ms var(--settle), background 160ms var(--settle);
    }
    .ichip:hover { border-color: var(--accent); background: var(--card); }
    /* Inside the chip's height, not setting it. */
    .ichip-shot { width: 14px; height: 14px; border-radius: 4px; object-fit: cover; background: var(--paper-3); flex: none; margin-left: -2px; }
    /* What stands in for a thumbnail that has no source to load, or whose blob
       went away with the page that made it. An <img> with an empty src resolves
       to the document and paints the browser's broken-image glyph, which is
       how a restored draft came back showing a torn page. */
    .ichip-mark { width: 14px; height: 14px; border-radius: 4px; flex: none; margin-left: -2px; background: var(--paper-3); display: grid; place-items: center; color: var(--faint); }
    .ichip-mark svg { width: 9px; height: 9px; }
    .ichip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* A deck still being made: the chip is there, and says so in fainter words. */
    .ichip[data-busy] { cursor: default; }
    .ichip[data-busy] .ichip-name { color: var(--faint); }
    .ichip-clear { font: inherit; font-size: 12px; border: 0; background: none; color: var(--faint); width: 15px; height: 15px; border-radius: 50%; cursor: pointer; line-height: 1; padding: 0; flex: none; display: grid; place-items: center; }
    .ichip-clear:hover { background: var(--line); color: var(--ink); }
    /* The one thing the document pill said that the pane's bar does not: that
       the next turn carries a selection, and that you can decide it should not. */
    .selection { display: inline-flex; align-items: center; gap: 1px; flex: none; height: 22px; padding: 0 2px 0 6px; border-radius: 7px; font-size: 11px; font-weight: 500; color: var(--accent-ink); background: none; }
    .selection:hover { background: var(--paper-2); }
    .selection[hidden] { display: none; }
    .selection-clear { font: inherit; font-size: 12px; border: 0; background: none; color: inherit; width: 15px; height: 15px; border-radius: 50%; cursor: pointer; line-height: 1; padding: 0; opacity: .7; display: grid; place-items: center; }
    .selection-clear:hover { opacity: 1; background: color-mix(in srgb, var(--accent) 35%, transparent); }
    /* Two registers, not three strips. The message — what you attached, the
       document it is about, the words, and the button that sends them — is one
       field. What the next turn is configured with is a strip under it. The
       scale below is what says so: 4px inside a group, and the card's own edge
       where the meaning changes. Everything used to be 4–6px, so nothing
       grouped and the box had to do the separating itself. */
    .row {
      --sp-1: 4px; --sp-2: 0px;
      display: flex; flex-direction: column; align-items: stretch;
      background: none; border: 0; border-radius: 0; padding: 0;
    }
    /* The send button holds the end of the last line rather than living in the
       toolbar. In the toolbar it made the strip impossible to balance: crushed
       against five setups in a narrow pane, stranded past a wide gap in a wide
       one. Here it is where the sentence ends. */
    /* The message is a card that floats on the pane: rounded, held off its
       sides, lifted just enough to throw a shadow. The settings stay on the
       floor under it — outside the card is what tells you they belong to the
       next turn and not to what you are writing.
       Two things used to make the box look top-heavy, both of them space that
       only existed above the text. The grid keeps its chips row even when
       there are no chips, so its row-gap was 6px of nothing over every line
       ever typed; the gap is the chips' margin now, and it goes when they do.
       And the editor was shorter than the send button beside it, so ending the
       row bottom-aligned pushed the text down off its own padding — a
       min-height the size of that button is what makes the two sides match. */
    .field {
      display: grid; grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "chips chips" "editor commit";
      align-items: end; column-gap: var(--sp-1); row-gap: 0;
      padding: 8px 10px;
      background: var(--card); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: var(--shadow-rest);
      transition: border-color 160ms var(--settle), box-shadow 160ms var(--settle);
    }
    /* Glass only while something is passing behind it (data-over, set as the
       log scrolls): over nothing it is a grey card that costs a blur every
       frame. A room of tiles is a dozen fields at once, and a callout's log
       stops above its field: neither is worth one. */
    @media not (prefers-reduced-transparency: reduce) {
      :host(:not([data-chrome="tile"], [data-chrome="callout"])) .composer[data-over] .field {
        background: color-mix(in srgb, var(--card) 78%, transparent);
        -webkit-backdrop-filter: blur(20px) saturate(160%); backdrop-filter: blur(20px) saturate(160%);
      }
    }
    /* Where the caret is, said quietly. */
    .field:focus-within { border-color: color-mix(in srgb, var(--accent) 55%, var(--line)); }
    .chips { grid-area: chips; display: flex; flex-wrap: wrap; gap: var(--sp-1); margin-bottom: 6px; }
    .chips[hidden] { display: none; }
    .commit { grid-area: commit; display: flex; align-items: center; gap: var(--sp-1); }
    .chip-remove { font: inherit; border: 0; background: none; color: inherit; opacity: .55; width: 16px; height: 16px; border-radius: 50%; cursor: pointer; line-height: 1; padding: 0; }
    .chip-remove:hover { opacity: 1; background: color-mix(in srgb, currentColor 12%, transparent); }
    .editor {
      grid-area: editor; min-width: 0; font: inherit; color: var(--ink); outline: none;
      max-height: 160px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere;
      /* As tall as the send button, so one line of type sits on the middle of
         the card instead of at the bottom of a taller row. */
      box-sizing: border-box; min-height: 28px; padding: 3px 0;
      /* The parts nobody draws still belong to the design. */
      caret-color: var(--accent-ink);
    }
    .editor ::selection, .editor::selection { background: var(--accent-soft); color: var(--ink); }
    /* A placeholder is read, so it clears 4.5:1 rather than sitting at the
       faint tone the rest of the chrome uses for marks you only glance at. */
    .editor[data-empty]::after { content: attr(data-placeholder); color: var(--placeholder, var(--muted)); pointer-events: none; }
    .editor ul, .editor ol { margin: 2px 0; padding-left: 1.25em; }
    .editor li { margin: 0; }
    .send, .stop {
      flex: none; width: 28px; height: 28px; border-radius: 50%; border: 0; cursor: pointer;
      display: grid; place-items: center;
      transition: background-color 180ms var(--settle), color 180ms var(--settle),
        box-shadow 180ms var(--settle);
    }
    /* Nothing to send yet, so the button is only an outline. When there is, it
       fills — the state change is the affordance, and it means the muted disc
       that used to read as disabled while it was live is gone. Pressing shifts
       the fill and never the geometry: a control that pops under the finger
       moves something the person did not move. */
    .send { background: none; color: var(--faint); box-shadow: inset 0 0 0 1px var(--line); }
    .send:disabled { cursor: default; }
    .send:not(:disabled) { background: var(--ink); color: var(--paper); box-shadow: none; }
    .send:not(:disabled):hover { background: color-mix(in srgb, var(--ink) 82%, var(--paper)); }
    .send:not(:disabled):active { background: color-mix(in srgb, var(--ink) 68%, var(--paper)); }
    .stop { background: var(--paper-2); color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }
    .stop:hover { background: var(--paper-3); }
    .stop[hidden] { display: none; }

    /* Talk: the microphone left of Send. Drawn like Stop beside it, without
       the disc: it is a way in, not a state. While it listens it is the cross
       that throws the clip away. Nothing on it moves at rest. */
    .talk {
      flex: none; width: 28px; height: 28px; border-radius: 50%; border: 0; cursor: pointer;
      display: grid; place-items: center; background: none; color: var(--muted); padding: 0;
      transition: background-color 180ms var(--settle), color 180ms var(--settle);
    }
    .talk:hover { background: var(--paper-3); color: var(--ink); }
    .talk:active { background: color-mix(in srgb, var(--ink) 12%, var(--paper-3)); }
    .talk[hidden] { display: none; }
    .talk > span { display: grid; place-items: center; }
    .talk .talk-cancel { display: none; }
    .composer:is([data-voice="listening"], [data-voice="writing"]) .talk .talk-mic { display: none; }
    .composer:is([data-voice="listening"], [data-voice="writing"]) .talk .talk-cancel { display: grid; }
    /* Listening, and writing it down, stand where the words will land, at
       the box's own height. The trace is the one moving thing, and only while
       there is sound to draw. */
    .voice-line {
      grid-area: editor; min-width: 0; box-sizing: border-box; min-height: 28px; padding: 3px 0;
      display: flex; align-items: center; gap: 8px; color: var(--muted); font-weight: 500; cursor: text;
    }
    .voice-line[hidden] { display: none; }
    .composer:is([data-voice="listening"], [data-voice="writing"], [data-voice="error"]) .editor { visibility: hidden; }
    .voice-word { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .voice-trace { flex: none; width: 56px; height: 16px; color: var(--ink); overflow: visible; }
    .voice-line:not([data-state="listening"]) .voice-trace { display: none; }
    .voice-line[data-state="error"] { color: var(--danger); font-weight: 400; cursor: default; }
    .voice-line[data-state="error"] .voice-word { white-space: normal; }
    .voice-retry, .voice-stop, .read-aloud {
      flex: none; font: inherit; color: var(--accent-ink); background: none; border: 0;
      padding: 2px 6px; border-radius: 6px; cursor: pointer;
    }
    .voice-retry:hover, .voice-stop:hover, .read-aloud:hover { background: var(--accent-soft); }
    .voice-retry[hidden] { display: none; }
    /* Speaking is said in the bar of words under the box, so the box stays
       free to type the next thing. */
    .voice-speaking { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--muted); }
    .voice-speaking[hidden] { display: none; }
    .voice-speaking .voice-trace { width: 36px; height: 12px; }
    /* A prompt that was said, not typed. */
    .msg-said { margin-top: 4px; font-size: 12px; font-weight: 400; color: var(--muted); white-space: normal; }
    /* Read aloud, under a reply: shown on the latest, and on any other when
       the pointer or focus is in it. A finger has no hover, so it always is. */
    .msg-acts { margin: 4px 0 0 -6px; font-size: 12px; visibility: hidden; user-select: none; }
    .msg.agent:hover > .msg-acts, .msg.agent:focus-within > .msg-acts, .msg.agent[data-latest] > .msg-acts { visibility: visible; }
    @media (hover: none) { .msg-acts { visibility: visible; } }
    .log[data-voice-off] .msg-acts { display: none; }

    /* The card a pasted thing opens into (the peek), and the fallback strip
       for an old message whose text has no token for its block. */
    .attach {
      display: block; width: 172px; padding: 0; overflow: hidden;
      font: inherit; text-align: left; color: var(--ink);
      background: var(--paper-2); border: 1px solid var(--line); border-radius: 10px;
      cursor: pointer;
      transition: border-color 160ms var(--settle), box-shadow 160ms var(--settle), background 160ms var(--settle);
    }
    .attach:hover, .attach:focus-visible { border-color: var(--accent); box-shadow: var(--shadow-lift); outline: none; }
    /* Pressed is a shade, never a scale: nothing in this composer pops. */
    .attach:active { background: var(--paper-3); }
    .attach[data-kind="image"] { width: 124px; }
    .attach-head { display: flex; align-items: baseline; gap: 5px; padding: 7px 9px 0; }
    .attach-name { font-size: 11.5px; font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .attach-meta { flex: none; font-size: 10.5px; color: var(--faint); font-variant-numeric: tabular-nums; }
    .attach-peek {
      display: block; height: 42px; overflow: hidden; padding: 4px 9px 8px;
      font: 10px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--muted); white-space: pre;
      -webkit-mask-image: linear-gradient(to bottom, #000 45%, transparent);
      mask-image: linear-gradient(to bottom, #000 45%, transparent);
    }
    .attach-shot { display: block; width: 100%; height: 76px; object-fit: cover; background: var(--paper-3); }
    /* Opening a card does not take you anywhere: the whole of it unfolds
       above the box you were typing in, and Escape puts it back. */
    .peek {
      display: flex; flex-direction: column; gap: 6px; max-height: 42vh;
      padding: 8px 10px; background: var(--card);
      border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-lift);
    }
    .peek[hidden] { display: none; }
    .peek-head { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--faint); }
    .peek-title { color: var(--ink); font-weight: 500; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .peek-close {
      margin-left: auto; flex: none; width: 22px; height: 22px; padding: 0; line-height: 1;
      font: inherit; color: var(--muted); background: none; border: 0; border-radius: 6px; cursor: pointer;
    }
    .peek-close:hover, .peek-close:focus-visible { background: var(--paper-2); color: var(--ink); outline: none; }
    .peek-body {
      margin: 0; overflow: auto; overscroll-behavior: contain;
      font: 11.5px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere;
    }
    .peek-body img { display: block; max-width: 100%; border-radius: 8px; }

    /* Dragging an image over the composer says where it will land. */
    .composer.is-dropping .field { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .msg.me .attachments { margin-bottom: 6px; }
    .msg.me .attach { background: var(--card); }
    .msg-text { display: block; }
    .msg.me .msg-text { white-space: normal; }
    .msg.me .msg-text p { margin: 0 0 .4em; } .msg.me .msg-text p:last-child { margin-bottom: 0; }
    .msg.me .msg-text ul, .msg.me .msg-text ol { margin: .2em 0 .4em; padding-left: 1.25em; }
    .msg.me .attachments { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }

    /* A run of finished calls folds to one line: how many, of what kind,
       touching what. The row still running stays out, under it. */
    .choice-ask { display: grid; gap: 3px; margin: -4px 0 10px; padding: 8px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
    .choice-ask button { display: grid; grid-template-columns: 22px 1fr; column-gap: 8px; align-items: baseline; text-align: left; font: inherit; font-size: 12.5px; padding: 5px 8px; border: 1px solid transparent; border-radius: 8px; background: none; color: inherit; cursor: pointer; }
    .choice-ask button:hover, .choice-ask button:focus-visible { background: var(--paper-2); outline: none; }
    .choice-ask button[aria-checked="true"] { border-color: var(--accent-ink); background: color-mix(in srgb, var(--accent-ink) 10%, transparent); }
    .choice-ask kbd { font: 11px/1.4 inherit; color: var(--faint); text-align: center; border: 1px solid var(--line); border-radius: 4px; }
    .choice-ask b { font-weight: 500; }
    .choice-ask .choice-send { display: inline-flex; justify-self: start; grid-template-columns: none; margin-top: 4px; padding: 4px 10px; border-color: var(--line); }
    .tool-group { display: flex; flex-direction: column; margin: 1px 0; }
    .tool-group-head {
      display: flex; align-items: baseline; gap: 8px; min-width: 0; width: 100%;
      font: inherit; font-size: 12.5px; color: var(--muted); text-align: left;
      background: none; border: 0; padding: 1px 2px; border-radius: 6px; cursor: pointer;
    }
    .tool-group-head::before { content: ''; flex: none; width: 0; height: 0; border-top: 4px solid transparent; border-bottom: 4px solid transparent; border-left: 5px solid var(--faint); transform: translateY(-1px); transition: transform 120ms var(--settle); }
    .tool-group[data-open="true"] .tool-group-head::before { transform: rotate(90deg) translateX(-1px); }
    .tool-group-head:hover { background: var(--paper-2); color: var(--ink); }
    .tool-group-count { flex: none; color: var(--ink); font-weight: 500; }
    .tool-group-kinds { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tool-group-body { display: flex; flex-direction: column; padding-left: 13px; }
    .tool-group-body[hidden] { display: none; }

    /* ----------------------------------------------------------- the phone
       Last in the sheet because every rule here overrides one above it. A
       phone is one conversation, full screen, under a topbar that is already
       the conversation's header: the title, the status and the ⋯ are up
       there. So the mast keeps only what the topbar has no room for — where
       the work lands, what it runs as, who else is in there — on one 36px
       line, and the composer's settings fold into a single chip. */
    :host([data-chrome="phone"]) .mast {
      flex-direction: row; align-items: center; gap: 8px;
      box-sizing: border-box; min-height: 36px; max-height: 36px; padding: 4px 14px;
    }
    /* The title is in the topbar. Two of them is one too many. */
    :host([data-chrome="phone"]) .heading { display: none; }
    :host([data-chrome="phone"]) .mast-meta { flex: 1 1 auto; flex-wrap: nowrap; gap: 8px; }
    :host([data-chrome="phone"]) .tags { flex-wrap: nowrap; overflow: hidden; }
    :host([data-chrome="phone"]) .zone-jump { align-self: center; flex: none; max-width: 40%; margin-top: 0; }
    /* 44pt of thumb on a line of 13px type: the padding is the target and the
       negative margin hands the height back to the row, so the mast is still
       one 36px line and the link is still something a finger can hit. */
    :host([data-chrome="phone"]) .target-jump {
      box-sizing: border-box; min-height: 44px; font-size: 13px;
      padding: 0 8px; margin: -8px -8px;
    }
    /* "Also working here: 3 — a, b, c" wraps to two lines and is most of the
       mast. The count is the fact; the names are a tap away, in the page's own
       sheet, because the page is what can open one of them. */
    :host([data-chrome="phone"]) .mast .also {
      flex: none; display: inline-flex; align-items: center; box-sizing: border-box;
      min-height: 44px; padding: 0 2px; margin: -8px 0; cursor: pointer;
    }
    :host([data-chrome="phone"]) .mast .also[hidden] { display: none; }
    :host([data-chrome="phone"]) .also-long { display: none; }
    :host([data-chrome="phone"]) .also-short {
      display: inline-flex; align-items: center; height: 22px; padding: 0 9px;
      border-radius: 999px; background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line);
      color: var(--muted); font-size: 11.5px; font-weight: 500; white-space: nowrap;
    }
    :host([data-chrome="phone"]) .also:active .also-short { background: var(--paper-3); transition: background-color 100ms ease-out; }
    /* The setup row is a line of 21px words; a thumb cannot hit any of them.
       It folds into one chip that says what this turn will run as, and comes
       back as a sheet when you tap it. */
    :host([data-chrome="phone"]) .bar > .setup, :host([data-chrome="phone"]) .bar > .mode { display: none; }
    /* A 40pt chip in a 44pt target: the weight the eye wants and the box a
       thumb needs are not the same rectangle. */
    :host([data-chrome="phone"]) .setup-chip {
      order: -1; display: inline-flex; align-items: center;
      flex: 0 1 auto; min-width: 0; max-width: 72%;
      box-sizing: border-box; height: 44px; padding: 0; margin: 0;
      appearance: none; border: 0; background: none; box-shadow: none; cursor: pointer;
      font: inherit; font-size: 14px; font-weight: 500; color: var(--muted);
    }
    :host([data-chrome="phone"]) .setup-chip-what {
      display: block; box-sizing: border-box; height: 40px; line-height: 40px; padding: 0 14px;
      border-radius: 999px; background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line);
    }
    :host([data-chrome="phone"]) .setup-chip:active .setup-chip-what { background: var(--paper-3); transition: background-color 100ms ease-out; }
    .setup-chip { display: none; }
    .setup-chip[hidden] { display: none; }
    .setup-chip-what { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    /* 44 × 44 of target around a 32px disc: the geometry a finger needs and
       the weight the eye wants are not the same box. */
    :host([data-chrome="phone"]) .send, :host([data-chrome="phone"]) .stop {
      position: relative; width: 44px; height: 44px; background: none; box-shadow: none;
    }
    :host([data-chrome="phone"]) .send::before, :host([data-chrome="phone"]) .stop::before {
      content: ''; position: absolute; left: 6px; top: 6px; width: 32px; height: 32px;
      border-radius: 50%; transition: background-color 180ms var(--settle), box-shadow 180ms var(--settle);
    }
    :host([data-chrome="phone"]) .send > *, :host([data-chrome="phone"]) .stop > * { position: relative; z-index: 1; }
    :host([data-chrome="phone"]) .send::before { box-shadow: inset 0 0 0 1px var(--line); }
    :host([data-chrome="phone"]) .send:not(:disabled) { background: none; }
    :host([data-chrome="phone"]) .send:not(:disabled)::before { background: var(--ink); box-shadow: none; }
    :host([data-chrome="phone"]) .send:not(:disabled):active::before { background: color-mix(in srgb, var(--ink) 68%, var(--paper)); }
    :host([data-chrome="phone"]) .stop { background: none; }
    :host([data-chrome="phone"]) .stop::before { background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line); }
    :host([data-chrome="phone"]) .stop:active::before { background: var(--paper-3); }
    :host([data-chrome="phone"]) .commit { gap: 2px; }

    :host([data-chrome="phone"]) .talk { position: relative; width: 44px; height: 44px; }
    :host([data-chrome="phone"]) .talk, :host([data-chrome="phone"]) .talk:hover, :host([data-chrome="phone"]) .talk:active { background: none; }
    :host([data-chrome="phone"]) .talk::before {
      content: ''; position: absolute; left: 6px; top: 6px; width: 32px; height: 32px;
      border-radius: 50%; transition: background-color 180ms var(--settle);
    }
    :host([data-chrome="phone"]) .talk > * { position: relative; z-index: 1; }
    :host([data-chrome="phone"]) .talk:active::before { background: var(--paper-3); }
    /* As in Messages: the microphone stands where Send will, until there are
       words to send. Listening, Send is back, to send what was said. */
    :host([data-chrome="phone"]) .composer[data-talk]:not([data-words]):not([data-voice="listening"]) .send { display: none; }
    :host([data-chrome="phone"]) .composer[data-words]:not([data-voice]) .talk { display: none; }
    :host([data-chrome="phone"]) .voice-line { min-height: 44px; font-size: 17px; padding: 10px 0; }
    /* A finger's worth of target for the words that act. */
    :host([data-chrome="phone"]) .voice-speaking { font-size: 14px; }
    :host([data-chrome="phone"]) :is(.voice-stop, .voice-retry, .read-aloud) { min-height: 44px; padding: 0 10px; font-size: 14px; }
    :host([data-chrome="phone"]) .editor { min-height: 44px; font-size: 17px; padding: 10px 0; }
    :host([data-chrome="phone"]) .attach { min-height: 44px; }
    /* The sheet the chip opens. It is inside the shadow root because the
       controls in it are this conversation's own — moved, never rebuilt, so a
       pick made down here is the pick the composer already had. It reads --kb
       because a sheet that the keyboard covers is a sheet you cannot use. */
    .setup-scrim {
      position: fixed; inset: 0; z-index: 40; background: rgba(0, 0, 0, .28);
      opacity: calc(1 - var(--at, 1));
    }
    .setup-scrim[hidden] { display: none; }
    .setup-sheet {
      position: fixed; left: 0; right: 0; bottom: var(--kb, 0px); z-index: 41;
      display: flex; flex-direction: column; box-sizing: border-box;
      max-height: min(calc(var(--vv-h, 100vh) * .72), 520px); overflow-y: auto; overscroll-behavior: contain;
      touch-action: pan-y;
      padding: 0 16px calc(16px + env(safe-area-inset-bottom, 0px));
      background: var(--card); color: var(--ink);
      border-radius: 18px 18px 0 0;
      box-shadow: 0 -1px 0 var(--line), 0 -18px 44px rgba(0, 0, 0, .18);
      transform: translateY(calc(var(--at, 1) * 100%));
      will-change: transform;
    }
    .setup-sheet[hidden] { display: none; }
    .setup-handle { flex: none; display: grid; place-items: center; height: 28px; touch-action: none; cursor: grab; }
    .setup-grip { width: 36px; height: 5px; border-radius: 999px; background: var(--line); }
    .setup-sheet-head { flex: none; font-size: 17px; font-weight: 600; letter-spacing: -.01em; padding: 2px 0 10px; }
    .setup-sheet-body { display: flex; flex-direction: column; gap: 14px; }
    /* The mode is the bar's, not the setup row's, so it comes down here under
       a name of its own rather than as one more loose word. */
    .setup-sheet-mode { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding-top: 14px; }
    .setup-sheet-mode[hidden] { display: none; }
    .setup-sheet-legend { font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--faint); }
    /* Everything in the sheet is a 44pt row. The scrubber is a desk gesture on
       a control too small to be one here, and the chip already says where it
       would have landed. */
    :host([data-chrome="phone"]) .setup-sheet .setup { display: flex; flex-direction: column; align-items: stretch; gap: 14px; }
    :host([data-chrome="phone"]) .setup-sheet .setup-row { flex-wrap: wrap; align-items: center; gap: 10px; }
    :host([data-chrome="phone"]) .setup-sheet .scrub { display: none; }
    :host([data-chrome="phone"]) .setup-sheet .picker { display: flex; flex-direction: column; align-items: stretch; gap: 14px; }
    :host([data-chrome="phone"]) .setup-sheet .seg { display: block; width: 100%; }
    :host([data-chrome="phone"]) .setup-sheet .seg legend {
      position: static; width: auto; height: auto; clip: auto; margin: 0 0 6px; padding: 0; overflow: visible;
      font-size: 12px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--faint);
    }
    :host([data-chrome="phone"]) .setup-sheet .seg-opts, :host([data-chrome="phone"]) .setup-sheet .presets { display: flex; flex-wrap: wrap; width: auto; gap: 8px; }
    :host([data-chrome="phone"]) .setup-sheet .seg-opts span,
    :host([data-chrome="phone"]) .setup-sheet .preset span,
    /* Only when it is standing in for a folded segment: a trigger that is not
       is-drop is a control this sheet has the room to show in full. */
    :host([data-chrome="phone"]) .setup-sheet .seg-opts.is-drop .seg-current,
    :host([data-chrome="phone"]) .setup-sheet .presets-more,
    :host([data-chrome="phone"]) .setup-sheet .custom-toggle,
    :host([data-chrome="phone"]) .setup-sheet .failover,
    :host([data-chrome="phone"]) .setup-sheet .detail,
    :host([data-chrome="phone"]) .setup-sheet .mode {
      box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
      min-height: 44px; min-width: 44px; padding: 0 16px; border-radius: 12px;
      font-size: 15px; background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line);
    }
    :host([data-chrome="phone"]) .setup-sheet .seg-opts input:checked + span,
    :host([data-chrome="phone"]) .setup-sheet .preset input:checked + span {
      background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent); color: var(--ink);
    }
    /* The sheet has the room the row does not: the accounts lie open as
       buttons instead of hiding behind the word. */
    :host([data-chrome="phone"]) .setup-sheet [data-seg="group"].is-drop .seg-current { display: none; }
    :host([data-chrome="phone"]) .setup-sheet [data-seg="group"].is-drop .seg-menu {
      display: flex; position: static; flex-flow: row wrap; gap: 8px; opacity: 1; transform: none;
      min-width: 0; max-height: none; overflow: visible; padding: 0; margin: 0;
      background: none; border: 0; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none;
    }
    :host([data-chrome="phone"]) .setup-sheet [data-seg="group"].is-drop .seg-menu label { width: auto; }
    :host([data-chrome="phone"]) .setup-sheet [data-seg="group"].is-drop .seg-menu span:not(.seg-tag) { width: auto; justify-content: center; }
    :host([data-chrome="phone"]) .setup-sheet [data-seg="group"].is-drop input:checked + span::after { content: none; }
    :host([data-chrome="phone"]) .setup-sheet .seg-opts span.seg-tag {
      display: inline-block; min-height: 0; min-width: 0; margin: 0 0 0 8px; padding: 2px 7px; border-radius: 6px;
      font-size: 12px; box-shadow: none; background: var(--paper-3); color: var(--ink);
    }
    :host([data-chrome="phone"]) .setup-sheet .mode { color: var(--accent-ink); align-self: flex-start; margin-top: 0; }
    :host([data-chrome="phone"]) .setup-sheet .failover { color: var(--ink); gap: 8px; }
    :host([data-chrome="phone"]) .setup-sheet .failover-word { display: block; font-size: 15px; }
    :host([data-chrome="phone"]) .setup-sheet .detail { color: var(--ink); gap: 8px; }
    :host([data-chrome="phone"]) .setup-sheet .detail-word { display: block; font-size: 15px; }
    /* Hidden still means hidden: these selectors are heavier than the [hidden]
       rules they sit under, so they have to say it themselves. */
    :host([data-chrome="phone"]) .setup-sheet .setup[hidden],
    :host([data-chrome="phone"]) .setup-sheet .picker[hidden],
    :host([data-chrome="phone"]) .setup-sheet .seg[hidden],
    :host([data-chrome="phone"]) .setup-sheet .presets[hidden],
    :host([data-chrome="phone"]) .setup-sheet .presets-more[hidden],
    :host([data-chrome="phone"]) .setup-sheet .custom-toggle[hidden],
    :host([data-chrome="phone"]) .setup-sheet .mode[hidden] { display: none; }
    @media (prefers-reduced-motion: reduce) {
      /* No slide and no scrim wipe: the sheet arrives by crossfade. */
      .setup-sheet { transform: none; opacity: calc(1 - var(--at, 1)); transition: opacity 150ms ease; }
      .setup-scrim { transition: opacity 150ms ease; }
    }

    /* ----------------------------------------------------------- the hand
       What a finger needs, whatever the chrome. Only the phone chrome was
       sized for one, and a conversation reaches a phone in others too: the
       drawer on a narrow tablet, the callout at a selection, a tile. There the
       editor inherited the page's 13–15px, and iOS zooms the whole page in on
       any field under 16px and leaves it zoomed. So every field is 16px
       under a finger, and every control that is a word or a small disc keeps
       its look and gets a 44px reach from an invisible ::after. */
    @media (pointer: coarse) {
      .editor, .heading, .queued-text[contenteditable],
      .ask .ask-other-text, .ask .deny-note { font-size: 16px; }
      :host(:not([data-chrome="phone"])) .editor { min-height: 32px; padding: 5px 0; }
      :host(:not([data-chrome="phone"])) :is(.send, .stop) { position: relative; }
      :host(:not([data-chrome="phone"])) :is(.send, .stop)::after { content: ''; position: absolute; inset: -8px; }
      :is(.ichip-clear, .selection-clear, .chip-remove, .peek-close, .queued-item button.dequeue,
        .turn-footer button, .earlier, .queued-bar button, .queued-dispatch) { position: relative; }
      :is(.ichip-clear, .selection-clear, .chip-remove)::after { content: ''; position: absolute; inset: -14px; }
      :is(.peek-close, .queued-item button.dequeue)::after { content: ''; position: absolute; inset: -11px; }
      :is(.turn-footer button, .earlier, .queued-bar button, .queued-dispatch)::after {
        content: ''; position: absolute; inset: -12px -2px;
      }
      /* The setup strip's words. The phone chrome folds them into its chip and
         a sheet of 44pt rows, which need no reach added. */
      :host(:not([data-chrome="phone"])) :is(.presets-more, .custom-toggle, .failover, .detail, .mode, .seg-current) { position: relative; }
      :host(:not([data-chrome="phone"])) :is(.presets-more, .custom-toggle, .failover, .detail, .mode, .seg-current)::after {
        content: ''; position: absolute; inset: -12px -2px;
      }
      /* The radios under them: their reach is the input laid over the label,
         so it is the input that grows. Not inside a menu, where rows touch. */
      :host(:not([data-chrome="phone"])) :is(.seg-opts, .preset) input { inset: -11px 0; }
      :host(:not([data-chrome="phone"])) :is(.seg-opts.is-drop .seg-menu, .presets-menu) input { inset: 0; }
      /* A menu row, a slash command and an ask's option are read a row at a
         time and hit with a thumb. */
      .seg-opts.is-drop .seg-menu span, .presets-menu .preset span, .slash button,
      .ask .ask-options button, .choice-ask button { min-height: 44px; align-items: center; }
      .ask .ask-actions button, .usage-note button { min-height: 44px; padding-inline: 14px; }
      .tool-group-head { min-height: 32px; align-items: center; }
      /* A long press on chrome is a press, not a selection with a loupe. */
      .bar, .commit, .queued-bar, .chips, .setup-chip, .also, .zone-jump, .turn-footer button {
        -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
      }
    }
    /* The keys cover the home bar, so the composer's floor stops making room
       for it: the send button sits right on the keyboard, not a strip above. */
    :host(.marble-keyboard) .composer { --foot: var(--edge); }
    :host([data-chrome="phone"].marble-keyboard) .composer { --foot: 8px; }

    @keyframes pulse { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
    @media (prefers-reduced-motion: reduce) { :host, .log, .mast { transition: none; } .tool::before, .turn-footer .pulse { animation: none; } .seg-thumb { transition: none; } }
  `;

  // ------------------------------------------------------- pasted attachments

  // Long enough that it would bury the box you are typing in.
  const PASTE_LINES = 12;
  const PASTE_CHARS = 900;
  const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  const MAX_IMAGE = 8 * 1024 * 1024;

  const sizeOf = (bytes) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const escAttr = (value) =>
    String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const unescAttr = (value) =>
    String(value ?? '').replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

  // An attachment travels inside the prompt, tagged, so the agent reads it as
  // a named block rather than as the person's own sentence — and so the sent
  // message can be shown back as the same cards the composer had.
  const PASTED = /<pasted-(text|image|slides|file)\b([^>]*)>([\s\S]*?)<\/pasted-\1>\n?/g;
  // The token a chip leaves in the text, so the person can point at it and the
  // agent can match it to the block above.
  const TOKEN = /\[(image|pasted text|slides|file) (\d+)\]/g;
  // A PowerPoint is the deck inside it: the drive makes it into one.
  const POWERPOINT = /\.(pptx|pptm|ppsx|ppsm|potx|potm)$/i;
  const slideCount = (n) => `${n} ${n === 1 ? 'slide' : 'slides'}`;

  function splitPasted(text) {
    const blocks = [];
    const rest = String(text ?? '')
      .replace(PASTED, (_whole, kind, raw, inner) => {
        const attrs = Object.fromEntries(
          [...String(raw).matchAll(/([a-z-]+)="([^"]*)"/g)].map((match) => [match[1], unescAttr(match[2])]),
        );
        blocks.push({ ...attrs, kind, text: inner.replace(/^\n/, '').replace(/\n$/, '') });
        return '';
      })
      .trim();
    return { blocks, rest };
  }

  const asBase64 = (file) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`${file.name || 'that image'} could not be read`));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(file);
    });

  const SEND_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** What a chip shows where a thumbnail cannot be drawn: a picture, in the
   *  same stroke as the rest of the icons, rather than a browser glyph. */
  const imageMark = () => {
    const mark = h('span', 'ichip-mark');
    mark.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.4" y="2.6" width="13.2" height="10.8" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M1.6 11.2 5.4 7.8l3.1 2.6 2.3-1.9 3.6 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return mark;
  };
  /** A slide on a stand, for a chip that carries a deck. */
  const slidesMark = () => {
    const mark = h('span', 'ichip-mark');
    mark.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.4" y="2.2" width="13.2" height="8.8" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 11v3M5.4 14.2h5.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    return mark;
  };
  /** A sheet with a folded corner, for a chip that carries any other file. */
  const fileMark = () => {
    const mark = h('span', 'ichip-mark');
    mark.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 2.9c0-.8.6-1.4 1.4-1.4h4.4l3.4 3.4v8.2c0 .8-.6 1.4-1.4 1.4H4.8c-.8 0-1.4-.6-1.4-1.4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 1.7v3.5h3.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    return mark;
  };
  const STOP_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="2" fill="currentColor"/></svg>';
  /** Talk: a microphone in the stroke of Send beside it. Cancel, while
   *  listening, is the cross every sheet closes with. */
  const MIC_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="5.6" y="1.6" width="4.8" height="8" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.2 7.6a4.8 4.8 0 0 0 9.6 0M8 12.4v2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const CANCEL_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  /** The trace: what the microphone or the reply sounds like, as one line. */
  const TRACE_POINTS = 15;
  const TRACE_SVG = `<svg class="voice-trace" viewBox="0 0 ${TRACE_POINTS - 1} 16" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points=""/></svg>`;

  // Whether this drive can hear and speak (runtime/voice.js, /agent/voice):
  // asked once a page, and again when Settings › Voice changes it.
  let voiceInfo = null;
  const readVoice = (fresh = false) => {
    const api = window.marble?.agent;
    if (!api?.voice) return Promise.resolve({ available: false, on: false });
    if (!voiceInfo || fresh) voiceInfo = api.voice().catch(() => ({ available: false, on: false }));
    return voiceInfo;
  };
  addEventListener('marble:voice', () => { readVoice(true); });
  /** A reply as words for the device's own voice, on a drive with no OpenAI
   *  key: the host's speakable() is the full version of this. */
  const plainSpoken = (text) => String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*\|.*\|\s*$/gm, '')
    .replace(/^\s*(#{1,6}|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_`~>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  /** What happens when Claude's usage runs out, in two glyphs. The handoff is a
   *  baton: an arc leaving the runner it is with and coming down on the next
   *  one, which is what switching CLI mid-turn actually is. The pause is the
   *  pause every transport has ever drawn, because inventing one here would
   *  only make it harder to read. */
  const HANDOFF_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="2.9" cy="9.4" r="1.3" fill="currentColor"/><circle cx="11.1" cy="9.4" r="1.3" fill="currentColor"/><path d="M2.9 7C2.9 2.8 11.1 2.8 11.1 6.1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9.75 5.5 11.1 6.9 12.45 5.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const PAUSE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="4.1" y="3.4" width="1.8" height="7.2" rx=".9" fill="currentColor"/><rect x="8.1" y="3.4" width="1.8" height="7.2" rx=".9" fill="currentColor"/></svg>';
  /** The arrow leaving its box: the one glyph that says a name is a way out of
   *  this chat and into another document. Drawn at the mast's type size so it
   *  sits on the same line as the tags beside it. */
  const OUT_ICON = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 3.5H3.5v9h9v-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.5 3.5h3v3M12.5 3.5 7.5 8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // ------------------------------------------------------------ the editor

  // A contenteditable box whose value is the Markdown the agent will read:
  // lines, `- item` lists, and a token for each chip. The DOM is kept to text
  // nodes, <br>, <ul>/<ol>/<li> and .ichip spans; a browser or a paste may add
  // a <div>, which reads as a line.
  const LIST_LINE = /^(?:([-*])|(\d+)\.) (.*)$/;

  function serializeEditor(root) {
    let chips = 0;
    const out = [];
    const endsLine = () => !out.length || out.at(-1).endsWith('\n');
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          // An empty node (what a deletion leaves) is not a line.
          if (child.data) out.push(child.data.replace(/ /g, ' '));
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = child.tagName;
        if (tag === 'BR') { out.push('\n'); continue; }
        if (child.classList.contains('ichip')) {
          const kind = child.dataset.kind;
          if (kind === 'image') out.push(`[image ${(chips += 1)}]`);
          else if (kind === 'text') out.push(`[pasted text ${(chips += 1)}]`);
          else if (kind === 'slides') out.push(`[slides ${(chips += 1)}]`);
          else if (kind === 'file') out.push(`[file ${(chips += 1)}]`);
          continue;
        }
        if (tag === 'UL' || tag === 'OL') {
          if (!endsLine()) out.push('\n');
          let n = 0;
          for (const item of child.children) {
            if (item.tagName !== 'LI') continue;
            n += 1;
            const from = out.length;
            walk(item);
            const inner = out.splice(from).join('').replace(/\n+$/, '');
            // An empty bullet is a place to type, not a line to send.
            if (!inner.trim()) { n -= 1; continue; }
            out.push(`${tag === 'UL' ? '-' : `${n}.`} ${inner}\n`);
          }
          continue;
        }
        if (tag === 'DIV' || tag === 'P') {
          if (!endsLine()) out.push('\n');
          walk(child);
          if (!endsLine()) out.push('\n');
          continue;
        }
        walk(child);
      }
    };
    walk(root);
    return out.join('').replace(/\n$/, '');
  }

  function fillEditor(root, text) {
    root.replaceChildren();
    let list = null;
    for (const line of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
      const hit = LIST_LINE.exec(line);
      if (hit) {
        const tag = hit[1] ? 'UL' : 'OL';
        if (!list || list.tagName !== tag) {
          list = document.createElement(tag);
          root.append(list);
        }
        const item = document.createElement('li');
        item.textContent = hit[3];
        list.append(item);
        continue;
      }
      list = null;
      const last = root.lastChild;
      if (last && last.tagName !== 'UL' && last.tagName !== 'OL') root.append(document.createElement('br'));
      // A trailing space would collapse; the agent gets a plain space back.
      if (line) root.append(document.createTextNode(line.replace(/ $/, ' ')));
    }
  }

  const selectionIn = (root) => {
    const sel = root.getRootNode().getSelection?.() ?? document.getSelection();
    if (!sel?.rangeCount) return null;
    const range = sel.getRangeAt(0);
    return root.contains(range.startContainer) ? { sel, range } : null;
  };

  function placeCaret(node, offset = null) {
    const sel = node.getRootNode().getSelection?.() ?? document.getSelection();
    const range = document.createRange();
    if (offset === null) {
      range.selectNodeContents(node);
      range.collapse(false);
    } else {
      range.setStart(node, offset);
      range.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(range);
  }

  /** The text of the current line up to the caret. */
  const closestItem = (root) => {
    const at = selectionIn(root);
    const node = at?.range.startContainer;
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const item = el?.closest('li');
    return item && root.contains(item) ? item : null;
  };

  /** The text of the current line up to the caret — inside an item, the
   *  item's own text, without the marker the list would print for it. */
  function caretLine(root) {
    const at = selectionIn(root);
    if (!at) return '';
    const item = closestItem(root);
    const range = document.createRange();
    range.setStart(item ?? root, 0);
    range.setEnd(at.range.startContainer, at.range.startOffset);
    const text = item ? range.cloneContents().textContent.replace(/ /g, ' ') : serializeEditor(range.cloneContents());
    return text.split('\n').pop();
  }

  const itemEmpty = (item) => !item.textContent.replace(/ /g, ' ').trim() && !item.querySelector('.ichip');

  /** `- ` or `1. ` typed at the start of a line becomes a list with one item.
   *  Typed inside an item that holds nothing else (the empty item a
   *  select-all-delete leaves behind), it makes that item the list asked for. */
  function startListAt(root, marker, item = null) {
    const at = selectionIn(root);
    if (!at) return false;
    const { sel } = at;
    for (let n = 0; n < marker.length; n += 1) sel.modify('extend', 'backward', 'character');
    sel.getRangeAt(0).deleteContents();
    const tag = marker === '1.' ? 'ol' : 'ul';
    if (item) {
      let list = item.parentElement;
      if (list.tagName.toLowerCase() !== tag && list.children.length === 1) {
        const next = document.createElement(tag);
        list.replaceWith(next);
        next.append(item);
        list = next;
      }
      if (!item.childNodes.length) item.append(document.createElement('br'));
      placeCaret(item, 0);
      return true;
    }
    const list = document.createElement(tag);
    const fresh = document.createElement('li');
    fresh.append(document.createElement('br'));
    list.append(fresh);
    const here = sel.getRangeAt(0);
    here.collapse(true);
    // A leading <br> is the line break before this line; the list stands in
    // for the line, so the break stays and the list follows it.
    here.insertNode(list);
    placeCaret(fresh, 0);
    return true;
  }

  /** Shift+Enter inside an item: split it, or leave the list from an empty one. */
  function continueList(root, item) {
    const list = item.parentElement;
    if (itemEmpty(item)) {
      const br = document.createElement('br');
      list.after(br);
      const after = document.createTextNode('');
      br.after(after);
      item.remove();
      if (!list.children.length) list.remove();
      placeCaret(after, 0);
      return;
    }
    const at = selectionIn(root);
    const next = document.createElement('li');
    if (at) {
      const rest = at.range;
      rest.setEnd(item, item.childNodes.length);
      next.append(rest.extractContents());
    }
    if (!next.childNodes.length) next.append(document.createElement('br'));
    item.after(next);
    placeCaret(next, 0);
  }

  /** Backspace on an empty item: drop the item, and the list when it is alone. */
  function leaveList(root, item) {
    const list = item.parentElement;
    const only = list.children.length === 1;
    const index = [...list.children].indexOf(item);
    item.remove();
    if (only) {
      const mark = document.createTextNode('');
      list.replaceWith(mark);
      placeCaret(mark, 0);
      return;
    }
    if (index === 0) placeCaret(list.firstElementChild, 0);
    else placeCaret(list.children[index - 1]);
  }

  // Rendered text on one line: blocks are spaced apart, inline runs are not.
  const INLINE_TEXT = new Set(['A', 'B', 'STRONG', 'EM', 'I', 'CODE', 'SPAN', 'SMALL', 'SUP', 'SUB', 'MARK', 'U', 'DEL', 'INS', 'ABBR', 'TIME']);
  const flatten = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    // A visual's caption and its two buttons are furniture, not what was said:
    // the callout's one line would otherwise end "… Two layouts Expand Code".
    if (node.classList?.contains('visual-head')) return '';
    const inner = [...node.childNodes].map(flatten).join('');
    return INLINE_TEXT.has(node.tagName) ? inner : ` ${inner} `;
  };

  // A message being written and not sent is lost if the page reloads, so a
  // tab holding one does not reload itself onto a new release
  // (runtime/tab-rest.js, marbleTabRest.hold).
  const writing = new Set();
  window.marbleTabRest?.hold?.(() => [...writing].some((c) => c.input && (!c.input.hasAttribute('data-empty') || c.attachments?.length)));

  class MarbleConversation extends HTMLElement {
    static get observedAttributes() {
      // The chrome is the page's word for how much room this conversation
      // has. It is watched because the phone's fold is not only CSS: the
      // setup sheet holds nodes that belong back in the bar at any other
      // density, and a pane that stops being a phone has to get them back.
      return ['conversation', 'data-chrome'];
    }

    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      keepKeys(root);
      root.innerHTML = `<style>${TOKENS}${CONVERSATION_CSS}</style>
        <header class="mast" hidden>
          <h2 class="heading" contenteditable="plaintext-only" spellcheck="false" aria-label="Conversation title"></h2>
          <div class="mast-meta">
            <div class="tags"></div>
            <a class="target-jump" hidden><span class="target-what"></span><span class="target-out" aria-hidden="true">${OUT_ICON}</span></a>
          </div>
          <div class="zone-row" hidden>
            <button type="button" class="zone-jump">
              <span class="zone-live" aria-hidden="true"></span>
              <span class="zone-what"></span>
              <span class="zone-go" aria-hidden="true">→</span>
            </button>
          </div>
          <button type="button" class="also" hidden>
            <span class="also-long"></span>
            <span class="also-short"></span>
          </button>
        </header>
        <button type="button" class="ticker" hidden aria-label="Show or hide the conversation"></button>
        <div class="log" role="log" aria-live="polite" aria-label="Conversation"></div>
        <form class="composer">
          <div class="slash" hidden role="listbox" aria-label="Commands"></div>
          <div class="peek" hidden>
            <div class="peek-head">
              <span class="peek-title"></span>
              <button type="button" class="peek-close" aria-label="Close">×</button>
            </div>
            <div class="peek-body"></div>
          </div>
          <div class="usage-note" hidden>
            <p class="usage-note-text">Claude usage stopped. Switch to Cursor?</p>
            <div class="actions">
              <button type="button" class="usage-switch">Switch</button>
              <button type="button" class="usage-leave quiet">Leave it</button>
            </div>
          </div>
          <div class="usage-note credit-note" hidden>
            <p class="credit-note-text"></p>
            <div class="actions">
              <button type="button" class="credit-connect">Connect your Claude</button>
              <button type="button" class="credit-leave quiet">Not now</button>
            </div>
          </div>
          <div class="queued" hidden data-combine="0">
            <div class="queued-bar" hidden role="group" aria-label="How queued prompts are sent">
              <button type="button" class="queued-individually" aria-pressed="true">Send individually</button>
              <button type="button" class="queued-together" aria-pressed="false">Send as one prompt</button>
            </div>
          </div>
          <div class="row">
            <div class="field">
              <div class="chips" hidden></div>
              <div class="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message" data-placeholder="Ask about this document…" enterkeyhint="send" autocapitalize="sentences" data-empty></div>
              <div class="voice-line" hidden aria-live="polite"><span class="voice-word"></span>${TRACE_SVG}<button type="button" class="voice-retry" hidden>Try again</button></div>
              <div class="commit">
                <button type="button" class="stop" hidden aria-label="Stop">${STOP_ICON}</button>
                <button type="button" class="talk" hidden aria-label="Talk"><span class="talk-mic">${MIC_ICON}</span><span class="talk-cancel">${CANCEL_ICON}</span></button>
                <button type="submit" class="send" aria-label="Send" disabled>${SEND_ICON}</button>
              </div>
            </div>
            <div class="bar">
              <button type="button" class="setup-chip" hidden aria-haspopup="dialog" aria-expanded="false"><span class="setup-chip-what"></span></button>
              <div class="setup" hidden>
                <div class="setup-row">
                  <fieldset class="seg picker-group" hidden><legend>Account</legend><div class="seg-opts" data-seg="group"></div></fieldset>
                  <div class="presets" role="radiogroup" aria-label="Saved setups" hidden></div>
                  <button type="button" class="custom-toggle" aria-expanded="false" hidden>Custom</button>
                  <button type="button" class="failover" data-failover="auto" aria-label="When Claude usage stops"><span class="failover-mark"></span><span class="failover-word"></span></button>
                  <button type="button" class="detail" data-detail="simple"><span class="detail-mark"></span><span class="detail-word"></span></button>
                  <div class="scrub" role="slider" aria-label="Model setup" aria-valuemin="0" tabindex="-1"></div>
                </div>
                <div class="picker">
                  <fieldset class="seg picker-agent"><legend>CLI</legend><div class="seg-opts" data-seg="agent"></div></fieldset>
                  <fieldset class="seg picker-project"><legend>Project</legend><div class="seg-opts" data-seg="project"></div></fieldset>
                  <fieldset class="seg picker-models"><legend>Model</legend><div class="seg-opts" data-seg="model"></div></fieldset>
                  <fieldset class="seg picker-effort"><legend>Effort</legend><div class="seg-opts" data-seg="effort"></div></fieldset>
                  <fieldset class="seg picker-account" hidden><legend>Account</legend><div class="seg-opts" data-seg="account"></div></fieldset>
                </div>
              </div>
              <div class="selection" hidden></div>
              <div class="voice-speaking" hidden aria-live="polite"><span class="voice-word">Speaking</span>${TRACE_SVG}<button type="button" class="voice-stop" aria-label="Stop speaking">Stop</button></div>
              <span class="bar-space"></span>
              <div class="dispatch" hidden role="radiogroup" aria-label="How to send while a turn runs"></div>
              <button type="button" class="mode" hidden aria-label="CLI mode — click or Shift+Tab to change"></button>
            </div>
          </div>
        </form>
        <div class="setup-scrim" hidden></div>
        <section class="setup-sheet" role="dialog" aria-modal="true" aria-label="Setup" hidden>
          <div class="setup-handle"><span class="setup-grip" aria-hidden="true"></span></div>
          <div class="setup-sheet-head">Setup</div>
          <div class="setup-sheet-body"></div>
          <div class="setup-sheet-mode" hidden><span class="setup-sheet-legend">Mode</span></div>
        </section>`;
      this.logEl = root.querySelector('.log');
      this.ticker = root.querySelector('.ticker');
      this.ticker.addEventListener('click', () => this.toggleAttribute('data-folded'));
      this.queuedEl = root.querySelector('.queued');
      this.queuedBar = root.querySelector('.queued-bar');
      this.queuedIndividually = root.querySelector('.queued-individually');
      this.queuedTogether = root.querySelector('.queued-together');
      this.form = root.querySelector('form');
      this.mast = root.querySelector('.mast');
      this.heading = root.querySelector('.heading');
      this.tagsEl = root.querySelector('.tags');
      this.targetJump = root.querySelector('.target-jump');
      this.targetWhat = root.querySelector('.target-what');
      this.targetOut = root.querySelector('.target-out');
      this.setup = root.querySelector('.setup');
      this.presetsEl = root.querySelector('.presets');
      this.selectionEl = root.querySelector('.selection');
      this.setupRow = root.querySelector('.setup-row');
      this.customToggle = root.querySelector('.custom-toggle');
      this.scrubEl = asPopover(root.querySelector('.scrub'));
      this.picker = root.querySelector('.picker');
      this.bar = root.querySelector('.bar');
      this.modeButton = root.querySelector('.mode');
      this.failoverButton = root.querySelector('.failover');
      this.failoverMark = root.querySelector('.failover-mark');
      this.failoverWord = root.querySelector('.failover-word');
      armHint(this.failoverButton, () => (this.failoverMode() === 'pause'
        ? 'Pause when Claude usage runs out\nClick to hand off instead'
        : 'Hand off to Cursor when Claude usage runs out\nClick to pause instead'));
      this.usageNote = root.querySelector('.usage-note');
      this.usageNoteText = root.querySelector('.usage-note-text');
      this.usageSwitch = root.querySelector('.usage-switch');
      this.usageLeave = root.querySelector('.usage-leave');
      this.usageLeft = new Set();
      this.pendingFailover = null;
      this.failoverButton.addEventListener('click', () => this.flipFailover());
      this.detailButton = root.querySelector('.detail');
      this.detailMark = root.querySelector('.detail-mark');
      this.detailWord = root.querySelector('.detail-word');
      armHint(this.detailButton, () => (readDetail() === 'simple'
        ? 'Simple progress\nClick to see every technical step'
        : 'Every technical step\nClick for simple progress'));
      this.detailButton.addEventListener('click', () => writeDetail(readDetail() === 'simple' ? 'technical' : 'simple'));
      this.onDetail = () => this.paintDetail();
      this.paintDetail();
      this.creditNote = root.querySelector('.credit-note');
      this.creditNoteText = root.querySelector('.credit-note-text');
      root.querySelector('.credit-connect').addEventListener('click', () => {
        if (!connectClaude()) window.marble?.agent?.openSettings?.('settings');
      });
      root.querySelector('.credit-leave').addEventListener('click', () => this.hideCreditNote());
      this.usageSwitch.addEventListener('click', () => this.switchFromUsage());
      this.usageLeave.addEventListener('click', () => this.leaveUsage());
      this.dispatchEl = root.querySelector('.dispatch');
      this.agentLabel = root.querySelector('.picker-agent');
      this.agentBox = root.querySelector('[data-seg="agent"]');
      this.projectBox = root.querySelector('[data-seg="project"]');
      this.accountBox = root.querySelector('[data-seg="account"]');
      this.accountLabel = root.querySelector('.picker-account');
      this.groupBox = root.querySelector('[data-seg="group"]');
      this.groupLabel = root.querySelector('.picker-group');
      this.armPlanTag();
      this.projectLabel = root.querySelector('.picker-project');
      this.also = root.querySelector('.also');
      this.alsoLong = root.querySelector('.also-long');
      this.alsoShort = root.querySelector('.also-short');
      this.also.addEventListener('click', () => this.announceWorkingHere());
      this.setupChip = root.querySelector('.setup-chip');
      this.setupChipWhat = root.querySelector('.setup-chip-what');
      this.setupSheet = root.querySelector('.setup-sheet');
      this.setupScrim = root.querySelector('.setup-scrim');
      this.setupSheetBody = root.querySelector('.setup-sheet-body');
      this.setupSheetMode = root.querySelector('.setup-sheet-mode');
      this.setupHandle = root.querySelector('.setup-handle');
      this.sheetAt = 1;
      this.sheetWanted = false;
      this.armSetupSheet();
      this.zoneJump = root.querySelector('.zone-jump');
      this.zoneRow = root.querySelector('.zone-row');
      this.zoneWhat = root.querySelector('.zone-what');
      this.zone = null;
      this.zoneJump.addEventListener('click', () => this.goToZone());
      this.modelLabel = root.querySelector('.picker-models');
      this.modelBox = root.querySelector('[data-seg="model"]');
      this.effortLabel = root.querySelector('.picker-effort');
      this.effortBox = root.querySelector('[data-seg="effort"]');
      this.slash = root.querySelector('.slash');
      this.chipsEl = root.querySelector('.chips');
      this.peek = root.querySelector('.peek');
      this.peekTitle = root.querySelector('.peek-title');
      this.peekBody = root.querySelector('.peek-body');
      this.peekClose = root.querySelector('.peek-close');
      this.input = root.querySelector('.editor');
      Object.defineProperty(this.input, 'value', {
        get: () => serializeEditor(this.input),
        set: (text) => this.setValue(text),
      });
      this.sendButton = root.querySelector('.send');
      this.stopButton = root.querySelector('.stop');
      this.talkButton = root.querySelector('.talk');
      this.voiceLine = root.querySelector('.voice-line');
      this.voiceWord = this.voiceLine.querySelector('.voice-word');
      this.voiceRetry = this.voiceLine.querySelector('.voice-retry');
      this.voiceSpeaking = root.querySelector('.voice-speaking');
      this.voiceStop = root.querySelector('.voice-stop');
      // Turns this composer sent, and the ones among them that were said
      // aloud: only those are spoken back, and only in this tab.
      this.sentTurns = new Set();
      this.spokenTurns = new Set();
      this.voiceSession = null;
      armHint(this.talkButton, () => (this.form.dataset.voice === 'listening' || this.form.dataset.voice === 'writing' ? 'Cancel\nEsc' : 'Talk'));
      this.talkButton.addEventListener('click', () => {
        const state = this.form.dataset.voice;
        if (state === 'listening' || state === 'writing') this.cancelVoice();
        else this.talk();
      });
      this.voiceStop.addEventListener('click', () => this.stopSpeaking());
      this.voiceRetry.addEventListener('click', () => this.retryVoice());
      // A press in the box while the words are being written down keeps
      // them there to read before they go.
      this.voiceLine.addEventListener('pointerdown', () => {
        if (this.form.dataset.voice === 'writing') {
          this.voiceHold = true;
          this.voiceWord.textContent = 'Writing it down. It will wait here';
        } else if (this.form.dataset.voice === 'error') {
          this.setVoice('');
          requestAnimationFrame(() => this.focusInput());
        }
      });
      this.onVoiceKey = (event) => {
        if (event.key !== 'Escape' || !this.form.dataset.voice) return;
        event.preventDefault();
        event.stopPropagation();
        if (this.form.dataset.voice === 'speaking') this.stopSpeaking();
        else this.cancelVoice();
      };
      this.onVoiceInfo = () => this.paintVoice();

      this.seen = 0;
      this.seenQueue = 0;
      this.turns = new Map();
      this.prompts = new Map();
      this.live = null;
      this.running = null;
      this.off = null;
      this.skipSelection = false;
      this.composing = false;
      this.sending = false;
      this.slashItems = [];
      this.slashIndex = 0;
      this.skills = [];
      this.composerChips = [];
      this.attachments = [];
      this.attachSeq = 0;
      this.savedTitle = '';
      this.mode = '';
      this.editedFiles = new Set();
      this.usageMeters = [];
      this.customOpen = false;

      const onPick = (event) => {
        const name = event.target?.name;
        // Read now: the radio is in a shadow root, and once the event has
        // been dispatched its target is cleared, so after the await below
        // `event.target` is null and the bar was never repainted.
        const track = event.target?.closest?.('.seg-opts') ?? null;
        const run = async () => {
          if (name === 'group') {
            await this.pickGroup(radioValue(this.shadowRoot, 'group'));
          }
          if (name === 'agent') {
            this.loginForCli();
            this.mode = this.currentProvider()?.modes?.[0]?.id ?? this.mode;
            await this.syncCatalog({ switched: true });
            this.persistCatalog();
            this.persistMode();
            this.paintStatus();
            this.paintTags();
          }
          if (name === 'model') { this.syncEfforts({ fit: true }); this.persistCatalog(); this.paintStatus(); this.paintTags(); }
          if (name === 'effort') { this.persistCatalog(); this.paintStatus(); this.paintTags(); }
          if (name === 'account') { this.persistAccount(); this.applyAgentDisabled(); this.paintTags(); }
          if (track) {
            syncSegCurrent(track);
            slideThumb(track, { animate: true });
          }
          closeSegMenus(this.shadowRoot);
          this.paintPresets();
          this.fitSetup();
        };
        run();
      };
      this.picker.addEventListener('change', onPick);
      // The account sits in the row beside the setups, not in the picker.
      this.groupLabel.addEventListener('change', onPick);
      this.customToggle.addEventListener('click', () => {
        this.setCustomOpen(this.customToggle.getAttribute('aria-expanded') !== 'true');
      });
      this.presetsEl.addEventListener('change', (event) => {
        const id = event.target?.value;
        const preset = PRESETS.find((item) => item.id === id);
        closeSegMenus(this.shadowRoot);
        slideThumb(this.presetsEl, { animate: true });
        if (preset) this.applyPreset(preset);
      });
      // Dismissal is not this conversation's business: a click in the pane
      // next door has to close this menu too, and a listener on this shadow
      // root never hears one. armSegDismiss handles both from the document.
      this.modeButton.addEventListener('click', () => this.cycleMode());
      this.queuedIndividually.addEventListener('click', () => this.setQueueCombine(false));
      this.queuedTogether.addEventListener('click', () => this.setQueueCombine(true));
      // How the next send behaves while a turn runs; the same two modes a
      // queued row can be set to afterwards. Interrupt is not offered: killing
      // a turn mid-thought to say one more thing is what steer is for, and the
      // stop button is still there for actually stopping it.
      // Two words of segmented pill for a choice you make rarely, sitting
      // beside the prompt you are actually writing. One word and a menu.
      this.dispatchEl.classList.add('seg-opts');
      fillRadios(this.dispatchEl, 'dispatch', [
        { id: 'queue', label: 'Queue' }, { id: 'steer', label: 'Steer' },
      ], { empty: null, value: 'queue' });
      // After fillRadios, which clears the mode along with the children.
      this.dispatchEl.classList.add('is-drop');
      armSeg(this.dispatchEl);
      syncSegCurrent(this.dispatchEl);
      this.form.addEventListener('submit', (event) => {
        event.preventDefault();
        // Send while listening sends what was said so far.
        if (this.form.dataset.voice === 'listening') {
          this.voiceSendNow = true;
          this.voiceSession?.send();
          return;
        }
        this.submit();
      });
      this.input.addEventListener('keydown', (event) => {
        if (event.key === 'Tab' && event.shiftKey && this.slash.hidden) {
          event.preventDefault();
          this.cycleMode();
          return;
        }
        if (this.onSlashKey(event)) return;
        if (event.key === 'Backspace' && !this.input.value && this.composerChips.length) {
          event.preventDefault();
          this.composerChips.pop();
          this.renderChips();
          return;
        }
        // ⌘Enter is always a steer while a turn runs; Enter takes the bar's choice.
        const steer = event.metaKey || event.ctrlKey;
        const thumbs = THUMBS.matches && !steer;
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !thumbs) {
          event.preventDefault();
          this.submit(steer && this.running ? { dispatch: 'steer' } : {});
          return;
        }
        if (event.key === 'Enter' && (event.shiftKey || (thumbs && !event.isComposing))) {
          event.preventDefault();
          const item = closestItem(this.input);
          if (item) continueList(this.input, item);
          else document.execCommand('insertLineBreak');
          this.onEdited();
          return;
        }
        if (event.key === ' ') {
          const line = caretLine(this.input);
          const item = closestItem(this.input);
          const marker = line === '-' || line === '*' || line === '1.';
          if (marker && (!item || item.textContent.replace(/ /g, ' ').trim() === line)) {
            event.preventDefault();
            startListAt(this.input, line, item);
            this.onEdited();
          }
          return;
        }
        if (event.key === 'Backspace') {
          const item = closestItem(this.input);
          if (item && itemEmpty(item)) {
            event.preventDefault();
            leaveList(this.input, item);
            this.onEdited();
          }
        }
      });
      this.heading.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.heading.blur();
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          this.heading.textContent = this.savedTitle || 'New Chat';
          this.heading.blur();
        }
      });
      this.heading.addEventListener('paste', (event) => {
        event.preventDefault();
        const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' ');
        document.execCommand('insertText', false, text);
      });
      this.heading.addEventListener('blur', () => this.commitTitle());
      this.input.addEventListener('input', () => {
        this.filterSlash();
        this.onEdited();
      });
      this.input.addEventListener('focus', () => this.settleCaret());
      this.input.addEventListener('beforeinput', () => this.settleCaret());
      // An IME holds the DOM it is composing into. Nothing tidies the box
      // while it does.
      this.input.addEventListener('compositionstart', () => { this.composing = true; });
      this.input.addEventListener('compositionend', () => { this.composing = false; this.onEdited(); });

      // A screenshot and a page of pasted log are the two things that arrive
      // through the clipboard and do not belong in a one-line box.
      this.input.addEventListener('paste', (event) => this.takePaste(event));
      // A file let go anywhere over the conversation is meant for the box it
      // is typed in. The browser's own answer to a drop is to leave the page
      // and show the file, which is never what a hand over a chat meant.
      this.addEventListener('dragover', (event) => {
        if (![...(event.dataTransfer?.types ?? [])].includes('Files')) return;
        event.preventDefault();
        this.form.classList.add('is-dropping');
      });
      this.addEventListener('dragleave', (event) => {
        if (!this.contains(event.relatedTarget) && !this.shadowRoot.contains(event.relatedTarget)) {
          this.form.classList.remove('is-dropping');
        }
      });
      this.addEventListener('drop', (event) => {
        const files = [...(event.dataTransfer?.files ?? [])];
        this.form.classList.remove('is-dropping');
        if (!files.length) return;
        event.preventDefault();
        // A folder comes as a file with nothing in it. The Drive page keeps
        // folders whole; a message carries files.
        const folders = [...(event.dataTransfer.items ?? [])].map((item) => item.webkitGetAsEntry?.()).filter((entry) => entry?.isDirectory).map((entry) => entry.name);
        if (folders.length) this.system(`${folders.join(', ')} is a folder. Drop it on the Drive page, then name it here.`, true);
        this.takeFiles(files.filter((file) => !folders.includes(file.name)));
      });
      this.peekClose.addEventListener('click', () => this.closePeek());
      this.shadowRoot.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !this.peek.hidden) {
          event.stopPropagation();
          this.closePeek();
        }
      });
      this.stopButton.addEventListener('click', () => {
        if (this.running) this.api.cancel(this.running.turn).catch((err) => this.system(err.message, true));
      });
      this.onContext = () => {
        // A new selection is a reason to offer it again; a selection merely
        // clearing (which dismissing it does) is not.
        const { selection = [] } = this.api?.context() ?? {};
        if (selection.length) this.skipSelection = false;
        this.updateContext();
      };
      // Whether the reader is at the foot of the transcript, kept as they
      // scroll, so the log can stay there when it is the log that changes
      // size: the keyboard coming up takes a third of a phone's height from
      // the bottom, and the last thing said went under it.
      this.logStuck = true;
      this.logEl.addEventListener('scroll', () => {
        const log = this.logEl;
        const below = log.scrollHeight - log.scrollTop - log.clientHeight;
        this.logStuck = below < 48;
        this.form.toggleAttribute('data-over', below > 8);
      }, { passive: true });
    }

    get api() {
      return window.marble?.agent;
    }

    /** Return's key on the soft keyboard says what Return does here. */
    paintEnterKey() {
      this.input.enterKeyHint = THUMBS.matches ? 'enter' : 'send';
    }

    connectedCallback() {
      writing.add(this);
      // In a callout the document is not "this document" but the region you
      // selected, and the placeholder says so.
      // A page that hosts a conversation for one purpose says what it is for
      // (the Console's workshop chat asks for a change to the code).
      if (this.dataset.prompt) this.input.dataset.placeholder = this.dataset.prompt;
      if (this.dataset.chrome === 'callout') {
        this.input.dataset.placeholder = 'Ask about this…';
        // The log is written down several paths — streamed text, a finished
        // message re-rendered, tool rows folding. The ticker follows the log
        // itself rather than the paths, so it cannot fall behind one of them.
        // Scheduled once per frame, never rescheduled: text streams in faster
        // than a frame, and a tick that keeps deferring itself never runs.
        this.tickWatch = new MutationObserver(() => {
          if (this.tickFrame) return;
          this.tickFrame = requestAnimationFrame(() => { this.tickFrame = 0; this.tick(); });
        });
        this.tickWatch.observe(this.logEl, { childList: true, subtree: true, characterData: true });
        this.tick();
      }
      armScrubKeys();
      this.unwatchTheme = watchPageTheme(this);
      addEventListener('marble:agent-context', this.onContext);
      addEventListener('marble:chat-detail', this.onDetail);
      addEventListener('marble:voice', this.onVoiceInfo);
      this.paintVoice();
      this.onLeave ??= () => this.saveTail();
      addEventListener('pagehide', this.onLeave);
      this.paintDetail();
      this.updateContext();
      this.load();
      this.fitObserver = new ResizeObserver(() => this.fitSetup());
      this.fitObserver.observe(this);
      // A queued row can grow while you edit it, and the stack grows with
      // every prompt: the log's foot follows it rather than being set once.
      this.queueObserver = new ResizeObserver(() => this.measureQueue());
      this.queueObserver.observe(this.queuedEl);
      // The log runs under the composer, by however tall it is just now.
      this.underObserver = new ResizeObserver(() => this.measureUnder());
      this.underObserver.observe(this.form);
      this.logObserver = new ResizeObserver(() => {
        if (this.logStuck) this.logEl.scrollTop = this.logEl.scrollHeight;
      });
      this.logObserver.observe(this.logEl);
      // The keyboard is up: the composer stops leaving room for the home bar.
      // A marble- class, so it is never the file's.
      this.offKeyboard = watchKeys((up) => this.classList.toggle('marble-keyboard', up));
      this.paintEnterKey();
      THUMBS.addEventListener?.('change', this.paintEnterKeyBound ??= () => this.paintEnterKey());
    }

    disconnectedCallback() {
      writing.delete(this);
      this.tickWatch?.disconnect();
      this.tickWatch = null;
      cancelAnimationFrame(this.tickFrame ?? 0);
      this.closeScrub?.({ commit: false });
      this.restoreSetup?.();
      this.fitObserver?.disconnect();
      this.fitObserver = null;
      this.queueObserver?.disconnect();
      this.queueObserver = null;
      this.underObserver?.disconnect();
      this.underObserver = null;
      this.logObserver?.disconnect();
      this.logObserver = null;
      this.offKeyboard?.();
      this.offKeyboard = null;
      THUMBS.removeEventListener?.('change', this.paintEnterKeyBound);
      this.unwatchTheme?.();
      this.unwatchTheme = null;
      removeEventListener('marble:agent-context', this.onContext);
      removeEventListener('marble:chat-detail', this.onDetail);
      removeEventListener('marble:voice', this.onVoiceInfo);
      // A composer taken off the page stops listening and speaking with it.
      if (this.form.dataset.voice) {
        this.voiceSession?.cancel();
        if (this.form.dataset.voice === 'speaking') this.stopSpeaking();
        this.setVoice('');
      }
      removeEventListener('pagehide', this.onLeave);
      this.saveTail();
      this.off?.();
      this.offAll?.();
      this.offQueue?.();
      this.offAll = null;
      this.off = null;
      this.offQueue = null;
    }

    attributeChangedCallback(name, before, after) {
      if (name === 'data-chrome') {
        if (before === after) return;
        // The sheet is a phone's answer. At any other density the row belongs
        // in the bar, and leaving it in a hidden sheet would take the pickers
        // off the screen with it.
        if (after !== 'phone') this.restoreSetup?.();
        this.paintSetupChip?.();
        if (this.form) this.measureUnder();
        return;
      }
      if (this.isConnected && before !== after && after !== this.loadedId) this.load();
    }

    focusInput() {
      this.input.focus({ preventScroll: true });
    }

    // ---------------------------------------------------------- voice
    //
    // Talk, left of Send, listens (runtime/voice.js); the host writes the clip
    // down and the words go in as a prompt said aloud; when that turn ends its
    // reply is spoken. Every state is the form's `data-voice` in this shadow
    // root, so nothing of it is ever filed. docs/AGENTS.md, "Voice".

    async paintVoice() {
      const info = await readVoice();
      this.voice = info;
      const can = Boolean(info.available && info.on && globalThis.marbleVoice);
      this.talkButton.hidden = !can;
      this.form.toggleAttribute('data-talk', can);
      // Read aloud stays where speech is on: in the drive's voice with a key,
      // in the device's without one.
      this.logEl.toggleAttribute('data-voice-off', info.on === false);
      const state = this.form.dataset.voice;
      if (!can && (state === 'listening' || state === 'writing')) this.cancelVoice();
      this.updateSendable();
    }

    setVoice(state, word = '') {
      if (state) this.form.dataset.voice = state;
      else delete this.form.dataset.voice;
      const inBox = state === 'listening' || state === 'writing' || state === 'error';
      this.voiceLine.hidden = !inBox;
      this.voiceLine.dataset.state = state;
      this.voiceWord.textContent = word;
      this.voiceRetry.hidden = true;
      this.voiceSpeaking.hidden = state !== 'speaking';
      const cancel = state === 'listening' || state === 'writing';
      this.talkButton.setAttribute('aria-label', cancel ? 'Cancel' : 'Talk');
      this.resetTrace(this.voiceLine);
      this.resetTrace(this.voiceSpeaking);
      clearTimeout(this.voiceErrorTimer);
      // Esc belongs to the voice while it listens or speaks, before anything
      // else on the page that would close on it.
      const keys = Boolean(state) && state !== 'error';
      if (keys && !this.voiceKeys) addEventListener('keydown', this.onVoiceKey, true);
      if (!keys && this.voiceKeys) removeEventListener('keydown', this.onVoiceKey, true);
      this.voiceKeys = keys;
      this.updateSendable();
    }

    /** The trace: the last few levels as one line, flat when nothing is
     *  heard, and still under reduced motion. Redrawn only when it changed. */
    drawTrace(host, level) {
      const levels = host.traceLevels ?? (host.traceLevels = []);
      levels.push(Math.max(0, Math.min(1, level || 0)));
      if (levels.length > TRACE_POINTS) levels.shift();
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const offset = TRACE_POINTS - levels.length;
      const points = levels.map((v, i) => `${i + offset},${(8 + (i % 2 ? 1 : -1) * Math.round(Math.sqrt(v) * 12) / 2).toFixed(1)}`).join(' ');
      if (points === host.tracePoints) return;
      host.tracePoints = points;
      host.querySelector('.voice-trace polyline')?.setAttribute('points', points);
    }

    resetTrace(host) {
      host.traceLevels = [];
      host.tracePoints = `0,8 ${TRACE_POINTS - 1},8`;
      host.querySelector('.voice-trace polyline')?.setAttribute('points', host.tracePoints);
    }

    /** Talk: listen until quiet follows speech, or Send; then write it down. */
    async talk() {
      const V = globalThis.marbleVoice;
      if (!V) return;
      if (this.form.dataset.voice === 'speaking') this.stopSpeaking();
      V.unlock();
      this.voiceHold = false;
      this.voiceSendNow = false;
      const session = V.listen({
        maxSeconds: this.voice?.maxSeconds ?? 120,
        onLevel: (level) => { if (this.voiceSession === session) this.drawTrace(this.voiceLine, level); },
      });
      this.voiceSession = session;
      this.setVoice('listening', 'Listening');
      let clip;
      try {
        clip = await session.done;
      } catch (err) {
        if (this.voiceSession === session) this.voiceError(err.message);
        return;
      }
      if (this.voiceSession !== session) return;
      if (!clip) {
        this.voiceSession = null;
        this.setVoice('');
        return;
      }
      await this.writeDown(session, clip);
    }

    async writeDown(session, clip, { again = false } = {}) {
      const V = globalThis.marbleVoice;
      this.setVoice('writing', 'Writing it down');
      let text;
      try {
        const here = this.api?.context?.() ?? {};
        text = again ? await V.retry() : await V.transcribe(clip, { doc: here.viewing ?? here.target ?? '' });
      } catch (err) {
        if (this.voiceSession === session) this.voiceError(err.message, { retry: Boolean(err.retry) });
        return;
      }
      if (this.voiceSession !== session) return;
      this.voiceSession = null;
      this.setVoice('');
      this.landWords(text);
    }

    /** The words land in the box after whatever was typed, and go, unless
     *  the box was held or this drive waits for a look. While a turn runs
     *  they steer it: talking to someone working is correcting them. */
    landWords(text) {
      const words = String(text ?? '').trim();
      if (!words) return;
      const before = this.input.value.trim();
      this.input.value = before ? `${before} ${words}` : words;
      this.onEdited();
      this.autosize();
      const send = !this.voiceHold && (this.voiceSendNow || this.voice?.sendWhenStop !== false);
      if (!send) {
        this.focusInput();
        return;
      }
      const dispatch = this.running ? (this.voice?.whileRunning === 'queue' ? 'queue' : 'steer') : null;
      this.submit({ dispatch, spoken: true });
    }

    cancelVoice() {
      const session = this.voiceSession;
      this.voiceSession = null;
      session?.cancel?.();
      this.setVoice('');
    }

    retryVoice() {
      const session = { cancel() {} };
      this.voiceSession = session;
      this.writeDown(session, null, { again: true });
    }

    voiceError(message, { retry = false } = {}) {
      this.voiceSession = null;
      this.setVoice('error', message);
      this.voiceRetry.hidden = !retry;
      this.voiceErrorTimer = setTimeout(() => {
        if (this.form.dataset.voice === 'error') this.setVoice('');
      }, retry ? 12_000 : 8_000);
    }

    /** A turn's reply, spoken: by the host in the drive's voice, or by the
     *  device where there is no OpenAI key. One reply at a time per tab. */
    async speakTurn(turn) {
      const V = globalThis.marbleVoice;
      if (!V || !turn) return;
      const info = this.voice ?? await readVoice();
      const state = this.form.dataset.voice;
      if (state === 'listening' || state === 'writing') return;
      let handle = null;
      const ended = () => {
        if (this.playing !== handle) return;
        this.playing = null;
        if (this.form.dataset.voice === 'speaking') this.setVoice('');
      };
      if (info.available) {
        handle = V.play(`/agent/turns/${encodeURIComponent(turn)}/speech`, {
          onLevel: (level) => { if (this.playing === handle) this.drawTrace(this.voiceSpeaking, level); },
          onEnd: ended,
        });
      } else {
        const text = plainSpoken(this.turns.get(turn)?.lastText?.text) || 'Done.';
        handle = V.say(text, { onEnd: ended });
      }
      this.playing = handle;
      this.setVoice('speaking');
    }

    stopSpeaking() {
      const handle = this.playing;
      this.playing = null;
      handle?.stop();
      if (this.form.dataset.voice === 'speaking') this.setVoice('');
    }

    /** A turn this tab said aloud is spoken back when it ends; with "Always",
     *  every turn sent from here. Never a turn read back from history. */
    speakEnded(turn) {
      const info = this.voice;
      if (!info?.on || !info.available) return;
      const spoken = this.spokenTurns.has(turn) && info.readAloud !== 'never';
      const always = info.readAloud === 'always' && this.sentTurns.has(turn);
      if (spoken || always) this.speakTurn(turn);
    }

    /** Read aloud, under a finished reply: any reply, typed or said. */
    offerReadAloud(turn) {
      const node = this.turns.get(turn)?.lastText?.node;
      if (!node?.isConnected || node.querySelector(':scope > .msg-acts')) return;
      for (const old of this.logEl.querySelectorAll('.msg.agent[data-latest]')) old.removeAttribute('data-latest');
      node.setAttribute('data-latest', '');
      const acts = h('div', 'msg-acts');
      const read = h('button', 'read-aloud', 'Read aloud');
      read.type = 'button';
      read.addEventListener('click', () => {
        globalThis.marbleVoice?.unlock?.();
        this.speakTurn(turn);
      });
      acts.append(read);
      node.append(acts);
    }

    /** A first sentence written by something other than the hand: the marks
     *  layer hands a sketch's reading over this way, as the start of a draft
     *  the person then edits. Never a replacement — anything already typed
     *  keeps its place and the new words go after it — because the one thing
     *  a composer may not do is lose what somebody wrote in it. */
    draft(text) {
      if (!text) return;
      if (!this.input.value.trim()) {
        this.setValue(text);
      } else {
        this.input.append(document.createTextNode(this.input.value.endsWith(' ') ? text : ` ${text}`));
        this.onEdited();
      }
      this.focusInput();
      placeCaret(this.input);
    }

    /** Say this, as soon as there is somebody to say it to. A card built a
     *  moment ago is still asking the host which agents exist, and `submit`
     *  refuses without one — so a brief handed over by another layer waits for
     *  the picker instead of failing in front of the person who wrote it. */
    async sendNow(text) {
      this.draft(text);
      await this.whenAgents();
      return this.submit();
    }

    whenAgents({ within = 8000 } = {}) {
      if (this.getAttribute('conversation') || radioValue(this.shadowRoot, 'agent')) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); watch.disconnect(); resolve(); };
        const watch = new MutationObserver(() => { if (radioValue(this.shadowRoot, 'agent')) done(); });
        watch.observe(this.agentBox ?? this.shadowRoot, { childList: true, subtree: true, attributes: true });
        // Nobody is coming: `submit` says so in the card, which is where "no
        // agent is ready on this machine" belongs.
        const timer = setTimeout(done, within);
      });
    }

    // ---------------------------------------------------------- loading

    async load() {
      this.saveTail();
      this.tail = null;
      this.off?.();
      this.off = null;
      this.offQueue?.();
      this.offQueue = null;
      this.resetLog();
      this.applyQueueCombine(false);
      this.composerChips = this.composerChips.filter((chip) => chip.kind === 'model' || chip.kind === 'effort');
      this.renderChips();
      this.clearAttachments();
      this.skipSelection = false;
      this.updateContext();
      this.editedFiles = new Set();

      const id = this.getAttribute('conversation');
      this.loadedId = id;
      const token = Symbol('load');
      this.loading = token;
      // Everything a chat opens with is asked for at once. The transcript is
      // what the person came for, so it is drawn the moment it lands; the
      // setup around it (models, usage) fills in as its own answers come.
      const cached = id ? readTail(id) : null;
      const skills = this.api?.skills?.().catch(() => []) ?? [];
      const opened = id ? this.api.conversation(id, cached ? { after: cached.seq } : { turns: TAIL_TURNS }) : null;
      opened?.catch(() => {});
      const providers = id ? this.api.providers().catch(() => []) : null;
      const projects = id ? this.api.projects?.().catch(() => []) ?? [] : null;
      if (cached) {
        this.meta = cached.meta;
        this.paintMast();
        this.replay(cached.events);
        this.seen = Math.max(this.seen, cached.seq);
        this.setEarlier(cached);
        this.tail = { ...cached, events: [...cached.events] };
      }
      this.skills = await skills;

      if (!id) {
        this.meta = null;
        this.paintMast();
        this.paintFailover();
        await this.showPicker(token);
        return;
      }
      this.setup.hidden = false;
      this.agentLabel.hidden = false;
      // A started conversation keeps its project; the picker is for new ones.
      this.projectLabel.hidden = true;
      try {
        let slice = await opened;
        if (this.loading !== token) return;
        let over = Boolean(cached);
        if (over && (slice.events?.length ?? 0) > CATCH_UP_MAX) {
          this.resetLog();
          over = false;
          slice = await this.api.conversation(id, { turns: TAIL_TURNS });
          if (this.loading !== token) return;
        }
        const { meta } = slice;
        const events = slice.events ?? [];
        this.meta = meta;
        this.paintMast();
        if (over) {
          // The copy is on screen; what happened since goes on after it.
          this.replay(events);
          this.tail.meta = meta;
          for (const event of events) this.tail.events.push(event);
        } else {
          this.replay(events);
          this.seen = Math.max(this.seen, slice.seq ?? 0);
          this.setEarlier(slice);
          this.tail = { meta, events: [...events], earlier: slice.earlier ?? null, older: slice.older ?? [], seq: this.seen };
        }
        this.tail.seq = this.seen;
        this.follow(id, token);
        const [providerList, projectList] = await Promise.all([providers, projects]);
        if (this.loading !== token) return;
        this.pendingFailover = null;
        this.paintFailover();
        this.applyQueueCombine(Boolean(meta.queueCombine));
        this.projectList = projectList;
        this.providerList = sortProviders(providerList);
        this.mode = meta.mode || '';
        this.fillAgents(meta.provider);
        await this.syncCatalog({ model: meta.model, effort: meta.effort });
        this.paintPresets({ initial: true });
        this.paintMast();
        this.dispatchEvent(new CustomEvent('meta', { detail: { meta }, bubbles: true, composed: true }));
      } catch (err) {
        if (this.loading !== token) return;
        // A copy of a chat the host no longer has is not the chat.
        if (cached) {
          writeTail(id, null);
          this.tail = null;
          this.resetLog();
        }
        this.system(`This conversation could not be opened: ${err.message}`, true);
        return;
      }
      await this.refreshChrome();
      if (this.loading !== token) return;
      this.offAll?.();
      this.others = new Map();
      this.offAll = this.api.on('*', (summary) => {
        if (this.loading !== token || !summary?.id) return;
        // A discarded chat sends its id and nothing else.
        if (summary.removed) this.others.delete(summary.id);
        else this.others.set(summary.id, summary);
        // This chat's own row: the host names a new chat once its first turn
        // is over, and the mast should say so without a reload. paintMast
        // leaves the heading alone while it has the caret, so a rename
        // arriving mid-edit cannot take the words out from under someone.
        if (summary.id === id && !summary.removed && summary.title && summary.title !== this.meta?.title) {
          this.meta = { ...(this.meta ?? {}), ...summary };
          this.paintMast();
          this.paintFailover();
          this.dispatchEvent(new CustomEvent('meta', { detail: { meta: this.meta }, bubbles: true, composed: true }));
        }
        if (summary.id === id && !summary.removed) {
          let previous = this.meta ?? {};
          // Another page put this chat on another login, or a turn started on one.
          if ((summary.account ?? null) !== (previous.account ?? null) || (summary.accountUsed ?? null) !== (previous.accountUsed ?? null)) {
            this.meta = { ...previous, account: summary.account ?? null, accountUsed: summary.accountUsed ?? null, accountUsedLabel: summary.accountUsedLabel ?? null };
            previous = this.meta;
            this.fillAccounts();
            this.paintTags();
          }
          const setupChanged = summary.provider !== previous.provider
            || summary.model !== previous.model
            || summary.effort !== previous.effort;
          const failoverChanged = summary.failover && summary.failover !== previous.failover;
          if ((setupChanged && summary.provider) || failoverChanged) {
            this.meta = {
              ...previous,
              provider: summary.provider ?? previous.provider,
              model: summary.model,
              effort: summary.effort,
              failover: summary.failover ?? previous.failover,
            };
            this.paintFailover();
            if (setupChanged && summary.provider) {
              this.fillAgents(summary.provider);
              this.syncCatalog({ model: summary.model, effort: summary.effort }).then(() => this.paintPresets());
            }
          }
        }
        this.alsoSoon();
      });
      // The stream only carries changes; a turn already running and silent
      // would otherwise go uncounted until it spoke.
      this.api.conversations?.().then((list) => {
        if (this.loading !== token) return;
        for (const summary of list ?? []) if (!this.others.has(summary.id)) this.others.set(summary.id, summary);
        this.paintAlso();
      }).catch(() => {});
      this.updateSendable();
    }

    async showPicker(token) {
      let providers = [];
      try {
        providers = await this.api.providers();
        this.skills = await this.api.skills().catch(() => []);
      } catch (err) {
        if (this.loading === token) this.system(`Agents could not be listed: ${err.message}`, true);
      }
      if (this.loading !== token) return;
      this.providerList = sortProviders(providers);
      const usable = this.providerList.filter((p) => p.installed && p.signedIn);
      const fallback = usable.find((p) => p.default) ?? usable[0];
      this.fillAgents(fallback?.id ?? '');
      await this.fillProjects();
      if (this.loading !== token) return;
      if (!fallback) this.system('No agent is ready on this machine. `npm run agents -- providers` says why.');
      this.mode = this.currentProvider()?.modes?.[0]?.id ?? '';
      await this.syncCatalog();
      this.paintPresets({ initial: true });
      // Only now: an agent, a project, a model and an effort to choose between.
      // Revealing the row before this point showed empty pills and a blank
      // status line, and fitPicker measured a row that had nothing in it yet.
      this.setup.hidden = false;
      this.picker.hidden = false;
      this.agentLabel.hidden = false;
      this.fitSetup();
      await this.loadChrome();
      if (this.loading !== token) return;
      const current = radioValue(this.shadowRoot, 'agent');
      const preferred = this.preferredProvider(usable);
      if (preferred?.id && current === (fallback?.id ?? '') && preferred.id !== current) {
        this.fillAgents(preferred.id);
        this.mode = this.currentProvider()?.modes?.[0]?.id ?? '';
        await this.syncCatalog();
        this.paintPresets({ initial: true });
      } else {
        this.applyAgentDisabled();
        this.paintPresets();
        this.paintStatus();
      }
      this.paintMast();
      this.updateSendable();
    }

    unsignedAgentIds() {
      return new Set((this.providerList ?? []).filter((item) => !(item.installed && item.signedIn)).map((item) => item.id));
    }

    claudeMeter() {
      // A chat on another login is out when that login is, not the default one.
      const account = this.currentAccount();
      if (account && account.id !== 'personal') return (this.usageMeters ?? []).find((item) => item.account === account.id) ?? null;
      return (this.usageMeters ?? []).find((item) => item.id === 'claude-subscription' || String(item.id ?? '').startsWith('claude')) ?? null;
    }

    // Not knowing is not being out — of a meter that is missing, and equally
    // of one that is present but unreadable. The usage API rate-limits often,
    // and a 429 says nothing whatsoever about quota; locking every Claude
    // model over it would take the drive away from someone who is signed in
    // and has plenty left. Being genuinely out is `used >= 100`, which is
    // read off the meter separately and only when the meter could be read.
    claudeUnavailable() {
      const signedIn = (this.providerList ?? []).some((item) => String(item.id ?? '').startsWith('claude') && item.installed && item.signedIn);
      if (!signedIn) return false;
      const meter = this.claudeMeter();
      return meter ? usageAvailable(meter) && Number(meter.used) >= 100 : false;
    }

    disabledAgentIds() {
      const ids = this.unsignedAgentIds();
      if (this.claudeUnavailable()) {
        ids.add('claude-subscription');
        ids.add('claude-api');
      }
      return ids;
    }

    presetDisabled(preset) {
      if (!preset) return true;
      return this.claudeUnavailable() && this.presetProviderIds(preset).some((id) => String(id).startsWith('claude'));
    }

    /** The projects a new conversation can start in: the drive first, then
     *  whatever the settings panel registered. The `project` attribute (the
     *  drawer sets `drive`) or `settings.defaultProject` picks the default. */
    async fillProjects(value = null) {
      let projects = [];
      try {
        projects = await this.api.projects();
      } catch {
        projects = [{ id: 'drive', name: 'Drive' }];
      }
      this.projectList = projects;
      let wanted = value ?? this.getAttribute('project');
      if (!wanted) {
        try {
          wanted = (await this.api.settings()).defaultProject;
        } catch { /* the drive */ }
      }
      wanted = projects.some((p) => p.id === wanted) ? wanted : 'drive';
      fillRadios(this.projectBox, 'project', projects.map((p) => ({ id: p.id, label: p.name })), { empty: null, value: wanted });
      this.projectLabel.hidden = false;
      this.fitSetup();
    }

    /** Other conversations running in this conversation's project right now. */
    workingHere() {
      const id = this.getAttribute('conversation');
      const mine = this.meta?.project ?? 'drive';
      return [...(this.others?.values() ?? [])]
        .filter((s) => s.id !== id && !s.archived && (s.project ?? 'drive') === mine && (s.status === 'running' || s.running));
    }

    /** News of the other chats comes in bursts: the line is drawn once for
     *  each. */
    alsoSoon() {
      this.alsoTimer ??= setTimeout(() => {
        this.alsoTimer = null;
        this.paintAlso();
      }, 120);
    }

    /** One fact, two readings. A desk has the room to name them; a phone mast
     *  is one line, so it carries the count and the names are a tap away.
     *  Both are drawn every time and the density picks which one shows, so
     *  the line never has to be rebuilt when a pane becomes a phone. */
    paintAlso() {
      if (!this.also) return;
      const rows = this.workingHere();
      const names = rows.map((s) => s.title || 'New Chat');
      this.also.hidden = !rows.length;
      this.alsoLong.textContent = rows.length ? `Also working here: ${rows.length} — ${names.join(', ')}` : '';
      this.alsoShort.textContent = rows.length ? `+${rows.length} here` : '';
      this.also.title = names.join(', ');
      this.also.setAttribute('aria-label', rows.length ? `Also working here: ${names.join(', ')}` : '');
    }

    /** The page owns the list, because the page is what can open one of them:
     *  a tap on the count says who they are and lets the page put them in its
     *  own actions sheet. */
    announceWorkingHere() {
      const rows = this.workingHere();
      if (!rows.length) return;
      this.dispatchEvent(new CustomEvent('marble:agent-working-here', {
        bubbles: true,
        composed: true,
        detail: { ids: rows.map((s) => s.id), names: rows.map((s) => s.title || 'New Chat') },
      }));
    }

    fillAgents(value) {
      fillRadios(this.agentBox, 'agent', (this.providerList ?? []).map((provider) => ({
        id: provider.id,
        label: provider.installed && provider.signedIn ? provider.label : `${provider.label} — ${provider.detail}`,
      })), { empty: null, value: value ?? '', disabled: this.disabledAgentIds() });
      this.fillGroups();
    }

    applyAgentDisabled() {
      const disabled = this.disabledAgentIds();
      // And what the chosen account does not pay for (a lab whose Claude is off).
      const view = this.groupView();
      const group = view ? this.currentGroup(view) : null;
      for (const cli of group?.clis ?? []) if (!cli.ok) disabled.add(cli.id);
      for (const input of this.agentBox?.querySelectorAll('input[name="agent"]') ?? []) {
        input.disabled = disabled.has(input.value);
      }
    }

    preferredProvider(usable = []) {
      // Claude spent: Cursor if it is here, else Codex.
      const elsewhere = usable.find((item) => item.id === 'cursor') ?? usable.find((item) => item.id === 'codex');
      if (elsewhere && (this.claudeUnavailable() || Number(this.claudeMeter()?.used) >= 100)) return elsewhere;
      return usable.find((item) => item.default) ?? usable[0] ?? null;
    }

    currentProvider() {
      const id = radioValue(this.shadowRoot, 'agent') || this.meta?.provider;
      return this.providerList?.find((p) => p.id === id) ?? null;
    }

    currentModel() {
      const provider = this.currentProvider();
      const id = radioValue(this.shadowRoot, 'model');
      return this.pickerModels(provider).find((item) => item.id === id)
        ?? (provider?.models ?? []).find((item) => item.id === id)
        ?? null;
    }

    pickerModels(provider) {
      const models = provider?.models ?? [];
      return provider?.id === 'cursor' ? pickCursorPickerModels(models) : models;
    }

    catalogPicks() {
      return {
        model: radioValue(this.shadowRoot, 'model') || null,
        effort: radioValue(this.shadowRoot, 'effort') || null,
        mode: this.mode || null,
      };
    }

    /** `switched` is a pick of another agent: a model or an effort only the
     *  last agent knew is left behind, not carried over and saved as this
     *  one's (gpt-6-astra as Claude's model fails Claude's first turn). */
    async syncCatalog({ model, effort, switched = false } = {}) {
      const provider = this.currentProvider();
      if (provider?.id && this.api?.skills) {
        this.skills = await this.api.skills(provider.id).catch(() => this.skills ?? []);
      }
      let settings = {};
      try {
        settings = await this.api.settings();
      } catch { /* defaults from the provider list */ }
      const id = provider?.id;
      const models = this.pickerModels(provider);
      // A Claude family id (`opus`) is not a Cursor model. Leaving it checked
      // when the CLI switches makes the next turn ask Cursor for `opus-high`,
      // which Cursor rejects by printing its entire model list.
      const claudeFamily = new Set(['haiku', 'sonnet', 'opus-5-5', 'opus', 'fable']);
      // A started conversation keeps the model it was started with. A composer
      // with no conversation yet opens on the last model this person chose —
      // which is what `settings.models` holds, and what the next conversation
      // the host starts will be given. (radioValue answers '' rather than
      // undefined when nothing is checked, so `??` would never reach here.)
      const fresh = !this.getAttribute('conversation');
      let modelValue = model ?? radioValue(this.shadowRoot, 'model') ?? '';
      if (!modelValue && fresh) modelValue = settings.models?.[id] ?? '';
      let effortValue = effort ?? radioValue(this.shadowRoot, 'effort') ?? '';
      if (!effortValue && fresh) effortValue = settings.efforts?.[id] ?? '';
      const split = splitCursorModel(modelValue);
      if (id === 'cursor' && claudeFamily.has(modelValue)) {
        const saved = settings.models?.[id] ?? '';
        const savedFamily = splitCursorModel(saved).family;
        const grok = models.find((item) => item.id !== 'auto' && /grok/i.test(`${item.id} ${item.label ?? ''}`));
        modelValue = models.some((item) => item.id === savedFamily) ? savedFamily : (grok?.id ?? '');
        if (!effortValue) effortValue = settings.efforts?.[id] || 'high';
      } else if (split.family && models.some((item) => item.id === split.family)) {
        if (!effortValue) effortValue = split.effort;
        modelValue = split.family;
      }
      if (switched && modelValue && !models.some((item) => item.id === modelValue)) {
        const saved = settings.models?.[id] ?? '';
        const savedFamily = splitCursorModel(saved).family || saved;
        modelValue = models.some((item) => item.id === savedFamily) ? savedFamily : '';
        effortValue = settings.efforts?.[id] ?? '';
      }
      const lockClaude = this.claudeUnavailable() && String(id ?? '').startsWith('claude');
      this.modelLabel.hidden = !models.length;
      fillRadios(this.modelBox, 'model', models, {
        empty: String(id ?? '').startsWith('claude') ? null : 'Default',
        value: modelValue,
        disabled: lockClaude ? new Set(models.map((item) => item.id)) : new Set(),
      });
      this.syncEfforts({ effort: effortValue, fit: switched });
      this.fillAccounts();
      if (!this.mode) this.mode = provider?.modes?.[0]?.id ?? '';
      this.paintStatus();
      this.fitSetup();
    }

    /** `fit` is a pick of another model or agent: an effort this one does not
     *  take is let go rather than kept as a choice of its own. */
    syncEfforts({ effort, fit = false } = {}) {
      const family = this.currentModel();
      const nested = family?.efforts ?? [];
      const efforts = nested.length
        ? nested
        : (this.currentProvider()?.efforts ?? []).map((level) => ({ id: level, label: level }));
      this.effortLabel.hidden = !efforts.length;
      const lockClaude = this.claudeUnavailable() && String(this.currentProvider()?.id ?? '').startsWith('claude');
      const bare = !(nested.length && !family?.hasBare);
      let value = effort ?? radioValue(this.shadowRoot, 'effort') ?? nested[0]?.id ?? '';
      if (fit && value && !efforts.some((item) => item.id === value)) value = bare ? '' : nested[0]?.id ?? '';
      fillRadios(this.effortBox, 'effort', efforts, {
        empty: bare ? 'Default' : null,
        value,
        disabled: lockClaude ? new Set(efforts.map((item) => item.id)) : new Set(),
      });
      this.fitSetup();
    }

    persistCatalog() {
      const id = this.getAttribute('conversation');
      const { model, effort } = this.catalogPicks();
      const provider = radioValue(this.shadowRoot, 'agent') || this.meta?.provider || null;
      if (this.meta) this.meta = { ...this.meta, model, effort, ...(provider ? { provider } : {}) };
      this.paintTags();
      this.paintStatus();
      this.rememberPick(provider, model, effort);
      if (!id || !this.api?.update) return;
      this.api.update(id, { model, effort, ...(provider ? { provider } : {}) }).catch((err) => this.system(err.message, true));
    }

    /** The agent and model a person just chose are the ones they will want on
     *  the next conversation too, so a pick in any composer is also the host's
     *  default — the same setting the Settings panel writes, and the one
     *  `POST /agent/conversations` fills a new conversation from. Only a pick
     *  reaches here: loading a conversation syncs the picker without persisting
     *  it, so opening an old conversation never moves the default. */
    rememberPick(provider, model, effort) {
      if (!provider || !this.api?.saveSettings) return;
      this.api
        .saveSettings({
          defaultProvider: provider,
          models: { [provider]: model ?? '' },
          efforts: { [provider]: effort ?? '' },
        })
        .catch(() => { /* the conversation itself still has the pick */ });
    }

    persistMode() {
      const id = this.getAttribute('conversation');
      if (this.meta) this.meta = { ...this.meta, mode: this.mode || null };
      this.paintStatus();
      if (!id || !this.api?.update) return;
      this.api.update(id, { mode: this.mode || null }).catch((err) => this.system(err.message, true));
    }

    presetProviderIds(preset) {
      return preset.provider === 'claude-subscription' ? ['claude-subscription', 'claude-api'] : [preset.provider];
    }

    resolvePresetProvider(preset) {
      const ids = this.presetProviderIds(preset);
      const current = radioValue(this.shadowRoot, 'agent') || this.meta?.provider;
      if (ids.includes(current)) {
        const match = this.providerList?.find((item) => item.id === current);
        if (match?.installed && match?.signedIn) return match;
      }
      return ids
        .map((id) => this.providerList?.find((item) => item.id === id))
        .find((item) => item?.installed && item?.signedIn) ?? null;
    }

    availablePresets() {
      // On an account, only the setups it pays for: Personal's are Claude's,
      // a lab's are Codex's while its Claude key is off.
      const view = this.groupView();
      const group = view ? this.currentGroup(view) : null;
      const allowed = group ? new Set(group.clis.filter((cli) => cli.ok).map((cli) => cli.id)) : null;
      return PRESETS.filter((preset) => {
        const provider = this.resolvePresetProvider(preset);
        if (!provider || (allowed && !allowed.has(provider.id))) return false;
        return !preset.listed || this.pickerModels(provider).some((item) => item.id === preset.model);
      });
    }

    resolvePresetModel(preset, provider) {
      const models = this.pickerModels(provider);
      if (models.some((item) => item.id === preset.model)) return preset.model;
      if (preset.provider === 'cursor') return models.find((item) => /grok/i.test(item.id))?.id || preset.model;
      if (preset.provider === 'codex') return models[0]?.id || preset.model;
      return preset.model;
    }

    /** The words a setup wears. Opus and Grok take the version from the
     *  catalog ("Opus 5.6", "Grok 4.7") so a newer model does not keep wearing
     *  last month's number. Effort is the other axis and is written after.
     *  Sonnet and Fable keep the name on the preset. */
    presetShownName(preset) {
      const word = EFFORT_WORD[preset?.effort] ?? '';
      const numbered = preset?.model === 'opus' || /grok/i.test(preset?.model ?? '') || preset?.provider === 'cursor' || preset?.provider === 'codex';
      if (!numbered) return preset?.name ?? '';
      const provider = this.resolvePresetProvider(preset);
      const id = provider ? this.resolvePresetModel(preset, provider) : preset.model;
      const fromCatalog = modelHead((provider ? this.pickerModels(provider) : []).find((item) => item.id === id)?.label);
      const head = fromCatalog || presetHead(preset);
      if (!word || head.toLowerCase().endsWith(` ${word.toLowerCase()}`)) return head;
      return `${head} ${word}`;
    }

    /** The model half of a setup's name, for the scrubber, where effort has
     *  its own axis and must not be repeated under the stop. */
    presetModelName(preset) {
      const shown = this.presetShownName(preset);
      const word = EFFORT_WORD[preset?.effort] ?? '';
      return word && shown.endsWith(` ${word}`) ? shown.slice(0, -(word.length + 1)) : shown;
    }

    matchingPreset() {
      const providerId = radioValue(this.shadowRoot, 'agent');
      const model = radioValue(this.shadowRoot, 'model');
      const effort = radioValue(this.shadowRoot, 'effort');
      return this.availablePresets().find((preset) => {
        const provider = this.resolvePresetProvider(preset);
        return this.presetProviderIds(preset).includes(providerId)
          && this.resolvePresetModel(preset, provider) === model
          && preset.effort === effort;
      }) ?? null;
    }

    /** What this setup is called when no saved one matches it — Opus tuned up
     *  to Max, or Haiku picked in the custom row. The model names itself and
     *  wears its effort, in the same shape a setup's name has, so the word in
     *  the bar is a true answer to "what am I about to run as" rather than a
     *  guess. Empty only when there is no model to name; the callers say
     *  "Custom" for that. */
    customSetupName() {
      const model = this.currentModel()?.label ?? '';
      if (!model) return '';
      const word = EFFORT_WORD[radioValue(this.shadowRoot, 'effort')] ?? '';
      return word && !model.toLowerCase().endsWith(word.toLowerCase()) ? `${model} ${word}` : model;
    }

    /** The name and brand the packed setups control falls back to, written on
     *  the track for fitPresets to read. Refreshed immediately before every
     *  fit rather than at paint time: syncCatalog and the setup sheet fit the
     *  row too, and a stale word here is the whole bug this guards against. */
    markCustomSetup() {
      if (!this.presetsEl) return;
      const custom = this.matchingPreset() ? '' : (this.customSetupName() || 'Custom');
      const provider = String(this.currentProvider()?.id ?? '');
      this.presetsEl.dataset.custom = custom;
      this.presetsEl.dataset.customBrand = custom
        ? (provider.startsWith('claude') ? 'anthropic' : provider === 'cursor' || provider === 'codex' ? provider : '')
        : '';
    }

    paintPresets({ initial = false } = {}) {
      const presets = this.availablePresets();
      this.presetsEl.hidden = !presets.length;
      this.customToggle.hidden = !presets.length;
      const match = this.matchingPreset();
      if (initial) this.customOpen = presets.length === 0;
      if (!presets.length) this.customOpen = true;
      const ids = presets.map((preset) => preset.id).join(',');
      if (this.presetsEl.dataset.ids !== ids) {
        this.presetsEl.dataset.ids = ids;
        this.presetsEl.replaceChildren();
        this.presetsEl._thumbAt = null;
        this.presetsEl._thumbVel = null;
        ensureThumb(this.presetsEl);
        for (const [index, preset] of presets.entries()) {
          const label = document.createElement('label');
          label.className = 'preset';
          label.dataset.index = String(index);
          const input = document.createElement('input');
          input.type = 'radio';
          input.name = 'preset';
          input.value = preset.id;
          input.checked = match?.id === preset.id && !this.presetDisabled(preset);
          input.disabled = this.presetDisabled(preset);
          const span = document.createElement('span');
          span.innerHTML = `${BRAND[preset.brand] ?? ''}${this.presetShownName(preset)}`;
          label.append(input, span);
          this.presetsEl.append(label);
        }
        armSeg(this.presetsEl);
        requestAnimationFrame(() => slideThumb(this.presetsEl, { animate: false }));
      } else {
        for (const input of this.presetsEl.querySelectorAll('input[name="preset"]')) {
          const preset = presets.find((item) => item.id === input.value);
          input.checked = match?.id === input.value && !this.presetDisabled(preset);
          input.disabled = this.presetDisabled(preset);
          const span = input.nextElementSibling;
          if (span && preset) span.innerHTML = `${BRAND[preset.brand] ?? ''}${this.presetShownName(preset)}`;
        }
        slideThumb(this.presetsEl, { animate: !initial });
      }
      this.customToggle.setAttribute('aria-expanded', String(this.customOpen));
      this.picker.hidden = presets.length > 0 && !this.customOpen;
      this.paintSetupChip();
      this.fitSetup();
    }

    setCustomOpen(open) {
      this.customOpen = open;
      this.customToggle.setAttribute('aria-expanded', String(open));
      const hasPresets = this.availablePresets().length > 0;
      this.picker.hidden = hasPresets && !open;
      if (!this.picker.hidden) {
        this.fitSetup();
        requestAnimationFrame(() => {
          for (const box of this.picker.querySelectorAll('.seg-opts')) slideThumb(box, { animate: false });
        });
      }
    }

    /** `effort` overrides the setup's own, which is how the scrubber commits a
     *  model the person tuned up or down off its resting effort. */
    async applyPreset(preset, { effort = null } = {}) {
      if (this.presetDisabled(preset)) return;
      const provider = this.resolvePresetProvider(preset);
      if (!provider) return;
      const switched = (radioValue(this.shadowRoot, 'agent') || this.meta?.provider) !== provider.id;
      if (switched) {
        this.fillAgents(provider.id);
        this.mode = this.currentProvider()?.modes?.[0]?.id ?? this.mode;
      }
      await this.syncCatalog({ model: this.resolvePresetModel(preset, provider), effort: effort ?? preset.effort });
      this.persistCatalog();
      if (switched) this.persistMode();
      this.paintPresets();
    }

    /** The stops, weakest first — the same order as the menu. A slider is
     *  pushed right to turn something up, so the strongest setup belongs at
     *  the right end.
     *  A setup you cannot pick is not a stop: landing on one and letting go
     *  would be a no-op the scrubber had promised. */
    scrubStops() {
      return this.availablePresets().filter((preset) => !this.presetDisabled(preset));
    }

    /** The efforts the stop you are on can be tuned through, weakest first.
     *  Cursor bakes effort into the model id and reports none, so there is
     *  nothing to tune there and the gauge says so by not being there. */
    scrubEfforts(preset) {
      const provider = this.resolvePresetProvider(preset ?? this.scrubPresets?.[this.scrubAt ?? 0]);
      return provider?.efforts ?? [];
    }

    buildScrub() {
      const presets = this.scrubStops();
      this.scrubPresets = presets;
      const ids = presets.map((preset) => preset.id).join(',');
      if (this.scrubEl.dataset.ids === ids) return presets;
      this.scrubEl.dataset.ids = ids;
      this.scrubEl.style.setProperty('--n', String(presets.length));
      this.scrubEl.setAttribute('aria-valuemax', String(Math.max(0, presets.length - 1)));
      // Every word and every bar is built once and then only lit, never
      // rewritten: swapping textContent would resize the row under the model
      // name and cross-fading needs both words present at the same time.
      const efforts = this.scrubEfforts(presets[0]);
      const now = h('div', 'scrub-now');
      now.append(h('span', 'scrub-model'), effortStack(efforts), effortGauge(efforts));
      const track = h('div', 'scrub-track');
      track.append(h('div', 'scrub-rail'), h('div', 'scrub-fill'), h('div', 'scrub-knob'));
      for (const preset of presets) {
        const stop = h('div', 'scrub-stop');
        const name = h('span', 'scrub-name', this.presetModelName(preset));
        // Each model's own effort, under its own name: the second axis is
        // remembered per model, and this is where you can see that.
        stop.append(h('div', 'scrub-dot'), name, effortStack(this.scrubEfforts(preset), 'scrub-stop-effort'));
        track.append(stop);
      }
      this.scrubEl.replaceChildren(now, track);
      return presets;
    }

    scrubIsOpen() {
      return Boolean(this.scrubEl?.classList.contains('is-open'));
    }

    /** True when the scrubber is up and the arrows are its to take. */
    openScrub() {
      if (this.scrubIsOpen()) return true;
      if (this.setup?.hidden || !this.scrubEl) return false;
      const presets = this.buildScrub();
      // One stop is a line with nowhere to go.
      if (presets.length < 2) return false;
      closeOpenSeg();
      const match = this.matchingPreset();
      let at = presets.findIndex((preset) => preset.id === match?.id);
      if (at < 0) {
        // No setup matches exactly, which is what a tuned effort leaves
        // behind — Opus at Max is no chip. The model alone still says which
        // stop you are standing on, and the gauge says the rest.
        const model = radioValue(this.shadowRoot, 'model');
        at = presets.findIndex((preset) => this.resolvePresetModel(preset, this.resolvePresetProvider(preset)) === model);
      }
      this.scrubFrom = at < 0 ? 0 : at;
      this.scrubAt = this.scrubFrom;
      // Effort is remembered per model, not carried across: turning Opus up
      // is a thing you meant about Opus, and arriving at Sonnet with it still
      // raised is a setting nobody asked for. Every other stop starts at its
      // own resting effort; the one you are on starts at the effort actually
      // set, so ⌃⌥ on Opus at Extra High does not quietly turn it down.
      this.scrubTuned = new Map(presets.map((preset) => [preset.id, preset.effort]));
      const here = presets[this.scrubAt];
      const efforts = this.scrubEfforts(here);
      const current = radioValue(this.shadowRoot, 'effort');
      if (here) this.scrubTuned.set(here.id, efforts.includes(current) ? current : here.effort ?? efforts[0] ?? '');
      this.scrubFromEffort = this.scrubEffort();
      this.scrubEl.classList.add('is-open');
      raiseMenu(this.scrubEl);
      // Centred over the whole bar and keeping its own width: a scrubber hung
      // off the ••• would sit in the corner it came from, and this is about
      // the prompt, which is the middle.
      floatMenu(this.bar, this.scrubEl, { align: 'center', hug: false });
      this.paintScrub({ animate: false });
      scrubOpen = this;
      return true;
    }

    paintScrub({ animate = true } = {}) {
      const presets = this.scrubPresets ?? [];
      const at = Math.min(Math.max(0, this.scrubAt ?? 0), presets.length - 1);
      const preset = presets[at];
      if (!preset) return;
      const track = this.scrubEl.querySelector('.scrub-track');
      const fill = this.scrubEl.querySelector('.scrub-fill');
      const knob = this.scrubEl.querySelector('.scrub-knob');
      [...this.scrubEl.querySelectorAll('.scrub-stop')].forEach((stop, index) => {
        stop.classList.toggle('is-at', index === at);
        const name = stop.querySelector('.scrub-name');
        if (name && presets[index]) name.textContent = this.presetModelName(presets[index]);
      });
      // BRAND is this file's own constant, not anything an agent said.
      const model = this.scrubEl.querySelector('.scrub-model');
      model.innerHTML = BRAND[preset.brand] ?? '';
      model.append(document.createTextNode(this.presetModelName(preset)));
      // Light the word and the bars rather than rewriting them: the stack is
      // already as wide as its longest word, so nothing beside it moves, and
      // the word being replaced is still there to leave while the new one
      // arrives. `data-at` carries the level to the colour scale.
      const efforts = this.scrubEfforts(preset);
      const here = this.scrubEffort();
      const step = efforts.indexOf(here);
      const effortEl = this.scrubEl.querySelector('.scrub-effort');
      const gauge = this.scrubEl.querySelector('.scrub-gauge');
      effortEl.hidden = step < 0;
      gauge.hidden = step < 0;
      this.scrubEl.dataset.at = step < 0 ? '' : here;
      lightEffort(effortEl, here);
      lightEffort(gauge, here, efforts);
      // Each stop wears the effort it is remembering, so moving away and back
      // is visibly the same setting rather than a guess.
      [...this.scrubEl.querySelectorAll('.scrub-stop')].forEach((stop, index) => {
        lightEffort(stop.querySelector('.scrub-stop-effort'), this.scrubTuned?.get(presets[index]?.id));
      });
      // Dot centre to dot centre: the track less one stop's width.
      const span = Math.max(0, track.clientWidth * (1 - 1 / Math.max(1, presets.length)));
      const atPx = Math.round(span * (presets.length > 1 ? at / (presets.length - 1) : 0));
      if (!animate) {
        fill.style.transition = 'none';
        knob.style.transition = 'none';
      }
      fill.style.width = `${atPx}px`;
      knob.style.transform = `translateX(${atPx}px)`;
      if (!animate) {
        // Flush the jump, then hand the transitions back for the arrows.
        void this.scrubEl.offsetWidth;
        fill.style.transition = '';
        knob.style.transition = '';
      }
      this.scrubEl.setAttribute('aria-valuenow', String(at));
      this.scrubEl.setAttribute('aria-valuetext', [this.presetModelName(preset), EFFORT_WORD[here] ?? here].filter(Boolean).join(', '));
    }

    /** The effort remembered for the stop the scrubber is on. */
    scrubEffort(index = this.scrubAt) {
      const preset = (this.scrubPresets ?? [])[index ?? 0];
      return preset ? this.scrubTuned?.get(preset.id) ?? preset.effort ?? '' : '';
    }

    /** Stops at the ends rather than wrapping: a timeline has two of them,
     *  and holding an arrow down should come to rest, not cycle. */
    moveScrub(delta) {
      const presets = this.scrubPresets ?? [];
      if (!this.scrubIsOpen() || presets.length < 2) return;
      const next = Math.min(presets.length - 1, Math.max(0, (this.scrubAt ?? 0) + delta));
      if (next === this.scrubAt) return;
      this.scrubAt = next;
      // Nothing to carry over: the stop you arrive at wears whatever effort
      // it was left at, which is its own.
      this.paintScrub();
    }

    /** The other axis, and only for the model it is pointing at. Same shape
     *  as moveScrub, and the same ends. */
    tuneScrub(delta) {
      if (!this.scrubIsOpen()) return;
      const preset = (this.scrubPresets ?? [])[this.scrubAt ?? 0];
      const efforts = this.scrubEfforts(preset);
      if (!preset || efforts.length < 2) return;
      const step = efforts.indexOf(this.scrubEffort());
      const next = Math.min(efforts.length - 1, Math.max(0, (step < 0 ? 0 : step) + delta));
      if (efforts[next] === this.scrubEffort()) return;
      this.scrubTuned.set(preset.id, efforts[next]);
      this.paintScrub();
    }

    /** Letting go is the decision. Applying on every arrow would persist the
     *  setup — a write per step — for choices you were only scrubbing past. */
    closeScrub({ commit = true } = {}) {
      if (!this.scrubIsOpen()) return;
      this.scrubEl.classList.remove('is-open');
      if (scrubOpen === this) scrubOpen = null;
      const effort = this.scrubEffort();
      const moved = this.scrubAt !== this.scrubFrom || effort !== this.scrubFromEffort;
      const chosen = commit && moved ? (this.scrubPresets ?? [])[this.scrubAt] : null;
      clearTimeout(this.scrubEl._unfloat);
      const settle = () => {
        if (this.scrubIsOpen()) return;
        dropMenu(this.scrubEl);
        unfloatMenu(this.scrubEl);
      };
      if (reduceMotion()) settle();
      else this.scrubEl._unfloat = setTimeout(settle, MENU_MS + 60);
      if (chosen) this.applyPreset(chosen, { effort: effort || null });
    }

    fitSetup() {
      // Once a frame: every turn a transcript reads back starts and stops the
      // running state, and each fit lays the whole pane out.
      if (this.fitFrame) return;
      this.fitFrame = requestAnimationFrame(() => {
        this.fitFrame = 0;
        // One row first; the fits below wrap the bar only if they must.
        delete this.bar.dataset.wrap;
        delete this.setupRow?.dataset.wrap;
        if (!this.picker?.hidden) fitPicker(this.picker);
        this.markCustomSetup();
        fitPresets(this.presetsEl);
      });
    }

    // ------------------------------------------------------ the setup sheet
    //
    // On a phone the whole setup row — two pickers, a scrubber and the mode —
    // is a line of 21px words, none of which a thumb can hit. It folds into
    // one chip that says what the next turn will run as, and comes back as a
    // sheet from the bottom when you tap it. The sheet holds the *same* nodes,
    // moved there and moved back: nothing is rebuilt, so a pick made down here
    // is a pick the composer already had, and the desk's row is untouched.

    /** What the row says, in the two words a thumb has room for. The mode
     *  rides along only when it is not the one the CLI would have chosen —
     *  the chip is for what is unusual about this turn. */
    setupChipLabel() {
      const provider = this.currentProvider();
      const modes = provider?.modes ?? [];
      const mode = modes.find((item) => item.id === this.mode);
      const preset = this.matchingPreset();
      const view = this.groupView();
      const group = view ? this.currentGroup(view) : null;
      const plan = group && group.logins.length > 1 && provider?.id === 'claude-subscription' ? this.groupPlan(group) : null;
      const who = group ? [group.label, plan?.label].filter(Boolean).join(' ') : '';
      const parts = [who || provider?.label || 'Agent', (preset ? this.presetShownName(preset) : '') || this.customSetupName() || 'Custom'];
      if (mode && modes[0] && mode.id !== modes[0].id) parts.push(mode.label);
      return parts.join(' · ');
    }

    paintSetupChip() {
      if (!this.setupChip) return;
      // The chip stands for the row, so it is there exactly when the row is:
      // nothing to configure, nothing to open.
      this.setupChip.hidden = Boolean(this.setup?.hidden) && !this.sheetWanted;
      if (this.setupSheetMode) this.setupSheetMode.hidden = Boolean(this.modeButton?.hidden);
      const label = this.setupChipLabel();
      this.setupChipWhat.textContent = label;
      this.setupChip.setAttribute('aria-label', `Setup: ${label}`);
    }

    armSetupSheet() {
      this.setupChip.addEventListener('click', () => this.toggleSetupSheet());
      this.setupScrim.addEventListener('click', () => this.closeSetupSheet());
      this.setupSheet.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.closeSetupSheet();
      });
      // A sheet a finger drives: 1:1 down the screen from wherever it was
      // grabbed, resisting past the top, and the decision on release is the
      // direction the finger was going, not where it happened to stop.
      const grab = { id: null, from: 0, y: 0, v: 0, t: 0 };
      this.setupHandle.addEventListener('pointerdown', (event) => {
        if (grab.id !== null) return;
        grab.id = event.pointerId;
        grab.from = this.sheetAt;
        grab.y = event.clientY;
        grab.v = 0;
        grab.t = event.timeStamp;
        this.stopSheetSpring?.();
        this.stopSheetSpring = null;
        this.setupHandle.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      this.setupHandle.addEventListener('pointermove', (event) => {
        if (grab.id !== event.pointerId) return;
        const height = this.setupSheet.offsetHeight || 1;
        const over = grab.from + (event.clientY - grab.y) / height;
        this.setSheetAt(Math.min(1, over < 0 ? -rubberband(-over * height, height) / height : over));
        const dt = event.timeStamp - grab.t;
        if (dt > 0) grab.v = ((event.clientY - grab.y) / dt) * 1000;
        grab.y = event.clientY;
        grab.t = event.timeStamp;
      });
      const release = (event) => {
        if (grab.id !== event.pointerId) return;
        grab.id = null;
        if (this.setupHandle.hasPointerCapture?.(event.pointerId)) this.setupHandle.releasePointerCapture(event.pointerId);
        const drifting = Math.abs(grab.v) < 60;
        if (drifting ? this.sheetAt > 0.5 : grab.v > 0) this.closeSetupSheet({ velocity: grab.v });
        else this.openSetupSheet({ velocity: grab.v });
      };
      this.setupHandle.addEventListener('pointerup', release);
      this.setupHandle.addEventListener('pointercancel', release);
    }

    /** 0 is open, 1 is gone. One number, read by the transform and the scrim
     *  together, so a drag moves both in step. */
    setSheetAt(at) {
      this.sheetAt = at;
      this.setupSheet.style.setProperty('--at', String(at));
      this.setupScrim.style.setProperty('--at', String(at));
    }

    springSheet(to, velocity = 0, done) {
      this.stopSheetSpring?.();
      this.stopSheetSpring = null;
      if (reduceMotion()) {
        // No slide: the CSS crossfades, and the sheet is only really gone
        // once that fade is over.
        this.setSheetAt(to);
        if (done) setTimeout(done, 150);
        return;
      }
      const height = this.setupSheet.offsetHeight || 1;
      this.stopSheetSpring = spring({
        from: this.sheetAt,
        to,
        velocity: velocity / height,
        // A drawer, Apple's values: it carries the flick that threw it.
        damping: 0.8,
        response: 0.3,
        onFrame: (value) => this.setSheetAt(value),
        onDone: () => {
          this.stopSheetSpring = null;
          done?.();
        },
      });
    }

    toggleSetupSheet() {
      if (this.sheetWanted) this.closeSetupSheet();
      else this.openSetupSheet();
    }

    openSetupSheet({ velocity = 0 } = {}) {
      if (!this.setupSheet || this.setup?.hidden) return;
      const first = !this.sheetWanted;
      this.sheetWanted = true;
      // Nothing in the sheet is typed, and a keyboard left up would sit over
      // half of it: tapping the chip in mid-sentence puts the keys away, as
      // tapping a picker in Messages does. The draft keeps its words.
      if (first && keysUp() && this.shadowRoot.activeElement === this.input) this.input.blur();
      if (this.setupSheet.hidden) {
        this.setupHome = document.createComment('setup');
        this.setup.replaceWith(this.setupHome);
        this.modeHome = document.createComment('mode');
        this.modeButton.replaceWith(this.modeHome);
        this.setupSheetBody.append(this.setup);
        this.setupSheetMode.append(this.modeButton);
        this.setupScrim.hidden = false;
        this.setupSheet.hidden = false;
        this.setSheetAt(1);
        // Measured where it will actually be shown: fitting the pickers while
        // they were display:none read every segment as overflowing nothing.
        this.fitSetup();
      }
      if (first) this.setupChip.setAttribute('aria-expanded', 'true');
      this.springSheet(0, velocity);
    }

    closeSetupSheet({ velocity = 0 } = {}) {
      if (!this.sheetWanted) return;
      this.sheetWanted = false;
      this.setupChip?.setAttribute('aria-expanded', 'false');
      this.springSheet(1, velocity, () => this.restoreSetup());
    }

    /** The row goes back where it came from. Called when the sheet has
     *  finished leaving, and outright when this stops being a phone or leaves
     *  the page, because the bar is where those nodes live. */
    restoreSetup() {
      if (!this.setupHome) return;
      this.sheetWanted = false;
      this.stopSheetSpring?.();
      this.stopSheetSpring = null;
      closeSegMenus(this.shadowRoot);
      this.setupSheet.hidden = true;
      this.setupScrim.hidden = true;
      this.setSheetAt(1);
      this.setupHome.replaceWith(this.setup);
      this.modeHome.replaceWith(this.modeButton);
      this.setupHome = null;
      this.modeHome = null;
      this.setupChip?.setAttribute('aria-expanded', 'false');
      this.fitSetup();
    }

    cycleMode() {
      const modes = this.currentProvider()?.modes ?? [];
      if (!modes.length) return;
      this.mode = nextMode(modes, this.mode);
      this.persistMode();
    }

    async loadChrome() {
      try {
        const [usage, accounts] = await Promise.all([
          this.api.usage?.().catch(() => ({ meters: [] })),
          this.api.accounts?.().catch(() => null),
        ]);
        this.usageMeters = usage?.meters ?? [];
        if (accounts?.accounts) this.accountList = accounts.accounts;
        if (accounts?.groups) this.accountGroupList = accounts.groups;
      } catch {
        this.usageMeters = [];
      }
      this.fillAccounts();
      this.paintTags();
      if (this.groupView()) this.paintPresets();
    }

    /** The login this chat runs on next. A new chat has no meta yet, so its
     *  pick is the one waiting to go with its first message. */
    currentAccount() {
      const started = Boolean(this.getAttribute('conversation'));
      const choice = started ? this.meta?.account ?? null : this.pendingAccount ?? null;
      const target = this.api?.context?.().target || this.meta?.target || '';
      return accountFor(this.accountList, { choice, target });
    }

    /** Account sits beside Model and Effort when the drive has more than one
     *  Claude login and the chat is on Claude's own login (a key or starter
     *  credit pays the same whichever is picked). Auto is the folder's. */
    fillAccounts() {
      if (!this.accountBox) return;
      const provider = this.currentProvider()?.id ?? this.meta?.provider ?? '';
      const list = this.accountList ?? [];
      const grouped = this.fillGroups();
      const show = !grouped && list.length > 1 && provider === 'claude-subscription';
      this.accountLabel.hidden = !show;
      if (!show) return;
      const started = Boolean(this.getAttribute('conversation'));
      // A chat still opening has another chat's meta; its own fills this in.
      if (started && this.meta?.id && this.meta.id !== this.getAttribute('conversation')) return;
      const choice = (started ? this.meta?.account : this.pendingAccount) ?? '';
      const folder = accountFor(list, { target: this.api?.context?.().target || this.meta?.target || '' });
      fillRadios(this.accountBox, 'account', list.filter((item) => item.present !== false).map((item) => ({ id: item.id, label: item.label })), {
        empty: folder ? `Auto (${folder.label})` : 'Auto',
        value: choice,
      });
      this.fitSetup();
    }

    persistAccount() {
      const account = radioValue(this.shadowRoot, 'account') || null;
      const id = this.getAttribute('conversation');
      if (!id) {
        this.pendingAccount = account;
        return;
      }
      if (this.meta) this.meta = { ...this.meta, account };
      this.api.update(id, { account }).catch((err) => this.system(err.message, true));
    }

    // ------------------------------------------------------ account first
    //
    // A drive with more than one account to pay with (settings' claudeAccounts
    // grouped by `group`, and providerGroups filing another CLI under one)
    // offers the account before anything else: Personal, Work, Lab. The
    // CLI choice then holds only what that account pays for, and the models
    // follow the CLI as they always did. An account with two Claude plans
    // (Personal: Ultra and Max) wears the one in use as a tag, and a press on
    // the tag of the chosen account swaps to the other plan.

    /** The accounts offered, or null when there is only one to offer. */
    groupView() {
      const groups = this.accountGroupList ?? [];
      if (!groups.length || (groups.length < 2 && !groups.some((group) => group.providers?.length))) return null;
      const logins = this.accountList ?? [];
      const providers = this.providerList ?? [];
      const ready = (provider) => Boolean(provider?.installed && provider?.signedIn);
      const claude = providers.find((provider) => provider.id === 'claude-subscription');
      const filed = new Set(groups.flatMap((group) => group.providers ?? []));
      const view = groups.map((group) => {
        const members = (group.logins ?? []).map((id) => logins.find((item) => item.id === id)).filter(Boolean);
        const live = members.filter((item) => item.present !== false);
        const clis = [];
        if (members.length && claude) {
          clis.push({
            id: claude.id,
            label: claude.label,
            ok: ready(claude) && live.length > 0,
            hint: live.length ? '' : `${group.label}’s Claude is off for now`,
          });
        }
        for (const id of group.providers ?? []) {
          const provider = providers.find((item) => item.id === id);
          if (provider) clis.push({ id, label: provider.label, ok: ready(provider), hint: ready(provider) ? '' : provider.detail || '' });
        }
        return { id: group.id, label: group.label, logins: live, clis };
      });
      // A CLI no account names, ready on this machine, is an account of its own.
      for (const provider of providers) {
        if (String(provider.id).startsWith('claude') || filed.has(provider.id) || !ready(provider)) continue;
        view.push({ id: `cli-${provider.id}`, label: provider.label, logins: [], clis: [{ id: provider.id, label: provider.label, ok: true, hint: '' }] });
      }
      return view.filter((group) => group.clis.length);
    }

    /** The account the composer is on: the one that holds its Claude login,
     *  or the one its other CLI is filed under. */
    currentGroup(view = this.groupView()) {
      if (!view) return null;
      const provider = this.currentProvider()?.id ?? this.meta?.provider ?? '';
      if (provider === 'claude-subscription') {
        const login = this.currentAccount();
        const from = login?.from ?? null;
        return view.find((group) => group.logins.some((item) => item.id === (from ?? login?.id ?? 'personal')))
          ?? view.find((group) => group.logins.some((item) => item.id === login?.id))
          ?? null;
      }
      return view.find((group) => group.clis.some((cli) => cli.id === provider)) ?? null;
    }

    /** The plan an account would run on: the chat's own, when it is this
     *  account's, else its first; then whatever stands in while that one is
     *  out. */
    groupPlan(group, current = this.currentAccount()) {
      if (!group?.logins.length) return null;
      const target = this.api?.context?.().target || this.meta?.target || '';
      const own = current && group.logins.some((item) => item.id === (current.from ?? current.id)) ? current : null;
      return own ?? accountFor(this.accountList, { choice: group.logins[0].id, target });
    }

    /** Draws the Account choice and narrows the CLI choice to it. False when
     *  the drive has one account, and the old row stands. */
    fillGroups() {
      if (!this.groupBox) return false;
      const view = this.groupView();
      if (!view) {
        if (!this.groupLabel.hidden) {
          this.groupLabel.hidden = true;
          this.agentLabel.hidden = false;
        }
        return false;
      }
      const started = Boolean(this.getAttribute('conversation'));
      if (started && this.meta?.id && this.meta.id !== this.getAttribute('conversation')) return true;
      const current = this.currentAccount();
      const group = this.currentGroup(view);
      fillRadios(this.groupBox, 'group', view.map((item) => {
        const plan = item.logins.length > 1 ? this.groupPlan(item, current) : null;
        const other = plan ? item.logins.find((login) => login.id !== plan.id) : null;
        return {
          id: item.id,
          label: item.label,
          tag: plan?.label ?? '',
          hint: plan && item.id === group?.id && other ? `${item.label} on ${plan.label}. Press ${plan.label} to use ${other.label}` : '',
        };
      }), {
        empty: null,
        value: group?.id ?? '',
        disabled: new Set(view.filter((item) => !item.clis.some((cli) => cli.ok)).map((item) => item.id)),
      });
      // A word with a menu, like the setup beside it: the account you are on
      // is what the row says, the others are a press away.
      this.groupBox.classList.add('is-drop');
      syncSegCurrent(this.groupBox);
      this.groupLabel.hidden = false;
      if (group) {
        const cli = this.currentProvider()?.id ?? '';
        fillRadios(this.agentBox, 'agent', group.clis.map((item) => ({ id: item.id, label: item.label, hint: item.hint })), {
          empty: null,
          value: cli,
          disabled: new Set(group.clis.filter((item) => !item.ok || this.disabledAgentIds().has(item.id)).map((item) => item.id)),
        });
        this.agentLabel.hidden = group.clis.length < 2;
      }
      return true;
    }

    /** Puts the chat (or the one about to start) on Claude login `id`. */
    setLogin(id) {
      const conversation = this.getAttribute('conversation');
      if (!conversation) {
        this.pendingAccount = id;
        return;
      }
      if (this.meta) this.meta = { ...this.meta, account: id };
      this.api.update(conversation, { account: id }).catch((err) => this.system(err.message, true));
    }

    /** An account was picked: its CLI if the chat's is not one it pays for,
     *  and its Claude plan when that is the CLI. */
    async pickGroup(id) {
      const view = this.groupView();
      const group = view?.find((item) => item.id === id);
      if (!group) return;
      const was = this.currentProvider()?.id ?? '';
      const usable = group.clis.filter((cli) => cli.ok);
      const cli = usable.find((item) => item.id === was) ?? usable[0];
      if (!cli) return;
      if (cli.id === 'claude-subscription') {
        const plan = this.groupPlan(group);
        this.setLogin(plan?.from ?? plan?.id ?? group.logins[0].id);
      }
      if (cli.id !== was) {
        fillRadios(this.agentBox, 'agent', group.clis.map((item) => ({ id: item.id, label: item.label })), { empty: null, value: cli.id });
        this.mode = this.currentProvider()?.modes?.[0]?.id ?? this.mode;
        await this.syncCatalog({ switched: true });
        this.persistCatalog();
        this.persistMode();
        this.paintStatus();
      } else {
        this.fillGroups();
      }
      this.applyAgentDisabled();
      this.paintTags();
    }

    /** Claude picked inside an account: that account's plan. */
    loginForCli() {
      if (radioValue(this.shadowRoot, 'agent') !== 'claude-subscription') return;
      const view = this.groupView();
      const group = view?.find((item) => item.id === radioValue(this.shadowRoot, 'group'));
      if (!group?.logins.length) return;
      const plan = this.groupPlan(group);
      this.setLogin(plan?.from ?? plan?.id ?? group.logins[0].id);
    }

    /** A press on the plan tag of the chosen account swaps its plan. The tag
     *  sits under the radio that covers the whole pill, so it is found by
     *  where the press landed. */
    armPlanTag() {
      this.groupBox?.addEventListener('click', (event) => {
        const current = event.target.closest?.('.seg-current');
        const label = current ? null : event.target.closest?.('label');
        const input = current
          ? this.groupBox.querySelector('input[name="group"]:checked')
          : label?.querySelector('input[type="radio"]');
        const tag = (current ?? label)?.querySelector('.seg-tag');
        if (!input?.checked || !tag) return;
        const box = tag.getBoundingClientRect();
        if (event.clientX < box.left - 4 || event.clientX > box.right + 4) return;
        const group = this.groupView()?.find((item) => item.id === input.value);
        if (!group || group.logins.length < 2) return;
        const plan = this.groupPlan(group);
        const at = group.logins.findIndex((item) => item.id === (plan?.from ?? plan?.id ?? ''));
        const next = group.logins[(at + 1) % group.logins.length];
        event.preventDefault();
        event.stopPropagation();
        if (radioValue(this.shadowRoot, 'agent') !== 'claude-subscription') return;
        this.setLogin(next.id);
        // The swap is the pick: an open menu closes on it, and the word says
        // the plan now in use.
        collapseSegBox(this.groupBox);
        this.fillGroups();
        this.paintTags();
        this.paintPresets();
        this.fitSetup();
      }, { capture: true });
    }

    async refreshChrome() {
      await this.loadChrome();
      this.applyAgentDisabled();
      this.paintPresets();
      this.paintStatus();
    }

    /** The bar's only status: which mode the CLI runs in. Agent, model and
     *  project are the mast's tags; what changed is each turn's footer. */
    paintStatus() {
      const provider = this.currentProvider();
      const modes = provider?.modes ?? [];
      const mode = modes.find((item) => item.id === this.mode) ?? modes[0];
      this.modeButton.hidden = !mode;
      this.modeButton.textContent = mode?.label ?? '';
      this.paintSetupChip();
    }

    paintMast() {
      const id = this.getAttribute('conversation');
      this.mast.hidden = !id;
      if (!id) {
        this.heading.textContent = '';
        this.tagsEl.replaceChildren();
        this.paintTarget();
        return;
      }
      const title = this.meta?.title || 'New Chat';
      this.savedTitle = title;
      if (this.shadowRoot.activeElement !== this.heading) this.heading.textContent = title;
      this.paintTags();
      this.paintTarget();
    }

    /** The document this chat is working in, named in the mast beside the
     *  model it runs on. It used to ride in the pane's bar, which is the
     *  pane's own furniture — status, group, split, close. Where the work
     *  lands is a fact about the conversation, so it belongs on the line that
     *  already carries them, and it is drawn as the link it is. */
    paintTarget() {
      const target = this.meta?.target || '';
      this.targetJump.hidden = !target;
      this.targetWhat.textContent = target;
      const href = target ? window.marble?.href?.(target) : '';
      if (href) this.targetJump.href = href;
      else this.targetJump.removeAttribute('href');
      // No href, nowhere to go: the name still says where the work lands, but
      // the arrow would be promising a jump that would not happen.
      this.targetOut.hidden = !href;
      this.targetJump.title = target ? (href ? `Open ${target}` : target) : '';
    }

    /** The construction zone this conversation is drawing, or null. One row in
     *  the mast: a live dot, where the work is, and an arrow that goes there.
     *  It is the only thing in a chat that points back out at the document. */
    showZone(zone) {
      this.zone = zone && Array.isArray(zone.ids) && zone.ids.length ? zone : null;
      this.zoneRow.hidden = !this.zone;
      if (!this.zone) {
        this.dispatchEvent(new CustomEvent('zone', { detail: { zone: null }, bubbles: true, composed: true }));
        return;
      }
      const here = this.zone.path === window.marble?.app;
      this.zoneWhat.textContent = here ? 'Building here' : `Building in ${this.zone.path}`;
      this.zoneJump.title = here
        ? 'Scroll to what the agent is working on'
        : `Open ${this.zone.path} at what the agent is working on`;
      this.zoneJump.setAttribute('aria-label', this.zoneJump.title);
      this.dispatchEvent(new CustomEvent('zone', { detail: { zone: this.zone }, bubbles: true, composed: true }));
    }


    /** Same document: scroll to it. Another document: the jump is a navigation,
     *  and the ids ride in the hash so collab.js can land you on them. */
    goToZone() {
      const zone = this.zone;
      if (!zone) return;
      const at = zone.ids.map(encodeURIComponent).join(',');
      if (zone.path !== window.marble?.app) {
        location.href = `/a/${encodeURIComponent(zone.path)}#at=${at}`;
        return;
      }
      // Already here: no navigation, and no hash to leave in the history.
      dispatchEvent(new CustomEvent('marble:jump-to', { detail: { ids: [...zone.ids] } }));
    }

    paintTags() {
      const labels = new Map((this.providerList ?? []).map((provider) => [provider.id, provider]));
      const summary = {
        ...(this.meta ?? {}),
        provider: this.meta?.provider ?? radioValue(this.shadowRoot, 'agent'),
        model: radioValue(this.shadowRoot, 'model') || this.meta?.model,
        effort: radioValue(this.shadowRoot, 'effort') || this.meta?.effort,
      };
      this.tagsEl.replaceChildren();
      const projects = new Map((this.projectList ?? []).map((p) => [p.id, p]));
      const tags = conversationTags(summary, labels, projects);
      const account = summary.provider === 'claude-subscription' ? this.currentAccount() : null;
      const view = this.groupView();
      const group = view ? this.currentGroup(view) : null;
      if (group) {
        const plan = account && group.logins.length > 1 ? ` · ${account.label}` : '';
        const who = account ? accountWho(account) : '';
        tags.push({
          kind: 'account',
          label: `${group.label}${plan}`,
          hue: 5,
          title: `Runs on the ${group.label} account${plan ? ` (${account.label}${who ? `, ${who}` : ''})` : ''}${account?.how === 'folder' ? ', because of the folder this page is in' : ''}${account?.how === 'fallback' ? `, while ${account.fromLabel || 'the other plan'} is out` : ''}`,
        });
      } else if (account) {
        const who = accountWho(account);
        tags.push({
          kind: 'account',
          label: account.label,
          hue: 5,
          title: `Runs on the ${account.label} Claude account${who ? ` (${who})` : ''}${account.how === 'folder' ? ', because of the folder this page is in' : ''}`,
        });
      }
      for (const tag of tags) {
        const el = h('span', 'tag', tag.label);
        el.dataset.kind = tag.kind;
        el.dataset.hue = String(tag.hue);
        if (tag.title) el.title = tag.title;
        this.tagsEl.append(el);
      }
    }

    commitTitle() {
      const id = this.getAttribute('conversation');
      if (!id) return;
      const next = this.heading.textContent.replace(/\s+/g, ' ').trim();
      if (!next) {
        this.heading.textContent = this.savedTitle || 'New Chat';
        return;
      }
      if (next === this.savedTitle) return;
      this.savedTitle = next;
      this.meta = { ...(this.meta ?? {}), id, title: next };
      this.api.update(id, { title: next }).catch((err) => this.system(err.message, true));
      this.dispatchEvent(new CustomEvent('meta', { detail: { meta: this.meta }, bubbles: true, composed: true }));
    }

    // ---------------------------------------------------------- sending

    /** Words that go in front of whatever is typed, written by the page rather
     *  than the hand: Describe mode sets this to the reading of its marks, so
     *  the card it borrows sends "I marked up the page: …" ahead of the
     *  sentence without ever putting those words in the box. */
    get briefText() {
      try { return String(this.brief?.() ?? '').trim(); } catch { return ''; }
    }

    updateSendable() {
      const noAgent = !this.getAttribute('conversation') && !radioValue(this.shadowRoot, 'agent');
      const canSend = Boolean(this.input.value.trim())
        || Boolean(this.briefText)
        || this.attachments.length > 0
        || this.composerChips.some((chip) => chip.kind === 'skill' || chip.kind === 'compact');
      this.sendButton.disabled = this.sending || noAgent || !canSend;
      // On a phone the microphone takes Send's place while the box is empty.
      this.form.toggleAttribute('data-words', canSend);
      if (this.form.dataset.voice === 'listening') this.sendButton.disabled = false;
    }

    /** Whether the person has started a message here: the same test the send
     *  button makes, asked from outside. A chat nobody has typed into is a
     *  chat nobody would miss — it is what lets closing a brand-new pane
     *  discard it instead of filing it. The document chip does not count;
     *  the page put that there, not the person. */
    get drafting() {
      if (this.sending) return true;
      return Boolean(this.input?.value.trim())
        || this.attachments.length > 0
        || this.composerChips.some((chip) => chip.kind === 'skill' || chip.kind === 'compact');
    }

    /** What follows any change to the box: the attachment list, the empty
     *  marker and the send button. */
    onEdited() {
      this.syncChips();
      // A bullet with nothing in it is still something on screen: no placeholder over it.
      const empty = !this.input.value.trim() && !this.attachments.length && !this.input.querySelector('li');
      // Emptying the box by hand does not empty it: the browser keeps a <br>
      // behind as somewhere to put the caret, and the placeholder is an
      // ::after, so it drew on the line under that — a box twice as tall as a
      // line with the prompt sitting at the bottom of it. An empty box holds
      // its placeholder and nothing else.
      if (empty && this.input.firstChild && !this.composing) {
        const focused = this.shadowRoot.activeElement === this.input;
        this.input.replaceChildren();
        if (focused) placeCaret(this.input, 0);
      }
      this.input.toggleAttribute('data-empty', empty);
      this.updateSendable();
    }

    /** Setting the text keeps the chips: a token in the new text becomes the
     *  chip it named, and the document chip stays at the front. */
    setValue(text) {
      const before = this.orderedAttachments();
      fillEditor(this.input, text);
      const walker = document.createTreeWalker(this.input, NodeFilter.SHOW_TEXT);
      const nodes = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        TOKEN.lastIndex = 0;
        if (TOKEN.test(node.data)) nodes.push(node);
      }
      for (const node of nodes) {
        const frag = document.createDocumentFragment();
        let last = 0;
        TOKEN.lastIndex = 0;
        for (let m = TOKEN.exec(node.data); m; m = TOKEN.exec(node.data)) {
          frag.append(node.data.slice(last, m.index));
          const item = before[Number(m[2]) - 1];
          frag.append(item ? this.attachChip(item) : m[0]);
          last = m.index + m[0].length;
        }
        frag.append(node.data.slice(last));
        node.replaceWith(frag);
      }
      if (this.shadowRoot.activeElement === this.input) placeCaret(this.input);
      this.onEdited();
    }

    /** Kept for the callers that grew up with a textarea; the box sizes itself. */
    autosize() {
      this.onEdited();
    }

    /** What this message carries besides the words. The document it is about
     *  travels either way — a turn cannot exist without one — and the pane's
     *  own bar already names it, so naming it a second time inside the prose
     *  was one fact written twice, and a pill the caret had to step over every
     *  time the box was empty. What is left worth saying is the selection,
     *  which is a real choice about the next turn: it shows in the settings
     *  bar with the rest of them, only when there is one. */
    updateContext() {
      if (!this.selectionEl) return;
      const { selection = [] } = this.api?.context() ?? {};
      const count = this.skipSelection ? 0 : selection.length;
      this.selectionEl.hidden = !count;
      if (!count) {
        this.fitSetup();
        return;
      }
      this.selectionEl.replaceChildren();
      const label = h('span', 'selection-text', `${count} selected`);
      const clear = h('button', 'selection-clear', '×');
      clear.type = 'button';
      clear.setAttribute('aria-label', 'Don’t send the selection');
      clear.addEventListener('click', () => {
        this.skipSelection = true;
        this.updateContext();
        this.focusInput();
      });
      this.selectionEl.append(label, clear);
      this.selectionEl.title = `Sending ${count} selected line${count === 1 ? '' : 's'} from the document`;
      this.fitSetup();
    }

    async submit({ dispatch = null, spoken = false } = {}) {
      if (this.sending) return;
      // A drafted question was for this one message.
      if (this.draftPlaceholder != null) {
        this.input.dataset.placeholder = this.draftPlaceholder;
        this.draftPlaceholder = null;
        this.form.classList.remove('is-drafting');
      }
      const mode = dispatch ?? (this.running ? radioValue(this.shadowRoot, 'dispatch') || 'queue' : 'queue');
      let typed = this.input.value.trim();
      const slash = this.matchSlash(typed);
      if (slash?.kind === 'clear') {
        this.hideSlash();
        this.input.value = '';
        this.composerChips = [];
        this.renderChips();
        this.api.remember(null);
        this.removeAttribute('conversation');
        this.dispatchEvent(new CustomEvent('conversation', { detail: { id: null }, bubbles: true, composed: true }));
        this.load();
        return;
      }
      if (slash?.kind === 'model' || slash?.kind === 'effort') {
        this.hideSlash();
        if (slash.kind === 'model') {
          setRadioValue(this.shadowRoot, 'model', slash.id);
          this.syncEfforts();
        } else setRadioValue(this.shadowRoot, 'effort', slash.id);
        this.persistCatalog();
        this.input.value = slash.rest;
        typed = slash.rest;
        this.autosize();
        if (!typed && !this.composerChips.some((chip) => chip.kind === 'skill' || chip.kind === 'compact')) return;
      }
      const skillChips = this.composerChips.filter((chip) => chip.kind === 'skill');
      const compactChip = this.composerChips.some((chip) => chip.kind === 'compact');
      const brief = this.briefText;
      if (!typed && !brief && !skillChips.length && !compactChip && !this.attachments.length) return;

      let prompt = brief && !['skill', 'compact'].includes(slash?.kind) && !skillChips.length && !compactChip ? `${brief} ${typed}`.trim() : typed;
      if (compactChip || slash?.kind === 'compact') prompt = '/compact';
      else if (slash?.kind === 'skill') prompt = `/${slash.id}${slash.rest ? ` ${slash.rest}` : ''}`;
      else if (skillChips.length) prompt = `${skillChips.map((chip) => `/${chip.id}`).join(' ')}${typed ? ` ${typed}` : ''}`.trim();
      if (!prompt && !this.attachments.length) return;

      this.sending = true;
      this.updateSendable();
      try {
        // Attachments lead, because a long quotation read before the question
        // about it is the way round that a model answers well.
        const packed = await this.packAttachments();
        if (packed) prompt = `${packed}\n\n${prompt}`.trimEnd();
        const context = this.api.context();
        if (this.skipSelection) context.selection = [];
        let id = this.getAttribute('conversation');
        if (!id) {
          const provider = radioValue(this.shadowRoot, 'agent');
          if (!provider) throw new Error('Choose an agent first.');
          const picks = this.catalogPicks();
          const project = radioValue(this.shadowRoot, 'project') || 'drive';
          id = await this.api.start({
            provider,
            model: picks.model,
            effort: picks.effort,
            mode: picks.mode,
            project,
            failover: this.pendingFailover === 'pause' ? 'pause' : 'auto',
            account: this.pendingAccount ?? null,
          });
          this.setAttribute('conversation', id);
          this.agentLabel.hidden = false;
          this.projectLabel.hidden = true;
          this.fillAgents(provider);
          this.meta = {
            id,
            failover: this.pendingFailover === 'pause' ? 'pause' : 'auto',
            provider,
            model: picks.model,
            effort: picks.effort,
            mode: picks.mode,
            project,
            account: this.pendingAccount ?? null,
            title: null,
          };
          this.pendingAccount = null;
          this.paintMast();
          this.paintPresets();
          this.paintFailover();
          this.dispatchEvent(new CustomEvent('conversation', { detail: { id }, bubbles: true, composed: true }));
        }
        const sent = await this.api.send(id, { prompt, dispatch: mode, ...context, ...(spoken ? { spoken: true } : {}) });
        if (sent?.turnId) {
          this.sentTurns.add(sent.turnId);
          if (spoken) this.spokenTurns.add(sent.turnId);
        }
        // Whoever lent this composer out learns the words left it: Describe
        // mode steps back as soon as its brief is on its way.
        this.dispatchEvent(new CustomEvent('sent', { detail: { id, prompt }, bubbles: true, composed: true }));
        // A reply in the person's own words answers the question too.
        for (const record of this.turns.values()) {
          record.choice?.remove();
          record.choice = null;
        }
        this.input.value = '';
        this.clearAttachments();
        this.composerChips = this.composerChips.filter((chip) => chip.kind === 'model' || chip.kind === 'effort');
        this.renderChips();
        this.hideSlash();
        this.skipSelection = false;
        this.updateContext();
      } catch (err) {
        this.system(err.message, true);
      } finally {
        this.sending = false;
        this.autosize();
      }
    }

    matchSlash(text) {
      const hit = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text);
      if (!hit) return null;
      const name = hit[1];
      const rest = (hit[2] ?? '').trim();
      if (name === 'clear') return { kind: 'clear' };
      if (name === 'compact') return { kind: 'compact' };
      const provider = this.currentProvider();
      const familyEfforts = (this.currentModel()?.efforts ?? []).map((item) => item.id);
      const effortIds = [...new Set([...(provider?.efforts ?? []), ...familyEfforts])];
      if (effortIds.includes(name) || (name === 'effort' && rest && effortIds.includes(rest))) {
        return { kind: 'effort', id: name === 'effort' ? rest : name, rest: name === 'effort' ? '' : rest };
      }
      const model = provider?.models?.find((item) => item.id === name || item.label.toLowerCase() === name.toLowerCase());
      if (model) return { kind: 'model', id: model.id, rest };
      const skill = this.skills.find((item) => item.id === name);
      if (skill) return { kind: 'skill', id: skill.id, rest };
      return null;
    }

    slashQuery() {
      const value = this.input.value;
      if (!value.startsWith('/')) return null;
      return value.slice(1).split(/\s/, 1)[0].toLowerCase();
    }

    filterSlash() {
      const query = this.slashQuery();
      if (query === null || /\s/.test(this.input.value)) {
        this.hideSlash();
        return;
      }
      const provider = this.currentProvider();
      const familyEfforts = this.currentModel()?.efforts ?? [];
      const effortItems = (provider?.efforts?.length ? provider.efforts.map((level) => ({ id: level, label: level })) : familyEfforts)
        .map((level) => ({ kind: 'effort', id: level.id ?? level, label: `Effort: ${level.label ?? level}` }));
      const items = [
        { kind: 'clear', id: 'clear', label: 'Clear conversation', detail: 'Start a new one' },
        { kind: 'compact', id: 'compact', label: 'Compact', detail: 'Shrink this conversation’s context' },
        ...effortItems,
        ...(provider?.models ?? []).map((model) => ({ kind: 'model', id: model.id, label: model.label, detail: 'Model' })),
        ...this.skills.map((skill) => ({ kind: 'skill', id: skill.id, label: skill.name || skill.id, detail: skill.description })),
      ].filter((item) => !query || item.id.toLowerCase().includes(query) || item.label.toLowerCase().includes(query));
      this.slashItems = items;
      this.slashIndex = 0;
      this.renderSlash();
    }

    renderSlash() {
      this.slash.replaceChildren();
      if (!this.slashItems.length) {
        this.slash.hidden = true;
        return;
      }
      this.slash.hidden = false;
      this.slashItems.forEach((item, index) => {
        const button = h('button');
        button.type = 'button';
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', index === this.slashIndex ? 'true' : 'false');
        button.append(h('span', '', item.kind === 'skill' ? `/${item.id}` : item.label));
        if (item.detail) button.append(h('small', '', item.detail));
        button.addEventListener('mousedown', (event) => {
          event.preventDefault();
          this.pickSlash(index);
        });
        this.slash.append(button);
      });
    }

    pickSlash(index) {
      const item = this.slashItems[index];
      if (!item) return;
      if (item.kind === 'skill') this.input.value = `/${item.id} `;
      else if (item.kind === 'model' || item.kind === 'effort') this.input.value = `/${item.id}`;
      else this.input.value = `/${item.id}`;
      this.hideSlash();
      this.autosize();
      this.input.focus();
      if (item.kind !== 'skill') this.submit();
    }

    chipSlash(index) {
      const item = this.slashItems[index];
      if (!item) return;
      this.hideSlash();
      if (item.kind === 'clear') {
        this.input.value = '/clear';
        this.submit();
        return;
      }
      this.addChip(item);
      this.input.value = '';
      this.autosize();
      this.input.focus();
    }

    addChip(item) {
      if (item.kind === 'model' || item.kind === 'effort') {
        this.composerChips = this.composerChips.filter((chip) => chip.kind !== item.kind);
        if (item.kind === 'model') setRadioValue(this.shadowRoot, 'model', item.id);
        else setRadioValue(this.shadowRoot, 'effort', item.id);
        if (item.kind === 'model') this.syncEfforts();
        this.persistCatalog();
      }
      if (item.kind === 'compact') {
        this.composerChips = this.composerChips.filter((chip) => chip.kind !== 'compact');
      }
      if (item.kind === 'skill' && this.composerChips.some((chip) => chip.kind === 'skill' && chip.id === item.id)) {
        this.renderChips();
        return;
      }
      const label = item.kind === 'skill' ? `/${item.id}` : item.label;
      this.composerChips.push({ kind: item.kind, id: item.id, label, hue: hueIndex(item.id) });
      this.renderChips();
    }

    renderChips() {
      if (!this.chipsEl) return;
      this.chipsEl.replaceChildren();
      this.chipsEl.hidden = !this.composerChips.length;
      for (const chip of this.composerChips) {
        const el = h('span', 'chip', chip.label);
        el.dataset.kind = chip.kind;
        el.dataset.hue = String(chip.hue);
        const remove = h('button', 'chip-remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', `Remove ${chip.label}`);
        remove.textContent = '×';
        remove.addEventListener('click', () => {
          this.composerChips = this.composerChips.filter((other) => other !== chip);
          this.renderChips();
        });
        el.append(remove);
        this.chipsEl.append(el);
      }
      this.updateSendable();
    }

    // ------------------------------------------------------- attachments

    /** A paste is an attachment when it is a file, or when it is more text
     *  than the box can show at once. Anything shorter is just typing. */
    takePaste(event) {
      const data = event.clipboardData;
      if (!data) return;
      const files = [...(data.files ?? [])];
      if (files.length) {
        event.preventDefault();
        this.takeFiles(files);
        return;
      }
      const text = data.getData('text/plain') ?? '';
      if (text.length <= PASTE_CHARS && text.split('\n').length <= PASTE_LINES) return;
      event.preventDefault();
      this.attachText(text);
    }

    attachText(text) {
      const lines = text.split('\n');
      const item = {
        key: `a${(this.attachSeq += 1)}`,
        kind: 'text',
        name: 'Pasted text',
        text,
        lines: lines.length,
        bytes: new Blob([text]).size,
        peek: lines.slice(0, 4).join('\n'),
      };
      this.attachments.push(item);
      this.insertChip(this.attachChip(item));
      this.focusInput();
    }

    /** Pictures the agent can look at ride along with the message, a
     *  PowerPoint becomes a deck, and any other file goes in the drive beside
     *  this page, where the agent reads it from. */
    takeFiles(files) {
      for (const file of files) {
        if (POWERPOINT.test(file.name)) this.attachSlides(file);
        else if (IMAGE_TYPES.has(file.type) && file.size <= MAX_IMAGE) this.attachImage(file);
        else this.attachFile(file);
      }
    }

    /** Any file: up it goes, beside the page this conversation is on. Its chip
     *  counts the upload, and the agent is sent where the file is. */
    attachFile(file) {
      const drive = window.marble?.drive;
      if (typeof drive?.uploadFile !== 'function') {
        this.system(`${file.name || 'That file'} can’t be added here.`, true);
        return;
      }
      const item = { key: `a${(this.attachSeq += 1)}`, kind: 'file', name: file.name || 'Pasted file', bytes: file.size, busy: true, done: 0 };
      const chipOf = () => this.input.querySelector(`.ichip[data-key="${CSS.escape(item.key)}"]`);
      const folder = String(window.marble?.app ?? '').split('/').slice(0, -1).join('/');
      const stop = new AbortController();
      item.stop = () => stop.abort();
      item.pending = drive
        .uploadFile({
          folder,
          name: item.name,
          file,
          signal: stop.signal,
          onProgress: (sent) => {
            item.done = Math.floor((sent / (file.size || 1)) * 100);
            const words = chipOf()?.querySelector('.ichip-name');
            if (words && item.busy) words.textContent = `${item.name} · ${item.done}%`;
          },
        })
        .then((put) => Object.assign(item, { busy: false, name: put.path.split('/').pop(), path: put.path, href: put.href, bytes: put.bytes ?? file.size }));
      item.pending.then(
        () => chipOf()?.replaceWith(this.attachChip(item)),
        (err) => {
          chipOf()?.remove();
          this.onEdited();
          if (err?.name !== 'AbortError') this.system(`Couldn’t add ${file.name}: ${err?.message ?? err}.`, true);
        },
      );
      this.attachments.push(item);
      this.insertChip(this.attachChip(item));
      this.focusInput();
    }

    /** A PowerPoint is made into a deck of the drive's own the moment it
     *  lands, beside the page this conversation is on, the way a drop on the
     *  Drive does it (server/pptx.js). Its chip says so while the deck is
     *  being made, then names it; the agent is sent where the deck is. */
    attachSlides(file) {
      const drive = window.marble?.drive;
      if (typeof drive?.slidesFrom !== 'function' || typeof drive.uploadFile !== 'function') {
        this.system(`${file.name} can’t be made into slides here.`, true);
        return;
      }
      const item = {
        key: `a${(this.attachSeq += 1)}`,
        kind: 'slides',
        name: file.name.replace(/\.[^.]+$/, ''),
        from: file.name,
        bytes: file.size,
        busy: true,
      };
      const folder = String(window.marble?.app ?? '').split('/').slice(0, -1).join('/');
      let landed = null;
      item.pending = (async () => {
        landed = await drive.uploadFile({ folder, name: file.name, file });
        const deck = await drive.slidesFrom({ path: landed.path });
        Object.assign(item, { busy: false, name: deck.path.split('/').pop(), path: deck.path, href: deck.href, slides: deck.slides });
        return item;
      })();
      item.pending.then(
        () => this.input.querySelector(`.ichip[data-key="${CSS.escape(item.key)}"]`)?.replaceWith(this.attachChip(item)),
        (err) => {
          this.input.querySelector(`.ichip[data-key="${CSS.escape(item.key)}"]`)?.remove();
          this.onEdited();
          const kept = landed?.path ? ` It is in the drive as ${landed.path}.` : '';
          this.system(`Couldn’t make slides from ${file.name}: ${err?.message ?? err}.${kept}`, true);
        },
      );
      this.attachments.push(item);
      this.insertChip(this.attachChip(item));
      this.focusInput();
    }

    attachImage(file) {
      if (!IMAGE_TYPES.has(file.type)) {
        this.system(`${file.name || 'That file'} is a ${file.type || 'kind of file'} this drive does not keep.`, true);
        return;
      }
      if (file.size > MAX_IMAGE) {
        this.system(`${file.name || 'That image'} is ${sizeOf(file.size)} — larger than the ${sizeOf(MAX_IMAGE)} an image can be.`, true);
        return;
      }
      const item = {
        key: `a${(this.attachSeq += 1)}`,
        kind: 'image',
        name: file.name || 'Pasted image',
        type: file.type,
        bytes: file.size,
        file,
        src: URL.createObjectURL(file),
      };
      this.attachments.push(item);
      this.insertChip(this.attachChip(item));
      this.focusInput();
    }

    dropAttachment(item) {
      if (item.busy) item.stop?.();
      this.input.querySelector(`.ichip[data-key="${CSS.escape(item.key)}"]`)?.remove();
      this.onEdited();
      this.focusInput();
    }

    clearAttachments() {
      for (const chip of this.input.querySelectorAll('.ichip[data-key]')) chip.remove();
      this.closePeek();
      this.onEdited();
    }

    /** The chip a pasted thing is shown as, in the box and in the sent bubble. */
    attachChip(item) {
      const chip = h('span', 'ichip');
      chip.contentEditable = 'false';
      chip.dataset.kind = item.kind;
      if (item.key) chip.dataset.key = item.key;
      chip.setAttribute('role', 'button');
      chip.tabIndex = -1;
      if (item.kind === 'image') {
        // Only when there is something to load. A chip rebuilt from a restored
        // draft has no blob left, and an <img> with an empty src paints the
        // browser's broken-image glyph — a torn page where a picture should be.
        const source = item.src ?? item.url ?? '';
        if (source) {
          const shot = h('img', 'ichip-shot');
          shot.src = source;
          shot.alt = '';
          // A blob URL outlives nothing; if it has gone, fall back rather than
          // leave the glyph standing.
          shot.addEventListener('error', () => shot.replaceWith(imageMark()), { once: true });
          chip.append(shot);
        } else {
          chip.append(imageMark());
        }
        chip.append(h('span', 'ichip-name', item.name));
        chip.setAttribute('aria-label', `${item.name}, ${sizeOf(item.bytes ?? 0)} — open`);
      } else if (item.kind === 'slides') {
        chip.append(slidesMark());
        chip.append(h('span', 'ichip-name', item.busy ? `${item.name} · making slides…` : `${item.name} · ${slideCount(item.slides ?? 0)}`));
        chip.toggleAttribute('data-busy', Boolean(item.busy));
        chip.setAttribute('aria-label', item.busy ? `Making slides from ${item.from}` : `${item.name}, ${slideCount(item.slides ?? 0)} — open`);
      } else if (item.kind === 'file') {
        chip.append(fileMark());
        chip.append(h('span', 'ichip-name', item.busy ? `${item.name} · ${item.done}%` : item.name));
        chip.toggleAttribute('data-busy', Boolean(item.busy));
        chip.setAttribute('aria-label', item.busy ? `Adding ${item.name}` : `${item.name}, ${sizeOf(item.bytes ?? 0)} — open`);
      } else {
        chip.append(h('span', 'ichip-name', `Pasted text · ${item.lines} lines`));
        chip.setAttribute('aria-label', `Pasted text, ${item.lines} lines — open`);
      }
      chip.addEventListener('click', () => this.openPeek(item));
      // The document chip can be taken off with its ×, so an attachment can
      // too. Backspacing over it worked and said so to nobody.
      if (item.key) {
        const clear = h('button', 'ichip-clear', '×');
        clear.type = 'button';
        clear.setAttribute('aria-label', `Remove ${item.name}`);
        clear.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          this.dropAttachment(item);
        });
        chip.append(clear);
      }
      return chip;
    }

    /** At the caret when the box has it, else at the end. A space follows so
     *  typing carries on after the chip. */
    insertChip(chip) {
      this.settleCaret();
      const at = selectionIn(this.input);
      const space = document.createTextNode(' ');
      if (at) {
        at.range.deleteContents();
        at.range.insertNode(space);
        at.range.insertNode(chip);
      } else {
        this.input.append(chip, space);
      }
      placeCaret(space, 1);
      this.onEdited();
    }

    /** The document chip is always first: a caret in front of it is moved
     *  behind it, so nothing typed or pasted lands ahead of it. */
    settleCaret() {
      const context = this.input.firstChild;
      if (!context?.classList?.contains('ichip') || context.dataset.kind !== 'context') return;
      const at = selectionIn(this.input);
      // A selection that starts in front of the chip is a selection over it
      // (select-all); deleting or replacing that takes the chip too, on purpose.
      if (!at || !at.range.collapsed) return;
      const { range } = at;
      const before = range.startContainer === this.input && range.startOffset === 0;
      if (before || context.contains(range.startContainer)) placeCaret(this.input, 1);
    }

    /** The list follows the box: a chip that is gone is an attachment that
     *  is gone, whichever key took it out. */
    syncChips() {
      const keys = new Set([...this.input.querySelectorAll('.ichip[data-key]')].map((chip) => chip.dataset.key));
      for (const item of this.attachments) {
        if (keys.has(item.key)) continue;
        if (item.src) URL.revokeObjectURL(item.src);
        if (this.peekItem === item) this.closePeek();
      }
      this.attachments = this.attachments.filter((item) => keys.has(item.key));
    }

    /** Attachments in the order their chips sit in the text, which is the
     *  order the blocks are numbered in. */
    orderedAttachments() {
      const byKey = new Map(this.attachments.map((item) => [item.key, item]));
      return [...this.input.querySelectorAll('.ichip[data-key]')].map((chip) => byKey.get(chip.dataset.key)).filter(Boolean);
    }

    /** The same card for a paste waiting to be sent and for one already sent:
     *  a name, how much of it there is, and a glance at what is inside. */
    attachCard(item) {
      const card = h('button', 'attach');
      card.type = 'button';
      card.dataset.kind = item.kind;
      if (item.kind === 'image') {
        const shot = h('img', 'attach-shot');
        shot.src = item.src ?? item.url ?? '';
        shot.alt = item.name;
        shot.loading = 'lazy';
        card.append(shot);
      }
      const head = h('div', 'attach-head');
      head.append(h('span', 'attach-name', item.name));
      const meta = item.kind === 'image' || item.kind === 'file' ? sizeOf(item.bytes ?? 0) : item.kind === 'slides' ? slideCount(item.slides ?? 0) : `${item.lines} lines`;
      head.append(h('span', 'attach-meta', meta));
      card.append(head);
      if (item.kind === 'text') card.append(h('pre', 'attach-peek', item.peek ?? item.text.split('\n').slice(0, 4).join('\n')));
      card.setAttribute('aria-label', `${item.name}, ${meta} — open`);
      card.addEventListener('click', () => this.openPeek(item));
      return card;
    }

    openPeek(item) {
      // A deck, or a file on its viewer, is a page of its own; it opens beside this one, so a message
      // half typed is still here.
      if (item.kind === 'slides' || item.kind === 'file') {
        const href = item.href ?? item.url;
        if (href && !item.busy) window.open(href, '_blank', 'noopener');
        return;
      }
      this.peekItem = item;
      this.peekTitle.textContent = item.kind === 'image'
        ? `${item.name} · ${sizeOf(item.bytes ?? 0)}`
        : `${item.name} · ${item.lines ?? item.text.split('\n').length} lines`;
      if (item.kind === 'image') {
        const full = h('img', '');
        full.src = item.src ?? item.url ?? '';
        full.alt = item.name;
        this.peekBody.replaceChildren(full);
      } else {
        this.peekBody.replaceChildren(document.createTextNode(item.text ?? ''));
      }
      this.peek.hidden = false;
      this.peekBody.scrollTop = 0;
      this.peekClose.focus({ preventScroll: true });
    }

    closePeek() {
      if (this.peek.hidden) return;
      this.peek.hidden = true;
      this.peekItem = null;
      this.peekBody.replaceChildren();
    }

    /** Images become files on the host first — every provider is a CLI reading
     *  the disk, so a path is the only thing all of them can open. */
    async packAttachments() {
      const blocks = [];
      for (const [index, item] of this.orderedAttachments().entries()) {
        const at = index + 1;
        if (item.kind === 'text') {
          blocks.push(`<pasted-text index="${at}" lines="${item.lines}" chars="${item.text.length}">\n${item.text}\n</pasted-text>`);
          continue;
        }
        // A deck still being made is waited for; one that could not be made
        // has already taken its chip out of the message.
        if (item.kind === 'slides') {
          await item.pending;
          blocks.push(
            `<pasted-slides index="${at}" name="${escAttr(item.name)}" path="${escAttr(item.path)}" slides="${item.slides}" from="${escAttr(item.from)}" url="${escAttr(item.href)}"></pasted-slides>`,
          );
          continue;
        }
        if (item.kind === 'file') {
          await item.pending;
          blocks.push(`<pasted-file index="${at}" name="${escAttr(item.name)}" path="${escAttr(item.path)}" bytes="${item.bytes}" url="${escAttr(item.href)}"></pasted-file>`);
          continue;
        }
        if (!item.saved) {
          item.saved = await this.api.upload({
            name: item.name,
            type: item.type,
            data: await asBase64(item.file),
          });
        }
        const { path, url, name, bytes } = item.saved;
        blocks.push(
          `<pasted-image index="${at}" name="${escAttr(name || item.name)}" bytes="${bytes}" path="${escAttr(path)}" url="${escAttr(url)}"></pasted-image>`,
        );
      }
      return blocks.join('\n\n');
    }

    /** What a sent message looks like: its attachments as the cards they were,
     *  then whatever the person actually typed around them. */
    relayedMessage(block) {
      const node = this.userMessage(block.body, { conversation: block.id, title: block.title });
      node.dataset.relayed = '';
      node.querySelector('.msg-text')?.addEventListener('click', () => node.toggleAttribute('data-open'));
      return node;
    }

    userMessage(text, from = null) {
      const { blocks, rest } = splitPasted(text);
      const node = h('div', 'msg me');
      if (from) {
        node.classList.add('from-agent');
        const who = h('span', 'from');
        const open = h('button', '', from.title || from.conversation);
        open.type = 'button';
        open.title = 'Open that conversation';
        // The button carries the name for a11y (focusable, reads as a label),
        // but the whole row is the click target: a block-level "From" line is
        // wider than its text, and a click past the name should still open it.
        who.addEventListener('click', () => {
          this.dispatchEvent(new CustomEvent('marble-agent:open', { bubbles: true, composed: true, detail: { id: from.conversation } }));
        });
        who.append('From ', open);
        node.append(who);
      }
      const items = blocks.map((block) => ({
        kind: block.kind,
        name: block.name || (block.kind === 'image' ? 'Pasted image' : block.kind === 'slides' ? 'Slides' : block.kind === 'file' ? 'File' : 'Pasted text'),
        url: block.url,
        path: block.path,
        from: block.from,
        slides: Number(block.slides) || 0,
        text: block.text,
        lines: Number(block.lines) || (block.text ? block.text.split('\n').length : 0),
        bytes: Number(block.bytes ?? block.chars) || 0,
      }));
      const shown = new Set();
      const chip = (_kind, n) => {
        const item = items[n - 1];
        if (!item) return null;
        shown.add(item);
        return this.attachChip(item);
      };
      const body = h('div', 'msg-text');
      body.append(renderText(blocks.length ? rest : text, { chip }));
      node.append(body);
      // A block the text never names (a message from before chips were
      // inline) still shows, as a card under the words.
      const unnamed = items.filter((item) => !shown.has(item));
      if (unnamed.length) {
        const strip = h('div', 'attachments');
        for (const item of unnamed) strip.append(this.attachCard(item));
        node.append(strip);
      }
      return node;
    }

    hideSlash() {
      this.slash.hidden = true;
      this.slashItems = [];
    }

    onSlashKey(event) {
      if (this.slash.hidden) return false;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.hideSlash();
        return true;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        this.slashIndex = (this.slashIndex + delta + this.slashItems.length) % this.slashItems.length;
        this.renderSlash();
        return true;
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.pickSlash(this.slashIndex);
        return true;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        this.chipSlash(this.slashIndex);
        return true;
      }
      return false;
    }

    // ---------------------------------------------------------- receiving

    /** An empty log, and none of what the last one knew about its turns. */
    resetLog() {
      this.words = null;
      this.logEl.replaceChildren();
      for (const item of this.queuedEl.querySelectorAll('.queued-item')) item.remove();
      this.queuedEl.hidden = true;
      this.queuedBar.hidden = true;
      this.measureQueue();
      this.seen = 0;
      this.seenQueue = 0;
      this.turns.clear();
      this.usageLeft = new Set();
      this.hideUsageNote();
      this.hideCreditNote();
      this.prompts.clear();
      this.live = null;
      this.lastAsk = null;
      this.earlier = null;
      this.olderTurns = new Set();
      this.heldOlder = [];
      this.fetchingEarlier = null;
      this.setRunning(null);
    }

    /** This tab's copy of the chat's end, for the next page (readTail). */
    saveTail() {
      if (!this.tail || !this.loadedId) return;
      writeTail(this.loadedId, { ...this.tail, meta: this.meta ?? this.tail.meta, seq: this.seen });
    }

    /** A conversation's history, drawn in one pass: nothing is measured or
     *  scrolled until the last event is in, and then the log is laid out
     *  once and left at its foot. */
    replay(events) {
      const log = this.logEl;
      const stuck = !log.childElementCount || log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      this.replaying = true;
      try {
        for (const event of events) {
          this.receive(event);
          this.receiveQueue(event);
        }
      } finally {
        this.replaying = false;
      }
      this.focusAsk();
      this.measureQueue();
      if (stuck) log.scrollTop = log.scrollHeight;
      // The turns read back started and stopped the running state without
      // saying so; say once where it ended.
      this.dispatchEvent(new CustomEvent('running', { detail: this.running ?? { turn: null }, bubbles: true, composed: true }));
    }

    /** Whether there are turns above the ones drawn, and the row at the top
     *  of the log that fetches them as the reader scrolls toward it. */
    setEarlier({ earlier = null, older = [] } = {}) {
      this.earlier = earlier;
      this.olderTurns = new Set(older);
      if (!earlier) {
        this.earlierEl?.remove();
        return;
      }
      if (!this.earlierEl) {
        this.earlierEl = h('button', 'earlier', 'Show earlier messages');
        this.earlierEl.type = 'button';
        this.earlierEl.addEventListener('click', () => this.loadEarlier());
        // Well before it is reached: a screen's worth of scrolling is time
        // enough to fetch and draw the turns above.
        this.earlierWatch = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) this.loadEarlier();
        }, { root: this.logEl, rootMargin: '1200px 0px 0px 0px' });
        this.earlierWatch.observe(this.earlierEl);
      }
      this.earlierEl.disabled = false;
      this.earlierEl.textContent = 'Show earlier messages';
      if (this.logEl.firstChild !== this.earlierEl) this.logEl.prepend(this.earlierEl);
    }

    loadEarlier() {
      const id = this.getAttribute('conversation');
      if (!id || !this.earlier || this.fetchingEarlier) return this.fetchingEarlier;
      const token = this.loading;
      this.earlierEl.disabled = true;
      this.fetchingEarlier = (async () => {
        try {
          const slice = await this.api.conversation(id, { turns: EARLIER_TURNS, before: this.earlier });
          if (this.loading !== token) return;
          this.backfill(slice.events ?? []);
          this.setEarlier(slice);
          this.releaseHeld(slice.events ?? []);
        } catch {
          if (this.loading !== token || !this.earlierEl) return;
          this.earlierEl.disabled = false;
          this.earlierEl.textContent = 'Couldn’t load earlier messages. Try again';
          return;
        } finally {
          if (this.loading === token) this.fetchingEarlier = null;
        }
        // Still within reach (a short slice, a tall pane): the watcher saw it
        // once and will not say so again, so keep going from here.
        const log = this.logEl;
        if (this.earlier && this.earlierEl?.isConnected && log.scrollTop < 1200) this.loadEarlier();
      })();
      return this.fetchingEarlier;
    }

    /** Late news of turns now drawn, that their own fetch did not carry. */
    releaseHeld(fetched) {
      if (!this.heldOlder.length) return;
      const got = new Set(fetched.map((event) => event.seq));
      const still = [];
      // Drawn on its turn and nothing else: it is an old turn's news.
      this.backfilling = true;
      try {
        for (const event of this.heldOlder) {
          if (this.olderTurns.has(event.turn)) still.push(event);
          else if (!got.has(event.seq)) {
            this.receive(event);
            this.receiveQueue(event);
          }
        }
      } finally {
        this.backfilling = false;
      }
      this.heldOlder = still;
    }

    /** Earlier turns, drawn out of sight and then set in above the ones on
     *  screen, with the reader left looking at what they were reading. The
     *  drawing is the same as any history's; what it must not touch is the
     *  state of now — the live turn, what is running, the chat's target. */
    backfill(events) {
      const log = this.logEl;
      const holder = h('div');
      holder.hidden = true;
      holder.dataset.detail = log.dataset.detail;
      log.before(holder);
      const saved = { live: this.live, running: this.running, meta: this.meta, lastAsk: this.lastAsk, fresh: this.fresh };
      const had = new Set(this.turns.keys());
      this.live = null;
      this.logEl = holder;
      this.replaying = true;
      this.backfilling = true;
      try {
        for (const event of events) {
          this.receive(event);
          this.receiveQueue(event);
        }
      } finally {
        this.logEl = log;
        this.replaying = false;
        this.backfilling = false;
        Object.assign(this, saved);
      }
      // Every one of these was followed by a turn already on screen, so each
      // card folds down the way a newer prompt folds it.
      for (const [turn, record] of this.turns) {
        if (had.has(turn) || !record.progress || record.progress.running) continue;
        record.progress.el.dataset.old = '';
        this.settle(turn, '');
      }
      const fromFoot = log.scrollHeight - log.scrollTop;
      if (this.earlierEl?.isConnected) this.earlierEl.after(...holder.childNodes);
      else log.prepend(...holder.childNodes);
      holder.remove();
      log.scrollTop = log.scrollHeight - fromFoot;
      this.paintMast();
    }

    /** Live events from where the history ended. */
    follow(id, token) {
      this.off?.();
      this.offQueue?.();
      const after = this.seen;
      this.off = this.api.on(id, (event) => {
        if (this.loading !== token) return;
        if (event?.seq > this.seen) this.tail?.events.push(event);
        this.receive(event);
      }, { after });
      this.offQueue = this.api.on(id, (event) => {
        if (this.loading !== token) return;
        this.receiveQueue(event);
      }, { after });
    }

    receive(event) {
      const id = this.getAttribute('conversation');
      if (!eventBelongsToConversation(event, id)) return;
      if (event.seq && !this.backfilling) {
        if (event.seq <= this.seen) return;
        this.seen = event.seq;
      }
      // Words arrive faster than frames, and each one measured the log twice:
      // live, they gather and are drawn once a frame. Anything else that
      // happens is drawn after the words that came before it.
      if (event.type === 'text.delta' && !this.replaying && !this.backfilling && !this.olderTurns?.has(event.turn)) {
        this.gatherWords(event.turn, event.text);
        return;
      }
      if (!this.backfilling) this.drawWords();
      // A turn above the part drawn so far comes whole when it is scrolled
      // to; news of it now (an undo) has nowhere to go yet, so it waits for
      // the turn (loadEarlier), in case it missed the fetch that brings it.
      if (event.turn && !this.backfilling && this.olderTurns?.has(event.turn)) {
        this.heldOlder.push(event);
        return;
      }
      // Read back as one batch, the log is laid out once at the end rather
      // than once an event: 2,000 events measured one by one took seconds.
      const stuck = !this.replaying && this.logEl.scrollHeight - this.logEl.scrollTop - this.logEl.clientHeight < 48;
      const turn = event.turn;
      // Live, or history being replayed as the conversation opens. Only live
      // news may move: a transcript read back should arrive already still.
      this.fresh = !event.t || Date.now() - event.t < 5000;
      switch (event.type) {
        case 'user': {
          this.endLive();
          if (!this.backfilling) this.plainSettleAll();
          // What was typed, not what was attached: a title and a queue row are
          // both one line, and a pasted file would be all of it.
          const said = splitPasted(event.text).rest || String(event.text ?? '');
          this.prompts.set(turn, said);
          this.record(turn).target = event.context?.target ?? null;
          if (event.context?.target || event.text) {
            this.meta = {
              ...(this.meta ?? {}),
              target: event.context?.target ?? this.meta?.target,
              title: this.meta?.title || (event.from ? `From ${event.from.title || event.from.conversation}` : said.trim().slice(0, 60)),
            };
            this.paintMast();
          }
          // A message relayed from another chat is that chat's words, not
          // the envelope the agent reads them in.
          const relayed = parseRelayed(event.text);
          if (relayed) for (const block of relayed) this.append(turn, this.relayedMessage(block));
          else {
            const node = this.userMessage(event.text, event.from ?? null);
            // Said, not typed: the words are the prompt, and the audio is gone.
            if (event.spoken) node.append(h('div', 'msg-said', 'Said aloud'));
            this.append(turn, node);
          }
          break;
        }
        case 'turn.queued':
          this.queue(turn, true);
          break;
        case 'turn.removed':
          // Taken out of the queue before it ever ran: the bubble was never
          // in the transcript, and nothing happened for it to stay for.
          this.logEl.querySelector(`.msg.me[data-turn="${CSS.escape(turn)}"]`)?.remove();
          this.queue(turn, false);
          this.forget(turn);
          break;
        case 'turn.started':
          this.queue(turn, false);
          this.record(turn).started = event.t;
          this.footer(turn, 'running');
          this.setRunning(turn);
          break;
        case 'text.delta':
          this.delta(turn, event.text);
          break;
        case 'text':
          this.text(turn, event.text);
          break;
        case 'tool.call':
          this.endLive();
          this.toolCall(turn, event);
          break;
        case 'tool.result':
          this.toolResult(turn, event);
          break;
        case 'ops.applied':
          this.opsApplied(turn, event);
          break;
        case 'progress.drawn':
          this.plainDrawn(turn, event);
          break;
        // The construction zone this turn is drawing on its document, sent here
        // too because the chat may be read from another page entirely.
        case 'zone':
          if (!this.backfilling) this.showZone(event.ids?.length ? event : null);
          break;
        case 'document.changed':
          this.documentChanged(turn, event);
          break;
        case 'ops.refused':
          this.opsRefused(turn, event);
          break;
        case 'watchdog':
          this.record(turn).watchdog = event;
          break;
        case 'ask':
          this.endLive();
          // An ask needs an answer, so a folded callout unfolds itself.
          this.removeAttribute('data-folded');
          this.ask(turn, event);
          // Said aloud, it says it needs an OK; the OK itself is a press.
          if (!this.backfilling && !this.replaying && this.spokenTurns.has(turn)) this.speakTurn(turn);
          break;
        case 'ask.answered':
        case 'ask.void':
          this.askClosed(turn, event);
          break;
        case 'turn.completed':
        case 'turn.failed':
        case 'turn.cancelled':
        case 'turn.interrupted':
          this.endLive();
          this.finish(turn, event);
          if (event.type === 'turn.failed' && event.usageStopped && this.failoverMode() === 'pause' && !this.backfilling) this.showUsageNote(event);
          if (event.type === 'turn.failed' && event.creditUsedUp && !this.backfilling) this.creditUsedUp();
          if (event.type === 'turn.completed' && this.meta?.provider === 'claude-credit' && !this.backfilling) this.checkCreditLeft();
          break;
        case 'turn.undone':
          this.undone(turn, event);
          break;
        case 'handoff':
          this.system(event.from ? 'Continued from an earlier conversation.' : 'Continued in a new conversation.');
          break;
        case 'usage.continued':
          if (!this.backfilling) this.hideUsageNote();
          this.system(`Claude usage stopped. Continuing on ${event.label}.`);
          break;
        case 'usage.left':
          if (event.turn) this.usageLeft?.add(event.turn);
          if (this.usageAsk?.turn === event.turn) this.hideUsageNote();
          break;
        case 'message':
          this.endLive();
          this.append(turn, this.userMessage(event.text, { conversation: event.from, title: event.fromTitle }));
          break;
        case 'message.sent':
          this.system(`Sent to ${event.toTitle || event.to}${event.delivered === 'turn' ? ' — started their turn' : event.delivered === 'live' ? ' — they were waiting' : ' — they will read it when their turn ends'}`);
          break;
        default:
      }
      if (stuck) this.logEl.scrollTop = this.logEl.scrollHeight;
    }

    record(turn) {
      if (!this.turns.has(turn)) this.turns.set(turn, { tools: new Map(), applies: [], applied: 0, footer: null, asks: new Map(), progress: null });
      return this.turns.get(turn);
    }

    /** The process is waiting on the person: a permission prompt, or a
     *  question with options. A card under the turn's last message, answered
     *  once; the answer event (from any pane) removes it. */
    ask(turn, event) {
      let card = null;
      const submit = async (response) => {
        for (const b of card.querySelectorAll('button')) b.disabled = true;
        try {
          await this.api.answer(turn, event.requestId, response);
        } catch (err) {
          for (const b of card.querySelectorAll('button')) b.disabled = false;
          this.system(err.message, true);
        }
      };
      card = this.buildAskCard(event, submit);
      this.record(turn).asks.set(event.requestId, card);
      this.append(turn, card);
      if (event.kind !== 'question') this.plainAsk(turn, event, card);
      // Read back, most asks were answered a few events later; only the one
      // still open when the history ends is focused (replay, below).
      this.lastAsk = { card, kind: event.kind };
      if (!this.replaying) this.focusAsk();
    }

    focusAsk() {
      const { card, kind } = this.lastAsk ?? {};
      if (!card?.isConnected) return;
      if (this.logEl.dataset.detail !== 'simple' || kind === 'question') card.querySelector('button')?.focus({ preventScroll: true });
    }

    /** The card an ask becomes: a permission prompt with Allow / Deny and a
     *  note, or a question's numbered options with Other…. `submit` gets the
     *  built response; whoever owns the card decides where it goes. Uses
     *  nothing of the instance, so the Agents page draws the same card. */
    buildAskCard(event, submit) {
      const card = h('div', 'ask');
      card.dataset.request = event.requestId;
      card.dataset.kind = event.kind;
      if (event.kind === 'question') {
        const picks = new Map();
        const questions = event.input?.questions ?? [];
        // One answer covers every question; each question's Other text is
        // folded into its picks just before the response is built.
        const resolveOther = [];
        let answer = () => {};
        for (const q of questions) {
          const block = h('div', 'ask-q');
          block.append(h('div', 'ask-title', q.question));
          const list = h('div', 'ask-options');
          list.setAttribute('role', q.multiSelect ? 'group' : 'radiogroup');
          list.setAttribute('aria-label', q.question);
          const set = new Set();
          picks.set(q.question, set);
          const other = document.createElement('input');
          other.className = 'ask-other-text';
          other.hidden = true;
          other.placeholder = 'Type an answer';
          other.setAttribute('aria-label', 'Your own answer');
          const options = [
            ...(q.options ?? []).map((o) => ({ label: o.label, description: o.description ?? '' })),
            { label: 'Other…', description: '', other: true },
          ];
          const buttons = options.map((o, i) => {
            const b = h('button', o.other ? 'ask-other' : '');
            b.type = 'button';
            b.setAttribute('role', q.multiSelect ? 'checkbox' : 'radio');
            b.setAttribute('aria-checked', 'false');
            b.tabIndex = i === 0 ? 0 : -1;
            b.append(h('kbd', '', String(i + 1)), h('b', '', o.label));
            if (o.description) b.append(h('small', '', o.description));
            return b;
          });
          const choose = (b, o) => {
            if (!q.multiSelect) {
              set.clear();
              for (const x of buttons) x.setAttribute('aria-checked', 'false');
            }
            const on = b.getAttribute('aria-checked') !== 'true';
            b.setAttribute('aria-checked', String(on));
            if (o.other) {
              other.hidden = !on;
              set.delete(OTHER);
              if (on) {
                set.add(OTHER);
                other.focus();
              }
              return;
            }
            if (on) set.add(o.label);
            else set.delete(o.label);
          };
          resolveOther.push(() => {
            if (!set.has(OTHER)) return;
            set.delete(OTHER);
            if (other.value.trim()) set.add(other.value.trim());
          });
          buttons.forEach((b, i) => {
            const o = options[i];
            b.addEventListener('click', () => choose(b, o));
            b.addEventListener('keydown', (e) => {
              const digit = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next = buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length];
                for (const x of buttons) x.tabIndex = -1;
                next.tabIndex = 0;
                next.focus();
              } else if (e.key === ' ') {
                e.preventDefault();
                choose(b, o);
              } else if (digit >= 0 && buttons[digit]) {
                e.preventDefault();
                choose(buttons[digit], options[digit]);
                buttons[digit].focus();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (!set.size) choose(b, o);
                if (o.other && !other.value.trim()) return;
                answer();
              }
            });
          });
          other.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              answer();
            }
          });
          list.append(...buttons, other);
          block.append(list);
          card.append(block);
        }
        answer = () => {
          for (const fold of resolveOther) fold();
          submit(askResponse('question', event.input, picks));
        };
        const actions = h('div', 'ask-actions');
        const answerButton = h('button', 'answer', 'Answer');
        answerButton.type = 'button';
        answerButton.addEventListener('click', () => answer());
        actions.append(answerButton);
        card.append(actions);
      } else {
        card.append(h('div', 'ask-title', `Allow ${event.displayName || event.tool}?`));
        const detail = event.input?.command ?? event.input?.file_path ?? event.input?.path ?? event.input?.url ?? '';
        if (detail) card.append(h('pre', '', String(detail)));
        else card.append(h('div', 'tool', toolLabel(event.tool, event.input ?? {}).label));
        const actions = h('div', 'ask-actions');
        const allow = h('button', 'allow', 'Allow');
        allow.type = 'button';
        allow.addEventListener('click', () => submit(askResponse('permission', event.input, new Map(), null)));
        const note = document.createElement('input');
        note.className = 'deny-note';
        note.placeholder = 'Why not? (optional)';
        note.setAttribute('aria-label', 'Reason for denying');
        const deny = h('button', 'deny', 'Deny');
        deny.type = 'button';
        deny.addEventListener('click', () => submit(askResponse('permission', event.input, new Map(), note.value.trim())));
        actions.append(allow, deny, note);
        card.append(actions);
      }
      return card;
    }

    askClosed(turn, event) {
      const record = this.record(turn);
      const card = record.asks.get(event.requestId);
      if (!card) return;
      card.remove();
      record.asks.delete(event.requestId);
      this.plainAskClosed(turn, event, card);
      if (event.type === 'ask.void' && event.why !== 'cancelled') this.system('The agent stopped waiting for that answer.');
    }

    forget(turn) {
      this.turns.delete(turn);
    }

    /** Entries of a turn go above its footer, so the footer stays last. */
    append(turn, node) {
      if (turn && node.classList?.contains('msg')) node.dataset.turn = turn;
      const footer = turn ? this.turns.get(turn)?.footer : null;
      // The card is the turn's latest word: whatever the turn says next goes
      // in above it. The card itself never moves, because moving it would
      // restart every animation inside it.
      const card = turn ? this.turns.get(turn)?.progress?.el : null;
      const before = card && card !== node && card.isConnected ? card : footer?.isConnected ? footer : null;
      if (before) this.logEl.insertBefore(node, before);
      else this.logEl.append(node);
    }

    failoverMode() {
      if (this.meta?.failover === 'pause' || this.meta?.failover === 'auto') return this.meta.failover;
      return this.pendingFailover === 'pause' ? 'pause' : 'auto';
    }

    paintFailover() {
      if (!this.failoverButton) return;
      const pause = this.failoverMode() === 'pause';
      this.failoverButton.dataset.failover = pause ? 'pause' : 'auto';
      if (this.failoverMark) this.failoverMark.innerHTML = pause ? PAUSE_ICON : HANDOFF_ICON;
      if (this.failoverWord) this.failoverWord.textContent = pause ? 'Pause' : 'Hand off';
      this.failoverButton.setAttribute('aria-label', pause
        ? 'Pause when Claude usage stops. Click to hand off to Cursor instead.'
        : 'Hand off to Cursor when Claude usage stops. Click to pause instead.');
    }

    flipFailover() {
      const next = this.failoverMode() === 'pause' ? 'auto' : 'pause';
      this.pendingFailover = next;
      if (this.meta) this.meta = { ...this.meta, failover: next };
      this.paintFailover();
      const id = this.getAttribute('conversation');
      if (!id) return;
      this.api.update(id, { failover: next }).catch((err) => this.system(err.message, true));
    }

    showUsageNote(event) {
      if (!this.usageNote || this.usageLeft?.has(event.turn)) return;
      this.usageAsk = event;
      const can = event.canSwitch !== false;
      this.usageNoteText.textContent = can
        ? (event.next === 'grok'
          ? 'This model stopped. Switch to Grok?'
          : 'Claude usage stopped. Switch to Cursor?')
        : String(event.stay || 'Cursor is unavailable, so this chat stayed on Claude').replace(/^—\s*/, '');
      this.usageSwitch.hidden = !can;
      this.usageNote.hidden = false;
    }

    hideUsageNote() {
      if (this.usageNote) this.usageNote.hidden = true;
      this.usageAsk = null;
    }

    /** Starter credit, in the composer's line: used up, with the sheet
     *  opened once; or under a dollar left, said once on this drive. */
    showCreditNote(text) {
      if (!this.creditNote) return;
      this.creditNoteText.textContent = text;
      this.creditNote.hidden = false;
    }

    hideCreditNote() {
      if (this.creditNote) this.creditNote.hidden = true;
    }

    creditUsedUp() {
      this.showCreditNote('Starter credit used up. Connect your Claude to keep going.');
      if (!creditSheetOpened) {
        creditSheetOpened = true;
        connectClaude();
      }
    }

    async checkCreditLeft() {
      try {
        if (localStorage.getItem(CREDIT_LOW_SAID)) return;
      } catch { /* private mode: said at most once a page */ }
      let credit = null;
      try {
        credit = await this.api?.credit?.({ fresh: true });
      } catch {
        return;
      }
      if (!credit?.active || !credit.low) return;
      try { localStorage.setItem(CREDIT_LOW_SAID, '1'); } catch { /* private mode */ }
      this.showCreditNote(`Under a dollar of ${credit.by ? `${credit.by}\u2019s ` : ''}starter credit left.`);
    }

    switchFromUsage() {
      const id = this.getAttribute('conversation');
      if (!id) return;
      this.api.failover(id).then(() => this.hideUsageNote()).catch((err) => this.system(err.message, true));
    }

    leaveUsage() {
      const id = this.getAttribute('conversation');
      const turn = this.usageAsk?.turn;
      if (turn) this.usageLeft?.add(turn);
      this.hideUsageNote();
      if (!id || !turn) return;
      this.api.leaveUsage(id, turn).catch((err) => this.system(err.message, true));
    }

    system(message, error = false) {
      this.logEl.append(h('div', error ? 'system error' : 'system', message));
      if (!this.replaying) this.logEl.scrollTop = this.logEl.scrollHeight;
    }

    /** The callout's one line: whatever the log said last, on one line. Any
     *  other chrome leaves the button hidden, so this costs nothing there. */
    tick() {
      if (this.dataset.chrome !== 'callout' || !this.ticker) return;
      const simple = this.logEl.dataset.detail === 'simple';
      const last = [...this.logEl.children].reverse().find((el) => !el.classList.contains('turn-footer')
        && (simple ? !(el.matches('.tool, .tool-group') && getComputedStyle(el).display === 'none') : !el.classList.contains('progress')));
      if (last?.classList.contains('progress')) {
        const said = last.querySelector('.w-say')?.textContent ?? '';
        this.ticker.textContent = said;
        this.ticker.hidden = !said;
        return;
      }
      // Not textContent: a paragraph followed by a list would run together
      // into onesentence. Blocks are spaced, inline runs are not, so bold
      // text keeps its punctuation.
      const text = (last ? flatten(last) : '').replace(/\s+/g, ' ').trim();
      this.ticker.textContent = text.slice(0, 240);
      this.ticker.hidden = !text;
    }

    /** A streamed answer's words, held for the next frame (receive). */
    gatherWords(turn, text) {
      if (this.words && this.words.turn !== turn) this.drawWords();
      this.words ??= { turn, text: '' };
      this.words.text += text ?? '';
      if (this.wordsFrame || this.wordsTimer) return;
      const draw = () => this.drawWords();
      // A page out of sight draws no frames, so there it is the clock.
      if (document.visibilityState === 'visible') this.wordsFrame = requestAnimationFrame(draw);
      else this.wordsTimer = setTimeout(draw, 250);
    }

    drawWords() {
      if (this.wordsFrame) cancelAnimationFrame(this.wordsFrame);
      if (this.wordsTimer) clearTimeout(this.wordsTimer);
      this.wordsFrame = 0;
      this.wordsTimer = 0;
      const words = this.words;
      if (!words) return;
      this.words = null;
      const log = this.logEl;
      const stuck = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      this.fresh = true;
      this.delta(words.turn, words.text);
      if (stuck) log.scrollTop = log.scrollHeight;
    }

    delta(turn, text) {
      if (!this.live || this.live.turn !== turn) {
        this.endLive();
        const node = h('div', 'msg agent live');
        this.live = { turn, node, raw: '' };
        this.append(turn, node);
      }
      this.live.raw += text;
      // The cheap path is the only one until a visual opens. After that the
      // live message is rebuilt from the whole delta each time, because half a
      // visual is markup and markup is not what the log shows.
      if (!this.live.visual && !VISUAL_OPEN.test(this.live.raw)) {
        this.live.node.append(text);
        return;
      }
      this.live.visual = true;
      const mod = window.marbleAgentUI?.maskStreamingVisuals;
      if (!mod) {
        // Nothing is shown until the module that knows what to hide is here.
        // If it never comes, this falls back to the plain streaming it
        // replaced rather than waiting on a promise that has already settled.
        if (this.visualGone) {
          this.live.node.append(text);
          return;
        }
        loadVisual().then((loaded) => {
          this.visualGone = !loaded;
          if (this.live?.turn === turn) this.delta(turn, '');
        });
        return;
      }
      const { text: shown, visuals } = mod(this.live.raw);
      this.live.node.replaceChildren(shown);
      this.styleVisuals(window.marbleAgentUI?.VISUAL_CSS);
      for (let i = 0; i < visuals; i += 1) this.live.node.append(h('div', 'visual-pending'));
    }

    /** The hook renderText calls for a ```marble-visual block: a shell now, and
     *  the frame that fills it as soon as the module lands. */
    visualHook() {
      return (info, body) => {
        const card = h('figure', 'visual');
        card.setAttribute('role', 'group');
        card.append(h('div', 'visual-pending'));
        loadVisual().then((loaded) => {
          if (loaded) {
            this.styleVisuals(loaded.VISUAL_CSS);
            loaded.mountVisual(card, { info, body, view: this });
            return;
          }
          // A host that cannot serve the module — an older one, or a reload
          // that lost the network — shows the markup as what it is. A
          // placeholder that shimmers for ever is the one thing worse.
          const pre = h('pre');
          pre.append(h('code', '', body));
          card.replaceChildren(pre);
        });
        return card;
      };
    }

    /** The card's own sheet, added to this root the first time one appears. */
    styleVisuals(css) {
      if (this.visualStyled || !css) return;
      this.visualStyled = true;
      const style = document.createElement('style');
      style.textContent = css;
      this.shadowRoot.append(style);
    }

    /** The palette again, for frames that were mounted before it changed. */
    repaintVisuals() {
      if (!this.visualStyled) return;
      visualModule?.then?.((mod) => mod?.paintVisuals(this));
    }

    text(turn, text) {
      const visual = this.visualHook();
      if (this.live && this.live.turn === turn) {
        this.live.node.classList.remove('live');
        this.live.node.replaceChildren(renderText(text, { visual }));
        this.record(turn).lastText = { text, node: this.live.node };
        this.live = null;
        return;
      }
      const node = h('div', 'msg agent');
      node.append(renderText(text, { visual }));
      this.append(turn, node);
      this.record(turn).lastText = { text, node };
    }

    /** A finished turn whose last words were a question with lettered or
     *  numbered options gets a picker under them. */
    async offerChoices(turn) {
      const record = this.turns.get(turn);
      if (!record?.lastText?.node?.isConnected || record.choice) return;
      const mod = await loadChoice();
      const parsed = mod?.parseChoiceQuestion(record.lastText.text);
      if (!parsed || !record.lastText.node.isConnected || record.choice) return;
      record.choice = this.choicePicker(parsed, () => {
        record.choice?.remove();
        record.choice = null;
      });
      record.lastText.node.after(record.choice);
    }

    choicePicker({ question, options, multiHint }, done) {
      const group = h('div', 'choice-ask');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', question);
      const chosen = new Set();
      const buttons = options.map((o, i) => {
        const b = h('button');
        b.type = 'button';
        b.setAttribute('role', multiHint ? 'checkbox' : 'radio');
        b.setAttribute('aria-checked', 'false');
        b.tabIndex = i === 0 ? 0 : -1;
        b.append(h('kbd', '', o.key), h('b', '', o.label));
        return b;
      });
      const toggle = (i) => {
        const b = buttons[i];
        if (!multiHint) {
          chosen.clear();
          for (const x of buttons) x.setAttribute('aria-checked', 'false');
        }
        const on = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', String(on));
        if (on) chosen.add(i);
        else chosen.delete(i);
      };
      const send = async (fallback) => {
        if (!chosen.size && fallback != null) toggle(fallback);
        const picked = [...chosen].sort((a, b) => a - b).map((i) => options[i]);
        if (!picked.length) return;
        this.input.value = `${picked.map((o) => o.key).join(', ')} — ${picked.map((o) => o.label).join('; ')}`;
        await this.submit();
        if (!this.input.value) done();
      };
      buttons.forEach((b, i) => {
        b.addEventListener('click', () => toggle(i));
        b.addEventListener('dblclick', () => send(i));
        b.addEventListener('keydown', (e) => {
          const key = options.findIndex((o) => o.key.toLowerCase() === e.key.toLowerCase());
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = buttons[(i + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length];
            for (const x of buttons) x.tabIndex = -1;
            next.tabIndex = 0;
            next.focus();
          } else if (e.key === ' ') {
            e.preventDefault();
            toggle(i);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            send(i);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            chosen.clear();
            for (const x of buttons) x.setAttribute('aria-checked', 'false');
          } else if (e.key.length === 1 && key >= 0) {
            e.preventDefault();
            toggle(key);
            buttons[key].focus();
          }
        });
      });
      const sendButton = h('button', 'choice-send', 'Send');
      sendButton.type = 'button';
      sendButton.addEventListener('click', () => send(null));
      group.append(...buttons, sendButton);
      return group;
    }

    endLive() {
      if (!this.live) return;
      this.live.node.classList.remove('live');
      this.live = null;
    }

    toolCall(turn, event) {
      const { label, short, source } = toolLabel(event.name, event.input);
      const row = h('div', 'tool', label);
      row.dataset.state = 'pending';
      row.dataset.name = event.name;
      row.dataset.short = short;
      // Kept so a refusal or a failure can say which step it was, instead of
      // replacing the label with the bare tool name.
      row.dataset.was = label;
      if (event.name === 'act') row.dataset.kind = 'act';
      if (source) row.dataset.source = source;
      const record = this.record(turn);
      record.tools.set(event.callId, row);
      if (event.name === 'apply_ops') record.applies.push({ row, path: event.input?.path });
      this.append(turn, row);
      this.plainCall(turn, event);
    }

    /** The nodes that belong to a turn: everything between the previous
     *  turn's footer (or the top) and this turn's footer. */
    turnNodes(turn) {
      const record = this.turns.get(turn);
      if (!record?.footer?.isConnected) return [];
      const nodes = [];
      let at = record.footer.previousSibling;
      while (at && !at.classList?.contains('turn-footer')) {
        nodes.unshift(at);
        at = at.previousSibling;
      }
      return nodes;
    }

    regroup(turn) {
      collapseToolRows(this.turnNodes(turn));
      if (this.turns.get(turn)?.progress?.open) this.markReveal(turn);
    }

    toolResult(turn, event) {
      const row = this.record(turn).tools.get(event.callId);
      if (!row || row.dataset.state === 'refused') return;
      this.plainResult(turn, row, event);
      // The one row its result is allowed to rewrite. "Pressing sort-btn" is
      // the call; "Pressed Sort · 12 changes" is what happened, and only the
      // host — which read the control's own words and counted the ops — can
      // say it. Its result leads with that line.
      if (row.dataset.kind === 'act' && event.ok) {
        const said = String(event.summary ?? '').trim().split('\n')[0];
        if (said && said.length <= 80) {
          row.textContent = said;
          row.dataset.was = said;
        }
      }
      if (row.dataset.state === 'pending' && event.ok && row.dataset.name !== 'apply_ops') {
        row.dataset.state = 'done';
        this.regroup(turn);
        return;
      }
      if (!event.ok) {
        // "Blocked" is a claim about a decision someone made, so only a
        // refusal gets to make it. A command that exited 1 — a typo, a
        // missing module, a test that failed — is the agent's own business
        // and says "Failed". Calling both "Blocked" read as a drive with no
        // access when most of it was the agent tripping over its own shell.
        const denied = Boolean(event.denied);
        row.dataset.state = denied ? 'refused' : 'failed';
        this.plainFailed(turn, row, event);
        row.title = event.summary ?? '';
        if (!['list_documents', 'read_document', 'apply_ops', 'create_document', 'read_guide', 'check_document', 'affordance_script'].includes(row.dataset.name)) {
          // The label already says what the step was ("Ran the runner tests");
          // keep it, because what was refused is the useful half.
          row.textContent = `${denied ? 'Blocked' : 'Failed'}: ${row.dataset.was ?? row.dataset.name}`;
        }
      } else if (row.dataset.state === 'pending') {
        row.dataset.state = 'done';
      }
      this.regroup(turn);
    }

    pendingApply(turn, path) {
      return this.record(turn).applies.find((a) => a.row.dataset.state === 'pending' && (!a.path || !path || a.path === path));
    }

    opsApplied(turn, event) {
      if (event.path) {
        this.editedFiles.add(event.path);
        this.paintStatus();
        this.plainMade(turn, event.path);
      }
      const record = this.record(turn);
      record.applied += event.count;
      const apply = this.pendingApply(turn, event.path);
      if (!apply) return;
      apply.row.dataset.state = 'done';
      apply.row.textContent = `Edited ${plural(event.count, 'element')} in ${event.path}`;
      this.regroup(turn);
    }

    documentChanged(turn, event) {
      if (event.path) {
        this.editedFiles.add(event.path);
        this.paintStatus();
        this.plainMade(turn, event.path);
      }
      const record = this.record(turn);
      record.changed = (record.changed ?? 0) + 1;
      const row = h('div', 'tool');
      row.dataset.state = 'done';
      row.dataset.name = 'document.changed';
      row.append(renderText(`Changed document ${event.path}`));
      this.append(turn, row);
      this.regroup(turn);
    }

    opsRefused(turn, event) {
      const apply = this.pendingApply(turn, event.path);
      if (!apply) return;
      apply.row.dataset.state = 'refused';
      apply.row.textContent = `Refused — ${firstSentence(event.reason)}`;
      apply.row.title = event.reason ?? '';
      this.regroup(turn);
    }

    /** The queue's own events, beside the transcript's: a row's mode, an
     *  edited prompt, a row folded into a batch. */
    receiveQueue(event) {
      const id = this.getAttribute('conversation');
      if (!eventBelongsToConversation(event, id)) return;
      if (event.seq && !this.backfilling) {
        if (event.seq <= this.seenQueue) return;
        this.seenQueue = event.seq;
      }
      if (event.turn && !this.backfilling && this.olderTurns?.has(event.turn)) return;
      const turn = event.turn;
      switch (event.type) {
        case 'turn.queued':
          this.record(turn).dispatch = event.dispatch ?? 'queue';
          // The transcript's handler makes the row; paint its mode once it has.
          queueMicrotask(() => {
            const row = this.queuedRow(turn);
            if (row) this.paintQueuedDispatch(row, this.record(turn).dispatch);
          });
          break;
        case 'turn.dispatch': {
          this.record(turn).dispatch = event.dispatch;
          const row = this.queuedRow(turn);
          if (row) this.paintQueuedDispatch(row, event.dispatch);
          break;
        }
        case 'user.edited': {
          this.prompts.set(turn, event.text);
          const text = this.queuedRow(turn)?.querySelector('.queued-text');
          if (text && !text.isContentEditable) text.textContent = event.text;
          const bubble = this.logEl.querySelector(`.msg.me[data-turn="${CSS.escape(turn)}"]`);
          if (bubble) {
            const next = this.userMessage(event.text);
            next.dataset.turn = turn;
            bubble.replaceWith(next);
          }
          break;
        }
        case 'turn.combined':
          this.queue(turn, false);
          break;
        default:
      }
    }

    queuedRow(turn) {
      return this.queuedEl.querySelector(`.queued-item[data-turn="${CSS.escape(turn)}"]`);
    }

    queue(turn, present) {
      const existing = this.queuedRow(turn);
      if (!present) {
        existing?.remove();
      } else if (!existing) {
        const item = h('div', 'queued-item');
        item.dataset.turn = turn;
        const dispatch = h('button', 'queued-dispatch');
        dispatch.type = 'button';
        dispatch.addEventListener('click', () => this.cycleQueuedDispatch(item, turn));
        const text = h('span', 'queued-text', this.prompts.get(turn) ?? '');
        text.addEventListener('click', () => this.editQueuedPrompt(item, turn));
        const remove = h('button', 'dequeue', '×');
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove from the queue');
        remove.addEventListener('mousedown', () => { item.dataset.skipSave = '1'; });
        remove.addEventListener('click', () => this.api.dequeue(turn).catch((err) => this.system(err.message, true)));
        item.append(dispatch, text, remove);
        this.paintQueuedDispatch(item, this.record(turn).dispatch ?? 'queue');
        this.queuedEl.append(item);
      }
      const n = this.queuedEl.querySelectorAll('.queued-item').length;
      this.queuedEl.hidden = n === 0;
      this.queuedBar.hidden = n < 2;
      // One prompt, said once: while it waits, the floating row is the whole
      // of it, and the transcript's copy is held back rather than never made
      // — the bubble is already in log order, and joins the transcript when
      // the turn starts (or is folded into the batch that runs it).
      this.waiting(turn, present);
      this.measureQueue();
    }

    /** The log's own copy of a prompt, hidden while its row floats. */
    waiting(turn, held) {
      const bubble = this.logEl.querySelector(`.msg.me[data-turn="${CSS.escape(turn)}"]`);
      if (!bubble) return;
      if (held) bubble.dataset.waiting = '';
      else delete bubble.dataset.waiting;
    }

    /** Hold the foot of the log open by however tall the floating stack is,
     *  and stay at the bottom if that is where the reader already was. */
    measureQueue() {
      if (this.replaying) return;
      const space = this.queuedEl.hidden ? 0 : Math.round(this.queuedEl.getBoundingClientRect().height);
      if (space === this.queuedSpace) return;
      const stuck = this.logEl.scrollHeight - this.logEl.scrollTop - this.logEl.clientHeight < 48;
      this.queuedSpace = space;
      this.logEl.style.setProperty('--queued-space', `${space}px`);
      if (stuck) this.logEl.scrollTop = this.logEl.scrollHeight;
    }

    /** How far the log runs on behind the composer. Someone reading the last
     *  line stays at the last line as the field grows. */
    measureUnder() {
      const under = this.dataset.chrome === 'callout' ? 0 : this.form.offsetHeight;
      if (under === this.under) return;
      const stuck = this.logEl.scrollHeight - this.logEl.scrollTop - this.logEl.clientHeight < 48;
      this.under = under;
      this.logEl.style.setProperty('--under', `${under}px`);
      if (stuck) this.logEl.scrollTop = this.logEl.scrollHeight;
    }

    applyQueueCombine(on) {
      this.queuedEl.dataset.combine = on ? '1' : '0';
      this.queuedIndividually.setAttribute('aria-pressed', on ? 'false' : 'true');
      this.queuedTogether.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    setQueueCombine(on) {
      const id = this.getAttribute('conversation');
      const was = this.queuedEl.dataset.combine === '1';
      this.applyQueueCombine(on);
      if (!id || !this.api?.update) return;
      this.api.update(id, { queueCombine: on }).catch((err) => {
        this.applyQueueCombine(was);
        this.system(err.message, true);
      });
    }

    paintQueuedDispatch(item, mode) {
      const next = mode === 'steer' || mode === 'interrupt' ? mode : 'queue';
      item.dataset.dispatch = next;
      const button = item.querySelector('.queued-dispatch');
      const label = { queue: 'Queue', steer: 'Steer', interrupt: 'Interrupt' }[next];
      button.textContent = label;
      button.setAttribute('aria-label', `${label} — click to change how this prompt is sent`);
    }

    /** Queue and steer, the two the composer offers. A row left on interrupt
     *  by an older build still says so, and leaves for queue on a click. */
    cycleQueuedDispatch(item, turn) {
      const prev = item.dataset.dispatch || 'queue';
      const next = prev === 'queue' ? 'steer' : 'queue';
      this.paintQueuedDispatch(item, next);
      this.api.patchTurn(turn, { dispatch: next }).catch((err) => {
        this.paintQueuedDispatch(item, prev);
        this.system(err.message, true);
      });
    }

    /** Click the text to change it in place: Enter or leaving saves, Escape
     *  and the × put it back. */
    editQueuedPrompt(item, turn) {
      const text = item.querySelector('.queued-text');
      if (!text || text.isContentEditable) return;
      const before = this.prompts.get(turn) ?? text.textContent;
      text.contentEditable = 'plaintext-only';
      text.textContent = before;
      text.focus();
      placeCaret(text);
      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        text.removeAttribute('contenteditable');
        const next = text.textContent.replace(/\s+/g, ' ').trim();
        if (!save || item.dataset.skipSave || !next || next === before) {
          delete item.dataset.skipSave;
          text.textContent = before;
          return;
        }
        this.prompts.set(turn, next);
        this.api.patchTurn(turn, { prompt: next }).catch((err) => {
          this.prompts.set(turn, before);
          text.textContent = before;
          this.system(err.message, true);
        });
      };
      text.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      });
      text.addEventListener('blur', () => finish(true), { once: true });
    }

    footer(turn, status) {
      const record = this.record(turn);
      if (!record.footer) {
        record.footer = h('div', 'turn-footer');
        this.logEl.append(record.footer);
      }
      record.footer.dataset.status = status;
      if (record.progress) record.footer.dataset.plain = '';
      record.footer.replaceChildren();
      if (status === 'running') {
        record.footer.append(h('span', 'pulse'), h('span', 'status', 'Working…'));
      }
      return record.footer;
    }

    finish(turn, event) {
      this.regroup(turn);
      const record = this.record(turn);
      const status = event.type.slice('turn.'.length);
      const footer = this.footer(turn, status);
      const applied = event.applied ?? record.applied;
      const docs = record.changed ?? 0;
      const took = record.started ? ` · ${seconds(event.t - record.started)}` : '';
      const words = {
        completed: applied ? `Changed ${plural(applied, 'element')}` : docs ? `Changed ${plural(docs, 'document')}` : 'Done',
        failed: event.error ? `Failed — ${event.error}` : 'Failed',
        cancelled: applied ? `Stopped · changed ${plural(applied, 'element')}` : docs ? `Stopped · changed ${plural(docs, 'document')}` : 'Stopped',
        interrupted: 'Interrupted when the host stopped',
      }[status];
      footer.append(h('span', 'status', `${words}${took}`));
      this.plainFinish(turn, status, event);

      if ((applied || docs) && !record.undone) {
        const undo = h('button', 'undo', 'Undo turn');
        undo.type = 'button';
        undo.addEventListener('click', async () => {
          undo.disabled = true;
          try {
            await this.api.undo(turn);
          } catch (err) {
            undo.disabled = false;
            footer.append(h('span', 'status', err.message));
          }
        });
        footer.append(undo);
      }
      if (record.watchdog) {
        const { path, sha } = record.watchdog;
        footer.append(h('span', 'watch', `${path} changed outside Marble`));
        const restore = h('button', 'restore', 'Restore');
        restore.type = 'button';
        restore.addEventListener('click', async () => {
          restore.disabled = true;
          try {
            await this.api.restore(path, sha);
            restore.textContent = 'Restored';
          } catch (err) {
            restore.disabled = false;
            footer.append(h('span', 'status', err.message));
          }
        });
        footer.append(restore);
      }
      if (this.running?.turn === turn) this.setRunning(null);
      this.offerChoices(turn);
      if (status === 'completed') this.offerReadAloud(turn);
      if (!this.backfilling && !this.replaying) this.speakEnded(turn);
    }

    undone(turn, event) {
      const record = this.record(turn);
      record.undone = true;
      const footer = record.footer ?? this.footer(turn, 'completed');
      footer.querySelector('button.undo')?.remove();
      footer.append(h('span', 'undone', `Undid ${event.reverted}${event.kept ? ` · kept ${event.kept} you edited` : ''}`));
    }

    setRunning(turn) {
      // Earlier turns drawn in above started and stopped long ago.
      if (this.backfilling) return;
      // Nothing is running, so nothing is being worked on: the zone on the
      // document is already gone and the row that points at it goes with it.
      if (!turn) this.showZone(null);
      this.running = turn ? { turn, target: this.turns.get(turn)?.target ?? null } : null;
      this.stopButton.hidden = !turn;
      this.dispatchEl.hidden = !turn;
      if (!turn) setRadioValue(this.shadowRoot, 'dispatch', 'queue');
      else requestAnimationFrame(() => slideThumb(this.dispatchEl, { animate: false }));
      // The chooser takes room from the setup; refit it, or wrap the bar.
      this.fitSetup();
      if (this.replaying) return;
      this.dispatchEvent(new CustomEvent('running', { detail: this.running ?? { turn: null }, bubbles: true, composed: true }));
    }

    // ---------------------------------------------------------- simple progress (v2: the work, shown)

    paintDetail() {
      const mode = readDetail();
      this.logEl.dataset.detail = mode;
      if (!this.detailButton) return;
      this.detailButton.dataset.detail = mode;
      this.detailMark.innerHTML = DETAIL_ICONS[mode];
      this.detailWord.textContent = mode === 'simple' ? 'Simple progress' : 'Technical steps';
      this.detailButton.setAttribute('aria-label', mode === 'simple'
        ? 'Showing simple progress. Click to see every technical step.'
        : 'Showing every technical step. Click for simple progress.');
    }

    /** The turn's card, made the first time the turn does anything. */
    plainCard(turn) {
      const record = this.record(turn);
      if (record.progress) return record.progress;
      const el = wel(`<div class="progress" data-state="running">
        <div class="w-tick"><span class="w-glyph"></span><span class="w-say"></span><span class="w-stops" role="img" aria-label="Explore, stop 1 of 4"><i></i><i></i><i></i><i></i></span><span class="w-time"></span></div>
        <div class="w-live" hidden><div class="w-vh"></div><div class="w-slot"></div><p class="w-cap"></p><div class="w-back" hidden><span></span><button type="button">Back to now</button></div></div>
        <div class="w-drawn" hidden></div>
        <div class="w-receipt" hidden></div>
        <div class="w-sec-h w-strip-h">Steps</div>
        <div class="w-strip"></div>
        <div class="progress-said" hidden></div>
        <div class="progress-next" hidden><p class="progress-q"></p><div class="progress-acts"></div></div>
        <div class="w-foot"><button type="button" class="w-quiet w-det progress-more" aria-expanded="false">Details</button><span class="w-steer"></span></div>
      </div>`);
      const q = (s) => el.querySelector(s);
      const card = {
        el, turn, glyph: q('.w-glyph'), glyphStage: '', say: q('.w-say'), stops: q('.w-stops'), time: q('.w-time'),
        live: q('.w-live'), vh: q('.w-vh'), slot: q('.w-slot'), cap: q('.w-cap'), back: q('.w-back'),
        receipt: q('.w-receipt'), drawn: q('.w-drawn'), drawing: null, strip: q('.w-strip'), said: q('.progress-said'), next: q('.progress-next'), q: q('.progress-q'), acts: q('.progress-acts'),
        more: q('.w-det'), steer: q('.w-steer'),
        stage: null, reached: -1, built: false, running: true, open: false,
        docs: new Map(), files: new Set(), todoList: [], plan: null, stageIdx: -1,
        frames: [], cur: null, shown: null, spent: { look: 0, build: 0, check: 0 }, lastAt: null,
        changes: new Map(), added: [], colors: [], lines: [], sources: [], reads: [], tests: null, stuck: null, ask: null,
      };
      card.more.addEventListener('click', () => this.revealSteps(turn, !card.open));
      card.back.querySelector('button').addEventListener('click', () => this.recallFrame(card, null));
      card.strip.addEventListener('click', (e) => {
        const f = e.target.closest('.w-frame');
        if (f && f.dataset.st !== 'todo') this.recallFrame(card, card.frames[Number(f.dataset.i)]);
      });
      card.vh.addEventListener('click', (e) => {
        if (e.target.closest('button[data-a="reply"]')) this.replyAbout(card);
      });
      record.progress = card;
      if (record.footer) record.footer.dataset.plain = '';
      this.append(turn, el);
      this.setNext(turn, 'running');
      this.tickClock(card);
      return card;
    }

    /** The time on the line, every second while it works. */
    tickClock(card) {
      const record = this.turns.get(card.turn);
      const paint = () => {
        const from = record?.started ?? card.firstAt ?? Date.now();
        card.time.textContent = wclock(Date.now() - from);
      };
      paint();
      clearInterval(card.timer);
      card.timer = setInterval(() => {
        if (!card.running || !card.el.isConnected) { clearInterval(card.timer); return; }
        paint();
      }, 1000);
    }

    /** Where the time went: each gap between steps goes to the stage it was spent in. */
    spend(card, at) {
      const t = at ?? Date.now();
      if (card.lastAt != null && card.stage) card.spent[card.stage] = (card.spent[card.stage] ?? 0) + Math.max(0, t - card.lastAt);
      card.lastAt = t;
    }

    plainCall(turn, event) {
      const card = this.plainCard(turn);
      const input = event.input ?? {};
      const step = plainStep(event.name, input, card.built);
      this.spend(card, event.t);
      card.firstAt ??= event.t;
      if (event.name === 'TodoWrite' || event.name === 'updateTodos') this.plainTodos(card, input);
      if (step.makes) this.plainMade(turn, step.makes);
      if (step.file) this.plainFile(card, step.file);
      const stage = step.stage ?? card.stage ?? 'look';
      if (stage === 'build') card.built = true;
      this.plainPaint(card, stage, step.say, step.note);

      // A stage in the agent's note ("Stage 2 of 5: the cards") is the plan.
      const staged = /^\s*stage\s+(\d+)\s+of\s+(\d+)\s*[:—-]?\s*(.*)$/i.exec(String(input.note ?? ''));
      if (event.name === 'apply_ops' && staged) this.planFromNote(card, Number(staged[1]), Number(staged[2]), staged[3]);

      if (event.name === 'apply_ops' && input.path) {
        const here = this.onThisPage(input.path);
        const work = readWork(input.ops, (id) => (here ? document.querySelector(`[data-marble-id="${CSS.escape(String(id))}"]`) : null));
        for (const row of work.rows) { card.changes.delete(row.key); card.changes.set(row.key, { ...row, path: input.path }); }
        card.added.push(...work.added);
        card.colors.push(...work.colors);
        card.lines.push(...work.lines);
        const note = String(input.note ?? '').trim();
        const doc = docName(input.path);
        if (work.colors.length) this.showView(card, 'swatch', { rows: card.colors }, { name: doc, cap: note, key: `sw:${input.path}` });
        else if (work.lines.length && !work.added.length) this.showView(card, 'redline', { lines: card.lines }, { name: doc, cap: note, key: `red:${input.path}` });
        else if (work.added.length || work.rows.length) {
          this.showView(card, 'map', { blocks: here ? this.outlineBlocks(card) : null, added: card.added }, { name: doc, cap: note, key: `map:${input.path}`, here });
          if (here) card.awaitOutline = input.path;
        }
      }
      if (/^(WebFetch|WebSearch|web_search)$/.test(event.name)) {
        const fetch = event.name === 'WebFetch';
        const site = fetch ? hostOf(input.url) : '';
        const row = fetch
          ? { site, t: trimTo(String(input.url ?? '').replace(/^https?:\/\/[^/]+/, '') || '/', 48), st: 'reading', hue: [...site].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 7), callId: event.callId }
          : { q: trimTo(input.search_term || input.query || '', 60), callId: event.callId };
        card.sources.push(row);
        this.showView(card, 'sources', { rows: card.sources }, { name: '', key: 'sources' });
      }
      if (event.name === 'read_document' && input.path) {
        const doc = docName(input.path);
        if (!card.reads.includes(doc)) card.reads.push(doc);
      }
      if (card.open) this.markReveal(turn);
    }

    /** A step's result: a test run is counted, a page that would not open is marked. */
    plainResult(turn, row, event) {
      const card = this.turns.get(turn)?.progress;
      if (!card) return;
      const src = card.sources.find((s) => s.callId === event.callId);
      if (src && !src.q) {
        src.st = event.ok ? 'read' : 'skip';
        this.showView(card, 'sources', { rows: card.sources }, { name: '', key: 'sources' });
      }
      const name = row.dataset.name;
      const said = row.dataset.was ?? '';
      if (/^(Bash|Shell|shell)$/.test(name) && CHECK_WORDS.test(said)) {
        const counts = readTests(event.summary);
        if (counts) {
          card.tests = counts;
          this.showView(card, 'tests', counts, { name: '', key: `tests:${event.callId}`, cap: counts.failed ? '' : 'All passing' });
        }
      }
    }

    onThisPage(path) {
      const here = this.api?.context?.().viewing;
      return Boolean(here) && String(path ?? '').replace(/\.mrbl$/, '') === String(here).replace(/\.mrbl$/, '');
    }

    /** The outline of this page as blocks, with what this turn added lit. */
    outlineBlocks(card) {
      card.seen ??= new Set(pageOutline().map((b) => b.k));
      return pageOutline().map((b) => ({ k: b.k, h: b.h, fresh: !card.seen.has(b.k) }));
    }

    plainPaint(card, stage, say, note = '') {
      const at = stageIndex(stage);
      card.stage = stage;
      card.reached = Math.max(card.reached, at);
      card.el.dataset.stage = stage;
      this.glyphFor(card, stage);
      if (card.say.textContent !== say) {
        card.say.textContent = say;
        card.say.title = say;
        if (this.fresh && card.el.isConnected) card.say.animate?.([{ opacity: 0, transform: 'translateY(2px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22, 1, .36, 1)' });
      }
      [...card.stops.children].forEach((stop, i) => { stop.dataset.at = i === at ? 'now' : i <= card.reached ? 'past' : ''; });
      card.stops.setAttribute('aria-label', `${STAGES[at]?.name ?? ''}, stop ${at + 1} of 4`);
      if (note) card.say.title = `${say} — ${note}`;
      this.publishLine(card);
    }

    glyphFor(card, key) {
      if (card.glyphStage === key) return;
      card.glyph.innerHTML = STAGE_GLYPHS[key] ?? '';
      card.glyphStage = key;
    }

    /** The turn's line, for the island a page shows while this chat is closed. */
    publishLine(card) {
      if (!this.isConnected || !this.fresh) return;
      const record = this.turns.get(card.turn);
      const target = record?.target ?? this.meta?.target ?? null;
      dispatchEvent(new CustomEvent('marble-work:line', { detail: {
        conversation: this.getAttribute('conversation'),
        target,
        state: card.el.dataset.state,
        say: card.say.textContent,
        started: record?.started ?? card.firstAt ?? null,
        took: card.running ? '' : card.time.textContent,
        changes: [...card.changes.values()].some((c) => this.onThisPage(c.path)),
        view: card.live.hidden ? null : card.slot.firstElementChild,
      } }));
    }

    // ---------------------------------------------------------- the live view and its frames

    /** Show a view. The same kind, for the same thing, is set in place; a
     *  new one files the old into its frame and takes the stage. */
    showView(card, kind, d, meta = {}) {
      const K = WV[kind];
      const enter = this.fresh;
      if (card.cur && card.cur.meta.key === meta.key && card.cur.kind === kind) {
        card.cur.d = d;
        Object.assign(card.cur.meta, meta);
        if (kind === 'tests') { card.cur.node = K.make(d); if (!card.shown) card.slot.replaceChildren(card.cur.node); } else K.set(card.cur.node, d, enter);
        if (!card.shown) { card.cap.textContent = meta.cap ?? ''; this.paintViewHead(card, card.cur); }
        if (card.cur.frame) this.refreshFrame(card, card.cur);
        return;
      }
      if (card.cur) this.fileFrame(card, card.cur);
      const v = { kind, d, node: K.make(d), meta };
      card.cur = v;
      card.shown = null;
      this.paintLive(card, v, enter);
      if (card.plan) {
        v.frame = card.frames[Math.max(0, card.stageIdx)];
        if (v.frame) { v.frame.v = v; this.refreshFrame(card, v); }
      } else {
        v.frame = this.addFrame(card, v, enter);
      }
      this.publishLine(card);
    }

    paintViewHead(card, v) {
      const K = WV[v.kind];
      card.vh.innerHTML = `${WI[K.icon] ?? ''}<b>${wesc(v.meta.label ?? K.label)}</b>${v.meta.name ? `<span class="w-vname">· ${wesc(v.meta.name)}</span>` : ''}<span class="w-vbtns"><button type="button" class="w-vb" data-a="reply">${WI.reply}Reply</button></span>`;
    }

    paintLive(card, v, enter) {
      card.live.hidden = false;
      this.paintViewHead(card, v);
      card.slot.replaceChildren(v.node);
      card.cap.textContent = v.meta.cap ?? '';
      if (enter) { v.node.setAttribute('data-enter', ''); }
      const past = card.shown && card.shown !== card.cur;
      card.back.hidden = !past;
      if (past) card.back.querySelector('span').textContent = card.running ? 'An earlier step.' : 'A step from this turn.';
      for (const f of card.strip.children) wflag(f, 'data-on', past && card.frames[Number(f.dataset.i)]?.v === card.shown);
    }

    thumbOf(v) {
      const w = document.createElement('div');
      w.className = 'w-shrink';
      const c = v.node.cloneNode(true);
      c.removeAttribute('data-enter');
      for (const x of c.querySelectorAll('[data-enter]')) x.removeAttribute('data-enter');
      for (const b of c.querySelectorAll('button')) b.tabIndex = -1;
      w.append(c);
      return w;
    }

    addFrame(card, v, enter) {
      const i = card.frames.length;
      const label = v.meta.flab ?? (v.meta.name ? `${WV[v.kind].label} · ${v.meta.name}` : WV[v.kind].label);
      const f = { el: wel(`<button type="button" class="w-frame" data-i="${i}" data-st="now"><span class="w-thumb"></span><span class="w-flab">${wesc(label)}</span></button>`), v };
      f.el.querySelector('.w-thumb').append(this.thumbOf(v));
      f.el.setAttribute('aria-label', `Show the step: ${label}`);
      wflag(f.el, 'data-enter', enter);
      card.frames.push(f);
      card.strip.append(f.el);
      return f;
    }

    refreshFrame(card, v) {
      const f = v.frame;
      if (!f) return;
      f.v = v;
      f.el.querySelector('.w-thumb').replaceChildren(this.thumbOf(v));
    }

    fileFrame(card, v) {
      if (!v.frame) return;
      this.refreshFrame(card, v);
      if (!card.plan) v.frame.el.dataset.st = 'done';
    }

    recallFrame(card, frame) {
      if (!frame || frame.v === card.cur) {
        card.shown = null;
        if (!card.running) { card.live.hidden = true; for (const f of card.strip.children) wflag(f, 'data-on', false); return; }
        if (card.cur) this.paintLive(card, card.cur, false);
        return;
      }
      if (!frame.v) return;
      card.shown = frame.v;
      this.paintLive(card, frame.v, false);
      card.back.hidden = false;
      card.back.querySelector('button').textContent = card.running ? 'Back to now' : 'Close';
    }

    /** The agent's own plan, from a stage note or its to-do list, as frames
     *  that fill as it goes: done, now, and still to do. */
    planFromNote(card, at, of, name) {
      if (!card.plan || card.plan.length !== of) {
        const carried = card.plan ? card.frames : [];
        card.plan = Array.from({ length: of }, (_, i) => card.plan?.[i] ?? `Stage ${i + 1}`);
        card.strip.replaceChildren();
        card.frames = card.plan.map((label, i) => this.planFrame(card, i, label, carried[i]?.v ?? null));
      }
      if (name) {
        card.plan[at - 1] = name;
        const lab = card.frames[at - 1]?.el.querySelector('.w-flab');
        if (lab) lab.innerHTML = `<span class="w-fnum">${at}</span>${wesc(name)}`;
      }
      this.planAt(card, at - 1);
    }

    planFrame(card, i, label, v) {
      const f = { el: wel(`<button type="button" class="w-frame" data-i="${i}" data-st="${v ? 'done' : 'todo'}"><span class="w-thumb"></span><span class="w-flab"><span class="w-fnum">${i + 1}</span>${wesc(label)}</span></button>`), v };
      if (v) f.el.querySelector('.w-thumb').append(this.thumbOf(v));
      f.el.setAttribute('aria-label', `Stage ${i + 1}: ${label}`);
      wflag(f.el, 'data-enter', this.fresh);
      card.strip.append(f.el);
      return f;
    }

    planAt(card, i) {
      if (card.cur) this.fileFrame(card, card.cur);
      card.stageIdx = i;
      card.frames.forEach((f, k) => { f.el.dataset.st = k < i ? 'done' : k === i ? 'now' : f.v && k < i ? 'done' : 'todo'; });
      // The live view belongs to the stage it is drawn in.
      if (card.cur) card.cur.frame = card.frames[i];
    }

    plainTodos(card, input) {
      const read = readTodos(input);
      if (!read) return;
      if (read.merge && card.todoList.length) {
        for (const todo of read.todos) {
          const at = card.todoList.findIndex((t) => t.id === todo.id);
          if (at < 0) card.todoList.push(todo);
          else card.todoList[at] = { ...card.todoList[at], status: todo.status, text: todo.text || card.todoList[at].text };
        }
      } else {
        card.todoList = read.todos;
      }
      const list = card.todoList.filter((t) => t.text && t.status !== 'dropped');
      if (!list.length) return;
      const names = list.map((t) => t.text);
      if (!card.plan || card.plan.length !== names.length || card.plan.some((n, i) => n !== names[i])) {
        const carried = card.frames;
        card.plan = names;
        card.strip.replaceChildren();
        card.frames = names.map((label, i) => this.planFrame(card, i, label, carried[i]?.v ?? null));
      }
      const now = list.findIndex((t) => t.status === 'now');
      const firstOpen = list.findIndex((t) => t.status !== 'done');
      this.planAt(card, now >= 0 ? now : firstOpen >= 0 ? firstOpen : list.length - 1);
      list.forEach((t, k) => { if (t.status === 'done') card.frames[k].el.dataset.st = 'done'; });
    }

    /** Reply about this view: it goes in the message box, so "darker" means that swatch. */
    replyAbout(card) {
      const v = card.shown ?? card.cur;
      if (!v) return;
      const about = `About the ${(v.meta.label ?? WV[v.kind].label).toLowerCase()}${v.meta.name ? ` in ${v.meta.name}` : ''}: `;
      this.act(card.turn, { kind: 'draft', text: about, placeholder: 'What about it?' });
    }

    // ---------------------------------------------------------- chips

    /** A document the turn is making, kept for the receipt's links. */
    plainMade(turn, path) {
      if (!path) return;
      const card = this.plainCard(turn);
      const key = String(path).replace(/\.mrbl$/, '');
      if (!card.docs.has(key)) card.docs.set(key, docName(key));
      card.built = true;
      // Once the ops have landed on this page, the outline can show what came.
      if (card.awaitOutline && this.onThisPage(card.awaitOutline) && card.cur?.kind === 'map') {
        requestAnimationFrame(() => {
          if (card.cur?.kind !== 'map') return;
          card.cur.d = { ...card.cur.d, blocks: this.outlineBlocks(card) };
          WV.map.set(card.cur.node, card.cur.d, this.fresh);
          this.refreshFrame(card, card.cur);
        });
      }
    }

    /** Files that are not documents are counted, not named. */
    plainFile(card, file) {
      if (!file || /\.mrbl$/.test(file)) return;
      card.files.add(file);
    }

    // ---------------------------------------------------------- asks, failures, the end

    /** A permission, drawn in the live view in words, with the answers under it. */
    plainAsk(turn, event, askCard) {
      const card = this.plainCard(turn);
      card.ask = { requestId: event.requestId, askCard, choice: null };
      card.el.dataset.state = 'asking';
      this.glyphFor(card, 'ask');
      card.say.textContent = askSay(event);
      const input = event.input ?? {};
      const rows = [];
      if (input.command) rows.push({ k: 'Command', v: trimTo(input.command, 80) });
      if (input.file_path || input.path) rows.push({ k: 'File', v: tail(input.file_path ?? input.path) });
      if (input.url) rows.push({ k: 'Site', v: hostOf(input.url) });
      this.showView(card, 'perm', { t: plainAskOf(event), rows }, { name: '', key: `perm:${event.requestId}` });
      this.setNext(turn, 'asking');
      this.publishLine(card);
    }

    plainAskClosed(turn, event, askCard) {
      const card = this.turns.get(turn)?.progress;
      if (!card?.ask || card.ask.askCard !== askCard) return;
      const allowed = event.type === 'ask.answered' && event.response?.behavior === 'allow';
      const voided = event.type === 'ask.void';
      card.ask = null;
      if (!card.running) return;
      card.el.dataset.state = 'running';
      card.glyphStage = '';
      this.settle(turn, voided ? '' : allowed ? 'You allowed it' : 'You didn’t allow it');
      this.plainPaint(card, card.stage ?? 'look', askClosedSay(event));
      this.setNext(turn, 'running');
    }

    /** A step that failed is the agent's to fix; kept so a failed turn can say where it got stuck. */
    plainFailed(turn, row, event) {
      const card = this.turns.get(turn)?.progress;
      if (!card) return;
      const step = plainStep(row.dataset.name, {}, card.built);
      card.stuck = {
        what: event.denied ? 'Your OK' : step.say.replace(/^(\w)/, (c) => c.toUpperCase()),
        why: stuckWhy(event),
        denied: Boolean(event.denied),
      };
    }

    /** The turn's widget as the drawer last drew it. Only the newest is
     *  shown; a transcript read back draws its last one once. */
    plainDrawn(turn, event) {
      const card = this.turns.get(turn)?.progress;
      if (!card || typeof event.html !== 'string' || !event.html.trim()) return;
      card.drawing = event.html;
      if (card.drawPending) return;
      card.drawPending = true;
      loadVisual().then((mod) => {
        card.drawPending = false;
        if (!mod?.mountDrawing || !card.drawing) return;
        card.el.dataset.drawn = '';
        card.drawn.hidden = false;
        mod.mountDrawing(card.drawn, { html: card.drawing, view: this });
      });
    }

    plainFinish(turn, status, event) {
      const record = this.turns.get(turn);
      const card = record?.progress;
      if (!card) return;
      this.spend(card, event.t);
      card.running = false;
      clearInterval(card.timer);
      const declined = status === 'failed' && card.stuck?.denied;
      const state = declined ? 'declined' : status;
      card.el.dataset.state = state;
      const took = record.started && event.t ? seconds(event.t - record.started) : '';
      card.say.textContent = endSay(state, { names: [...card.docs.values()], built: card.built });
      card.say.title = card.say.textContent;
      card.time.textContent = took;
      this.glyphFor(card, state === 'completed' ? 'done' : state === 'failed' ? 'failed' : 'stopped');
      if (card.cur) this.fileFrame(card, card.cur);
      for (const f of card.strip.children) if (f.dataset.st === 'now') f.dataset.st = state === 'completed' ? 'done' : 'halt';
      card.shown = null;

      // Stopped, failed or turned down: the live view stays, frozen where it
      // stopped, and says what was done and what was not.
      if (state !== 'completed') {
        const done = card.plan ? card.frames.filter((f) => f.el.dataset.st === 'done').length : null;
        const line = state === 'failed' || state === 'declined'
          ? failedLine({ stuck: card.stuck, error: event.error })
          : `${state === 'interrupted' ? 'Marble restarted' : 'Stopped'}${took ? ` after ${took}` : ''}.${done != null ? ` ${done} of ${card.plan.length} stages done; nothing was lost.` : ' Nothing was lost.'}`;
        const v = { kind: 'halt', d: { line, path: (state === 'failed' || state === 'declined') && card.stuck ? card.stuck.what : '' }, meta: { label: state === 'failed' ? 'Where it got stuck' : 'Stopped', key: 'halt' } };
        v.node = WV.halt.make(v.d);
        card.cur = v;
        this.paintLive(card, v, this.fresh);
      } else if (card.cur) {
        // Done: the last thing it showed stays, whole, as the result.
        this.paintLive(card, card.cur, false);
      } else {
        card.live.hidden = true;
      }
      this.drawReceipt(card, record, event, state);
      this.markReport(turn);
      const undoable = Boolean((event.applied ?? record.applied) || record.changed) && !record.undone;
      this.setNext(turn, state, { docs: [...card.docs.keys()], undoable });
      this.publishLine(card);
    }

    /** The receipt: what changed (named by its part, with what changed in
     *  it), what was checked, where the time went. The agent's own words are
     *  the message above it; the question is the row below. */
    drawReceipt(card, record, event, state) {
      const R = card.receipt;
      R.replaceChildren();
      const changes = [...card.changes.values()];
      if (changes.length) {
        const here = [...card.docs.keys()].some((p) => this.onThisPage(p));
        const blocks = here ? this.outlineBlocks(card) : null;
        let n = 0;
        const rows = changes.slice(-8).map((c) => {
          n += 1;
          const fig = c.from || c.to ? `<span class="w-cfig">${c.from ? `<i class="w-dot" style="--c:${wesc(c.from)}"></i>${WI.arrowR}` : ''}<i class="w-dot" style="--c:${wesc(c.to)}"></i></span>` : '';
          const words = c.before != null || c.after != null ? `<span class="w-cwords">${(c.before == null ? [['+', c.after]] : wordDiff(c.before, c.after)).filter(([op]) => op !== '=').slice(0, 2).map(([op, t]) => (op === '-' ? `<del>${wesc(trimTo(t, 40))}</del>` : `<ins>${wesc(trimTo(t, 40))}</ins>`)).join(' ')}</span>` : '';
          const parts = c.parts?.length ? `<span class="w-cwords">${wesc(c.parts.join(' · '))}</span>` : '';
          return `<li class="w-change" data-op="${c.op === '+' ? 'plus' : c.op === '-' ? 'minus' : 'change'}"><span class="w-cn">${n}</span><span class="w-ct">${wesc(c.label)}${words}${parts}</span>${fig}</li>`;
        }).join('');
        const more = changes.length > 8 ? `<p class="w-kept">${plural(changes.length - 8, 'earlier change')} not listed</p>` : '';
        const mini = blocks?.length ? `<div class="w-mini" aria-hidden="true">${blocks.map((b) => `<i style="--h:${Math.max(3, Math.round(b.h * 0.6))}px"${b.fresh ? ' data-pin' : ''}></i>`).join('')}</div>` : '';
        const docs = [...card.docs.entries()].map(([path, name]) => {
          const href = window.marble?.href?.(path);
          return href ? `<a class="progress-chip" href="${wesc(href)}" title="Open ${wesc(path)}">${DOC_GLYPH}${wesc(name)}</a>` : `<span class="progress-chip">${DOC_GLYPH}${wesc(name)}</span>`;
        }).join('');
        const sec = wel(`<div class="w-sec"><div class="w-sec-h">What changed${docs ? `<span class="w-docs">${docs}</span>` : ''}${here ? '<button type="button" class="w-quiet w-review">Review on the page</button>' : ''}</div><div class="w-cm${mini ? '' : ' w-cm-flat'}">${mini}<ul class="w-changes">${rows}</ul></div>${more}</div>`);
        // The walk through the changes starts only when asked for.
        sec.querySelector('.w-review')?.addEventListener('click', () => dispatchEvent(new CustomEvent('marble-work:review', { detail: { conversation: this.getAttribute('conversation') } })));
        R.append(sec);
      } else if (card.docs.size) {
        const docs = [...card.docs.entries()].map(([path, name]) => `<span class="progress-chip">${DOC_GLYPH}${wesc(name)}</span>`).join('');
        R.append(wel(`<div class="w-sec"><div class="w-sec-h">Worked on<span class="w-docs">${docs}</span></div></div>`));
      }
      if (card.files.size) R.append(wel(`<p class="w-kept">${plural(card.files.size, 'file')} changed behind the scenes</p>`));

      // Checked: the proof itself, with one line.
      const proof = card.tests
        ? { kind: 'tests', line: card.tests.failed ? `${card.tests.passed} of ${card.tests.total} tests passed` : `All ${card.tests.total} tests passed` }
        : card.sources.some((s) => !s.q)
          ? { kind: 'sources', line: `Read ${plural(card.sources.filter((s) => s.st === 'read').length, 'source')}${card.sources.some((s) => s.st === 'skip') ? `, ${card.sources.filter((s) => s.st === 'skip').length} couldn’t be opened` : ''}` }
          : null;
      // The proof in one line; the picture of it is the live view above,
      // when that is what the turn showed last.
      if (proof && card.cur?.kind !== proof.kind) {
        R.append(wel(`<div class="w-sec w-proof-sec"><div class="w-sec-h">Checked</div><div class="w-proof-line">${wesc(proof.line)}</div></div>`));
      }

      const spent = card.spent;
      const total = spent.look + spent.build + spent.check;
      if (total > 4000) {
        const names = { look: 'Reading', build: 'Making', check: 'Checking' };
        const parts = ['look', 'build', 'check'].filter((k) => spent[k] > 0);
        R.append(wel(`<div class="w-sec w-time-sec"><div class="w-sec-h">Where the time went</div><div class="w-bar">${parts.map((k) => `<i data-k="${k}" style="flex:${spent[k]}"></i>`).join('')}</div><div class="w-bar-key">${parts.map((k) => `<span data-k="${k}">${names[k]} ${seconds(spent[k])}</span>`).join('')}</div></div>`));
      }
      R.hidden = !R.children.length;
      wflag(R, 'data-enter', this.fresh);
    }

    // ---------------------------------------------------------- next steps

    setNext(turn, state, ctx = {}) {
      const card = this.turns.get(turn)?.progress;
      if (!card) return;
      const next = nextSteps(state, ctx);
      // While it works the offer is two quiet words beside Details; after,
      // it is a question with answers under the receipt.
      card.steer.replaceChildren(...(next?.quiet ? next.acts.map((action) => {
        const b = h('button', 'w-quiet', action.label);
        b.type = 'button';
        b.addEventListener('click', () => this.act(turn, action));
        return b;
      }) : []));
      card.next.hidden = !next || next.quiet;
      if (!next || next.quiet) return;
      card.q.textContent = next.q ?? '';
      card.acts.replaceChildren(...next.acts.map((action) => {
        const b = h('button', action.primary ? 'act primary' : 'act', action.label);
        b.type = 'button';
        b.addEventListener('click', () => this.act(turn, action));
        return b;
      }));
    }

    settle(turn, said) {
      const card = this.turns.get(turn)?.progress;
      if (!card) return;
      card.next.hidden = true;
      if (said) {
        card.said.textContent = said;
        card.said.hidden = false;
      }
    }

    /** Anything new from the person makes an earlier turn's questions moot,
     *  and folds that turn's card down to what it changed. */
    plainSettleAll() {
      for (const [turn, record] of this.turns) {
        const card = record.progress;
        if (!card || card.running) continue;
        card.el.dataset.old = '';
        card.live.hidden = true;
        if (!card.next.hidden) this.settle(turn, '');
      }
    }

    act(turn, action) {
      const record = this.turns.get(turn);
      const card = record?.progress;
      switch (action.kind) {
        case 'send':
          this.settle(turn, `You said “${action.text}”`);
          this.input.value = action.text;
          this.submit();
          break;
        case 'draft':
          this.draftPlaceholder ??= this.input.dataset.placeholder ?? '';
          this.input.value = action.text ?? '';
          this.input.dataset.placeholder = action.placeholder || this.draftPlaceholder;
          this.input.focus();
          this.form.classList.remove('is-drafting');
          void this.form.offsetWidth;
          this.form.classList.add('is-drafting');
          break;
        case 'stop':
          this.api.cancel(turn).catch((err) => this.system(err.message, true));
          break;
        case 'undo':
          this.settle(turn, 'You undid it');
          this.api.undo(turn).catch((err) => this.system(err.message, true));
          break;
        case 'open': {
          const href = window.marble?.href?.(String(action.value).replace(/\.mrbl$/, ''));
          if (href) window.location.assign(href);
          break;
        }
        case 'choose': {
          const ask = card?.ask;
          if (!ask) return;
          ask.choice = action.value;
          ask.askCard.querySelector(action.value === 'allow' ? 'button.allow' : 'button.deny')?.click();
          break;
        }
        default:
      }
    }

    revealSteps(turn, open) {
      const card = this.turns.get(turn)?.progress;
      if (!card) return;
      card.open = open;
      card.more.setAttribute('aria-expanded', String(open));
      card.more.textContent = open ? 'Hide details' : 'Details';
      this.markReveal(turn);
    }

    /** A finished turn whose last words hold a page: its card steps back and
     *  what was said on the way folds, so the report is what is read. */
    markReport(turn) {
      const record = this.turns.get(turn);
      const last = record?.lastText;
      if (!record?.progress || !last?.node || !PAGE_OPEN.test(last.text ?? '')) return;
      record.progress.el.dataset.reported = '';
      for (const node of this.turnNodes(turn)) {
        if (node !== last.node && node.classList?.contains('msg') && node.classList.contains('agent')) node.dataset.along = '';
      }
    }

    /** One turn's steps shown in the simple view, without switching every conversation over. */
    markReveal(turn) {
      const open = Boolean(this.turns.get(turn)?.progress?.open);
      for (const node of this.turnNodes(turn)) {
        if (node.classList?.contains('tool') || node.classList?.contains('tool-group') || node.classList?.contains('ask') || node.dataset?.along !== undefined) node.toggleAttribute('data-reveal', open);
      }
    }
  }

  customElements.define('marble-conversation', MarbleConversation);

  // ------------------------------------------------------------ settings
  //
  // One window for everything a person sets: the drive's own choices, the
  // agents and what they sign in with, connected accounts, projects, usage,
  // and how chats look and sound. A sidebar of sections on the left (a list
  // you tap into on a phone), each section a column of groups, each group a
  // card of rows, each row a label, one line on what it does, and its
  // control. Every control applies as it is changed and says so in place;
  // there is no Save. The window is one size whatever section is showing and
  // whatever has loaded, so nothing under the pointer moves.

  const SETTINGS_CSS = `
    :host { display: none; }
    :host([data-open="true"]) { display: block; }
    /* A modal dialog: in the top layer, over Build mode's handle and every
       popover, with the page behind it inert until it closes. */
    .sheet::backdrop { background: color-mix(in srgb, #111 32%, transparent); }
    .sheet {
      --ok: #2f7a55;
      position: fixed; inset: 0; margin: auto; padding: 0; max-width: none; max-height: none;
      width: min(960px, calc(100vw - 48px)); height: min(700px, calc(100dvh - 48px));
      background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: 16px;
      box-shadow: var(--shadow-lift); overflow: hidden;
      display: grid; grid-template-columns: 232px minmax(0, 1fr);
    }
    @media (prefers-color-scheme: dark) { .sheet { --ok: #79c49a; } }
    .sheet:not([open]) { display: none; }
    .sheet:focus { outline: none; }
    button { font: inherit; color: inherit; cursor: pointer; }
    button:disabled { cursor: default; }
    :focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
    svg { display: block; }

    /* The sidebar: the window's name, search, and the sections. */
    .side { background: var(--paper-2); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
    .side-head { padding: 18px 16px 10px; display: grid; gap: 12px; }
    .side-head h2 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -.02em; }
    .search { position: relative; }
    .search svg { position: absolute; left: 9px; top: 50%; translate: 0 -50%; width: 14px; height: 14px; color: var(--faint); pointer-events: none; }
    .search input { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; color: var(--ink);
      background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px 6px 28px; height: 32px; }
    .search input::placeholder { color: var(--placeholder, var(--faint)); }
    .nav { flex: 1; min-height: 0; overflow: auto; padding: 4px 10px 16px; overscroll-behavior: contain; }
    .nav-group { margin: 12px 6px 4px; font-size: 11.5px; font-weight: 600; color: var(--faint); letter-spacing: .02em; }
    .nav-group:first-child { margin-top: 2px; }
    .nav button { display: flex; align-items: center; gap: 10px; width: 100%; height: 34px; padding: 0 10px;
      border: 0; background: none; border-radius: 8px; color: var(--muted); font-size: 13.5px; text-align: left; }
    .nav button svg { width: 16px; height: 16px; flex: none; }
    .nav button:hover { background: var(--paper-3); color: var(--ink); }
    .nav button:focus-visible { outline-offset: -2px; }
    .nav button[aria-selected="true"] { background: var(--card); color: var(--ink); font-weight: 500;
      box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgba(0,0,0,.04); }
    .nav button[hidden] { display: none; }
    .nav .chev { margin-left: auto; width: 14px; height: 14px; color: var(--faint); display: none; }
    .found { display: grid; gap: 2px; }
    .found button { height: auto; min-height: 34px; padding: 6px 10px; flex-direction: column; align-items: flex-start; gap: 1px; }
    .found .in { font-size: 11.5px; color: var(--faint); font-weight: 400; }
    .found .none { margin: 8px 10px; font-size: 13px; color: var(--faint); }

    /* The section: a bar with its name and Close, then the groups. */
    .main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
    .bar { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px; height: 56px; padding: 0 12px 0 20px;
      border-bottom: 1px solid transparent; flex: none; }
    .bar[data-edge="true"] { border-bottom-color: var(--line); }
    .bar h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -.02em; grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .back, .close { width: 36px; height: 36px; border: 0; background: none; border-radius: 8px; display: grid; place-items: center; color: var(--muted); padding: 0; }
    .back:hover, .close:hover { background: var(--paper-2); color: var(--ink); }
    .back svg, .close svg { width: 18px; height: 18px; }
    .back { display: none; grid-column: 1; }
    .close { grid-column: 3; }
    .content { flex: 1; min-height: 0; overflow: auto; padding: 0 28px 32px; overscroll-behavior: contain; scrollbar-gutter: stable; }
    .lede { margin: 2px 0 6px; font-size: 13px; color: var(--muted); max-width: 60ch; text-wrap: pretty; }

    /* Groups and rows: one shape for every setting. */
    .group { margin-top: 22px; }
    .group > h4 { margin: 0 0 8px 2px; font-size: 12.5px; font-weight: 600; color: var(--muted); letter-spacing: 0; }
    .card { border: 1px solid var(--line); border-radius: 12px; background: var(--card); overflow: hidden; }
    .foot { margin: 8px 2px 0; font-size: 12px; color: var(--muted); text-wrap: pretty; }
    .foot a, .detail a { color: var(--accent-ink); }
    .row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 16px;
      min-height: 52px; box-sizing: border-box; padding: 9px 14px; }
    .row + .row, .row + .usage-group, .usage-group + .row { border-top: 1px solid var(--line); }
    .row-text { min-width: 0; display: grid; gap: 1px; }
    .label { font-size: 13.5px; font-weight: 500; overflow-wrap: anywhere; }
    .detail { font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; text-wrap: pretty; }
    .detail.error { color: var(--danger); }
    .detail code, .label code { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); }
    .row-control { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
    .row[data-wide] { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
    .row[data-wide] .row-control { justify-content: flex-start; flex-wrap: wrap; }
    .row[data-off] .label, .row[data-off] .detail { color: var(--faint); }
    .row[data-flash], .group[data-flash] > .card, .svc[data-flash] { animation: flash 1.6s ease-out; }
    @keyframes flash { 0%, 35% { background: var(--accent-soft); } 100% { background: transparent; } }
    /* "Saved", where the change was made, over the row's own space so nothing moves. */
    .row-control { position: relative; }
    .tick { position: absolute; right: calc(100% + 10px); top: 50%; translate: 0 -50%; font-size: 11.5px; color: var(--ok); display: inline-flex; gap: 3px; align-items: center;
      white-space: nowrap; opacity: 0; transition: opacity .2s; pointer-events: none; }
    .row > .tick { right: 14px; top: 10px; translate: none; }
    .tick svg { width: 11px; height: 11px; }
    .tick[data-on] { opacity: 1; }
    .empty-row { padding: 14px; font-size: 13px; color: var(--faint); }
    .skeleton .label, .skeleton .detail { display: block; height: 10px; border-radius: 5px; background: var(--paper-3); }
    .skeleton .label { width: 38%; margin-bottom: 6px; }
    .skeleton .detail { width: 62%; }

    /* Controls. */
    .switch { position: relative; width: 36px; height: 22px; flex: none; margin: 0; }
    .switch input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
    .switch span { position: absolute; inset: 0; border-radius: 999px; background: var(--paper-3); box-shadow: inset 0 0 0 1px var(--line); transition: background .15s; pointer-events: none; }
    .switch span::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff;
      box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: translate .15s; }
    .switch input:checked + span { background: var(--accent-ink); box-shadow: none; }
    .switch input:checked + span::after { translate: 14px 0; }
    .switch input:focus-visible + span { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
    .switch input:disabled { cursor: default; }
    .switch input:disabled + span { opacity: .5; }
    .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 9px; padding: 2px; background: var(--paper-2); gap: 2px; max-width: 100%; }
    .seg button { border: 0; background: none; color: var(--muted); font-size: 12.5px; height: 28px; padding: 0 11px; border-radius: 7px; white-space: nowrap; }
    .seg button:hover { color: var(--ink); }
    .seg button[aria-checked="true"] { background: var(--card); color: var(--ink); font-weight: 500; box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgba(0,0,0,.06); }
    select, input[type="text"], input[type="password"], input[type="url"] {
      font: inherit; font-size: 13px; color: var(--ink); background: var(--paper-2); border: 1px solid var(--line); border-radius: 8px;
      height: 32px; box-sizing: border-box; padding: 0 9px; min-width: 0; }
    select { padding-right: 26px; max-width: 240px; appearance: none;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M3 4.5l3 3 3-3' fill='none' stroke='%23888' stroke-width='1.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
      background-repeat: no-repeat; background-position: right 8px center; background-size: 12px; }
    .btn { height: 32px; padding: 0 13px; border-radius: 8px; border: 1px solid var(--line); background: var(--paper-2); font-size: 13px; white-space: nowrap; }
    .btn:hover:not(:disabled) { border-color: var(--muted); }
    .btn:disabled { opacity: .5; }
    .btn.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); }
    .btn.danger { color: var(--danger); }
    .link { border: 0; background: none; padding: 4px 2px; font-size: 13px; color: var(--accent-ink); white-space: nowrap; }
    .link.danger { color: var(--danger); }
    .link:hover:not(:disabled) { text-decoration: underline; }
    .field { display: flex; gap: 8px; align-items: center; width: 100%; }
    .field input { flex: 1; }
    .row[data-wide] .field { max-width: 520px; }
    .radio { width: 18px; height: 18px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--faint); display: grid; place-items: center; flex: none; }
    .sr { position: absolute; width: 1px; height: 1px; opacity: 0; margin: 0; pointer-events: none; }
    label.row.choice { cursor: pointer; }
    label.row.choice:hover:not(:has(input:disabled)) { background: var(--paper-2); }
    label.row.choice:has(input:disabled) { cursor: default; }
    label.row.choice:has(input:disabled) .label, label.row.choice:has(input:disabled) .detail { color: var(--faint); }
    label.row.choice:has(input:checked) .radio { box-shadow: inset 0 0 0 1.5px var(--accent-ink); }
    label.row.choice:has(input:checked) .radio::after { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--accent-ink); }
    label.row.choice:has(input:focus-visible) { outline: 2px solid var(--accent-ink); outline-offset: -2px; border-radius: 12px; }
    a.btn { display: inline-flex; align-items: center; text-decoration: none; color: inherit; }
    kbd { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted); background: var(--paper-2); border: 1px solid var(--line); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
    .apps { display: flex; flex-wrap: wrap; gap: 6px; }
    .apps a { font-size: 12.5px; color: var(--ink); text-decoration: none; border: 1px solid var(--line); border-radius: 999px; padding: 3px 10px; background: var(--paper-2); }
    .apps a:hover { border-color: var(--muted); }
    .apps a[aria-current="page"] { background: var(--accent-soft); }
    .mono { font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }

    /* Usage keeps its own bars and charts (fillUsageDetail, the history). */
    .usage-group { padding: 12px 14px; }
    .usage-group + .usage-group { border-top: 1px solid var(--line); }
    .usage-group h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; letter-spacing: -.01em; }
    .usage-group .subhead { margin: 10px 0 6px; font-size: 11.5px; color: var(--muted); }
    .usage-group .empty { margin: 0; color: var(--faint); font-size: 13px; }
    .usage-group .meter { display: grid; grid-template-columns: 7.4rem minmax(0, 1fr) 2.5rem; column-gap: .5rem; row-gap: 2px; align-items: center; margin: 0 0 8px; }
    .usage-group .meter:last-child { margin-bottom: 0; }
    .usage-group .meter-label { font-size: 12.5px; font-weight: 500; color: var(--muted); }
    .usage-group .meter-bar { display: block; width: auto; height: 8px; border-radius: 999px; background: var(--paper-3); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
    .usage-group .meter-bar i { display: block; height: 100%; width: 0; background: var(--accent-ink); border-radius: inherit; }
    .usage-group .meter[data-tone="yellow"] .meter-bar i { background: #c4a02a; }
    .usage-group .meter[data-tone="orange"] .meter-bar i { background: #c46a28; }
    .usage-group .meter[data-tone="red"] .meter-bar i { background: var(--danger); }
    .usage-group .meter[data-tone="unavailable"] .meter-label, .usage-group .meter[data-tone="unavailable"] .meter-pct { color: var(--faint); }
    .usage-group .meter[data-tone="unavailable"] .meter-bar { background: var(--paper-2); }
    .usage-group .meter[data-tone="unavailable"] .meter-bar i { width: 0 !important; }
    .usage-group .meter[data-kind="share"] .meter-bar { height: 6px; }
    .usage-group .meter[data-kind="share"] .meter-bar i { background: var(--muted); }
    .usage-group .meter-pct { font-size: 12.5px; font-variant-numeric: tabular-nums; font-weight: 500; text-align: right; }
    .usage-group .reset { grid-column: 2 / 4; font-size: 11.5px; color: var(--faint); }
    .usage-history { padding: 14px; }

    /* Connectors: a row per service with its mark, then the accounts under it. */
    .services { list-style: none; margin: 0; padding: 0; }
    .svc + .svc { border-top: 1px solid var(--line); }
    .svc-head { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 10px 14px; min-height: 56px; box-sizing: border-box; }
    .logo { width: 36px; height: 36px; box-sizing: border-box; border-radius: 9px; background: #fff; box-shadow: inset 0 0 0 1px var(--line); display: grid; place-items: center; color: #5a5a5a; }
    .logo img { width: 22px; height: 22px; object-fit: contain; display: block; }
    .logo svg { width: 20px; height: 20px; }
    .svc-text { min-width: 0; display: grid; gap: 1px; }
    .svc-side { display: flex; align-items: center; gap: 8px; }
    .svc-side .btn[aria-expanded="true"] { border-color: var(--ink); }
    .state { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 500; white-space: nowrap; }
    .state svg { width: 16px; height: 16px; flex: none; }
    .state[data-tone="ok"] { color: var(--ok); }
    .state[data-tone="bad"] { color: var(--danger); }
    .plus { width: 32px; height: 32px; padding: 0; display: inline-grid; place-items: center; border-radius: 8px; border: 1px solid var(--line); background: var(--paper-2); color: var(--muted); }
    .plus:hover, .plus[aria-expanded="true"] { color: var(--ink); border-color: var(--ink); }
    .plus svg { width: 16px; height: 16px; }
    .accounts { list-style: none; margin: -4px 0 0; padding: 0 14px 10px 62px; display: grid; gap: 2px; }
    .acct { border-radius: 8px; }
    .acct[data-open="true"] { background: var(--paper-2); }
    .acct-line { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 5px 6px; min-height: 40px; box-sizing: border-box; }
    .acct-line .mark { display: grid; place-items: center; }
    .acct-line .mark svg { width: 14px; height: 14px; }
    .acct-line .mark[data-tone="ok"] { color: var(--ok); }
    .acct-line .mark[data-tone="bad"] { color: var(--danger); }
    .acct-line .mark[data-tone="off"] { color: var(--faint); }
    .acct-who { min-width: 0; display: grid; }
    .acct-name { font-size: 13px; overflow-wrap: anywhere; }
    .acct-sub { font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
    .acct-sub.bad { color: var(--danger); }
    .acct-actions { display: flex; align-items: center; gap: 10px; }
    .acct-panel { padding: 2px 8px 10px 30px; display: grid; gap: 8px; }
    .acct-panel[hidden] { display: none; }
    .acct-panel .line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; }
    .acct-panel label.toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--muted); cursor: pointer; }
    .new-token { display: flex; gap: 8px; padding: 0 6px 8px 30px; }
    .new-token input { flex: 1; }
    .conn-tools { margin: 0; padding: 8px 0 0; border-top: 1px solid var(--line); list-style: none; display: grid; gap: 3px; max-height: 220px; overflow: auto; font-size: 12px; }
    .conn-tools li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: baseline; }
    .conn-tools li[data-allowed="false"] { opacity: .55; }
    .conn-tools code { font: 11.5px ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink); overflow-wrap: anywhere; }
    .conn-tools .rw { color: var(--faint); font-size: 11.5px; }
    .svc-said { margin: -4px 0 0; padding: 0 14px 10px 62px; font-size: 12.5px; color: var(--muted); }
    .svc-said.error { color: var(--danger); }
    .svc-said[hidden] { display: none; }
    .svc-said a { color: var(--accent-ink); }
    .add-form { display: grid; gap: 10px; font-size: 13px; padding: 2px 14px 14px 62px; }
    .add-form[hidden] { display: none; }
    .add-form .f { display: grid; gap: 4px; font-size: 12.5px; color: var(--muted); }
    .add-form .help { margin: 0; font-size: 12.5px; color: var(--muted); text-wrap: pretty; }
    .add-form .help a { color: var(--accent-ink); }
    .add-form textarea { font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink); background: var(--paper-2); border: 1px solid var(--line);
      border-radius: 8px; padding: 6px 8px; width: 100%; box-sizing: border-box; height: 8.5em; resize: vertical; }
    .add-form .checks { display: flex; flex-wrap: wrap; gap: 4px 16px; }
    .add-form .checks label, .add-form label.toggle { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
    .add-form .client { display: grid; gap: 10px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; }
    .add-form .client[hidden] { display: none; }
    .add-form .row-actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; }
    .add-form .said { flex: 1; font-size: 12.5px; color: var(--muted); }
    .add-form .said.error { color: var(--danger); }
    .add-form input[type="text"], .add-form input[type="password"], .add-form input[type="url"] { width: 100%; }

    .side-head .close { display: none; }

    /* A phone, or a window too narrow for two columns: the sections are a
       list, a section opens over it, and Back returns. One size throughout. */
    @media (max-width: 720px) {
      .sheet { inset: var(--vv-top, 0px) 0 auto 0; margin: 0; width: 100vw; height: var(--vv-h, 100dvh); border: 0; border-radius: 0;
        grid-template-columns: minmax(0, 1fr); }
      .side, .main { grid-area: 1 / 1; }
      .sheet[data-view="list"] .main { visibility: hidden; }
      .sheet[data-view="section"] .side { visibility: hidden; }
      .side { border-right: 0; background: var(--card); }
      .side-head { padding: 14px 16px 10px; grid-template-columns: 1fr auto; align-items: center; }
      .side-head .search { grid-column: 1 / -1; }
      .side-head .close { display: grid; }
      .nav button { height: 44px; font-size: 15px; color: var(--ink); }
      .nav button[aria-selected="true"] { background: none; box-shadow: none; font-weight: 400; }
      .nav .chev { display: block; }
      .bar { padding: 0 8px; height: 52px; }
      .back { display: grid; }
      .content { padding: 0 16px calc(28px + env(safe-area-inset-bottom, 0px)); }
      .row { padding: 10px 12px; }
      .row:not([data-wide]):has(.seg), .row:not([data-wide]):has(.field) { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
      .row:not([data-wide]):has(.seg) .row-control, .row:not([data-wide]):has(.field) .row-control { justify-content: flex-start; }
      .accounts, .add-form, .svc-said { padding-left: 14px; }
      .usage-group .meter { grid-template-columns: 6rem minmax(0, 1fr) 2.5rem; }
    }
    @media (pointer: coarse) {
      select, input[type="text"], input[type="password"], input[type="url"], .search input { font-size: 16px; height: 44px; }
      .btn { height: 44px; }
      .seg button { height: 38px; }
      .plus { width: 44px; height: 44px; }
      .back, .close { width: 44px; height: 44px; }
    }
    @media (prefers-reduced-motion: reduce) { .switch span, .switch span::after, .tick { transition: none; } .row[data-flash] { animation: none; } }
  `;
  // How agents show up on the page, in this browser. Until v4 these were
  // switches in the launcher's tray; a switch is a setting, and the tray keeps
  // to things to do. Each layer reads its own key (agent-nudge.js,
  // agent-callout.js, agent-glints.js, agent-work.js, change-rules.js) and hears
  // `marble-agent-prefs` from this tab, `storage` from another.
  const PAGE_PREFS = [
    { key: 'marble-ask-offers', byDefault: true, label: 'Offer a next step after I edit', detail: 'A quiet chip by what you changed, when there is an obvious next step.' },
    { key: 'marble-ask-rest', byDefault: false, label: 'Offer to ask when I rest the pointer', detail: 'Rest on a part of the page and its ask bubble appears.' },
    { key: 'marble-agent-dots', byDefault: false, label: 'Show agent dots', detail: 'A dot where an agent is working, and on the parts agents changed.' },
    // Off unless asked for: dragging one part to change every part like it is
    // a power tool, not something every page offers (change-rules.js).
    { key: 'marble-reshape', byDefault: false, label: 'Reshape by hand', detail: 'Reshape in the chat button’s menu: drag a part’s corner or edge and every part like it follows.' },
    // A part copied in this drive goes back in as it was; on, it is checked
    // like a part from anyone else (runtime/parts.js keeps the tools' key).
    { key: 'marble-check-own-parts', byDefault: false, label: 'Check parts I copy myself', detail: 'A part you copied in this drive pastes as it was. On, its scripts and agent buttons wait for you to allow them, like a part from anyone else.' },
  ];
  const prefOn = (pref) => {
    try {
      const value = localStorage.getItem(pref.key);
      return value === null ? pref.byDefault : value === '1';
    } catch { return pref.byDefault; }
  };
  const CHAT_KEYS = [
    ['⌘J', 'Ask about the selection, or what the pointer is on'],
    ['⌘⇧J', 'Show or hide the chat'],
    ['⌘⇧O', 'New chat'],
    ['⌘⇧D', 'Describe a change by drawing on the page'],
  ];
  // Build mode (runtime/build-mode.js), for this browser.
  const buildModeOn = () => { try { return localStorage.getItem('marble-build') !== 'off'; } catch { return true; } };
  const BUILTIN_CHOICES = [
    ['hidden', 'Hidden', 'Out of sight in the tree. Search still finds them.'],
    ['sidebar', 'In the tree', 'In a Built-in section of their own in the tree.'],
    ['listing', 'With my files', 'Listed in the tree like any document.'],
  ];

  // The sections, in the order the sidebar has them. `lede` is the one line
  // under a section's name: what is in it, never a restatement of the name.
  const SETTINGS_SECTIONS = [
    { id: 'general', group: 'Drive', label: 'General', icon: 'general', lede: 'Where the drive’s own pages show, and how you change an app.' },
    { id: 'security', group: 'Drive', label: 'Sign-in', icon: 'lock', lede: 'How you open this drive away from this computer.', optional: true },
    { id: 'agents', group: 'Agents', label: 'Agents', icon: 'agents', lede: 'Which agent a new chat uses, its model, and what it signs in with.' },
    { id: 'connectors', group: 'Agents', label: 'Connectors', icon: 'plug', lede: 'Accounts on other services that agents can use. Each account is its own set of tools, so two of one service never mix.', optional: true },
    { id: 'projects', group: 'Agents', label: 'Projects', icon: 'folder', lede: 'Folders outside the drive where a chat can work, such as a code repository.' },
    { id: 'accounts', group: 'Agents', label: 'Claude accounts', icon: 'person', lede: 'Each chat runs on the account picked in its setup. Auto uses the account of the folder the page is in, and Personal everywhere else.', optional: true },
    { id: 'usage', group: 'Agents', label: 'Usage', icon: 'usage', lede: 'How much of each plan the agents have used, and when it resets.' },
    { id: 'chat', group: 'Chat', label: 'Chat', icon: 'chat', lede: 'How agents show up on the page, in this browser.' },
    { id: 'voice', group: 'Chat', label: 'Voice', icon: 'mic', lede: 'Talking to chats, and hearing their replies.', optional: true },
  ];
  // The tabs of the sheet this replaced, as callers still name them.
  const SECTION_ALIASES = { settings: 'agents', keys: 'agents', models: 'agents' };
  const SECTION_KEY = 'marble-settings:section';
  const SHOWN_KEY = 'marble-settings:shown';

  // Every setting, for the search: [section, row key, what it is called, other words for it].
  const SETTINGS_INDEX = [
    ['general', 'builtin', 'Where built-in apps show', 'drive agents projects chat board hidden tree sidebar files system pages'],
    ['general', 'build-mode', 'Build mode', 'describe mark build edit typing'],
    ['security', 'passkeys', 'Passkeys', 'face id touch id passphrase password sign in lock security'],
    ['agents', 'default', 'New chats use', 'default agent provider claude codex cursor'],
    ['agents', 'model-claude', 'Claude model', 'opus sonnet haiku fable model'],
    ['agents', 'effort-claude', 'Effort', 'thinking reasoning low medium high max'],
    ['agents', 'mode-claude', 'Permission mode', 'auto accept edits plan bypass permissions'],
    ['agents', 'claude-auth', 'Claude signs in with', 'login api key starter credit plan connect disconnect subscription'],
    ['agents', 'key-anthropic', 'Claude API key', 'anthropic key'],
    ['agents', 'key-openai', 'OpenAI API key', 'codex chatgpt openai key'],
    ['agents', 'key-cursor', 'Cursor API key', 'cursor key'],
    ['connectors', 'connectors', 'Connectors', 'mcp integrations accounts services'],
    ...[['google', 'Google', 'gmail calendar drive'], ['slack', 'Slack', 'workspace'], ['notion', 'Notion', ''], ['github', 'GitHub', 'repositories'],
      ['linear', 'Linear', ''], ['atlassian', 'Jira and Confluence', 'atlassian'], ['asana', 'Asana', ''], ['granola', 'Granola', 'meetings'],
      ['airtable', 'Airtable', ''], ['todoist', 'Todoist', 'tasks'], ['spotify', 'Spotify', 'music playlists playback'], ['custom', 'Another MCP server', 'mcp custom']]
      .map(([id, name, more]) => ['connectors', `svc-${id}`, name, `${more} connector`]),
    ['projects', 'projects', 'Projects', 'repository repo folder path code workspace'],
    ['accounts', 'accounts', 'Claude accounts', 'login personal acme folder plan'],
    ['usage', 'limits', 'Usage limits', 'usage weekly short-term reset quota plan'],
    ['usage', 'history', 'Usage history', 'heatmap tokens messages activity'],
    ...PAGE_PREFS.map((pref) => ['chat', pref.key, pref.label, pref.detail]),
    ['chat', 'keys', 'Keyboard shortcuts', 'keys shortcut hotkey ⌘J'],
    ['voice', 'voice-on', 'Talk to chats', 'microphone speak dictate voice'],
    ['voice', 'voice-send', 'Send when I stop', 'microphone send'],
    ['voice', 'voice-read', 'Read replies aloud', 'speak spoken audio'],
    ['voice', 'voice-running', 'While a chat is working', 'steer queue'],
    ['voice', 'voice-voice', 'Voice', 'marin cedar sample sound'],
  ];

  // The few drawn marks the window uses, in currentColor.
  const SETTINGS_ICONS = {
    general: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/></svg>',
    lock: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="10" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
    agents: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.25l1.3 3.45 3.45 1.3-3.45 1.3L8 11.75 6.7 8.3 3.25 7l3.45-1.3z"/><path d="M12.25 10.75l.45 1.05 1.05.45-1.05.45-.45 1.05-.45-1.05-1.05-.45 1.05-.45z"/></svg>',
    plug: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v3M10 2v3"/><path d="M4 5h8v2.5a4 4 0 0 1-8 0z"/><path d="M8 11.5V14"/></svg>',
    folder: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5a1 1 0 0 1 1-1h3l1.5 1.5h4.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/></svg>',
    person: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.3 2.7-3.5 5-3.5s4.2 1.2 5 3.5"/></svg>',
    usage: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3 13.5V9M6.5 13.5V5M10 13.5V7.5M13.5 13.5V3"/></svg>',
    chat: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h7A1.5 1.5 0 0 1 13 4.5v5a1.5 1.5 0 0 1-1.5 1.5H7.5L4.75 13.25V11h-.25A1.5 1.5 0 0 1 3 9.5z"/></svg>',
    mic: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><rect x="6" y="2.25" width="4" height="7.5" rx="2"/><path d="M3.75 8a4.25 4.25 0 0 0 8.5 0M8 12.25v1.5"/></svg>',
    search: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25L13.5 13.5"/></svg>',
    close: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>',
    back: '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4L6 9l5 5"/></svg>',
    chevron: '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3.5L9 7l-3.5 3.5"/></svg>',
    tick: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6.25l2.25 2.25L9.5 3.5"/></svg>',
  };

  // Settings › Connectors' few drawn marks, in currentColor.
  const CONNECTOR_ICONS = {
    check: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.9 8.3l2.1 2.1 4.2-4.5" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alert: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M8 4.6v4.1" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="11.2" r="1" fill="#fff"/></svg>',
    off: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    plug: '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 2.5v4M12.5 2.5v4"/><path d="M5 6.5h10v3a5 5 0 0 1-10 0z"/><path d="M10 14.5v3"/></svg>',
  };
  // What a + connects, in the service's own word for an account.
  const CONNECT_ANOTHER = {
    google: 'Google account', slack: 'Slack workspace', notion: 'Notion workspace', github: 'GitHub account',
    linear: 'Linear workspace', atlassian: 'Atlassian site', asana: 'Asana account', granola: 'Granola account',
    airtable: 'Airtable account', todoist: 'Todoist account', spotify: 'Spotify account', custom: 'MCP server',
  };

  const sentence = (text) => {
    const said = String(text ?? '').trim();
    return said ? said[0].toUpperCase() + said.slice(1) : said;
  };

  const svgNode = (markup) => {
    const span = document.createElement('span');
    span.innerHTML = markup;
    return span.firstElementChild;
  };

  class MarbleAgentSettings extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${TOKENS}${SETTINGS_CSS}</style>
        <dialog class="sheet" aria-labelledby="settings-title" data-view="list" tabindex="-1">
          <aside class="side">
            <div class="side-head">
              <h2 id="settings-title">Settings</h2>
              <button type="button" class="close" aria-label="Close settings" title="Close (Esc)">${SETTINGS_ICONS.close}</button>
              <label class="search">${SETTINGS_ICONS.search}<input type="search" placeholder="Search settings" aria-label="Search settings" autocomplete="off" spellcheck="false"></label>
            </div>
            <nav class="nav" role="tablist" aria-orientation="vertical" aria-label="Settings sections"></nav>
          </aside>
          <section class="main" role="tabpanel" aria-labelledby="settings-section-title">
            <div class="bar">
              <button type="button" class="back" aria-label="All settings">${SETTINGS_ICONS.back}</button>
              <h3 id="settings-section-title"></h3>
              <button type="button" class="close" aria-label="Close settings" title="Close (Esc)">${SETTINGS_ICONS.close}</button>
            </div>
            <div class="content"></div>
          </section>
        </dialog>`;
      this.sheet = root.querySelector('.sheet');
      this.nav = root.querySelector('.nav');
      this.content = root.querySelector('.content');
      this.bar = root.querySelector('.bar');
      this.sectionTitle = root.querySelector('#settings-section-title');
      this.searchField = root.querySelector('.search input');
      this.section = null;
      this.data = {};
      this.openAccounts = new Set();
      this.drawNav();
    }

    get api() {
      return window.marble?.agent;
    }

    connectedCallback() {
      this.unwatchTheme = watchPageTheme(this);
      this.setAttribute('data-open', this.getAttribute('data-open') || 'false');
      this.onOpen = (event) => this.open(event?.detail?.tab);
      addEventListener('marble:agent-settings', this.onOpen);
      const root = this.shadowRoot;
      // A press on the dim around the window lands on the dialog itself.
      this.sheet.addEventListener('click', (event) => { if (event.target === this.sheet) this.close(); });
      // Escape is decided below (a field's own Escape first), not by the dialog.
      this.sheet.addEventListener('cancel', (event) => event.preventDefault());
      this.sheet.addEventListener('close', () => this.setAttribute('data-open', 'false'));
      for (const button of root.querySelectorAll('.close')) button.addEventListener('click', () => this.close());
      root.querySelector('.back').addEventListener('click', () => this.showList());
      this.nav.addEventListener('click', (event) => {
        const item = event.target.closest('button[data-tab]');
        if (item) this.go(item.dataset.tab, { key: item.dataset.key || null });
      });
      this.nav.addEventListener('keydown', (event) => this.navKey(event));
      this.searchField.addEventListener('input', () => this.drawNav());
      this.searchField.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.nav.querySelector('button[data-tab]')?.click();
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          this.nav.querySelector('button[data-tab]')?.focus();
        } else if (event.key === 'Escape' && this.searchField.value) {
          event.preventDefault();
          event.stopPropagation();
          this.searchField.value = '';
          this.drawNav();
        }
      });
      // A redraw held back while someone typed happens once they leave the field.
      this.content.addEventListener('focusout', () => {
        setTimeout(() => { if (this.stale && !this.busy()) this.render(); }, 0);
      });
      // The bar takes a hairline once the section has scrolled under it.
      this.content.addEventListener('scroll', () => {
        this.bar.dataset.edge = String(this.content.scrollTop > 2);
      }, { passive: true });
      this.onKey = (event) => {
        if (this.getAttribute('data-open') !== 'true') return;
        if (event.key !== 'Escape') return;
        const target = event.composedPath()[0];
        // A field's own Escape comes first: search clears, a rename is let go.
        if (target === this.searchField && this.searchField.value) return;
        if (target?.classList?.contains('rename')) return;
        event.preventDefault();
        event.stopPropagation();
        this.close();
      };
      addEventListener('keydown', this.onKey, true);
      // A sign-in finishes in the tab it opened (server/connections), which says so here.
      try {
        this.connectionsChannel = new BroadcastChannel('marble-connections');
        this.connectionsChannel.onmessage = () => {
          if (this.getAttribute('data-open') === 'true') this.loadConnections({ keepForm: false });
        };
      } catch { /* no BroadcastChannel: reopening shows it */ }
    }

    disconnectedCallback() {
      this.unwatchTheme?.();
      this.unwatchTheme = null;
      removeEventListener('marble:agent-settings', this.onOpen);
      removeEventListener('keydown', this.onKey, true);
      this.connectionsChannel?.close();
      this.connectionsChannel = null;
    }

    // ---------------------------------------------------------- the window

    open(tab) {
      const wanted = SECTION_ALIASES[tab] ?? tab;
      let remembered = null;
      try { remembered = localStorage.getItem(SECTION_KEY); } catch { /* private mode */ }
      // Voice is here when this page can hear; that is known at once.
      this.presence = { ...(this.presence ?? {}), voice: Boolean(this.api?.voice) };
      // A section asked for by name opens, and steps aside only if this
      // drive turns out not to have it (setShown).
      const named = SETTINGS_SECTIONS.find((s) => s.id === wanted);
      if (named?.optional && this.presence[named.id] === undefined) this.presence[named.id] = true;
      const first = this.known(wanted) ? wanted : this.known(remembered) ? remembered : 'agents';
      this.searchField.value = '';
      // What was read last time is drawn at once; load() brings it up to date.
      this.section = null;
      this.setAttribute('data-open', 'true');
      if (!this.sheet.open) {
        try { this.sheet.showModal(); } catch { this.sheet.setAttribute('open', ''); }
      }
      this.drawNav();
      this.go(first, { focus: false });
      // On a phone a plain open shows the list; a named section opens itself.
      if (!wanted && this.narrow()) this.showList();
      this.load();
      // Focus on the section in the sidebar, so the arrows move through
      // them; on a phone on the window itself, so no keyboard rises.
      if (this.narrow()) this.sheet.focus({ preventScroll: true });
      else this.nav.querySelector('button[aria-selected="true"]')?.focus({ preventScroll: true });
    }

    close() {
      this.setAttribute('data-open', 'false');
      if (this.sheet.open) this.sheet.close();
      hideTip();
    }

    narrow() {
      return matchMedia('(max-width: 720px)').matches;
    }

    known(id) {
      return SETTINGS_SECTIONS.some((s) => s.id === id) && this.shown(id);
    }

    /** Whether a section has anything here: some only exist on some drives.
     *  Until this visit has asked, the last answer stands, so the sidebar
     *  does not grow under the pointer a moment after it opens. */
    shown(id) {
      const section = SETTINGS_SECTIONS.find((s) => s.id === id);
      if (!section?.optional) return true;
      if (this.presence?.[id] !== undefined) return this.presence[id];
      try { return Boolean(JSON.parse(localStorage.getItem(SHOWN_KEY) || '{}')[id]); } catch { return false; }
    }

    setShown(id, on) {
      this.presence = { ...(this.presence ?? {}), [id]: Boolean(on) };
      try {
        const kept = JSON.parse(localStorage.getItem(SHOWN_KEY) || '{}');
        kept[id] = Boolean(on);
        localStorage.setItem(SHOWN_KEY, JSON.stringify(kept));
      } catch { /* private mode: asked each visit */ }
      this.drawNav();
      if (!on && this.section === id) this.go('agents', { focus: false });
    }

    drawNav() {
      const query = this.searchField.value.trim().toLowerCase();
      if (query) {
        const words = query.split(/\s+/);
        const hits = SETTINGS_INDEX.filter(([section, , label, more]) => {
          if (!this.shown(section)) return false;
          const text = `${label} ${more} ${SETTINGS_SECTIONS.find((s) => s.id === section)?.label ?? ''}`.toLowerCase();
          return words.every((word) => text.includes(word));
        });
        const list = h('div', 'found');
        for (const [section, key, label] of hits) {
          const item = h('button');
          item.type = 'button';
          item.setAttribute('role', 'tab');
          item.dataset.tab = section;
          item.dataset.key = key;
          const where = SETTINGS_SECTIONS.find((s) => s.id === section).label;
          item.append(h('span', '', label));
          if (where !== label) item.append(h('span', 'in', where));
          list.append(item);
        }
        if (!hits.length) list.append(h('p', 'none', 'No setting by that name.'));
        this.nav.replaceChildren(list);
        return;
      }
      const parts = [];
      let group = null;
      for (const section of SETTINGS_SECTIONS) {
        if (section.group !== group) {
          group = section.group;
          parts.push(h('div', 'nav-group', group));
        }
        const item = h('button');
        item.type = 'button';
        item.setAttribute('role', 'tab');
        item.dataset.tab = section.id;
        item.id = `settings-tab-${section.id}`;
        item.setAttribute('aria-selected', String(section.id === this.section));
        item.tabIndex = section.id === this.section ? 0 : -1;
        item.hidden = !this.shown(section.id);
        item.append(svgNode(SETTINGS_ICONS[section.icon]), h('span', '', section.label), svgNode(SETTINGS_ICONS.chevron));
        item.lastElementChild.classList.add('chev');
        parts.push(item);
      }
      this.nav.replaceChildren(...parts);
    }

    navKey(event) {
      const items = [...this.nav.querySelectorAll('button[data-tab]:not([hidden])')];
      const at = items.indexOf(this.shadowRoot.activeElement);
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        event.preventDefault();
        if (at === 0 && step < 0 && this.searchField) return this.searchField.focus();
        const next = items[Math.max(0, Math.min(items.length - 1, at + step))];
        next?.focus();
        if (next && !this.searchField.value && !this.narrow()) this.go(next.dataset.tab, { focus: false });
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
      }
    }

    showList() {
      this.sheet.dataset.view = 'list';
    }

    /** Show one section; with `key`, bring that setting into view and mark it. */
    go(id, { key = null, focus = true } = {}) {
      const section = SETTINGS_SECTIONS.find((s) => s.id === id);
      if (!section) return;
      const changed = this.section !== id;
      this.section = id;
      try { localStorage.setItem(SECTION_KEY, id); } catch { /* private mode */ }
      for (const item of this.nav.querySelectorAll('button[data-tab]')) {
        const on = item.dataset.tab === id && !item.dataset.key;
        item.setAttribute('aria-selected', String(on));
        if (!item.dataset.key) item.tabIndex = on ? 0 : -1;
      }
      this.sheet.dataset.view = 'section';
      this.sheet.dataset.tab = id;
      this.sectionTitle.textContent = section.label;
      this.shadowRoot.querySelector('.main').setAttribute('aria-labelledby', 'settings-section-title');
      if (changed || key) {
        this.render({ keepScroll: false });
        this.content.scrollTop = 0;
        this.bar.dataset.edge = 'false';
      }
      if (key) {
        requestAnimationFrame(() => {
          const row = this.content.querySelector(`[data-key="${CSS.escape(key)}"]`);
          if (!row) return;
          row.scrollIntoView({ block: 'center' });
          row.removeAttribute('data-flash');
          void row.offsetWidth;
          row.setAttribute('data-flash', '');
        });
      }
      if (focus && this.narrow()) this.shadowRoot.querySelector('.back').focus({ preventScroll: true });
    }

    /** Draw the open section from what has loaded, keeping where it was scrolled. */
    render({ keepScroll = true } = {}) {
      const top = this.content.scrollTop;
      const section = SETTINGS_SECTIONS.find((s) => s.id === this.section);
      if (!section) return;
      this.stale = false;
      // The control that had focus has it again in the new drawing.
      const active = this.shadowRoot.activeElement;
      const had = active && this.content.contains(active)
        ? { key: active.closest('[data-key]')?.dataset.key ?? null, name: active.name || null, value: active.dataset?.value ?? active.value ?? null, text: active.textContent }
        : null;
      const parts = [h('p', 'lede', section.lede)];
      const draw = {
        general: () => this.drawGeneral(),
        security: () => this.drawSecurity(),
        agents: () => this.drawAgents(),
        connectors: () => this.drawConnectors(),
        projects: () => this.drawProjects(),
        accounts: () => this.drawAccounts(),
        usage: () => this.drawUsage(),
        chat: () => this.drawChat(),
        voice: () => this.drawVoice(),
      }[section.id];
      parts.push(...draw());
      this.content.replaceChildren(...parts);
      if (keepScroll) this.content.scrollTop = top;
      if (had) {
        const scope = had.key ? [...this.content.querySelectorAll(`[data-key="${CSS.escape(had.key)}"]`)] : [this.content];
        const found = scope.flatMap((el) => [...el.querySelectorAll('button, input, select, a')])
          .find((el) => (had.name && el.name === had.name && (el.type !== 'radio' || el.value === had.value))
            || (el.dataset?.value && el.dataset.value === had.value)
            || (!had.name && el.textContent === had.text));
        found?.focus({ preventScroll: true });
      }
    }

    /** Redraw only if that section is the one showing, and not while
     *  someone is typing in it or has a menu open: what arrived is kept for
     *  the next draw, and nothing is pulled out from under them. */
    redraw(id) {
      if (this.section !== id || this.getAttribute('data-open') !== 'true') return;
      if (this.busy()) {
        this.stale = true;
        return;
      }
      this.render();
    }

    busy() {
      const active = this.shadowRoot.activeElement;
      if (active && this.content.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)
        && !['checkbox', 'radio'].includes(active.type)) return true;
      return [...this.content.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([readonly]), textarea:not([readonly])')]
        .some((field) => field.value.trim());
    }

    /** Everything the sections read, each as its own request, so a slow one
     *  (claude auth status, the usage scan) holds up nothing else. */
    load() {
      const token = (this.loadToken = (this.loadToken ?? 0) + 1);
      const fresh = () => token === this.loadToken;
      const api = this.api;
      if (!api) return;
      const take = (key, sections, promise) => promise
        .then((value) => {
          if (!fresh()) return;
          this.data[key] = value;
          for (const id of sections) this.redraw(id);
        })
        .catch((err) => {
          if (!fresh()) return;
          this.data[key] = { error: err?.message || 'Could not be read' };
          for (const id of sections) this.redraw(id);
        });
      take('providers', ['agents'], api.providers());
      take('settings', ['agents', 'voice'], api.settings());
      take('projects', ['projects'], api.projects ? api.projects() : Promise.resolve([]));
      take('usage', ['usage'], api.usage());
      take('history', ['usage'], api.usageHistory ? api.usageHistory(26) : Promise.resolve(null));
      if (api.voice) take('voice', ['voice', 'usage'], api.voice().then((v) => v ?? { error: 'none' }));
      api.accounts?.().then((answer) => {
        if (!fresh()) return;
        this.data.accounts = answer?.accounts ?? [];
        this.setShown('accounts', this.data.accounts.length > 1);
        this.redraw('accounts');
      }).catch(() => fresh() && this.setShown('accounts', false));
      api.connections?.().then((view) => {
        if (!fresh()) return;
        this.data.connections = view;
        this.setShown('connectors', Boolean(view));
        this.redraw('connectors');
      }).catch(() => fresh() && this.setShown('connectors', false));
      // Passkeys are the owner's, on a drive with a passphrase: anyone else
      // gets no answer and an open host says it is open (server/passkeys.js).
      fetch('/gate/passkeys/list', { headers: { Accept: 'application/json' }, cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((view) => {
          if (!fresh()) return;
          this.data.passkeys = view;
          this.setShown('security', Boolean(view && view.open !== true));
          this.redraw('security');
        })
        .catch(() => fresh() && this.setShown('security', false));
    }

    // ---------------------------------------------------------- parts

    /** A titled card of rows, with an optional line under it. */
    group(title, rows, foot = null) {
      const group = h('section', 'group');
      if (title) group.append(h('h4', '', title));
      const card = h('div', 'card');
      card.append(...rows.filter(Boolean));
      group.append(card);
      if (foot) group.append(typeof foot === 'string' ? h('p', 'foot', foot) : foot);
      return group;
    }

    /** One setting: what it is called, one line on what it does, and its control. */
    row({ key = null, label, detail = null, control = null, wide = false, tag = 'div' }) {
      const row = h(tag, 'row');
      if (key) row.dataset.key = key;
      if (wide) row.dataset.wide = '';
      const text = h('div', 'row-text');
      text.append(typeof label === 'string' ? h('span', 'label', label) : label);
      if (detail) text.append(typeof detail === 'string' ? h('span', 'detail', detail) : detail);
      row.append(text);
      if (control) {
        const box = h('div', 'row-control');
        box.append(...[control].flat().filter(Boolean));
        row.append(box);
      }
      return row;
    }

    skeleton(count = 3) {
      return Array.from({ length: count }, () => {
        const row = h('div', 'row skeleton');
        row.setAttribute('aria-hidden', 'true');
        const text = h('div', 'row-text');
        text.append(h('span', 'label'), h('span', 'detail'));
        row.append(text);
        return row;
      });
    }

    switchControl(checked, onChange, { name = null, label = '', disabled = false } = {}) {
      const wrap = h('label', 'switch');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('role', 'switch');
      if (name) box.name = name;
      box.checked = checked;
      box.disabled = disabled;
      if (label) box.setAttribute('aria-label', label);
      box.addEventListener('change', () => onChange(box.checked, box));
      wrap.append(box, h('span'));
      return wrap;
    }

    segmented(options, value, onChange, { label = '', name = null } = {}) {
      const group = h('div', 'seg');
      group.setAttribute('role', 'radiogroup');
      if (label) group.setAttribute('aria-label', label);
      const buttons = options.map(([id, text]) => {
        const button = h('button', '', text);
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.dataset.value = id;
        if (name) button.name = name;
        button.setAttribute('aria-checked', String(id === value));
        button.tabIndex = id === value ? 0 : -1;
        return button;
      });
      const pick = (button) => {
        if (button.getAttribute('aria-checked') === 'true') return;
        for (const other of buttons) {
          const on = other === button;
          other.setAttribute('aria-checked', String(on));
          other.tabIndex = on ? 0 : -1;
        }
        onChange(button.dataset.value, button);
      };
      for (const button of buttons) button.addEventListener('click', () => pick(button));
      group.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const at = buttons.findIndex((b) => b.getAttribute('aria-checked') === 'true');
        const next = buttons[(at + step + buttons.length) % buttons.length];
        next.focus();
        pick(next);
      });
      group.append(...buttons);
      return group;
    }

    selectControl(items, value, onChange, { label = '', name = null, empty = 'Default' } = {}) {
      const select = document.createElement('select');
      if (name) select.name = name;
      if (label) select.setAttribute('aria-label', label);
      fillSelect(select, items, { empty, value });
      select.addEventListener('change', () => onChange(select.value, select));
      return select;
    }

    button(text, onClick, className = 'btn') {
      const button = h('button', className, text);
      button.type = 'button';
      button.addEventListener('click', () => onClick(button));
      return button;
    }

    /** "Saved", over the row that changed, for a moment. */
    saved(row) {
      if (!row) return;
      // Beside the control that changed; over the row's corner where it has none.
      const home = (!row.hasAttribute('data-wide') && row.querySelector(':scope > .row-control')) || row;
      let tick = home.querySelector(':scope > .tick');
      if (!tick) {
        tick = h('span', 'tick');
        tick.setAttribute('role', 'status');
        tick.append(svgNode(SETTINGS_ICONS.tick), 'Saved');
        home.append(tick);
      }
      row.querySelector(':scope .detail.error')?.remove();
      tick.setAttribute('data-on', '');
      clearTimeout(tick.timer);
      tick.timer = setTimeout(() => tick.removeAttribute('data-on'), 1400);
    }

    /** What went wrong, in the row it went wrong in. */
    failed(row, message) {
      if (!row) return this.say(message, true);
      const text = row.querySelector('.row-text') ?? row;
      let line = text.querySelector('.detail.error');
      if (!line) {
        line = h('span', 'detail error');
        line.setAttribute('role', 'alert');
        text.append(line);
      }
      line.textContent = message;
    }

    /** A message that belongs to no one row: the first row of the section. */
    say(message, error = false) {
      const row = this.content.querySelector('.row');
      if (error) this.failed(row, message);
    }

    /** Tell the pages that read the agent settings (the drawer, the Agents page). */
    told() {
      dispatchEvent(new CustomEvent('marble:agent-settings-saved'));
    }

    async saveSettings(patch, row) {
      try {
        const next = await this.api.saveSettings(patch);
        if (next) this.data.settings = next;
        this.told();
        this.saved(row);
        return next;
      } catch (err) {
        this.failed(row, err.message);
        throw err;
      }
    }

    /** A pasted key: Save keeps it, Clear forgets it. Never shows what is kept. */
    keyRow(name, label, set, { key = `key-${name}`, field: fieldName = `key-${name}`, detail = null, check = null } = {}) {
      const input = document.createElement('input');
      input.type = 'password';
      input.name = fieldName;
      input.autocomplete = 'off';
      input.autocapitalize = 'off';
      input.setAttribute('autocorrect', 'off');
      input.spellcheck = false;
      input.placeholder = set ? 'Set — paste to replace' : 'Paste a key';
      input.setAttribute('aria-label', label);
      const save = this.button('Save', async () => {
        const value = input.value.trim();
        if (!value) return input.focus();
        save.disabled = true;
        try {
          if (check) await check(value);
          else await this.api.saveSettings({ keys: { [name]: value } });
          this.data.settings = await this.api.settings();
          this.told();
          this.render();
          this.saved(this.content.querySelector(`[data-key="${key}"]`));
        } catch (err) {
          save.disabled = false;
          this.failed(row, err.message);
        }
      });
      save.disabled = true;
      input.addEventListener('input', () => { save.disabled = !input.value.trim(); });
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          save.click();
        }
      });
      const clear = this.button('Clear', async () => {
        clear.disabled = true;
        try {
          await this.api.saveSettings({ keys: { [name]: '' } });
          this.data.settings = await this.api.settings();
          this.told();
          this.render();
          this.saved(this.content.querySelector(`[data-key="${key}"]`));
        } catch (err) {
          clear.disabled = false;
          this.failed(row, err.message);
        }
      }, 'link danger');
      clear.hidden = !set;
      const field = h('div', 'field key');
      field.append(input, save, clear);
      const row = this.row({ key, label, detail: detail ?? (set ? 'A key is saved.' : 'No key saved.'), control: field, wide: true });
      return row;
    }

    // ---------------------------------------------------------- General

    drawGeneral() {
      const shell = window.marbleDriveSettings ?? null;
      const groups = [];
      if (shell) {
        const now = shell.builtin();
        const said = h('span', 'detail', BUILTIN_CHOICES.find(([id]) => id === now)?.[2] ?? '');
        const choose = this.segmented(BUILTIN_CHOICES.map(([id, name]) => [id, name]), now, async (next) => {
          said.textContent = BUILTIN_CHOICES.find(([id]) => id === next)?.[2] ?? '';
          try {
            await shell.chooseBuiltin(next);
            this.saved(where);
          } catch (err) {
            this.failed(where, err?.message || 'That did not change.');
          }
        }, { label: 'Where built-in apps show' });
        if (!shell.canChooseBuiltin()) for (const b of choose.querySelectorAll('button')) b.disabled = true;
        const where = this.row({ key: 'builtin', label: 'Where they show', detail: said, control: choose });
        const apps = h('div', 'apps');
        // The tree may not be read yet: the links follow once it is.
        if (!shell.apps().length && shell.ready && !this.waitedForTree) {
          this.waitedForTree = true;
          shell.ready().then(() => this.redraw('general')).catch(() => {});
        }
        for (const app of shell.apps()) {
          const a = h('a', '', app.name);
          a.href = app.href;
          if (app.current) a.setAttribute('aria-current', 'page');
          apps.append(a);
        }
        groups.push(this.group('Built-in apps', [
          where,
          apps.childElementCount ? this.row({ label: 'Open one', control: apps, wide: true }) : null,
        ], 'The pages this drive runs on. They are yours to open and change either way.'));
      }
      const was = buildModeOn();
      const words = (on) => (on
        ? 'Turn it on in an app to mark it up and press Build. Out of it, you type only where the app is made for writing.'
        : 'Describe is a mode you turn on, the chat makes the change, and all text stays editable.');
      const detail = h('span', 'detail', words(was));
      const reload = this.button('Reload page', () => location.reload());
      reload.hidden = true;
      const build = this.row({
        key: 'build-mode',
        label: 'Build mode',
        detail,
        control: [reload, this.switchControl(was, (on) => {
          try {
            if (on) localStorage.removeItem('marble-build');
            else localStorage.setItem('marble-build', 'off');
          } catch { /* private mode: nothing to keep it in */ }
          detail.textContent = `${words(on)} Reload the page to use it.`;
          // The tools are set up as a page opens: the next one opens with it.
          reload.hidden = on === was;
          if (on === was) detail.textContent = words(on);
          this.saved(build);
        }, { label: 'Build mode' })],
      });
      groups.push(this.group('Changing apps', [build], 'In this browser.'));
      return groups;
    }

    // ---------------------------------------------------------- Sign-in

    drawSecurity() {
      const view = this.data.passkeys;
      if (view === undefined) return [this.group('Passkeys', this.skeleton(1))];
      if (!view) return [this.group('Passkeys', [h('p', 'empty-row', 'Passkeys can’t be read right now.')])];
      const n = view.passkeys?.length ?? 0;
      const state = view.required
        ? `${n} added. Only a passkey opens the drive away from this computer.`
        : n ? `${n} added. Face ID, Touch ID or a security key opens the drive.` : 'None yet. Add one to open the drive with Face ID or Touch ID.';
      const manage = h('a', 'btn', n ? 'Manage passkeys' : 'Add a passkey');
      manage.href = '/gate/passkeys';
      manage.target = '_blank';
      manage.rel = 'noopener';
      return [this.group('Passkeys', [this.row({ key: 'passkeys', label: 'Passkeys', detail: state, control: manage })], 'They open in their own page, where your browser asks for the passkey.')];
    }

    // ---------------------------------------------------------- Agents

    drawAgents() {
      const { providers, settings } = this.data;
      if (!providers || !settings) return [this.group('New chats use', this.skeleton(3)), this.group('Claude', this.skeleton(3))];
      if (providers.error || settings.error) {
        return [this.group('New chats use', [h('p', 'empty-row', providers.error || settings.error)])];
      }
      const list = sortProviders(providers);
      const groups = [];
      // Which agent a new chat starts on: one radio row each.
      const radios = list.map((provider) => {
        const ready = provider.installed && provider.signedIn;
        const on = provider.default || provider.id === settings.defaultProvider;
        const input = document.createElement('input');
        input.type = 'radio';
        input.className = 'sr';
        input.name = 'default';
        input.value = provider.id;
        input.checked = on;
        input.disabled = !ready;
        const row = this.row({
          tag: 'label',
          key: 'default',
          label: provider.label,
          detail: sentence(ready ? (provider.detail || 'Ready') : provider.installed ? (provider.detail || 'Not signed in') : 'Not installed on this computer'),
          control: [input, h('span', 'radio')],
        });
        row.classList.add('choice');
        input.addEventListener('change', async () => {
          if (!input.checked) return;
          try {
            await this.saveSettings({ defaultProvider: provider.id }, row);
          } catch { /* said in the row */ }
        });
        return row;
      });
      groups.push(this.group('New chats use', radios, 'A chat can switch agent from its own menu.'));

      for (const provider of list) {
        if (!provider.installed) continue;
        const rows = [];
        const short = provider.id.startsWith('claude') ? 'claude' : provider.id;
        const pick = (field, label, items, value, placeholder) => {
          const row = this.row({ key: `${field}-${short}`, label, detail: placeholder });
          const control = this.selectControl(items, value, async (next) => {
            try {
              await this.saveSettings({ [`${field}s`]: { [provider.id]: next } }, row);
            } catch { /* said in the row */ }
          }, { label: `${label} for ${provider.label}`, name: `${field}-${provider.id}` });
          control.dataset[field] = provider.id;
          const box = h('div', 'row-control');
          box.append(control);
          row.append(box);
          return row;
        };
        rows.push(pick('model', 'Model', provider.models ?? [], settings.models?.[provider.id] ?? '', 'Default is the agent’s own setting.'));
        if (provider.efforts?.length) {
          rows.push(pick('effort', 'Effort', provider.efforts.map((level) => ({ id: level, label: level[0].toUpperCase() + level.slice(1) })), settings.efforts?.[provider.id] ?? '', 'How long it thinks before it answers.'));
        }
        if (provider.modes?.length) {
          rows.push(pick('mode', 'Permission mode', provider.modes, settings.modes?.[provider.id] ?? '', 'What it may do before it asks you.'));
        }
        if (short === 'claude') rows.push(...this.claudeRows(settings));
        if (provider.id === 'codex') {
          if (!settings.keys?.openai) rows.push(this.planRow('codex', settings));
          rows.push(this.openaiKeyRow(settings, 'Codex runs on this key when one is saved, and on your ChatGPT plan when not. Voice uses it too.'));
        }
        if (provider.id === 'cursor') rows.push(this.keyRow('cursor', 'Cursor API key', settings.keys?.cursor));
        groups.push(this.group(provider.label, rows));
      }
      return groups;
    }

    /** Claude signs in with its login, an API key, or starter credit: one
     *  choice, and under it what that choice needs. */
    claudeRows(settings) {
      const credit = settings.credit ?? null;
      const ways = [...(credit ? [['credit', 'Starter credit']] : []), ['login', 'Claude login'], ['api', 'API key']];
      const auth = ways.some(([value]) => value === settings.claudeAuth) ? settings.claudeAuth : 'login';
      const row = this.row({
        key: 'claude-auth',
        label: 'Signs in with',
        detail: { credit: 'Credit the drive was given to start with.', login: 'Your Claude plan, as Claude Code is signed in.', api: 'An Anthropic API key, billed by use.' }[auth],
        control: this.segmented(ways, auth, async (next) => {
          try {
            await this.saveSettings({ claudeAuth: next }, row);
            // Which Claude the default is follows the switch (server/agent/routes.js).
            this.data.providers = await this.api.providers();
            this.render();
            this.saved(this.content.querySelector('[data-key="claude-auth"]'));
            if (next === 'api' && !this.data.settings?.keys?.anthropic) this.content.querySelector('input[name="key-anthropic"]')?.focus();
          } catch { /* said in the row */ }
        }, { label: 'Claude signs in with', name: 'claude-auth' }),
      });
      const rows = [row];
      if (auth === 'api') rows.push(this.keyRow('anthropic', 'Claude API key', settings.keys?.anthropic));
      if (auth === 'login') rows.push(this.planRow('claude', settings));
      if (auth === 'credit' && credit) {
        const line = this.row({
          key: 'credit',
          label: h('span', 'label credit-whose', creditWhose(credit)),
          detail: h('span', 'detail credit-used', creditUsed(credit)),
          control: this.button('Connect your Claude', () => {
            // The Connect sheet takes over from here.
            if (connectClaude()) this.close();
          }),
        });
        line.classList.add('claude-credit');
        rows.push(line);
      }
      return rows;
    }

    /** One of the person's own plans: "On your Claude plan" and Disconnect
     *  where the drive may end it, or the way to connect it. */
    planRow(which, settings) {
      const claude = which === 'claude';
      const on = claude ? Boolean(settings.keys?.claude || settings.logins?.claude) : Boolean(settings.logins?.chatgpt);
      const canEnd = Boolean(settings.signOut?.[claude ? 'claude' : 'codex']);
      const name = claude ? 'Claude' : 'ChatGPT';
      let control = null;
      if (on && canEnd) {
        control = this.button('Disconnect', async (button) => {
          button.disabled = true;
          try {
            await (claude ? this.api.claudeSignOut() : this.api.codexSignOut());
            this.told();
            this.data.settings = await this.api.settings();
            this.data.providers = await this.api.providers();
            this.render();
          } catch (err) {
            button.disabled = false;
            this.failed(row, err.message);
          }
        });
      } else if (!on) {
        control = this.button(`Connect your ${name}`, () => {
          this.close();
          if (claude) document.dispatchEvent(new CustomEvent('marble:connect-claude', { cancelable: true }));
          else document.dispatchEvent(new CustomEvent('marble:connect-agent', { cancelable: true, detail: { agent: 'codex' } }));
        });
      }
      const row = this.row({
        key: `${which}-plan`,
        label: `${name} plan`,
        detail: on ? `On your ${name} plan.` : `Not connected. Connect it to run ${claude ? 'Claude' : 'Codex'} on your own plan.`,
        control,
      });
      row.classList.add(`${which}-plan`);
      return row;
    }

    /** The OpenAI key is one key for Codex and voice. Given for voice, it is
     *  checked with OpenAI before it is kept (/agent/voice/key). */
    openaiKeyRow(settings, detail, { voice = false } = {}) {
      return this.keyRow('openai', 'OpenAI API key', settings.keys?.openai, {
        detail: settings.keys?.openai ? `A key is saved. ${detail}` : `No key saved. ${detail}`,
        ...(voice ? { field: 'key-openai-voice', check: this.api.voiceKey ? (value) => this.api.voiceKey(value) : null } : {}),
      });
    }

    // ---------------------------------------------------------- Projects

    drawProjects() {
      const list = this.data.projects;
      if (list === undefined) return [this.group('Projects', this.skeleton(2))];
      const rows = (Array.isArray(list) ? list : []).map((p) => {
        let control = null;
        if (!p.builtIn) {
          control = this.button('Remove', async (button) => {
            if (button.dataset.sure !== 'true') {
              button.dataset.sure = 'true';
              button.textContent = `Remove ${p.name}`;
              setTimeout(() => { if (button.isConnected) { button.dataset.sure = 'false'; button.textContent = 'Remove'; } }, 4000);
              return;
            }
            button.disabled = true;
            try {
              await this.api.removeProject(p.id);
              this.data.projects = await this.api.projects();
              this.render();
            } catch (err) {
              button.disabled = false;
              this.failed(row, err.message);
            }
          }, 'link danger');
        }
        const detail = h('span', 'detail mono', p.path);
        const row = this.row({ label: p.name, detail, control });
        return row;
      });
      if (list?.error) rows.push(h('p', 'empty-row', list.error));
      const name = document.createElement('input');
      name.type = 'text';
      name.placeholder = 'Name';
      name.name = 'project-name';
      name.setAttribute('aria-label', 'Project name');
      name.style.maxWidth = '160px';
      const dir = document.createElement('input');
      dir.type = 'text';
      dir.placeholder = '/absolute/path/to/folder';
      dir.name = 'project-path';
      dir.autocapitalize = 'off';
      dir.setAttribute('autocorrect', 'off');
      dir.spellcheck = false;
      dir.setAttribute('aria-label', 'Project folder');
      const add = this.button('Add project', async () => {
        if (!dir.value.trim()) return dir.focus();
        add.disabled = true;
        try {
          await this.api.addProject({ name: name.value.trim(), path: dir.value.trim() });
          this.data.projects = await this.api.projects();
          this.render();
          this.saved(this.content.querySelector('[data-key="projects"]'));
        } catch (err) {
          add.disabled = false;
          this.failed(adder, err.message);
        }
      });
      const field = h('div', 'field');
      field.append(name, dir, add);
      const adder = this.row({ key: 'projects', label: 'Add a project', detail: 'A folder on this computer, by its full path.', control: field, wide: true });
      rows.push(adder);
      return [this.group('Projects', rows, 'A chat on a project runs your own Claude Code, Codex or Cursor in that folder, with your settings, plugins and permission rules. In Auto, Claude Code’s own classifier decides what it may run.')];
    }

    // ---------------------------------------------------------- Claude accounts

    drawAccounts() {
      const list = this.data.accounts;
      if (list === undefined) return [this.group('', this.skeleton(3))];
      const groups = [];
      for (const account of list) {
        const rows = [];
        const folders = (account.folders ?? []).map((folder) => `${folder}/`);
        const backup = account.fallback ? list.find((item) => item.id === account.fallback) : null;
        const out = account.outUntil && account.outUntil > Date.now();
        const where = account.unavailable ? 'Off for now: no chat runs on it.'
          : account.id === 'personal'
          ? `Auto uses it for pages outside the other accounts’ folders.${backup ? ` If it runs out, they use ${backup.label}.` : ''}`
          : !folders.length ? 'Only chats that pick it use it.'
            : account.paused ? `Switched off: pages in ${folders.join(', ')} use ${list[0]?.label || 'Personal'}.`
              : `Auto uses it for pages in ${folders.join(', ')}.${backup ? ` If it runs out, they use ${backup.label}.` : ''}`;
        rows.push(this.row({ key: 'accounts', label: accountWho(account), detail: where }));
        if (account.id !== 'personal' && folders.length && this.api?.setAccount) {
          const row = this.row({
            label: `Use ${account.label} for ${folders.join(', ')}`,
            detail: `Off, those pages use ${list[0]?.label || 'Personal'}.`,
            control: this.switchControl(!account.paused, async (on, box) => {
              box.disabled = true;
              try {
                await this.api.setAccount(account.id, { paused: !on });
                this.data.accounts = (await this.api.accounts())?.accounts ?? [];
                this.render();
              } catch (err) {
                box.disabled = false;
                this.failed(row, err.message);
              }
            }, { label: `Use ${account.label} for ${folders.join(', ')}` }),
          });
          rows.push(row);
        }
        if (out && backup) {
          const back = formatReset(new Date(account.outUntil).toISOString());
          const row = this.row({
            label: 'Out of usage',
            detail: `Its chats are on ${backup.label}${back ? `. ${back.replace(/^Resets/, 'Comes back')}` : ''}.`,
            control: this.api?.setAccount ? this.button(`Try ${account.label} now`, async (button) => {
              button.disabled = true;
              try {
                await this.api.setAccount(account.id, { out: false });
                this.data.accounts = (await this.api.accounts())?.accounts ?? [];
                this.render();
              } catch (err) {
                button.disabled = false;
                this.failed(row, err.message);
              }
            }) : null,
          });
          rows.push(row);
        }
        const meter = account.meter;
        const limits = h('div', 'usage-group');
        if (account.present === false) limits.append(h('p', 'empty', account.kind === 'key' ? 'Its API key file is not on this computer.' : 'Its sign-in folder is not on this computer.'));
        else if (account.kind === 'key') limits.append(h('p', 'empty', 'A key has no plan limits to show. Its spending is on the Anthropic Console.'));
        else if (!meter || !usageAvailable(meter)) limits.append(h('p', 'empty', meter?.detail || 'Limits unavailable'));
        else {
          const quotas = (meter.windows ?? []).filter((item) => item.kind !== 'share');
          const windows = quotas.length ? quotas : [{ id: meter.id, label: meter.window || 'Limit', used: meter.used, resetsAt: meter.resetsAt, kind: 'quota' }];
          for (const window of windows) limits.append(usageRow(window));
          if (meter.stale) limits.append(h('p', 'subhead', formatAsOf(meter.at)));
        }
        rows.push(limits);
        const group = this.group(account.label, rows);
        group.dataset.account = account.id;
        groups.push(group);
      }
      return groups;
    }

    // ---------------------------------------------------------- Usage

    drawUsage() {
      const { usage, history, voice } = this.data;
      const limits = h('div', 'limits');
      if (usage === undefined) limits.append(...this.skeleton(3));
      else if (usage?.error) limits.append(h('p', 'empty-row', usage.error));
      else fillUsageDetail(limits, usage.meters ?? []);
      const groups = [this.group('Limits', [limits])];
      groups[0].dataset.key = 'limits';
      const spoken = voice?.usage;
      if (spoken && (spoken.heardSeconds || spoken.spokenChars)) {
        const minutes = (n) => (n < 1 ? 'under a minute' : `${Math.round(n)} min`);
        // About 15 characters a second, at the pace the voice is asked for.
        const line = `${minutes(spoken.heardSeconds / 60)} heard · ${minutes(spoken.spokenChars / 900)} spoken`;
        const group = this.group('Voice', [this.row({ label: 'This month', detail: line[0].toUpperCase() + line.slice(1) })]);
        group.classList.add('voice-usage');
        groups.push(group);
      }
      const charts = window.marbleUsageCharts;
      if (charts) {
        if (!this.shadowRoot.querySelector('style.uh-css')) {
          const style = document.createElement('style');
          style.className = 'uh-css';
          style.textContent = charts.CSS;
          this.shadowRoot.append(style);
        }
        const host = h('section', 'usage-history');
        if (history === undefined) charts.renderLoading(host);
        else if (!history || history.error) charts.renderMessage(host, "Couldn't read usage history.");
        else charts.render(host, history);
        const group = this.group('History', [host]);
        group.dataset.key = 'history';
        groups.push(group);
      }
      return groups;
    }

    // ---------------------------------------------------------- Chat

    drawChat() {
      const prefs = PAGE_PREFS.map((pref) => {
        const row = this.row({
          key: pref.key,
          label: pref.label,
          detail: pref.detail,
          control: this.switchControl(prefOn(pref), (on) => {
            try { localStorage.setItem(pref.key, on ? '1' : '0'); } catch { /* private mode */ }
            dispatchEvent(new CustomEvent('marble-agent-prefs', { detail: { key: pref.key, on } }));
            this.saved(row);
          }, { label: pref.label }),
        });
        row.querySelector('input').dataset.pref = pref.key;
        return row;
      });
      const keys = CHAT_KEYS.map(([key, what]) => this.row({ key: 'keys', label: what, control: h('kbd', '', key) }));
      const keyboard = this.group('Keyboard', keys);
      keyboard.classList.add('keys');
      return [this.group('On the page', prefs, 'In this browser.'), keyboard];
    }

    // ---------------------------------------------------------- Voice

    drawVoice() {
      const { voice: info, settings } = this.data;
      if (info === undefined || settings === undefined) return [this.group('Talking', this.skeleton(2)), this.group('Replies', this.skeleton(3))];
      if (!info || info.error || settings.error) return [this.group('Talking', [h('p', 'empty-row', "Couldn't read the voice settings.")])];
      const chosen = settings.voice ?? info;
      const change = async (patch, row) => {
        try {
          await this.saveSettings({ voice: patch }, row);
          dispatchEvent(new CustomEvent('marble:voice'));
        } catch { /* said in the row */ }
      };
      const toggle = (name, label, detail, on, field) => {
        const row = this.row({ key: name, label, detail, control: this.switchControl(on, (next) => change({ [field]: next }, row), { name, label }) });
        return row;
      };
      const choice = (name, label, options, value, field) => {
        const detail = h('span', 'detail', options.find(([id]) => id === value)?.[2] ?? '');
        const row = this.row({
          key: name,
          label,
          detail,
          control: this.segmented(options.map(([id, text]) => [id, text]), value, (next) => {
            detail.textContent = options.find(([id]) => id === next)?.[2] ?? '';
            change({ [field]: next }, row);
          }, { label, name }),
        });
        return row;
      };
      const talking = [
        toggle('voice-on', 'Talk to chats', 'A microphone left of Send. What you say goes in as the message.', chosen.on !== false, 'on'),
        toggle('voice-send', 'Send when I stop', 'Off, the words wait in the box for a look before they go.', chosen.sendWhenStop !== false, 'sendWhenStop'),
      ];
      const replies = [
        choice('voice-read', 'Read replies aloud', [
          ['spoken', 'When I spoke', 'A reply to something you said is said back.'],
          ['always', 'Always', 'Every reply to a message sent from this page.'],
          ['never', 'Never', 'Read aloud under a reply still reads it.'],
        ], chosen.readAloud ?? 'spoken', 'readAloud'),
        choice('voice-running', 'While a chat is working', [
          ['steer', 'Steer it', 'What you say reaches the agent while it works.'],
          ['queue', 'Queue it', 'What you say waits until it is done.'],
        ], chosen.whileRunning ?? 'steer', 'whileRunning'),
      ];
      const voices = (info.voices ?? ['marin', 'cedar']).map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
      const select = document.createElement('select');
      select.name = 'voice-voice';
      select.setAttribute('aria-label', 'Voice');
      for (const item of voices) {
        const option = h('option', '', item.label);
        option.value = item.id;
        select.append(option);
      }
      select.value = chosen.voice ?? 'marin';
      const sample = this.button('Play sample', (button) => this.playSample(select.value, button, voiceRow));
      sample.disabled = !info.available;
      const voiceRow = this.row({ key: 'voice-voice', label: 'Voice', detail: info.available ? 'The voice that reads replies.' : 'Needs the OpenAI key below.', control: [select, sample] });
      select.addEventListener('change', () => change({ voice: select.value }, voiceRow));
      replies.push(voiceRow);
      const key = this.openaiKeyRow(settings, info.available ? 'Codex uses it too.' : 'Voice needs one. Codex uses it too.', { voice: true });
      return [
        this.group('Talking', talking),
        this.group('Replies', replies),
        this.group('OpenAI key', [key], 'Replies are read by an OpenAI voice. What you say is sent to OpenAI to be written down, and is not kept.'),
      ];
    }

    async playSample(voice, button, row) {
      const V = globalThis.marbleVoice;
      if (!V) return;
      V.unlock();
      button.disabled = true;
      try {
        const response = await fetch('/agent/voice/sample', {
          method: 'POST',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ voice }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "OpenAI didn't answer. Try again.");
        const url = URL.createObjectURL(await response.blob());
        V.play(url, { onEnd: () => { URL.revokeObjectURL(url); button.disabled = false; } });
      } catch (err) {
        button.disabled = false;
        this.failed(row, err.message);
      }
    }

    // ---------------------------------------------------------- Connectors

    drawConnectors() {
      const view = this.data.connections;
      if (view === undefined) return [this.group('', this.skeleton(4))];
      if (!view) return [this.group('', [h('p', 'empty-row', 'Connectors are not on for this drive.')])];
      const byKind = new Map(view.kinds.map((kind) => [kind.id, []]));
      for (const connection of view.connections) byKind.get(connection.kind)?.push(connection);
      // What is connected first, in the catalog's order; another server last.
      const kinds = [...view.kinds].sort((a, b) => {
        const rank = (kind) => (kind.id === 'custom' ? 2 : byKind.get(kind.id).length ? 0 : 1);
        return rank(a) - rank(b);
      });
      const kept = this.keptForms ?? new Map();
      this.keptForms = null;
      const list = h('ul', 'services');
      for (const kind of kinds) list.append(this.serviceRow(kind, byKind.get(kind.id), view, kept.get(kind.id)));
      const group = this.group('', [list]);
      group.dataset.key = 'connectors';
      return [group];
    }

    /** Reload the connections; a form being filled in, or a sign-in being waited on, stays as it was. */
    async loadConnections({ keepForm = true } = {}) {
      const kept = new Map();
      if (keepForm) {
        for (const row of this.content.querySelectorAll('.svc')) {
          const form = row.querySelector('.add-form');
          const said = row.querySelector('.svc-said');
          if ((form && !form.hidden) || (said && !said.hidden)) kept.set(row.dataset.kind, { form, said });
        }
      }
      try {
        this.data.connections = await this.api.connections();
      } catch { return; }
      this.keptForms = kept;
      this.redraw('connectors');
    }

    serviceRow(kind, connections, view, kept = null) {
      const row = h('li', 'svc');
      row.dataset.kind = kind.id;
      row.dataset.key = `svc-${kind.id}`;
      const head = h('div', 'svc-head');
      const logo = h('span', 'logo');
      if (kind.logo) {
        const img = document.createElement('img');
        img.src = kind.logo;
        img.alt = '';
        img.decoding = 'async';
        img.width = 22;
        img.height = 22;
        logo.append(img);
      } else {
        logo.innerHTML = CONNECTOR_ICONS.plug;
      }
      const text = h('div', 'svc-text');
      text.append(h('span', 'label', kind.name), h('span', 'detail', kind.about));
      const side = h('div', 'svc-side');
      head.append(logo, text, side);
      row.append(head);

      const form = kept?.form ?? h('div', 'add-form');
      if (!kept?.form) form.hidden = true;
      const said = kept?.said ?? h('p', 'svc-said');
      if (!kept?.said) said.hidden = true;
      const another = CONNECT_ANOTHER[kind.id] ?? `${kind.name} account`;

      const working = connections.filter((c) => c.on && c.signedIn && !c.needsSignIn && !c.error);
      const lapsed = connections.filter((c) => c.on && (c.needsSignIn || !c.signedIn));
      let opener;
      if (connections.length) {
        const state = h('span', 'state');
        if (working.length) {
          state.dataset.tone = 'ok';
          state.innerHTML = CONNECTOR_ICONS.check;
          state.append(working.length > 1 ? `${working.length} connected` : 'Connected');
        } else if (lapsed.length) {
          state.dataset.tone = 'bad';
          state.innerHTML = CONNECTOR_ICONS.alert;
          state.append('Needs sign-in');
        } else {
          state.append(connections.every((c) => !c.on) ? 'Off' : 'Not answering');
        }
        opener = h('button', 'plus');
        opener.type = 'button';
        opener.innerHTML = CONNECTOR_ICONS.plus;
        opener.setAttribute('aria-label', `Connect another ${another}`);
        opener.title = `Connect another ${another}`;
        side.append(state, opener);
      } else {
        opener = h('button', 'btn connect', 'Connect');
        opener.type = 'button';
        opener.setAttribute('aria-label', `Connect ${kind.name}`);
        side.append(opener);
      }
      opener.setAttribute('aria-expanded', String(!form.hidden));
      opener.addEventListener('click', () => this.startConnect(kind, view, { form, said, opener }));

      if (connections.length) {
        const accounts = h('ul', 'accounts');
        for (const connection of connections) accounts.append(this.accountRow(connection));
        row.append(accounts);
      }
      row.append(said, form);
      return row;
    }

    accountRow(connection) {
      const item = h('li', 'acct');
      item.dataset.id = connection.id;
      const line = h('div', 'acct-line');
      const mark = h('span', 'mark');
      const lapsed = connection.on && (connection.needsSignIn || !connection.signedIn);
      const broken = connection.on && !lapsed && connection.error;
      mark.dataset.tone = !connection.on ? 'off' : lapsed || broken ? 'bad' : 'ok';
      mark.innerHTML = !connection.on ? CONNECTOR_ICONS.off : lapsed || broken ? CONNECTOR_ICONS.alert : CONNECTOR_ICONS.check;
      const who = h('div', 'acct-who');
      const shown = connection.account || connection.label;
      who.append(h('span', 'acct-name', shown));
      const sub = [];
      // The name the owner gave it, where it says more than the account does.
      const plain = !connection.account || connection.label === `${connection.kindName} · ${connection.account.split(' · ')[0]}` || connection.label === connection.account;
      if (!plain) sub.push(connection.label);
      if (connection.kind === 'custom' && connection.server) {
        try { sub.push(new URL(connection.server).host); } catch { /* not an address */ }
      }
      if (connection.tools != null) sub.push(`${connection.tools} ${connection.tools === 1 ? 'tool' : 'tools'}`);
      if (connection.policy === 'read') sub.push('Read only');
      if (!connection.on) sub.push('Off');
      if (sub.length) who.append(h('span', 'acct-sub', sub.join(' · ')));
      if (lapsed) who.append(h('span', 'acct-sub bad', connection.needsSignIn ? 'Its sign-in ran out.' : 'Not signed in yet.'));
      else if (broken) who.append(h('span', 'acct-sub bad', connection.error));

      const actions = h('div', 'acct-actions');
      if (lapsed && connection.canSignIn) {
        actions.append(this.button('Sign in again', (button) => this.signInConnection(connection, button), 'link'));
      }
      // A pasted token that stopped working is replaced the way it came in.
      if ((lapsed || broken) && connection.usesToken) {
        actions.append(this.button('Paste a new token', () => {
          if (item.querySelector('.new-token')) return item.querySelector('.new-token input').focus();
          const box = h('div', 'new-token');
          const field = document.createElement('input');
          field.type = 'password';
          field.autocomplete = 'off';
          field.setAttribute('aria-label', `New token for ${shown}`);
          const save = this.button('Save', async () => {
            const value = field.value.trim();
            if (!value) return field.focus();
            save.disabled = true;
            try {
              await this.api.setConnection(connection.id, { token: value });
              await this.api.checkConnection(connection.id).catch(() => {});
            } catch (err) {
              save.disabled = false;
              return this.connectionError(err.message);
            }
            this.loadConnections();
          }, 'btn primary');
          field.addEventListener('keydown', (event) => { if (event.key === 'Enter') save.click(); });
          box.append(field, save);
          line.after(box);
          field.focus();
        }, 'link'));
      }
      const manage = this.button('Manage', () => {
        const next = panel.hidden;
        panel.hidden = !next;
        item.dataset.open = String(next);
        manage.setAttribute('aria-expanded', String(next));
        if (next) this.openAccounts.add(connection.id);
        else this.openAccounts.delete(connection.id);
      }, 'link');
      actions.append(manage);
      line.append(mark, who, actions);
      item.append(line);

      const panel = this.accountPanel(connection);
      const open = this.openAccounts.has(connection.id);
      panel.hidden = !open;
      item.dataset.open = String(open);
      manage.setAttribute('aria-expanded', String(open));
      item.append(panel);
      return item;
    }

    connectionError(message) {
      const first = this.content.querySelector('.svc');
      let said = first?.querySelector('.svc-said');
      if (!said) return;
      said.hidden = false;
      said.textContent = message;
      said.classList.add('error');
    }

    /** One connected account's controls, behind its Manage. */
    accountPanel(connection) {
      const panel = h('div', 'acct-panel');
      const named = h('span', 'acct-sub', 'Agents see its tools as ');
      named.append(h('code', 'mono', `mcp__${connection.name}`));
      const toggles = h('div', 'line');
      const toggle = (label, checked, patch) => {
        const wrap = h('label', 'toggle');
        wrap.append(this.switchControl(checked, async (on, box) => {
          box.disabled = true;
          try {
            await this.api.setConnection(connection.id, patch(on));
          } catch (err) {
            this.connectionError(err.message);
          }
          this.loadConnections();
        }, { label }), h('span', '', label));
        return wrap;
      };
      toggles.append(toggle('Agents can use it', connection.on, (on) => ({ on })));
      toggles.append(toggle('Read only', connection.policy === 'read', (read) => ({ policy: read ? 'read' : 'all' })));
      const actions = h('div', 'line');
      const see = this.button('See tools', () => this.showConnectionTools(connection, panel, see), 'link');
      const rename = this.button('Rename', () => {
        if (panel.querySelector('.rename')) return;
        const field = document.createElement('input');
        field.type = 'text';
        field.className = 'rename';
        field.value = connection.label;
        field.setAttribute('aria-label', 'Name');
        actions.before(field);
        field.focus();
        field.select();
        let done = false;
        const finish = async (keep) => {
          if (done) return;
          done = true;
          const label = field.value.trim();
          if (keep && label && label !== connection.label) {
            try {
              await this.api.setConnection(connection.id, { label });
            } catch (err) {
              this.connectionError(err.message);
            }
          }
          this.loadConnections();
        };
        field.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') { event.preventDefault(); finish(true); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
        });
        field.addEventListener('blur', () => finish(true));
      }, 'link');
      actions.append(see, rename);
      if (connection.canSignIn) actions.append(this.button('Sign in again', (button) => this.signInConnection(connection, button), 'link'));
      const remove = this.button('Remove', async () => {
        if (remove.dataset.sure !== 'true') {
          remove.dataset.sure = 'true';
          remove.textContent = `Remove ${connection.account || connection.label}`;
          setTimeout(() => {
            if (remove.isConnected) {
              remove.dataset.sure = 'false';
              remove.textContent = 'Remove';
            }
          }, 4000);
          return;
        }
        remove.disabled = true;
        try {
          await this.api.removeConnection(connection.id);
          this.openAccounts.delete(connection.id);
        } catch (err) {
          this.connectionError(err.message);
        }
        this.loadConnections();
      }, 'link danger');
      actions.append(remove);
      panel.append(named, toggles, actions);
      return panel;
    }

    /** Connect, or + for another: straight to the service's sign-in where
     *  nothing has to be pasted first, else the short form for this service. */
    async startConnect(kind, view, { form, said, opener }) {
      const needsForm = kind.auth === 'token' || kind.id === 'custom' || (kind.needsClient && !kind.hasClient);
      if (needsForm) {
        const open = form.hidden;
        if (open) {
          this.fillConnectionForm(form, kind, view, opener);
          form.hidden = false;
          form.querySelector('input:not([readonly]):not([type="checkbox"])')?.focus();
        } else {
          form.hidden = true;
        }
        opener.setAttribute('aria-expanded', String(open));
        return;
      }
      said.hidden = false;
      said.classList.remove('error');
      said.textContent = `Opening ${kind.name}’s sign-in…`;
      const tab = this.openSignInTab();
      opener.disabled = true;
      try {
        const made = await this.api.addConnection({ kind: kind.id, label: '', policy: 'all' });
        if (made.signIn) {
          said.textContent = `Finish signing in to ${kind.name} in the new tab.`;
          this.sendToSignIn(tab, made.signIn, said);
        } else {
          tab?.close();
          said.hidden = true;
          await this.loadConnections({ keepForm: false });
        }
      } catch (err) {
        tab?.close();
        said.textContent = err.message;
        said.classList.add('error');
        // A client of the owner's own is wanted first: the form asks for it.
        if (err.needsClient) {
          this.fillConnectionForm(form, { ...kind, hasClient: false, needsClient: true }, view, opener);
          form.hidden = false;
          opener.setAttribute('aria-expanded', 'true');
        }
      }
      opener.disabled = false;
    }

    /** A blank tab opened while the press still counts as one, so the browser lets it open; pointed at the sign-in once the host answers. */
    openSignInTab() {
      let tab = null;
      try {
        tab = window.open('about:blank', '_blank');
        if (tab) tab.opener = null;
      } catch { /* blocked: a link stands in */ }
      return tab;
    }

    sendToSignIn(tab, url, where) {
      if (tab && !tab.closed) {
        tab.location.href = url;
        return;
      }
      // The browser kept the tab from opening: a link the person presses instead.
      const link = h('a', '', 'Open the sign-in');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      where.replaceChildren(link);
    }

    async signInConnection(connection, button) {
      const tab = this.openSignInTab();
      button.disabled = true;
      try {
        const { signIn } = await this.api.signInConnection(connection.id);
        const row = this.content.querySelector(`.svc[data-kind="${CSS.escape(connection.kind)}"] .svc-said`);
        if (row) {
          row.hidden = false;
          row.classList.remove('error');
          row.textContent = `Finish signing in to ${connection.kindName} in the new tab.`;
        }
        this.sendToSignIn(tab, signIn, row ?? h('span'));
      } catch (err) {
        tab?.close();
        this.connectionError(err.message);
      }
      button.disabled = false;
    }

    async showConnectionTools(connection, panel, button) {
      const open = panel.querySelector('.conn-tools');
      if (open) {
        open.remove();
        button.textContent = 'See tools';
        return;
      }
      button.disabled = true;
      button.textContent = 'Asking…';
      try {
        const { tools } = await this.api.checkConnection(connection.id);
        const list = h('ul', 'conn-tools');
        for (const tool of tools) {
          const item = h('li');
          item.dataset.allowed = String(tool.allowed);
          item.title = tool.description || '';
          item.append(h('code', '', tool.name), h('span', 'rw', tool.reads ? 'Reads' : tool.allowed ? 'Changes' : 'Changes · off'));
          list.append(item);
        }
        if (!tools.length) list.append(h('li', 'rw', 'It offers no tools.'));
        panel.append(list);
        button.textContent = 'Hide tools';
      } catch (err) {
        this.connectionError(err.message);
        button.textContent = 'See tools';
        this.loadConnections();
      }
      button.disabled = false;
    }

    /** The short form under a service that needs something pasted first: a
     *  token, an address, or the client of an app the owner made there. */
    fillConnectionForm(form, kind, view, opener) {
      const field = (label, input, note = '') => {
        const wrap = h('label', 'f');
        wrap.append(h('span', '', label), input);
        if (note) wrap.append(h('span', 'help', note));
        return wrap;
      };
      const input = (type = 'text', placeholder = '') => {
        const node = document.createElement('input');
        node.type = type;
        if (placeholder) node.placeholder = placeholder;
        node.autocomplete = 'off';
        node.spellcheck = false;
        return node;
      };
      const help = (text, link = null, linkText = '') => {
        const p = h('p', 'help', text);
        if (link) {
          const a = h('a', '', linkText);
          a.href = link;
          a.target = '_blank';
          a.rel = 'noopener';
          p.append(' ', a);
        }
        return p;
      };
      const copyButton = (label, value, fallback) => {
        const copy = this.button(label, async () => {
          try {
            await navigator.clipboard.writeText(value());
            copy.textContent = 'Copied';
          } catch {
            fallback.select();
          }
        });
        return copy;
      };
      const copyLine = (value, label) => {
        const line = h('div', 'field');
        const shown = input();
        shown.readOnly = true;
        shown.value = value;
        shown.className = 'mono';
        shown.setAttribute('aria-label', label);
        line.append(shown, copyButton('Copy', () => value, shown));
        return line;
      };

      const parts = [];
      let server = null;
      if (kind.id === 'custom') {
        server = input('url', 'https://mcp.example.com/mcp');
        parts.push(field('Server address', server));
      }

      let token = null;
      if (kind.auth === 'token' || kind.id === 'custom') {
        if (kind.tokenHelp) parts.push(help(kind.tokenHelp, kind.tokenLink, kind.id === 'slack' ? 'Open Slack apps' : 'Make one'));
        if (kind.manifest) {
          const manifest = document.createElement('textarea');
          manifest.readOnly = true;
          manifest.value = JSON.stringify(kind.manifest, null, 2);
          manifest.setAttribute('aria-label', 'Slack app manifest');
          const wrap = field('Slack app manifest', manifest);
          const copy = copyButton('Copy manifest', () => manifest.value, manifest);
          copy.style.justifySelf = 'start';
          wrap.append(copy);
          parts.push(wrap);
        }
        token = input('password', kind.id === 'slack' ? 'xoxp-…' : kind.id === 'github' ? 'github_pat_…' : '');
        parts.push(field(kind.id === 'custom' ? 'Token, if it takes one' : `${kind.tokenName ? kind.tokenName[0].toUpperCase() + kind.tokenName.slice(1) : 'Token'}`, token,
          kind.id === 'custom' ? 'Leave it empty to sign in instead.' : ''));
      }

      // A client the owner makes at the service: Google, Asana, or another
      // server that does not sign apps up on its own.
      const client = h('div', 'client');
      const clientId = input('text', 'Client ID');
      const clientSecret = input('password', 'Client secret');
      client.append(
        help(kind.clientHelp || 'This server does not let apps sign themselves up. Make an app there and paste its client ID.', kind.clientLink, kind.clientLinkText || 'Open it'),
        field('Redirect address to add there', copyLine(view.redirect, 'Redirect address'), 'Add the address of each way you open this drive (this computer and its web address) to sign in from either.'),
        field('Client ID', clientId),
        field('Client secret', clientSecret),
      );
      client.hidden = !(kind.needsClient && !kind.hasClient);
      parts.push(client);

      const products = [];
      if (kind.products && !client.hidden) {
        const checks = h('div', 'checks');
        const NAMES = { gmail: 'Gmail', calendar: 'Calendar', drive: 'Drive' };
        for (const product of kind.products) {
          const label = h('label');
          const box = document.createElement('input');
          box.type = 'checkbox';
          box.checked = true;
          box.value = product;
          products.push(box);
          label.append(box, h('span', '', NAMES[product] ?? product));
          checks.append(label);
        }
        parts.push(checks);
      }

      const name = input('text', kind.id === 'custom' ? 'Team wiki' : `${kind.name} · Work`);
      parts.push(field('Name (optional)', name, 'Left empty, it is named after the account it signs in as.'));

      const readOnly = h('label', 'toggle');
      let readOn = false;
      readOnly.append(this.switchControl(false, (on) => { readOn = on; }, { label: 'Read only' }), h('span', '', 'Read only: agents can look, but not send, post, change or delete'));
      readOnly.style.justifySelf = 'start';
      parts.push(readOnly);

      const said = h('span', 'said');
      const cancel = this.button('Cancel', () => {
        form.hidden = true;
        opener?.setAttribute('aria-expanded', 'false');
      });
      const connect = this.button('Connect', async () => {
        said.classList.remove('error');
        const typedToken = token?.value.trim() ?? '';
        const typedClient = clientId.value.trim();
        if (!client.hidden && !typedClient && kind.needsClient) {
          said.textContent = `Paste the client ID of your ${kind.name} app.`;
          said.classList.add('error');
          clientId.focus();
          return;
        }
        if (kind.auth === 'token' && !typedToken) {
          said.textContent = `Paste the ${kind.tokenName ?? 'token'}.`;
          said.classList.add('error');
          token.focus();
          return;
        }
        const signsIn = !typedToken && kind.auth !== 'token';
        const tab = signsIn ? this.openSignInTab() : null;
        connect.disabled = true;
        said.textContent = signsIn ? 'Opening the sign-in…' : 'Checking…';
        try {
          if (kind.needsClient && typedClient) {
            await this.api.setConnectionClient(kind.id, { clientId: typedClient, clientSecret: clientSecret.value.trim() });
          }
          const body = {
            kind: kind.id,
            label: name.value.trim(),
            policy: readOn ? 'read' : 'all',
            ...(server ? { server: server.value.trim() } : {}),
            ...(typedToken ? { token: typedToken } : {}),
            ...(products.length ? { products: products.filter((b) => b.checked).map((b) => b.value) } : {}),
            ...(!kind.needsClient && typedClient ? { clientId: typedClient, clientSecret: clientSecret.value.trim() } : {}),
          };
          const made = await this.api.addConnection(body);
          if (made.signIn) {
            said.textContent = `Finish signing in to ${kind.name} in the new tab.`;
            this.sendToSignIn(tab, made.signIn, said);
          } else {
            tab?.close();
            form.hidden = true;
            await this.loadConnections({ keepForm: false });
            return;
          }
        } catch (err) {
          tab?.close();
          said.textContent = err.message;
          said.classList.add('error');
          if (err.needsClient) {
            client.hidden = false;
            clientId.focus();
          }
        }
        connect.disabled = false;
      }, 'btn primary');
      const actions = h('div', 'row-actions');
      actions.append(said, cancel, connect);
      parts.push(actions);
      form.replaceChildren(...parts);
    }
  }

  customElements.define('marble-agent-settings', MarbleAgentSettings);

  // ------------------------------------------------------------ connect an agent

  // A drive that can run no agent said nothing until a turn failed. On the
  // first page of a visit this asks the host (GET /agent/setup) and, when none
  // can run, opens the connect sheet: the person's own Claude or ChatGPT,
  // signed in on Anthropic's or OpenAI's own page by the CLI itself
  // (server/agent/claude-signin.js, codex-signin.js), or an API key for
  // either. Marble never sees the password and never keeps the login; the
  // line under the title says so, naming whoever hosts the drive.
  //
  //   choose   Connect an agent: Claude, ChatGPT, or Use an API key instead
  //   claude   Connect your Claude: Claude's page opens in a new tab, and the
  //            code it shows is pasted here and typed into the waiting CLI
  //   codex    Connect your ChatGPT: a one-time code to enter on OpenAI's
  //            page; the login lands in the waiting CLI, and this closes
  //   key      Use an API key: checked with Anthropic or OpenAI, then kept
  //
  // Inside the drive ChatGPT's agent is Codex: the ChatGPT row says so, once,
  // and everything else here calls the sign-in ChatGPT.
  //
  // "Not now" is kept for the drive (POST /agent/setup/later), so a new tab or
  // another device does not ask again; the tab also remembers it, so moving
  // between documents does not wait on the host to know. Any page can open it:
  // `marble:connect-agent` on the document (detail.agent: claude, codex or
  // key), or `marble:connect-claude` (the credit line, a chat that ran out).
  // The event is cancelled when the sheet is drawn.
  const SETUP_DISMISSED = 'marble-agent-setup-dismissed';
  const CODEX_POLL_MS = 2_000;
  const SETUP_CSS = `
    dialog {
      width: min(420px, calc(100vw - 32px)); box-sizing: border-box; margin: auto;
      padding: 22px 22px 18px; border: 1px solid var(--line); border-radius: 16px;
      background: var(--card); color: var(--ink); box-shadow: var(--shadow-lift);
      font: inherit;
    }
    dialog::backdrop { background: rgba(20, 18, 14, .28); }
    h2 { margin: 0 0 6px; font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
    h2:focus { outline: none; }
    .lede { margin: 0 0 16px; color: var(--muted); font-size: 13.5px; text-wrap: pretty; }
    .view[hidden] { display: none; }
    label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted); }
    input {
      font: 13.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--ink);
      background: var(--paper-2); border: 1px solid var(--line); border-radius: 8px;
      padding: 8px 10px; width: 100%; box-sizing: border-box;
    }
    /* Under 16px, iOS zooms the page in to show a focused field. */
    @media (pointer: coarse) { input { font-size: 16px; } }
    input::placeholder { color: var(--placeholder); }
    input:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 1px; }
    .hint { margin: 8px 0 0; font-size: 12px; color: var(--muted); }
    .hint a { color: var(--accent-ink); }
    .status { min-height: 1.3em; margin: 10px 0 0; font-size: 12.5px; color: var(--muted); }
    .status.error { color: var(--danger); }
    .actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 10px; }
    /* The way back, or the other way in, sits at the left; the one action at the right. */
    .actions .left { margin-right: auto; }
    button { font: inherit; cursor: pointer; border-radius: 8px; padding: 6px 14px; border: 1px solid var(--line); background: var(--paper-2); color: var(--ink); }
    button.save { background: var(--ink); color: var(--paper); border-color: var(--ink); }
    button.save:disabled { opacity: .55; cursor: progress; }
    button.link { border: 0; background: none; color: var(--muted); padding: 6px 8px; }
    button.link.left { padding-left: 0; }
    button.link:hover { color: var(--ink); }
    button[hidden] { display: none; }
    button:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: 2px; }
    /* The two sign-ins are the rows of one list: a name, what it runs, and a
       chevron, because a press opens the next step. Hairlines between, one
       around, no card for each: they are choices, not things. */
    .choices { display: flex; flex-direction: column; margin: 0 0 6px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
    .choice {
      display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; align-items: center; column-gap: 10px;
      width: 100%; min-height: 52px; margin: 0; padding: 8px 14px; border: 0; border-radius: 0; background: var(--card);
      text-align: left; transition: background var(--t, 200ms) var(--ease, ease);
    }
    .choice + .choice { border-top: 1px solid var(--line); }
    .choice:hover { background: var(--paper-2); }
    .choice:active { background: var(--paper-3); }
    .choice:focus-visible { outline: 2px solid var(--accent-ink); outline-offset: -2px; }
    .choice .name { font-size: 14px; font-weight: 500; }
    .choice .runs { grid-column: 1; font-size: 12px; color: var(--muted); }
    .choice svg { grid-column: 2; grid-row: 1 / span 2; width: 16px; height: 16px; color: var(--faint); }
    .choice[hidden] { display: none; }
    /* The one-time code is read off this screen and typed on another, so it
       is large, spaced, in figures that do not shift, and copyable. */
    .device { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper-2); }
    .code { font: 600 24px/1.25 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .08em; font-variant-numeric: tabular-nums; color: var(--ink); user-select: all; overflow-wrap: anywhere; }
    .code[data-empty] { color: var(--faint); }
    /* Which company the key is from: a setting, so an outline, the chosen half
       one shade back — the same control as Claude's login / API key switch. */
    .agent-choice { display: inline-flex; margin: 0 0 14px; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
    .agent-choice[hidden] { display: none; }
    .agent-choice label { position: relative; flex-direction: row; align-items: center; gap: 6px; padding: 6px 14px; font-size: 13px; color: var(--muted); cursor: pointer; transition: background var(--t, 200ms) var(--ease, ease), color var(--t, 200ms) var(--ease, ease); }
    .agent-choice label + label { border-left: 1px solid var(--line); }
    .agent-choice input { position: absolute; opacity: 0; pointer-events: none; width: auto; }
    .agent-choice label:has(input:checked) { background: var(--paper-2); color: var(--ink); }
    .agent-choice label:has(input:focus-visible) { outline: 2px solid var(--accent-ink); outline-offset: -2px; }
    @media (pointer: coarse) {
      .agent-choice label { min-height: 44px; padding: 0 18px; }
      .choice { min-height: 56px; }
    }
    /* The buttons are 44pt for a thumb, and the dialog stands in the strip a
       person can see: centred on the window, the key field went under the
       keyboard the moment it was tapped. */
    @media (pointer: coarse) {
      button { min-height: 44px; }
      dialog { top: var(--vv-top, 0px); bottom: var(--kb, 0px); max-height: calc(var(--vv-h, 100dvh) - 24px); overflow: auto; overscroll-behavior: contain; }
    }
    @media (prefers-reduced-motion: reduce) { .agent-choice label, .choice { transition: none; } }
  `;

  // What the key view says about each agent: whose key it takes, what one
  // looks like, and where to make one.
  const SETUP_AGENTS = {
    claude: { name: 'Claude', company: 'Anthropic', placeholder: 'sk-ant-…', link: 'https://console.anthropic.com/settings/keys', site: 'console.anthropic.com' },
    codex: { name: 'Codex', company: 'OpenAI', placeholder: 'sk-proj-…', link: 'https://platform.openai.com/api-keys', site: 'platform.openai.com' },
  };
  /** The agent a pasted key belongs to, read off its prefix: Anthropic's keys
   *  start sk-ant-, OpenAI's sk- and something else. */
  const keyAgent = (key) => (/^sk-ant-/.test(key) ? 'claude' : /^sk-/.test(key) ? 'codex' : null);
  const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  class MarbleAgentSetup extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${TOKENS}${SETUP_CSS}</style>
        <dialog aria-labelledby="agent-setup-title" aria-describedby="agent-setup-lede">
          <form>
            <h2 id="agent-setup-title" tabindex="-1">Connect an agent</h2>
            <p class="lede" id="agent-setup-lede"></p>
            <div class="view" data-view="choose">
              <div class="choices">
                <button type="button" class="choice" data-agent="claude"><span class="name">Claude</span>${CHEVRON}</button>
                <button type="button" class="choice" data-agent="codex"><span class="name">ChatGPT</span><span class="runs">Its agent is called Codex here</span>${CHEVRON}</button>
              </div>
            </div>
            <div class="view" data-view="claude" hidden>
              <label>Code from Claude
                <input name="code" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
              </label>
            </div>
            <div class="view" data-view="codex" hidden>
              <div class="device"><output class="code" data-empty aria-label="One-time code">····-·····</output><button type="button" class="link copy">Copy</button></div>
              <p class="hint device-hint"></p>
            </div>
            <div class="view" data-view="key" hidden>
              <div class="agent-choice" role="radiogroup" aria-label="Key from" hidden>
                <label><input type="radio" name="agent" value="claude" checked>Anthropic</label>
                <label><input type="radio" name="agent" value="codex">OpenAI</label>
              </div>
              <label>API key
                <input name="key" type="password" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="sk-ant-…">
              </label>
              <p class="hint">Make one at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">console.anthropic.com</a>. It stays on this drive and is never shown again.</p>
            </div>
            <p class="status" role="status" aria-live="polite"></p>
            <div class="actions">
              <button type="button" class="link left back">Back</button>
              <button type="button" class="link left key">Use an API key instead</button>
              <button type="button" class="link later">Not now</button>
              <button type="submit" class="save">Connect</button>
            </div>
          </form>
        </dialog>`;
      const $ = (selector) => root.querySelector(selector);
      this.dialog = $('dialog');
      this.form = $('form');
      this.heading = $('h2');
      this.lede = $('.lede');
      this.status = $('.status');
      this.views = [...root.querySelectorAll('.view')];
      this.codeInput = $('input[name="code"]');
      this.keyInput = $('input[name="key"]');
      this.choice = $('.agent-choice');
      this.hint = $('[data-view="key"] .hint');
      this.deviceCode = $('.code');
      this.deviceHint = $('.device-hint');
      this.copyButton = $('.copy');
      this.backButton = $('.back');
      this.keyButton = $('.key');
      this.laterButton = $('.later');
      this.saveButton = $('.save');
      this.state = { offers: ['claude'], signIns: ['claude'], host: null };
      this.view = 'choose';
      this.agent = 'claude';
      // Opened on request, or by the first-visit check: only the second
      // remembers Not now when it is put away.
      this.asked = false;
      // A Claude sign-in the host started for this sheet and has not finished.
      this.started = false;
      this.busy = false;
      this.done = false;
      this.device = null;
      this.poll = null;
    }

    get api() {
      return window.marble?.agent;
    }

    connectedCallback() {
      this.unwatchTheme = watchPageTheme(this);
      this.form.addEventListener('submit', (event) => {
        event.preventDefault();
        this.act();
      });
      for (const row of this.shadowRoot.querySelectorAll('.choice')) {
        row.addEventListener('click', () => this.show(row.dataset.agent));
      }
      this.backButton.addEventListener('click', () => this.show('choose'));
      this.keyButton.addEventListener('click', () => this.show('key'));
      this.laterButton.addEventListener('click', () => this.later());
      this.copyButton.addEventListener('click', () => this.copyCode());
      this.choice.addEventListener('change', (event) => {
        if (event.target.name !== 'agent') return;
        this.choose(event.target.value);
        this.keyInput.focus();
      });
      // A pasted key says whose it is; the choice follows it.
      this.keyInput.addEventListener('input', () => {
        const owner = keyAgent(this.keyInput.value.trim());
        if (owner && owner !== this.agent && this.offers().includes(owner)) this.choose(owner);
      });
      // The Claude action follows its field: a code in it is a code to send.
      this.codeInput.addEventListener('input', () => this.label());
      // Escape and a press on the backdrop put it away: Not now, when it was
      // the first visit that opened it.
      this.dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        this.putAway();
      });
      this.dialog.addEventListener('click', (event) => {
        if (event.target === this.dialog) this.putAway();
      });
      // Cancelled, so whoever fired it knows the sheet is drawn.
      this.onAskClaude = (event) => { event.preventDefault(); this.openOn('claude'); };
      this.onAskAgent = (event) => { event.preventDefault(); this.openOn(event.detail?.agent ?? 'choose'); };
      document.addEventListener('marble:connect-claude', this.onAskClaude);
      document.addEventListener('marble:connect-agent', this.onAskAgent);
      this.check();
    }

    disconnectedCallback() {
      this.unwatchTheme?.();
      this.unwatchTheme = null;
      this.stopPolling();
      document.removeEventListener('marble:connect-claude', this.onAskClaude);
      document.removeEventListener('marble:connect-agent', this.onAskAgent);
    }

    signIns() {
      return (Array.isArray(this.state.signIns) ? this.state.signIns : []).filter((id) => SETUP_AGENTS[id]);
    }

    offers() {
      const offers = (Array.isArray(this.state.offers) ? this.state.offers : ['claude']).filter((id) => SETUP_AGENTS[id]);
      return offers.length ? offers : ['claude'];
    }

    async check() {
      // A page drawn inside another (the Drive's live previews) is not a visit.
      if (window.top !== window) return;
      try {
        if (sessionStorage.getItem(SETUP_DISMISSED)) return;
      } catch {
        // Storage refused: ask anyway, and Not now lasts this page.
      }
      let state = null;
      try {
        state = await this.api?.setup();
      } catch {
        return;
      }
      if (!state?.needed || state.later || !this.isConnected || this.dialog.open) return;
      this.present(state);
    }

    /** Opened on request (the line's Set up, change-line.js), whatever Not
     *  now said for this tab or the drive: someone asked for it. Answers
     *  whether the host had anything to connect. */
    async offer() {
      let state = null;
      try {
        state = await this.api?.setup();
      } catch {
        return false;
      }
      if (!state?.needed || !this.isConnected) return false;
      this.present(state, { asked: true });
      return true;
    }

    /** Opened on one view by a page's event: what the drive offers is asked
     *  first, so the words and the choices are this drive's. */
    async openOn(view) {
      let state = null;
      try {
        state = await this.api?.setup();
      } catch {
        state = null;
      }
      this.present(state ?? this.state, { view, asked: true });
    }

    present(state, { view = null, asked = false } = {}) {
      this.state = state ?? this.state;
      this.asked = asked;
      this.done = false;
      const signIns = this.signIns();
      // Starter credit used up: the way on is the person's own Claude.
      const first = view && view !== 'choose'
        ? view
        : this.state.credit?.usedUp && signIns.includes('claude') && !view ? 'claude' : signIns.length ? 'choose' : 'key';
      this.show(first);
      this.open();
    }

    open() {
      if (this.dialog.open) return;
      this.dialog.showModal();
      this.focusView();
    }

    /** One view of the sheet: its words, its field, its actions. */
    show(view) {
      const signIns = this.signIns();
      this.stopPolling();
      if (this.view === 'claude' && view !== 'claude') this.cancelClaude();
      this.view = ['choose', 'claude', 'codex', 'key'].includes(view) ? view : 'choose';
      for (const section of this.views) section.hidden = section.dataset.view !== this.view;
      this.say('');
      this.busy = false;
      this.saveButton.disabled = false;
      this.saveButton.hidden = this.view === 'choose';
      this.keyButton.hidden = this.view !== 'choose';
      // Back to the choice, when there was one to make.
      this.backButton.hidden = this.view === 'choose' || !signIns.length;
      this.laterButton.hidden = !(this.view === 'choose' || (this.view === 'key' && !signIns.length));
      const who = this.state.host ? `so ${this.state.host} never sees your password` : 'so nobody else sees your password';
      if (this.view === 'choose') {
        for (const row of this.shadowRoot.querySelectorAll('.choice')) row.hidden = !signIns.includes(row.dataset.agent);
        const both = signIns.includes('claude') && signIns.includes('codex');
        const plan = both ? 'Claude or ChatGPT' : signIns.includes('codex') ? 'ChatGPT' : 'Claude';
        const page = both ? 'their page' : signIns.includes('codex') ? 'OpenAI’s page' : 'Anthropic’s page';
        this.heading.textContent = 'Connect an agent';
        this.lede.textContent = `Agents on this drive run on your own ${plan} plan. You sign in on ${page}, ${who}.`;
      } else if (this.view === 'claude') {
        this.heading.textContent = 'Connect your Claude';
        this.lede.textContent = 'Open Claude’s sign-in, then paste the code it shows here.';
        this.codeInput.value = '';
        this.codeInput.disabled = false;
        this.started = false;
        this.label();
      } else if (this.view === 'codex') {
        this.heading.textContent = 'Connect your ChatGPT';
        this.lede.textContent = 'Open OpenAI’s sign-in, then enter this code there.';
        this.startCodex();
      } else {
        this.heading.textContent = 'Use an API key';
        this.keyInput.value = '';
        this.keyInput.disabled = false;
        for (const radio of this.choice.querySelectorAll('input')) radio.disabled = false;
        this.choice.hidden = this.offers().length < 2;
        this.saveButton.textContent = 'Connect';
        this.choose(this.offers().includes(this.agent) ? this.agent : this.offers()[0]);
      }
      if (this.dialog.open) this.focusView();
    }

    /** Where the caret goes on a view. On the choice it is the title, so
     *  nothing looks chosen before anything is, and Tab reaches Claude. */
    focusView() {
      if (this.view === 'choose') this.heading.focus();
      else if (this.view === 'key') this.keyInput.focus();
      else this.saveButton.focus();
    }

    /** Point the key view at one agent: its key, its link, its words. */
    choose(agent) {
      this.agent = SETUP_AGENTS[agent] ? agent : 'claude';
      const it = SETUP_AGENTS[this.agent];
      const offers = this.offers();
      for (const radio of this.choice.querySelectorAll('input[name="agent"]')) radio.checked = radio.value === this.agent;
      this.lede.textContent = offers.length > 1
        ? 'Paste a key from Anthropic for Claude, or from OpenAI for Codex.'
        : `Paste a key from ${it.company} for ${it.name}.`;
      this.keyInput.placeholder = it.placeholder;
      const link = this.hint.querySelector('a');
      link.href = it.link;
      link.textContent = it.site;
      this.say('');
    }

    /** The one action of the view it is on. */
    act() {
      if (this.busy) return;
      if (this.done) {
        this.dialog.close();
        return;
      }
      if (this.view === 'claude') {
        if (this.codeInput.value.trim()) this.connectClaude();
        else this.signInClaude();
      } else if (this.view === 'codex') {
        if (this.device && !this.device.over) this.openOpenAI();
        else this.startCodex({ fresh: true });
      } else if (this.view === 'key') {
        this.connectKey();
      }
    }

    /** Escape, or a press outside: put away, and on a first visit, Not now. */
    putAway() {
      if (this.asked || this.done) this.close();
      else this.later();
    }

    later() {
      try {
        sessionStorage.setItem(SETUP_DISMISSED, '1');
      } catch {
        // Nothing to remember it in; the drive still keeps it.
      }
      this.close();
      // For the drive, so the next tab does not ask. A host that cannot keep
      // it leaves this tab's answer standing.
      this.api?.setupLater?.().catch(() => {});
    }

    close() {
      this.stopPolling();
      this.cancelClaude();
      this.dialog.close();
    }

    /** A Claude sign-in left before its code came back is ended now rather
     *  than at its timeout. A ChatGPT one is not: its code may already be
     *  typed on OpenAI's page, and the login still lands if it is. */
    cancelClaude() {
      if (this.started) this.api?.claudeSignInCancel?.().catch(() => {});
      this.started = false;
    }

    connected(text) {
      this.done = true;
      this.stopPolling();
      dispatchEvent(new CustomEvent('marble:agent-settings-saved'));
      this.say(text);
      setTimeout(() => this.dialog.close(), 900);
    }

    // ---- Claude

    label() {
      this.saveButton.textContent = this.codeInput.value.trim() ? 'Connect' : 'Open Claude sign-in';
    }

    async signInClaude() {
      // The tab opens on the press, before the host answers, or a browser
      // that blocks pop-ups blocks it; it is pointed at the address once
      // there is one, and cut off from this page.
      const tab = window.open('', '_blank');
      if (tab) tab.opener = null;
      this.busy = true;
      this.saveButton.disabled = true;
      this.say('Starting Claude sign-in…');
      try {
        const { url } = await this.api.claudeSignIn();
        this.started = true;
        if (tab && !tab.closed) tab.location.href = url;
        else if (!window.open(url, '_blank', 'noopener')) throw new Error('The browser blocked the new tab. Allow pop-ups for this drive and try again.');
        this.say('Signed in? Paste the code from Claude here.');
        this.codeInput.focus();
      } catch (err) {
        tab?.close();
        this.say(err.message || 'Claude’s sign-in didn’t start. Try again.', true);
      }
      this.busy = false;
      this.saveButton.disabled = false;
    }

    async connectClaude() {
      const code = this.codeInput.value.trim();
      this.busy = true;
      this.saveButton.disabled = true;
      this.codeInput.disabled = true;
      this.say('Connecting…');
      try {
        await this.api.claudeSignInCode(code);
        this.started = false;
        this.codeInput.value = '';
        this.connected('Connected. Agents now run on your Claude plan.');
      } catch (err) {
        this.codeInput.disabled = false;
        if (err.retry) {
          // Claude Code is still waiting: the whole code, pasted again, goes in.
          this.codeInput.select();
        } else if (err.status) {
          // The drive answered, and the run that would have taken it is
          // over (a code refused, or Claude Code stopped): back to the
          // sign-in. Without an answer the run may still be waiting.
          this.started = false;
          this.codeInput.value = '';
          this.label();
        }
        this.say(err.message || 'Couldn’t connect. Open Claude sign-in again.', true);
      }
      this.busy = false;
      this.saveButton.disabled = false;
    }

    // ---- ChatGPT

    /** A code to type on OpenAI's page: the one a sign-in already waiting
     *  has, or a new one. */
    async startCodex({ fresh = false } = {}) {
      this.stopPolling();
      this.device = null;
      this.deviceCode.textContent = '····-·····';
      this.deviceCode.setAttribute('data-empty', '');
      this.deviceHint.textContent = '';
      this.copyButton.hidden = true;
      this.saveButton.textContent = 'Open OpenAI sign-in';
      this.saveButton.disabled = true;
      this.busy = true;
      this.say('Asking OpenAI for a code…');
      let status = null;
      try {
        if (!fresh) status = await this.api.codexSignInStatus().catch(() => null);
        if (status?.state !== 'waiting' || !status.code) status = await this.api.codexSignIn();
      } catch (err) {
        if (this.view !== 'codex') return;
        this.busy = false;
        this.device = { over: true };
        this.saveButton.disabled = false;
        this.saveButton.textContent = 'Try again';
        this.say(err.message || 'ChatGPT’s sign-in didn’t start. Try again.', true);
        return;
      }
      if (this.view !== 'codex') return;
      this.busy = false;
      this.device = { url: status.url, code: status.code, over: false };
      this.deviceCode.textContent = status.code;
      this.deviceCode.removeAttribute('data-empty');
      // Where it goes and how long it lasts: what the button cannot show,
      // for someone who signs in on another device.
      const where = String(status.url ?? '').replace(/^https:\/\//, '');
      const minutes = Math.max(1, Math.round((Date.parse(status.expiresAt) - Date.now()) / 60_000) || 15);
      this.deviceHint.textContent = `Enter it at ${where}. It lasts ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
      this.copyButton.hidden = false;
      this.saveButton.disabled = false;
      this.say('Waiting for the code on OpenAI’s page…');
      this.poll = setInterval(() => this.checkCodex(), CODEX_POLL_MS);
    }

    openOpenAI() {
      if (!window.open(this.device.url, '_blank', 'noopener')) {
        // noopener answers null even when it opened; say nothing then.
      }
      this.say('Waiting for the code on OpenAI’s page…');
    }

    async copyCode() {
      if (!this.device?.code) return;
      try {
        await navigator.clipboard.writeText(this.device.code);
        this.say('Copied. Waiting for the code on OpenAI’s page…');
      } catch {
        // No clipboard here: the code is selectable as it is.
        getSelection()?.selectAllChildren(this.deviceCode);
      }
    }

    async checkCodex() {
      if (this.view !== 'codex' || !this.dialog.open) return this.stopPolling();
      let status = null;
      try {
        status = await this.api.codexSignInStatus();
      } catch {
        return undefined; // the next look, then
      }
      if (status.state === 'waiting' || status.state === 'checking' || this.view !== 'codex') return undefined;
      this.stopPolling();
      if (status.state === 'signed-in') return this.connected('Connected. Agents now run on your ChatGPT plan.');
      this.device = { ...this.device, over: true };
      this.saveButton.textContent = 'Get a new code';
      this.say(status.error || (status.state === 'expired' ? 'That code ran out. Get a new one.' : 'ChatGPT’s sign-in stopped. Get a new code to try again.'), true);
      return undefined;
    }

    stopPolling() {
      clearInterval(this.poll);
      this.poll = null;
    }

    // ---- an API key

    async connectKey() {
      const key = this.keyInput.value.trim();
      if (!key) {
        this.say('Paste the key first.', true);
        this.keyInput.focus();
        return;
      }
      this.busy = true;
      this.saveButton.disabled = true;
      const { company } = SETUP_AGENTS[this.agent];
      this.say(`Checking the key with ${company}…`);
      try {
        const answer = await this.api.connectAgent(this.agent, key);
        this.keyInput.value = '';
        this.keyInput.disabled = true;
        for (const radio of this.choice.querySelectorAll('input')) radio.disabled = true;
        if (answer.checked) {
          this.connected('Connected. Agents are ready.');
        } else {
          // Kept, but the company could not be asked: say so, and let it be read.
          this.done = true;
          dispatchEvent(new CustomEvent('marble:agent-settings-saved'));
          this.laterButton.hidden = true;
          this.backButton.hidden = true;
          this.say(`Saved. ${company} couldn't be reached to check it, so the first chat will say if it's wrong.`);
          this.saveButton.textContent = 'Done';
        }
      } catch (err) {
        this.say(err.message || "Couldn't save the key.", true);
        this.keyInput.select();
      }
      this.busy = false;
      this.saveButton.disabled = false;
    }

    say(text, error = false) {
      this.status.textContent = text;
      this.status.classList.toggle('error', error);
    }
  }

  customElements.define('marble-agent-setup', MarbleAgentSetup);

  // ------------------------------------------------------------ the drawer

  const WIDTH = 420;
  const WIDTH_MIN = 280;
  const PHONE = '(max-width: 719px)';
  const OPEN_KEY = 'marble-agent:open';
  const PIN_KEY = 'marble-agent:pinned';
  const WIDTH_OVERLAY_KEY = 'marble-agent:width';
  const WIDTH_PINNED_KEY = 'marble-agent:width-pinned';
  const TOOLS = new Set(['button', 'select', 'textarea', 'input', 'a']);
  // How long a pointer rests on the launcher before its menu rises.
  const TRAY_REST = 90;

  const DRAWER_CSS = `
    /* The host is an anchor for two fixed children, not a surface: left
       clickable it swallows whatever sits in the bottom-right corner of the
       page behind it — which is where a composer's send and stop buttons are. */
    :host { position: fixed; inset: auto 0 0 auto; z-index: 2147483000; pointer-events: none; }
    /* The tray. At rest it is one round button in the corner, and the air
       above it is page the hand can still click through. Hovering it (or
       focusing it) hangs a small menu over it: the things an agent can do
       from here, each a row with its words and its key.

       --tray-inset is how far the pinned panel has pushed the page across.
       Keeping it here is the whole reason the tray can stay up beside a
       pinned panel: it sits at the page's corner, never the panel's. */
    .tray { pointer-events: none; position: fixed;
      right: calc(20px + env(safe-area-inset-right, 0px) + var(--tray-inset, 0px));
      bottom: calc(20px + env(safe-area-inset-bottom, 0px));
      display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 10px;
      transition: opacity 200ms var(--settle), right 220ms var(--settle); }
    /* An overlay panel covers the page the tools act on; a pinned one does not. */
    .tray[data-away="true"] { opacity: 0; }
    /* Build mode puts the chat's button in the shell's bar (runtime/shell.js):
       the corner is the app's. */
    :host([data-launcher-away]) .tray { display: none; }
    .tray[data-away="true"] * { pointer-events: none !important; }

    .launcher { pointer-events: auto; position: relative;
      width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line); background: var(--card); color: var(--ink);
      box-shadow: var(--shadow-lift); cursor: pointer; display: grid; place-items: center; padding: 0;
      transition: opacity 200ms var(--settle); }
    .launcher svg { width: 20px; height: 20px; }
    /* One mark on the launcher, in the words every list of chats uses
       (STATE_CSS): a dot that breathes while an agent works, a ring while one
       needs you, ink when one finished and is unread, danger when one failed.
       Until v4 this corner had a dot and a spinning arc at once: two things
       moving to say one. */
    .launcher-dot { position: absolute; top: 7px; right: 7px; width: 8px; height: 8px; border-radius: 50%;
      box-sizing: border-box; background: var(--ink); box-shadow: 0 0 0 2px var(--card); }
    .launcher-dot[hidden] { display: none; }
    .launcher-dot[data-state="working"] { background: var(--accent-ink); animation: launcher-breathe 1.6s ease-in-out infinite; }
    .launcher-dot[data-state="waiting"] { background: var(--card); border: 2px solid var(--caution); }
    .launcher-dot[data-state="failed"] { background: var(--danger); }
    @keyframes launcher-breathe { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }

    /* The menu is one card, so the hand has a surface to stay on while it
       chooses, and every row says what it does in words. Until v4 the tools
       were loose rounds with a name only under the pointer, and the gaps
       between them were page: the column closed under a hand on its way up.
       Only what can be done here is a row (Ask here while there is a
       selection, Hide work while an agent's work is drawn); a switch for how
       agents behave is a setting, in Agent settings › Chat.
       column-reverse: the first tool in the DOM is the one nearest the
       thumb, so Tab walks the card bottom-up the way the eye does. */
    .tools { pointer-events: none; position: relative; visibility: hidden; opacity: 0;
      display: flex; flex-direction: column-reverse; gap: 1px; min-width: 15rem; box-sizing: border-box;
      padding: 5px; border-radius: 12px; background: var(--card); border: 1px solid var(--line); box-shadow: var(--shadow-lift);
      transform: translateY(3px) scale(.98); transform-origin: 100% 100%;
      transition: opacity 200ms var(--settle), transform 200ms var(--settle), visibility 0s linear 200ms; }
    .tools:empty { display: none; }
    /* The air between the card and the launcher is the card's, to the hand:
       crossing it never puts the menu away. */
    .tools::after { content: ''; position: absolute; left: 0; right: 0; top: 100%; height: 12px; }
    .tray[data-open="true"] .tools { pointer-events: auto; visibility: visible; opacity: 1; transform: none;
      transition: opacity 200ms var(--settle), transform 200ms var(--settle), visibility 0s; }
    .tool { flex: none; display: flex; align-items: center; gap: 10px; width: 100%; height: 34px; margin: 0;
      padding: 0 9px; box-sizing: border-box; border: 0; border-radius: 8px; background: none;
      font: inherit; font-size: 13px; line-height: 1; color: var(--ink); text-align: left; cursor: pointer;
      transition: background-color 140ms var(--settle), color 140ms var(--settle); }
    .tool[hidden] { display: none; }
    .tool-icon { flex: none; display: grid; place-items: center; width: 18px; height: 18px; color: var(--muted); }
    .tool-icon svg { width: 17px; height: 17px; }
    .tool-label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* Keys in the interface's own face, as a Mac menu sets them: in a
       monospace the ⇧ shrinks to a speck and O reads as zero. */
    .tool-key { flex: none; margin-left: 12px; font-family: inherit; font-size: 12px; font-weight: 400; line-height: 1; letter-spacing: .06em; color: var(--muted); }
    .tool-key:empty { display: none; }
    .tool:hover, .tool:focus-visible { background: var(--paper-3); outline: none; }
    .tool:hover .tool-icon, .tool:focus-visible .tool-icon { color: var(--ink); }
    .tool:focus-visible { box-shadow: inset 0 0 0 2px var(--accent-ink); }
    .tool:active { background: color-mix(in srgb, var(--ink) 9%, var(--card)); }
    /* Some tools are modes (Point at something, Describe a change). While
       one is on, its row wears the accent, so the menu says which. */
    .tool[data-active="true"], .tool[data-active="true"] .tool-icon { color: var(--accent-ink); }
    .tool[data-active="true"] { background: var(--accent-soft); }
    /* No hover to open it with, so the rows that only apply now simply stand
       there, and the card with them; there are seldom more than one. The
       ones always available do not, because on a phone they would be
       permanent furniture, and the drawer's own bar already carries New. */
    @media (hover: none) {
      .tools { pointer-events: auto; visibility: visible; opacity: 1; transform: none; transition: none; min-width: 0; }
      .tool { height: 44px; }
      .tool[data-always="true"] { display: none; }
      .tool-key { display: none; }
      .tools:not(:has(.tool:not([hidden]):not([data-always="true"]))) { display: none; }
    }

    .panel { pointer-events: auto; position: fixed; top: 0; right: 0; bottom: 0; width: ${WIDTH}px; max-width: 100vw; display: flex; flex-direction: column;
      box-sizing: border-box;
      background: color-mix(in srgb, var(--paper) 86%, transparent); -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%);
      border-left: 1px solid var(--line); box-shadow: -18px 0 40px color-mix(in srgb, var(--ink) 12%, transparent);
      transform: translateX(100%); will-change: transform; visibility: hidden; }
    .panel[data-pinned="true"] { box-shadow: none; background: var(--paper); -webkit-backdrop-filter: none; backdrop-filter: none; }
    /* Inside the shell the chat is one of its three panels: under its bar, and
       in Float a card like the tree, with the shell's own layout switch in
       place of this panel's pin. */
    .panel[data-shell="float"] { border: 1px solid var(--line); border-radius: 16px; overflow: hidden;
      box-shadow: var(--shadow-lift); }
    /* Between Fit and Float the card moves with the shell's own panels. The
       slide itself stays the spring's: a transition on transform would fight it.
       Only a card that was already showing glides; one arriving takes its
       place at once, off-screen, or the conversation inside would be resized
       on every frame of the slide. */
    .panel[data-glide] { transition: top 340ms var(--settle), right 340ms var(--settle), bottom 340ms var(--settle),
      border-radius 340ms var(--settle), box-shadow 340ms var(--settle), background-color 340ms var(--settle); }
    .panel[data-shell] .pin { display: none; }
    /* The card clips its corners, so its edge sits just inside it. */
    .panel[data-shell="float"] .resize { margin-left: 0; }
    .panel[data-shell="float"] .resize::before { top: 14px; bottom: 14px; left: 2px; }
    .panel[data-resizing="true"] { cursor: ew-resize; user-select: none; }
    @media (prefers-reduced-transparency: reduce) { .panel { background: var(--paper); -webkit-backdrop-filter: none; backdrop-filter: none; } }

    .resize { position: absolute; inset: 0 auto 0 0; width: 10px; margin-left: -5px; padding: 0; border: 0; background: none;
      cursor: ew-resize; z-index: 4; touch-action: none; }
    .resize::before { content: ''; position: absolute; inset: 0 auto 0 4px; width: 2px; border-radius: 1px; background: transparent;
      transition: background 120ms var(--settle); }
    .resize:hover::before, .resize:focus-visible::before, .panel[data-resizing="true"] .resize::before { background: var(--accent-ink); }
    .resize:focus-visible { outline: none; }

    .bar { flex: none; display: flex; align-items: center; gap: 4px; padding: calc(10px + env(safe-area-inset-top, 0px)) 10px 8px 14px; touch-action: none; cursor: grab; user-select: none; }
    .bar:active { cursor: grabbing; }
    .grip { display: none; }
    .title { min-width: 0; display: flex; align-items: center; gap: 4px; font: 600 14px/1.3 inherit; font-family: inherit; color: var(--ink); background: none; border: 0; padding: 6px 8px; margin-left: -8px; border-radius: 8px; cursor: pointer; }
    .title:hover { background: var(--paper-2); }
    .title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .title svg { flex: none; color: var(--faint); }
    .provider { flex: none; font-size: 11px; color: var(--muted); background: var(--paper-2); border-radius: 999px; padding: 1px 8px; }
    .provider:empty { display: none; }
    .spacer { flex: 1; }
    .icon { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; color: var(--muted); cursor: pointer; transition: background 200ms var(--settle); }
    .icon:hover { background: var(--paper-2); color: var(--ink); }
    .icon[aria-pressed="true"] { color: var(--accent-ink); background: var(--accent-soft); }
    .where { flex: none; margin: 0 14px 6px; font-size: 12px; color: var(--muted); background: var(--accent-soft); border-radius: 8px; padding: 5px 10px; }
    .where[hidden] { display: none; }
    ${USAGE_CSS}
    .panel > .usage { flex: none; padding: 0 14px 8px; }
    .panel > .usage:empty { display: none; }

    .menu { position: absolute; top: calc(52px + env(safe-area-inset-top, 0px)); left: 10px; right: 10px; z-index: 2; max-height: 60vh; overflow-y: auto;
      background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: var(--shadow-lift); padding: 6px; }
    .menu.actions { left: auto; width: 240px; }
    .menu[hidden] { display: none; }
    .menu [role="menuitem"] { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; width: 100%; text-align: left; font: inherit; color: var(--ink); background: none; border: 0; border-radius: 8px; padding: 7px 10px; cursor: pointer; }
    .menu [role="menuitem"]:hover, .menu [role="menuitem"]:focus-visible { background: var(--paper-2); outline: none; }
    .menu [role="menuitem"] small { font-size: 11.5px; color: var(--faint); }
    .menu .empty { font-size: 12px; color: var(--faint); padding: 8px 10px; }
    /* The chat switcher in two: this app's agents first, then the rest. */
    .menu .seg { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 8px 10px 3px; font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--faint); }
    .menu .seg small { font-size: 11px; font-weight: 400; letter-spacing: 0; text-transform: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .menu .seg-rule { height: 1px; margin: 6px 8px 2px; background: var(--line); }
    .menu [role="menuitem"].is-hidden > span { color: var(--muted); }

    marble-conversation { flex: 1; min-height: 0; }

    /* The sidebar's other views (Build mode's marks, Pieces and History,
       added with addView): one at a time in place of the chat, under the
       same edge, width and motion. The chat stays laid out beneath, unseen
       and out of reach, so it keeps its place and scroll for coming back. */
    .views { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; min-height: 0; }
    .views[hidden] { display: none; }
    .views > [data-view] { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
    .views > [data-view][hidden] { display: none; }
    .panel:not([data-view="chat"]) > :is(.bar, .usage, .where, .menu, marble-conversation) { visibility: hidden; }

    @media ${PHONE} {
      .panel { top: 0; left: 0; width: 100vw; border-left: 0; transform: translateY(100%); }
      .grip { display: block; position: absolute; top: calc(6px + env(safe-area-inset-top, 0px)); left: 50%; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: var(--line); }
      .resize { display: none; }
      .bar { padding-top: calc(18px + env(safe-area-inset-top, 0px)); }
      .pin { display: none; }
      /* With the keyboard up the sheet is the strip a person can see, not the
         window: iOS covers the bottom of the window with the keys and slides
         what is visible down it to keep the caret clear, so a sheet pinned to
         the window had its composer under the keys and its bar off the top.
         Only while the keys are up (watchKeys): a pinch-zoom moves the
         visible strip too, and the sheet must not chase that. */
      :host(.marble-keyboard) .panel { top: var(--vv-top, 0px); bottom: var(--kb, 0px); }
    }
    /* Typing, in the page or in the chat, the corner button and its tools
       step aside: on Android the keyboard lifts the page's foot, and a round
       button riding up on it covers the line being typed. On a phone they
       also step aside while the page has a menu or a modal sheet open
       (marble-covered): the corner is where a sheet's own buttons and an app
       bar's are, and the launcher sits over everything. */
    :host(.marble-keyboard) .tray, :host(.marble-covered) .tray {
      visibility: hidden; opacity: 0; transition: opacity 200ms var(--settle), visibility 0s linear 200ms; }
    /* A finger needs 44pt where a pointer needed 30, so the bar's buttons
       grow; the drawings in them stay the size they were. */
    @media (pointer: coarse) {
      .icon { width: 44px; height: 44px; border-radius: 10px; }
      .icon:active { background: var(--paper-3); color: var(--ink); }
      .title { min-height: 44px; }
      .title:active { background: var(--paper-2); }
      .menu [role="menuitem"] { min-height: 44px; justify-content: center; }
      .menu [role="menuitem"]:active { background: var(--paper-2); }
      .bar { -webkit-user-select: none; -webkit-touch-callout: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .panel { transition: opacity 150ms linear; }
      .launcher-dot { animation: none; }
      .tray, .tools, .tool { transition: none; }
      .tools { transform: none; }
    }
  `;

  const ICONS = {
    launcher: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v5a2.5 2.5 0 0 1-2.5 2.5H9l-3.5 3v-3H6.5A2.5 2.5 0 0 1 4 10.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.5 8h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    chevron: '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5l3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    more: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3" fill="currentColor"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><circle cx="12.5" cy="8" r="1.3" fill="currentColor"/></svg>',
    pin: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.5 3v10" stroke="currentColor" stroke-width="1.5"/></svg>',
    close: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    // Tray tools. Ask here borrows the callout's own mark — the beaked bubble
    // that hangs at a selection — because it summons exactly that, and a
    // second glyph for one affordance would be a second affordance. Drawn on
    // the 24-box the callout's mark was drawn on.
    ask: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(2.6 -.6) scale(.8)"><path d="M6.5 15.1A8 8 0 1 1 10.9 18.2L4.9 21.1a.6.6 0 0 1-.72-.85Z" stroke-width="2.2"/></g><path d="M4.5 21.4h15" stroke-width="2.2"/></svg>',
  };

  class MarbleAgentDrawer extends HTMLElement {
    constructor() {
      super();
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${TOKENS}${DRAWER_CSS}</style>
        <div class="tray" data-open="false" data-away="false">
          <button type="button" class="launcher" aria-label="Chat" aria-expanded="false">${ICONS.launcher}<span class="launcher-dot" hidden></span></button>
          <div class="tools" role="group" aria-label="Agent tools"></div>
        </div>
        <aside class="panel" role="dialog" aria-label="Agent" data-open="false" data-pinned="false" inert>
          <span class="grip" aria-hidden="true"></span>
          <button type="button" class="resize" aria-label="Resize sidebar"></button>
          <header class="bar">
            <button type="button" class="title" aria-haspopup="menu" aria-expanded="false"><span class="title-text">New conversation</span>${ICONS.chevron}</button>
            <span class="provider"></span>
            <span class="spacer"></span>
            <button type="button" class="icon new" aria-label="New conversation">${ICONS.plus}</button>
            <button type="button" class="icon more" aria-label="More" aria-haspopup="menu" aria-expanded="false">${ICONS.more}</button>
            <button type="button" class="icon pin" aria-label="Pin beside the page" aria-pressed="false">${ICONS.pin}</button>
            <button type="button" class="icon close" aria-label="Close">${ICONS.close}</button>
          </header>
          <div class="usage" role="group" aria-label="Usage remaining"></div>
          <div class="where" hidden></div>
          <div class="menu recent" role="menu" aria-label="Recent conversations" hidden></div>
          <div class="menu actions" role="menu" aria-label="Conversation actions" hidden></div>
          <marble-conversation project="drive"></marble-conversation>
          <div class="views" hidden></div>
        </aside>`;
      this.launcher = root.querySelector('.launcher');
      this.dot = root.querySelector('.launcher-dot');
      this.tray = root.querySelector('.tray');
      this.tools = root.querySelector('.tools');
      this.panel = root.querySelector('.panel');
      this.bar = root.querySelector('.bar');
      this.usageEl = root.querySelector('.usage');
      this.titleButton = root.querySelector('.title');
      this.titleText = root.querySelector('.title-text');
      this.providerEl = root.querySelector('.provider');
      this.where = root.querySelector('.where');
      this.recent = root.querySelector('.menu.recent');
      this.actions = root.querySelector('.menu.actions');
      this.pinButton = root.querySelector('.pin');
      this.resizeEl = root.querySelector('.resize');
      this.view = root.querySelector('marble-conversation');
      this.viewsEl = root.querySelector('.views');
      this.views = new Map();
      this.viewName = 'chat';
      this.panel.dataset.view = 'chat';

      this.progress = 0;
      this.width = WIDTH;
      this.cancelMotion = null;
      this.isOpen = false;
      this.pinned = false;
      this.phone = matchMedia(PHONE);
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
      this.summaries = new Map();
      this.labels = new Map();
      this.toolSpecs = new Map();
      this.toolEls = new Map();
      this.trayOpen = false;
      this.trayTimer = null;
    }

    get api() {
      return window.marble?.agent;
    }

    connectedCallback() {
      this.unwatchTheme = watchPageTheme(this);
      const api = this.api;
      this.pinned = api.storage.get(PIN_KEY) === '1';
      this.width = this.clampWidth(this.readStoredWidth());
      const current = api.current();
      // A conversation handed over by something else: the Drive, once it has made
      // a document from a template and briefed an agent at it; a link somebody
      // sent. It sits beside collab's `#at=<ids>`, which lands you on elements
      // rather than on a chat — and it outranks what was last remembered here,
      // because being handed one is a decision somebody just made.
      const handed = /(?:^|[#&])chat=([\w-]+)/.exec(location.hash)?.[1] ?? null;
      if (handed) api.remember(handed);
      const showing = handed ?? current;
      if (showing) this.view.setAttribute('conversation', showing);

      // Pinned, the launcher does not go away, so it has to be able to say
      // "enough" as well as "come here".
      this.launcher.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
      this.root('.close').addEventListener('click', () => this.close());
      this.root('.new').addEventListener('click', () => this.startNew());
      this.pinButton.addEventListener('click', () => this.setPinned(!this.pinned));
      this.titleButton.addEventListener('click', () => this.toggleMenu(this.recent, this.titleButton, () => this.fillRecent()));
      this.root('.more').addEventListener('click', (event) => this.toggleMenu(this.actions, event.currentTarget, () => this.fillActions()));

      this.view.addEventListener('conversation', (event) => {
        api.remember(event.detail.id);
      });
      this.view.addEventListener('meta', (event) => this.showMeta(event.detail.meta));
      this.view.addEventListener('running', (event) => {
        this.lastRunning = event.detail;
        this.showWhere(event.detail);
      });
      // The mast's zone row says where the work is and takes you there. This
      // header's line says only where it is; while the better one is up, it
      // stands down rather than saying the same thing worse.
      this.view.addEventListener('zone', (event) => {
        this.zoneUp = Boolean(event.detail?.zone);
        this.showWhere(this.lastRunning);
      });

      this.onKey = (event) => {
        const mod = (event.metaKey || event.ctrlKey) && !event.altKey;
        // ⌘⇧J shows and hides the chat, the way ⌘⇧\ does the tree (shell.js).
        // ⌘⇧O is New chat, from any page: the panel opens on a fresh
        // conversation. Both hold while typing, in the page or the chat; the
        // moment you most want a new chat is mid-sentence in the wrong one.
        // Read by code as well as key: with ⇧ held, some layouts report
        // the key's other character.
        if (mod && event.shiftKey && (event.code === 'KeyJ' || event.key.toLowerCase() === 'j')) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) this.toggleChat();
          return;
        }
        if (mod && event.shiftKey && (event.code === 'KeyO' || event.key.toLowerCase() === 'o')) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) this.startNew({ keys: true });
          return;
        }
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'j') {
          // Where the shell can open, it hears ⌘J first (shell.js), the same way.
          if (window.marbleShell?.takesKeys) return;
          event.preventDefault();
          // ⌘J asks in place: the callout layer draws a card at the
          // selection, the caret's block or what the pointer is over. With
          // nothing to ask about, the chat opens, or takes the keys if it is
          // open. Escape is how it closes.
          if (!dispatchEvent(new CustomEvent('marble-callout:summon', { cancelable: true }))) return;
          if (!this.isOpen) this.open();
          else this.view?.focusInput?.();
        // On another view (Build mode's Marks, Pieces, History) Escape is the
        // view's: letting go of what is picked there, not closing the sidebar.
        } else if (event.key === 'Escape' && this.isOpen && this.shadowRoot.activeElement !== null && this.viewName === 'chat') {
          if (!this.recent.hidden || !this.actions.hidden) this.hideMenus();
          // The shell's chat is one of its panels, not a sheet over the page:
          // Escape hands the keys back to the page and leaves it where it is.
          else if (this.shell) {
            let focused = document.activeElement;
            while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
            focused?.blur?.();
          } else this.close();
        } else if (event.key === 'Escape' && this.trayOpen) {
          this.setTray(false);
          this.launcher.focus({ preventScroll: true });
        }
      };
      addEventListener('keydown', this.onKey, true);
      this.onOpenRequest = (event) => {
        if (event.detail?.id) this.switchTo(event.detail.id);
        this.open();
      };
      this.onCloseRequest = () => this.close();
      addEventListener('marble:agent-open', this.onOpenRequest);
      addEventListener('marble:agent-close', this.onCloseRequest);
      this.onShell = (event) => this.applyShell(event.detail);
      addEventListener('marble-shell:layout', this.onShell);
      this.onSettingsSaved = async () => {
        try {
          this.labels.clear();
          for (const provider of await api.providers()) this.labels.set(provider.id, provider);
          this.showMeta(this.meta);
        } catch { /* labels stay as they were */ }
      };
      addEventListener('marble:agent-settings-saved', this.onSettingsSaved);
      this.onViewport = () => this.render();
      this.phone.addEventListener('change', this.onViewport);
      // The keys up or down: the sheet stands on them and the corner button
      // steps aside. A marble- class, so never the file's.
      this.offKeyboard = watchKeys((up) => this.classList.toggle('marble-keyboard', up));
      // On a phone the mast's "Also working here" count is a button, and the
      // list it opens here is the chat switcher, which puts this page's chats first.
      this.onWorkingHere = (event) => {
        event.stopPropagation();
        if (this.recent.hidden) this.toggleMenu(this.recent, this.titleButton, () => this.fillRecent());
      };
      this.view.addEventListener('marble:agent-working-here', this.onWorkingHere);
      // Whether the page has a menu or a modal sheet open, asked again after
      // anything that could open or close one. A popover says so with a
      // toggle event, which does not bubble but is heard on the way down.
      this.onMaybeCovered = () => requestAnimationFrame(() => this.paintCovered());
      for (const type of ['toggle', 'click', 'keyup']) document.addEventListener(type, this.onMaybeCovered, true);
      this.onOutside = (event) => {
        if (!event.composedPath().some((node) => node === this.recent || node === this.actions || node === this.titleButton || node?.classList?.contains?.('more'))) this.hideMenus();
      };
      this.shadowRoot.addEventListener('pointerdown', this.onOutside);

      this.bindDrag();
      this.bindResize();
      this.bindTray();
      this.onWindowResize = () => {
        this.applyWidth(this.readStoredWidth(), { persist: false });
        this.render();
      };
      addEventListener('resize', this.onWindowResize);

      api.conversations().then((list) => {
        for (const summary of list) this.summaries.set(summary.id, summary);
        this.showLauncherState();
        // Opened before the list arrived — handed a conversation by a link,
        // or open from the last visit — it could not tell then whether what
        // it is showing had finished unseen. Now it can: showing it is seeing it.
        const id = this.view.getAttribute('conversation');
        if (this.isOpen && id && this.summaries.get(id)?.needsReview) this.markSeen(id);
      }).catch(() => {});
      this.offSummaries = api.on('*', (summary) => {
        if (summary?.removed) {
          this.summaries.delete(summary.id);
          this.showLauncherState();
          return;
        }
        this.summaries.set(summary.id, summary);
        this.showLauncherState();
        if (summary.id === this.view.getAttribute('conversation')) this.showMeta(summary);
      });
      api.providers().then((providers) => {
        for (const provider of providers) this.labels.set(provider.id, provider);
        this.showMeta(this.meta);
      }).catch(() => {});

      // Handed a conversation, the drawer opens whether or not it was left open:
      // arriving at a document to watch something being built in it and finding
      // the panel shut is arriving at nothing.
      if (window.marbleShell?.layout) this.applyShell(window.marbleShell.layout);
      if (handed || (!this.shell && api.storage.get(api.here(OPEN_KEY)) === '1')) this.open({ animate: false });
      else this.render();
      this.unwatchUsage = watchUsage(this.usageEl);
      this.fillTray();
      // Scripts load in order and collab.js comes after this one, so its
      // registration lands on a tray that already exists. This is for the
      // other case — a drawer mounted late, or remounted — where whoever
      // asked first was told there was no tray.
      dispatchEvent(new CustomEvent('marble-tray:ready'));
    }

    disconnectedCallback() {
      this.unwatchTheme?.();
      this.unwatchTheme = null;
      removeEventListener('keydown', this.onKey, true);
      removeEventListener('marble:agent-open', this.onOpenRequest);
      removeEventListener('marble:agent-close', this.onCloseRequest);
      removeEventListener('marble-shell:layout', this.onShell);
      removeEventListener('marble:agent-settings-saved', this.onSettingsSaved);
      removeEventListener('marble-tray:register', this.onTrayRegister);
      removeEventListener('marble-tray:update', this.onTrayUpdate);
      removeEventListener('marble-tray:unregister', this.onTrayRemove);
      removeEventListener('marble:agent-context', this.onContext);
      clearTimeout(this.trayTimer);
      if (this.onCalm) removeEventListener('pointermove', this.onCalm, true);
      this.phone.removeEventListener('change', this.onViewport);
      this.offKeyboard?.();
      this.offKeyboard = null;
      this.view.removeEventListener('marble:agent-working-here', this.onWorkingHere);
      for (const type of ['toggle', 'click', 'keyup']) document.removeEventListener(type, this.onMaybeCovered, true);
      removeEventListener('resize', this.onWindowResize);
      this.offSummaries?.();
      this.unwatchUsage?.();
      this.cancelMotion?.();
      this.dock(false);
    }

    root(selector) {
      return this.shadowRoot.querySelector(selector);
    }

    /** On a phone, whether something of the page's is open over it that the
     *  corner button would sit on: an open popover or a modal dialog, in the
     *  page or one shadow root down (the shell's sheets). */
    paintCovered() {
      let covered = false;
      if (this.phone.matches) {
        const open = ':popover-open, dialog[open], [aria-modal="true"]';
        // The runtime's own layers (callout, marks, review) are popovers held
        // open for good, and let every touch through; they are not a menu.
        const shown = (el) => {
          if (el === this || this.contains(el) || !(el.checkVisibility?.() ?? true)) return false;
          const box = el.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && getComputedStyle(el).pointerEvents !== 'none';
        };
        const roots = [document, ...[...document.querySelectorAll('body > *')].map((el) => el !== this && el.shadowRoot).filter(Boolean)];
        try {
          covered = roots.some((root) => [...root.querySelectorAll(open)].some(shown));
        } catch { /* an engine without :popover-open */ }
      }
      this.classList.toggle('marble-covered', covered);
    }

    /** Showing a finished conversation is seeing it. Said aloud as well as
     *  filed, because a list that was read a moment before the host heard
     *  (the shell's Agents, runtime/shell.js) would otherwise go on calling
     *  it unread. */
    // ------------------------------------------------------------- views
    //
    // Other things the sidebar can show in place of the chat (Build mode's
    // marks, Pieces and History). Each is a node of its own, styled by the
    // CSS it brings, which is put in this shadow root once. The chat is the
    // view named 'chat' and is always there.

    addView(name, { node, css = '' } = {}) {
      if (!name || name === 'chat' || !node) return;
      if (!this.views.has(name) && css) {
        const style = document.createElement('style');
        style.dataset.view = name;
        style.textContent = css;
        this.shadowRoot.append(style);
      }
      node.dataset.view = name;
      node.hidden = this.viewName !== name;
      this.viewsEl.append(node);
      this.views.set(name, { node });
    }

    /** Show a view in the sidebar, open or not; 'chat' is the conversation. */
    showView(name) {
      const next = this.views.has(name) ? name : 'chat';
      const was = this.viewName;
      this.viewName = next;
      this.panel.dataset.view = next;
      for (const [key, view] of this.views) view.node.hidden = key !== next;
      const other = next !== 'chat';
      this.viewsEl.hidden = !other;
      for (const el of [this.bar, this.usageEl, this.where, this.view]) el.inert = other;
      if (other) this.hideMenus();
      else {
        const id = this.view.getAttribute('conversation');
        if (this.isOpen && id && this.summaries.get(id)?.needsReview) this.markSeen(id);
      }
      if (next !== was) this.announceView();
    }

    /** A view's button: shows the sidebar on that view, or puts the sidebar
     *  away when it is showing that view already. */
    toggleView(name) {
      const next = this.views.has(name) ? name : 'chat';
      if (this.isOpen && this.viewName === next) { this.close(); return false; }
      this.showView(next);
      if (!this.isOpen) this.open();
      else if (next === 'chat') this.view.focusInput();
      return true;
    }

    /** Which view is showing, and whether the sidebar is out: said whenever
     *  either changes. */
    announceView() {
      const key = `${this.viewName}:${this.isOpen}`;
      if (key === this.viewSaid) return;
      this.viewSaid = key;
      dispatchEvent(new CustomEvent('marble-agent:view', { detail: { view: this.viewName, shown: this.isOpen } }));
    }

    markSeen(id) {
      // Read only when it is the chat that is in view.
      if (this.viewName !== 'chat') return;
      this.api.markReviewed(id)
        .then(() => dispatchEvent(new CustomEvent('marble-agent:seen', { detail: { id } })))
        .catch(() => {});
    }

    // ---------------------------------------------------------- open, close

    open({ animate = true } = {}) {
      if (this.shell) {
        // Floating, a view brought out on purpose (Build mode's Marks, Pieces,
        // History) stays out until put away; the chat comes on reach.
        const hold = this.viewName !== 'chat';
        if (!this.shell.chat) window.marbleShell.setChat(true);
        else if (this.shell.chatShown === false) window.marbleShell.reveal('chat', { focus: !hold, hold });
        else this.view.focusInput();
        return;
      }
      this.isOpen = true;
      this.api.storage.set(this.api.here(OPEN_KEY), '1');
      this.animateTo(1, { animate });
      this.view.focusInput();
      const id = this.view.getAttribute('conversation');
      if (id && this.summaries.get(id)?.needsReview) this.markSeen(id);
    }

    close() {
      if (this.shell) {
        // On hover, closing puts the chat back at its edge; pinned, it
        // unpins it, which puts it there too. Put away on purpose, it slides
        // out at the pace it came in, not at a hand's leaving pace.
        this.closing = true;
        setTimeout(() => { this.closing = false; }, 0);
        if (window.marbleShell.autoHide) window.marbleShell.conceal('chat');
        else window.marbleShell.setChat(false);
        this.launcher.focus({ preventScroll: true });
        return;
      }
      this.isOpen = false;
      this.api.storage.set(this.api.here(OPEN_KEY), '0');
      this.hideMenus();
      this.animateTo(0);
      this.launcher.focus({ preventScroll: true });
    }

    /** The shell (runtime/shell.js) says where the chat sits while it is
     *  open: under its bar, docked in Fit or a card in Float, and shown or not
     *  by its chat button rather than by this panel's remembered state. Closing
     *  the shell takes the chat with it — App alone is the app, and the
     *  launcher is how the chat comes back by itself. */
    applyShell(layout) {
      const first = this.shellSeen !== true;
      this.shellSeen = true;
      const was = this.shell;
      this.shell = layout?.open ? layout : null;
      // A wider tree can leave less room for the chat than it had.
      if (this.shell && this.width > this.widthMax()) this.applyWidth(this.width);
      // In Float the chat is out only while the shell says it is reached for
      // (`chatShown`); in Fit, whenever it is on.
      const want = this.shell ? Boolean(this.shell.chat && this.shell.chatShown !== false) : was ? false : this.isOpen;
      if (want === this.isOpen) {
        if (want && layout?.focusChat) this.view.focusInput();
        this.render();
        return;
      }
      this.isOpen = want;
      if (!want) this.hideMenus();
      // The shell's panels and the page ease over 340ms; this spring is tuned
      // to land with them rather than a beat behind. A card on hover leaves
      // faster than it came, as the tree does: the hand has already gone.
      const away = !want && this.shell?.mode === 'float' && !this.closing;
      this.closing = false;
      this.animateTo(want ? 1 : 0, { animate: !first, response: want ? 0.25 : away ? 0.16 : 0.3 });
      if (want && !first) {
        // The caret goes in when the chat was asked for — the shell opening,
        // its button, a conversation opened — and never because a pointer
        // passing the edge brought it out.
        if (!was || layout.focusChat) this.view.focusInput();
        const id = this.view.getAttribute('conversation');
        if (id && this.summaries.get(id)?.needsReview) this.markSeen(id);
      }
    }

    animateTo(target, { animate = true, velocity = 0, response } = {}) {
      this.cancelMotion?.();
      this.cancelMotion = null;
      if (!animate || this.reduced.matches) {
        this.progress = target;
        this.render();
        return;
      }
      this.cancelMotion = spring({
        from: this.progress,
        to: target,
        velocity,
        ...(response ? { response } : {}),
        onFrame: (value) => {
          this.progress = value;
          this.render();
        },
        onDone: () => {
          this.cancelMotion = null;
        },
      });
      this.render();
    }

    render() {
      this.announceView();
      const phone = this.phone.matches;
      const p = Math.max(0, Math.min(1, this.progress));
      const visible = this.isOpen || p > 0.001;
      // A chat leaving with the shell leaves from where the shell had it, and
      // only takes its own place again once it is out of sight.
      if (this.shell && !phone) this.lastShell = this.shell;
      else if (!visible) this.lastShell = null;
      const shell = phone ? null : this.shell ?? (this.isOpen ? null : this.lastShell);
      const gap = shell?.mode === 'float' ? shell.gap : 0;
      this.panel.dataset.open = String(this.isOpen);
      this.panel.dataset.pinned = String(shell ? shell.mode === 'fit' : this.pinned && !phone);
      this.panel.toggleAttribute('data-glide', Boolean(this.wasInShell && shell && this.isOpen));
      this.wasInShell = Boolean(shell && this.isOpen);
      if (shell) this.panel.dataset.shell = shell.mode;
      else delete this.panel.dataset.shell;
      this.panel.style.top = shell ? `${shell.top}px` : '';
      this.panel.style.right = gap ? `${gap}px` : '';
      this.panel.style.bottom = gap ? `${gap}px` : '';
      this.panel.inert = !this.isOpen;
      this.panel.style.visibility = visible ? 'visible' : 'hidden';
      this.launcher.setAttribute('aria-expanded', String(this.isOpen));
      // Pages style off this (a reader hides the drawer until it is open).
      // It is in the page, so it is only touched when it changes: render()
      // runs on every frame of a slide, and each touch of the page
      // restyles it and wakes everything watching it.
      if ((this.getAttribute('data-open-state') === 'open') !== this.isOpen) {
        if (this.isOpen) this.setAttribute('data-open-state', 'open');
        else this.removeAttribute('data-open-state');
      }
      if (this.reduced.matches) {
        this.panel.style.transform = 'none';
        this.panel.style.opacity = this.isOpen ? '1' : '0';
      } else {
        this.panel.style.opacity = '';
        this.panel.style.transform = phone ? `translateY(${(1 - p) * 100}%)`
          : gap ? `translateX(calc(${(1 - p) * 100}% + ${(1 - p) * (gap + 24)}px))`
          : `translateX(${(1 - p) * 100}%)`;
      }
      this.pinButton.setAttribute('aria-pressed', String(this.pinned));
      this.panel.style.width = phone ? '' : `${this.width}px`;
      // On a phone the drawer is a full-screen sheet, which is what the phone
      // chrome was drawn for (the Agents page's): thumb-sized send and setup,
      // type a thumb reads, and the title left to this sheet's own bar. Only
      // ever set or taken off here, and only on a change: the conversation
      // moves its setup row between the bar and a sheet on every set.
      const chrome = this.view.getAttribute('data-chrome');
      if (phone && chrome !== 'phone') this.view.setAttribute('data-chrome', 'phone');
      else if (!phone && chrome === 'phone') this.view.removeAttribute('data-chrome');
      const docked = this.isOpen && !phone && (shell ? shell.mode === 'fit' : this.pinned);
      this.dock(docked, this.isOpen && !phone && !docked ? this.width + gap : 0);
      // Pinned, the page is still there to act on and the tray goes with it.
      // Over the page — the overlay, or the shell's card on hover — the panel
      // is where the chat is, and the launcher goes until it has gone: a
      // button beside the card is somewhere a hand on the card heads for, and
      // leaving the card for it puts the card away. It comes back in the
      // corner, never sliding there from beside the card.
      const away = !docked && (this.isOpen || (!phone && p > 0.05));
      if (this.tray.dataset.away === 'true' && !away) this.calmTray();
      this.tray.dataset.away = String(away);
      const inset = docked ? this.width : 0;
      this.tray.style.setProperty('--tray-inset', `${inset}px`);
      if (this.isOpen) this.setTray(false);
    }

    setPinned(pinned) {
      this.pinned = pinned;
      this.api.storage.set(PIN_KEY, pinned ? '1' : '0');
      this.applyWidth(this.readStoredWidth(), { persist: false });
      this.render();
    }

    widthKey() {
      return this.pinned || this.shell ? WIDTH_PINNED_KEY : WIDTH_OVERLAY_KEY;
    }

    widthMax() {
      // Inside the shell the tree takes its share of the window first.
      const side = this.shell?.side ?? 0;
      return Math.max(WIDTH_MIN, Math.min(Math.round(innerWidth * 0.72), innerWidth - 200 - side));
    }

    clampWidth(px) {
      const n = Number(px);
      if (!Number.isFinite(n)) return WIDTH;
      return Math.round(Math.min(this.widthMax(), Math.max(WIDTH_MIN, n)));
    }

    readStoredWidth() {
      const raw = Number(this.api.storage.get(this.widthKey()));
      if (!Number.isFinite(raw) || raw <= 0) return WIDTH;
      return raw;
    }

    applyWidth(px, { persist = false } = {}) {
      this.width = this.clampWidth(px);
      this.resizeEl.setAttribute('aria-valuenow', String(this.width));
      this.resizeEl.setAttribute('aria-valuemin', String(WIDTH_MIN));
      this.resizeEl.setAttribute('aria-valuemax', String(this.widthMax()));
      if (persist) this.api.storage.set(this.widthKey(), String(this.width));
    }

    /** Docking moves the page, which is the whole point of pinning — and is
     *  done with a transient stylesheet, so nothing about the document changes.
     *  A chat that floats over the page instead moves nothing, but says how
     *  much of the window's right side it covers (--marble-chat-cover), so a
     *  menu the page opens near that edge can open clear of it. */
    dock(on, cover = 0) {
      const existing = document.getElementById('marble-agent-dock');
      // The width is said as well as taken, so chrome that centres itself on
      // the page (Describe's toolbar) can centre on what is left of it.
      const css = on ? `html { margin-inline-end: ${this.width}px !important; --marble-dock-right: ${this.width}px; }`
        : cover ? `html { --marble-chat-cover: ${cover}px; }`
        : '';
      if (!css) {
        existing?.remove();
        return;
      }
      // Called on every frame of a slide: rewriting the same rule would
      // restyle the whole page each time.
      if (existing) {
        if (existing.textContent !== css) existing.textContent = css;
        return;
      }
      const style = document.createElement('style');
      style.id = 'marble-agent-dock';
      style.setAttribute('data-marble-transient', '');
      style.textContent = css;
      document.head.append(style);
    }

    // ---------------------------------------------------------------- tray

    /** A tool is a small named action that only appears when it applies. The
     *  drawer owns the tray; anything else that wants a slot in it — collab.js's
     *  work toggle, the callout's Point at something, Describe — asks by dispatching a *cancelable*
     *  `marble-tray:register`, and the tray answers by preventing it. An
     *  unanswered ask means there is no tray on this page (a page with
     *  `<meta name="marble-agent" content="custom">` mounts no drawer), and
     *  the asker is expected to draw its own affordance instead. */
    bindTray() {
      this.onTrayRegister = (event) => {
        if (!event.detail?.id) return;
        event.preventDefault();
        this.addTool(event.detail);
      };
      this.onTrayUpdate = (event) => {
        if (event.detail?.id) this.addTool(event.detail, { merge: true });
      };
      this.onTrayRemove = (event) => {
        const id = event.detail?.id;
        if (!id) return;
        this.toolSpecs.delete(id);
        this.fillTray();
      };
      addEventListener('marble-tray:register', this.onTrayRegister);
      addEventListener('marble-tray:update', this.onTrayUpdate);
      addEventListener('marble-tray:unregister', this.onTrayRemove);

      // Ask here summons the callout at the selection — a door ⌘J also
      // opens. It is in the tray only while there is a selection to hang it
      // on. New chat is the row nearest the hand: it is the one most used.
      // All agents left the tray in v4: the chat's More menu and the drive's
      // tree both open the Agents page, and the tray keeps to things to do.
      this.addTool({
        id: 'ask',
        order: 5,
        label: 'Ask here',
        key: '⌘J',
        icon: ICONS.ask,
        hidden: true,
        onSelect: () => {
          if (!dispatchEvent(new CustomEvent('marble-callout:summon', { cancelable: true }))) return;
          this.open();
        },
      });
      this.addTool({ id: 'new', order: 1, label: 'New chat', key: '⌘⇧O', icon: ICONS.plus, always: true, onSelect: () => this.startNew() });

      this.onContext = () => {
        const selected = this.api?.context?.().selection?.length ?? 0;
        this.addTool({ id: 'ask', hidden: !selected }, { merge: true });
      };
      addEventListener('marble:agent-context', this.onContext);
      this.onContext();

      const leave = () => {
        clearTimeout(this.trayTimer);
        this.trayCalm = false;
        this.trayTimer = setTimeout(() => this.setTray(false), 180);
      };
      // The gaps between the buttons do not take a pointer — the page under
      // them is still the page — so crossing one leaves the tray for a frame.
      // The delay is what makes the column one surface to the hand.
      // Opening asks for a moment's rest on it, so a pointer on its way to the
      // edge or the page's corner passes over the launcher and raises nothing;
      // a launcher that has just come back under a still pointer waits until
      // that pointer has left it once.
      this.tray.addEventListener('pointerenter', () => {
        if (this.trayCalm) return;
        if (this.trayOpen) { this.setTray(true); return; }
        clearTimeout(this.trayTimer);
        this.trayTimer = setTimeout(() => this.setTray(true), TRAY_REST);
      });
      this.tray.addEventListener('pointerleave', leave);
      // Keys open it; the focus a closing panel hands back to the launcher
      // does not, or putting the chat away would hang the menu up.
      this.tray.addEventListener('focusin', (event) => {
        if (event.target.matches?.(':focus-visible')) this.setTray(true);
      });
      this.tray.addEventListener('focusout', (event) => {
        if (!this.tray.contains(event.relatedTarget)) leave();
      });
    }

    addTool(spec, { merge = false } = {}) {
      const existing = this.toolSpecs.get(spec.id);
      const next = merge && existing ? { ...existing, ...spec } : { ...spec };
      // A selection change asks about Ask here on every keystroke. Answering
      // "same as before" by rebuilding the column would move DOM under a
      // hovering pointer for nothing.
      if (existing && Object.keys(next).every((key) => next[key] === existing[key])
        && Object.keys(existing).length === Object.keys(next).length) return;
      this.toolSpecs.set(spec.id, next);
      this.fillTray();
    }

    fillTray() {
      const wanted = [...this.toolSpecs.values()].sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
      for (const [id, el] of this.toolEls) {
        if (!this.toolSpecs.has(id)) { el.remove(); this.toolEls.delete(id); }
      }
      for (const spec of wanted) {
        let el = this.toolEls.get(spec.id);
        if (!el) {
          el = h('button', 'tool');
          el.type = 'button';
          el.dataset.tool = spec.id;
          el.append(h('span', 'tool-icon'), h('span', 'tool-label'), h('kbd', 'tool-key'));
          el.addEventListener('click', () => {
            this.setTray(false);
            this.toolSpecs.get(spec.id)?.onSelect?.();
          });
          this.toolEls.set(spec.id, el);
        }
        const icon = el.querySelector('.tool-icon');
        if (icon.dataset.icon !== spec.icon) {
          icon.dataset.icon = spec.icon ?? '';
          icon.innerHTML = spec.icon ?? '';
        }
        el.querySelector('.tool-label').textContent = spec.label ?? '';
        // The key that does the same, shown beside the words, so the key is
        // learned by using the row.
        el.querySelector('.tool-key').textContent = spec.key ?? '';
        el.setAttribute('aria-label', spec.label ?? '');
        if (spec.key) el.setAttribute('aria-keyshortcuts', spec.key.replace('⌘', 'Meta+').replace('⇧', 'Shift+'));
        else el.removeAttribute('aria-keyshortcuts');
        el.dataset.always = String(Boolean(spec.always));
        // Only a tool that says whether it is active is a toggle; the rest are
        // actions, and pressing an action is not a state to announce.
        if ('active' in spec) {
          el.dataset.active = String(Boolean(spec.active));
          el.setAttribute('aria-pressed', String(Boolean(spec.active)));
        }
        el.hidden = Boolean(spec.hidden);
        if (el.parentNode !== this.tools) this.tools.append(el);
      }
      const order = wanted.map((spec) => this.toolEls.get(spec.id));
      if (order.some((el, i) => this.tools.children[i] !== el)) this.tools.replaceChildren(...order);
      for (const el of this.toolEls.values()) el.tabIndex = this.trayOpen ? 0 : -1;
    }

    /** The launcher is back where a pointer may already be resting. Until
     *  that pointer moves somewhere else, hovering it is not a request. */
    calmTray() {
      this.trayCalm = true;
      removeEventListener('pointermove', this.onCalm, true);
      this.onCalm = (event) => {
        if (event.composedPath().includes(this.tray)) return;
        this.trayCalm = false;
        removeEventListener('pointermove', this.onCalm, true);
      };
      addEventListener('pointermove', this.onCalm, { capture: true, passive: true });
    }

    setTray(open) {
      clearTimeout(this.trayTimer);
      if (this.trayOpen === open) return;
      this.trayOpen = open;
      this.tray.dataset.open = String(open);
      for (const el of this.toolEls.values()) el.tabIndex = open ? 0 : -1;
    }

    // ---------------------------------------------------------- dragging

    bindDrag() {
      let drag = null;
      // A title click opens the recent menu; only the bar's empty space starts a drag.
      this.titleButton.addEventListener('pointerdown', (event) => event.stopPropagation());
      this.bar.addEventListener('pointerdown', (event) => {
        if (!this.isOpen || this.shell || event.button !== 0) return;
        if (event.composedPath().some((node) => TOOLS.has(node?.localName) && node !== this.titleButton)) return;
        drag = { id: event.pointerId, start: this.phone.matches ? event.clientY : event.clientX, moved: false, history: [] };
        this.bar.setPointerCapture(event.pointerId);
      });
      this.bar.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        const position = this.phone.matches ? event.clientY : event.clientX;
        const distance = position - drag.start;
        if (!drag.moved && Math.abs(distance) < 10) return;
        if (!drag.moved) {
          drag.moved = true;
          this.cancelMotion?.();
          this.cancelMotion = null;
        }
        const size = this.phone.matches ? innerHeight : this.width;
        // Past the open edge the sheet resists rather than stops.
        const offset = distance >= 0 ? distance : (distance * size * 0.55) / (size + 0.55 * Math.abs(distance)) ;
        this.progress = 1 - offset / size;
        drag.history.push({ position, t: event.timeStamp });
        if (drag.history.length > 5) drag.history.shift();
        this.render();
      });
      const release = (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        const current = drag;
        drag = null;
        if (!current.moved) return;
        // The click that ends a drag on the title is not a request for the menu.
        this.suppressClick = true;
        setTimeout(() => {
          this.suppressClick = false;
        }, 0);
        const size = this.phone.matches ? innerHeight : this.width;
        const [first, last] = [current.history[0], current.history.at(-1)];
        const velocity = first && last && last.t > first.t ? ((last.position - first.position) / (last.t - first.t)) * 1000 : 0;
        const offset = (1 - this.progress) * size;
        const resting = offset + project(velocity);
        if (resting > size / 2) {
          this.isOpen = false;
          this.api.storage.set(this.api.here(OPEN_KEY), '0');
          this.animateTo(0, { velocity: -velocity / size });
        } else {
          this.animateTo(1, { velocity: -velocity / size });
        }
      };
      this.bar.addEventListener('pointerup', release);
      this.bar.addEventListener('pointercancel', release);
      // A drag that ends on the title must not also open the recent menu.
      this.titleButton.addEventListener('click', (event) => {
        if (this.suppressClick) {
          event.stopImmediatePropagation();
          this.suppressClick = false;
        }
      }, true);
    }

    bindResize() {
      const handle = this.resizeEl;
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      this.applyWidth(this.width, { persist: false });
      let drag = null;
      handle.addEventListener('pointerdown', (event) => {
        if (!this.isOpen || this.phone.matches || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        drag = { id: event.pointerId, startX: event.clientX, startWidth: this.width };
        this.panel.dataset.resizing = 'true';
        handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        this.applyWidth(drag.startWidth - (event.clientX - drag.startX), { persist: false });
        this.render();
      });
      const stop = (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        drag = null;
        this.panel.dataset.resizing = 'false';
        this.applyWidth(this.width, { persist: true });
        this.render();
      };
      handle.addEventListener('pointerup', stop);
      handle.addEventListener('pointercancel', stop);
      handle.addEventListener('dblclick', (event) => {
        if (this.phone.matches) return;
        event.preventDefault();
        this.applyWidth(WIDTH, { persist: true });
        this.render();
      });
      handle.addEventListener('keydown', (event) => {
        if (this.phone.matches || !this.isOpen) return;
        const step = event.shiftKey ? 48 : 16;
        let next = null;
        if (event.key === 'ArrowLeft') next = this.width + step;
        else if (event.key === 'ArrowRight') next = this.width - step;
        else if (event.key === 'Home') next = WIDTH_MIN;
        else if (event.key === 'End') next = this.widthMax();
        else return;
        event.preventDefault();
        this.applyWidth(next, { persist: true });
        this.render();
      });
    }

    // ---------------------------------------------------------- content

    startNew({ keys = false } = {}) {
      this.hideMenus();
      if (keys && !this.isOpen) this.keepReturn();
      this.api.remember(null);
      this.view.removeAttribute('conversation');
      this.meta = null;
      this.showMeta(null);
      if (!this.isOpen) this.open();
      else this.view.focusInput();
    }

    /** ⌘⇧J. Inside the shell the chat is one of its sides, so this pins and
     *  unpins it, as ⌘⇧\ pins and unpins the tree; a chat out on hover is
     *  put back at its edge. Without the shell, the panel opens and closes.
     *  Put away by key, the caret goes back where it was before the chat
     *  took it, rather than to the launcher. */
    toggleChat() {
      // Out on another view (Build mode's Marks, Pieces, History): ⌘⇧J is the
      // way to the chat, not away from the sidebar.
      if (this.isOpen && this.viewName !== 'chat') {
        this.showView('chat');
        this.view.focusInput();
        return;
      }
      if (this.isOpen) {
        const back = this.returnTo;
        this.returnTo = null;
        let focused = document.activeElement;
        while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
        // Only a caret in the chat is handed back: one the person has since
        // put somewhere else on the page stays where they put it.
        let node = focused;
        while (node && node !== this) node = node.parentNode ?? node.host ?? null;
        const inChat = node === this;
        if (this.shell) {
          if (window.marbleShell.autoHide) window.marbleShell.conceal('chat');
          else window.marbleShell.setChat(false);
        } else {
          this.isOpen = false;
          this.api.storage.set(this.api.here(OPEN_KEY), '0');
          this.hideMenus();
          this.animateTo(0);
        }
        if (inChat) {
          focused?.blur?.();
          if (back?.isConnected) back.focus({ preventScroll: true });
        }
        return;
      }
      this.keepReturn();
      if (this.shell) {
        window.marbleShell.setChat(true);
        this.view.focusInput();
      } else this.open();
    }

    /** Where the caret was before a key brought the chat out. */
    keepReturn() {
      let focused = document.activeElement;
      while (focused?.shadowRoot?.activeElement && focused !== this) focused = focused.shadowRoot.activeElement;
      this.returnTo = focused && focused !== document.body && focused !== this ? focused : null;
    }

    switchTo(id) {
      this.hideMenus();
      if (this.view.getAttribute('conversation') === id) return;
      this.api.remember(id);
      this.view.setAttribute('conversation', id);
      if (this.summaries.get(id)?.needsReview && this.isOpen) this.markSeen(id);
    }

    showMeta(meta) {
      if (meta !== undefined) this.meta = meta;
      const current = this.meta && this.meta.id === this.view.getAttribute('conversation') ? this.meta : null;
      this.titleText.textContent = current?.title || (this.view.getAttribute('conversation') ? 'Conversation' : 'New conversation');
      this.providerEl.textContent = current ? this.labels.get(current.provider)?.label ?? current.provider : '';
    }

    showWhere(running) {
      const target = running?.turn ? running.target : null;
      const here = window.marble?.app;
      if (this.zoneUp) {
        this.where.hidden = true;
      } else if (target && target !== here) {
        this.where.textContent = `Viewing ${here} · editing ${target}`;
        this.where.hidden = false;
      } else {
        this.where.hidden = true;
      }
    }

    /** The launcher's one mark: the most pressing state among the chats.
     *  Needs you outranks working, which outranks a failure, which outranks
     *  something finished and unread. The chat showing in the panel is being
     *  read, so it is never unread. */
    showLauncherState() {
      const list = [...this.summaries.values()].filter((s) => !s.archived);
      const openId = this.isOpen ? this.view.getAttribute('conversation') : null;
      const states = new Set(list.map((s) => {
        const state = stateOf(s);
        return s.id === openId && (state === 'unseen' || state === 'failed') ? 'idle' : state;
      }));
      const state = ['waiting', 'working', 'failed', 'unseen'].find((one) => states.has(one)) ?? null;
      this.dot.hidden = !state;
      if (state) this.dot.dataset.state = state;
      else delete this.dot.dataset.state;
      const words = { waiting: 'an agent needs you', working: 'an agent is working', failed: 'a chat failed', unseen: 'a chat finished' };
      this.launcher.setAttribute('aria-label', state ? `Chat, ${words[state]}` : 'Chat');
    }

    // ---------------------------------------------------------- menus

    toggleMenu(menu, button, fill) {
      const opening = menu.hidden;
      this.hideMenus();
      if (!opening) return;
      // Hung from the bar wherever its foot is (a phone's bar is taller, for
      // the thumb), and never taller than the sheet has left under it: with a
      // keyboard up that is about half a phone, and a menu past it scrolled
      // its last rows in under the keys.
      const panel = this.panel.getBoundingClientRect();
      const top = Math.round(this.bar.getBoundingClientRect().bottom - panel.top + 4);
      menu.style.top = `${top}px`;
      menu.style.maxHeight = `${Math.max(160, Math.round(Math.min(panel.height * 0.6, panel.height - top - 12)))}px`;
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      fill();
    }

    hideMenus() {
      for (const [menu, button] of [[this.recent, this.titleButton], [this.actions, this.root('.more')]]) {
        menu.hidden = true;
        button.setAttribute('aria-expanded', 'false');
      }
    }

    item(menu, label, detail, onChoose) {
      const button = h('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.append(h('span', '', label));
      if (detail) button.append(h('small', '', detail));
      button.addEventListener('click', () => {
        this.hideMenus();
        onChoose();
      });
      menu.append(button);
      return button;
    }

    async fillRecent() {
      this.recent.replaceChildren(h('div', 'empty', 'Loading…'));
      let list = [];
      try {
        list = await this.api.conversations();
      } catch (err) {
        this.recent.replaceChildren(h('div', 'empty', err.message));
        return;
      }
      this.recent.replaceChildren();
      if (!list.length) this.recent.append(h('div', 'empty', 'No conversations yet.'));
      // Split in two: the agents working on this app first, in a segment of
      // their own, then every other chat with the document it is about.
      // Hovering one of this app's rows outlines its element on the page.
      const here = window.marble?.app ?? null;
      const inApp = here ? list.filter((s) => s.target === here).slice(0, 12) : [];
      const elsewhere = list.filter((s) => !inApp.includes(s)).slice(0, 20);
      let hidden = new Set();
      try { hidden = new Set(JSON.parse(localStorage.getItem(`marble-glints-hidden:${here}`) || '[]')); } catch { /* private mode */ }
      const word = (summary) => (summary.asking ? 'Needs you' : summary.status === 'running' ? 'Running' : summary.needsReview ? 'Needs review' : summary.activity || summary.status);
      // Which Claude account the chat last ran on, where the drive has more than one.
      const on = (summary) => (summary.accountUsedLabel ? `${summary.accountUsedLabel} · ` : '');
      const row = (summary, detail) => {
        this.summaries.set(summary.id, summary);
        // Choosing a chat is following it: its work may be drawn on the page.
        const item = this.item(this.recent, summary.title || 'New Chat', detail, () => {
          this.api.attend?.(summary.id);
          this.switchTo(summary.id);
        });
        if (summary.target === here) {
          const point = (on) => dispatchEvent(new CustomEvent('marble-glints:point', { detail: { id: on ? summary.id : null } }));
          item.addEventListener('pointerenter', () => point(true));
          item.addEventListener('pointerleave', () => point(false));
          item.addEventListener('click', () => point(false));
        }
        return item;
      };
      const seg = (label, note) => {
        const el = h('div', 'seg', label);
        if (note) el.append(h('small', '', note));
        this.recent.append(el);
      };
      if (inApp.length) {
        seg('In this app', document.title || here);
        for (const summary of inApp) {
          const item = row(summary, `${on(summary)}${hidden.has(summary.id) ? `${word(summary)} · Hidden` : word(summary)}`);
          item.classList.toggle('is-hidden', hidden.has(summary.id));
        }
        if (elsewhere.length) {
          this.recent.append(h('div', 'seg-rule'));
          seg('Elsewhere');
        }
      }
      for (const summary of elsewhere) {
        const provider = this.labels.get(summary.provider)?.label ?? summary.provider;
        const where = inApp.length && summary.target ? String(summary.target).split('/').pop() : provider;
        row(summary, `${where} · ${on(summary)}${word(summary)}`);
      }
      this.recent.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
    }

    async fillActions() {
      this.actions.replaceChildren();
      this.item(this.actions, 'Settings', 'Agent and model, keys, and what agents do on the page', () => {
        this.hideMenus();
        this.api.openSettings();
      });
      const id = this.view.getAttribute('conversation');
      const summary = id ? this.summaries.get(id) ?? this.meta : null;
      if (id) {
        for (const provider of this.labels.values()) {
          if (!provider.installed || !provider.signedIn || provider.id === summary?.provider) continue;
          this.item(this.actions, `Continue in ${provider.label}`, 'A new conversation that knows what happened here', async () => {
            try {
              const next = await this.api.handoff(id, provider.id);
              this.switchTo(next);
            } catch (err) {
              this.view.system(err.message, true);
            }
          });
        }
        this.item(this.actions, 'Archive conversation', 'Hidden from the list; nothing is deleted', async () => {
          try {
            await this.api.archive(id, true);
            const remaining = (await this.api.conversations()).filter((item) => item.id !== id);
            if (remaining[0]) this.switchTo(remaining[0].id);
            else this.startNew();
          } catch (err) {
            this.view.system(err.message, true);
          }
        });
      }
      try {
        const docs = await window.marble.docs();
        const agents = docs.map((doc) => doc.path ?? doc.name).find((at) => at === 'Agents' || at === 'Apps/Agents');
        if (agents) {
          this.item(this.actions, 'Open Agents', 'Every conversation, as a list or a board', () => {
            location.href = window.marble.href(agents);
          });
        }
      } catch {
        // No listing, no link.
      }
    }
  }

  customElements.define('marble-agent-drawer', MarbleAgentDrawer);

  // ------------------------------------------------------------ mounting

  const mountSettings = () => {
    if (document.querySelector('marble-agent-settings')) return;
    const el = document.createElement('marble-agent-settings');
    el.setAttribute('data-marble-transient', '');
    el.setAttribute('data-open', 'false');
    document.body.append(el);
  };

  // ⌘⇧O is New chat, the chord the CLI and the desktop app use. On a page
  // with the drawer, the drawer answers it (MarbleAgentDrawer.onKey): the
  // side chat opens on a new conversation, wherever you are. The Agents page
  // has no drawer and answers it in its own script, where the Focus stage and
  // the folders are in scope; this is the fallback for a page with no drawer
  // whose script predates that, and it presses the page's own New chat
  // button so both routes do exactly the same thing. A page that has the
  // chord says so in `marbleAgentNewChatKey`, and then nothing here fires.
  // Never the Drive's New: that makes a document, not a chat.
  let newChatKeyBound = false;
  const bindNewChatKey = () => {
    if (newChatKeyBound) return;
    newChatKeyBound = true;
    addEventListener('keydown', (event) => {
      if (window.marbleAgentNewChatKey || event.defaultPrevented) return;
      if (document.querySelector('marble-agent-drawer')) return;
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.repeat) return;
      if (event.code !== 'KeyO' && String(event.key).toLowerCase() !== 'o') return;
      if (!document.querySelector('meta[name="marble-agent"][content="custom"]')) return;
      const button = document.querySelector('header.topbar .new, header [data-cmd="new"]');
      if (!button) return;
      event.preventDefault();
      button.click();
    });
  };

  // Every page, the Agents page too: a visit can begin on any of them, and
  // the connect sheet waits for its events on every top-level page.
  const mountSetup = () => {
    if (window.top !== window || document.querySelector('marble-agent-setup')) return;
    const el = document.createElement('marble-agent-setup');
    el.setAttribute('data-marble-transient', '');
    document.body.append(el);
  };

  const mount = () => {
    mountSettings();
    mountSetup();
    const pageUsage = document.querySelector('header.topbar > .usage');
    if (pageUsage) watchUsage(pageUsage);
    bindNewChatKey();
    if (document.querySelector('meta[name="marble-agent"][content="custom"]')) return;
    if (document.querySelector('marble-agent-drawer')) return;
    const drawer = document.createElement('marble-agent-drawer');
    drawer.setAttribute('data-marble-transient', '');
    document.body.append(drawer);
  };

  const buildAskCard = (event, submit) => MarbleConversation.prototype.buildAskCard(event, submit);
  window.marbleAgentUI = { stateOf, STATE_CSS, renderText, spring, project, TOKENS, watchPageTheme, keepKeys, buildAskCard, ASK_CSS, conversationTags, eventBelongsToConversation, askResponse, TAG_CSS, fillMeters, usageAvailable, usageTone, formatReset, formatAsOf, USAGE_CSS, pageTheme, applyPageTheme, fillRadios, fitPicker, fitPresets, sortProviders };
  Object.assign(window.marbleAgentUI, { collapseToolRows, toolShortName, toolLabel, WORK_VIEW_CSS });

  if (window.marble?.agent) mount();
  else addEventListener('marble:agent', mount, { once: true });
})();

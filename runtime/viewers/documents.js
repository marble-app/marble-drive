// Things to read: PDFs, word-processor files, slides, books and comics.
import { LIB, clean, colour, esc, isDark, kids, latin1, lib, openZip, parseXml, plain, plural, tags } from './kit.js';

// --------------------------------------------------------------------- PDF

let pdfjs = null;
async function pdfLib() {
  if (!pdfjs) {
    pdfjs = await lib('pdf/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = `${LIB}pdf/pdf.worker.mjs`;
    globalThis.pdfjsLib = pdfjs; // the viewer half looks for the first half here
  }
  return pdfjs;
}
const PDF = { cMapUrl: `${LIB}pdf/cmaps/`, cMapPacked: true, standardFontDataUrl: `${LIB}pdf/standard_fonts/`, wasmUrl: `${LIB}pdf/wasm/`, iccUrl: `${LIB}pdf/iccs/`, isEvalSupported: false, enableScripting: false };

export async function openPdf(data) {
  const p = await pdfLib();
  return p.getDocument({ data, ...PDF }).promise;
}

export async function pdf(box, ctx) {
  const { el } = ctx;
  const p = await pdfLib();
  const viewerLib = await lib('pdf/pdf_viewer.mjs');
  if (!document.getElementById('pdf-css')) await new Promise((done) => { const l = el('link', { id: 'pdf-css', rel: 'stylesheet', href: `${LIB}pdf/pdf_viewer.css`, onload: done, onerror: done }); document.head.append(l); });
  const task = p.getDocument({ ...(ctx.blob ? { data: await ctx.src.bytes() } : { url: ctx.url }), ...PDF });
  ctx.onClose(() => task.destroy());
  let wrong = false;
  task.onPassword = (answer, reason) => {
    wrong = reason === p.PasswordResponses.INCORRECT_PASSWORD;
    const input = el('input', { type: 'password', autocomplete: 'off', placeholder: 'Password', 'aria-label': 'Password' });
    lock.replaceChildren(el('strong', { text: 'This PDF has a password' }), el('label', { class: 'field' }, input), el('button', { type: 'submit', class: 'btn-fill' }, 'Open'), wrong ? el('p', { class: 'fa-bad', role: 'alert', text: 'That password did not open it.' }) : '');
    lock.onsubmit = (e) => { e.preventDefault(); answer(input.value); };
    lock.hidden = false;
    input.focus();
    asked();
  };
  const lock = el('form', { class: 'ar-lock', hidden: true });
  let asked;
  const locked = new Promise((done) => { asked = done; });

  const inner = el('div', { class: 'pdfViewer' });
  const container = el('div', { class: 'pd-scroll', tabindex: '0', 'aria-label': ctx.name }, inner);
  const bus = new viewerLib.EventBus();
  const links = new viewerLib.PDFLinkService({ eventBus: bus, externalLinkTarget: 2, externalLinkRel: 'noopener noreferrer' });
  const finder = new viewerLib.PDFFindController({ eventBus: bus, linkService: links });
  const page = el('input', { type: 'text', inputmode: 'numeric', class: 'fa-num', 'aria-label': 'Page', value: '1' });
  const of = ctx.count();
  const zoom = ctx.choose([['page-width', 'Fit width'], ['page-fit', 'Fit page'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.25', '125%'], ['1.5', '150%'], ['2', '200%'], ['3', '300%'], ['4', '400%']], 'page-width', (v) => { view.currentScaleValue = v; }, 'Zoom');
  const found = ctx.count();
  const search = (type = '', back = false) => bus.dispatch('find', { source: search, type, query: input.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: back, matchDiacritics: false });
  const find = ctx.find('Find in this PDF', () => search());
  const input = find.querySelector('input');
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search('again', e.shiftKey); } });
  const outline = el('nav', { class: 'pd-outline', 'aria-label': 'Contents', hidden: true });
  const contents = el('button', { type: 'button', class: 'btn-quiet', hidden: true, 'aria-expanded': 'false', onclick: () => { outline.hidden = !outline.hidden; contents.setAttribute('aria-expanded', String(!outline.hidden)); } }, 'Contents');
  const stage = el('div', { class: 'pd-stage' }, container);
  box.append(ctx.bar(contents, page, of, ctx.grow(), find, found, zoom), lock, el('div', { class: 'pd' }, outline, stage));

  let view = null;
  const ready = task.promise.then(async (doc) => {
    lock.hidden = true;
    of.textContent = `of ${doc.numPages.toLocaleString()}`;
    view = new viewerLib.PDFViewer({ container, viewer: inner, eventBus: bus, linkService: links, findController: finder, imageResourcesPath: `${LIB}pdf/images/`, annotationEditorMode: -1, maxCanvasPixels: 2 ** 25 });
    links.setViewer(view);
    let started = false;
    const start = () => { if (started || !container.offsetParent || !view.pagesCount) return; started = true; view.currentScaleValue = 'page-width'; const at = Number(/page=(\d+)/.exec(location.hash)?.[1]); if (at) view.currentPageNumber = at; };
    bus.on('pagesinit', start);
    bus.on('pagechanging', (e) => { if (document.activeElement !== page) page.value = e.pageNumber; });
    const say = ({ matchesCount: m }) => { found.textContent = !input.value ? '' : m?.total ? `${m.current} of ${m.total}` : 'Not found'; };
    bus.on('updatefindmatchescount', say);
    bus.on('updatefindcontrolstate', say);
    view.setDocument(doc);
    links.setDocument(doc);
    page.addEventListener('change', () => { const n = Math.round(Number(page.value)); if (n >= 1 && n <= doc.numPages) view.currentPageNumber = n; else page.value = view.currentPageNumber; });
    const refit = new ResizeObserver(() => { start(); if (started && ['page-width', 'page-fit'].includes(zoom.value)) view.currentScaleValue = zoom.value; });
    refit.observe(container);
    ctx.onClose(() => refit.disconnect());
    const items = await doc.getOutline().catch(() => null);
    if (items?.length) {
      contents.hidden = false;
      const add = (list, depth) => { for (const it of list) { outline.append(el('button', { type: 'button', style: `--d:${depth}`, onclick: () => links.goToDestination(it.dest) }, it.title)); if (it.items?.length && depth < 3) add(it.items, depth + 1); } };
      add(items, 0);
    }
  });
  await Promise.race([ready, locked]);
  ready.catch((err) => box.replaceChildren(ctx.empty('This PDF could not be read', err.message)));
}

// ------------------------------------------------------------ Word, and kin

const paper = (ctx, html) => ctx.el('div', { class: 'dc' }, ctx.el('article', { class: 'md dc-page', html }));
const words = (n) => plural(n, 'word');
const countWords = (node) => ([...node.querySelectorAll('style')].reduce((s, x) => s.replace(x.textContent, ''), node.textContent).match(/[\p{L}\p{N}]+(['’-][\p{L}\p{N}]+)*/gu) ?? []).length;

export async function docx(box, ctx) {
  const { renderAsync } = await lib('docx.js');
  const holder = ctx.el('div', { class: 'dc dc-word' });
  const narrow = innerWidth < 720;
  await renderAsync(await ctx.src.blob(), holder, holder, { className: 'docx', inWrapper: true, ignoreWidth: narrow, ignoreHeight: narrow, breakPages: true, ignoreLastRenderedPageBreak: false, experimental: true, useBase64URL: true, renderComments: false, renderAltChunks: false });
  for (const a of holder.querySelectorAll('a[href]')) if (!a.getAttribute('href').startsWith('#')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  const pages = holder.querySelectorAll('section.docx').length;
  box.append(ctx.bar(ctx.count([words(countWords(holder)), !narrow && pages > 1 ? plural(pages, 'page') : ''].filter(Boolean).join(', '))), holder);
}

/** The streams inside an Office file of before 2007. */
async function streams(ctx) {
  const { CFB } = await lib('xlsx.js');
  const cfb = CFB.read(await ctx.src.bytes(), { type: 'array' });
  return (name) => { const s = CFB.find(cfb, name); return s?.content ? Uint8Array.from(s.content) : null; };
}

export async function doc(box, ctx) {
  const stream = await streams(ctx);
  const main = stream('WordDocument');
  if (!main) throw new Error('no document inside');
  const d = new DataView(main.buffer);
  const flags = d.getUint16(0x0a, true);
  if (flags & 0x0100) throw plain('This document has a password. Open it in Word and save a copy without one to read it here.');
  const table = stream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw plain('This document is from Word 95 or before. Save it as .docx to read it here.');
  const t = new DataView(table.buffer);
  let p = d.getUint32(0x01a2, true);
  const end = p + d.getUint32(0x01a6, true);
  let text = '';
  while (p < end) {
    if (table[p] === 1) { p += 3 + t.getUint16(p + 1, true); continue; }
    if (table[p] !== 2) break;
    const n = (t.getUint32(p + 1, true) - 4) / 12;
    const cps = p + 5;
    const pcds = cps + (n + 1) * 4;
    for (let i = 0; i < n; i++) {
      const chars = t.getUint32(cps + (i + 1) * 4, true) - t.getUint32(cps + i * 4, true);
      const fc = t.getUint32(pcds + i * 8 + 2, true);
      const packed = fc & 0x40000000;
      const from = packed ? (fc & 0x3fffffff) / 2 : fc;
      text += new TextDecoder(packed ? 'windows-1252' : 'utf-16le').decode(main.subarray(from, from + chars * (packed ? 1 : 2)));
    }
    break;
  }
  text = text.slice(0, d.getUint32(0x4c, true));
  // A field is its code, then what it shows: \x13 code \x14 shown \x15.
  text = text.replace(/\x13[^\x13\x14\x15]*\x14/g, '').replace(/\x13[^\x13\x14\x15]*\x15/g, '').replace(/[\x01-\x06\x08\x0e-\x1f]/g, (c) => (c === '\x1e' ? '-' : ''));
  let html = '';
  let cells = [];
  let table_ = '';
  for (const para of text.split(/(?<=[\r\x07\x0c])/)) {
    const stop = para.at(-1);
    const line = esc(para.replace(/[\r\x07\x0c]$/, '')).replaceAll('\x0b', '<br>');
    if (stop === '\x07') {
      if (!line && cells.length) { table_ += `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`; cells = []; } else cells.push(line);
      continue;
    }
    if (table_) { html += `<table>${table_}</table>`; table_ = ''; }
    if (line.trim()) html += `<p>${line}</p>`;
    if (stop === '\x0c') html += '<hr>';
  }
  if (table_) html += `<table>${table_}</table>`;
  const page = paper(ctx, html);
  box.append(ctx.note('An older Word file: its words and tables are here, without pictures or styling.'), page);
}

/** What one ODF style asks for, as CSS. */
function odfStyles(...docs) {
  const by = new Map();
  for (const d of docs) for (const s of d ? tags(d, 'style') : []) {
    const css = [];
    const t = kids(s, 'text-properties')[0];
    const p = kids(s, 'paragraph-properties')[0];
    const a = (n, k) => [...(n?.attributes ?? [])].find((x) => x.localName === k)?.value;
    if (t) {
      if (a(t, 'font-weight') === 'bold') css.push('font-weight:600');
      if (a(t, 'font-style') === 'italic') css.push('font-style:italic');
      if (a(t, 'text-underline-style') && a(t, 'text-underline-style') !== 'none') css.push('text-decoration:underline');
      if (a(t, 'text-line-through-style') && a(t, 'text-line-through-style') !== 'none') css.push('text-decoration:line-through');
      if (/^(super|sub)/.test(a(t, 'text-position') ?? '')) css.push(`vertical-align:${a(t, 'text-position').startsWith('super') ? 'super' : 'sub'};font-size:.75em`);
      if (/^#[0-9a-f]{6}$/i.test(a(t, 'color') ?? '') && a(t, 'color') !== '#000000') css.push(`color:${a(t, 'color')}`);
      if (/^#[0-9a-f]{6}$/i.test(a(t, 'background-color') ?? '')) css.push(`background:${a(t, 'background-color')}`);
      if (/^[\d.]+pt$/.test(a(t, 'font-size') ?? '')) css.push(`--pt:${parseFloat(a(t, 'font-size'))}`);
    }
    const align = a(p, 'text-align');
    if (align) css.push(`text-align:${{ start: 'left', end: 'right' }[align] ?? align.replace(/[^a-z]/g, '')}`);
    by.set(a(s, 'name'), { css: css.join(';'), parent: a(s, 'parent-style-name'), graphic: kids(s, 'graphic-properties')[0], drawing: kids(s, 'drawing-page-properties')[0] });
  }
  return (name) => { let out = ''; for (let at = by.get(name), n = 0; at && n < 6; at = by.get(at.parent), n++) out = `${at.css};${out}`; return out.replace(/^;+|;+$/g, ''); };
}
const attr = (n, k) => [...n.attributes].find((x) => x.localName === k)?.value ?? '';

/** The flow of an ODF text as HTML. `picture(href)` answers with an address. */
function odfHtml(root, style, picture) {
  const one = (n) => {
    if (n.nodeType === 3) return esc(n.data);
    if (n.nodeType !== 1) return '';
    const all = () => [...n.childNodes].map(one).join('');
    const css = style(attr(n, 'style-name')).replace(/--pt:[\d.]+;?/g, '');
    const st = css ? ` style="${esc(css)}"` : '';
    switch (n.localName) {
      case 'h': { const l = Math.min(6, Number(attr(n, 'outline-level')) || 1); return `<h${l}${st}>${all()}</h${l}>`; }
      case 'p': return `<p${st}>${all() || '<br>'}</p>`;
      case 'span': return `<span${st}>${all()}</span>`;
      case 'a': return `<a href="${esc(attr(n, 'href'))}" target="_blank" rel="noopener noreferrer">${all()}</a>`;
      case 'list': return `<ul>${all()}</ul>`;
      case 'list-item': return `<li>${all()}</li>`;
      case 'table': return `<table>${all()}</table>`;
      case 'table-row': return `<tr>${all()}</tr>`;
      case 'table-cell': return `<td colspan="${Number(attr(n, 'number-columns-spanned')) || 1}" rowspan="${Number(attr(n, 'number-rows-spanned')) || 1}">${all()}</td>`;
      case 's': return ' '.repeat(Number(attr(n, 'c')) || 1);
      case 'tab': return '\u2003';
      case 'line-break': return '<br>';
      case 'image': { const src = picture(n); return src ? `<img src="${esc(src)}" alt="">` : ''; }
      case 'note': return `<small> (${[...tags(n, 'note-body')].map((b) => b.textContent.trim()).join(' ')})</small>`;
      case 'tracked-changes': case 'annotation': case 'sequence-decls': case 'forms': case 'covered-table-cell': case 'object': case 'desc': case 'title': return '';
      default: return all();
    }
  };
  return one(root);
}

async function odf(ctx) {
  const head = await ctx.src.range(0, 2);
  if (head[0] !== 0x50) { const x = parseXml(await ctx.words()); return { content: x, styles: x, picture: (n) => { const b = tags(n, 'binary-data')[0]?.textContent.replace(/\s/g, ''); return b && `data:image/png;base64,${b}`; } }; }
  const zip = await openZip(ctx.src);
  const [content, styles] = await Promise.all([zip.xml('content.xml'), zip.xml('styles.xml')]);
  if (!content) throw new Error('no content in it');
  const urls = new Map();
  for (const n of tags(content, 'image').concat(styles ? tags(styles, 'image') : [])) {
    const href = attr(n, 'href').replace(/^\.\//, '');
    if (zip.has(href) && !urls.has(href)) { const url = URL.createObjectURL(await zip.blob(href)); urls.set(href, url); ctx.onClose(() => URL.revokeObjectURL(url)); }
  }
  return { content, styles, picture: (n) => urls.get(attr(n, 'href').replace(/^\.\//, '')) };
}
const SAFE = { ADD_ATTR: ['target'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|blob:|data:image\/|#)/i };

export async function odt(box, ctx) {
  const { content, styles, picture } = await odf(ctx);
  const body = tags(content, 'text').find((n) => n.parentNode?.localName === 'body');
  if (!body) throw new Error('no text in it');
  const page = paper(ctx, clean(odfHtml(body, odfStyles(styles, content), picture), SAFE));
  box.append(ctx.bar(ctx.count(words(countWords(page)))), page);
}

export async function rtf(box, ctx) {
  const raw = latin1(await ctx.src.bytes());
  if (!raw.startsWith('{\\rtf')) { box.append(ctx.sourceView(await ctx.words(), '', { wrap: true })); return; }
  const decoder = new TextDecoder(({ 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 1361: 'euc-kr', 65001: 'utf-8', 10000: 'macintosh' })[/\\ansicpg(\d+)/.exec(raw)?.[1]] ?? `windows-${/\\ansicpg(125\d)/.exec(raw)?.[1] ?? 1252}`);
  const colours = [...(/\{\\colortbl([^}]*)\}/.exec(raw)?.[1] ?? '').split(';')].map((c) => { const m = /\\red(\d+)\\green(\d+)\\blue(\d+)/.exec(c); return m && `rgb(${m[1]},${m[2]},${m[3]})`; });
  const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'fldinst', 'pntext', 'bkmkstart', 'bkmkend', 'objdata', 'nonshppict', 'filetbl']);
  let st = { b: 0, i: 0, ul: 0, strike: 0, cf: 0, fs: 24, sup: 0, sub: 0, skip: false, uc: 1, pict: null };
  const stack = [];
  const out = [];
  let para = '';
  let align = '';
  let cells = [];
  let rows = '';
  let hexes = [];
  let ignore = 0;
  const flushHex = () => { if (hexes.length) { const s = decoder.decode(new Uint8Array(hexes)); hexes = []; put(s); } };
  const put = (s) => {
    if (st.skip || !s) return;
    const css = [st.b && 'font-weight:600', st.i && 'font-style:italic', st.ul && 'text-decoration:underline', st.strike && 'text-decoration:line-through', st.cf && colours[st.cf] && colours[st.cf] !== 'rgb(0,0,0)' && `color:${colours[st.cf]}`, st.fs !== 24 && `font-size:${Math.max(0.7, Math.min(3, st.fs / 24)).toFixed(2)}em`, st.sup && 'vertical-align:super', st.sub && 'vertical-align:sub'].filter(Boolean).join(';');
    para += css ? `<span style="${css}">${esc(s)}</span>` : esc(s);
  };
  const endRows = () => { if (rows) { out.push(`<table>${rows}</table>`); rows = ''; } };
  const endPara = () => { if (cells.length) { para += '<br>'; return; } endRows(); out.push(`<p${align ? ` style="text-align:${align}"` : ''}>${para || '<br>'}</p>`); para = ''; };
  const re = /\\'([0-9a-fA-F]{2})|\\([a-zA-Z]+)(-?\d+)? ?|\\([^a-zA-Z])|([{}])|([^\\{}]+)/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    const [, hex, word, num, sym, brace, text] = m;
    if (hex !== undefined) { if (ignore > 0) ignore--; else if (!st.skip) hexes.push(parseInt(hex, 16)); continue; }
    if (text !== undefined && st.pict) { st.pict.hex += text.replace(/[^0-9a-fA-F]/g, ''); continue; }
    if (text === undefined || text.replace(/[\r\n]/g, '')) flushHex();
    if (brace === '{') { stack.push(st); st = { ...st, pict: null }; } else if (brace === '}') {
      if (st.pict?.type && !st.skip) para += `<img alt="" src="data:${st.pict.type};base64,${btoa((st.pict.hex.match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join(''))}">`;
      st = stack.pop() ?? st;
    } else if (text !== undefined) { let t = text.replace(/[\r\n]/g, ''); if (ignore > 0) { const n = Math.min(ignore, t.length); t = t.slice(n); ignore -= n; } put(t); } else if (sym !== undefined) {
      if (sym === '*') st.skip = true; else if (sym === '~') put('\u00a0'); else if (sym === '_') put('-'); else if ('\\{}'.includes(sym)) put(sym); else if (sym === '\n' || sym === '\r') { if (!st.skip) endPara(); }
    } else if (word) {
      const n = num === undefined ? 1 : Number(num);
      if (SKIP.has(word)) st.skip = true;
      else if (word === 'shppict') st.skip = false;
      else if (word === 'pict') st.pict = { hex: '', type: null };
      else if (word === 'pngblip') st.pict && (st.pict.type = 'image/png');
      else if (word === 'jpegblip') st.pict && (st.pict.type = 'image/jpeg');
      else if (word === 'bin') re.lastIndex += n;
      else if (['b', 'i', 'ul', 'strike', 'cf', 'fs'].includes(word)) st[word] = n;
      else if (word === 'ulnone') st.ul = 0;
      else if (word === 'super') st.sup = 1; else if (word === 'sub') st.sub = 1; else if (word === 'nosupersub') st.sup = st.sub = 0;
      else if (word === 'plain') Object.assign(st, { b: 0, i: 0, ul: 0, strike: 0, cf: 0, fs: 24, sup: 0, sub: 0 });
      else if (word === 'uc') st.uc = n;
      else if (word === 'u') { put(String.fromCharCode(n < 0 ? n + 65536 : n)); ignore = st.uc; } else if (st.skip) continue;
      else if (word === 'par' || word === 'sect') endPara();
      else if (word === 'pard') align = '';
      else if (word === 'qc') align = 'center'; else if (word === 'qr') align = 'right'; else if (word === 'qj') align = 'justify'; else if (word === 'ql') align = '';
      else if (word === 'line') para += '<br>'; else if (word === 'tab') put('\u2003');
      else if (word === 'page') { endPara(); out.push('<hr>'); } else if (word === 'cell') { cells.push(para); para = ''; } else if (word === 'row') { rows += `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`; cells = []; para = ''; } else put({ emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: '\u2003', enspace: '\u2002' }[word]);
    }
  }
  flushHex();
  if (para) endPara();
  endRows();
  const page = paper(ctx, clean(out.join(''), SAFE));
  box.append(ctx.bar(ctx.count(words(countWords(page)))), page);
}

/** Pages and Keynote keep their pages in a format only they read, and a
 *  picture or a PDF of them beside it. */
export async function iwork(box, ctx) {
  const zip = await openZip(ctx.src);
  const whole = zip.entries.find((e) => /QuickLook\/Preview\.pdf$/i.test(e.name));
  if (whole) return pdf(box, { ...ctx, blob: true, src: { bytes: () => zip.bytes(whole) } });
  const pic = ['preview.jpg', 'preview-web.jpg', 'QuickLook/Thumbnail.jpg', 'preview-micro.jpg'].find((n) => zip.has(n));
  if (!pic) throw plain('This file has no preview saved in it. Export it as PDF to read it here.');
  const url = URL.createObjectURL(await zip.blob(pic));
  ctx.onClose(() => URL.revokeObjectURL(url));
  const app = ctx.ext === 'key' ? 'Keynote' : 'Pages';
  box.append(ctx.note(`The first page, from the preview ${app} saves. Export the file as PDF to read all of it here.`), ctx.el('div', { class: 'dc' }, ctx.el('img', { class: 'dc-shot', src: url, alt: `The first page of ${ctx.name}` })));
}

// ------------------------------------------------------------------ slides

export async function slides(box, ctx) {
  const { el } = ctx;
  if (!ctx.path) throw plain('Put this PowerPoint in the drive to see its slides.');
  const r = await fetch(`/drive/slides-preview?path=${encodeURIComponent(ctx.path)}`);
  const deck = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(deck.error ?? 'its slides could not be read');
  const from = new DOMParser().parseFromString(deck.source, 'text/html');
  const faces = [...from.querySelectorAll('.slides > .slide > .frame > .face')];
  const css = [...from.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  const root = [...from.documentElement.attributes].filter((a) => a.name.startsWith('data-') || a.name === 'style').map((a) => `${a.name}="${esc(a.value)}"`).join(' ');
  // The deck's own styles draw its slides, in a frame of their own with
  // nothing that runs, so they and this page leave each other alone.
  const srcdoc = `<!doctype html><html ${root}><head><meta charset="utf-8"><style>${css}</style><style>
    html,body{margin:0;background:transparent!important;min-height:0;height:auto}
    ol{list-style:none;margin:0;padding:1.25rem 1.25rem 3rem;display:grid;gap:1.5rem;justify-items:center}
    li{width:100%;max-width:960px;position:relative}
    li>b{position:absolute;right:calc(100% + .75rem);top:.25rem;font:500 12px system-ui,sans-serif;color:GrayText}
    @media(max-width:1060px){li>b{display:none}}
    .face{pointer-events:auto}
  </style></head><body><main><ol class="slides">${faces.map((f, i) => `<li class="slide"><b>${i + 1}</b><div class="frame">${clean(f.outerHTML, { ADD_ATTR: ['style'], ALLOWED_URI_REGEXP: SAFE.ALLOWED_URI_REGEXP })}</div></li>`).join('')}</ol></main></body></html>`;
  const frame = el('iframe', { class: 'sl-frame', title: ctx.name, sandbox: 'allow-same-origin allow-popups', srcdoc });
  const make = el('button', { type: 'button', class: 'btn-line', onclick: async () => {
    make.disabled = true;
    make.textContent = 'Making the deck…';
    const a = await fetch('/drive/slides-from', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: ctx.path, keep: true }) });
    const made = await a.json().catch(() => ({}));
    if (a.ok) make.replaceWith(el('a', { class: 'btn-line', href: made.href }, 'Open the deck'));
    else { make.disabled = false; make.textContent = 'Make an editable deck'; ctx.showNote(`No deck was made: ${made.error ?? 'the drive did not answer'}.`, [], 'danger'); }
  } }, 'Make an editable deck');
  box.append(ctx.bar(ctx.count(plural(deck.slides, 'slide')), ctx.grow(), make), frame);
}

export async function odp(box, ctx) {
  const { content, styles, picture } = await odf(ctx);
  const style = odfStyles(styles, content);
  const cm = (v) => { const m = /^(-?[\d.]+)(cm|mm|in|pt|px)?$/.exec(v ?? ''); return m ? Number(m[1]) * ({ cm: 1, mm: 0.1, in: 2.54, pt: 0.03528, px: 0.02646 }[m[2]] ?? 1) : 0; };
  const layout = styles && tags(styles, 'page-layout-properties').find((n) => cm(attr(n, 'page-width')) > 10);
  const [W, H] = layout ? [cm(attr(layout, 'page-width')), cm(attr(layout, 'page-height'))] : [28, 21];
  const pages = tags(content, 'page').filter((n) => n.parentNode?.localName === 'presentation');
  const out = pages.map((page) => {
    const parts = [...page.children].filter((n) => ['frame', 'custom-shape', 'rect', 'ellipse', 'g'].includes(n.localName)).flatMap((n) => (n.localName === 'g' ? [...n.children] : [n])).map((n) => {
      const css = style(attr(n, 'style-name') || attr(n, 'presentation-style-name'));
      const first = [...n.querySelectorAll('*')].map((x) => style(attr(x, 'style-name'))).map((s) => /--pt:([\d.]+)/.exec(s)?.[1]).find(Boolean) ?? /--pt:([\d.]+)/.exec(css)?.[1] ?? (attr(n, 'class') === 'title' ? 40 : 22);
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => cm(attr(n, k)));
      return `<div style="position:absolute;left:${(x / W) * 100}%;top:${(y / H) * 100}%;width:${(w / W) * 100}%;height:${(h / H) * 100}%;font-size:${((first * 0.03528) / W) * 100}cqi;${css.replace(/--pt:[\d.]+;?/g, '')}">${odfHtml(n, style, picture)}</div>`;
    }).join('');
    return `<li><div class="od-slide" style="aspect-ratio:${W}/${H}">${parts}</div></li>`;
  }).join('');
  box.append(ctx.bar(ctx.count(plural(pages.length, 'slide'))), ctx.el('ol', { class: 'od', html: clean(out, SAFE) }));
}

export async function ppt(box, ctx) {
  const stream = await streams(ctx);
  const b = stream('PowerPoint Document');
  if (!b) throw new Error('no slides inside');
  const d = new DataView(b.buffer);
  const listed = [];
  const drawn = [];
  const textOf = (type, from, len) => (type === 4000 ? new TextDecoder('utf-16le') : new TextDecoder('windows-1252')).decode(b.subarray(from, from + len)).replaceAll('\x0b', '\n').split('\r').map((s) => s.trim()).filter(Boolean);
  const walk = (from, to, into) => {
    for (let p = from; p + 8 <= to;) {
      const ver = d.getUint16(p, true);
      const type = d.getUint16(p + 2, true);
      const len = d.getUint32(p + 4, true);
      const [at, end] = [p + 8, Math.min(to, p + 8 + len)];
      if (type === 4080) { if (ver >> 4 === 0) { let slide = null; for (let q = at; q + 8 <= end;) { const t = d.getUint16(q + 2, true); const n = d.getUint32(q + 4, true); if (t === 1011) listed.push((slide = [])); else if (slide && (t === 4000 || t === 4008)) slide.push(...textOf(t, q + 8, n)); q += 8 + n; } } } else if (type === 1006) { const s = []; drawn.push(s); walk(at, end, s); } else if ((type === 4000 || type === 4008) && into) into.push(...textOf(type, at, len)); else if ((ver & 15) === 15 && type !== 1016 && type !== 1008) walk(at, end, into);
      p = p + 8 + len;
    }
  };
  walk(0, b.length, null);
  const all = listed.map((s, i) => [...s, ...(drawn.length === listed.length ? drawn[i].filter((x) => !s.includes(x)) : [])]);
  const pics = [];
  const p = stream('Pictures');
  if (p) {
    const v = new DataView(p.buffer);
    for (let q = 0; q + 8 < p.length && pics.length < 200;) {
      const type = v.getUint16(q + 2, true);
      const len = v.getUint32(q + 4, true);
      const extra = (v.getUint16(q, true) >> 4) & 1 ? 33 : 17;
      if (type === 0xf01d || type === 0xf01e) { const url = URL.createObjectURL(new Blob([p.subarray(q + 8 + extra, q + 8 + len)], { type: type === 0xf01d ? 'image/jpeg' : 'image/png' })); ctx.onClose(() => URL.revokeObjectURL(url)); pics.push(url); }
      q += 8 + len;
    }
  }
  if (!all.length) throw new Error('no slides inside');
  const { el } = ctx;
  box.append(
    ctx.note('An older PowerPoint file: each slide’s words are here, and the pictures it holds are at the end. Save it as .pptx to see the slides themselves.'),
    el('div', { class: 'dc' }, el('div', { class: 'md dc-page' }, ...all.flatMap((s, i) => [el('h2', { text: s[0] ?? `Slide ${i + 1}` }), ...s.slice(1).map((t) => el('p', { text: t }))]), ...(pics.length ? [el('h2', { text: plural(pics.length, 'picture') }), ...pics.map((src) => el('img', { src, alt: '', loading: 'lazy' }))] : []))),
  );
}

// ------------------------------------------------------------ books, comics

export async function book(box, ctx) {
  const { el } = ctx;
  await lib('foliate/view.js');
  const { read } = await import('./archive.js');
  let file = new File([await ctx.src.blob()], ctx.name);
  if (ctx.ext === 'fbz') { const one = (await read(ctx)).entries.find((e) => /\.fb2$/i.test(e.name)); if (one) file = new File([await one.get()], 'book.fb2'); }
  const view = document.createElement('foliate-view');
  const stage = el('div', { class: 'bk-stage' }, view);
  const place = ctx.count();
  const slider = el('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0', 'aria-label': 'Place in the book', onchange: () => view.goToFraction(Number(slider.value)) });
  let size = 100;
  try { size = Number(localStorage.getItem('fv:book-size')) || 100; } catch {}
  const look = () => view.renderer?.setStyles?.(`
    @namespace epub "http://www.idpf.org/2007/ops";
    html { color-scheme: ${isDark() ? 'dark' : 'light'}; font-size: ${size}%; color: ${colour(stage, '--ink')}; }
    ${isDark() ? 'body, body * { color: inherit !important; background-color: transparent !important; } a:any-link { color: #9dc0dc !important; }' : ''}
    p, li, blockquote, dd { line-height: 1.6; hanging-punctuation: allow-end last; widows: 2; }
    pre { white-space: pre-wrap !important; }`);
  const resize = (d) => { size = Math.max(70, Math.min(220, size + d)); try { localStorage.setItem('fv:book-size', String(size)); } catch {} look(); };
  const toc = el('select', { class: 'fa-select', 'aria-label': 'Contents', onchange: () => view.goTo(toc.value) });
  const key = `fv:book:${ctx.path ?? ctx.name}`;
  view.addEventListener('relocate', (e) => {
    const { fraction, tocItem, cfi } = e.detail;
    slider.value = fraction ?? 0;
    place.textContent = `${Math.round((fraction ?? 0) * 100)}%`;
    if (tocItem?.href) toc.value = tocItem.href;
    try { localStorage.setItem(key, cfi ?? ''); } catch {}
  });
  const keys = (e) => {
    if (e.target.closest?.('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); view.goLeft(); } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); view.goRight(); }
  };
  view.addEventListener('load', (e) => { e.detail.doc.addEventListener('keydown', keys); look(); });
  // A link out of the book opens in a tab of its own.
  view.addEventListener('external-link', (e) => { e.preventDefault(); if (/^https?:/i.test(e.detail.href)) open(e.detail.href, '_blank', 'noopener'); });
  const title = ctx.count();
  box.append(
    ctx.bar(toc, ctx.grow(), ctx.icons('<path d="M5 10h10"/>', 'Smaller text', () => resize(-10)), ctx.icons('<path d="M5 10h10M10 5v10"/>', 'Larger text', () => resize(10))),
    stage,
    el('div', { class: 'bk-foot' }, ctx.icons('<path d="m12 5-5 5 5 5"/>', 'Previous page', () => view.goLeft(), '←'), slider, place, ctx.icons('<path d="m8 5 5 5-5 5"/>', 'Next page', () => view.goRight(), '→')),
  );
  ctx.onClose(() => view.close?.());
  ctx.on(document, 'keydown', keys);
  ctx.on(matchMedia('(prefers-color-scheme: dark)'), 'change', look);
  // The reader measures itself, so it is opened once it is on the page.
  const begin = async () => {
    await view.open(file);
    const meta = view.book.metadata ?? {};
    const said = (v) => (typeof v === 'string' ? v : v ? Object.values(v)[0] : '');
    const by = [meta.author ?? []].flat().map((a) => said(a?.name ?? a)).filter(Boolean).join(', ');
    title.textContent = [said(meta.title), by].filter(Boolean).join(', ');
    toc.after(title);
    const add = (list, depth) => { for (const it of list ?? []) { if (it.href) toc.append(el('option', { value: it.href, text: `${'\u2003'.repeat(depth)}${it.label?.trim() || 'Untitled'}` })); add(it.subitems, depth + 1); } };
    add(view.book.toc, 0);
    toc.hidden = !toc.options.length;
    view.renderer.setAttribute('margin', innerWidth < 720 ? '24px' : '40px');
    view.renderer.setAttribute('max-inline-size', '680px');
    look();
    let at = '';
    try { at = localStorage.getItem(key) ?? ''; } catch {}
    await view.init({ lastLocation: at || undefined, showTextStart: !at });
  };
  const until = () => (box.isConnected ? begin().catch((err) => { console.error(err); stage.replaceChildren(ctx.empty('This book could not be opened', /DRM|encrypt/i.test(err.message) ? 'It is locked to the shop it came from.' : err.message)); }) : ctx.closed || requestAnimationFrame(until));
  requestAnimationFrame(until);
}

export async function comic(box, ctx) {
  const { el } = ctx;
  const { read } = await import('./archive.js');
  const pages = (await read(ctx)).entries.filter((e) => /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(e.name) && !/__MACOSX/.test(e.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!pages.length) throw plain('There are no pictures in this comic.');
  const urls = new Map();
  ctx.onClose(() => urls.forEach((u) => u.then((x) => URL.revokeObjectURL(x))));
  const load = (i) => { if (!urls.has(i) && pages[i]) urls.set(i, Promise.resolve(pages[i].get()).then((b) => URL.createObjectURL(new Blob([b], { type: b.type || 'image/jpeg' })))); return urls.get(i); };
  let at = 0;
  const key = `fv:comic:${ctx.path ?? ctx.name}`;
  try { at = Math.min(pages.length - 1, Number(localStorage.getItem(key)) || 0); } catch {}
  const img = el('img', { alt: '' });
  const where = ctx.count();
  const slider = el('input', { type: 'range', min: '1', max: String(pages.length), step: '1', 'aria-label': 'Page', oninput: () => go(Number(slider.value) - 1) });
  async function go(i) {
    at = Math.max(0, Math.min(pages.length - 1, i));
    const want = at;
    slider.value = at + 1;
    where.textContent = `${at + 1} of ${pages.length}`;
    try { localStorage.setItem(key, String(at)); } catch {}
    const url = await load(at);
    if (want !== at) return;
    img.src = url;
    img.alt = `Page ${at + 1}`;
    stage.scrollTop = 0;
    load(at + 1);
  }
  const stage = el('div', { class: 'cm-stage' }, img);
  stage.addEventListener('click', (e) => go(at + (e.offsetX < stage.clientWidth / 3 ? -1 : 1)));
  ctx.on(document, 'keydown', (e) => { if (e.target.closest?.('input')) return; if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(at + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); } });
  box.append(stage, el('div', { class: 'bk-foot' }, ctx.icons('<path d="m12 5-5 5 5 5"/>', 'Previous page', () => go(at - 1), '←'), slider, where, ctx.icons('<path d="m8 5 5 5-5 5"/>', 'Next page', () => go(at + 1), '→')));
  await go(at);
}

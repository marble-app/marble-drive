// Notebooks, mail, calendars, contacts, captions, diagrams, links and fonts.
import { clean, esc, isDark, latin1, lib, parseXml, plain, plural, script } from './kit.js';

// --------------------------------------------------------------- notebooks

const joined = (v) => (Array.isArray(v) ? v.join('') : v ?? '');
// eslint-disable-next-line no-control-regex
const noAnsi = (s) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

export async function notebook(box, ctx) {
  const { el } = ctx;
  const nb = JSON.parse(await ctx.words());
  const cells = nb.cells ?? nb.worksheets?.flatMap((w) => w.cells) ?? [];
  const lang = nb.metadata?.kernelspec?.language ?? nb.metadata?.language_info?.name ?? 'python';
  const out = el('div', { class: 'nb' });
  for (const cell of cells) {
    const source = joined(cell.source ?? cell.input);
    if (cell.cell_type === 'markdown') {
      const files = cell.attachments ?? {};
      const words = source.replace(/attachment:([^)\s"']+)/g, (all, name) => { const [type, data] = Object.entries(files[decodeURIComponent(name)] ?? {})[0] ?? []; return data ? `data:${type};base64,${joined(data).replace(/\s/g, '')}` : all; });
      out.append(el('div', { class: 'nb-md' }, ctx.mdArticle(words, { live: false })));
      continue;
    }
    if (!source.trim() && !cell.outputs?.length) continue;
    const row = el('div', { class: 'nb-cell' }, el('span', { class: 'nb-n', text: cell.execution_count ?? cell.prompt_number ?? '' }));
    const body = el('div', { class: 'nb-body' });
    if (source.trim()) body.append(el('pre', { class: 'nb-code', html: cell.cell_type === 'code' ? ctx.highlight(source, lang) : esc(source) }));
    for (const o of cell.outputs ?? []) {
      const data = o.data ?? o;
      const png = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].find((t) => data[t]) ?? (data.png ? 'png' : null);
      const node = o.output_type === 'stream' ? el('pre', { class: 'nb-out', 'data-err': o.name === 'stderr', text: noAnsi(joined(o.text)) })
        : o.output_type === 'error' || o.output_type === 'pyerr' ? el('pre', { class: 'nb-out', 'data-err': true, text: noAnsi((o.traceback ?? [`${o.ename}: ${o.evalue}`]).join('\n')) })
          : png ? el('img', { class: 'nb-pic', src: `data:${png === 'png' ? 'image/png' : png};base64,${joined(data[png]).replace(/\s/g, '')}`, alt: joined(data['text/plain']) || 'A figure' })
            : data['image/svg+xml'] ? el('img', { class: 'nb-pic', src: `data:image/svg+xml,${encodeURIComponent(joined(data['image/svg+xml']))}`, alt: 'A figure' })
              : data['text/html'] ? el('div', { class: 'nb-html md', html: clean(joined(data['text/html']), { FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'link', 'meta', 'base'] }) })
                : data['text/markdown'] ? ctx.mdArticle(joined(data['text/markdown']), { live: false })
                  : joined(data['text/plain'] ?? data.text ?? (data['application/json'] ? JSON.stringify(data['application/json'], null, 2) : '')) ? el('pre', { class: 'nb-out', text: noAnsi(joined(data['text/plain'] ?? data.text ?? JSON.stringify(data['application/json'], null, 2))) }) : null;
      if (node) body.append(node);
    }
    row.append(body);
    out.append(row);
  }
  const code = cells.filter((c) => c.cell_type === 'code').length;
  box.append(ctx.bar(ctx.count([plural(cells.length, 'cell'), `${code.toLocaleString()} of them code`, nb.metadata?.kernelspec?.display_name].filter(Boolean).join(', '))), cells.length ? out : ctx.empty('This notebook has no cells'));
}

// -------------------------------------------------------------------- mail

/** A mail's own HTML, in a frame where nothing runs and nothing is fetched
 *  until you ask: a picture loaded from outside tells its sender you looked. */
function mailFrame(ctx, html, inline) {
  const { el } = ctx;
  const remote = /(src|background)\s*=\s*["']?https?:|url\(\s*["']?https?:/i.test(html);
  for (const [cid, url] of inline) html = html.replaceAll(`cid:${cid}`, url);
  const frame = el('iframe', { class: 'ml-frame', sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', title: 'The message' });
  const fill = (outside) => {
    const body = clean(html, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style'], ADD_ATTR: ['target'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|blob:|data:image\/|cid:|#)/i });
    // A mail is written for white paper, and says so nowhere.
    frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:${outside ? ' https: http:' : ''}; font-src data:"><base target="_blank"><style>html{background:#fff;color:#111;font:15px/1.5 system-ui,sans-serif}body{margin:0;padding:1.25rem;overflow-wrap:break-word}img{max-width:100%;height:auto}</style>${body}`;
  };
  frame.addEventListener('load', () => { const d = frame.contentDocument; const fit = () => { frame.style.height = `${Math.max(120, d.documentElement.scrollHeight)}px`; }; fit(); setTimeout(fit, 600); new ResizeObserver(fit).observe(d.body); });
  fill(false);
  const note = remote ? ctx.note('Pictures from outside are not loaded.', ctx.btn('Load them', () => { note.remove(); fill(true); })) : null;
  return el('div', {}, note, frame);
}

function message(ctx, mail, target) {
  const { el, bytes } = ctx;
  const who = (list) => [list ?? []].flat().map((a) => (a.name && a.address && a.name !== a.address ? `${a.name} <${a.address}>` : a.address || a.name || '')).filter(Boolean).join(', ');
  const inline = new Map();
  const files = [];
  for (const a of mail.attachments ?? []) {
    const blob = new Blob([a.content], { type: a.mimeType || 'application/octet-stream' });
    const cid = a.contentId?.replace(/^<|>$/g, '');
    if (cid && mail.html?.includes(`cid:${cid}`)) { const url = URL.createObjectURL(blob); inline.set(cid, url); ctx.onClose(() => URL.revokeObjectURL(url)); } else files.push({ name: a.filename || 'attachment', blob });
  }
  const look = el('div', { class: 'ml-look' });
  const when = mail.date && !Number.isNaN(new Date(mail.date).getTime()) ? new Date(mail.date).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' }) : mail.date;
  target.replaceChildren(el('article', { class: 'ml' },
    el('h2', { text: mail.subject || 'No subject' }),
    ctx.facts([['From', who(mail.from)], ['To', who(mail.to)], ['Cc', who(mail.cc)], ['Date', when]]),
    files.length ? el('div', { class: 'ml-files' }, ...files.map((f) => el('span', { class: 'ml-file' },
      el('button', { type: 'button', class: 'btn-line', onclick: async () => { look.replaceChildren(ctx.bar(el('span', { class: 'fa-title', text: f.name }), ctx.grow(), ctx.path ? ctx.btn('Put in the drive', async (e) => { const b = e.currentTarget; try { await ctx.keep(f.blob, f.name); b.textContent = 'In the drive'; b.disabled = true; } catch (err) { ctx.showNote(`Not added: ${err.message}.`, [], 'danger'); } }) : null, ctx.btn('Download', () => ctx.download(f.blob, f.name)), ctx.btn('Close', () => look.replaceChildren())), el('div')); await ctx.inside(look.lastChild, f.name, f.blob); look.scrollIntoView({ block: 'start' }); } }, f.name, el('small', { text: bytes(f.blob.size) }))))) : null,
    mail.html ? mailFrame(ctx, mail.html, inline) : el('div', { class: 'ml-text', html: esc(mail.text || 'This message has no words in it.').replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`) }),
    look));
}

/** The parts of a saved web page (.mht), each with the address it came from. */
function mhtParts(b) {
  const raw = latin1(b);
  const boundary = /boundary="?([^"\r\n;]+)"?/i.exec(raw)?.[1];
  if (!boundary) return [];
  return raw.split(`--${boundary}`).slice(1, -1).map((part) => {
    const cut = part.search(/\r?\n\r?\n/);
    const head = part.slice(0, cut).replace(/\r?\n[ \t]+/g, ' ');
    const h = (n) => new RegExp(`^${n}:\\s*(.*)$`, 'im').exec(head)?.[1]?.trim() ?? '';
    let body = part.slice(cut).replace(/^\r?\n\r?\n/, '').replace(/\r?\n$/, '');
    const how = h('Content-Transfer-Encoding').toLowerCase();
    if (how === 'base64') body = atob(body.replace(/\s/g, ''));
    else if (how === 'quoted-printable') body = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (m, x) => String.fromCharCode(parseInt(x, 16)));
    return { type: h('Content-Type').split(';')[0].toLowerCase(), charset: /charset="?([^";\s]+)/i.exec(h('Content-Type'))?.[1], at: h('Content-Location'), id: h('Content-ID').replace(/^<|>$/g, ''), bytes: Uint8Array.from(body, (c) => c.charCodeAt(0)) };
  });
}
async function savedPage(box, ctx) {
  const parts = mhtParts(await ctx.src.bytes());
  const main = parts.find((p) => p.type === 'text/html');
  if (!main) return false;
  let text;
  try { text = new TextDecoder(main.charset ?? 'utf-8').decode(main.bytes); } catch { text = new TextDecoder().decode(main.bytes); }
  let css = '';
  const urls = [];
  for (const p of parts) {
    if (p === main) continue;
    if (p.type === 'text/css') { css += `\n${new TextDecoder().decode(p.bytes)}`; continue; }
    if (!/^(image|font)\//.test(p.type)) continue;
    const url = URL.createObjectURL(new Blob([p.bytes], { type: p.type }));
    ctx.onClose(() => URL.revokeObjectURL(url));
    if (p.at) urls.push([p.at, url]);
    if (p.id) urls.push([`cid:${p.id}`, url]);
  }
  const doc = new DOMParser().parseFromString(text, 'text/html');
  const by = new Map(urls);
  for (const img of doc.querySelectorAll('img[src]')) { const u = by.get(img.getAttribute('src')); if (u) img.setAttribute('src', u); img.removeAttribute('srcset'); }
  for (const [from, to] of urls) css = css.replaceAll(from, to);
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.append(style);
  if (main.at) box.append(ctx.note('Saved from ', ctx.el('a', { href: /^https?:/i.test(main.at) ? main.at : null, target: '_blank', rel: 'noopener noreferrer', text: main.at })));
  box.append(mailFrame(ctx, doc.documentElement.outerHTML, new Map()));
  return true;
}

async function parseMail(bytes) {
  const { PostalMime } = await lib('mail.js');
  return PostalMime.parse(bytes);
}
export async function mail(box, ctx) {
  let b = await ctx.src.bytes();
  if (['mht', 'mhtml'].includes(ctx.ext) && (await savedPage(box, ctx))) return;
  if (ctx.ext === 'emlx') { const nl = b.indexOf(10); b = b.subarray(nl + 1, nl + 1 + (parseInt(latin1(b.subarray(0, nl)), 10) || b.length)); }
  if (b[0] === 0xd0 && b[1] === 0xcf) {
    const { MsgReader } = await lib('mail.js');
    const reader = new MsgReader(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const m = reader.getFileData();
    if (m.error) throw new Error(m.error);
    const to = (kind) => (m.recipients ?? []).filter((r) => (r.recipType ?? 'to') === kind).map((r) => ({ name: r.name, address: r.smtpAddress || r.email }));
    message(ctx, {
      subject: m.subject, from: { name: m.senderName, address: m.senderSmtpAddress || m.senderEmail }, to: to('to'), cc: to('cc'), date: m.messageDeliveryTime || m.clientSubmitTime,
      html: m.bodyHtml || (m.html ? new TextDecoder().decode(m.html) : ''), text: m.body,
      attachments: (m.attachments ?? []).map((a) => { const got = reader.getAttachment(a); return { filename: got.fileName || a.fileName, content: got.content, contentId: a.pidContentId }; }),
    }, box);
    return;
  }
  message(ctx, await parseMail(b), box);
}

export async function mbox(box, ctx) {
  const { el } = ctx;
  const b = await ctx.src.bytes();
  const raw = latin1(b);
  const starts = [...raw.matchAll(/(^|\n)From [^\n]*\n/g)].map((m) => [m.index + m[1].length, m.index + m[0].length]);
  if (!starts.length) throw new Error('no messages in it');
  const head = (from) => { const h = raw.slice(from, from + 8000).split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' '); return (n) => new RegExp(`^${n}:\\s*(.*)$`, 'im').exec(h)?.[1] ?? ''; };
  const word = (s) => s.replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (all, cs, how, t) => { try { return new TextDecoder(cs).decode(Uint8Array.from(how.toUpperCase() === 'B' ? atob(t) : t.replaceAll('_', ' ').replace(/=([0-9A-F]{2})/gi, (m, x) => String.fromCharCode(parseInt(x, 16))), (c) => c.charCodeAt(0))); } catch { return all; } });
  const list = starts.map(([, from], i) => { const h = head(from); return { from, to: starts[i + 1]?.[0] ?? b.length, subject: word(h('Subject')) || 'No subject', who: word(h('From')).replace(/\s*<[^>]*>/, '').replace(/^"|"$/g, ''), date: new Date(h('Date')) }; });
  const nav = el('nav', { class: 'db-list mb-list', 'aria-label': 'Messages' });
  const stage = el('div', { class: 'db-stage' });
  const open = async (m, btn) => { for (const x of nav.children) x.setAttribute('aria-current', String(x === btn)); message(ctx, await parseMail(b.subarray(m.from, m.to)), stage); stage.scrollTop = 0; };
  const fill = (q = '') => {
    const hits = list.filter((m) => `${m.subject} ${m.who}`.toLowerCase().includes(q.toLowerCase()));
    nav.replaceChildren(...hits.slice(0, 1000).map((m) => { const btn = el('button', { type: 'button', onclick: () => open(m, btn) }, el('span', { text: m.subject }), el('small', { text: [m.who, Number.isNaN(m.date.getTime()) ? '' : m.date.toLocaleDateString()].filter(Boolean).join(', ') })); return btn; }));
    said.textContent = q ? `${hits.length.toLocaleString()} of ${plural(list.length, 'message')}` : plural(list.length, 'message');
  };
  const said = ctx.count();
  box.append(ctx.bar(ctx.find('Find a message', fill), said), el('div', { class: 'db' }, nav, el('div', { class: 'db-main' }, stage)));
  fill();
  if (nav.firstChild) await open(list[0], nav.firstChild);
}

// ------------------------------------------------------ calendars, contacts

/** iCalendar and vCard lines are folded, and carry parameters. */
function lines(text) {
  return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).map((l) => {
    const m = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^":])*)*):(.*)$/.exec(l);
    return m && { name: m[1].toUpperCase(), params: Object.fromEntries([...m[2].matchAll(/;([\w-]+)=("[^"]*"|[^;]*)/g)].map((p) => [p[1].toUpperCase(), p[2].replace(/^"|"$/g, '')])), bare: m[2], value: m[3] };
  }).filter(Boolean);
}
const unescape = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\:])/g, '$1');

export async function calendar(box, ctx) {
  const { el } = ctx;
  const events = [];
  let now = null;
  let name = '';
  for (const l of lines(await ctx.words())) {
    if (l.name === 'BEGIN' && /^(VEVENT|VTODO)$/i.test(l.value)) now = { kind: l.value.toUpperCase() };
    else if (l.name === 'END' && now && l.value.toUpperCase() === now.kind) { events.push(now); now = null; } else if (l.name === 'BEGIN' && now) now.inner = true;
    else if (l.name === 'END' && now?.inner) now.inner = false;
    else if (now && !now.inner) now[l.name] ??= l;
    else if (l.name === 'X-WR-CALNAME') name = unescape(l.value);
  }
  if (!events.length) { box.append(ctx.empty('No events in this calendar')); return; }
  const when = (l) => {
    const m = l && /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/.exec(l.value);
    if (!m) return null;
    const n = m.slice(1, 7).map((x) => Number(x ?? 0));
    // A time in a named zone is shown as written, with the zone beside it.
    return { at: m[7] ? new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4])) : new Date(n[0], n[1] - 1, n[2], n[3], n[4]), whole: !m[4], zone: l.params.TZID };
  };
  const all = events.map((e) => ({ e, s: when(e.DTSTART ?? e.DUE), t: when(e.DTEND) })).sort((a, b) => (a.s?.at ?? 0) - (b.s?.at ?? 0));
  const time = (w) => w.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const every = (r) => { const p = Object.fromEntries(r.split(';').map((x) => x.split('='))); const n = Number(p.INTERVAL) || 1; const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[p.FREQ] ?? 'time'; const on = p.BYDAY && p.FREQ === 'WEEKLY' ? ` on ${p.BYDAY.split(',').map((d) => ({ MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday', SU: 'Sunday' })[d.slice(-2)]).join(', ')}` : ''; return `Every ${n > 1 ? `${n} ${unit}s` : unit}${on}`; };
  const list = el('div', { class: 'cl' });
  const fill = (q = '') => {
    list.replaceChildren();
    let month = '';
    const hits = all.filter(({ e }) => `${e.SUMMARY?.value} ${e.LOCATION?.value} ${e.DESCRIPTION?.value}`.toLowerCase().includes(q.toLowerCase()));
    for (const { e, s, t } of hits.slice(0, 2000)) {
      const m = s ? s.at.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'No date';
      if (m !== month) { month = m; list.append(el('h2', { text: m })); }
      const last = t && (t.whole ? new Date(t.at - 864e5) : t.at);
      const until = s && last && last.toDateString() !== s.at.toDateString() ? ` to ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : '';
      const note = unescape(e.DESCRIPTION?.value ?? '').replace(/<[^>]+>/g, ' ').trim();
      const link = /^https?:/i.test(e.URL?.value ?? '') ? e.URL.value : '';
      list.append(el('div', { class: 'cl-ev' },
        el('div', { class: 'cl-day' }, s ? [el('b', { text: s.at.getDate() }), el('span', { text: s.at.toLocaleDateString(undefined, { weekday: 'short' }) })] : null),
        el('div', {}, el('strong', { text: unescape(e.SUMMARY?.value ?? 'No title') }),
          el('p', { text: [s && (s.whole ? `All day${until}` : `${time(s)}${t && !t.whole ? ` to ${time(t)}` : ''}${until}${s.zone ? ` (${s.zone})` : ''}`), e.RRULE && every(e.RRULE.value), unescape(e.LOCATION?.value ?? '')].filter(Boolean).join(', ') }),
          note ? el('details', {}, el('summary', { text: 'Notes' }), el('p', { class: 'cl-note', text: note })) : null,
          link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer', text: link }) : null)));
    }
    said.textContent = [name, q ? `${hits.length} of ${plural(all.length, 'event')}` : plural(all.length, 'event')].filter(Boolean).join(', ');
  };
  const said = ctx.count();
  box.append(ctx.bar(all.length > 6 ? ctx.find('Find an event', fill) : null, said), list);
  fill();
}

export async function contacts(box, ctx) {
  const { el } = ctx;
  const people = [];
  let now = null;
  // vCard 2.1 wraps a photo without the folding space, and ends it blank.
  const text = (await ctx.words()).replace(/=\r?\n(?=[^\s])/g, '');
  for (const l of lines(text)) {
    if (l.name === 'BEGIN' && /vcard/i.test(l.value)) now = { tel: [], mail: [], site: [], adr: [] };
    else if (l.name === 'END' && now) { people.push(now); now = null; } else if (now) {
      let v = l.value;
      if (/QUOTED-PRINTABLE/i.test(l.bare)) v = new TextDecoder(l.params.CHARSET ?? 'utf-8').decode(Uint8Array.from(v.replace(/=([0-9A-F]{2})/gi, (m, x) => String.fromCharCode(parseInt(x, 16))), (c) => c.charCodeAt(0)));
      const plainV = unescape(v);
      const kind = (l.params.TYPE ?? l.bare.replace(/^;/, '').split(';')[0] ?? '').toLowerCase().replace(/pref|internet|voice|,/g, ' ').trim().split(/\s+/)[0] ?? '';
      if (l.name === 'FN') now.name = plainV;
      else if (l.name === 'N') now.n = plainV.split(';');
      else if (l.name === 'ORG') now.org = plainV.split(';').filter(Boolean).join(', ');
      else if (l.name === 'TITLE') now.title = plainV;
      else if (l.name === 'TEL') now.tel.push([plainV.replace(/^tel:/, ''), kind]);
      else if (l.name === 'EMAIL') now.mail.push([plainV, kind]);
      else if (l.name === 'URL') now.site.push([plainV, '']);
      else if (l.name === 'ADR') now.adr.push([plainV.split(';').filter((x) => x.trim()).join(', '), kind]);
      else if (l.name === 'BDAY') now.bday = plainV;
      else if (l.name === 'NOTE') now.note = plainV;
      else if (l.name === 'PHOTO') now.photo = v.startsWith('data:image/') ? v : /^https?:/.test(v) ? null : `data:image/${/png/i.test(l.bare) ? 'png' : 'jpeg'};base64,${v.replace(/\s/g, '')}`;
    }
  }
  if (!people.length) { box.append(ctx.empty('No contacts in this file')); return; }
  for (const p of people) p.name ||= [p.n?.[3], p.n?.[1], p.n?.[2], p.n?.[0]].filter(Boolean).join(' ') || p.org || p.mail[0]?.[0] || 'No name';
  people.sort((a, b) => a.name.localeCompare(b.name));
  const list = el('div', { class: 'ct' });
  const rows = (items, href) => items.map(([v, k]) => el('li', {}, href(v) ? el('a', { href: href(v), target: /^http/.test(href(v)) ? '_blank' : null, rel: 'noopener noreferrer', text: v }) : v, k ? el('small', { text: k }) : null));
  const fill = (q = '') => {
    const hits = people.filter((p) => JSON.stringify([p.name, p.org, p.title, p.tel, p.mail]).toLowerCase().includes(q.toLowerCase()));
    said.textContent = q ? `${hits.length} of ${plural(people.length, 'contact')}` : plural(people.length, 'contact');
    list.replaceChildren(...hits.slice(0, 1500).map((p) => el('article', {},
      p.photo ? el('img', { src: p.photo, alt: '', loading: 'lazy' }) : el('i', { 'aria-hidden': 'true', text: p.name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('') }),
      el('div', {}, el('strong', { text: p.name }), p.title || p.org ? el('p', { text: [p.title, p.org].filter(Boolean).join(', ') }) : null,
        el('ul', {}, ...rows(p.tel, (v) => `tel:${v.replace(/[^\d+*#]/g, '')}`), ...rows(p.mail, (v) => `mailto:${v}`), ...rows(p.site, (v) => (/^https?:/i.test(v) ? v : null)), ...rows(p.adr, () => null), ...rows(p.bday ? [[p.bday, 'birthday']] : [], () => null), ...rows(p.note ? [[p.note, 'note']] : [], () => null))))));
  };
  const said = ctx.count();
  box.append(ctx.bar(people.length > 6 ? ctx.find('Find a person', fill) : null, said), list);
  fill();
}

// ---------------------------------------------------------------- captions

const secs = (s) => { const p = s.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, x) => a * 60 + x, 0); };
export function readCues(text) {
  const cues = [];
  const t = text.replace(/\r/g, '');
  if (/^\[(\d+:)?\d+[:.]\d+/m.test(t) && !t.includes('-->')) {
    for (const l of t.split('\n')) { const times = [...l.matchAll(/\[(\d+:\d+(?:[.:]\d+)?)\]/g)]; const w = l.replace(/\[[^\]]*\]/g, '').trim(); for (const m of times) if (w) cues.push({ from: secs(m[1]), to: null, text: w }); }
    cues.sort((a, b) => a.from - b.from);
    cues.forEach((c, i) => { c.to = cues[i + 1]?.from ?? c.from + 4; });
  } else if (/^Dialogue:/m.test(t)) {
    const order = /\[Events\][\s\S]*?Format:\s*([^\n]+)/.exec(t)?.[1].split(',').map((x) => x.trim()) ?? ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text'];
    for (const m of t.matchAll(/^Dialogue:\s*(.*)$/gm)) { const p = m[1].split(','); const at = (n) => p[order.indexOf(n)] ?? '0'; cues.push({ from: secs(at('Start')), to: secs(at('End')), who: at('Name').trim(), text: p.slice(order.indexOf('Text')).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').replace(/\\h/g, ' ') }); }
    cues.sort((a, b) => a.from - b.from);
  } else {
    for (const block of t.split(/\n{2,}/)) {
      const m = /((?:\d+:)?\d+:\d+[.,]\d+)\s*(?:-->|,)\s*((?:\d+:)?\d+:\d+[.,]\d+)[^\n]*\n([\s\S]*)/.exec(block);
      if (m) cues.push({ from: secs(m[1]), to: secs(m[2]), who: /<v(?:\.[^ >]*)? ([^>]+)>/.exec(m[3])?.[1], text: m[3].replace(/<[^>]+>/g, '').replace(/\{\\an?\d\}/g, '').trim() });
    }
  }
  return cues;
}
const stamp = (s, full) => { const h = Math.floor(s / 3600); return `${h || full ? `${String(h).padStart(full ? 2 : 1, '0')}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${full ? (s % 60).toFixed(3).padStart(6, '0') : String(Math.floor(s) % 60).padStart(2, '0')}`; };
export const toVtt = (text) => (/^\ufeff?WEBVTT/.test(text) ? text : `WEBVTT\n\n${readCues(text).map((c) => `${stamp(c.from, true)} --> ${stamp(c.to, true)}\n${c.text}`).join('\n\n')}`);

export async function cues(box, ctx) {
  const { el } = ctx;
  const all = readCues(await ctx.words());
  if (!all.length) throw new Error('no timed lines in it');
  const list = el('ol', { class: 'cu' });
  const fill = (q = '') => {
    const hits = all.filter((c) => `${c.who ?? ''} ${c.text}`.toLowerCase().includes(q.toLowerCase()));
    list.replaceChildren(...hits.slice(0, 5000).map((c) => el('li', {}, el('time', { text: stamp(c.from) }), el('p', {}, c.who ? el('b', { text: `${c.who} ` }) : null, c.text))));
    said.textContent = `${q ? `${hits.length.toLocaleString()} of ` : ''}${plural(all.length, 'line')}, ${stamp(all.at(-1).to ?? 0)} long`;
  };
  const said = ctx.count();
  const copy = ctx.btn('Copy the words', async () => { await navigator.clipboard.writeText(all.map((c) => c.text.replace(/\n/g, ' ')).join('\n')); copy.textContent = 'Copied'; setTimeout(() => (copy.textContent = 'Copy the words'), 1500); });
  box.append(ctx.bar(ctx.find('Find a line', fill), said, ctx.grow(), copy), list);
  fill();
}

// --------------------------------------------------------- diagrams, links

export async function diagram(box, ctx) {
  const text = await ctx.words();
  const { svg } = await import('./media.js');
  const graphviz = ['dot', 'gv'].includes(ctx.ext);
  let made;
  if (graphviz) {
    const { instance } = await lib('viz.js');
    const viz = await instance();
    const r = viz.render(text, { format: 'svg', graphAttributes: { bgcolor: 'transparent' }, ...(isDark() ? { nodeAttributes: { color: '#a3a7ab', fontcolor: '#e8e6e1' }, edgeAttributes: { color: '#a3a7ab', fontcolor: '#e8e6e1' } } : {}) });
    if (r.status !== 'success') throw plain(`Graphviz could not read it: ${r.errors[0]?.message ?? 'no reason given'}.`);
    made = r.output;
  } else {
    const mermaid = await script('mermaid.js', 'mermaid');
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: isDark() ? 'dark' : 'neutral', htmlLabels: false, flowchart: { htmlLabels: false, useMaxWidth: false }, fontFamily: 'system-ui, sans-serif' });
    try { made = (await mermaid.render(`m${Date.now()}`, text)).svg; } catch (err) { throw plain(`Mermaid could not read it: ${String(err.message ?? err).split('\n').slice(0, 2).join(' ')}`); }
    // An <img> takes its size from the file, and Mermaid leaves it out.
    const x = parseXml(made).documentElement;
    const [, , w, h] = (x.getAttribute('viewBox') ?? '0 0 800 600').split(/[\s,]+/);
    x.setAttribute('width', w); x.setAttribute('height', h);
    made = new XMLSerializer().serializeToString(x);
  }
  await svg(box, { ...ctx, words: async () => made, path: null });
}

export async function link(box, ctx) {
  const text = await ctx.words();
  let url = /^URL(?:\[.*\])?=(.+)$/m.exec(text)?.[1]?.trim() ?? /<string>\s*([a-z]+:[^<]+?)\s*<\/string>/i.exec(text)?.[1]?.replaceAll('&amp;', '&') ?? /https?:\/\/[\x21-\x7e]+/.exec(text)?.[0];
  if (ctx.ext.startsWith('g')) { try { const j = JSON.parse(text); url = j.url ?? (j.doc_id ? `https://docs.google.com/open?id=${j.doc_id}` : url); } catch { /* the pattern above found it, or did not */ } }
  if (!url || !/^(https?|mailto|tel):/i.test(url)) { box.append(ctx.sourceView(text, 'ini')); return; }
  const at = /^https?:/i.test(url) ? new URL(url) : null;
  box.append(ctx.el('div', { class: 'lk' }, ctx.el('strong', { text: ctx.name.replace(/\.[^.]+$/, '') }), ctx.el('p', { text: url }), ctx.el('a', { class: 'btn-fill', href: url, target: '_blank', rel: 'noopener noreferrer' }, at ? `Open ${at.hostname.replace(/^www\./, '')}` : 'Open the link')));
}

// ------------------------------------------------------------------- fonts

/** A font's names and the characters it draws, from its own tables. */
async function fontTables(b) {
  let d = new DataView(b.buffer, b.byteOffset, b.length);
  const sig = latin1(b.subarray(0, 4));
  const tables = new Map();
  if (sig === 'wOFF') {
    for (let i = 0, n = d.getUint16(12); i < n; i++) {
      const p = 44 + i * 20;
      const tag = latin1(b.subarray(p, p + 4));
      if (!['name', 'cmap', 'fvar', 'maxp'].includes(tag)) continue;
      const [off, small, full] = [d.getUint32(p + 4), d.getUint32(p + 8), d.getUint32(p + 12)];
      const part = b.subarray(off, off + small);
      tables.set(tag, small === full ? part : new Uint8Array(await new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()));
    }
  } else if (sig !== 'wOF2') {
    const at = sig === 'ttcf' ? d.getUint32(12) : 0;
    for (let i = 0, n = d.getUint16(at + 4); i < n; i++) { const p = at + 12 + i * 16; tables.set(latin1(b.subarray(p, p + 4)), b.subarray(d.getUint32(p + 8), d.getUint32(p + 8) + d.getUint32(p + 12))); }
  }
  const out = { names: {}, chars: [], axes: [], glyphs: 0 };
  const view = (t) => { const x = tables.get(t); return x && new DataView(x.buffer, x.byteOffset, x.length); };
  d = view('maxp');
  if (d) out.glyphs = d.getUint16(4);
  d = view('name');
  if (d) {
    const base = d.getUint16(4);
    const raw = tables.get('name');
    for (let i = 0; i < d.getUint16(2); i++) {
      const p = 6 + i * 12;
      const [platform, , lang, id, len, off] = [0, 2, 4, 6, 8, 10].map((k) => d.getUint16(p + k));
      const s = raw.subarray(base + off, base + off + len);
      const v = platform === 1 ? latin1(s) : new TextDecoder('utf-16be').decode(s);
      if (!out.names[id] || lang === 0x409) out.names[id] = v;
    }
  }
  d = view('fvar');
  if (d) for (let i = 0; i < d.getUint16(8); i++) { const p = d.getUint16(4) + i * d.getUint16(10); const f = (k) => d.getInt32(p + k) / 65536; const tag = latin1(tables.get('fvar').subarray(p, p + 4)); out.axes.push({ tag, min: f(4), at: f(8), max: f(12), name: out.names[d.getUint16(p + 18)] ?? tag }); }
  d = view('cmap');
  if (d) {
    let best = null;
    for (let i = 0; i < d.getUint16(2); i++) { const o = d.getUint32(4 + i * 8 + 4); const f = d.getUint16(o); if ((f === 12 || f === 4) && (!best || f > best[0])) best = [f, o]; }
    if (best?.[0] === 12) { const n = d.getUint32(best[1] + 12); for (let i = 0; i < n; i++) { const p = best[1] + 16 + i * 12; for (let c = d.getUint32(p); c <= d.getUint32(p + 4) && out.chars.length < 80_000; c++) out.chars.push(c); } } else if (best) {
      const o = best[1];
      const n = d.getUint16(o + 6) / 2;
      for (let i = 0; i < n; i++) { const end = d.getUint16(o + 14 + i * 2); const start = d.getUint16(o + 16 + n * 2 + i * 2); for (let c = start; c <= end && c !== 0xffff; c++) out.chars.push(c); }
    }
  }
  out.chars = out.chars.filter((c) => c > 32 && !(c >= 0x7f && c < 0xa0) && !(c >= 0xd800 && c < 0xe000));
  return out;
}

export async function font(box, ctx) {
  const { el } = ctx;
  const b = await ctx.src.bytes();
  const family = `fv-${Date.now()}`;
  const face = new FontFace(family, b.buffer.slice(b.byteOffset, b.byteOffset + b.length), { weight: '1 1000' });
  try { await face.load(); } catch { throw plain('The browser refused this font. It may be damaged.'); }
  document.fonts.add(face);
  ctx.onClose(() => document.fonts.delete(face));
  const info = await fontTables(b).catch(() => ({ names: {}, chars: [], axes: [], glyphs: 0 }));
  const name = info.names[4] || info.names[1] || ctx.name.replace(/\.[^.]+$/, '');
  // Sample words in a script the font has.
  const has = (c) => !info.chars.length || info.chars.includes(c);
  const sample = has(0x61) ? 'The quick brown fox jumps over the lazy dog' : has(0xac00) ? '다람쥐 헌 쳇바퀴에 타고파' : has(0x3042) ? 'いろはにほへと ちりぬるを' : String.fromCodePoint(...(info.chars.length ? info.chars : [65]).slice(0, 24));
  const root = el('div', { class: 'ft', style: `--f:"${family}"` });
  const words = el('div', { class: 'ft-try', contenteditable: 'plaintext-only', role: 'textbox', 'aria-label': 'Type to try the font', spellcheck: 'false', 'data-marble-transient': true, text: sample });
  const size = el('input', { type: 'range', min: '12', max: '200', value: '64', 'aria-label': 'Size', oninput: () => { words.style.fontSize = `${size.value}px`; said.textContent = `${size.value} px`; } });
  const said = el('output', { text: '64 px' });
  const settings = new Map(info.axes.map((a) => [a.tag, a.at]));
  const axes = info.axes.map((a) => el('label', { class: 'fa-range' }, a.name, el('input', { type: 'range', min: String(a.min), max: String(a.max), step: String(a.max - a.min > 10 ? 1 : 0.01), value: String(a.at), 'aria-label': a.name, oninput: (e) => { settings.set(a.tag, e.target.value); root.style.fontVariationSettings = [...settings].map(([t, v]) => `"${t}" ${v}`).join(', '); } })));
  const chars = info.chars.length ? info.chars : Array.from({ length: 94 }, (_, i) => i + 33).concat(Array.from({ length: 95 }, (_, i) => i + 161));
  const glyphs = el('div', { class: 'ft-glyphs' });
  let shown = 0;
  const more = ctx.btn('Show more', () => fill());
  const fill = () => { for (const c of chars.slice(shown, shown + 600)) glyphs.append(el('span', { title: `U+${c.toString(16).toUpperCase().padStart(4, '0')}`, text: String.fromCodePoint(c) })); shown += 600; more.hidden = shown >= chars.length; };
  fill();
  root.append(
    ctx.bar(ctx.count([name, info.chars.length ? plural(info.chars.length, 'character') : '', info.axes.length ? 'variable' : ''].filter(Boolean).join(', ')), ctx.grow(), ...axes, el('label', { class: 'fa-range' }, said, size)),
    words,
    el('div', { class: 'ft-sizes' }, ...[48, 32, 24, 18, 14, 12].map((s) => el('p', { style: `font-size:${s}px` }, el('small', { text: s }), el('span', { text: sample })))),
    glyphs, more,
    ctx.facts([['Designer', info.names[9]], ['Maker', info.names[8]], ['Version', info.names[5]], ['Copyright', info.names[0]], ['Licence', info.names[13]?.slice(0, 600)]]),
  );
  box.append(root);
}

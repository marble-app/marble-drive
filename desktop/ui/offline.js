// The Offline tab: what this Mac keeps of the drive, what waits for the PC,
// and the drive's folders to choose more from. Everything it shows comes
// from the app (lib/offline.js); every press asks the app.

const api = window.marbleOffline;
const $ = (sel) => document.querySelector(sel);
const DOC = '<svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h4.6l2.9 2.9v7.6a.5.5 0 0 1-.5.5H4.5a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5z"/><path d="M9 2.6V5.5h2.9"/></svg>';
const FOLDER = '<svg class="glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.4 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/></svg>';
const CHEVRON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5"/></svg>';

let state = null;

const size = (bytes) => {
  if (!bytes) return 'not downloaded yet';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
};
const when = (ms) => {
  if (!ms) return '';
  const d = new Date(ms);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const name = (p) => p.split('/').pop();
const place = (p) => {
  const parts = p.split('/').slice(0, -1);
  return parts.length ? parts.join(' › ') : 'Drive';
};

function el(tag, props = {}, html = '') {
  const node = document.createElement(tag);
  Object.assign(node, props);
  if (html) node.innerHTML = html;
  return node;
}

function button(label, onClick, extra = '') {
  const b = el('button', { type: 'button', className: `small ${extra}`.trim(), textContent: label });
  b.addEventListener('click', onClick);
  return b;
}

function row(glyph, title, detail, actions = []) {
  const li = el('li', { className: 'row' }, glyph);
  const what = el('div', { className: 'what' });
  what.append(el('b', { textContent: title }), el('span', { textContent: detail }));
  const act = el('div', { className: 'act' });
  act.append(...actions);
  li.append(what, act);
  return li;
}

function render(next) {
  state = next;
  const now = $('#now');
  if (next.online) {
    now.textContent = next.refreshedAt
      ? `Your PC is answering. Kept pages were brought up to date at ${when(next.refreshedAt)}.`
      : 'Your PC is answering. Pages you keep here are downloaded now and kept up to date.';
    now.dataset.tone = 'on';
  } else {
    now.textContent = 'Your PC isn’t answering. Pages you kept, or opened lately, open from this Mac, and edits wait here until it answers.';
    now.dataset.tone = 'off';
  }

  const waiting = $('#waiting');
  waiting.hidden = !next.waiting.length;
  waiting.querySelector('.rows').replaceChildren(...next.waiting.map((w) => row(DOC, w.title || name(w.doc), `${place(w.doc)} · made ${when(w.at)}`)));

  const refused = $('#refused');
  refused.hidden = !next.notSent.length;
  refused.querySelector('.rows').replaceChildren(
    ...next.notSent.map((n) => {
      const r = row(DOC, n.title || name(n.doc), n.reason, [button('Try again', () => api.retry(n.batch)), button('Let go', () => api.discard(n.batch), 'danger')]);
      r.querySelector('.what span').classList.add('reason');
      return r;
    }),
  );

  const kept = $('#kept');
  const rows = [];
  for (const f of next.keptFolders) {
    const bytes = f.docs.reduce((n, d) => n + d.bytes, 0);
    rows.push(row(FOLDER, name(f.path), `${place(f.path)} · ${f.docs.length} ${f.docs.length === 1 ? 'page' : 'pages'} · ${size(bytes)}`, [button('Remove download', () => api.keepFolder(f.path, false).then(render))]));
  }
  for (const d of next.keptDocs) {
    rows.push(row(DOC, d.title || name(d.path), `${place(d.path)} · ${size(d.bytes)}${d.at ? ` · ${when(d.at)}` : ''}`, [button('Open', () => api.open(d.path)), button('Remove download', () => api.keepDoc(d.path, false).then(render))]));
  }
  kept.replaceChildren(...rows);
  $('#kept-hint').textContent = rows.length
    ? `${size(next.sizes.kept)} on this Mac, with the scripts and pictures these pages need. They open and edit with no connection.`
    : 'Nothing yet. Keep a page or a folder below, or right-click a tab and choose Keep Offline.';
  kept.hidden = !rows.length;

  $('#cache-line').textContent = `Pages and pictures you opened are kept too, so they open without a connection: ${size(next.sizes.cached)} of ${size(next.sizes.limit)}. The oldest go first when it is full.`;
  for (const b of document.querySelectorAll('.keep')) paintKeep(b);
}

// ---- the drive's tree, to choose from

const keptFolder = (p) => state?.keptFolders.some((f) => f.path === p || p.startsWith(f.path + '/'));
const keptDoc = (p) => state?.keptDocs.some((d) => d.path === p) || state?.keptFolders.some((f) => f.docs.some((d) => d.path === p));

function paintKeep(b) {
  const on = b.dataset.kind === 'folder' ? keptFolder(b.dataset.path) : keptDoc(b.dataset.path);
  b.setAttribute('aria-pressed', String(Boolean(on)));
  b.textContent = on ? 'Kept' : 'Keep';
  const inherited = b.dataset.kind === 'folder' ? state?.keptFolders.some((f) => b.dataset.path.startsWith(f.path + '/')) : state?.keptFolders.some((f) => f.docs.some((d) => d.path === b.dataset.path));
  b.disabled = Boolean(inherited);
  b.title = inherited ? 'Kept with its folder' : '';
}

function keepButton(kind, path) {
  const b = el('button', { type: 'button', className: 'small keep' });
  b.dataset.kind = kind;
  b.dataset.path = path;
  b.addEventListener('click', async () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.disabled = true;
    b.textContent = on ? 'Downloading…' : 'Removing…';
    const next = kind === 'folder' ? await api.keepFolder(path, on) : await api.keepDoc(path, on);
    render(next);
  });
  paintKeep(b);
  return b;
}

async function branch(folder, into) {
  let tree;
  try {
    tree = await api.tree(folder);
  } catch {
    into.replaceChildren(el('li', { className: 'hint', textContent: 'Your PC isn’t answering, so its folders can’t be listed now.' }));
    return;
  }
  const items = (tree.children ?? []).slice().sort((a, b) => (a.kind === b.kind ? (a.title || a.path).localeCompare(b.title || b.path) : a.kind === 'folder' ? -1 : 1));
  into.replaceChildren(
    ...items
      .filter((i) => i.kind === 'folder' || i.kind === 'doc')
      .map((item) => {
        const li = el('li');
        const r = el('div', { className: 'row' });
        const docPath = item.path.replace(/\.mrbl$/, '');
        if (item.kind === 'folder') {
          const fold = el('button', { type: 'button', className: 'fold', title: 'Show what is inside' }, CHEVRON);
          fold.setAttribute('aria-expanded', 'false');
          const inner = el('ul');
          inner.hidden = true;
          fold.addEventListener('click', async () => {
            const open = fold.getAttribute('aria-expanded') !== 'true';
            fold.setAttribute('aria-expanded', String(open));
            inner.hidden = !open;
            if (open && !inner.childElementCount) await branch(item.path, inner);
          });
          r.append(fold, el('span', {}, FOLDER).firstChild, el('div', { className: 'what' }, `<b></b>`), keepButton('folder', item.path));
          r.querySelector('.what b').textContent = item.title || name(item.path);
          li.append(r, inner);
        } else {
          r.append(el('span', { className: 'spacer' }), el('span', {}, DOC).firstChild, el('div', { className: 'what' }, `<b></b>`), keepButton('doc', docPath));
          r.querySelector('.what b').textContent = item.title || name(docPath);
          li.append(r);
        }
        return li;
      }),
  );
}

$('#empty').addEventListener('click', () => api.empty());
api.onState(render);
api.state().then((s) => {
  render(s);
  branch('', $('#tree'));
});

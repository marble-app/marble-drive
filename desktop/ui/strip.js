// The tab strip. It draws the state the app sends (one element per tab, kept
// by id so a tab moves rather than being redrawn) and asks the app for what a
// press means. Dragging a tab follows the pointer one to one, the others make
// room, and on release it springs into its slot and files one move.

const tabsEl = document.querySelector('.tabs');
const addEl = document.querySelector('.add');
const strip = document.querySelector('.strip');
const statusEl = document.querySelector('.status');
const byId = new Map();
let state = { tabs: [], inset: 84 };

const DOC = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h4.6l2.9 2.9v7.6a.5.5 0 0 1-.5.5H4.5a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5z"/><path d="M9 2.6V5.5h2.9"/></svg>';
const CLOSE = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';

function make(tab) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.setAttribute('role', 'tab');
  el.dataset.id = String(tab.id);
  el.innerHTML = `<span class="slot"></span><span class="title"></span><button class="x" type="button" title="Close tab (⌘W)" aria-label="Close tab">${CLOSE}</button>`;
  el.querySelector('.x').addEventListener('click', (e) => {
    e.stopPropagation();
    window.marbleTabs.close(tab.id);
  });
  el.addEventListener('pointerdown', (e) => press(e, el));
  el.addEventListener('auxclick', (e) => {
    if (e.button === 1) window.marbleTabs.close(Number(el.dataset.id));
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    window.marbleTabs.menu(Number(el.dataset.id));
  });
  return el;
}

function paint(el, tab) {
  el.setAttribute('aria-selected', String(tab.active));
  el.tabIndex = tab.active ? 0 : -1;
  el.toggleAttribute('data-loading', tab.loading);
  el.toggleAttribute('data-failed', tab.failed);
  el.toggleAttribute('data-kept', Boolean(tab.kept));
  if (tab.tone) el.style.setProperty('--tone', tab.tone);
  else el.style.removeProperty('--tone');
  const title = el.querySelector('.title');
  if (title.textContent !== tab.title) title.textContent = tab.title;
  el.title = tab.title;
  const slot = el.querySelector('.slot');
  const key = tab.icon || 'doc';
  if (slot.dataset.key !== key) {
    slot.dataset.key = key;
    if (tab.icon) {
      const img = document.createElement('img');
      img.className = 'icon';
      img.alt = '';
      img.draggable = false;
      img.src = tab.icon;
      img.addEventListener('error', () => (slot.innerHTML = DOC), { once: true });
      slot.replaceChildren(img);
    } else {
      slot.innerHTML = DOC;
    }
  }
}

function render(next) {
  state = next;
  // The app says which scheme the Mac is in; light-dark() follows it.
  document.documentElement.style.colorScheme = next.dark ? 'dark' : 'light';
  strip.style.setProperty('--inset', `${next.inset}px`);
  const seen = new Set();
  for (const tab of next.tabs) {
    let el = byId.get(tab.id);
    if (!el) {
      el = make(tab);
      byId.set(tab.id, el);
    }
    paint(el, tab);
    seen.add(tab.id);
  }
  for (const [id, el] of byId) {
    if (!seen.has(id)) {
      el.remove();
      byId.delete(id);
    }
  }
  // Put them in order, moving only what is out of place.
  next.tabs.forEach((tab, i) => {
    const el = byId.get(tab.id);
    if (tabsEl.children[i] !== el) tabsEl.insertBefore(el, tabsEl.children[i] ?? null);
  });
  addEl.hidden = next.tabs.some((t) => t.local === 'welcome');
  statusEl.hidden = !next.status;
  if (next.status) {
    statusEl.querySelector('span').textContent = next.status.label;
    statusEl.dataset.tone = next.status.tone;
  }
}

// ---- pressing and dragging

let drag = null;

function press(e, el) {
  if (e.button !== 0 || e.target.closest('.x')) return;
  const id = Number(el.dataset.id);
  // The tab opens on the way down, as a tab does.
  if (el.getAttribute('aria-selected') !== 'true') window.marbleTabs.select(id);
  const els = [...tabsEl.children];
  drag = {
    id,
    el,
    startX: e.clientX,
    from: els.indexOf(el),
    to: els.indexOf(el),
    rects: els.map((t) => t.getBoundingClientRect()),
    els,
    moving: false,
  };
  el.setPointerCapture(e.pointerId);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', cancel);
}

function move(e) {
  if (!drag) return;
  const dx = e.clientX - drag.startX;
  if (!drag.moving) {
    if (Math.abs(dx) < 4) return;
    drag.moving = true;
    tabsEl.setAttribute('data-dragging', '');
    drag.el.classList.add('lifted');
  }
  const { rects, from, els } = drag;
  const first = rects[0].left;
  const last = rects[rects.length - 1].right;
  const self = rects[from];
  const left = Math.max(first, Math.min(last - self.width, self.left + dx));
  drag.el.style.transform = `translateX(${left - self.left}px)`;
  // The slot is where the lifted tab's middle has reached.
  const middle = left + self.width / 2;
  let to = 0;
  rects.forEach((r, i) => {
    if (i !== from && middle >= r.left + r.width / 2) to = i < from ? i + 1 : i;
  });
  to = Math.min(to, rects.length - 1);
  if (middle < rects[0].left + rects[0].width / 2) to = 0;
  drag.to = to;
  els.forEach((t, i) => {
    if (i === from) return;
    let shift = 0;
    if (from < to && i > from && i <= to) shift = -self.width;
    if (from > to && i >= to && i < from) shift = self.width;
    t.style.transform = shift ? `translateX(${shift}px)` : '';
  });
}

function settle(commit) {
  if (!drag) return;
  const { el, els, from, to, rects, id, moving } = drag;
  el.removeEventListener('pointermove', move);
  el.removeEventListener('pointerup', release);
  el.removeEventListener('pointercancel', cancel);
  drag = null;
  if (!moving) return;
  const target = commit ? to : from;
  // Spring into the slot, then file the one move and let the next state
  // put every tab back at rest.
  const slotLeft = target >= from ? rects[target].right - rects[from].width : rects[target].left;
  el.classList.add('settling');
  el.style.transform = `translateX(${slotLeft - rects[from].left}px)`;
  if (!commit) els.forEach((t, i) => i !== from && (t.style.transform = ''));
  setTimeout(() => {
    tabsEl.removeAttribute('data-dragging');
    el.classList.remove('lifted', 'settling');
    els.forEach((t) => (t.style.transform = ''));
    if (commit && to !== from) window.marbleTabs.move(id, to);
  }, 200);
}

function release() {
  settle(true);
}

function cancel() {
  settle(false);
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drag) settle(false);
});

addEl.addEventListener('click', () => window.marbleTabs.add());
statusEl.addEventListener('click', () => window.marbleStatus.open());
window.marbleTabs.onState(render);

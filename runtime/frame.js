// The frame: the tabs around the drive's pages, the same in the Mac app and
// (Marble around Home, stage 4) in a browser. Home is pinned first and never
// closes; after it comes whatever is open, in the order it was opened. Back,
// forward and reload act on the open tab. A tab whose chat is working shows a
// dot that breathes, one waiting on you an amber ring, and a reply not yet
// read sets its title in ink. Tabs run along the top or down the side.
//
// It draws the state its host sends (one element per tab, kept by id so a tab
// moves rather than being redrawn) and asks the host what a press means. The
// host is `window.marbleTabs`: in the Mac app desktop/preload/strip.js, over
// IPC to desktop/lib/window.js. In the app this file is copied into
// desktop/ui at build (desktop/scripts/copy-frame.js), so the tabs draw with
// no network.
//
// Dragging a tab follows the pointer one to one along the row (or down the
// column), the others make room, and on release it springs into its slot and
// files one move. Pulled out of the frame, a tab leaves it for a window of its
// own that follows the pointer, or for another window's frame (in the app,
// desktop/lib/drag.js). From then on this frame only tells the host where the
// pointer is, which it keeps hearing for as long as the button is down. A tab
// from another window held over this frame gets a real slot among the tabs,
// so they make room for it with the same numbers it will land with.

const host = window.marbleTabs;
const frame = document.querySelector('.strip');
const tabsEl = document.querySelector('.tabs');
const addEl = document.querySelector('.add');
const statusEl = document.querySelector('.status');
const homeEl = document.querySelector('.home-tab');
const navEls = [...document.querySelectorAll('[data-nav]')];
const byId = new Map();
let state = { tabs: [], inset: 84, full: false, side: false, home: null, nav: {} };

// How far past the frame a tab has to be pulled before it leaves. The app
// takes a tab back into a frame a little nearer than this, so it doesn't
// flicker at the edge.
const TEAR = 28;

const DOC = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h4.6l2.9 2.9v7.6a.5.5 0 0 1-.5.5H4.5a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5z"/><path d="M9 2.6V5.5h2.9"/></svg>';
const CLOSE = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
const WORDS = { working: 'an agent is working', waiting: 'waiting on you' };

// ---- the axis: along the row on top, down the column on the side

const side = () => Boolean(state.side);
const lead = (r) => (side() ? r.top : r.left);
const tail = (r) => (side() ? r.bottom : r.right);
const extent = (r) => (side() ? r.height : r.width);
const along = (e) => (side() ? e.clientY : e.clientX);
const offsetLead = (el) => (side() ? el.offsetTop : el.offsetLeft);
const offsetExtent = (el) => (side() ? el.offsetHeight : el.offsetWidth);
const shift = (px) => (px ? (side() ? `translateY(${px}px)` : `translateX(${px}px)`) : '');

// ---- drawing a tab

function make(tab) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.setAttribute('role', 'tab');
  el.dataset.id = String(tab.id);
  el.innerHTML = `<span class="slot"></span><span class="title"></span><span class="mk" aria-hidden="true"></span><button class="x" type="button" title="Close tab (⌘W)" aria-label="Close tab">${CLOSE}</button>`;
  el.querySelector('.x').addEventListener('click', (e) => {
    e.stopPropagation();
    host.close(Number(el.dataset.id));
  });
  el.addEventListener('pointerdown', (e) => press(e, el));
  el.addEventListener('auxclick', (e) => {
    if (e.button === 1) host.close(Number(el.dataset.id));
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    host.menu(Number(el.dataset.id));
  });
  return el;
}

/** The mark a tab wears: working, waiting, or none, and its words for a
 *  screen reader and a resting pointer. */
function mark(el, tab) {
  const mk = el.querySelector('.mk');
  if (tab.mark) el.dataset.mark = tab.mark;
  else delete el.dataset.mark;
  el.toggleAttribute('data-unread', Boolean(tab.unread));
  const said = [tab.title, tab.mark ? WORDS[tab.mark] : null, tab.unread ? 'a reply you haven’t read' : null].filter(Boolean).join(', ');
  el.setAttribute('aria-label', said);
  el.title = said;
  if (mk) mk.hidden = !tab.mark;
}

function paint(el, tab) {
  el.setAttribute('aria-selected', String(Boolean(tab.active)));
  el.tabIndex = tab.active ? 0 : -1;
  el.toggleAttribute('data-loading', Boolean(tab.loading));
  el.toggleAttribute('data-failed', Boolean(tab.failed));
  el.toggleAttribute('data-kept', Boolean(tab.kept));
  if (tab.tone) el.style.setProperty('--tone', tab.tone);
  else el.style.removeProperty('--tone');
  const title = el.querySelector('.title');
  if (title.textContent !== tab.title) title.textContent = tab.title;
  mark(el, tab);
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

/** Home: pinned first, never closed or dragged. Its count is the chats that
 *  wait on you and aren't open in any tab. */
function paintHome(home) {
  homeEl.hidden = !home;
  if (!home) return;
  homeEl.setAttribute('aria-selected', String(Boolean(home.active)));
  homeEl.tabIndex = home.active ? 0 : -1;
  if (home.tone) homeEl.style.setProperty('--tone', home.tone);
  else homeEl.style.removeProperty('--tone');
  homeEl.toggleAttribute('data-loading', Boolean(home.loading));
  const n = Number(home.waiting) || 0;
  if (n) homeEl.dataset.mark = 'waiting';
  else delete homeEl.dataset.mark;
  homeEl.querySelector('.mk').hidden = !n;
  homeEl.querySelector('.n').textContent = n > 1 ? String(n) : '';
  const said = n ? `Home, ${n} ${n === 1 ? 'chat waits' : 'chats wait'} on you` : 'Home';
  homeEl.setAttribute('aria-label', said);
  homeEl.title = `${said} (⌘⇧H)`;
}

function paintNav(nav = {}) {
  for (const b of navEls) {
    const which = b.dataset.nav;
    b.disabled = which === 'reload' ? !nav.reload : !nav[which];
  }
}

function render(next) {
  const turned = Boolean(next.side) !== side();
  // Tabs that move because others came or went slide to their new places,
  // unless one is in the hand here, or springing into its slot, which places
  // them itself, or the frame turned from the top to the side.
  const animate = !turned && state.tabs.length > 0 && !settling && !(drag && drag.moving && !drag.away);
  const before = animate ? positions() : null;
  state = next;
  // The host says which scheme the Mac is in; light-dark() follows it.
  document.documentElement.style.colorScheme = next.dark ? 'dark' : 'light';
  document.documentElement.toggleAttribute('data-side', side());
  document.documentElement.toggleAttribute('data-full', Boolean(next.full));
  frame.style.setProperty('--inset', `${next.inset}px`);

  // A tab from another window keeps the room made for it while the rest are
  // put in order; one let go here lands from where it was held.
  let room = null;
  let landing = null;
  if (incoming) {
    if (incoming.dropped != null && next.tabs.some((t) => t.id === incoming.dropped)) {
      landing = { id: incoming.dropped, at: lead(incoming.el.getBoundingClientRect()) };
      endIncoming();
    } else {
      room = { el: incoming.el, at: roomIndex() };
      incoming.el.remove();
    }
  }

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
  if (room) tabsEl.insertBefore(room.el, realTabs()[room.at] ?? null);
  if (turned) for (const el of realTabs()) el.style.transform = '';
  if (before) flip(before);
  if (landing) land(byId.get(landing.id), landing.at);

  paintHome(next.home);
  paintNav(next.nav);
  addEl.hidden = !next.home;
  statusEl.hidden = !next.status;
  if (next.status) {
    statusEl.querySelector('span').textContent = next.status.label;
    statusEl.dataset.tone = next.status.tone;
  }
}

// ---- sliding into place

/** The tabs in the frame, without the room made for one from elsewhere. */
function realTabs() {
  return [...tabsEl.children].filter((el) => !el.classList.contains('incoming'));
}

/** Where each tab is on screen now, mid-slide or held included. */
function positions() {
  return new Map(realTabs().map((el) => [el, lead(el.getBoundingClientRect())]));
}

/** Each tab that has moved since `before` starts from where it was seen and
 *  slides to where it is (first, last, invert, play). */
function flip(before) {
  const live = [...before.keys()].filter((el) => el.isConnected);
  for (const el of live) {
    el.style.transition = 'none';
    el.style.transform = '';
  }
  const moved = new Set();
  for (const el of live) {
    const d = before.get(el) - lead(el.getBoundingClientRect());
    if (Math.abs(d) > 0.5) {
      el.style.transform = shift(d);
      moved.add(el);
    }
  }
  tabsEl.getBoundingClientRect();
  for (const el of live) {
    el.style.transition = '';
    if (moved.has(el)) el.style.transform = '';
  }
}

/** A tab let go here springs from where it was held into its slot. */
function land(el, from) {
  if (!el) return;
  el.style.transition = 'none';
  el.style.transform = '';
  const d = from - lead(el.getBoundingClientRect());
  if (Math.abs(d) < 0.5) {
    el.style.transition = '';
    return;
  }
  el.style.transform = shift(d);
  el.getBoundingClientRect();
  el.style.transition = '';
  el.style.transform = '';
}

// ---- pressing and dragging

let drag = null;
// A tab let go in the frame, springing into its slot before its move is filed.
let settling = false;

function press(e, el) {
  if (e.button !== 0 || e.target.closest('.x')) return;
  const id = Number(el.dataset.id);
  // The tab opens on the way down, as a tab does.
  if (el.getAttribute('aria-selected') !== 'true') host.select(id);
  const els = realTabs();
  const rect = el.getBoundingClientRect();
  drag = {
    id,
    el,
    pointer: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    start: along(e),
    grabX: e.clientX - rect.left,
    grabY: e.clientY - rect.top,
    width: rect.width,
    from: els.indexOf(el),
    to: els.indexOf(el),
    rects: els.map((t) => t.getBoundingClientRect()),
    els,
    alone: els.length === 1,
    moving: false,
    away: false,
  };
  // The row of tabs holds the pointer, not the tab: the tab may leave the
  // frame mid-drag, and the pointer has to keep coming here when it does.
  tabsEl.setPointerCapture(e.pointerId);
  tabsEl.addEventListener('pointermove', move);
  tabsEl.addEventListener('pointerup', release);
  tabsEl.addEventListener('pointercancel', cancel);
}

/** The pointer in screen points, which is what the app places windows by. */
const at = (e) => ({ x: e.screenX, y: e.screenY });

/** Past the frame far enough to leave it. Not in full screen, where there is
 *  no room beside the window for another. On top, below the strip or off the
 *  window's edges; on the side, out to the right of the column, or off it. */
function pulledOut(e) {
  if (state.full) return false;
  if (side()) return e.clientX > frame.offsetWidth + TEAR || e.clientX < -TEAR || e.clientY < -TEAR || e.clientY > innerHeight + TEAR;
  return e.clientY > frame.offsetHeight + TEAR || e.clientY < -TEAR || e.clientX < -TEAR || e.clientX > innerWidth + TEAR;
}

function move(e) {
  if (!drag) return;
  if (drag.away) {
    host.dragMove(at(e));
    return;
  }
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.moving) {
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    drag.moving = true;
    // A window's only tab is the window: it comes along at once.
    if (drag.alone && !state.full) return leave(e);
    tabsEl.setAttribute('data-dragging', '');
    drag.el.classList.add('lifted');
  }
  if (pulledOut(e)) return leave(e);
  const { rects, from, els } = drag;
  const d = along(e) - drag.start;
  const first = lead(rects[0]);
  const last = tail(rects[rects.length - 1]);
  const self = rects[from];
  const pos = Math.max(first, Math.min(last - extent(self), lead(self) + d));
  drag.el.style.transform = shift(pos - lead(self));
  // The slot is where the lifted tab's middle has reached.
  const middle = pos + extent(self) / 2;
  let to = 0;
  rects.forEach((r, i) => {
    if (i !== from && middle >= lead(r) + extent(r) / 2) to = i < from ? i + 1 : i;
  });
  to = Math.min(to, rects.length - 1);
  if (middle < lead(rects[0]) + extent(rects[0]) / 2) to = 0;
  drag.to = to;
  els.forEach((t, i) => {
    if (i === from) return;
    let by = 0;
    if (from < to && i > from && i <= to) by = -extent(self);
    if (from > to && i >= to && i < from) by = extent(self);
    t.style.transform = shift(by);
  });
}

/** The tab leaves the frame; the host carries it from here. The others close
 *  up when the host's next state no longer has it. */
function leave(e) {
  drag.away = true;
  tabsEl.removeAttribute('data-dragging');
  drag.el.classList.remove('lifted');
  if (drag.alone) drag.el.style.transform = '';
  else drag.el.style.visibility = 'hidden';
  host.dragStart(drag.id, { grabX: drag.grabX, grabY: drag.grabY, width: drag.width, ...at(e) });
}

/** Lets go of the pointer and forgets the drag. */
function stop() {
  if (!drag) return null;
  const was = drag;
  tabsEl.removeEventListener('pointermove', move);
  tabsEl.removeEventListener('pointerup', release);
  tabsEl.removeEventListener('pointercancel', cancel);
  try {
    if (tabsEl.hasPointerCapture(was.pointer)) tabsEl.releasePointerCapture(was.pointer);
  } catch {
    // Already let go.
  }
  drag = null;
  // A tab that left is gone from the next state; one the host didn't take
  // (the window went full screen as it left) shows again.
  if (was.away) setTimeout(() => (was.el.style.visibility = ''), 400);
  return was;
}

function settle(commit) {
  const was = stop();
  if (!was || !was.moving || was.away) return;
  const { el, els, from, to, rects, id } = was;
  const target = commit ? to : from;
  // Spring into the slot, then file the one move; the next state puts every
  // tab at rest from where it is (render, flip), so nothing jumps.
  const slot = target >= from ? tail(rects[target]) - extent(rects[from]) : lead(rects[target]);
  el.classList.add('settling');
  el.style.transform = shift(slot - lead(rects[from]));
  if (!commit) els.forEach((t, i) => i !== from && (t.style.transform = ''));
  settling = true;
  setTimeout(() => {
    settling = false;
    tabsEl.removeAttribute('data-dragging');
    el.classList.remove('lifted', 'settling');
    if (commit && to !== from) host.move(id, to);
    else els.forEach((t) => (t.style.transform = ''));
  }, 200);
}

function release(e) {
  if (drag?.away) {
    const p = at(e);
    stop();
    host.dragEnd(p);
  } else {
    settle(true);
  }
}

function cancel() {
  if (drag?.away) {
    stop();
    host.dragCancel();
  } else {
    settle(false);
  }
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drag) cancel();
});

// The host ended the drag (Escape, wherever the keyboard was): the tab is on
// its way back, in the next state.
host.onStop(() => {
  if (drag?.away) stop();
});

// ---- a tab from another window, held over this frame

let incoming = null;

/** Where among the tabs the room made for an arriving tab is. */
function roomIndex() {
  if (!incoming) return null;
  let i = 0;
  for (const el of tabsEl.children) {
    if (el === incoming.el) return i;
    if (!el.classList.contains('incoming')) i += 1;
  }
  return i;
}

/** Where a tab let go now would land, for the host (dropIndex). */
function dropIndex() {
  return incoming && incoming.dropped == null ? roomIndex() : null;
}
window.dropIndex = dropIndex;

function over({ x, y, grabX, grabY = 16, width, tab }) {
  if (incoming && incoming.id !== tab.id) endIncoming();
  const reals = realTabs();
  const box = tabsEl.getBoundingClientRect();
  const base = lead(box);
  const p = side() ? y : x;
  if (!incoming) {
    const el = document.createElement('div');
    el.className = 'tab incoming';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="slot"></span><span class="title"></span><span class="mk" aria-hidden="true"></span>';
    incoming = { el, id: tab.id, dropped: null };
    tabsEl.setAttribute('data-incoming', '');
    const size = reals[0] ? offsetExtent(reals[0]) : side() ? 32 : 220;
    const grab = side() ? grabY : grabX * (size / width);
    const before = positions();
    tabsEl.insertBefore(el, reals[slotFor(p - grab, reals, base, reals.length, 0)] ?? null);
    flip(before);
  }
  const el = incoming.el;
  paint(el, { ...tab, active: false, kept: false });
  const size = offsetExtent(el);
  // The same place on the tab as was held, on a tab perhaps narrower here.
  const grab = side() ? Math.max(4, Math.min(grabY, size - 4)) : Math.max(8, Math.min(grabX * (size / width), size - 8));
  const edge = p - grab;
  const now = roomIndex();
  const to = slotFor(edge, reals, base, now, size);
  if (to !== now) {
    const before = positions();
    tabsEl.insertBefore(el, reals[to] ?? null);
    flip(before);
  }
  // One to one with the pointer, from the slot it has.
  el.style.transform = shift(edge - (base + offsetLead(el)));
}

/** The slot nearest a held tab whose leading edge is at `edge`: after every
 *  tab whose middle that edge has passed, so the room opens under the tab.
 *  Read as the tabs would sit without the room (the ones after it are pushed
 *  along by `size`), so moving the room never moves the answer. */
function slotFor(edge, reals, base, room, size) {
  let to = 0;
  reals.forEach((t, i) => {
    const start = base + offsetLead(t) - (i >= room ? size : 0);
    if (start + offsetExtent(t) / 2 < edge) to = i + 1;
  });
  return to;
}

function endIncoming() {
  if (!incoming) return;
  incoming.el.remove();
  incoming = null;
  tabsEl.removeAttribute('data-incoming');
}

host.onOver(over);
host.onLeave(({ dropped } = {}) => {
  if (!incoming) return;
  if (dropped != null && dropped === incoming.id) {
    // It is coming: the room stays until the state that has it arrives.
    incoming.dropped = dropped;
    const was = incoming;
    setTimeout(() => {
      if (incoming === was) {
        const before = positions();
        endIncoming();
        flip(before);
      }
    }, 1500);
    return;
  }
  const before = positions();
  endIncoming();
  flip(before);
});

// ---- Home, the buttons, and the frame itself

homeEl.addEventListener('pointerdown', (e) => {
  if (e.button === 0) host.home();
});
homeEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    host.home();
  }
});
homeEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (state.home) host.menu(state.home.id);
});
for (const b of navEls) b.addEventListener('click', () => host[b.dataset.nav]?.());
addEl.addEventListener('click', () => host.add());
statusEl.addEventListener('click', () => window.marbleStatus?.open());
// Anywhere else in the frame: what it offers about itself (tabs on the top
// or the side).
frame.addEventListener('contextmenu', (e) => {
  if (e.target.closest('.tab, .home-tab, button')) return;
  e.preventDefault();
  host.frameMenu?.();
});
host.onState(render);

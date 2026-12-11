// The tab strip. It draws the state the app sends (one element per tab, kept
// by id so a tab moves rather than being redrawn) and asks the app for what a
// press means. Dragging a tab follows the pointer one to one, the others make
// room, and on release it springs into its slot and files one move.
//
// Pulled past the strip, a tab leaves it (lib/drag.js): for a window of its
// own that follows the pointer, or for another window's strip. From then on
// this strip only tells the app where the pointer is, which it keeps hearing
// for as long as the button is down, wherever the pointer goes. A tab from
// another window held over this strip gets a real slot among the tabs, so they
// make room for it with the same numbers it will land with.

const tabsEl = document.querySelector('.tabs');
const addEl = document.querySelector('.add');
const strip = document.querySelector('.strip');
const statusEl = document.querySelector('.status');
const byId = new Map();
let state = { tabs: [], inset: 84, full: false };

// How far past the strip (below it, or off the window's top or sides) a tab
// has to be pulled before it leaves. lib/drag.js takes a tab back into a strip
// a little nearer than this (NEAR.enter), so it doesn't flicker at the edge.
const TEAR = 28;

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
  // Tabs that move because others came or went slide to their new places,
  // unless one is in the hand here, or springing into its slot, which places
  // them itself.
  const animate = state.tabs.length > 0 && !settling && !(drag && drag.moving && !drag.away);
  const before = animate ? positions() : null;
  state = next;
  // The app says which scheme the Mac is in; light-dark() follows it.
  document.documentElement.style.colorScheme = next.dark ? 'dark' : 'light';
  strip.style.setProperty('--inset', `${next.inset}px`);

  // A tab from another window keeps the room made for it while the rest are
  // put in order; one let go here lands from where it was held.
  let room = null;
  let landing = null;
  if (incoming) {
    if (incoming.dropped != null && next.tabs.some((t) => t.id === incoming.dropped)) {
      landing = { id: incoming.dropped, left: incoming.el.getBoundingClientRect().left };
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
  if (before) flip(before);
  if (landing) land(byId.get(landing.id), landing.left);

  addEl.hidden = next.tabs.some((t) => t.local === 'welcome');
  statusEl.hidden = !next.status;
  if (next.status) {
    statusEl.querySelector('span').textContent = next.status.label;
    statusEl.dataset.tone = next.status.tone;
  }
}

// ---- sliding into place

/** The tabs in the strip, without the room made for one from elsewhere. */
function realTabs() {
  return [...tabsEl.children].filter((el) => !el.classList.contains('incoming'));
}

/** Where each tab is on screen now, mid-slide or held included. */
function positions() {
  return new Map(realTabs().map((el) => [el, el.getBoundingClientRect().left]));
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
    const d = before.get(el) - el.getBoundingClientRect().left;
    if (Math.abs(d) > 0.5) {
      el.style.transform = `translateX(${d}px)`;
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
  const d = from - el.getBoundingClientRect().left;
  if (Math.abs(d) < 0.5) {
    el.style.transition = '';
    return;
  }
  el.style.transform = `translateX(${d}px)`;
  el.getBoundingClientRect();
  el.style.transition = '';
  el.style.transform = '';
}

// ---- pressing and dragging

let drag = null;
// A tab let go in the strip, springing into its slot before its move is filed.
let settling = false;

function press(e, el) {
  if (e.button !== 0 || e.target.closest('.x')) return;
  const id = Number(el.dataset.id);
  // The tab opens on the way down, as a tab does.
  if (el.getAttribute('aria-selected') !== 'true') window.marbleTabs.select(id);
  const els = realTabs();
  const rect = el.getBoundingClientRect();
  drag = {
    id,
    el,
    pointer: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    grabX: e.clientX - rect.left,
    grabY: e.clientY,
    width: rect.width,
    from: els.indexOf(el),
    to: els.indexOf(el),
    rects: els.map((t) => t.getBoundingClientRect()),
    els,
    alone: els.length === 1,
    moving: false,
    away: false,
  };
  // The strip's row of tabs holds the pointer, not the tab: the tab may leave
  // the strip mid-drag, and the pointer has to keep coming here when it does.
  tabsEl.setPointerCapture(e.pointerId);
  tabsEl.addEventListener('pointermove', move);
  tabsEl.addEventListener('pointerup', release);
  tabsEl.addEventListener('pointercancel', cancel);
}

/** The pointer in screen points, which is what the app places windows by. */
const at = (e) => ({ x: e.screenX, y: e.screenY });

/** Past the strip far enough to leave it. Not in full screen, where there is
 *  no room beside the window for another. */
function pulledOut(e) {
  if (state.full) return false;
  return e.clientY > strip.offsetHeight + TEAR || e.clientY < -TEAR || e.clientX < -TEAR || e.clientX > innerWidth + TEAR;
}

function move(e) {
  if (!drag) return;
  if (drag.away) {
    window.marbleTabs.dragMove(at(e));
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

/** The tab leaves the strip; the app carries it from here (lib/drag.js). The
 *  others close up when the app's next state no longer has it. */
function leave(e) {
  drag.away = true;
  tabsEl.removeAttribute('data-dragging');
  drag.el.classList.remove('lifted');
  if (drag.alone) drag.el.style.transform = '';
  else drag.el.style.visibility = 'hidden';
  window.marbleTabs.dragStart(drag.id, { grabX: drag.grabX, grabY: drag.grabY, width: drag.width, ...at(e) });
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
  // A tab that left is gone from the next state; one the app didn't take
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
  const slotLeft = target >= from ? rects[target].right - rects[from].width : rects[target].left;
  el.classList.add('settling');
  el.style.transform = `translateX(${slotLeft - rects[from].left}px)`;
  if (!commit) els.forEach((t, i) => i !== from && (t.style.transform = ''));
  settling = true;
  setTimeout(() => {
    settling = false;
    tabsEl.removeAttribute('data-dragging');
    el.classList.remove('lifted', 'settling');
    if (commit && to !== from) window.marbleTabs.move(id, to);
    else els.forEach((t) => (t.style.transform = ''));
  }, 200);
}

function release(e) {
  if (drag?.away) {
    const p = at(e);
    stop();
    window.marbleTabs.dragEnd(p);
  } else {
    settle(true);
  }
}

function cancel() {
  if (drag?.away) {
    stop();
    window.marbleTabs.dragCancel();
  } else {
    settle(false);
  }
}

addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && drag) cancel();
});

// The app ended the drag (Escape, wherever the keyboard was): the tab is on
// its way back, in the next state.
window.marbleTabs.onStop(() => {
  if (drag?.away) stop();
});

// ---- a tab from another window, held over this strip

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

/** Where a tab let go now would land, for lib/window.js (dropIndex). */
function dropIndex() {
  return incoming && incoming.dropped == null ? roomIndex() : null;
}
window.dropIndex = dropIndex;

function over({ x, grabX, width, tab }) {
  if (incoming && incoming.id !== tab.id) endIncoming();
  const reals = realTabs();
  const base = tabsEl.getBoundingClientRect().left;
  if (!incoming) {
    const el = document.createElement('div');
    el.className = 'tab incoming';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="slot"></span><span class="title"></span>';
    incoming = { el, id: tab.id, dropped: null };
    tabsEl.setAttribute('data-incoming', '');
    const w = reals[0]?.offsetWidth ?? 220;
    const before = positions();
    tabsEl.insertBefore(el, reals[slotFor(x - grabX * (w / width), reals, base, reals.length, 0)] ?? null);
    flip(before);
  }
  const el = incoming.el;
  paint(el, { ...tab, active: false, kept: false });
  const w = el.offsetWidth;
  // The same place on the tab as was held, on a tab perhaps narrower here.
  const grab = Math.max(8, Math.min(grabX * (w / width), w - 8));
  const left = x - grab;
  const now = roomIndex();
  const to = slotFor(left, reals, base, now, w);
  if (to !== now) {
    const before = positions();
    tabsEl.insertBefore(el, reals[to] ?? null);
    flip(before);
  }
  // One to one with the pointer, from the slot it has.
  el.style.transform = `translateX(${left - (base + el.offsetLeft)}px)`;
}

/** The slot nearest a held tab whose left edge is at `edge`: after every tab
 *  whose middle that edge has passed, so the room opens under the tab. Read
 *  as the tabs would sit without the room (the ones after it are pushed
 *  along by `w`), so moving the room never moves the answer. */
function slotFor(edge, reals, base, room, w) {
  let to = 0;
  reals.forEach((t, i) => {
    const left = base + t.offsetLeft - (i >= room ? w : 0);
    if (left + t.offsetWidth / 2 < edge) to = i + 1;
  });
  return to;
}

function endIncoming() {
  if (!incoming) return;
  incoming.el.remove();
  incoming = null;
  tabsEl.removeAttribute('data-incoming');
}

window.marbleTabs.onOver(over);
window.marbleTabs.onLeave(({ dropped } = {}) => {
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

addEl.addEventListener('click', () => window.marbleTabs.add());
statusEl.addEventListener('click', () => window.marbleStatus.open());
window.marbleTabs.onState(render);

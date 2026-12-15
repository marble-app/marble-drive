// The frame: the tabs around the drive's pages, the same in the Mac app and
// (Marble around Home, stage 4) in a browser. Home is pinned first and never
// closes; after it comes whatever is open, in the order it was opened. Back,
// forward and reload act on the open tab. A tab whose chat is working shows a
// dot that breathes, one waiting on you an amber ring, and a reply not yet
// read sets its title in ink. Tabs run along the top or down the side.
//
// Tabs sit in project groups, each its folder two levels down (the host says
// which: desktop/lib/groups.js), and no tab's name is ever cut short. Along
// the top, the group you are in shows its tabs by their whole names after
// the group's name; every other group folds into its name and how many tabs
// it holds, and pressing that opens the one you used last there. A group of
// one tab is just that tab. What doesn't fit folds away into the Tabs button,
// least used first. Down the side, every group has its name over its tabs, a
// name too long for one line takes two, the column is as wide as you drag it,
// and the tabs closed lately sit at its foot.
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
//
// How it moves (the Design System's Motion, and the study "Tabs by Project"):
// whatever comes into the frame (a tab opened, a group's tabs opening out of
// its name, a name) opens its own room from nothing, and whatever leaves
// closes its room, its words fading first; everything else is carried along
// by those edges, so nothing jumps and nothing crosses the strip. A thing
// that stays but has somewhere else to be slides there. A mark grows in from
// its centre, and a dot at work opens into the ring when its chat turns to
// you. A count rises into place. Under the hand nothing eases: a drag tracks
// the pointer, and while the window is resized, folds happen at once. A
// window opens with everything where it is.

const host = window.marbleTabs;
const frame = document.querySelector('.strip');
const tabsEl = document.querySelector('.tabs');
const addEl = document.querySelector('.add');
const statusEl = document.querySelector('.status');
const homeEl = document.querySelector('.home-tab');
const agentsEl = document.querySelector('.agents-tab');
const sideEl = document.querySelector('.side-toggle');
const belowEl = document.querySelector('.below');
const aboveEl = document.querySelector('.above');
const allEl = document.querySelector('.all');
const closedEl = document.querySelector('.closed');
const resizeEl = document.querySelector('.resize');
const navEls = [...document.querySelectorAll('[data-nav]')];
const byId = new Map();
// Each group's name (keyed by group), and the "+2" after a group along the
// top whose tabs didn't all fit.
const heads = new Map();
const extras = new Map();
let state = { tabs: [], inset: 84, full: false, side: false, home: null, nav: {}, closed: [] };
let groups = [];

// How far past the frame a tab has to be pulled before it leaves. The app
// takes a tab back into a frame a little nearer than this, so it doesn't
// flicker at the edge.
const TEAR = 28;

const CHEV = '<svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';
const DOC = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.5h4.6l2.9 2.9v7.6a.5.5 0 0 1-.5.5H4.5a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5z"/><path d="M9 2.6V5.5h2.9"/></svg>';
const CHAT = '<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.6A1.6 1.6 0 0 1 4.6 3h6.8A1.6 1.6 0 0 1 13 4.6v4.8A1.6 1.6 0 0 1 11.4 11H7.2L4.6 13v-2A1.6 1.6 0 0 1 3 9.4z"/></svg>';
const CLOSE = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';
const WORDS = { working: 'an agent is working', waiting: 'waiting on you', unread: 'a reply you haven’t read' };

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

/** The mark a tab wears: an amber ring while its chat waits on you, a dot
 *  that breathes while an agent works, else a still ink dot for a reply you
 *  haven't read; and its words for a screen reader and a resting pointer. */
function mark(el, tab) {
  const mk = el.querySelector('.mk');
  const m = tab.mark || (tab.unread && !tab.active ? 'unread' : null);
  if (m) el.dataset.mark = m;
  else delete el.dataset.mark;
  el.toggleAttribute('data-unread', Boolean(tab.unread));
  const said = [tab.title, tab.mark ? WORDS[tab.mark] : null, tab.unread ? 'a reply you haven’t read' : null].filter(Boolean).join(', ');
  el.setAttribute('aria-label', said);
  el.title = said;
  if (mk) mk.hidden = !m;
}

function paint(el, tab) {
  el.dataset.group = tab.group?.key ?? '';
  // A page with no icon of its own wears its project's colour on the
  // page or chat glyph, so a lone tab still says which project it is.
  if (tab.group?.color) el.style.setProperty('--g', tab.group.color);
  else el.style.removeProperty('--g');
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
  const key = tab.icon || (tab.chat ? 'chat' : 'doc');
  if (slot.dataset.key !== key) {
    slot.dataset.key = key;
    if (tab.icon) {
      const img = document.createElement('img');
      img.className = 'icon';
      img.alt = '';
      img.draggable = false;
      img.src = tab.icon;
      img.addEventListener('error', () => (slot.innerHTML = tab.chat ? CHAT : DOC), { once: true });
      slot.replaceChildren(img);
    } else {
      slot.innerHTML = tab.chat ? CHAT : DOC;
    }
  }
}

/** Agents: pinned beside Home, never closed or dragged. It says what the
 *  chats open in no tab are doing: how many wait on you, by number, with
 *  the amber ring; else a dot that breathes while any is at work. */
function paintAgents(agents) {
  agentsEl.hidden = !agents;
  if (!agents) return;
  agentsEl.setAttribute('aria-selected', String(Boolean(agents.active)));
  agentsEl.tabIndex = agents.active ? 0 : -1;
  if (agents.tone) agentsEl.style.setProperty('--tone', agents.tone);
  else agentsEl.style.removeProperty('--tone');
  agentsEl.toggleAttribute('data-loading', Boolean(agents.loading));
  const waiting = Number(agents.waiting) || 0;
  const working = Number(agents.working) || 0;
  const m = waiting ? 'waiting' : working ? 'working' : null;
  if (m) agentsEl.dataset.mark = m;
  else delete agentsEl.dataset.mark;
  agentsEl.querySelector('.mk').hidden = !m;
  count(agentsEl.querySelector('.n'), waiting ? String(waiting) : '');
  const parts = [
    waiting ? `${waiting} ${waiting === 1 ? 'chat waits' : 'chats wait'} on you` : null,
    working ? `${working} at work` : null,
  ].filter(Boolean);
  const said = parts.length ? `Agents: ${parts.join(', ')}, in no tab` : 'Agents';
  agentsEl.setAttribute('aria-label', said);
  agentsEl.title = `${said} (⌘⇧A)`;
}

/** Home: pinned first, never closed or dragged. */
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
  count(homeEl.querySelector('.n'), n > 1 ? String(n) : '');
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
  // What comes, goes or moves because of this state opens, closes or slides
  // (choreograph), unless one is in the hand here, or springing into its
  // slot, which places them itself, or the frame turned from the top to the
  // side (the app crossfades that), or the window is being resized, or the
  // window has only just opened.
  const animate = !turned && state.tabs.length > 0 && !settling && !(drag && drag.moving && !drag.away) && moving();
  const before = animate ? capture() : null;
  if (turned || !state.tabs.length) still(2);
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
  // Each group's name, then its tabs, then the "+2" of any that didn't fit
  // along the top, put in order by moving only what is out of place.
  groups = groupsOf(next.tabs);
  const want = [];
  const keys = new Set();
  for (const g of groups) {
    keys.add(g.key);
    want.push(headFor(g));
    for (const tab of g.tabs) want.push(byId.get(tab.id));
    want.push(extraFor(g));
  }
  for (const [key, el] of heads) if (!keys.has(key)) (el.remove(), heads.delete(key));
  for (const [key, el] of extras) if (!keys.has(key)) (el.remove(), extras.delete(key));
  // A copy on its way out (a ghost) keeps its place among them.
  let kids = drawnKids();
  want.forEach((el, i) => {
    if (kids[i] !== el) {
      tabsEl.insertBefore(el, kids[i] ?? null);
      kids = drawnKids();
    }
  });
  show(groups);
  if (room) tabsEl.insertBefore(room.el, allTabs()[room.at] ?? null);
  if (turned) {
    for (const el of realTabs()) el.style.transform = '';
    settleAll();
  }

  paintHome(next.home);
  paintAgents(next.agents);
  paintNav(next.nav);
  sideEl.title = side() ? 'Tabs along the top (⌃⌘S)' : 'Tabs down the side (⌃⌘S)';
  sideEl.setAttribute('aria-label', side() ? 'Tabs along the top' : 'Tabs down the side');
  sideEl.setAttribute('aria-pressed', String(side()));
  paintClosed(next.closed ?? []);
  addEl.hidden = !next.home;
  allEl.hidden = side() || !next.tabs.length;
  frame.style.setProperty('--side-width', next.sideWidth ? `${next.sideWidth}px` : '');
  fit();
  const landed = landing ? byId.get(landing.id) : null;
  if (before) choreograph(before, landed);
  if (landed) land(landed, landing.at);
  statusEl.hidden = !next.status;
  if (next.status) {
    statusEl.querySelector('span').textContent = next.status.label;
    statusEl.dataset.tone = next.status.tone;
  }
}

// ---- sliding into place

/** Every tab in the frame, drawn or folded, in the host's order, without the
 *  room made for one from elsewhere. */
function allTabs() {
  return [...tabsEl.children].filter((el) => el.classList.contains('tab') && !el.classList.contains('incoming') && !el.classList.contains('ghost'));
}

/** Every tab, name and "+2" in the frame, without copies on their way out. */
function drawnKids() {
  return [...tabsEl.children].filter((el) => !el.classList.contains('ghost'));
}

/** The tabs drawn now: what a press, a drag and a slide go by. */
function realTabs() {
  return allTabs().filter((el) => !el.hidden);
}

// ---- motion
//
// The Design System's clocks (05 · Motion), the same numbers frame.css
// names: what comes in opens its room on T.slow, what leaves closes its room
// on T.close with no bounce, a count rises on T.base. Each is a Web
// Animation tagged MOTION, so the frame can measure what fits as if every
// one had already finished (atRest), and a state that changes again mid-way
// carries on from wherever things are.

const T = { fast: 110, base: 200, close: 260, slow: 340 };
const EASE_OUT = 'cubic-bezier(.22, 1, .36, 1)';
const MOTION = 'frame-motion';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// While a room opens or closes, what overflows it is drawn, not cut.
const CLIP = { x: 'inset(-8px 0 -8px -14px)', y: 'inset(0 -8px 0 -8px)' };

/** Whether a change now should move: not with Reduce Motion, and not while
 *  the frame is still (opening, being resized, turning to the side). */
function moving() {
  return !reduced.matches && !document.documentElement.hasAttribute('data-still');
}

/** Holds everything still for the next few frames: a window opening, a
 *  resize under the hand, the frame turning. */
let stillFrames = 0;
function still(frames) {
  document.documentElement.setAttribute('data-still', '');
  stillFrames = Math.max(stillFrames, frames);
  if (still.ticking) return;
  still.ticking = true;
  const tick = () => {
    stillFrames -= 1;
    if (stillFrames > 0) return requestAnimationFrame(tick);
    still.ticking = false;
    document.documentElement.removeAttribute('data-still');
  };
  requestAnimationFrame(tick);
}

/** Runs `fn` with every motion as it will be when it has finished and the
 *  copies on their way out gone: what fits is decided by where things rest,
 *  not where they are mid-way. */
function atRest(fn) {
  const held = [];
  for (const a of document.getAnimations()) {
    if (a.id !== MOTION || a.playState === 'finished') continue;
    held.push([a, a.currentTime ?? 0, a.playState]);
    a.pause();
    a.currentTime = a.effect.getComputedTiming().endTime;
  }
  const top = tabsEl.scrollTop;
  tabsEl.setAttribute('data-rest', '');
  // Fitting tries things on and takes them off again; nothing it shows on
  // the way counts as appearing (choreograph says what really did).
  document.documentElement.setAttribute('data-fitting', '');
  try {
    return fn();
  } finally {
    document.documentElement.removeAttribute('data-fitting');
    tabsEl.removeAttribute('data-rest');
    if (tabsEl.scrollTop !== top) tabsEl.scrollTop = top;
    for (const [a, t, was] of held) {
      a.currentTime = t;
      if (was === 'running') a.play();
    }
  }
}

/** Ends every motion where it is going: the frame turned, or the window is
 *  in the hand. */
function settleAll() {
  for (const a of document.getAnimations()) if (a.id === MOTION) a.finish();
  for (const g of tabsEl.querySelectorAll(':scope > .ghost')) g.remove();
  tabsEl.removeAttribute('data-moving');
}

/** Where each tab, name and "+2" is drawn now, mid-way included, before a
 *  state changes it; and the + and Tabs buttons, which ride after them. */
function capture() {
  const seen = new Map();
  let prev = null;
  for (const el of drawnKids()) {
    if (el.hidden || el.classList.contains('incoming')) continue;
    seen.set(el, { r: el.getBoundingClientRect(), prev });
    prev = el;
  }
  for (const el of [addEl, allEl]) if (!el.hidden) seen.set(el, { r: el.getBoundingClientRect(), outside: true });
  // The counts and marks fitting may change: what they said, and which
  // marks were in sight.
  seen.counts = new Map([...frame.querySelectorAll(COUNTED)].map((el) => [el, el.offsetParent ? el.textContent : '']));
  seen.marks = new Set([...frame.querySelectorAll(MARKED)].filter(shown));
  return seen;
}
const COUNTED = '.group-head:not(.ghost) .n, .extra:not(.ghost) .n, .all .more';
const MARKED = '.group-head:not(.ghost) > .mk, .extra:not(.ghost) > .mk, .all > .mk';

const shown = (mk) => Boolean(mk.offsetParent) && !mk.hasAttribute('data-spare');
const restAt = (el) => (side() ? el.offsetTop : el.offsetLeft);
const sizeAt = (el) => (side() ? el.offsetHeight : el.offsetWidth);

/**
 * From what was drawn (`before`) to what is drawn now. What left closes its
 * room where it was; what came opens its room where it is; everything else
 * is carried by those edges, and slides from where it was seen only if it
 * has somewhere else to be (an order changed, a name grew a count). One
 * already on its way to the same place carries on undisturbed.
 */
function choreograph(before, skip) {
  const axis = side() ? 'y' : 'x';
  const now = drawnKids().filter((el) => !el.hidden && !el.classList.contains('incoming'));
  const arriving = now.filter((el) => !before.has(el) && el !== skip);
  const leaving = [...before].filter(([el, b]) => !b.outside && (!el.isConnected || el.hidden));
  // A whole new set (a window's worth arriving at once) isn't a change to
  // watch: it is simply there.
  if (arriving.length + leaving.length > 16) return;
  const stay = [...now.filter((el) => before.has(el)), ...[addEl, allEl].filter((el) => !el.hidden && before.has(el))];
  const rest = atRest(() => new Map(stay.map((el) => [el, { at: restAt(el), size: sizeAt(el) }])));

  const ghosts = new Map();
  for (const [el, b] of leaving) {
    const g = shut(el, b.r, { axis, after: ghosts.get(b.prev) ?? b.prev });
    if (g) ghosts.set(el, g);
  }
  for (const el of arriving) grow(el, { axis });
  // One that stays but has a new size (a name taking its count, a tab its
  // mark, the Tabs button its "4 more") widens or narrows to it, and
  // carries what follows with its edge.
  for (const el of stay) resize(el, before.get(el).r, rest.get(el).size, axis);

  const moved = [];
  for (const el of stay) {
    const at = rest.get(el).at;
    if (el._slide?.playState === 'running' && el._rest != null && Math.abs(el._rest - at) < 0.5) continue;
    el._slide?.cancel();
    el._slide = null;
    el._rest = at;
    moved.push(el);
  }
  for (const el of moved) {
    if (!el.style.transform) continue;
    el.style.transition = 'none';
    el.style.transform = '';
  }
  const rects = moved.map((el) => el.getBoundingClientRect());
  moved.forEach((el, i) => {
    const was = before.get(el).r;
    const dx = was.left - rects[i].left;
    const dy = was.top - rects[i].top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    el._slide = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: T.slow, easing: EASE_OUT, id: MOTION });
  });
  tabsEl.getBoundingClientRect();
  for (const el of moved) el.style.transition = '';
  // Counts that fitting changed: one appearing fades in, one changing rises
  // to its new number; a mark that wasn't in sight grows in from its centre.
  for (const el of frame.querySelectorAll(COUNTED)) {
    const was = before.counts.get(el) ?? '';
    const said = el.offsetParent ? el.textContent : '';
    if (!said || said === was) continue;
    el.animate(was ? [{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], { duration: T.base, easing: EASE_OUT });
  }
  for (const mk of frame.querySelectorAll(MARKED)) {
    if (!shown(mk) || before.marks.has(mk)) continue;
    mk.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none' }], { duration: T.slow, easing: EASE_OUT });
  }
  busy(T.slow);
}

/** `el` stays but takes a new size: from the size it was drawn at to the
 *  one it rests at. One already on its way to that size carries on. */
function resize(el, was, to, axis) {
  const from = axis === 'y' ? was.height : was.width;
  if (el._size?.playState === 'running' && el._sizeTo != null && Math.abs(el._sizeTo - to) < 0.5) return;
  if (Math.abs(from - to) < 0.5) return;
  el._size?.cancel();
  const dim = axis === 'y' ? 'height' : 'width';
  const min = axis === 'y' ? 'minHeight' : 'minWidth';
  el._sizeTo = to;
  el._size = el.animate([{ [dim]: `${from}px`, [min]: '0px', clipPath: CLIP[axis] }, { [dim]: `${to}px`, [min]: '0px', clipPath: CLIP[axis] }], { duration: T.slow, easing: EASE_OUT, id: MOTION });
}

/** Marks the row as moving for `ms`, and says again what the column cuts
 *  once everything has come to rest. */
function busy(ms) {
  tabsEl.setAttribute('data-moving', '');
  clearTimeout(busy.timer);
  busy.timer = setTimeout(() => {
    tabsEl.removeAttribute('data-moving');
    scrolled();
  }, ms + 40);
}

/** The size an element takes along `axis` (and the room around it). */
function extentOf(el, axis, r = el.getBoundingClientRect()) {
  const cs = getComputedStyle(el);
  return axis === 'y'
    ? { height: `${r.height}px`, minHeight: '0px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom }
    : { width: `${r.width}px`, minWidth: '0px', paddingLeft: cs.paddingLeft, paddingRight: cs.paddingRight, marginLeft: cs.marginLeft, marginRight: cs.marginRight };
}
const nothing = (full) => Object.fromEntries(Object.keys(full).map((k) => [k, '0px']));

/** Opens a room from nothing for `el`, which is already where it belongs:
 *  its words come in as the room opens, and what follows is pushed along
 *  by its edge. */
function grow(el, { axis }) {
  if (!moving()) return null;
  const full = extentOf(el, axis);
  const clip = CLIP[axis];
  el._size?.cancel();
  el._sizeTo = parseFloat(full.width ?? full.height);
  el._size = el.animate([{ ...nothing(full), opacity: 0, clipPath: clip }, { opacity: 0, offset: 0.2 }, { ...full, opacity: 1, clipPath: clip }], { duration: T.slow, easing: EASE_OUT, id: MOTION });
  return el._size;
}

/** `el` has gone (closed, or folded into a name): a copy of it stays where
 *  it was and closes its room, words first, then is gone. With `inPlace`,
 *  `el` itself closes (a list folding up). */
function shut(el, rect, { axis, after = null, inPlace = false }) {
  if (!moving()) return inPlace ? Promise.resolve() : null;
  let g = el;
  if (!inPlace) {
    g = el.cloneNode(true);
    g.classList.add('ghost');
    for (const a of ['hidden', 'data-fit', 'data-id', 'role', 'tabindex', 'title', 'aria-label']) g.removeAttribute(a);
    g.setAttribute('aria-hidden', 'true');
    g.inert = true;
    g.style.transform = '';
    g.style.visibility = '';
    if (el.isConnected) el.after(g);
    else if (after?.isConnected) after.after(g);
    else tabsEl.insertBefore(g, drawnKids().find((k) => !k.hidden && lead(k.getBoundingClientRect()) >= lead(rect) - 1) ?? null);
  }
  const full = extentOf(g, axis, rect);
  const clip = CLIP[axis];
  const a = g.animate([{ ...full, opacity: 1, clipPath: clip }, { opacity: 0, offset: 0.55 }, { ...nothing(full), opacity: 0, clipPath: clip }], { duration: T.close, easing: EASE_OUT, fill: 'forwards', id: MOTION });
  const done = a.finished.then(
    () => (inPlace ? a.cancel() : g.remove()),
    () => (inPlace ? null : g.remove()),
  );
  return inPlace ? done : g;
}

/** A count changes: the new number rises into place. Appearing from
 *  nothing, it fades in (frame.css, @starting-style). */
function count(el, text) {
  if (!el || el.textContent === text) return;
  const had = el.textContent !== '';
  el.textContent = text;
  // While the frame tries what fits, a count passes through numbers it
  // never shows; choreograph rises it to the one it settles on.
  if (had && text && moving() && !document.documentElement.hasAttribute('data-fitting')) el.animate([{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], { duration: T.base, easing: EASE_OUT });
}

/** The marks after `after` inside `parent`, kept as the same elements so a
 *  mark that changes (at work, then waiting on you) changes its look in
 *  place rather than being swapped. */
function dots(parent, marks, after, seenWait = false) {
  const have = [...parent.querySelectorAll(':scope > .mk')];
  marks.forEach((m, i) => {
    let mk = have[i];
    if (!mk) {
      mk = document.createElement('span');
      mk.className = 'mk';
      mk.setAttribute('aria-hidden', 'true');
      (have[i - 1] ?? after).after(mk);
      have[i] = mk;
    }
    mk.removeAttribute('data-spare');
    if (mk.dataset.m !== m) mk.dataset.m = m;
    mk.toggleAttribute('data-seen', m === 'waiting' && seenWait);
  });
  // Spares are kept, drawn nowhere but never undrawn, so a mark that comes
  // back is the same one and a change of look on the way still plays.
  for (const mk of have.slice(marks.length)) mk.setAttribute('data-spare', '');
}

// ---- groups

/** The tabs in their groups, in the host's order (it keeps a group's tabs
 *  together), each with the strongest mark it holds and the tab a press on
 *  its name opens: the one that waits on you, else a reply not read, else
 *  the one you used last. */
function groupsOf(tabs) {
  const out = [];
  for (const tab of tabs) {
    const g = tab.group ?? { key: '', name: '' };
    const last = out.at(-1);
    if (last && last.key === g.key) last.tabs.push(tab);
    else out.push({ key: g.key, name: g.name || 'This drive', color: g.color, tabs: [tab] });
  }
  // A tab you have looked at while it waits has had its say: the group's
  // name goes back to where you were. A new wait sends you to it again. The
  // host keeps it with the tab (waitSeen); a host that doesn't, here.
  for (const tab of tabs) {
    if (tab.mark !== 'waiting') answered.delete(tab.id);
    else if (tab.active || tab.waitSeen) answered.add(tab.id);
  }
  for (const g of out) {
    g.active = g.tabs.some((t) => t.active);
    g.last = g.tabs.reduce((a, b) => ((b.seenAt ?? 0) > (a.seenAt ?? 0) ? b : a), g.tabs[0]);
    const others = g.tabs.filter((t) => !t.active);
    g.pick = others.find((t) => t.mark === 'waiting' && !answered.has(t.id)) ?? others.find((t) => t.unread) ?? g.last;
  }
  return out;
}
const answered = new Set();

/** The marks among `tabs`, strongest first: waiting on you, at work, a
 *  reply not read. */
function marksOf(tabs) {
  const out = [];
  if (tabs.some((t) => t.mark === 'waiting')) out.push('waiting');
  if (tabs.some((t) => t.mark === 'working')) out.push('working');
  if (tabs.some((t) => t.unread && !t.active)) out.push('unread');
  return out;
}
const markOf = (tabs) => marksOf(tabs)[0] ?? null;

/** Groups folded down the side, kept on this Mac by their folder. */
const folded = new Set(readFolded());
function readFolded() {
  try {
    return JSON.parse(localStorage.getItem('frame.folded') || '[]');
  } catch {
    return [];
  }
}
function saveFolded() {
  try {
    localStorage.setItem('frame.folded', JSON.stringify([...folded]));
  } catch {
    // Not kept: folding still works until the window closes.
  }
}

/** A group's name: over its tabs down the side; along the top, before its
 *  tabs, or folded into a name with how many tabs it holds. */
function headFor(g) {
  let el = heads.get(g.key);
  if (!el) {
    el = document.createElement('div');
    el.className = 'group-head';
    el.setAttribute('role', 'button');
    el.tabIndex = -1;
    el.innerHTML = `<span class="dot" aria-hidden="true"></span><span class="name"></span><span class="n" aria-hidden="true"></span><span class="mk" aria-hidden="true"></span>${CHEV}`;
    el.dataset.key = g.key;
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 0) pressHead(el.dataset.key);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pressHead(el.dataset.key);
      }
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.groupMenu?.(el.dataset.key);
    });
    heads.set(g.key, el);
  }
  if (g.color) el.style.setProperty('--g', g.color);
  else el.style.removeProperty('--g');
  return el;
}

/** "2 more" after the tabs of the group you are in, along the top, when
 *  not all of them fit: it lists them all, by their whole names. */
function extraFor(g) {
  let el = extras.get(g.key);
  if (!el) {
    el = document.createElement('button');
    el.type = 'button';
    el.className = 'extra';
    el.dataset.key = g.key;
    el.hidden = true;
    el.addEventListener('click', () => host.groupMenu?.(el.dataset.key));
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.groupMenu?.(el.dataset.key);
    });
    extras.set(g.key, el);
  }
  return el;
}

/** What a press on a group's name does. Down the side it folds the group or
 *  opens it out. Along the top it goes to the group: the tab there that
 *  waits on you, else the one you used last; the name of the group you are
 *  in lists its tabs. */
function pressHead(key) {
  const g = groups.find((x) => x.key === key);
  if (!g) return;
  if (side()) {
    if (folded.has(key)) folded.delete(key);
    else folded.add(key);
    saveFolded();
    render(state);
    return;
  }
  if (g.active) host.groupMenu?.(key);
  else host.select(g.pick.id);
}

/** How a group's name reads: folded (a chip along the top, a closed section
 *  down the side), it says how many tabs it holds and wears their mark. */
function paintHead(g, isFolded) {
  const head = heads.get(g.key);
  const n = g.tabs.length;
  head.dataset.state = g.active && !side() ? 'open' : isFolded ? 'folded' : 'shown';
  head.toggleAttribute('data-current', g.active);
  const name = head.querySelector('.name');
  if (name.textContent !== g.name) name.textContent = g.name;
  count(head.querySelector('.n'), isFolded && n > 1 ? String(n) : '');
  const marks = isFolded ? marksOf(g.tabs).slice(0, 2) : [];
  const mark = marks[0] ?? null;
  if (mark) head.dataset.mark = mark;
  else delete head.dataset.mark;
  // Up to two marks, as "4 more" has; a wait you have already looked at is
  // drawn fainter, since a press now goes back to where you were.
  const seenWait = g.tabs.filter((t) => t.mark === 'waiting').every((t) => answered.has(t.id));
  dots(head, marks, head.querySelector('.n'), seenWait);
  const kind = `${g.name}, ${n} ${n === 1 ? 'tab' : 'tabs'}`;
  const pickSaid = g.pick.mark === 'waiting' ? `${g.pick.title}, which waits on you` : g.pick.unread ? `${g.pick.title}, with a reply you haven’t read` : g.pick.title;
  const said = [kind, mark && mark !== 'unread' ? WORDS[mark] : null].filter(Boolean).join(', ');
  head.setAttribute('aria-label', said);
  if (side()) {
    head.setAttribute('aria-expanded', String(!isFolded));
    head.title = `${said}. Press to ${isFolded ? 'show its tabs' : 'fold it'}`;
  } else {
    head.removeAttribute('aria-expanded');
    head.title = g.active ? `${said}. Press for the list` : `${said}. Press to open ${pickSaid}`;
  }
}

/** Which names and tabs show before anything is folded to fit. Down the
 *  side every group has its name over its tabs, and a group you folded keeps
 *  its open tab in sight. Along the top every group shows its tabs after its
 *  name; a group of one is just its tab, wearing the group's dot. */
function show(gs) {
  for (const el of tabsEl.querySelectorAll('[data-fit]')) delete el.dataset.fit;
  const many = gs.length > 1;
  for (const g of gs) {
    const head = heads.get(g.key);
    const n = g.tabs.length;
    if (side()) {
      const isFolded = folded.has(g.key);
      head.hidden = false;
      paintHead(g, isFolded);
      for (const tab of g.tabs) byId.get(tab.id).hidden = isFolded && !tab.active;
    } else {
      head.hidden = !many || n === 1;
      paintHead(g, false);
      for (const tab of g.tabs) byId.get(tab.id).hidden = false;
    }
    for (const tab of g.tabs) {
      const el = byId.get(tab.id);
      // A tab that is a group of its own along the top says its group in
      // its tip; the room and hairline around it say where it begins, and its
      // glyph wears the group's colour.
      if (!side() && many && n === 1 && g.key !== '~app') el.title = `${tab.title} · ${g.name}${el.title.slice(tab.title.length)}`;
    }
    extras.get(g.key).hidden = true;
  }
}

/**
 * Along the top, what doesn't fit folds away, least used first, and a tab
 * that waits on you last of all. First other groups fold into their names
 * (a press opens the tab there that needs you, or the one used last); then
 * the other tabs of the group you are in fold into its "2 more", and the
 * names of other groups and lone tabs into the Tabs button, which counts
 * the tabs it holds and wears their mark. The open tab and its group's name
 * always stay, by their whole names. Then whatever fits in the room a wider
 * one left comes back, most used first.
 */
function fit() {
  atRest(fitNow);
  requestAnimationFrame(scrolled);
}

function fitNow() {
  for (const el of tabsEl.querySelectorAll('[data-fit]')) {
    el.hidden = el.classList.contains('extra');
    delete el.dataset.fit;
  }
  for (const g of groups) if (!side() && heads.get(g.key).dataset.state === 'folded') paintHead(g, false);
  counts([]);
  tabsEl.removeAttribute('data-tight');
  if (!side() && groups.length) {
    // The room between groups counts too, and it moves as things fold.
    const over = () => {
      leads();
      return tabsEl.scrollWidth > tabsEl.clientWidth + 1;
    };
    if (over()) squeeze(over);
    tabsEl.toggleAttribute('data-tight', over());
  }
  leads();
  report();
}

function squeeze(over) {
  const weight = (tabs) => Math.max(...tabs.map((t) => (t.mark === 'waiting' ? 1e15 : 0) + (t.seenAt ?? 0)));
  const many = groups.length > 1;
  // First, groups you are not in fold into their names.
  const groupSteps = groups
    .filter((g) => many && !g.active && g.tabs.length > 1)
    .map((g) => ({ group: g, w: weight(g.tabs) }))
    .sort((a, b) => a.w - b.w);
  const done = [];
  for (const step of groupSteps) {
    if (!over()) break;
    foldGroup(step.group, true);
    done.push(step);
  }
  // Then single things, least used first; the other tabs of the group you
  // are in last, since most moves stay inside one project.
  const steps = [];
  if (over()) {
    for (const g of groups) {
      const head = heads.get(g.key);
      if (g.active) {
        for (const t of g.tabs) if (!t.active) steps.push({ el: byId.get(t.id), w: 1e14 + weight([t]), extra: many ? g.key : null, tabs: [t] });
      } else if (head.dataset.state === 'folded' && !head.hidden) {
        steps.push({ el: head, w: weight(g.tabs), tabs: g.tabs });
      } else {
        for (const t of g.tabs) if (!byId.get(t.id).hidden) steps.push({ el: byId.get(t.id), w: weight([t]), tabs: [t] });
      }
    }
    steps.sort((a, b) => a.w - b.w);
  }
  const folds = [];
  for (const step of steps) {
    if (!over()) break;
    fold(step, true);
    folds.push(step);
    counts(folds);
  }
  // What fits again comes back, most used first.
  for (const step of [...folds].reverse()) {
    fold(step, false);
    counts(folds.filter((f) => f !== step));
    if (over()) {
      fold(step, true);
      counts(folds);
    } else {
      folds.splice(folds.indexOf(step), 1);
    }
  }
  // Too narrow even for the group's "2 more": its tabs go to the Tabs
  // button with the rest.
  if (over() && folds.some((f) => f.extra != null)) {
    for (const f of folds) f.extra = null;
    counts(folds);
  }
  if (!folds.length) {
    for (const step of [...done].reverse()) {
      foldGroup(step.group, false);
      if (over()) foldGroup(step.group, true);
    }
  }
}

/** A group along the top folded into its name, or opened out again. */
function foldGroup(g, on) {
  const head = heads.get(g.key);
  for (const t of g.tabs) {
    const el = byId.get(t.id);
    el.hidden = on;
    if (on) el.dataset.fit = '';
    else delete el.dataset.fit;
  }
  if (on) head.dataset.fit = '';
  paintHead(g, on);
}

function fold(step, on) {
  step.el.hidden = on;
  if (on) step.el.dataset.fit = '';
  else if (!step.el.classList.contains('group-head')) delete step.el.dataset.fit;
}

/** The "2 more" of the group you are in and the Tabs button's "4 more",
 *  for what is folded now, each with the mark of what it holds. */
function counts(folds) {
  const more = [];
  const extra = new Map();
  for (const f of folds) {
    if (f.extra != null) extra.set(f.extra, [...(extra.get(f.extra) ?? []), ...f.tabs]);
    else more.push(...f.tabs);
  }
  for (const [key, el] of extras) {
    const tabs = extra.get(key);
    if (!tabs) {
      if (el.dataset.fit != null) {
        el.hidden = true;
        delete el.dataset.fit;
      }
      continue;
    }
    el.hidden = false;
    el.dataset.fit = '';
    paintMore(el, tabs, groups.find((g) => g.key === key)?.name);
  }
  if (more.length) paintMore(allEl, more, null);
  else {
    allEl.querySelector('.more').textContent = '';
    allEl.removeAttribute('data-more');
    delete allEl.dataset.mark;
    dots(allEl, [], allEl.querySelector('.more'));
    allEl.title = 'Every tab by name, and the ones closed lately';
    allEl.setAttribute('aria-label', 'All tabs');
  }
}

/** "4 more" on the Tabs button, "+2" after the group you are in, with up to
 *  two marks of what each holds and their names in its tip. */
function paintMore(el, tabs, groupName) {
  const n = tabs.length;
  const marks = marksOf(tabs).slice(0, 2);
  const mark = marks[0] ?? null;
  if (el === allEl) {
    el.dataset.more = '';
    count(el.querySelector('.more'), `${n} more`);
    dots(el, marks, el.querySelector('.more'));
  } else {
    if (!el.querySelector('.n')) el.innerHTML = '<span class="n"></span>';
    count(el.querySelector('.n'), `+${n}`);
    dots(el, marks, el.querySelector('.n'));
  }
  if (mark) el.dataset.mark = mark;
  else delete el.dataset.mark;
  const marked = tabs.filter((t) => t.mark || t.unread).map((t) => `${t.title} (${t.mark ? WORDS[t.mark] : 'a reply you haven’t read'})`);
  const where = groupName ? ` in ${groupName}` : ' not drawn here';
  const said = `${n} more ${n === 1 ? 'tab' : 'tabs'}${where}${marked.length ? `: ${marked.join(', ')}` : ''}`;
  el.title = el === allEl ? `${said}. Every tab by name, and the ones closed lately` : `${said}. ${tabs.map((t) => t.title).join(', ')}`;
  el.setAttribute('aria-label', said);
}

/** Along the top, a hairline and a little room where one group ends and
 *  the next begins, between what is drawn. */
function leads() {
  let prev = null;
  for (const el of drawnKids()) {
    el.removeAttribute('data-lead');
    if (el.hidden || el.classList.contains('incoming')) continue;
    const key = el.classList.contains('tab') ? el.dataset.group : el.dataset.key;
    if (!side() && prev !== null && key !== prev) el.setAttribute('data-lead', '');
    prev = key;
  }
}

/** Tells the host the tabs as drawn, a folded group as the tab it opens,
 *  so ⌘3 to ⌘9 and the next and previous tab go by what you see. */
/** Down the side, a list longer than the column fades where it is cut, so
 *  a group's name half in sight never reads as the end. */
function scrolled() {
  const more = side() && tabsEl.scrollHeight > tabsEl.clientHeight + 1;
  const below = more && tabsEl.scrollTop + tabsEl.clientHeight < tabsEl.scrollHeight - 2;
  tabsEl.toggleAttribute('data-below', below);
  tabsEl.toggleAttribute('data-above', more && tabsEl.scrollTop > 2);
  // Under the fade, how many tabs are out of sight below, and their marks;
  // a press scrolls to them.
  let hid = [];
  if (below) {
    const bottom = tabsEl.getBoundingClientRect().bottom - 8;
    hid = state.tabs.filter((t) => {
      const el = byId.get(t.id);
      return el && !el.hidden && el.getBoundingClientRect().top > bottom;
    });
  }
  pill(belowEl, hid, 'below');
  // And over the fade at the top, once scrolled, what is above.
  let up = [];
  if (more && tabsEl.scrollTop > 2) {
    const top = tabsEl.getBoundingClientRect().top + 8;
    up = state.tabs.filter((t) => {
      const el = byId.get(t.id);
      return el && !el.hidden && el.getBoundingClientRect().bottom < top;
    });
  }
  pill(aboveEl, up, 'above');
}

function pill(el, tabs, where) {
  el.hidden = !tabs.length;
  if (!tabs.length) return;
  if (!el.querySelector('.n')) el.innerHTML = '<span class="n"></span>';
  count(el.querySelector('.n'), `${tabs.length} more ${where}`);
  dots(el, marksOf(tabs).slice(0, 2), el.querySelector('.n'));
  el.title = tabs.map((t) => (t.mark || t.unread ? `${t.title} (${t.mark ? WORDS[t.mark] : WORDS.unread})` : t.title)).join(', ');
}
tabsEl.addEventListener('scroll', scrolled, { passive: true });
// The column's height changes with the window, Recently closed and the
// line itself: say again what is below whenever it does.
new ResizeObserver(() => scrolled()).observe(tabsEl);

function report() {
  const ids = [];
  for (const el of drawnKids()) {
    if (el.hidden || el.classList.contains('incoming')) continue;
    if (el.classList.contains('tab')) ids.push(Number(el.dataset.id));
    else if (el.classList.contains('group-head') && el.dataset.state === 'folded') {
      const g = groups.find((x) => x.key === el.dataset.key);
      if (g) ids.push(g.pick.id);
    }
  }
  const said = ids.join();
  if (said !== report.said) {
    report.said = said;
    host.drawn?.(ids);
  }
}

/** Down the side, the tabs closed lately, at the column's foot. */
const closedOpen = { on: localStorage.getItem('frame.closed-open') === '1' };
function paintClosed(list) {
  const shown = side() && list.length > 0;
  closedEl.hidden = !shown;
  if (!shown) {
    const box = closedEl.querySelector('.closed-list');
    box.replaceChildren();
    delete box.dataset.said;
    return;
  }
  const head = closedEl.querySelector('.closed-head');
  head.setAttribute('aria-expanded', String(closedOpen.on));
  count(head.querySelector('.n'), String(list.length));
  const box = closedEl.querySelector('.closed-list');
  if (box.hidden === closedOpen.on) {
    box.hidden = !closedOpen.on;
    // Opened or closed by a press: the list opens downward from its name,
    // or closes up into it.
    if (closedOpen.pressed) {
      closedOpen.pressed = false;
      if (closedOpen.on) grow(box, { axis: 'y' });
      else {
        box.hidden = false;
        shut(box, box.getBoundingClientRect(), { axis: 'y', inPlace: true }).then(() => (box.hidden = !closedOpen.on));
      }
    }
  }
  const said = JSON.stringify(list.map((c) => [c.at, c.title, c.url, c.when]));
  if (box.dataset.said === said) return;
  // A tab just closed comes in at the top of the list.
  const first = list[0]?.at;
  const fresh = box.dataset.said && first != null && box.dataset.first !== String(first);
  box.dataset.said = said;
  box.dataset.first = String(first ?? '');
  box.replaceChildren(
    ...list.map((c) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'gone';
      row.setAttribute('role', 'listitem');
      row.innerHTML = `${DOC}<span class="what"><span class="title"></span><span class="when"></span></span>`;
      const name = c.title || decodeURIComponent(String(c.url).split('/').pop() || 'Page');
      row.querySelector('.title').textContent = name;
      row.querySelector('.when').textContent = c.when ? `Closed ${c.when}` : '';
      row.title = `Open ${name} again`;
      row.addEventListener('click', () => host.reopen?.(c.at));
      return row;
    }),
  );
  if (fresh && !box.hidden && box.firstElementChild) grow(box.firstElementChild, { axis: 'y' });
}
const closedList = closedEl.querySelector('.closed-list');
const closedCut = () => closedList.toggleAttribute('data-below', closedList.scrollTop + closedList.clientHeight < closedList.scrollHeight - 2);
closedList.addEventListener('scroll', closedCut, { passive: true });
new ResizeObserver(closedCut).observe(closedList);
closedEl.querySelector('.closed-head').addEventListener('click', () => {
  closedOpen.on = !closedOpen.on;
  closedOpen.pressed = true;
  try {
    localStorage.setItem('frame.closed-open', closedOpen.on ? '1' : '0');
  } catch {
    // Not kept.
  }
  paintClosed(state.closed ?? []);
});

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
  // It moves among its own group's tabs: the group is its folder's.
  const els = realTabs().filter((t) => t.dataset.group === el.dataset.group);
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
    // In the hand, nothing else is on its way anywhere: the slots are read
    // where everything rests.
    if (tabsEl.querySelector(':scope > .ghost') || document.getAnimations().some((x) => x.id === MOTION)) {
      settleAll();
      drag.rects = drag.els.map((t) => t.getBoundingClientRect());
    }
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
  // The slot is past every tab whose middle the lifted tab's leading edge
  // (going back) or trailing edge (going on) has crossed: tabs are as wide
  // as their names, so a wide one passes a narrow one as soon as it covers
  // half of it.
  let to = from;
  rects.forEach((r, i) => {
    const mid = lead(r) + extent(r) / 2;
    if (i > from && pos + extent(self) > mid) to = Math.max(to, i);
    if (i < from && pos < mid) to = Math.min(to, i);
  });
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
    // The host counts every tab, in every group.
    if (commit && to !== from) host.move(id, allTabs().indexOf(els[to]));
    else els.forEach((t) => (t.style.transform = ''));
  }, T.slow);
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

/** Where among `list` (every tab, unless said) the room made for an
 *  arriving tab is: how many of them come before it. */
function roomIndex(list = allTabs()) {
  if (!incoming) return null;
  return list.filter((el) => el.compareDocumentPosition(incoming.el) & Node.DOCUMENT_POSITION_FOLLOWING).length;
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
    const size = reals[0] ? offsetExtent(reals[0]) : side() ? 32 : 160;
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
  const now = roomIndex(reals);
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
agentsEl.addEventListener('pointerdown', (e) => {
  if (e.button === 0) host.agents?.();
});
agentsEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    host.agents?.();
  }
});
agentsEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (state.agents) host.menu(state.agents.id);
});
sideEl.addEventListener('click', () => host.toggleSide?.());
belowEl.addEventListener('click', () => tabsEl.scrollBy({ top: tabsEl.clientHeight * 0.8, behavior: 'smooth' }));
aboveEl.addEventListener('click', () => tabsEl.scrollBy({ top: -tabsEl.clientHeight * 0.8, behavior: 'smooth' }));
for (const b of navEls) b.addEventListener('click', () => host[b.dataset.nav]?.());
addEl.addEventListener('click', () => host.add());
allEl.addEventListener('click', () => host.allMenu?.());

// Down the side, the column's edge drags it wider or narrower; a double
// click puts it back. The host keeps the width, and lays the page beside it.
resizeEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !side()) return;
  e.preventDefault();
  resizeEl.setPointerCapture(e.pointerId);
  document.documentElement.setAttribute('data-resizing', '');
  let frameId = 0;
  const onMove = (ev) => {
    cancelAnimationFrame(frameId);
    frameId = requestAnimationFrame(() => host.sideWidth?.(ev.clientX + 2));
  };
  const onUp = () => {
    resizeEl.removeEventListener('pointermove', onMove);
    resizeEl.removeEventListener('pointerup', onUp);
    resizeEl.removeEventListener('pointercancel', onUp);
    document.documentElement.removeAttribute('data-resizing');
  };
  resizeEl.addEventListener('pointermove', onMove);
  resizeEl.addEventListener('pointerup', onUp);
  resizeEl.addEventListener('pointercancel', onUp);
});
resizeEl.addEventListener('dblclick', () => host.sideWidth?.(272));
// A window being resized is in the hand: what folds as it narrows folds at
// once, and comes back at once.
addEventListener('resize', () => {
  still(8);
  settleAll();
  fit();
});
statusEl.addEventListener('click', () => window.marbleStatus?.open());
// Anywhere else in the frame: what it offers about itself (tabs on the top
// or the side).
frame.addEventListener('contextmenu', (e) => {
  if (e.target.closest('.tab, .home-tab, .agents-tab, .group-head, button')) return;
  e.preventDefault();
  host.frameMenu?.();
});
host.onState(render);

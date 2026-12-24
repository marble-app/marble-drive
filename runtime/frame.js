// The frame: the window's one sidebar in the Mac app. At its head the
// window's buttons, the one that puts the sidebar away, and back, forward and
// reload for the open tab. Under them the places, pinned, never closed or
// moved: Home, Agents, Drive and My Day (⌘1 to ⌘4). Then the tabs you
// opened, each under its project's name, then New tab, and at the foot the
// tabs closed lately. A tab whose chat is working shows a dot that breathes,
// one waiting on you an amber ring, and a reply not yet read sets its title
// in ink.
//
// Tabs sit in project groups, each its folder two levels down (the host says
// which: desktop/lib/groups.js). A group's name folds it. No tab's name is
// ever cut short: one too long for a line takes two, and the column is as
// wide as you drag it.
//
// Put away (⌃⌘S), only its head is left, at the start of the page's own
// bar, which leaves room for it; over a page with no bar it is a bar of its
// own, with the page's name.
//
// It draws the state its host sends (one element per tab, kept by id so a tab
// moves rather than being redrawn) and asks the host what a press means. The
// host is `window.marbleTabs`: in the Mac app desktop/preload/strip.js, over
// IPC to desktop/lib/window.js. In the app this file is copied into
// desktop/ui at build (desktop/scripts/copy-frame.js), so the tabs draw with
// no network.
//
// Dragging a tab follows the pointer one to one down the column, the others
// make room, and on release it springs into its slot and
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
// by those edges, so nothing jumps and nothing crosses the column. A thing
// that stays but has somewhere else to be slides there. A mark grows in from
// its centre, and a dot at work opens into the ring when its chat turns to
// you. A count rises into place. Under the hand nothing eases: a drag tracks
// the pointer. A window opens with everything where it is.

const host = window.marbleTabs;
const frame = document.querySelector('.strip');
const tabsEl = document.querySelector('.tabs');
const addEl = document.querySelector('.add');
const statusEl = document.querySelector('.status');
const pinsEl = document.querySelector('.pins');
const whereEl = document.querySelector('.where');
const sideEl = document.querySelector('.side-toggle');
const belowEl = document.querySelector('.below');
const aboveEl = document.querySelector('.above');
const closedEl = document.querySelector('.closed');
const resizeEl = document.querySelector('.resize');
const navEls = [...document.querySelectorAll('[data-nav]')];
const byId = new Map();
// Each group's name, keyed by group, and each place, keyed by its name here.
const heads = new Map();
const places = new Map();
let state = { tabs: [], pins: [], inset: 84, full: false, away: false, nav: {}, closed: [] };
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

// ---- down the column

const lead = (r) => r.top;
const tail = (r) => r.bottom;
const extent = (r) => r.height;
const shift = (px) => (px ? `translateY(${px}px)` : '');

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

const PLACES = {
  home: '<path d="M3 7.2 8 3l5 4.2V13H9.6V9.6H6.4V13H3z"/>',
  agents: '<path d="M2.8 4.2a1.4 1.4 0 0 1 1.4-1.4h5.6a1.4 1.4 0 0 1 1.4 1.4v3.6a1.4 1.4 0 0 1-1.4 1.4H6.4L4 11V9.2a1.4 1.4 0 0 1-1.2-1.4z"/><path d="M11.4 6.4h.4a1.4 1.4 0 0 1 1.4 1.4v3.4a1.4 1.4 0 0 1-1.2 1.4v1.6l-2.2-1.6H8.6a1.4 1.4 0 0 1-1.3-.9"/>',
  drive: '<path d="M2.5 4.6a1.1 1.1 0 0 1 1.1-1.1h2.7l1.5 1.6h4.6a1.1 1.1 0 0 1 1.1 1.1v5.2a1.1 1.1 0 0 1-1.1 1.1H3.6a1.1 1.1 0 0 1-1.1-1.1z"/>',
  day: '<circle cx="8" cy="8" r="2.6"/><path d="M8 2v1.3M8 12.7V14M2 8h1.3M12.7 8H14M3.8 3.8l.9.9M11.3 11.3l.9.9M12.2 3.8l-.9.9M4.7 11.3l-.9.9"/>',
};

/** A place: pinned at the head, never closed or dragged. Agents says what
 *  the chats open in no tab are doing: how many wait on you, by number, with
 *  the amber ring; else a dot that breathes while any is at work. */
function placeFor(pin) {
  let el = places.get(pin.key);
  if (el) return el;
  el = document.createElement('div');
  el.className = 'pin';
  el.dataset.pin = pin.key;
  el.setAttribute('role', 'tab');
  el.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${PLACES[pin.key] ?? ''}</svg><span class="title"></span><span class="n" aria-hidden="true"></span><span class="mk" aria-hidden="true" hidden></span>`;
  el.addEventListener('pointerdown', (e) => {
    if (e.button === 0) host.place(pin.key);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    host.place(pin.key);
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    host.menu(Number(el.dataset.id));
  });
  places.set(pin.key, el);
  return el;
}

function paintPins(pins) {
  const want = pins.map(placeFor);
  if (want.length !== pinsEl.children.length || want.some((el, i) => pinsEl.children[i] !== el)) pinsEl.replaceChildren(...want);
  pins.forEach((pin, i) => {
    const el = want[i];
    el.dataset.id = String(pin.id);
    el.querySelector('.title').textContent = pin.name;
    el.setAttribute('aria-selected', String(Boolean(pin.active)));
    el.tabIndex = pin.active ? 0 : -1;
    el.toggleAttribute('data-loading', Boolean(pin.loading));
    const waiting = Number(pin.waiting) || 0;
    const working = Number(pin.working) || 0;
    const m = waiting ? 'waiting' : working ? 'working' : null;
    if (m) el.dataset.mark = m;
    else delete el.dataset.mark;
    el.querySelector('.mk').hidden = !m;
    count(el.querySelector('.n'), waiting ? String(waiting) : '');
    const parts = [
      waiting ? `${waiting} ${waiting === 1 ? 'chat waits' : 'chats wait'} on you` : null,
      working ? `${working} at work` : null,
    ].filter(Boolean);
    const said = parts.length ? `${pin.name}: ${parts.join(', ')}, in no tab` : pin.name;
    el.setAttribute('aria-label', said);
    el.title = `${said} (⌘${i + 1})`;
  });
}

function paintNav(nav = {}) {
  for (const b of navEls) {
    const which = b.dataset.nav;
    b.disabled = which === 'reload' ? !nav.reload : !nav[which];
  }
}

function render(next) {
  const turned = Boolean(next.away) !== Boolean(state.away);
  // What comes, goes or moves because of this state opens, closes or slides
  // (choreograph), unless one is in the hand here, or springing into its
  // slot, which places them itself, or the sidebar was put away or brought
  // back (the app crossfades that), or the window has only just opened.
  const animate = !turned && state.tabs.length > 0 && !settling && !(drag && drag.moving && !drag.away) && moving();
  const before = animate ? capture() : null;
  if (turned || !state.tabs.length) still(60);
  state = next;
  // The host says which scheme the Mac is in; light-dark() follows it.
  document.documentElement.style.colorScheme = next.dark ? 'dark' : 'light';
  document.documentElement.toggleAttribute('data-away', Boolean(next.away));
  document.documentElement.toggleAttribute('data-out', Boolean(next.out));
  // Put away, over a page whose own bar makes room for the head.
  document.documentElement.toggleAttribute('data-over', Boolean(next.away && next.over));
  frame.style.setProperty('--tone', next.tone || '');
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
  // Each group's name, then its tabs, put in order by moving only what is
  // out of place.
  groups = groupsOf(next.tabs);
  const want = [];
  const keys = new Set();
  for (const g of groups) {
    keys.add(g.key);
    want.push(headFor(g));
    for (const tab of g.tabs) want.push(byId.get(tab.id));
  }
  for (const [key, el] of heads) if (!keys.has(key)) (el.remove(), heads.delete(key));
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

  paintPins(next.pins ?? []);
  paintNav(next.nav);
  const say = `${next.away ? 'Show' : 'Hide'} the sidebar`;
  sideEl.title = `${say} (⌃⌘S)`;
  sideEl.setAttribute('aria-label', say);
  sideEl.setAttribute('aria-expanded', String(!next.away));
  whereEl.textContent = next.away && !next.over ? next.title ?? '' : '';
  paintClosed(next.closed ?? []);
  addEl.hidden = !next.pins?.length;
  report();
  requestAnimationFrame(scrolled);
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

/** Every tab and name in the frame, without copies on their way out. */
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
const CLIP = 'inset(0 -8px 0 -8px)';

/** Whether a change now should move: not with Reduce Motion, and not while
 *  the frame is still (opening, being resized, turning to the side). */
function moving() {
  return !reduced.matches && !document.documentElement.hasAttribute('data-still');
}

/** Holds everything still for a moment: a window opening, a resize under
 *  the hand (each step holds it again), the frame turning. On a timer, not
 *  frames, so a window the system has stopped painting can't stay still. */
function still(ms) {
  document.documentElement.setAttribute('data-still', '');
  clearTimeout(still.timer);
  still.timer = setTimeout(() => document.documentElement.removeAttribute('data-still'), ms);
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

/** Where each tab and name is drawn now, mid-way included, before a state
 *  changes it; and New tab, which rides after them. */
function capture() {
  const seen = new Map();
  let prev = null;
  for (const el of drawnKids()) {
    if (el.hidden || el.classList.contains('incoming')) continue;
    seen.set(el, { r: el.getBoundingClientRect(), prev });
    prev = el;
  }
  if (!addEl.hidden) seen.set(addEl, { r: addEl.getBoundingClientRect(), outside: true });
  // The counts and marks a fold may change: what they said, and which marks
  // were in sight.
  seen.counts = new Map([...frame.querySelectorAll(COUNTED)].map((el) => [el, el.offsetParent ? el.textContent : '']));
  seen.marks = new Set([...frame.querySelectorAll(MARKED)].filter(shown));
  return seen;
}
const COUNTED = '.group-head:not(.ghost) .n';
const MARKED = '.group-head:not(.ghost) > .mk';

const shown = (mk) => Boolean(mk.offsetParent) && !mk.hasAttribute('data-spare');

/**
 * From what was drawn (`before`) to what is drawn now. What left closes its
 * room where it was; what came opens its room where it is; everything else
 * is carried by those edges, and slides from where it was seen only if it
 * has somewhere else to be (an order changed, a name grew a count). One
 * already on its way to the same place carries on undisturbed.
 */
function choreograph(before, skip) {
  const now = drawnKids().filter((el) => !el.hidden && !el.classList.contains('incoming'));
  const arriving = now.filter((el) => !before.has(el) && el !== skip);
  const leaving = [...before].filter(([el, b]) => !b.outside && (!el.isConnected || el.hidden));
  // A whole new set (a window's worth arriving at once) isn't a change to
  // watch: it is simply there.
  if (arriving.length + leaving.length > 16) return;
  const stay = [...now.filter((el) => before.has(el)), ...[addEl].filter((el) => !el.hidden && before.has(el))];
  const rest = atRest(() => new Map(stay.map((el) => [el, { at: el.offsetTop, size: el.offsetHeight }])));

  const ghosts = new Map();
  for (const [el, b] of leaving) {
    const g = shut(el, b.r, { after: ghosts.get(b.prev) ?? b.prev });
    if (g) ghosts.set(el, g);
  }
  for (const el of arriving) grow(el);
  // One that stays but has a new size (a name that now takes two lines)
  // opens or closes to it, and carries what follows with its edge.
  for (const el of stay) resize(el, before.get(el).r, rest.get(el).size);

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
  // Counts a fold changed: one appearing fades in, one changing rises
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
function resize(el, was, to) {
  const from = was.height;
  if (el._size?.playState === 'running' && el._sizeTo != null && Math.abs(el._sizeTo - to) < 0.5) return;
  if (Math.abs(from - to) < 0.5) return;
  el._size?.cancel();
  el._sizeTo = to;
  el._size = el.animate([{ height: `${from}px`, minHeight: '0px', clipPath: CLIP }, { height: `${to}px`, minHeight: '0px', clipPath: CLIP }], { duration: T.slow, easing: EASE_OUT, id: MOTION });
}

/** Marks the column as moving for `ms`, and says again what the column cuts
 *  once everything has come to rest. */
function busy(ms) {
  tabsEl.setAttribute('data-moving', '');
  clearTimeout(busy.timer);
  busy.timer = setTimeout(() => {
    tabsEl.removeAttribute('data-moving');
    scrolled();
  }, ms + 40);
}

/** The height an element takes, and the room around it. */
function extentOf(el, r = el.getBoundingClientRect()) {
  const cs = getComputedStyle(el);
  return { height: `${r.height}px`, minHeight: '0px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom };
}
const nothing = (full) => Object.fromEntries(Object.keys(full).map((k) => [k, '0px']));

/** Opens a room from nothing for `el`, which is already where it belongs:
 *  its words come in as the room opens, and what follows is pushed along
 *  by its edge. */
function grow(el) {
  if (!moving()) return null;
  const full = extentOf(el);
  el._size?.cancel();
  el._sizeTo = parseFloat(full.height);
  el._size = el.animate([{ ...nothing(full), opacity: 0, clipPath: CLIP }, { opacity: 0, offset: 0.2 }, { ...full, opacity: 1, clipPath: CLIP }], { duration: T.slow, easing: EASE_OUT, id: MOTION });
  return el._size;
}

/** `el` has gone (closed, or folded into a name): a copy of it stays where
 *  it was and closes its room, words first, then is gone. With `inPlace`,
 *  `el` itself closes (a list folding up). */
function shut(el, rect, { after = null, inPlace = false } = {}) {
  if (!moving()) return inPlace ? Promise.resolve() : null;
  let g = el;
  if (!inPlace) {
    g = el.cloneNode(true);
    g.classList.add('ghost');
    for (const a of ['hidden', 'data-id', 'role', 'tabindex', 'title', 'aria-label']) g.removeAttribute(a);
    g.setAttribute('aria-hidden', 'true');
    g.inert = true;
    g.style.transform = '';
    g.style.visibility = '';
    if (el.isConnected) el.after(g);
    else if (after?.isConnected) after.after(g);
    else tabsEl.insertBefore(g, drawnKids().find((k) => !k.hidden && lead(k.getBoundingClientRect()) >= lead(rect) - 1) ?? null);
  }
  const full = extentOf(g, rect);
  const a = g.animate([{ ...full, opacity: 1, clipPath: CLIP }, { opacity: 0, offset: 0.55 }, { ...nothing(full), opacity: 0, clipPath: CLIP }], { duration: T.close, easing: EASE_OUT, fill: 'forwards', id: MOTION });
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

/** Groups folded, kept on this Mac by their folder. */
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

/** A group's name, over its tabs; folded, with how many tabs it holds. */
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

/** What a press on a group's name does: it folds the group, or opens it
 *  out. The open tab stays in sight either way. */
function pressHead(key) {
  if (!groups.some((x) => x.key === key)) return;
  if (folded.has(key)) folded.delete(key);
  else folded.add(key);
  saveFolded();
  render(state);
}

/** How a group's name reads: folded, it says how many tabs it holds and
 *  wears up to two of their marks; a wait you have already looked at is
 *  drawn fainter. */
function paintHead(g, isFolded) {
  const head = heads.get(g.key);
  const n = g.tabs.length;
  head.dataset.state = isFolded ? 'folded' : 'shown';
  head.toggleAttribute('data-current', g.active);
  const name = head.querySelector('.name');
  if (name.textContent !== g.name) name.textContent = g.name;
  count(head.querySelector('.n'), isFolded && n > 1 ? String(n) : '');
  const marks = isFolded ? marksOf(g.tabs).slice(0, 2) : [];
  const mark = marks[0] ?? null;
  if (mark) head.dataset.mark = mark;
  else delete head.dataset.mark;
  const seenWait = g.tabs.filter((t) => t.mark === 'waiting').every((t) => answered.has(t.id));
  dots(head, marks, head.querySelector('.n'), seenWait);
  const said = [`${g.name}, ${n} ${n === 1 ? 'tab' : 'tabs'}`, mark && mark !== 'unread' ? WORDS[mark] : null].filter(Boolean).join(', ');
  head.setAttribute('aria-label', said);
  head.setAttribute('aria-expanded', String(!isFolded));
  head.title = `${said}. Press to ${isFolded ? 'show its tabs' : 'fold it'}`;
}

/** Every group has its name over its tabs, and one you folded keeps its open
 *  tab in sight. */
function show(gs) {
  for (const g of gs) {
    const isFolded = folded.has(g.key);
    paintHead(g, isFolded);
    for (const tab of g.tabs) byId.get(tab.id).hidden = isFolded && !tab.active;
  }
}

/** A list longer than the column fades where it is cut, so
 *  a group's name half in sight never reads as the end. */
function scrolled() {
  const more = tabsEl.scrollHeight > tabsEl.clientHeight + 1;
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

/** Tells the host the tabs as drawn, a folded group as the tab that needs
 *  you in it, so ⌘5 to ⌘9 and the next and previous tab go by what you
 *  see. */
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

/** The tabs closed lately, at the column's foot. */
const closedOpen = { on: localStorage.getItem('frame.closed-open') === '1' };
function paintClosed(list) {
  const shown = list.length > 0;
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
      if (closedOpen.on) grow(box);
      else {
        box.hidden = false;
        shut(box, box.getBoundingClientRect(), { inPlace: true }).then(() => (box.hidden = !closedOpen.on));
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
  if (fresh && !box.hidden && box.firstElementChild) grow(box.firstElementChild);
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
    start: e.clientY,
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

/** Past the frame far enough to leave it: out to the right of the column, or
 *  off the window. Not in full screen, where there is no room beside the
 *  window for another. */
function pulledOut(e) {
  if (state.full) return false;
  return e.clientX > frame.offsetWidth + TEAR || e.clientX < -TEAR || e.clientY < -TEAR || e.clientY > innerHeight + TEAR;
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
  const d = e.clientY - drag.start;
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

function over({ y, grabY = 16, tab }) {
  if (incoming && incoming.id !== tab.id) endIncoming();
  const reals = realTabs();
  const box = tabsEl.getBoundingClientRect();
  const base = lead(box);
  if (!incoming) {
    const el = document.createElement('div');
    el.className = 'tab incoming';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="slot"></span><span class="title"></span><span class="mk" aria-hidden="true"></span>';
    incoming = { el, id: tab.id, dropped: null };
    tabsEl.setAttribute('data-incoming', '');
    const before = positions();
    tabsEl.insertBefore(el, reals[slotFor(y - grabY, reals, base, reals.length, 0)] ?? null);
    flip(before);
  }
  const el = incoming.el;
  paint(el, { ...tab, active: false, kept: false });
  const size = el.offsetHeight;
  // The same place on the tab as was held, on a tab perhaps shorter here.
  const edge = y - Math.max(4, Math.min(grabY, size - 4));
  const now = roomIndex(reals);
  const to = slotFor(edge, reals, base, now, size);
  if (to !== now) {
    const before = positions();
    tabsEl.insertBefore(el, reals[to] ?? null);
    flip(before);
  }
  // One to one with the pointer, from the slot it has.
  el.style.transform = shift(edge - (base + el.offsetTop));
}

/** The slot nearest a held tab whose leading edge is at `edge`: after every
 *  tab whose middle that edge has passed, so the room opens under the tab.
 *  Read as the tabs would sit without the room (the ones after it are pushed
 *  along by `size`), so moving the room never moves the answer. */
function slotFor(edge, reals, base, room, size) {
  let to = 0;
  reals.forEach((t, i) => {
    const start = base + t.offsetTop - (i >= room ? size : 0);
    if (start + t.offsetHeight / 2 < edge) to = i + 1;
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

// ---- the buttons, and the frame itself

sideEl.addEventListener('click', () => host.toggleSide?.());
belowEl.addEventListener('click', () => tabsEl.scrollBy({ top: tabsEl.clientHeight * 0.8, behavior: 'smooth' }));
aboveEl.addEventListener('click', () => tabsEl.scrollBy({ top: -tabsEl.clientHeight * 0.8, behavior: 'smooth' }));
for (const b of navEls) b.addEventListener('click', () => host[b.dataset.nav]?.());
addEl.addEventListener('click', () => host.add());

// The column's edge drags it wider or narrower; a double
// click puts it back. The host keeps the width, and lays the page beside it.
resizeEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || state.away) return;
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
// A window being resized is in the hand: nothing in it eases.
addEventListener('resize', () => {
  still(150);
  settleAll();
  scrolled();
});
statusEl.addEventListener('click', () => window.marbleStatus?.open());
host.onState(render);

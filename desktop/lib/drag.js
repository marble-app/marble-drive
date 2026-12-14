// A tab dragged out of its strip, as in Safari and Chrome. Pulled past the
// strip, it leaves its window for one of its own that follows the pointer, so
// you see the page you are carrying; let go there and that window stays where
// you dropped it. Held over another window's strip (or back over its own), the
// carried window goes out of sight and that strip makes room for the tab where
// it would land; let go and it is in that window. The only tab of a window
// carries the window itself.
//
// The tab's page is never reloaded: its view moves from window to window as it
// is (DriveWindow.detach and adopt), with its scroll, its typing and its live
// updates. The strip the press began in follows the pointer for the whole drag,
// wherever it goes (the system keeps sending it the pointer while the button
// is down), and sends it here in screen points; this decides what it means.

const { DriveWindow, STRIP, FIRST } = require('./window');

// How near a window's strip a carried tab counts as over it. Wider on the way
// out than in, so a tab held at the edge doesn't flicker in and out.
const NEAR = { enter: { above: 10, below: 18 }, stay: { above: 24, below: 40 } };

class TabDrag {
  constructor(controller, source, tab, { grabX = 24, grabY = STRIP / 2, width = 220, x, y }) {
    this.c = controller;
    this.source = source;
    this.tab = tab;
    const num = (n, or) => (Number.isFinite(Number(n)) ? Number(n) : or);
    this.width = Math.max(40, Math.min(num(width, 220), 400));
    this.grab = { x: Math.max(0, Math.min(num(grabX, 24), this.width)), y: Math.max(0, Math.min(num(grabY, STRIP / 2), STRIP)) };
    this.from = source.tabs.indexOf(tab);
    this.target = null;
    this.done = false;
    this.hidden = false;

    // Escape puts the tab back where it was, wherever the keyboard is.
    this.keyed = [source.strip.webContents, ...source.tabs.map((t) => t.view.webContents)];
    this.onKey = (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        this.cancel();
      }
    };
    for (const wc of this.keyed) if (!wc.isDestroyed()) wc.on('before-input-event', this.onKey);

    const [wx, wy] = source.win.getPosition();
    this.home = { x: wx, y: wy };
    if (source.tabs.length === 1) {
      // The tab is the window: the window comes with it.
      this.floating = source;
      this.own = false;
      this.offset = { x: x - wx, y: y - wy };
    } else {
      // A window of its own, the size of the one it left, with the tab where
      // the pointer holds it.
      this.own = true;
      const outer = source.win.getBounds();
      const content = source.win.getContentBounds();
      const size = source.fullScreen ? { width: 1280, height: 820 } : source.win.getNormalBounds();
      // Where the first tab sits in a new window's frame (window.js FIRST).
      const first = source.side ? FIRST.side : FIRST.top;
      this.offset = { x: content.x - outer.x + first.x + this.grab.x, y: content.y - outer.y + first.y + this.grab.y };
      source.detach(tab, { focus: false });
      this.floating = controller.addWindow(
        new DriveWindow(controller, {
          bounds: { x: Math.round(x - this.offset.x), y: Math.round(y - this.offset.y), width: size.width, height: size.height },
          show: false,
        }),
      );
      this.floating.adopt(tab, 0, { focus: false });
      this.floating.win.showInactive();
    }
    this.move({ x, y });
  }

  /** The pointer, in screen points. */
  move(point) {
    if (this.done || !valid(point)) return;
    this.point = point;
    const target = this.c.stripAt(point, { except: this.floating, keep: this.target });
    if (target !== this.target) {
      this.target?.dragLeave();
      this.target = target;
    }
    if (target) {
      this.show(false);
      target.dragOver(point, this);
    } else {
      this.place(point);
      this.show(true);
    }
  }

  /** Let go: into the strip it is over, or, in its own window, where it is. */
  async end(point) {
    if (this.done) return;
    this.move(point);
    this.finish();
    const { tab, target, floating } = this;
    if (target && !target.win.isDestroyed()) {
      const at = await target.dropIndex();
      target.dragLeave(tab.id);
      floating.detach(tab, { focus: false });
      target.adopt(tab, at ?? target.tabs.length, { focus: false });
      if (!floating.tabs.length && !floating.win.isDestroyed()) floating.win.close();
      target.win.focus();
      tab.view.webContents.focus();
    } else if (!floating.win.isDestroyed()) {
      this.show(true);
      floating.win.focus();
      tab.view.webContents.focus();
    }
    this.c.saveSoon();
  }

  /** Escape, or a press the system took away: the tab goes back where it was. */
  cancel() {
    if (this.done) return;
    this.finish();
    this.target?.dragLeave();
    const { tab, floating, source } = this;
    if (this.own && !source.win.isDestroyed()) {
      floating.detach(tab, { focus: false });
      source.adopt(tab, this.from);
      if (!floating.win.isDestroyed()) floating.win.close();
    } else if (!floating.win.isDestroyed()) {
      floating.win.setPosition(this.home.x, this.home.y);
      this.show(true);
    }
    if (!source.strip.webContents.isDestroyed()) source.strip.webContents.send('drag:stop');
  }

  finish() {
    this.done = true;
    if (this.c.drag === this) this.c.drag = null;
    for (const wc of this.keyed) if (!wc.isDestroyed()) wc.off('before-input-event', this.onKey);
  }

  /** The carried window, at the pointer. */
  place(point) {
    if (this.floating.win.isDestroyed()) return;
    this.floating.win.setPosition(Math.round(point.x - this.offset.x), Math.round(point.y - this.offset.y));
  }

  /** Over a strip the carried window goes out of sight, and the strip draws
   *  the tab instead. The window the press began in is made see-through
   *  rather than hidden, because it is the one the pointer is reported to. */
  show(on) {
    const w = this.floating.win;
    if (w.isDestroyed() || this.hidden === !on) return;
    this.hidden = !on;
    if (this.own) {
      if (on) w.showInactive();
      else w.hide();
    } else {
      w.setOpacity(on ? 1 : 0);
    }
  }
}

const valid = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Whether a point is over a window's frame: the strip along its top, with a
 *  margin above and below; or the column down its side, with one to the left
 *  and the right. */
function overStrip(w, point, near) {
  const b = w.stripBounds();
  if (b.side) return point.y >= b.y && point.y < b.y + b.height && point.x >= b.x - near.above && point.x < b.x + b.width + near.below;
  return point.x >= b.x && point.x < b.x + b.width && point.y >= b.y - near.above && point.y < b.y + b.height + near.below;
}

/** Whether a point is anywhere on a window. */
function overWindow(w, point) {
  const b = w.win.getBounds();
  return point.x >= b.x && point.x < b.x + b.width && point.y >= b.y && point.y < b.y + b.height;
}

module.exports = { TabDrag, NEAR, overStrip, overWindow };

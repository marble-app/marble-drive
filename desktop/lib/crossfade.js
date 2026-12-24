// The sidebar put away, or brought back (⌃⌘S). The whole window is one
// arrangement becoming another, so it crossfades: a picture of the window as
// it was lies over it while the sidebar and the page take their new places
// underneath, then fades in 150 ms. Nothing slides across the window, which
// the Design System rejects for a change of room, and the page is laid out
// once rather than reflowing all the way across. It is the one motion Reduce
// Motion keeps. With no picture to be had (a hidden window, a page that won't
// paint), the change simply happens.

const { WebContentsView } = require('electron');

const FADE = 150;
// How long the picture waits for the sidebar and the page to draw their new
// arrangement before it starts to fade.
const SETTLE = 40;
// A window that can't be photographed in this long turns without a fade.
const PATIENCE = 300;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A view that isn't on screen yet may never answer; nothing waits on it long.
const within = (p) => Promise.race([p, wait(PATIENCE)]);

/** Photographs `win`'s sidebar and open page, as they are drawn now. */
async function picture(win) {
  // The page first: with the sidebar away, its head lies over the page.
  const views = [win.active()?.view, win.strip].filter((v) => v && !v.webContents.isDestroyed());
  const shots = await Promise.race([
    Promise.all(views.map(async (v) => ({ bounds: v.getBounds(), image: await v.webContents.capturePage() }))),
    wait(PATIENCE).then(() => null),
  ]);
  if (!shots || shots.some((s) => s.image.isEmpty())) return null;
  return shots;
}

/**
 * Runs `change` (which lays `win` out anew and tells its tabs) under a
 * crossfade from how the window looked before. Resolves once the picture is
 * gone.
 */
async function crossfade(win, change) {
  const bw = win.win;
  if (win.fading || bw.isDestroyed() || !bw.isVisible() || bw.isMinimized()) return change();
  win.fading = true;
  let overlay = null;
  let turned = false;
  const turn = () => {
    if (turned) return;
    turned = true;
    change();
  };
  try {
    const shots = await picture(win).catch(() => null);
    if (!shots || bw.isDestroyed()) return turn();
    const [width, height] = bw.getContentSize();
    overlay = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true } });
    overlay.setBackgroundColor('#00000000');
    overlay.setBounds({ x: 0, y: 0, width, height });
    const css = `html,body{margin:0;height:100%;overflow:hidden;background:transparent}img{position:absolute;display:block}body{transition:opacity ${FADE}ms cubic-bezier(.22,.61,.36,1)}body.out{opacity:0}`;
    await within(overlay.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><style>${css}</style><body></body>`)}`));
    const imgs = shots.map((s) => `<img alt="" src="data:image/jpeg;base64,${s.image.toJPEG(92).toString('base64')}" style="left:${s.bounds.x}px;top:${s.bounds.y}px;width:${s.bounds.width}px;height:${s.bounds.height}px">`).join('');
    // The pictures are in and decoded before the overlay goes up, so the
    // window never shows a frame of nothing.
    await within(overlay.webContents.executeJavaScript(`document.body.innerHTML = ${JSON.stringify(imgs)}; Promise.all([...document.images].map((i) => i.decode().catch(() => null)))`));
    if (bw.isDestroyed()) return turn();
    bw.contentView.addChildView(overlay);
    turn();
    await wait(SETTLE);
    if (bw.isDestroyed() || overlay.webContents.isDestroyed()) return undefined;
    await within(overlay.webContents.executeJavaScript("document.body.classList.add('out')"));
    await wait(FADE + 40);
    return undefined;
  } catch {
    // Whatever went wrong, the sidebar still goes or comes.
    if (!bw.isDestroyed()) turn();
    return undefined;
  } finally {
    win.fading = false;
    if (overlay) {
      if (!bw.isDestroyed()) bw.contentView.removeChildView(overlay);
      if (!overlay.webContents.isDestroyed()) overlay.webContents.close();
    }
  }
}

module.exports = { crossfade, FADE };

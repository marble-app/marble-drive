// What a drive page can tell about the frame it is in. Nothing else of the app
// reaches the page: it runs as it does in a browser. `sidebar` says the window
// has the places in a sidebar of its own, so the page's bar leaves them out
// (runtime/shell.js FRAMED); the app before 0.4 has none and doesn't say so.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('marbleFrame', Object.freeze({ app: 'desktop', platform: process.platform, sidebar: true }));

// It tells the app one thing: whether its own bar is up (runtime/shell.js puts
// marble-shell-open on the page while it is), so the head of a sidebar put
// away knows whether it sits in that bar or stands on its own.
// While a page is still loading it has not said it has none.
let bar = null;
const sayBar = () => {
  const on = document.documentElement.classList.contains('marble-shell-open');
  if (on === bar || (!on && bar === null && document.readyState !== 'complete')) return;
  bar = on;
  ipcRenderer.send('page:bar', on);
};
addEventListener('DOMContentLoaded', () => new MutationObserver(sayBar).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }));
addEventListener('load', sayBar);

// And one thing it can do. Your passkey lives in iCloud Keychain, which this app's
// Chromium can't reach: asked for one, it waits with nothing on screen. So on
// the drive's sign-in page, its passkey button signs this Mac in the way the
// welcome page's does (lib/signin.js): in the system's sign-in sheet, which
// answers here as a passkey prompt would. Closed, it is "no passkey used";
// signed in, the tab goes on to the page it was opening.
if (location.pathname === '/gate') {
  contextBridge.exposeInMainWorld('marbleSignIn', Object.freeze({ passkey: () => ipcRenderer.invoke('page:passkey') }));
  webFrame.executeJavaScript(`(() => {
    const signIn = window.marbleSignIn;
    if (!navigator.credentials) return;
    Object.defineProperty(navigator.credentials, 'get', {
      configurable: true,
      value: async () => {
        const answer = (await signIn.passkey()) || {};
        if (answer.cancelled) throw new DOMException('The sign-in window was closed.', 'NotAllowedError');
        throw new Error(answer.error || answer.say || 'Signed in. Opening your drive…');
      },
    });
  })()`);
}

// What a drive page can tell about the frame it is in. Nothing else of the app
// reaches the page: it runs as it does in a browser.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('marbleFrame', Object.freeze({ app: 'desktop', platform: process.platform }));

// But one thing. Your passkey lives in iCloud Keychain, which this app's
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

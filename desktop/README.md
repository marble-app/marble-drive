# Marble for Mac

Your drive, as it is on the web, in a Mac window with tabs. The plan is the
drive's Notes and Sketches/Drive and Sharing/Marble for Mac.

The drive stays on your PC. This app opens it from there in Chromium, the
engine the drive is built and tested in, so every page, the drive's sidebar
and bar, and the agent drawer look and behave exactly as they do in Chrome.
The app adds the frame around them:

- **Tabs** in the title bar, beside the traffic lights. ⌘T opens the Drive,
  ⌘W closes, ⌘⇧T brings back the last one closed, ⌘1 to ⌘9 and ⌃Tab move
  between them, and a tab drags to a new place. A link to another page of
  the drive that asks for a new window (or "Open in New Tab" on a link) opens
  beside the page it came from; a link out of the drive opens in your browser.
  The open tab wears the colour of the drive's own bar on its page, so the
  two read as one surface.
- **Windows** come back at launch where they were, with their tabs.
- **Signing in.** A first launch asks for the drive's address. "Sign in with
  a passkey" opens the drive's `/gate/app` page in your browser, where your
  passkey is; allow Marble there and the browser hands the app a one-time
  code on `marble-drive://`, which it trades for a key of its own (the
  iPhone app does the same). The key is kept with the Keychain and goes on
  every request to the drive, and nowhere else. The drive lists the Mac on
  its Passkeys page, with a Sign out. At home, "Open it with the passphrase"
  opens the drive and its own page asks.
- **A page that says so** when the PC doesn't answer, which opens the page as
  soon as it does.

Next (in the plan): a cache, so pages you opened open at once and read with
no connection, then Keep offline.

## Run it

```sh
cd desktop
npm install
npm start                                        # asks for your drive
MARBLE_DESKTOP_DRIVE=http://127.0.0.1:4401 npm start   # straight to one
```

`MARBLE_DESKTOP_DATA=<dir>` keeps the app's state (drive, key, windows) in
another folder, so a test or a second copy doesn't touch yours.

## Tests

`npm test` runs the app with Playwright's Electron support against a small
stand-in for the drive (`test/fake-drive.js`): tabs, links, restoring, the
first launch, the key, and a drive that doesn't answer. On Linux run it under
`xvfb-run`.

## Builds

`.github/workflows/desktop.yml` runs the tests on a Mac, builds the app for
Apple Silicon and Intel, and photographs the window; the disk images are the
run's `marble-mac` artifact. They are signed ad hoc, not with a Developer ID,
so the first time you open one, macOS asks: open it from Finder with
Control-click › Open, or allow it in System Settings › Privacy & Security.
Signing with a Developer ID, notarizing and updating itself come with your
certificate.

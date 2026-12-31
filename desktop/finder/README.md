# Marble Drive in Finder

File › Show Drive in Finder puts the drive in Finder's sidebar. Every folder and
file the Drive lists is there by name. A file comes from the PC when something
opens it, and nothing is fetched before that. For now the folder only reads:
Finder can't save, rename, move or delete here.

It is a File Provider extension, the way macOS lets iCloud Drive, Dropbox and
Google Drive do this. macOS runs it by itself, so it works while Marble is
closed. The first time, macOS asks the person to turn the folder on in Finder.

| File | What it does |
| --- | --- |
| `Extension.swift` | What macOS calls: list a folder, fetch a file, say no to a change. |
| `Drive.swift` | The requests to the drive: `/drive/tree?since=`, `/drive/file`, `/drive/download`. |
| `Shelf.swift` | The names, sizes and dates, in SQLite, and what changed in what order. |
| `../native/finder.m` | Turns the folder on and off from Electron's process, and hands over the key. |
| `../lib/finder.js` | When to do that. |
| `build.sh`, `sign.sh` | Builds the extension; signs the app with it. |

## How it works

- **The listing** is fetched whole once (92,000 names came to 2 MB compressed),
  then only the folders that changed after the number the drive gave with it. The
  index takes about 50 MB on the Mac.
- **Changes on the PC** show within about ten seconds in an open Finder window,
  and within a minute otherwise while Marble is open. A downloaded copy the PC
  has changed is let go, and comes again when it is next opened.
- **The key** goes from the app to the extension over an XPC connection macOS
  makes between them, and is kept in the extension's container, readable by this
  user only (mode 600), not in the Keychain: an ad hoc signature changes with
  every build, and the Keychain would ask again each time. Turning the folder off
  or signing out deletes it with the index.
- **No redirect is followed**, so a sign-in page can never be saved as a file.
- **A file dropped in the top of the folder** stays on that Mac, marked as not
  synced. Turning the folder off moves such files to a folder beside it.

## Found out the hard way

- An ad hoc signature is enough. `codesign --deep` drops the extension's
  entitlements and macOS then won't run it: use `sign.sh`.
- Don't give the extension an app group or an
  `NSExtensionFileProviderDocumentGroup`. `NSFileProviderManager(for:)` then makes
  a folder there from the app, which macOS 15 stops to ask about. It blocked
  Marble's main thread behind a prompt.
- `NSFileProviderManager` calls can wait before they return, so `finder.m` makes
  none on the main thread.
- macOS makes about 80 entries a second the first time a folder is opened (a
  2018 Intel Mac): 2,000 files take half a minute, once.
- `log` in zsh is not `/usr/bin/log`. Watch the extension with
  `/usr/bin/log stream --predicate 'subsystem == "app.marbledrive.finder"'`.

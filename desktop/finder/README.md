# Marble in Finder: the signing test

A File Provider extension with three made-up files. It answers one question
before the real one is written: what signature does macOS want before Marble's
folder shows in Finder? It reaches no drive and no network.

- `Extension.swift`, `Info.plist`, `entitlements.plist`: the extension.
- `probe.swift`, `build.sh`: builds it with a small stand-in app around it.
- `../native/finder.m`: turns the folder on and off from Electron's own process.
  `MARBLE_FINDER_TEST=add|list|remove` makes the app do that one thing and quit.
  Send its output to a file: `app.exit` loses what is still in a pipe.

Found on 31 December 2026 on an Intel Mac with macOS 15.8.5, signed there.
**An ad hoc signature is enough. No Apple account is needed for this.**

- macOS accepts the extension inside the Electron app, and Electron's own
  process can add the folder.
- The person enables the folder once, in Finder. Until then every listing fails
  with `NSFileProviderErrorDomain` -2011.
- After an update with new code and a new ad hoc signature the folder was still
  enabled, and the new files showed up.
- Files not opened show their full size and use 0 blocks. Reading the 12 MB
  picture fetched it, and it alone. Reading 100 bytes of the 20 MB file fetched
  all of it. `free` (evictItem) put all four back to 0 blocks.
- Opening the folder in Finder fetched nothing, but the screen was locked at the
  time, so Finder may not have drawn previews. Check this with someone watching.

Not tried: a free Apple team, an Apple silicon Mac, a copy that was downloaded
(quarantined) instead of copied over, and the app handing the drive's key to the
extension. The two share a group folder, and with an ad hoc signature macOS may
ask before the app can use it.

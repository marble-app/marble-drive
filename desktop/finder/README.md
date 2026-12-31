# Marble in Finder: the signing test

A File Provider extension with three made-up files. It answers one question
before the real one is written: what signature does macOS want before Marble's
folder shows in Finder? It reaches no drive and no network.

- `Extension.swift`, `Info.plist`, `entitlements.plist`: the extension.
- `probe.swift`, `build.sh`: builds it with a small stand-in app around it.
- `../native/finder.m`: turns the folder on and off from Electron's own process.
  `MARBLE_FINDER_TEST=add|list|remove` makes the app do that one thing and quit.
  Send its output to a file: `app.exit` loses what is still in a pipe.

Found on 31 December 2026, macOS 15.8.5 on an Intel Mac, built there:

| Signature | Registered | Folder made | Files listed and opened |
| --- | --- | --- | --- |
| Ad hoc, in the stand-in | yes | yes | waits for the person to enable it (`NSFileProviderErrorDomain` -2011) |
| Ad hoc, in the Electron app | yes | yes | not tried: also reads as not enabled |
| A free Apple team | not tried: Xcode there was signed out | | |

An ad hoc signature changes with every build, so macOS may treat each update as
a new app. Whether it asks to enable the folder again is still to be seen.

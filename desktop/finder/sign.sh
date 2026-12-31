#!/usr/bin/env bash
# Signs a built Marble.app ad hoc, Finder extension and all.  finder/sign.sh <app>
# codesign --deep drops an extension's entitlements, and macOS won't run one
# without its sandbox, so the extension is signed again with them and the app
# after it.
set -euo pipefail
app="$1"; here="$(cd "$(dirname "$0")" && pwd)"; ext="$app/Contents/PlugIns/MarbleFinder.appex"
codesign --force --deep --sign - "$app"
if [[ -d $ext ]]; then
  codesign --force --sign - --entitlements "$here/build/entitlements.plist" "$ext"
  codesign --force --sign - "$app"
fi
codesign --verify --deep --strict "$app"

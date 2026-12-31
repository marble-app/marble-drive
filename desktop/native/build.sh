#!/usr/bin/env bash
# Builds the app's two pieces of Mac code, for Apple Silicon and Intel in one
# file each: native/signin.node, the system's sign-in sheet (signin.m), and
# native/finder.node, the drive's folder in Finder (finder.m). Node-API, so
# they load in any Electron; the headers come from the Node running this, or
# from NODE_INCLUDE. Mac only: elsewhere the app signs in through the browser,
# has no Finder folder, and this is not needed.
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname) == Darwin ]] || { echo "native/build.sh: only on a Mac" >&2; exit 0; }
include="${NODE_INCLUDE:-$(dirname "$(dirname "$(node -p process.execPath)")")/include/node}"
[[ -f $include/node_api.h ]] || { echo "native/build.sh: no node_api.h under $include" >&2; exit 1; }
for pair in signin:AuthenticationServices finder:FileProvider; do
  name=${pair%%:*}
  xcrun clang -bundle -undefined dynamic_lookup -fobjc-arc -O2 -Wall \
    -mmacosx-version-min=13.0 -arch arm64 -arch x86_64 \
    -I "$include" -framework AppKit -framework "${pair##*:}" \
    -o "$name.node" "$name.m"
  echo "native/$name.node: $(lipo -archs "$name.node")"
done

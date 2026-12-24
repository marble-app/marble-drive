#!/usr/bin/env bash
# Builds native/signin.node, the system's sign-in sheet (native/signin.m), for
# Apple Silicon and Intel in one file. Node-API, so it loads in any Electron;
# the headers come from the Node running this. Mac only: elsewhere the app
# signs in through the browser and this is not needed.
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname) == Darwin ]] || { echo "native/build.sh: only on a Mac" >&2; exit 0; }
include="$(dirname "$(dirname "$(node -p process.execPath)")")/include/node"
[[ -f $include/node_api.h ]] || { echo "native/build.sh: no node_api.h under $include" >&2; exit 1; }
xcrun clang -bundle -undefined dynamic_lookup -fobjc-arc -O2 -Wall \
  -mmacosx-version-min=13.0 -arch arm64 -arch x86_64 \
  -I "$include" -framework AppKit -framework AuthenticationServices \
  -o signin.node signin.m
echo "native/signin.node: $(lipo -archs signin.node)"

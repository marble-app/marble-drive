#!/usr/bin/env bash
# Builds finder/build/MarbleFinder.appex, for Apple Silicon and Intel in one.
# electron-builder puts it in the app (package.json, extraFiles). Mac only.
#   APP_ID   the app that carries it (app.marbledrive.desktop)
set -euo pipefail
cd "$(dirname "$0")"
[[ $(uname) == Darwin ]] || { echo "finder/build.sh: only on a Mac" >&2; exit 0; }
app_id="${APP_ID:-app.marbledrive.desktop}"
version="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' ../package.json 2>/dev/null)"; version="${version:-0.0.0}"
ext="build/MarbleFinder.appex"
rm -rf build; mkdir -p "$ext/Contents/MacOS"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for arch in x86_64 arm64; do
  xcrun swiftc -swift-version 5 -O -sdk "$sdk" -target "$arch-apple-macos13.0" -module-name MarbleFinder \
    -parse-as-library -application-extension -framework FileProvider -lsqlite3 -Xlinker -e -Xlinker _NSExtensionMain \
    Extension.swift Drive.swift Shelf.swift -o "build/$arch"
done
lipo -create build/x86_64 build/arm64 -output "$ext/Contents/MacOS/MarbleFinder"; rm build/x86_64 build/arm64
sed -e "s/@APP_ID@/$app_id/g" -e "s/@VERSION@/$version/g" Info.plist > "$ext/Contents/Info.plist"
cp entitlements.plist build/entitlements.plist
plutil -lint "$ext/Contents/Info.plist" build/entitlements.plist

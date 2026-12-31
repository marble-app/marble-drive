#!/usr/bin/env bash
# Builds the Finder extension, and a stand-in app around it, into a folder.
#   finder/build.sh <out> [group]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="$1"; group="${2:-app.marbledrive.finder}"
app_id="${APP_ID:-app.marbledrive.signingtest}"
app="$out/Marble Signing Test.app"; ext="$app/Contents/PlugIns/MarbleFinder.appex"
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$ext/Contents/MacOS"
sdk="$(xcrun --sdk macosx --show-sdk-path)"
for arch in x86_64 arm64; do
  xcrun swiftc -swift-version 5 -O -sdk "$sdk" -target "$arch-apple-macos13.0" -module-name MarbleFinder \
    -parse-as-library -application-extension -framework FileProvider -Xlinker -e -Xlinker _NSExtensionMain \
    "$here/Extension.swift" -o "$out/ext-$arch"
  xcrun swiftc -swift-version 5 -O -sdk "$sdk" -target "$arch-apple-macos13.0" "$here/probe.swift" -o "$out/probe-$arch"
done
lipo -create "$out"/ext-* -output "$ext/Contents/MacOS/MarbleFinder"
lipo -create "$out"/probe-* -output "$app/Contents/MacOS/probe"
rm "$out"/ext-* "$out"/probe-*
sed -e "s/@APP_ID@/$app_id/g" -e "s/@GROUP@/$group/g" "$here/Info.plist" > "$ext/Contents/Info.plist"
sed -e "s/@GROUP@/$group/g" "$here/entitlements.plist" > "$out/ext.entitlements"
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>probe</string><key>CFBundleIdentifier</key><string>$app_id</string>
<key>CFBundleName</key><string>Marble Signing Test</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1</string><key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>13.0</string><key>LSUIElement</key><true/></dict></plist>
P
plutil -lint "$app/Contents/Info.plist" "$ext/Contents/Info.plist" "$out/ext.entitlements"

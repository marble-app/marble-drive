#!/usr/bin/env bash
# The translation lab on a real Simulator: draws every case in full, in both
# schemes, and reads the words back off the pictures.
#   ios/tools/lab.sh <path to Marble.app> <out dir> [cases dir ...]
# The cases are ios/lab/cases/*.html unless others are named. Out come
# <case>.app.<scheme>.png (the app), <case>.web.<scheme>.png (the page),
# words.json (what Vision reads on each picture) and done.json (timings).
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
APP="$1"; OUT="$2"; shift 2; mkdir -p "$OUT"
BUNDLE=app.marbledrive.Marble
UDID=${MARBLE_PHONE:-$(xcrun simctl list devices available | grep -E 'iPhone 1[6-9] Pro \(|iPhone 2[0-9] Pro \(' | tail -1 | grep -oE '[0-9A-F-]{36}')}
echo "device $UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl install "$UDID" "$APP"
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)"
LAB="$DATA/Documents/Lab"; rm -rf "$LAB"; mkdir -p "$LAB/in" "$LAB/out"
[ $# -gt 0 ] || set -- "$HERE/lab/cases"
for dir in "$@"; do cp "$dir"/*.html "$LAB/in/"; done
n=$(ls "$LAB/in" | wc -l | tr -d ' ')
echo "$n cases"
xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen lab >/dev/null
for _ in $(seq $((60 + n * 20))); do [ -f "$LAB/done.json" ] && break; sleep 1; done
cp "$LAB"/out/*.png "$OUT/" 2>/dev/null || true
xcrun simctl spawn "$UDID" log show --predicate 'subsystem == "app.marbledrive.Marble"' --last 15m --style compact > "$OUT/lab.log" 2>/dev/null || true
if [ ! -f "$LAB/done.json" ]; then echo "The lab did not finish: $(ls "$OUT" | grep -c 'app.light' || true) of $n drawn."; exit 1; fi
cp "$LAB/done.json" "$OUT/"
xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
swiftc -O "$HERE/lab/read.swift" -o "$OUT/.read" && "$OUT/.read" "$OUT" && rm -f "$OUT/.read"
echo "ok lab"

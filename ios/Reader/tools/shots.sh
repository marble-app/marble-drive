#!/usr/bin/env bash
# Photographs Reader in the Simulator, on its sample shelf, in both schemes.
#   Reader/tools/shots.sh <path to Reader.app> <out dir>
set -euo pipefail
APP="$1"; OUT="$2"; mkdir -p "$OUT"
BUNDLE=app.marbledrive.Reader
pick() {
  xcrun simctl list devices available -j | python3 -c '
import json,sys,re
want=sys.argv[1]
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    m=re.search(r"iOS-(\d+)-(\d+)",rt)
    if not m: continue
    ver=(int(m.group(1)),int(m.group(2)))
    for x in devs:
        n=x["name"]
        if not n.startswith(want): continue
        score=(ver, "Pro" in n and "Max" not in n, "11-inch" in n or "Air" in n, n)
        if best is None or score>best[0]: best=(score,x["udid"])
print(best[1] if best else "")' "$1"
}
shoot() { # device, name, args...
  local dev="$1" name="$2"; shift 2
  xcrun simctl terminate "$dev" "$BUNDLE" 2>/dev/null || true
  xcrun simctl launch "$dev" "$BUNDLE" "$@" >/dev/null
  sleep "${WAIT:-9}"
  xcrun simctl io "$dev" screenshot "$OUT/$name.png" >/dev/null 2>&1 && echo "shot $name"
}
SCREENS=${SCREENS:-"signin library book chrome type contents paper paper-chrome paper-page paper-later paper-page-later scroll"}
PHONE=${READER_PHONE:-$(pick iPhone)}
echo "phone $PHONE"
xcrun simctl boot "$PHONE" 2>/dev/null || true
xcrun simctl bootstatus "$PHONE" -b >/dev/null
xcrun simctl status_bar "$PHONE" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100 || true
# From nothing each time, so every run takes the same pictures.
xcrun simctl uninstall "$PHONE" "$BUNDLE" 2>/dev/null || true
xcrun simctl install "$PHONE" "$APP"
for scheme in light dark; do
  xcrun simctl ui "$PHONE" appearance "$scheme"
  for s in $SCREENS; do
    case "$s" in
      signin) shoot "$PHONE" "$scheme-signin" -reader.ignoreMarble YES ;;
      library) shoot "$PHONE" "$scheme-library" -ReaderDemo YES ;;
      scroll) shoot "$PHONE" "$scheme-scroll" -ReaderDemo YES -ReaderScreen book -reader.forceFlow scroll ;;
      paper-page) shoot "$PHONE" "$scheme-paper-page" -ReaderDemo YES -ReaderScreen paper -reader.paper.mode page ;;
      paper-later) shoot "$PHONE" "$scheme-$s" -ReaderDemo YES -ReaderScreen paper -reader.paper.mode reflow -reader.paper.startPage 3 ;;
      paper-page-later) shoot "$PHONE" "$scheme-$s" -ReaderDemo YES -ReaderScreen paper -reader.paper.mode page -reader.paper.startPage 3 ;;
      paper*) shoot "$PHONE" "$scheme-$s" -ReaderDemo YES -ReaderScreen "$s" -reader.paper.mode reflow ;;
      *) shoot "$PHONE" "$scheme-$s" -ReaderDemo YES -ReaderScreen "$s" ;;
    esac
  done
done
# The Continue card, now that a book and a paper have been opened.
xcrun simctl ui "$PHONE" appearance light
shoot "$PHONE" "light-library-after" -ReaderDemo YES
# Faces and colours set in the file itself: the paper page in Garamond.
shoot "$PHONE" "light-book-paper-theme" -ReaderDemo YES -ReaderScreen book -reader.forceTheme paper -reader.forceFace garamond
xcrun simctl shutdown "$PHONE" || true

# The iPad stands upright here: simctl cannot turn it on its side.
PAD=${READER_PAD:-$(pick iPad)}
if [ -n "$PAD" ]; then
  echo "pad $PAD"
  xcrun simctl boot "$PAD" 2>/dev/null || true
  xcrun simctl bootstatus "$PAD" -b >/dev/null
  xcrun simctl uninstall "$PAD" "$BUNDLE" 2>/dev/null || true
  xcrun simctl install "$PAD" "$APP"
  xcrun simctl ui "$PAD" appearance light
  shoot "$PAD" "ipad-book" -ReaderDemo YES -ReaderScreen book
  shoot "$PAD" "ipad-library" -ReaderDemo YES
  shoot "$PAD" "ipad-paper" -ReaderDemo YES -ReaderScreen paper -reader.paper.mode reflow
  xcrun simctl shutdown "$PAD" || true
fi
ls -la "$OUT"

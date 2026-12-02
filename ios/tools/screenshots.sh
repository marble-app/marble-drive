#!/usr/bin/env bash
# Photographs the app in the Simulator, from its demo drive, in both schemes.
#   tools/screenshots.sh <path to Marble.app> <out dir>
set -euo pipefail
APP="$1"; OUT="$2"; mkdir -p "$OUT"
BUNDLE=app.marbledrive.Marble
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    m=re.search(r"iOS-(\d+)-(\d+)",rt)
    if not m: continue
    ver=(int(m.group(1)),int(m.group(2)))
    for x in devs:
        n=x["name"]
        if not n.startswith("iPhone"): continue
        score=(ver, "Pro" in n and "Max" not in n, n)
        if best is None or score>best[0]: best=(score,x["udid"],n,rt)
print(best[1]); print(best[2],best[3],file=sys.stderr)')
echo "device $UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl status_bar "$UDID" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100 || true
xcrun simctl install "$UDID" "$APP"
SCREENS=${SCREENS:-"signin drive folder:Home doc:Groceries doc:Kyoto%20Trip doc:Reading%20Notes doc:Garden%20Board web:Groceries agents chat:c1 search"}
for scheme in light dark; do
  xcrun simctl ui "$UDID" appearance "$scheme"
  for screen in $SCREENS; do
    name=$(echo "$screen" | tr ':%' '--')
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
    xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "$screen" >/dev/null
    sleep "${WAIT:-7}"
    xcrun simctl io "$UDID" screenshot "$OUT/$scheme-$name.png" >/dev/null 2>&1
    echo "shot $scheme-$name"
  done
done
xcrun simctl spawn "$UDID" log show --last 3m --predicate 'subsystem == "app.marbledrive.Marble"' --style compact > "$OUT/app.log" 2>/dev/null || true

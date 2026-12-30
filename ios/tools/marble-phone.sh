#!/bin/bash
# Puts Marble on the iPhone plugged into this Mac: pulls the code, builds it,
# signs it with your team and installs it. Run it in Terminal on the Mac the
# phone is plugged into, and again whenever there is something new:
#   curl -fsSL https://raw.githubusercontent.com/marble-app/marble-drive/main/ios/tools/marble-phone.sh | bash
# A branch other than main goes at the end: ... | bash -s -- <branch>
#
# It has to run here, in your own session, because signing uses the certificate
# in your login keychain. Everything it keeps is in ~/.marble-phone; delete that
# folder to undo it. TEAM=ABCDE12345 picks a team, if you are in several.
set -euo pipefail
main() {
REF="${1:-main}"; D="$HOME/.marble-phone"; SRC="$D/src"; LOG="$D/build.log"
[ "$(uname -s)" = Darwin ] || [ "${MARBLE_PHONE_TEST:-}" = 1 ] || { echo "Run this on the Mac your iPhone is plugged into."; exit 1; }
mkdir -p "$D"

# ---- Xcode: the newest one here
best=""; bv=0
for a in "${MARBLE_PHONE_APPS:-/Applications}"/Xcode*.app; do
  [ -d "$a/Contents/Developer" ] || continue
  v=$(defaults read "$a/Contents/Info" CFBundleShortVersionString 2>/dev/null | cut -d. -f1) || v=0
  if [ "${v:-0}" -gt "$bv" ]; then bv=$v; best=$a; fi
done
[ "$bv" -ge 26 ] || { echo "This Mac needs Xcode 26 or later, from the App Store. Open it once, then run this again."; exit 1; }
export DEVELOPER_DIR="$best/Contents/Developer"
xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1 || { echo "Open Xcode once and let it finish setting up, then run this again."; exit 1; }

# ---- the phone
xcrun devicectl list devices --json-output "$D/devices.json" >/dev/null 2>&1 || { echo "Xcode couldn't look for phones. Open Xcode once, then run this again."; exit 1; }
found=$(python3 -c '
import json, sys
best = None
for d in json.load(open(sys.argv[1]))["result"]["devices"]:
    h, c, p = (d.get(k) or {} for k in ("hardwareProperties", "connectionProperties", "deviceProperties"))
    if h.get("deviceType") != "iPhone" or not h.get("udid") or c.get("transportType") not in ("wired", "localNetwork"): continue
    row = (c["transportType"] == "wired", c.get("pairingState") == "paired", h["udid"], p.get("osVersionNumber") or "?", p.get("developerModeStatus") or "?", p.get("name") or "iPhone")
    if best is None or row[:2] > best[:2]: best = row
if best: print("\t".join([best[2], best[3], best[4], "paired" if best[1] else "no", best[5]]))
' "$D/devices.json")
[ -n "$found" ] || { echo "No iPhone found. Plug it in, unlock it, tap Trust if it asks, then run this again."; exit 1; }
IFS=$'\t' read -r UDID IOS MODE PAIRED NAME <<< "$found"
echo "Phone: $NAME, iOS $IOS"
[ "$PAIRED" = paired ] || { echo "Unlock the phone and tap Trust This Computer, then run this again."; exit 1; }
if [ "$MODE" = disabled ]; then
  echo "Turn on Developer Mode on the phone: Settings > Privacy & Security > Developer Mode. It restarts. Then run this again."
  exit 1
fi

# ---- the team that signs it
TEAM="${TEAM:-$(cat "$D/team" 2>/dev/null || true)}"
# Each team Xcode knows: its ID, whether it is a free one, its name.
defaults export com.apple.dt.Xcode "$D/xcode.plist" >/dev/null 2>&1 || true
teams=$(python3 -c '
import plistlib, sys
seen = {}
def walk(x):
    if isinstance(x, dict):
        if isinstance(x.get("teamID"), str): seen[x["teamID"]] = (bool(x.get("isFreeProvisioningTeam")), x.get("teamName") or "")
        for v in x.values(): walk(v)
    elif isinstance(x, list):
        for v in x: walk(v)
try: walk(plistlib.load(open(sys.argv[1], "rb")))
except Exception: pass
for k, (free, name) in sorted(seen.items(), key=lambda i: (i[1][0], i[0])): print(k + "\t" + ("free" if free else "paid") + "\t" + name)
' "$D/xcode.plist"); rm -f "$D/xcode.plist"
if [ -z "$TEAM" ]; then
  case "$(printf '%s' "$teams" | grep -c .)" in
    0) echo "Xcode isn't signed in to your Apple Account: Xcode > Settings > Accounts > +. Then run this again."; exit 1 ;;
    1) TEAM="${teams%%$'\t'*}" ;;
    *) echo "You are in more than one team. Choose the one Marble on your phone is signed with, so it is updated in place:"
       printf '%s\n' "$teams" | awk -F'\t' '{print "  " NR ") " $3 " (" $1 ($2 == "free" ? ", free" : "") ")"}'
       printf "Number: "; read -r n < "${MARBLE_PHONE_TTY:-/dev/tty}"
       [[ "$n" =~ ^[0-9]+$ ]] && TEAM="$(printf '%s\n' "$teams" | sed -n "${n}p" | cut -f1)"
       [ -n "$TEAM" ] || { echo "That isn't one of them."; exit 1; } ;;
  esac
fi
[[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]] || { echo "“${TEAM}” isn't a team ID, which is 10 letters and numbers."; exit 1; }
FREE=no; printf '%s\n' "$teams" | grep -q "^$TEAM"$'\t'"free" && FREE=yes

# ---- XcodeGen, the release itself, checked
if [ ! -x "$D/xcodegen/bin/xcodegen" ]; then
  t=$(mktemp -d)
  curl -fsSL -o "$t/x.zip" https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
  echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  $t/x.zip" | shasum -a 256 -c - >/dev/null || { echo "The XcodeGen download doesn't match its checksum. Nothing was installed."; exit 1; }
  unzip -q "$t/x.zip" -d "$D"; rm -rf "$t"
fi

# ---- the code
if [ ! -d "$SRC/.git" ]; then git init -q "$SRC"; git -C "$SRC" remote add origin "${MARBLE_PHONE_REPO:-https://github.com/marble-app/marble-drive.git}"; fi
git -C "$SRC" fetch -q --depth 1 origin "$REF" || { echo "Couldn't get “${REF}” from GitHub."; exit 1; }
git -C "$SRC" checkout -q -f --detach FETCH_HEAD
echo "Code:  $(git -C "$SRC" log -1 --format='%h %s' | cut -c1-90)"

# ---- build, sign, install
cd "$SRC/ios"
# A free Apple Account can't sign an app that takes pushes, so those two lines go.
if [ "$FREE" = yes ]; then
  sed -i.bak -e '/aps-environment:/d' -e '/usernotifications.time-sensitive:/d' project.yml && rm -f project.yml.bak
  echo "Signed with a free Apple Account: no notices, and it lasts 7 days."
fi
"$D/xcodegen/bin/xcodegen" generate --quiet
echo "Building. The first time takes a few minutes; if the Mac asks for your keychain, choose Always Allow."
if ! xcodebuild -project Marble.xcodeproj -scheme Marble -configuration Release -destination "id=$UDID" -destination-timeout 60 \
    -derivedDataPath "$D/build" -allowProvisioningUpdates -allowProvisioningDeviceRegistration DEVELOPMENT_TEAM="$TEAM" build > "$LOG" 2>&1; then
  grep -E 'error:' "$LOG" | sort -u | head -20 || true
  if grep -qE 'is not installed|Unable to find a (device|destination)|not supported by this version|Developer Disk Image|developer disk image' "$LOG"; then
    echo "Xcode $bv may be missing support for iOS $IOS: update Xcode, or get iOS under Xcode > Settings > Components."
  fi
  echo "It didn't build. All of it is in $LOG"; exit 1
fi
printf '%s\n' "$TEAM" > "$D/team"
xcrun devicectl device install app --device "$UDID" "$D/build/Build/Products/Release-iphoneos/Marble.app" > "$D/install.log" 2>&1 || { tail -8 "$D/install.log"; echo "It built but didn't install. Unlock the phone and run this again."; exit 1; }
if xcrun devicectl device process launch --device "$UDID" app.marbledrive.Marble >/dev/null 2>&1; then echo "Marble is on $NAME, and open."
else echo "Marble is on $NAME. Open it there; if the phone doesn't trust the developer, that is Settings > General > VPN & Device Management."; fi
}
main "$@" < /dev/null

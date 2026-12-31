#!/bin/bash
# Puts Marble on the iPhone that belongs to this Mac: pulls the code, builds
# it, signs it with your team and installs it. Paste it in Terminal on the Mac
# the phone has been plugged into.
#
# Once, now:
#   curl -fsSL https://raw.githubusercontent.com/marble-app/marble-drive/main/ios/tools/marble-phone.sh | bash
#   (a branch other than main goes at the end: ... | bash -s -- my-branch)
#
# From now on, by itself:   ... | bash -s -- auto
#   Every five minutes, while you are logged in, it looks for a newer release
#   (phone-release.sh makes one from code that passed its tests) and installs
#   it when the phone is on a cable or on the same network. An app signed with
#   a free Apple Account stops after 7 days, so that is renewed before then.
#   With another computer's key and address after `auto`, that computer may
#   read how it went and ask it to look now, and nothing else.
# Stop that:                bash ~/.marble-phone/marble-phone.sh off
#
# It runs in your own session because signing uses the certificate in your
# login keychain. Everything it keeps is in ~/.marble-phone. TEAM=ABCDE12345
# picks a team, if you are in several.
set -euo pipefail
D="$HOME/.marble-phone"; SRC="$D/src"; LOG="$D/build.log"
LABEL=app.marbledrive.marble-phone; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$D/build/Build/Products/Release-iphoneos/Marble.app"
REPO="${MARBLE_PHONE_REPO:-https://github.com/marble-app/marble-drive.git}"

xcode() {
# the newest one here
best=""; bv=0
for a in "${MARBLE_PHONE_APPS:-/Applications}"/Xcode*.app; do
  [ -d "$a/Contents/Developer" ] || continue
  v=$(defaults read "$a/Contents/Info" CFBundleShortVersionString 2>/dev/null | cut -d. -f1) || v=0
  if [ "${v:-0}" -gt "$bv" ]; then bv=$v; best=$a; fi
done
[ "$bv" -ge 26 ] || { echo "This Mac needs Xcode 26 or later, from the App Store. Open it once, then run this again."; exit 1; }
export DEVELOPER_DIR="$best/Contents/Developer"
xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1 || { echo "Open Xcode once and let it finish setting up, then run this again."; exit 1; }
}

phone() {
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
}

team() {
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
FREE=no; if printf '%s\n' "$teams" | grep -q "^$TEAM"$'\t'"free"; then FREE=yes; fi
}

xcodegen() {
# the release itself, checked
if [ ! -x "$D/xcodegen/bin/xcodegen" ]; then
  t=$(mktemp -d)
  curl -fsSL -o "$t/x.zip" https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
  echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  $t/x.zip" | shasum -a 256 -c - >/dev/null || { echo "The XcodeGen download doesn't match its checksum. Nothing was installed."; exit 1; }
  unzip -q "$t/x.zip" -d "$D"; rm -rf "$t"
fi
}

code() { # a branch, or a release (refs/phone/<n>)
if [ ! -d "$SRC/.git" ]; then git init -q "$SRC"; git -C "$SRC" remote add origin "$REPO"; fi
git -C "$SRC" fetch -q --depth 1 origin "$1" || { echo "Couldn't get “$1” from GitHub."; exit 1; }
git -C "$SRC" checkout -q -f --detach FETCH_HEAD
}

newest() { git ls-remote "$REPO" 'refs/phone/*' 2>/dev/null | sed -n 's#.*refs/phone/\([0-9][0-9]*\)$#\1#p' | sort -n | tail -1; }

expiry() { # when what was just built stops opening, in seconds since 1970
security cms -D -i "$APP/embedded.mobileprovision" 2>/dev/null | python3 -c '
import calendar, plistlib, sys
print(calendar.timegm(plistlib.loads(sys.stdin.buffer.read())["ExpirationDate"].timetuple()))' 2>/dev/null || echo 0
}

profiles() { # set Marble's own provisioning profiles aside, or put them back
local f
if [ "$1" = aside ]; then
  mkdir -p "$D/profiles"
  for f in "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"/*.mobileprovision "$HOME/Library/MobileDevice/Provisioning Profiles"/*.mobileprovision; do
    [ -f "$f" ] || continue
    if security cms -D -i "$f" 2>/dev/null | grep -q 'app\.marbledrive\.Marble'; then printf '%s\n' "$f" > "$D/profiles/$(basename "$f").from"; mv "$f" "$D/profiles/"; fi
  done
elif [ -d "$D/profiles" ]; then
  for f in "$D/profiles"/*.mobileprovision; do
    [ -f "$f" ] && [ -f "$f.from" ] || continue
    [ -e "$(cat "$f.from")" ] || mv "$f" "$(cat "$f.from")"
  done
fi
}

build() {
"$D/xcodegen/bin/xcodegen" generate --quiet
xcodebuild -project Marble.xcodeproj -scheme Marble -configuration Release -destination "id=$UDID" -destination-timeout 60 \
  -derivedDataPath "$D/build" -allowProvisioningUpdates -allowProvisioningDeviceRegistration DEVELOPMENT_TEAM="$TEAM" build > "$LOG" 2>&1
}

install() { # what to install; "renew" for a signature that lasts longer
xcode; phone; team; xcodegen
code "$1"
echo "Code:  $(git -C "$SRC" log -1 --format='%h %s' | cut -c1-90)"
cd "$SRC/ios"
# A free Apple Account can't sign an app that takes pushes, so those two lines go.
if [ "$FREE" = yes ]; then
  sed -i.bak -e '/aps-environment:/d' -e '/usernotifications.time-sensitive:/d' project.yml && rm -f project.yml.bak
  echo "Signed with a free Apple Account: no notices, and it lasts 7 days."
fi
[ "${2:-}" != renew ] || profiles aside
echo "Building. The first time takes a few minutes; if the Mac asks for your keychain, choose Always Allow."
if ! build; then
  # The group the app and its widgets share belongs to one team. Without it
  # the widgets ask the drive themselves, so the app is built without it.
  if grep -E 'error:' "$LOG" | grep -q 'application-groups'; then
    echo "Your account can't sign the group the app shares with its widgets, so this goes without it: the widgets will ask your drive themselves."
    sed -i.bak -e '/com.apple.security.application-groups:/,/- group\./d' project.yml && rm -f project.yml.bak
    build && ok=yes || ok=no
  else ok=no; fi
  if [ "$ok" = no ]; then
    grep -E 'error:' "$LOG" | sort -u | head -20 || true
    if grep -qE 'is not installed|Unable to find a (device|destination)|not supported by this version|Developer Disk Image|developer disk image' "$LOG"; then
      echo "Xcode $bv may be missing support for iOS $IOS: update Xcode, or get iOS under Xcode > Settings > Components."
    fi
    profiles back
    echo "It didn't build. All of it is in $LOG"; exit 1
  fi
fi
printf '%s\n' "$TEAM" > "$D/team"
xcrun devicectl device install app --device "$UDID" "$APP" > "$D/install.log" 2>&1 || { tail -8 "$D/install.log"; echo "It built but didn't install. Unlock the phone and run this again."; exit 1; }
expiry > "$D/expires"
case "$1" in refs/phone/*) echo "${1##*/}" > "$D/release" ;; esac
[ -z "${MARBLE_PHONE_QUIET:-}" ] || { echo "Marble is on $NAME."; return 0; }
if xcrun devicectl device process launch --device "$UDID" app.marbledrive.Marble >/dev/null 2>&1; then echo "Marble is on $NAME, and open."
else echo "Marble is on $NAME. Open it there; if the phone doesn't trust the developer, that is Settings > General > VPN & Device Management."; fi
}

# ---- by itself

say() { # to the log, and once on this Mac's screen
echo "$(date '+%Y-%m-%d %H:%M') $1" | tee -a "$D/auto.log"
osascript -e 'on run a' -e 'display notification (item 1 of a) with title "Marble on your iPhone"' -e 'end run' "$1" >/dev/null 2>&1 || true
}
num() { local n; n=$(cat "$D/$1" 2>/dev/null || true); [[ "$n" =~ ^[0-9]+$ ]] && echo "$n" || echo 0; }

check() { # what launchd starts every five minutes; mostly it finds nothing to do
local want have now exp why n t gap asked=no
[ ! -e "$D/now" ] || { asked=yes; rm -f "$D/now"; }
if ! mkdir "$D/lock" 2>/dev/null; then
  if kill -0 "$(cat "$D/lock/pid" 2>/dev/null || echo 999999)" 2>/dev/null; then return 0; fi
  rm -rf "$D/lock"; mkdir "$D/lock"
fi
echo $$ > "$D/lock/pid"; trap 'rm -rf "$D/lock"' EXIT
want=$(newest) || true
[ -n "$want" ] || return 0
have=$(num release); exp=$(num expires); now=$(date +%s); why=""
if [ "$want" -gt "$have" ]; then why=new
elif [ "$exp" -gt 0 ] && [ $((exp - now)) -lt 172800 ]; then why=renew; fi
[ -n "$why" ] || return 0
# One that failed is tried again in an hour, a signature in six, or when asked.
gap=3600; [ "$why" = new ] || gap=21600
[ -f "$D/tried" ] || echo "0 0" > "$D/tried"
read -r n t 2>/dev/null < "$D/tried" || { n=0; t=0; }
if [ "$asked" = no ] && [ "$n" = "$want" ] && [ $((now - t)) -lt "$gap" ]; then return 0; fi
if ! (xcode; phone) > "$D/last" 2>&1; then
  cat "$D/last" > "$D/waiting"; return 0
fi
rm -f "$D/waiting"; echo "$want $now" > "$D/tried"
if MARBLE_PHONE_QUIET=1 caffeinate -i bash "$D/marble-phone.sh" install "refs/phone/$want" "$why" > "$D/last" 2>&1; then
  if [ "$why" = new ]; then say "Version $want is installed."
  elif [ "$(num expires)" -gt "$exp" ]; then say "Signed again, so it keeps opening."
  else echo "$(date '+%Y-%m-%d %H:%M') Apple gave back the same signature; asking again later." >> "$D/auto.log"; fi
  # The next look runs the script this release came with.
  cp "$SRC/ios/tools/marble-phone.sh" "$D/marble-phone.sh.new" && mv "$D/marble-phone.sh.new" "$D/marble-phone.sh"
else
  say "Version $want didn't install: $(tail -1 "$D/last")"
fi
}

status() {
echo "On the phone: version $(num release). Newest: $(newest)."
[ "$(num expires)" = 0 ] || echo "Opens until: $(date -r "$(num expires)" '+%Y-%m-%d %H:%M')"
[ ! -f "$D/waiting" ] || { echo "Waiting:"; cat "$D/waiting"; }
[ ! -f "$D/last" ] || { echo "Last time:"; cat "$D/last"; }
[ ! -f "$D/auto.log" ] || tail -8 "$D/auto.log"
}

keys() { # drop the other computer's line, leaving the rest of the file as it is
local a="$HOME/.ssh/authorized_keys"
[ -f "$a" ] || return 0
grep -v ' marble-phone@' "$a" > "$a.marble-phone" || true
cat "$a.marble-phone" > "$a"; rm -f "$a.marble-phone"
}

auto() {
local key="${1:-}" from="${2:-}" n a="$HOME/.ssh/authorized_keys"
if [ -n "$key" ]; then
  [[ "$key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ [A-Za-z0-9@._-]+$ ]] && [[ "$from" =~ ^[0-9a-fA-F.:]+$ ]] || { echo "The line is incomplete. Copy all of it and paste it again."; exit 1; }
fi
n=$(newest) || true; [ -n "$n" ] || { echo "There is no release to install yet, or GitHub can't be reached."; exit 1; }
(install "refs/phone/$n")
cp "$SRC/ios/tools/marble-phone.sh" "$D/marble-phone.sh"
mkdir -p "$(dirname "$PLIST")"
cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$D/marble-phone.sh</string><string>check</string></array>
<key>StartInterval</key><integer>300</integer>
<key>Nice</key><integer>10</integer>
<key>StandardOutPath</key><string>/dev/null</string>
<key>StandardErrorPath</key><string>$D/errors.log</string>
</dict></plist>
XML
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
if [ -n "$key" ]; then
  cat > "$D/gate.sh" <<'GATE'
#!/bin/bash
# What the other computer may ask of this Mac: how it went, or to look now.
D="$HOME/.marble-phone"
case "${SSH_ORIGINAL_COMMAND:-}" in
  status) bash "$D/marble-phone.sh" status ;;
  log) grep -E 'error:|warning: .*rovision' "$D/build.log" | sort -u | head -40; tail -40 "$D/build.log"; tail -20 "$D/install.log" "$D/errors.log" 2>/dev/null ;;
  now) touch "$D/now"; launchctl kickstart "gui/$(id -u)/app.marbledrive.marble-phone" && echo "Looking now." ;;
  *) echo "Not something this Mac does."; exit 2 ;;
esac
GATE
  chmod 700 "$D/gate.sh"; mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"; touch "$a"; chmod 600 "$a"; keys
  [ -z "$(tail -c 1 "$a")" ] || echo >> "$a"
  printf 'from="%s",restrict,command="%s/gate.sh" %s marble-phone@%s\n' "$from" "$D" "${key% *}" "${key##*@}" >> "$a"
fi
echo "From now on new versions arrive by themselves, on a cable or on the same network."
}

off() {
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
rm -f "$PLIST"; keys
echo "Stopped. Marble stays on the phone. Delete ~/.marble-phone too if you won't want this again."
}

# All of it is read before any of it runs, and nothing in it eats the rest.
main() {
[ "$(uname -s)" = Darwin ] || [ "${MARBLE_PHONE_TEST:-}" = 1 ] || { echo "Run this on the Mac your iPhone is plugged into."; exit 1; }
mkdir -p "$D"
case "${1:-main}" in
  auto) auto "${2:-}" "${3:-}" ;;
  off) off ;;
  check) check ;;
  status) status ;;
  install) install "$2" "${3:-}" ;;
  *) install "${1:-main}" ;;
esac
}
main "$@" < /dev/null

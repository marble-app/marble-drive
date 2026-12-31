#!/bin/bash
# Lets one other computer of yours build this repository's iPhone apps on this
# Mac. `ios/tools/mac-build.sh line`, run on that computer, prints the line to
# paste here:
#   curl -fsSL <this file> | bash -s -- '<its public key>' <its address>
# Take it off again:
#   bash ~/.mac-build/setup.sh remove
#
# What it does: checks for Xcode and an iOS simulator, keeps XcodeGen and the
# build folders in ~/.mac-build, and adds one line to ~/.ssh/authorized_keys.
# That line takes the key only from the address given and starts nothing but
# ~/.mac-build/gate.sh, which receives code, builds it and hands back results.
# The code it builds does run as you, as it would from Xcode, so give the line
# only to a computer you trust that far.
set -euo pipefail
# All of it is read before any of it runs, and nothing in it eats the rest.
main() {
[ "$(uname -s)" = Darwin ] || [ "${MAC_BUILD_TEST:-}" = 1 ] || { echo "Paste this on the Mac, not here."; exit 1; }
D="$HOME/.mac-build"; AUTH="$HOME/.ssh/authorized_keys"
drop_key() { # keeps the file and its other keys exactly as they are
  [ -f "$AUTH" ] || return 0
  grep -v ' mac-build@' "$AUTH" > "$AUTH.mac-build" || true
  cat "$AUTH.mac-build" > "$AUTH"; rm -f "$AUTH.mac-build"
}

KEY="${1:-}"; FROM="${2:-}"
[[ "$KEY" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+\ mac-build@[A-Za-z0-9._-]+$ ]] && [[ "$FROM" =~ ^[0-9a-fA-F.:]+$ ]] || { echo "The line is incomplete. Copy all of it and paste it again."; exit 1; }
mkdir -p "$D/bin" "$D/work"; chmod 700 "$D"

# ---- Xcode
# An Intel Mac runs Xcode 26 and no later: Xcode 27 is for Apple silicon only.
# Before macOS 26.2 the last one is Xcode 26.3, which wants macOS 15.6.
ARCH=$(uname -m); OS=$(sw_vers -productVersion); last=99
[ "$ARCH" != x86_64 ] || last=26
free() { df -g "$HOME" | awk 'NR==2{print $4}'; }
older() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -t. -k1,1n -k2,2n | head -1)" = "$1" ] && [ "$1" != "$2" ]; }
xcode() { # the newest Xcode here that this Mac can run, whatever it is called
  local a v best="" bv=0 apps="${MAC_BUILD_APPS:-/Applications}"
  for a in "$apps"/Xcode*.app "$HOME"/Applications/Xcode*.app; do
    [ -d "$a/Contents/Developer" ] || continue
    v=$(defaults read "$a/Contents/Info" CFBundleShortVersionString 2>/dev/null | cut -d. -f1) || v=0
    if [ "${v:-0}" -gt "$bv" ] && [ "$v" -le "$last" ]; then bv=$v; best=$a; fi
  done
  [ "$bv" -ge 26 ] && echo "$best/Contents/Developer"
}
if ! DEV=$(xcode); then
  if older "$OS" 15.6; then
    echo "This Mac has macOS $OS. Xcode 26 needs 15.6 or later: update in System Settings > General > Software Update, then paste the same line again."
    exit 1
  fi
  if [ "$ARCH" = x86_64 ] || older "$OS" 26.2; then
    want="Xcode 26.3"; older "$OS" 26.2 || want="Xcode 26.6"
    echo "Still needed: $want. The App Store's Xcode is too new for this Mac, so get it from Apple's own page (sign in with your Apple Account):"
    echo "  https://developer.apple.com/download/all/?q=${want/ /%20}"
    [ "$ARCH" != x86_64 ] || echo "Choose the Universal download, not the Apple silicon one."
    echo "Double-click the download to unpack it, move Xcode to Applications, and delete the download."
  else
    echo "Still needed: Xcode, from the App Store."
  fi
  echo "This Mac has $(free) GB free. Xcode, the iOS simulator and the builds want about 30 GB between them."
  echo "Then paste the same line again."
  exit 1
fi
export DEVELOPER_DIR="$DEV"
if ! xcodebuild -checkFirstLaunchStatus >/dev/null 2>&1; then
  echo "Xcode has not finished setting itself up. Your Mac's password lets it (this accepts Xcode's licence)."
  sudo DEVELOPER_DIR="$DEV" xcodebuild -license accept < /dev/tty
  sudo DEVELOPER_DIR="$DEV" xcodebuild -runFirstLaunch < /dev/tty
fi
if ! xcrun simctl list runtimes available | grep -q '^iOS 2[6-9]'; then
  if [ "$(free)" -lt 18 ]; then
    echo "Next is the iOS simulator, about 8 GB, and room to unpack and build. This Mac has $(free) GB free: make it 18 or more, then paste the same line again."
    exit 1
  fi
  echo "Getting the iOS simulator from Apple, about 8 GB. This is the long part."
  # Apple's smaller download has no Intel half.
  if [ "$ARCH" = x86_64 ]; then xcodebuild -downloadPlatform iOS -architectureVariant universal || xcodebuild -downloadPlatform iOS
  else xcodebuild -downloadPlatform iOS; fi
fi

# ---- XcodeGen, the release itself, checked
if [ "$("$D/bin/xcodegen" --version 2>/dev/null)" != "Version: 2.49.1" ]; then
  t=$(mktemp -d)
  curl -fsSL -o "$t/x.zip" https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
  echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  $t/x.zip" | shasum -a 256 -c - >/dev/null || { echo "The XcodeGen download doesn't match its checksum. Nothing was installed."; exit 1; }
  rm -rf "$D/xcodegen"; unzip -q "$t/x.zip" -d "$D"; rm -rf "$t"
  ln -sf "$D/xcodegen/bin/xcodegen" "$D/bin/xcodegen"
fi

# ---- the gate: all the key can start
printf '%s\n' "$DEV" > "$D/xcode"
cat > "$D/gate.sh" <<'GATE'
#!/bin/bash
# What the other computer may ask of this Mac; see setup.sh beside this.
set -uo pipefail
D="$HOME/.mac-build"
export PATH="$D/bin:/usr/bin:/bin:/usr/sbin:/sbin" LANG=en_US.UTF-8
export DEVELOPER_DIR="$(cat "$D/xcode")"
read -r what name rest <<< "${SSH_ORIGINAL_COMMAND:-}"
[[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9_-]{0,60}$ ]] || name=""
[[ "$rest" =~ ^[A-Za-z0-9\ _-]*$ ]] || { echo "Not something this Mac does."; exit 2; }
[ "$what" = hello ] || [ -n "$name" ] || { echo "Not something this Mac does."; exit 2; }
W="$D/work/$name"
case "$what" in
  hello)
    echo "$(scutil --get ComputerName 2>/dev/null || hostname), macOS $(sw_vers -productVersion), $(uname -m), $(xcodebuild -version | head -1), $(df -g "$HOME" | awk 'NR==2{print $4}') GB free" ;;
  send)      # a tar of the source; what was built from it before stays, so the next build is short
    rm -rf "$W.new"; mkdir -p "$W.new" "$W/src"
    tar -xzf - -C "$W.new" || { rm -rf "$W.new"; exit 1; }
    rsync -a --delete --exclude /ios/build --exclude /ios/build-release --exclude /ios/Marble.xcodeproj "$W.new/" "$W/src/"
    rm -rf "$W.new" ;;
  check)
    [ -f "$W/src/ios/tools/reader-check.sh" ] || { echo "Nothing was sent to check."; exit 2; }
    if ! mkdir "$D/lock" 2>/dev/null; then
      if kill -0 "$(cat "$D/lock/pid" 2>/dev/null || echo 0)" 2>/dev/null && [ "$(cat "$D/lock/pid" 2>/dev/null || echo 0)" != 0 ]; then echo "This Mac is already building. Try again when it is done."; exit 4; fi
      rm -rf "$D/lock"; mkdir "$D/lock"
    fi
    echo $$ > "$D/lock/pid"; trap 'rm -rf "$D/lock"' EXIT
    rm -rf "$W/out"; mkdir -p "$W/out"
    # Awake until it ends, and behind whatever you are doing.
    caffeinate -i nice -n 10 bash "$W/src/ios/tools/reader-check.sh" "$W/out" $rest ;;
  fetch) [ -d "$W/out" ] && tar -czf - -C "$W/out" . ;;
  *) echo "Not something this Mac does."; exit 2 ;;
esac
GATE
chmod 700 "$D/gate.sh"
# Kept so that `remove` works later, however this copy arrived.
cat > "$D/setup.sh" <<'REMOVE'
#!/bin/bash
[ "${1:-}" = remove ] || { echo "bash ~/.mac-build/setup.sh remove"; exit 2; }
A="$HOME/.ssh/authorized_keys"
if [ -f "$A" ]; then grep -v ' mac-build@' "$A" > "$A.mac-build" || true; cat "$A.mac-build" > "$A"; rm -f "$A.mac-build"; fi
rm -rf "$HOME/.mac-build"
echo "Removed: the key, XcodeGen and the build folders."
REMOVE

# ---- the key
mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"; touch "$AUTH"; chmod 600 "$AUTH"
drop_key
[ -z "$(tail -c 1 "$AUTH")" ] || echo >> "$AUTH"
printf 'from="%s",restrict,command="%s/gate.sh" %s\n' "$FROM" "$D" "$KEY" >> "$AUTH"

echo
if ! nc -z -w 3 127.0.0.1 22 >/dev/null 2>&1; then
  echo "One thing left: turn on Remote Login in System Settings > General > Sharing, for your own account."
fi
echo "Done. This Mac can build the iPhone apps, as $(whoami)."
}
main "$@" < /dev/null

#!/usr/bin/env bash
# Sends code to the phone, once it has passed. Runs on the computer the code
# is written on; the tests run on a Mac (mac-build.sh), and the Mac the phone
# belongs to installs what comes out (marble-phone.sh, "auto").
#   ios/tools/phone-release.sh          test this checkout, and release it if it passes
#   ios/tools/phone-release.sh passed   release it as it is: these steps have just passed on it
#   ios/tools/phone-release.sh watch    the same for main, whenever ios/ changed there
#   ios/tools/phone-release.sh setup    look at main every five minutes from now on (stop: "off")
#   ios/tools/phone-release.sh line     the line to paste, once, on the phone's Mac
#   ios/tools/phone-release.sh status   what is on the phone and how it went (also: log, now)
#
# A release is refs/phone/<n> in the repository: a commit that is never moved,
# starts no workflow, and is replaced by the next number. PHONE_MAC in
# ~/.config/mac-build/config says who to ask, as in PHONE_MAC="me@macbook-pro".
set -uo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
C="${XDG_CONFIG_HOME:-$HOME/.config}/mac-build"; KEY="$C/key"; PHONE_MAC=""; FROM=""
S="${XDG_STATE_HOME:-$HOME/.local/state}/phone-release"; mkdir -p "$S"
[ ! -f "$C/config" ] || . "$C/config"
STEPS="build test flow shots release"
say() { echo "$(date '+%Y-%m-%d %H:%M') $*"; }
refs() { git ls-remote origin 'refs/phone/*' | sed -n 's#^\([0-9a-f]*\).*refs/phone/\([0-9][0-9]*\)$#\2 \1#p' | sort -n; }
ask() { ${MAC_BUILD_SSH:-ssh} -i "$KEY" -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new "$PHONE_MAC" "$1"; }

publish() { # the commit checked out here, as the next number
  local last n
  last="$(refs | tail -1)" || return 1; n=$(( ${last%% *} + 0 )); n=$((n + 1))
  git push -q origin "HEAD:refs/phone/$n" || return 1
  say "Version $n is $(git log -1 --format='%h %s')."
  [ -z "$PHONE_MAC" ] || ask now 2>/dev/null || true
}
clean() { [ -z "$(git status --porcelain -- ios)" ] || { echo "There are changes in ios/ that aren't committed. A release is a commit."; exit 1; }; }

watch() { # main, in a clone of its own
  local W="$S/marble-main" url tree seen last r
  exec 9> "$S/lock"; flock -n 9 || return 0
  url="$(git -C "$HERE" remote get-url origin 2>/dev/null || cat "$S/origin")"
  [ -d "$W/.git" ] || git clone -q --no-checkout "$url" "$W" || return 1
  cd "$W" && git fetch -q origin main '+refs/phone/*:refs/phone/*' || return 1
  tree="$(git rev-parse origin/main:ios)" || return 1
  seen="$(cat "$S/seen" 2>/dev/null || true)"
  [ -n "$seen" ] || { echo "$tree" > "$S/seen"; return 0; }
  [ "$tree" != "$seen" ] || return 0
  last="$(refs | tail -1)"; last="${last##* }"
  if [ -n "$last" ]; then
    if [ "$(git rev-parse "$last:ios")" = "$tree" ]; then echo "$tree" > "$S/seen"; say "main has what the phone has."; return 0; fi
    # What is on the phone may still be waiting to merge; main must not undo it.
    if ! git merge-base --is-ancestor "$last" origin/main; then
      [ "$(cat "$S/held" 2>/dev/null)" = "$tree" ] || { echo "$tree" > "$S/held"; say "main changed, but it lacks what is on the phone ($(git log -1 --format='%h %s' "$last")). Waiting for that to merge."; }
      return 0
    fi
  fi
  git checkout -q -f --detach origin/main || return 1
  say "Testing main: $(git log -1 --format='%h %s')"
  ios/tools/mac-build.sh $STEPS > "$S/last-test.log" 2>&1; r=$?
  case $r in
    3|4) say "The Mac that tests is asleep or busy; trying again."; return 0 ;;
    0) publish && echo "$tree" > "$S/seen" ;;
    *) echo "$tree" > "$S/seen"; say "main didn't pass, so the phone keeps what it has: $(grep -E '^(FAILED|Failed)' "$S/last-test.log" | tail -1). See $S/last-test.log" ;;
  esac
}

case "${1:-}" in
  "")
    cd "$HERE/../.." && clean
    ios/tools/mac-build.sh $STEPS || { echo "It didn't pass, so nothing was released."; exit 1; }
    clean; publish ;;
  passed) cd "$HERE/../.." && clean && publish ;;
  watch) watch ;;
  setup)
    U="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; mkdir -p "$U"
    # Its own copy, so it doesn't matter which checkout this was run from.
    cp "$HERE/phone-release.sh" "$S/phone-release.sh"; git -C "$HERE" remote get-url origin > "$S/origin"
    printf '[Unit]\nDescription=Test main and release it to the phone\n[Service]\nType=oneshot\nExecStart=/bin/bash %s watch\nTimeoutStartSec=2h\n' "$S/phone-release.sh" > "$U/phone-release.service"
    printf '[Unit]\nDescription=Look for a new main for the phone\n[Timer]\nOnBootSec=3min\nOnUnitInactiveSec=5min\n[Install]\nWantedBy=timers.target\n' > "$U/phone-release.timer"
    systemctl --user daemon-reload && systemctl --user enable -q --now phone-release.timer && systemctl --user start phone-release.service && echo "Watching main. Its log: journalctl --user -u phone-release" ;;
  off) systemctl --user disable -q --now phone-release.timer; echo "Stopped." ;;
  line)
    [ -f "$KEY" ] || { echo "Run mac-build.sh line first; it makes the key."; exit 1; }
    [ -n "$FROM" ] || FROM="$(tailscale ip -4 2>/dev/null | head -1)"
    cd "$HERE/../.." || exit 1
    at="$(refs | tail -1)"; at="${at##* }"; [ -n "$at" ] || { echo "Nothing is released yet."; exit 1; }
    repo="$(git remote get-url origin | sed -E 's#^(git@|https://)github.com[:/]##; s#\.git$##')"
    echo "curl -fsSL https://raw.githubusercontent.com/$repo/$at/ios/tools/marble-phone.sh | bash -s -- auto '$(cat "$KEY.pub")' $FROM" ;;
  status|log|now) [ -n "$PHONE_MAC" ] || { echo "Set PHONE_MAC in $C/config."; exit 1; }; ask "$1" ;;
  *) sed -n '2,20p' "$0"; exit 2 ;;
esac

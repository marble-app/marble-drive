#!/usr/bin/env bash
# Builds, tests and photographs Marble on a Mac of your own, from a computer
# that has no Xcode. It sends this checkout as it stands, commits or not.
#   ios/tools/mac-build.sh                 build, test, screenshots, Release
#   ios/tools/mac-build.sh build test      only those steps (flow: by touch)
#   ios/tools/mac-build.sh hello           which Macs answer, and what they have
#   ios/tools/mac-build.sh line            the line to paste on a Mac, once
# Results land in ios/build-results/. Which Macs, in the order to try them, is
# MACS in ~/.config/mac-build/config, as in: MACS="me@macbook-pro me@mac-mini"
set -uo pipefail
cd "$(dirname "$0")/../.."
C="${XDG_CONFIG_HOME:-$HOME/.config}/mac-build"; KEY="$C/key"; MACS=""; FROM=""
[ ! -f "$C/config" ] || . "$C/config"
# The connection is its own: no other key is offered, and nothing is forwarded.
on() { ${MAC_BUILD_SSH:-ssh} -i "$KEY" -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o ConnectTimeout=8 \
  -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=15 -o ServerAliveCountMax=8 "$@"; }

if [ "${1:-}" = line ]; then
  mkdir -p "$C"; chmod 700 "$C"
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C "mac-build@$(hostname -s)" -f "$KEY"
  [ -n "$FROM" ] || FROM="$(tailscale ip -4 2>/dev/null | head -1)"
  [ -n "$FROM" ] || { echo "Set FROM in $C/config to this computer's address, as the Mac sees it."; exit 1; }
  at="$(git log -1 --format=%H -- ios/tools/mac-setup.sh)"
  repo="$(git remote get-url origin | sed -E 's#^(git@|https://)github.com[:/]##; s#\.git$##')"
  echo "curl -fsSL https://raw.githubusercontent.com/$repo/$at/ios/tools/mac-setup.sh | bash -s -- '$(cat "$KEY.pub")' $FROM"
  exit 0
fi
[ -f "$KEY" ] && [ -n "$MACS" ] || { echo "No Mac is set up: see the top of this file."; exit 1; }
if [ "${1:-}" = hello ]; then
  for m in $MACS; do echo "$m: $(on "$m" hello 2>&1 | tail -1)"; done; exit 0
fi
for s in "$@"; do case "$s" in build|test|flow|shots|lab|release) ;; *) echo "The steps are build, test, flow, shots, lab and release."; exit 2 ;; esac; done

mac=""
for m in $MACS; do
  if said="$(on "$m" hello 2>&1)"; then mac="$m"; echo "On $said"; break; else echo "$m: $(tail -1 <<< "$said")"; fi
done
[ -n "$mac" ] || { echo "No Mac answered."; exit 3; }
name="$(basename "$PWD" | tr -c 'A-Za-z0-9_\n-' '-')"
# lab/private holds pages of your own for the lab: ignored by git, so they go
# to your Mac and nowhere else.
{ git ls-files -z -co --exclude-standard ios; [ ! -d ios/lab/private ] || find ios/lab/private -name '*.html' -print0; } | while IFS= read -r -d '' f; do [ ! -e "$f" ] || printf '%s\0' "$f"; done \
  | tar -czf - --null -T - | on "$mac" send "$name" || { echo "The code did not reach the Mac."; exit 3; }
on "$mac" check "$name" "$@"; r=$?
[ $r -ne 4 ] || exit 4
new="ios/build-results.new"; rm -rf "$new"; mkdir -p "$new"
if on "$mac" fetch "$name" | tar -xzf - -C "$new" 2>/dev/null; then
  rm -rf ios/build-results; mv "$new" ios/build-results; echo "Results: $PWD/ios/build-results"
else rm -rf "$new"; echo "The results did not come back."; [ $r -ne 0 ] || r=3; fi
exit $r

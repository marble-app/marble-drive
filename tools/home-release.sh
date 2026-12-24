#!/usr/bin/env bash
# Build a release of marble-drive on this machine (the owner's Mac, or the PC
# under WSL2) and switch the owner's drive to it: the counterpart of
# tools/sprite/release.sh (docs/HOSTING.md, "A drive at home on the Mac or the
# PC"). The same sources a sprite runs: marble-drive at --ref (default
# origin/main), @bdhmin/marble at ../marble's version from npm, Claude Code at
# tools/sprite/claude-version, Codex at tools/sprite/codex-version.
#
#   tools/home-release.sh [--ref <commit>]     (tools/mac-release.sh is the same)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
MARBLE_DIR="${MARBLE_DIR:-$REPO/../marble}"
# As server/hub/home-paths.js.
if [[ "$(uname -s)" == Darwin ]]; then
  APP="$HOME/Library/Application Support/Marble Drive/app"
else
  APP="$HOME/.local/share/marble-drive/app"
fi
REF=origin/main
[[ "${1:-}" == --ref ]] && REF=$2
say() { printf '==> %s\n' "$*"; }
die() { printf 'home-release: %s\n' "$*" >&2; exit 1; }

git -C "$REPO" fetch -q origin
SHA="$(git -C "$REPO" rev-parse "$REF")"
MARBLE_VERSION="$(node -p "require('$MARBLE_DIR/package.json').version")"
# The CLI versions are the ones pinned at the ref being released, not the
# ones in whatever this checkout has out.
pinned() { git -C "$REPO" show "$SHA:tools/sprite/$1" 2>/dev/null | tr -d '[:space:]'; }
CLAUDE_VERSION="$(pinned claude-version)"
CODEX_VERSION="$(pinned codex-version)"
[[ -n "$CLAUDE_VERSION" && -n "$CODEX_VERSION" ]] || die "no Claude Code or Codex version pinned at $SHA"
NAME="$(date -u +%Y%m%dT%H%M%SZ)-${SHA:0:7}"
DIR="$APP/releases/$NAME/marble-drive"
mkdir -p "$DIR"
trap 'rm -rf "$APP/releases/$NAME"' EXIT

say "marble-drive $SHA, marble $MARBLE_VERSION, claude $CLAUDE_VERSION, codex $CODEX_VERSION"
git -C "$REPO" archive "$SHA" | tar -x -C "$DIR"
cd "$DIR"
npm pkg delete dependencies.@bdhmin/marble
npm install --omit=dev --no-audit --no-fund --loglevel=error "@bdhmin/marble@$MARBLE_VERSION" "@anthropic-ai/claude-code@$CLAUDE_VERSION" "@openai/codex@$CODEX_VERSION"
# npm may block install scripts; Claude Code's own installer swaps in the binary.
node node_modules/@anthropic-ai/claude-code/install.cjs >/dev/null
[[ "$(node_modules/.bin/claude --version 2>/dev/null)" == "$CLAUDE_VERSION"* ]] || die "claude $CLAUDE_VERSION did not install"
[[ "$(node_modules/.bin/codex --version 2>/dev/null)" == "codex-cli $CODEX_VERSION" ]] || die "codex $CODEX_VERSION did not install"
npx --no-install playwright install chromium >/dev/null

say "smoke test on :4498 with a throwaway drive"
scratch="$(mktemp -d)"
# Without MARBLE_HUB_ENV: a throwaway drive must never take part in the hub.
env -u MARBLE_HUB_ENV MARBLE_DRIVE_ROOT="$scratch" PORT=4498 HOST=127.0.0.1 MARBLE_DRIVE_AGENTS=0 node bin/marble-drive.js serve >"$scratch.log" 2>&1 &
pid=$!
ok=0
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:4498/health >/dev/null 2>&1 && { ok=1; break; }; sleep 1; done
kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true
[[ $ok == 1 ]] || { tail -30 "$scratch.log" >&2; rm -rf "$scratch" "$scratch.log"; die "release $NAME did not answer /health"; }
rm -rf "$scratch" "$scratch.log"
trap - EXIT

ln -sfn "$APP/releases/$NAME" "$APP/current"
echo "$NAME" >>"$APP/history"
# Never prune a release a host is still running from: a host busy with an
# agent turn is not restarted below, and it reads runtime/, templates/ and
# agent-plugin/ from its release folder for as long as it runs, so deleting
# that folder breaks its pages and its agents' skills (2026-12-04: three
# releases in a morning, none restarted, pruned the one the PC was serving).
running_releases() {
  if [[ -d /proc/self ]]; then
    # `|| true`: a process this user cannot read (or one gone mid-loop) fails
    # its readlink, and under pipefail the last one failing ended the whole
    # release here, after `current` moved but before any restart (2026-12-11).
    for cwd in /proc/[0-9]*/cwd; do readlink "$cwd" 2>/dev/null || true; done
  else
    lsof -a -d cwd -Fn 2>/dev/null | sed -n 's/^n//p'
  fi | sed -n "s|^$APP/releases/\([^/]*\).*|\1|p" | sort -u
}
keep="$( (tail -3 "$APP/history"; echo "$NAME"; running_releases) | sort -u)"
for old in $(ls -1 "$APP/releases"); do grep -qx "$old" <<<"$keep" || rm -rf "${APP:?}/releases/$old"; done
say "current: $NAME"
# Every drive gets its turn: one that does not come back is reported at the
# end rather than leaving the rest on the old release. On the Mac a drive is a
# launchd job, on the PC a systemd user service; the names are the same.
names=()
if [[ "$(uname -s)" == Darwin ]]; then
  for plist in "$HOME"/Library/LaunchAgents/com.marble.drive.home.*.plist; do
    [[ -e "$plist" ]] || continue
    name="${plist##*/com.marble.drive.home.}"; names+=("${name%.plist}")
  done
  HOME_SH=(/bin/zsh "$REPO/macos/launchd/home.sh")
else
  for unit in "$HOME"/.config/systemd/user/marble-drive-home-*.service; do
    [[ -e "$unit" ]] || continue
    name="${unit##*/marble-drive-home-}"; names+=("${name%.service}")
  done
  HOME_SH=(/bin/bash "$REPO/linux/systemd/home.sh")
fi
failed=()
for name in ${names[@]+"${names[@]}"}; do
  # A restart ends any agent turn the host is running, so wait until none is
  # (up to MARBLE_RELEASE_IDLE_WAIT seconds, default 600), as a sprite's
  # hand-off does. A host still busy then is restarted by a waiter, later.
  port=$([[ $name == bryan ]] && echo 4401 || echo 4402)
  waited=0
  while :; do
    working="$(curl -fsS --max-time 5 "http://127.0.0.1:$port/health" 2>/dev/null | sed -n 's/.*"working":\([0-9]*\).*/\1/p')"
    [[ -z "$working" || "$working" == 0 ]] && break
    (( waited >= ${MARBLE_RELEASE_IDLE_WAIT:-600} )) && break
    (( waited == 0 )) && say "$name: waiting for $working running agent turn(s) to finish before restarting"
    sleep 10; waited=$((waited + 10))
  done
  if [[ -n "$working" && "$working" != 0 ]]; then
    # Still busy (an agent running this very release counts): restart later,
    # from a waiter of its own that outlives this script and that turn
    # (tools/home-switch-when-idle.sh). A newer hand-off replaces an older one.
    switcher="marble-drive-switch-$name"
    if [[ "$(uname -s)" == Darwin ]]; then
      switch_log="$HOME/Library/Logs/marble-drive/switch-$name.log"
      mkdir -p "${switch_log%/*}"
      pkill -f "tools/home-switch-when-idle.sh $name\$" 2>/dev/null || true
      nohup /bin/bash "$REPO/tools/home-switch-when-idle.sh" "$name" >>"$switch_log" 2>&1 </dev/null &
      disown
    else
      switch_log="$HOME/.local/state/marble-drive/switch-$name.log"
      mkdir -p "${switch_log%/*}"
      systemctl --user stop "$switcher" 2>/dev/null || true
      systemctl --user reset-failed "$switcher" 2>/dev/null || true
      systemd-run --user --quiet --collect --unit="$switcher" \
        --setenv=HOME="$HOME" --setenv=PATH="$PATH" \
        --property=StandardOutput="append:$switch_log" --property=StandardError="append:$switch_log" \
        /bin/bash "$REPO/tools/home-switch-when-idle.sh" "$name" || { failed+=("$name"); continue; }
    fi
    say "$name: an agent is still working after ${waited}s; it restarts onto $NAME once none is (log: $switch_log)"
    continue
  fi
  "${HOME_SH[@]}" restart "$name" || failed+=("$name")
done
if (( ${#failed[@]} > 0 )); then
  die "current is $NAME, but these did not restart: ${failed[*]} (${HOME_SH[1]#$REPO/} status <name>)"
fi

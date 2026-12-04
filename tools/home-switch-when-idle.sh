#!/usr/bin/env bash
# Restart the owner's drive at home onto the release that is current once no
# agent is working: the home counterpart of a sprite's `release.sh hand-off`
# (tools/sprite/release.sh, "switching when idle").
#
#   tools/home-switch-when-idle.sh <name>
#
# tools/home-release.sh starts it when a host is still busy after its own wait,
# on its own so it outlives the release script and the agent turn that may have
# run it: on the PC as a systemd unit of its own (marble-drive-switch-<name>),
# on the Mac as a detached process. Before it, a busy host was simply left on
# its old release, for hours, and its folder was pruned from under it (the PC,
# 2026-12-04: three releases in a morning, none restarted; the host's pages lost
# their runtime and its agents their skills, and after a crash it could not
# start again).
#
# It restarts after two checks in a row with no turn working, CHECK_EVERY
# apart, through the same home.sh restart the release script uses. It stops
# without restarting when the host is already on the current release, and it
# gives up after GIVE_UP_AFTER (a day). An answer it cannot read counts as busy.
set -uo pipefail

name="${1:?usage: home-switch-when-idle.sh <name>}"
[[ $name =~ ^[a-z0-9-]+$ ]] || { echo "home-switch-when-idle: a drive name is lowercase letters, digits and dashes" >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
port=$([[ $name == bryan ]] && echo 4401 || echo 4402)
CHECK_EVERY="${MARBLE_SWITCH_CHECK_SECONDS:-15}"
GIVE_UP_AFTER="${MARBLE_SWITCH_GIVE_UP_SECONDS:-86400}"
if [[ "$(uname -s)" == Darwin ]]; then
  APP="$HOME/Library/Application Support/Marble Drive/app"
  HOME_SH=(/bin/zsh "$REPO/macos/launchd/home.sh")
else
  APP="$HOME/.local/share/marble-drive/app"
  HOME_SH=(/bin/bash "$REPO/linux/systemd/home.sh")
fi
say() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*"; }

# On the PC: is the keeper already running from the current release? (Its
# working directory is the release folder.) Elsewhere this is not known, and
# the restart goes ahead.
on_current() {
  [[ -d /proc/self ]] || return 1
  local pid
  pid="$(systemctl --user show -p MainPID --value "marble-drive-home-$name.service" 2>/dev/null)"
  [[ -n "$pid" && "$pid" != 0 ]] || return 1
  [[ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null)" == "$(readlink -f "$APP/current")/marble-drive" ]]
}

working() { curl -fsS --max-time 5 "http://127.0.0.1:$port/health" 2>/dev/null | sed -n 's/.*"working":\([0-9]*\).*/\1/p'; }

say "waiting to restart $name onto $(basename "$(readlink "$APP/current")") when no agent is working"
quiet=0
started=$SECONDS
while :; do
  if on_current; then
    say "$name is already on the current release; nothing to do"
    exit 0
  fi
  if [[ "$(working)" == 0 ]]; then quiet=$((quiet + 1)); else quiet=0; fi
  if (( quiet >= 2 )); then
    say "no agent working; restarting $name"
    "${HOME_SH[@]}" restart "$name"
    status=$?
    say "restart finished (status $status)"
    exit $status
  fi
  # Wall time, not the sum of the sleeps: a check that hangs counts too.
  if (( SECONDS - started >= GIVE_UP_AFTER )); then
    say "gave up after ${GIVE_UP_AFTER}s: an agent was always working; $name was not restarted"
    exit 1
  fi
  sleep "$CHECK_EVERY"
done

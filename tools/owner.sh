#!/usr/bin/env bash
# Whose machine this is, from its own settings in ~/.config/marble-drive, so no
# script names anyone's drive or sprite (server/hub/home-paths.js reads the same).
#
#   tools/owner.sh drive    the owner's drive: the one hub-<name>.env here that
#                           is not a trial's (a trial drive's name starts t-)
#   tools/owner.sh sprite   the owner's sprite: MARBLE_OWNER_SPRITE, or the one
#                           line in ~/.config/marble-drive/owner-sprite
set -uo pipefail
conf="$HOME/.config/marble-drive"
case "${1:-}" in
  drive)
    names=()
    for file in "$conf"/hub-*.env; do
      [[ -e $file ]] || continue
      name="${file##*/hub-}"; name="${name%.env}"
      [[ $name == t-* ]] || names+=("$name")
    done
    if [[ ${#names[@]} == 1 ]]; then echo "${names[0]}"; exit 0; fi
    echo "owner: say which drive: $conf has ${#names[@]} hub-<name>.env files that could be yours" >&2; exit 2 ;;
  sprite)
    sprite="${MARBLE_OWNER_SPRITE:-}"
    [[ -n $sprite || ! -r $conf/owner-sprite ]] || read -r sprite < "$conf/owner-sprite" || true
    if [[ -n $sprite ]]; then echo "$sprite"; exit 0; fi
    echo "owner: say which sprite, or put its name in $conf/owner-sprite" >&2; exit 2 ;;
  *) echo "usage: tools/owner.sh drive|sprite" >&2; exit 2 ;;
esac

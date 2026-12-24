#!/bin/bash
# Stores the six secrets the TestFlight workflow needs (see ios/README.md,
# "TestFlight") in the GitHub repository, then offers to start the first build.
# Run it once on the Mac that has the two files:
#
#   ios/tools/testflight-secrets.sh
#
# Needs the GitHub CLI signed in (brew install gh && gh auth login). Nothing
# is written to disk; each value goes to GitHub on stdin.
set -eu

REPO=${MARBLE_REPO:-marble-app/marble-drive}

command -v gh >/dev/null 2>&1 || { echo "Install the GitHub CLI first: brew install gh && gh auth login" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Sign the GitHub CLI in first: gh auth login" >&2; exit 1; }

# A path typed, pasted or dragged in from Finder: drop quotes, backslash
# escapes and the trailing space, and expand a leading ~.
clean_path() {
  local p
  p=$(printf '%s' "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e "s/^['\"]//" -e "s/['\"]\$//" -e 's/\\\(.\)/\1/g')
  case $p in "~/"*) p="$HOME/${p#\~/}" ;; esac
  printf '%s' "$p"
}

ask() {
  local answer
  printf '%s: ' "$1" >&2
  IFS= read -r answer
  printf '%s' "$answer" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'
}

ten() {
  printf '%s' "$2" | grep -Eq '^[A-Z0-9]{10}$' || { echo "$1 should be ten letters and digits, like ABCDE12345; got \"$2\"." >&2; exit 1; }
}

echo "Setting the TestFlight secrets on $REPO." >&2
TEAM=$(ask "Team ID (developer.apple.com/account, Membership details)")
ten "The Team ID" "$TEAM"
KEY_ID=$(ask "App Store Connect API Key ID")
ten "The Key ID" "$KEY_ID"
ISSUER=$(ask "Issuer ID (above the list of keys)")
printf '%s' "$ISSUER" | grep -Eq '^[0-9a-fA-F-]{36}$' || { echo "The Issuer ID looks like 57246542-96fe-1a63-e053-0824d011072a; got \"$ISSUER\"." >&2; exit 1; }
P8=$(clean_path "$(ask "The AuthKey_$KEY_ID.p8 file (drag it here)")")
[ -f "$P8" ] || { echo "No file at $P8." >&2; exit 1; }
grep -q 'BEGIN PRIVATE KEY' "$P8" || { echo "$P8 isn't an App Store Connect key (.p8)." >&2; exit 1; }
P12=$(clean_path "$(ask "The Apple Distribution .p12 you exported (drag it here)")")
[ -f "$P12" ] || { echo "No file at $P12." >&2; exit 1; }
printf 'The password you gave the .p12: ' >&2
stty -echo 2>/dev/null || true
IFS= read -r P12_PASSWORD
stty echo 2>/dev/null || true
echo >&2

put() { gh secret set "$1" --repo "$REPO" >/dev/null && echo "  $1" >&2; }
echo "Stored:" >&2
printf '%s' "$TEAM" | put APPLE_TEAM_ID
printf '%s' "$KEY_ID" | put ASC_KEY_ID
printf '%s' "$ISSUER" | put ASC_ISSUER_ID
put ASC_KEY_P8 < "$P8"
base64 < "$P12" | tr -d '\n' | put IOS_DIST_P12
printf '%s' "$P12_PASSWORD" | put IOS_DIST_P12_PASSWORD

printf 'Start the first TestFlight build from main now? [y/N] ' >&2
IFS= read -r go
case $go in
  y|Y|yes|Yes)
    gh workflow run ios-testflight.yml --repo "$REPO" --ref main
    echo "Started. Follow it at https://github.com/$REPO/actions/workflows/ios-testflight.yml" >&2 ;;
  *)
    echo "The next push to main that touches ios/ will build it." >&2 ;;
esac

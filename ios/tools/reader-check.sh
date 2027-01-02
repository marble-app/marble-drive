#!/usr/bin/env bash
# Builds Marble, runs its tests, photographs it and builds Release for a phone:
# what GitHub does (.github/workflows/ios.yml), on a Mac of your own
# (mac-build.sh). The file keeps its name because a Mac set up with
# mac-setup.sh lets the other computer run this one file and nothing else.
#   ios/tools/reader-check.sh <out dir> [build|test|flow|shots|lab|release ...]
# `flow` drives the app by touch. Needs xcodegen on the path.
set -uo pipefail
cd "$(dirname "$0")/.."
OUT="${1:?where the results go}"; shift
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
STEPS="${*:-build test shots release}"
failed=""
wants() { case " $STEPS " in *" $1 "*) return 0 ;; esac; return 1; }
errors() { grep -E 'error:' "$1" | sort -u | head -80; }

# The newest iPhone Pro and iPad Pro the installed iOS knows, made once and
# kept for this alone, so no simulator you use yourself is touched.
simulator() { # the name to give it, what the device type starts with
  xcrun simctl list -j devices runtimes | python3 -c '
import json, re, subprocess, sys
name, want = sys.argv[1:]
d = json.load(sys.stdin)
ios = [r for r in d["runtimes"] if r.get("isAvailable") and r["identifier"].split(".")[-1].startswith("iOS-")]
if not ios: sys.exit("No iOS simulator is installed.")
rt = max(ios, key=lambda r: [int(n) for n in re.findall(r"\d+", r["version"])])
for x in d["devices"].get(rt["identifier"], []):
    if x["name"] == name and x.get("isAvailable"): print(x["udid"]); sys.exit()
def rank(t): return ["Pro" in t["name"] and "Max" not in t["name"], "11-inch" in t["name"], [int(n) for n in re.findall(r"\d+", t["name"])]]
types = [t for t in rt.get("supportedDeviceTypes", []) if t["name"].startswith(want)]
if not types: sys.exit("No " + want + " simulator for " + rt["name"] + ".")
print(subprocess.check_output(["xcrun", "simctl", "create", name, max(types, key=rank)["identifier"], rt["identifier"]], text=True).strip())
' "$1" "$2"
}

xcodebuild -version | tee "$OUT/xcode.txt"
# By its real path: started through a link, it can't find its own presets.
XCODEGEN="$(python3 -c 'import os,shutil;print(os.path.realpath(shutil.which("xcodegen") or "xcodegen"))')"
"$XCODEGEN" generate --quiet || { echo "xcodegen could not make the project."; exit 1; }
# Compiling both processors for the simulator would double the work.
ARCH="$(uname -m)"

if wants build; then
  echo "== build"
  xcodebuild -project Marble.xcodeproj -scheme Marble -sdk iphonesimulator -configuration Debug \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS="$ARCH" \
    CODE_SIGNING_ALLOWED=NO -IDEBuildingContinueBuildingAfterErrors=YES build-for-testing > "$OUT/build.log" 2>&1
  if [ $? -ne 0 ]; then errors "$OUT/build.log"; echo "FAILED build"; exit 1; fi
  grep -E 'warning:' "$OUT/build.log" | grep '/Reading/' | sort -u | head -40
  echo "ok build"
fi

if wants test || wants flow || wants shots || wants lab; then
  PHONE="$(simulator 'Reader check iPhone' iPhone)" || { echo "FAILED simulator"; exit 1; }
  export MARBLE_PHONE="$PHONE"
fi

if wants test; then
  echo "== test"
  if xcodebuild -project Marble.xcodeproj -scheme Marble -derivedDataPath build -destination "id=$PHONE" ARCHS="$ARCH" \
    CODE_SIGNING_ALLOWED=NO test-without-building > "$OUT/test.log" 2>&1; then r="ok"; else r="FAILED"; failed="$failed test"; fi
  grep -E "Test Case.*(passed|failed)|error:|^reflow:" "$OUT/test.log" | tail -60
  echo "$r test"
fi

if wants flow; then
  echo "== flow"
  ONLY=(); for f in ${FLOW:-HomeFlowUITests AgentsFlowUITests ProjectsFlowUITests MonthFlowUITests ReadingFlowUITests DeckFlowUITests}; do ONLY+=(-only-testing:"MarbleUITests/$f"); done
  if xcodebuild -project Marble.xcodeproj -scheme MarbleFlow -derivedDataPath build -destination "id=$PHONE" ARCHS="$ARCH" \
    CODE_SIGNING_ALLOWED=NO "${ONLY[@]}" test > "$OUT/flow.log" 2>&1; then r="ok"; else r="FAILED"; failed="$failed flow"; fi
  grep -E "Test Case.*(passed|failed)|error:" "$OUT/flow.log" | tail -40
  echo "$r flow"
fi

if wants shots; then
  echo "== shots"
  MARBLE_PAD="$(simulator 'Reader check iPad' iPad)" || MARBLE_PAD=""
  export MARBLE_PAD
  # The reading screens, and the ones around them; SCREENS asks for others.
  export SCREENS="${SCREENS:-drive reading:library web:Library reading:book reading:chrome reading:type reading:contents reading:scroll reading:theme reading:paper reading:paper-chrome reading:paper-later reading:paper-page-later today doc:Groceries doc:Notebook ipad:reading:library ipad:reading:book ipad:drive}"
  if tools/screenshots.sh build/Build/Products/Debug-iphonesimulator/Marble.app "$OUT/shots"; then echo "ok shots"; else echo "FAILED shots"; failed="$failed shots"; fi
fi

# The translation lab: every case in lab/cases drawn whole, and any in
# lab/private, which git ignores and only a Mac of your own is sent.
if wants lab; then
  echo "== lab"
  CASES=(lab/cases); [ ! -d lab/private ] || CASES+=(lab/private)
  if tools/lab.sh build/Build/Products/Debug-iphonesimulator/Marble.app "$OUT/lab" "${CASES[@]}"; then echo "ok lab"; else echo "FAILED lab"; failed="$failed lab"; fi
fi

# What Product > Archive compiles: Release, for a phone. Signing is the
# owner's, so it is off here.
if wants release; then
  echo "== release"
  APP=build-release/Build/Products/Release-iphoneos/Marble.app
  if xcodebuild -project Marble.xcodeproj -scheme Marble -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath build-release \
    CODE_SIGNING_ALLOWED=NO build > "$OUT/release.log" 2>&1 && plutil -lint "$APP/PrivacyInfo.xcprivacy" && test -d "$APP/PlugIns/MarbleWidgets.appex" && test -f "$APP/Fixtures/Reading/Walden.mrbl"
  then echo "ok release"; else errors "$OUT/release.log"; echo "FAILED release"; failed="$failed release"; fi
fi

[ -z "$failed" ] || { echo "Failed:$failed"; exit 1; }
echo "All passed: $STEPS"

#!/usr/bin/env bash
# Builds Reader, runs its tests, photographs it and builds Release for a phone.
# The same check on GitHub (.github/workflows/ios-reader.yml) and on a Mac of
# your own (mac-build.sh).
#   ios/tools/reader-check.sh <out dir> [build|test|shots|release ...]
# Needs xcodegen on the path. SCREENS limits the screenshots.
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
  xcodebuild -project Marble.xcodeproj -scheme Reader -sdk iphonesimulator -configuration Debug \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build ARCHS="$ARCH" \
    CODE_SIGNING_ALLOWED=NO build-for-testing > "$OUT/build.log" 2>&1
  if [ $? -ne 0 ]; then errors "$OUT/build.log"; echo "FAILED build"; exit 1; fi
  grep -E 'warning:' "$OUT/build.log" | grep '/Reader/' | sort -u | head -40
  echo "ok build"
fi

if wants test || wants shots; then
  PHONE="$(simulator 'Reader check iPhone' iPhone)" || { echo "FAILED simulator"; exit 1; }
  export READER_PHONE="$PHONE"
fi

if wants test; then
  echo "== test"
  if xcodebuild -project Marble.xcodeproj -scheme Reader -derivedDataPath build -destination "id=$PHONE" ARCHS="$ARCH" \
    CODE_SIGNING_ALLOWED=NO test-without-building > "$OUT/test.log" 2>&1; then r="ok"; else r="FAILED"; failed="$failed test"; fi
  grep -E "Test Case.*(passed|failed)|error:|^reflow:" "$OUT/test.log" | tail -60
  echo "$r test"
fi

if wants shots; then
  echo "== shots"
  READER_PAD="$(simulator 'Reader check iPad' iPad)" || READER_PAD=""
  export READER_PAD
  if Reader/tools/shots.sh build/Build/Products/Debug-iphonesimulator/Reader.app "$OUT/shots"; then echo "ok shots"; else echo "FAILED shots"; failed="$failed shots"; fi
fi

# What Product > Archive compiles: Release, for a phone. Signing is the
# owner's, so it is off here.
if wants release; then
  echo "== release"
  APP=build-release/Build/Products/Release-iphoneos/Reader.app
  if xcodebuild -project Marble.xcodeproj -scheme Reader -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath build-release \
    CODE_SIGNING_ALLOWED=NO build > "$OUT/release.log" 2>&1 && plutil -lint "$APP/PrivacyInfo.xcprivacy" && test -f "$APP/Sample/Walden.mrbl"
  then echo "ok release"; else errors "$OUT/release.log"; echo "FAILED release"; failed="$failed release"; fi
fi

[ -z "$failed" ] || { echo "Failed:$failed"; exit 1; }
echo "All passed: $STEPS"

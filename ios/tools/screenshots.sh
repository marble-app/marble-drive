#!/usr/bin/env bash
# Photographs the app in the Simulator, from its demo drive, in both schemes.
#   tools/screenshots.sh <path to Marble.app> <out dir>
set -euo pipefail
APP="$1"; OUT="$2"; mkdir -p "$OUT"
BUNDLE=app.marbledrive.Marble
# MARBLE_PHONE and MARBLE_PAD name the simulators to use; otherwise the newest.
UDID=${MARBLE_PHONE:-$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    m=re.search(r"iOS-(\d+)-(\d+)",rt)
    if not m: continue
    ver=(int(m.group(1)),int(m.group(2)))
    for x in devs:
        n=x["name"]
        if not n.startswith("iPhone"): continue
        score=(ver, "Pro" in n and "Max" not in n, n)
        if best is None or score>best[0]: best=(score,x["udid"],n,rt)
print(best[1]); print(best[2],best[3],file=sys.stderr)')}
echo "device $UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b
xcrun simctl status_bar "$UDID" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100 || true
# The keyboard's first-use tip would cover the writing screen.
xcrun simctl spawn "$UDID" defaults write com.apple.Preferences DidShowContinuousPathIntroduction -bool true || true
xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true || true
xcrun simctl install "$UDID" "$APP"
# The first page a fresh Simulator opens waits on WebKit starting up; open one
# and let it settle before any picture is taken.
xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:Groceries" >/dev/null
sleep 25
SCREENS=${SCREENS:-"signin signin:passkey glance glance:lock game game:island home home:projects chats drive drive:recent today story story@1 story@3 story@6 story@8 today:sky folder:Home doc:Groceries tap:m:g0b2,m:g0s2 doc:Kyoto%20Trip doc:Reading%20Notes doc:Notebook note write doc:Garden%20Board doc:Bike%20Hire doc:Sprint%20Board doc:Launch%20Plan drag:Launch%20Plan lane:Launch%20Plan doc:Studio%20Week doc:Garden%20Log reading:library reading:book reading:chrome reading:type reading:contents reading:scroll reading:theme reading:paper reading:paper-chrome reading:paper-later doc:Rating%20Deck deck:Rating%20Deck deckdrag:Rating%20Deck deckplay:Rating%20Deck deckask:Rating%20Deck web:Groceries doc:Lamp%20Puzzle agents@grid agents@one agents@list chat:c1 chat:c2 chat:c3 projects project:Kyoto%20trip board:agents-ask-and-work.model board:agents-many.model board:agents-focus-three board-large:agents-ask-and-work.model board:drive-morning.model board-large:drive-before-talk.model"}
# What `write` types into Field Notes, through the native text view: ⏎ is a
# return, ⌫ the delete key.
WRITE=${WRITE:-"⏎Low tide again -> Saturday⏎- Bring the hand lens⏎[] Count the sea starz⌫s"}
for scheme in light dark; do
  xcrun simctl ui "$UDID" appearance "$scheme"
  for screen in $SCREENS; do
    # ipad: screens are drawn on an iPad below, for the room a desk has.
    case "$screen" in ipad:*) continue;; esac
    name=$(echo "$screen" | tr ':%' '--')
    xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
    tap=""
    wait="${WAIT:-7}"
    case "$screen" in tap:*) tap="${screen#tap:}"; screen="doc:Groceries";; esac
    if [ "$screen" = story ]; then
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen story >/dev/null
      wait=$(( ${WAIT:-7} + 5 ))
    elif [ "${screen%@*}" = story ]; then
      # A screen some way into the day's story.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen story -MarbleStoryAt "${screen#story@}" >/dev/null
      wait=$(( ${WAIT:-7} + 5 ))
    elif [ "${screen%@*}" = agents ] && [ "$screen" != agents ]; then
      # The Agents tab at one density: agents@one, agents@grid, agents@list.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen agents -agents.density "${screen#agents@}" >/dev/null
      wait=$(( ${WAIT:-7} + 4 ))
    elif [ "$screen" = note ]; then
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:Notebook" -MarbleOpenNote YES >/dev/null
      wait=$(( ${WAIT:-7} + 3 ))
    elif [ -n "$tap" ]; then
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "$screen" -MarbleTap "$tap" >/dev/null
    elif [ "${screen%%:*}" = drag ]; then
      # A bar on the native chart carried two days later, through WebKit to
      # the page's own drag code; app.log says where the page put it.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#drag:}" -MarbleDrag "${DRAG:-Book the venue|2|move}" >/dev/null
      wait=$(( ${WAIT:-7} + 4 ))
    elif [ "${screen%%:*}" = lane ]; then
      # A row of the native chart opened: its dates, its tick, its steps.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#lane:}" -MarbleOpenLane "${LANE:-Book the venue}" >/dev/null
      wait=$(( ${WAIT:-7} + 3 ))
    elif [ "${screen%%:*}" = deck ]; then
      # A page's deck dealt full screen, on its first card.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#deck:}" -MarbleDeck open >/dev/null
      wait=$(( ${WAIT:-7} + 3 ))
    elif [ "${screen%%:*}" = deckdrag ]; then
      # The first card held part of the way right: the answer it would get.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#deckdrag:}" -MarbleDeck open -MarbleDeckHold "${DECKHOLD:-right}" >/dev/null
      wait=$(( ${WAIT:-7} + 4 ))
    elif [ "${screen%%:*}" = deckask ]; then
      # The question sheet opened on the first card.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#deckask:}" -MarbleDeck open -MarbleDeckAsk open >/dev/null
      wait=$(( ${WAIT:-7} + 5 ))
    elif [ "${screen%%:*}" = deckplay ]; then
      # Answers given through the deck, one after another, to the end of the
      # first sprint; app.log says what the page made of them.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:${screen#deckplay:}" -MarbleDeck open -MarbleDeckPlay "${DECKPLAY:-right,up,left,unsure}" >/dev/null
      wait=$(( ${WAIT:-7} + 8 ))
    elif [ "${screen%%:*}" = reading ]; then
      # A book or a paper, once its pages are set; paper cuts pages first.
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "$screen" >/dev/null
      wait=$(( ${WAIT:-7} + 4 ))
    elif [ "$screen" = write ]; then
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "doc:Field%20Notes" -MarbleWrite "$WRITE" >/dev/null
      wait=$(( ${WAIT:-7} + 12 ))
    else
      xcrun simctl launch "$UDID" "$BUNDLE" -MarbleDemo YES -MarbleScreen "$screen" >/dev/null
    fi
    sleep "$wait"
    xcrun simctl io "$UDID" screenshot "$OUT/$scheme-$name.png" >/dev/null 2>&1
    echo "shot $scheme-$name"
  done
done
# DPML 2 screens marked ipad: are drawn again on an iPad, where a pattern has
# a desk's room: the sidebar, the board's columns, the detail as a dialog.
IPAD_SCREENS=$(for s in $SCREENS; do if [[ "$s" == ipad:* ]]; then echo "${s#ipad:}"; fi; done)
if [ -n "$IPAD_SCREENS" ]; then
  IPAD=${MARBLE_PAD:-$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    m=re.search(r"iOS-(\d+)-(\d+)",rt)
    if not m: continue
    ver=(int(m.group(1)),int(m.group(2)))
    for x in devs:
        n=x["name"]
        if not n.startswith("iPad"): continue
        score=(ver, "Pro" in n and "13" in n, "Pro" in n, n)
        if best is None or score>best[0]: best=(score,x["udid"],n)
print(best[1] if best else ""); print(best[2] if best else "no iPad",file=sys.stderr)')}
  if [ -n "$IPAD" ]; then
    echo "ipad $IPAD"
    xcrun simctl boot "$IPAD" 2>/dev/null || true
    xcrun simctl bootstatus "$IPAD" -b
    xcrun simctl status_bar "$IPAD" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState charged --batteryLevel 100 || true
    xcrun simctl install "$IPAD" "$APP"
    xcrun simctl launch "$IPAD" "$BUNDLE" -MarbleDemo YES -MarbleScreen "dpml:sprint" >/dev/null
    sleep 15
    for scheme in light dark; do
      xcrun simctl ui "$IPAD" appearance "$scheme"
      for screen in $IPAD_SCREENS; do
        name=$(echo "$screen" | tr ':%' '--')
        xcrun simctl terminate "$IPAD" "$BUNDLE" 2>/dev/null || true
        xcrun simctl launch "$IPAD" "$BUNDLE" -MarbleDemo YES -MarbleScreen "$screen" >/dev/null
        sleep "${WAIT:-7}"
        xcrun simctl io "$IPAD" screenshot "$OUT/$scheme-ipad-$name.png" >/dev/null 2>&1
        echo "shot $scheme-ipad-$name"
      done
    done
  fi
fi
xcrun simctl spawn "$UDID"  log show --predicate 'subsystem == "app.marbledrive.Marble"' --last 20m --style compact > "$OUT/app.log" 2>/dev/null || true

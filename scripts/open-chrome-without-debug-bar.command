#!/bin/bash
# Reopens Google Chrome with the "started debugging this browser" notice hidden (macOS).
#
# Chrome shows that bar whenever ANY extension uses chrome.debugger. An extension cannot hide it, but Chrome has a
# documented command-line switch, --silent-debugger-extension-api, that suppresses it for the browser session you
# launch with it. Trade-off: it hides the notice for EVERY extension that uses the debugger, so you lose the visible
# warning if a different extension starts debugging your tabs. Use it only with extensions you trust.
#
# To go back to normal, quit Chrome and open it the usual way (Dock / Spotlight). The switch is NOT permanent.

echo "This will quit Google Chrome and reopen it with Chrome's debugging notice hidden."
echo "Chrome will ask to restore your tabs (or press Cmd+Shift+T). Unsaved page content may be lost."
read -r -p "Continue? [y/N] " answer
case "$answer" in
  y|Y|yes|YES) ;;
  *) echo "Cancelled. Nothing was changed."; exit 0 ;;
esac

osascript -e 'tell application "Google Chrome" to quit' 2>/dev/null
# wait up to ~10s for Chrome to exit
for _ in $(seq 1 20); do
  pgrep -x "Google Chrome" >/dev/null || break
  sleep 0.5
done
if pgrep -x "Google Chrome" >/dev/null; then
  echo "Chrome is still running (a window may be asking to confirm closing). Quit it, then run this again."
  exit 1
fi

open -na "Google Chrome" --args --silent-debugger-extension-api
echo "Chrome reopened without the debugging notice. Quit and reopen Chrome normally to bring it back."

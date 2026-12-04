#!/usr/bin/env bash
# Captures the README screenshots from the browser demo (made-up data, no real folders).
# Needs the dev server running (npm run dev) and Microsoft Edge or Chrome.
#   bash scripts/screenshots.sh                 dark, into docs/media (the README's)
#   THEME=light bash scripts/screenshots.sh     light, into docs/media/light
# PORT picks another dev server port (default 1420).
set -euo pipefail
cd "$(dirname "$0")/.."

BROWSER="${BROWSER:-/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe}"
THEME="${THEME:-dark}"
PORT="${PORT:-1420}"
case "$THEME" in
  dark) OUT=docs/media ;;
  light) OUT=docs/media/light ;;
  *) echo "THEME must be dark or light" >&2; exit 1 ;;
esac
PROFILE="$(mktemp -d)"
mkdir -p "$OUT"

shot() { # name, query, width, height
  "$BROWSER" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PROFILE/$1" \
    --force-device-scale-factor=2 --window-size="$3,$4" --virtual-time-budget=9000 \
    --screenshot="$PWD/$OUT/$1.png" "http://localhost:$PORT/?$2&theme=$THEME" >/dev/null 2>&1
  echo "$OUT/$1.png"
}

shot overview "shot=overview" 1440 1180
shot folders "shot=folders&mode=browse&open=D:%5CSteamLibrary%5Csteamapps%5Ccommon" 1440 900
shot hotspots "shot=folders&mode=hotspot" 1440 900
shot types "shot=types" 1440 1000
shot age "shot=age" 1440 1000
shot growth "shot=growth" 1440 1000
shot scan "shot=dialog" 1440 900
rm -rf "$PROFILE"

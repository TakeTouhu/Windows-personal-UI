#!/bin/sh
# 最小化・復帰はウィンドウマネージャーがないと動かないので、openbox があれば起動してからテストする
if command -v openbox >/dev/null 2>&1; then
  openbox >/dev/null 2>&1 &
  sleep 1
else
  echo "注意: openbox がないため、最小化のテストは失敗します（sudo apt-get install openbox）" >&2
fi
exec npx playwright test -c playwright.electron.config.ts "$@"

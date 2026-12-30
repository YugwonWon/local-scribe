#!/bin/bash
# desktop/scripts/build-dmg-background.sh
#
# build-resources/dmg-background.html → dmg-background.png(660×470)와 dmg-background@2x.png.
# 결과물을 커밋하므로 그림을 고쳤을 때만 돌린다. electron-builder가 둘을 합쳐 선명한 화면(Retina)용까지 만든다.
# 아이콘 자리를 옮기면 electron-builder.yml의 dmg.contents도 함께 고친다. 그리는 방법은 build-icon.sh와 같다.
# 글꼴(Pretendard, SIL OFL 1.1)은 그릴 때 인터넷에서 받는다.
set -euo pipefail

cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

profile="$(mktemp -d)"
trap 'rm -rf "$profile"' EXIT

for scale in 1 2; do
  suffix=""
  [ "$scale" = 2 ] && suffix="@2x"
  out="build-resources/dmg-background$suffix.png"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$profile" \
    --force-device-scale-factor="$scale" --window-size=660,470 --virtual-time-budget=15000 \
    --screenshot="$PWD/$out" "file://$PWD/build-resources/dmg-background.html" >/dev/null 2>&1
  sips -s dpiWidth $((72 * scale)) -s dpiHeight $((72 * scale)) "$out" >/dev/null
  echo "$out $(sips -g pixelWidth -g pixelHeight "$out" | awk '/pixel/ {printf "%s ", $2}')"
done

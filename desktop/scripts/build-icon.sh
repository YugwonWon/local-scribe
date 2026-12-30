#!/bin/bash
# desktop/scripts/build-icon.sh
#
# 로고 원본에서 아이콘 파일을 만든다. 결과물을 커밋하므로 로고를 고쳤을 때만 돌린다.
#   build-resources/icon.svg → build-resources/icon.icns (앱 아이콘과 dmg 아이콘)
#   ../fe/public/favicon.svg → ../fe/public/favicon.ico, apple-touch-icon.png
#
# macOS에는 SVG를 그리는 명령이 없어 Chrome으로 그린다. --default-background-color=00000000이 모서리를 투명하게
# 남긴다. 없으면 흰 바탕으로 칠해져 Dock에서 모서리가 하얗게 보인다.
set -euo pipefail

cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PUBLIC="../fe/public"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

draw() { # draw <svg> <크기> <배경색 rrggbbaa> <png>
  echo "<!doctype html><body style='margin:0'><img src='file://$1' width='$2' height='$2' style='display:block'>" > "$work/draw.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$work/chrome" \
    --force-device-scale-factor=1 --default-background-color="$3" --window-size="$2,$2" \
    --allow-file-access-from-files --screenshot="$4" "file://$work/draw.html" >/dev/null 2>&1
}

draw "$PWD/build-resources/icon.svg" 1024 00000000 "$work/1024.png"
iconset="$work/icon.iconset"
mkdir "$iconset"
for size in 16 32 128 256 512; do
  double=$((size * 2))
  sips -z "$size" "$size" "$work/1024.png" --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$double" "$double" "$work/1024.png" --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$iconset" -o build-resources/icon.icns
echo build-resources/icon.icns

# 홈 화면 아이콘은 기기가 모서리를 깎으므로 바탕을 로고의 노랑으로 채운다.
favicon="$(cd "$PUBLIC" && pwd)/favicon.svg"
draw "$favicon" 720 FFE83DFF "$work/720.png"
sips -z 180 180 "$work/720.png" --out "$PUBLIC/apple-touch-icon.png" >/dev/null
echo "$PUBLIC/apple-touch-icon.png"

draw "$favicon" 768 00000000 "$work/768.png"
for size in 16 32 48; do sips -z "$size" "$size" "$work/768.png" --out "$work/$size.png" >/dev/null; done
node - "$PUBLIC/favicon.ico" "$work/16.png" "$work/32.png" "$work/48.png" <<'JS'
// ICO: 머리 6바이트, 그림마다 16바이트의 자리표, 이어서 PNG 그대로.
const fs = require("node:fs");
const [out, ...files] = process.argv.slice(2);
const images = files.map((f) => fs.readFileSync(f));
const head = Buffer.alloc(6 + 16 * images.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(images.length, 4);
let at = head.length;
images.forEach((png, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(png.readUInt32BE(16), o);
  head.writeUInt8(png.readUInt32BE(20), o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(png.length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += png.length;
});
fs.writeFileSync(out, Buffer.concat([head, ...images]));
JS
echo "$PUBLIC/favicon.ico"

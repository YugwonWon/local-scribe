#!/bin/bash
# desktop/scripts/build-licenses.sh
#
# 앱에 실행 파일로 싣는 프로그램들의 사용 조건 전문을 desktop/build/licenses에 모은다.
# 압축 파일로 배포하는 것도 재배포라 전문이 앱과 함께 가야 한다.
#
# 여기 없는 것은 자기 폴더에 이미 전문이 있다: Python과 패키지(python/lib/python3.12/LICENSE.txt, *.dist-info),
# API의 npm 패키지(api/node_modules), 요약 엔진(llm/LICENSES), 화자 분리 모델(models/…/NOTICE.txt).
# Electron은 electron-builder가 받은 뒤에야 파일이 있어 package.mjs가 넣는다.
#
#   bash desktop/scripts/build-licenses.sh     build-postgres.sh와 build-ffmpeg.sh 다음에 돌린다

set -euo pipefail

DESKTOP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
REPO="$(cd "$DESKTOP/.." && pwd -P)"
PG="$DESKTOP/.cache/postgres/downloads"
FF="$DESKTOP/.cache/ffmpeg/downloads"
OUT="$DESKTOP/build/licenses"

die() { echo "build-licenses: $*" >&2; exit 1; }

# 압축 파일 하나에서 최상위 폴더 바로 아래의 파일 하나를 꺼낸다. 폴더 이름에 버전이 들어 있어 목록에서 찾는다.
extract() {
  local archive="$1" name="$2" out="$3" entry
  [ -f "$archive" ] || die "원본 압축 파일이 없다: $archive"
  entry="$(tar -tf "$archive" | awk -F/ -v n="$name" 'NF == 2 && $2 == n { print; exit }')"
  [ -n "$entry" ] || die "$(basename "$archive")에 $name 이 없다"
  tar -xOf "$archive" "$entry" > "$OUT/$out"
  [ -s "$OUT/$out" ] || die "빈 파일이다: $out"
}

only() {
  [ $# -eq 1 ] && [ -f "$1" ] || die "원본 압축 파일이 정확히 하나여야 한다: $*"
  echo "$1"
}

rm -rf "$OUT"
mkdir -p "$OUT"

postgres="$(only "$PG"/postgresql-*.tar.bz2)"
pgvector="$(only "$PG"/pgvector-*.tar.gz)"
bigm="$(only "$PG"/pg_bigm-*.tar.gz)"
ffmpeg="$(only "$FF"/ffmpeg-*.tar.xz)"

cp "$REPO/LICENSE" "$OUT/LocalScribe-LICENSE.txt"
cp "$REPO/NOTICE" "$OUT/LocalScribe-NOTICE.txt"
extract "$postgres" COPYRIGHT PostgreSQL.txt
extract "$pgvector" LICENSE pgvector.txt
extract "$bigm" LICENSE pg_bigm.txt
extract "$ffmpeg" COPYING.LGPLv2.1 FFmpeg-LGPL-2.1.txt

cat > "$OUT/README.txt" <<NOTE
LocalScribe is licensed under the Apache License 2.0 (LocalScribe-LICENSE.txt).
It is based on Damwha (https://github.com/Yjason-K/Damwha, MIT, © 2026 Youngjae Kim); see LocalScribe-NOTICE.txt.

Programs included in this app
- $(basename "$postgres" .tar.bz2)   https://www.postgresql.org/ftp/source/
- $(basename "$pgvector" .tar.gz)   https://github.com/pgvector/pgvector
- $(basename "$bigm" .tar.gz)   https://github.com/pgbigm/pg_bigm
- $(basename "$ffmpeg" .tar.xz)   https://ffmpeg.org/releases/$(basename "$ffmpeg")
  A separate, unmodified executable built in the LGPL 2.1 configuration (ffmpeg/bin). You can replace it in place.
- Electron and Chromium: Electron.txt, Chromium.html

The licenses of the Python packages, the API's npm packages, the summary engine and the diarization model are in
their own folders. The speech, summary, search and speaker models are not part of this app; they are downloaded
from their own repositories the first time they are needed.
NOTE

echo "== staged $OUT ($(ls "$OUT" | wc -l | tr -d ' ')개)"

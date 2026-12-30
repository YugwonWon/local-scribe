#!/bin/bash
# desktop/scripts/build-llm.sh
#
# 저메모리 요약 엔진 turbo-fieldfare(Apache-2.0)를 빌드해 desktop/build/llm에 스테이징한다.
#
#   TurboFieldfareServer   Gemma 4 26B-A4B를 돌리는 로컬 서버 (be/worker/localscribe_worker/turbo_entry.py가 띄운다)
#   TurboFieldfareRepack   모델 받기 프로그램 (be/worker/localscribe_worker/models/turbo.py가 띄운다)
#   *.bundle               실행 파일이 **바로 옆에서** 찾는 자원(Metal 셰이더 등). 떨어지면 뜨지 않는다.
#   LICENSES/              엔진과 의존 라이브러리의 라이선스. 모델은 싣지 않는다 — 각 Mac이 받는다.
#
# 소스는 아래 커밋으로 고정한다. 원본에 더하는 것은 파일 셋과 그것을 부르는 몇 줄뿐이다.
#   llm/ExitWithParent.swift    띄운 프로그램이 끝나면 함께 끝난다
#   llm/PrefillProgress.swift   전사를 어디까지 읽었는지 기다리는 동안의 신호에 싣는다
#   llm/SecondLook.swift        모델이 길을 잃은 자리에서 다음 글자를 다시 고른다. 숫자와 날짜가 틀리는 것을 막는다
# 엔진은 macOS 26부터 돈다(Metal 4). 앱의 최소 macOS(15)보다 높으므로, 그 아래에서는 worker가 이 엔진을
# 부르지 않고 다른 요약 모델을 쓴다 (models/turbo.py의 unsupported_reason).
#
#   bash desktop/scripts/build-llm.sh           캐시가 있으면 스테이징만
#   bash desktop/scripts/build-llm.sh --fresh   소스부터 다시 받는다

set -euo pipefail

REPO=https://github.com/drumih/turbo-fieldfare.git
COMMIT=d7e8f980f8420596bef3ad7965c6dbacecce1d9d # 0.11.0

DESKTOP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
SCRIPT="$DESKTOP/scripts/build-llm.sh"
ADDED="$DESKTOP/scripts/llm/ExitWithParent.swift"
PROGRESS="$DESKTOP/scripts/llm/PrefillProgress.swift"
SECOND_LOOK="$DESKTOP/scripts/llm/SecondLook.swift"
CACHE="$DESKTOP/.cache/llm"
SRC="$CACHE/src"
STAGED="$DESKTOP/build/llm"
PRODUCTS=(TurboFieldfareServer TurboFieldfareRepack)

die() { echo "build-llm: $*" >&2; exit 1; }

case "${1:-}" in
  --fresh) rm -rf "$SRC" ;;
  "") ;;
  *) die "usage: build-llm.sh [--fresh]" ;;
esac

[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 26 ] || die "macOS 26 이상에서만 빌드된다"
command -v swift >/dev/null 2>&1 || die "swift 가 없다 — Xcode 26 이상이 필요하다"

KEY=$( { echo "$COMMIT"; shasum -a 256 "$SCRIPT" "$ADDED" "$PROGRESS" "$SECOND_LOOK" | awk '{print $1}'; } | shasum -a 256 | cut -c1-16)
OUT="$CACHE/llm-$KEY"

if [ ! -f "$OUT.complete" ]; then
  if [ ! -d "$SRC/.git" ]; then
    echo "== clone turbo-fieldfare"
    mkdir -p "$SRC"
    git -C "$SRC" init -q
    git -C "$SRC" remote add origin "$REPO"
  fi
  git -C "$SRC" cat-file -e "$COMMIT^{commit}" 2>/dev/null || git -C "$SRC" fetch -q --depth 1 origin "$COMMIT"
  git -C "$SRC" checkout -q --force "$COMMIT"

  # 원본에 더하는 것 — 파일 하나를 두 프로그램에 넣고, 각 main에서 한 번 부른다.
  server="$SRC/Sources/TurboFieldfareServer/Command"
  installer="$SRC/Sources/TurboFieldfareRepack/Command"
  cp "$ADDED" "$server/ExitWithParent.swift"
  cp "$ADDED" "$installer/ExitWithParent.swift"
  call='let parentWatch = exitWithParent() // LocalScribe가 더한 줄 (ExitWithParent.swift)'
  perl -0pi -e "s|(\nlet arguments: ServerArguments\n)|\n$call\n\$1|" "$server/main.swift"
  perl -0pi -e "s|\nexit\(await run\(CommandLine.arguments\)\)\n|\n$call\nexit(await run(CommandLine.arguments))\n|" "$installer/main.swift"
  grep -q 'parentWatch = exitWithParent' "$server/main.swift" || die "서버 main.swift를 고치지 못했다 — 원본이 바뀌었다"
  grep -q 'parentWatch = exitWithParent' "$installer/main.swift" || die "받기 main.swift를 고치지 못했다 — 원본이 바뀌었다"

  # 읽은 양을 신호에 싣는다 — 시작할 때 새로 두고, 읽을 때마다 적고, 신호를 보낼 때 붙인다.
  core="$SRC/Sources/TurboFieldfareServer/Core"
  cp "$PROGRESS" "$core/PrefillProgress.swift"
  perl -0pi -e 's|(\n +)(let result = try await runRawCompletion\()|$1PrefillProgress.begin(completionStart, total: effectivePromptIDs.count) // LocalScribe가 더한 줄$1$2|' "$core/ServerInference.swift"
  perl -0pi -e 's|case \.prefill:(\n +)break\n|case .prefill(let done, _): // LocalScribe가 고친 두 줄$1PrefillProgress.set(done: done)\n|' "$core/ServerInference.swift"
  perl -0pi -e 's|": ping\\n\\n"|": ping\\(PrefillProgress.suffix)\\n\\n"|' "$core/HTTPServer.swift"
  [ "$(grep -c 'PrefillProgress\.' "$core/ServerInference.swift")" = 2 ] || die "ServerInference.swift를 고치지 못했다 — 원본이 바뀌었다"
  grep -q 'PrefillProgress.suffix' "$core/HTTPServer.swift" || die "HTTPServer.swift를 고치지 못했다 — 원본이 바뀌었다"

  # 글자를 하나 읽힐 때마다 점수를 살핀다.
  loop="$SRC/Sources/TurboFieldfare/Runtime/Generation"
  cp "$SECOND_LOOK" "$loop/SecondLook.swift"
  look='try await SecondLook.recover(producer, tokenizer: tokenizer, history: history, position: position, scratch: scratch)'
  perl -0pi -e "s|(\n +)(uncommittedBoundaryTokenIDs\.removeAll\(keepingCapacity: true\)\n)|\$1$look // LocalScribe가 더한 줄\$1\$2|" "$loop/RawCompletion.swift"
  [ "$(grep -c 'SecondLook\.recover' "$loop/RawCompletion.swift")" = 1 ] || die "RawCompletion.swift를 고치지 못했다 — 원본이 바뀌었다"

  for product in "${PRODUCTS[@]}"; do
    echo "== swift build $product"
    swift build --package-path "$SRC" -c release --product "$product"
  done

  bin="$(swift build --package-path "$SRC" -c release --show-bin-path)"
  rm -rf "$OUT"
  mkdir -p "$OUT/LICENSES"
  for product in "${PRODUCTS[@]}"; do
    cp "$bin/$product" "$OUT/"
    strip -x "$OUT/$product" # 디버그 기호에 이 맥의 경로가 남는다
    # SwiftPM은 자원을 옆에서 못 찾았을 때 볼 빌드 폴더의 절대 경로를 실행 파일에 적는다. 다른 Mac에는 없는
    # 자리이고 이 Mac의 사용자 이름이 드러나므로, 길이를 그대로 두고 지운다.
    SRC="$SRC" perl -0pi -e 's/\Q$ENV{SRC}\E/"\/" . "x" x (length($ENV{SRC}) - 1)/ge' "$OUT/$product"
    chmod 755 "$OUT/$product"
    codesign --force --sign - "$OUT/$product"
  done
  for bundle in TurboFieldfare_TurboFieldfare swift-crypto_Crypto swift-nio_NIOPosix swift-transformers_Hub; do
    [ -d "$bin/$bundle.bundle" ] || die "$bundle.bundle 이 없다"
    ditto "$bin/$bundle.bundle" "$OUT/$bundle.bundle"
  done

  cp "$SRC/LICENSE" "$OUT/LICENSES/turbo-fieldfare.txt"
  cp "$SRC/THIRD_PARTY_NOTICES.md" "$OUT/LICENSES/turbo-fieldfare-THIRD_PARTY_NOTICES.md"
  for dep in "$SRC"/.build/checkouts/*/; do
    for file in "$dep"LICENSE* "$dep"NOTICE*; do
      [ -f "$file" ] && cp "$file" "$OUT/LICENSES/$(basename "$dep")-$(basename "$file")"
    done
  done
  cat > "$OUT/LICENSES/README.txt" <<NOTE
turbo-fieldfare $COMMIT ($REPO), Apache-2.0.
LocalScribe가 바꾼 것: 띄운 프로그램이 끝나면 함께 끝나도록 ExitWithParent.swift를 더하고
Sources/TurboFieldfareServer/Command/main.swift와 Sources/TurboFieldfareRepack/Command/main.swift에서 부른다.
전사를 어디까지 읽었는지 알리도록 PrefillProgress.swift를 더하고 Sources/TurboFieldfareServer/Core의
ServerInference.swift와 HTTPServer.swift에서 부른다.
모델이 길을 잃은 자리에서 다음 글자를 다시 고르도록 SecondLook.swift를 더하고
Sources/TurboFieldfare/Runtime/Generation/RawCompletion.swift에서 부른다.
NOTE
  touch "$OUT.complete"
fi

rm -rf "$STAGED"
mkdir -p "$(dirname "$STAGED")"
ditto "$OUT" "$STAGED"
chmod -R u+w "$STAGED" # 라이선스 몇 개가 읽기 전용이라, 받은 사람이 앱의 '인터넷에서 받음' 표시를 지울 때 걸린다
echo "== staged $STAGED ($(du -sh "$STAGED" | cut -f1))"

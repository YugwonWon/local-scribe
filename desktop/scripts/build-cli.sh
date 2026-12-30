#!/bin/bash
# desktop/scripts/build-cli.sh
#
# CLI(cli/dist/localscribe.cjs)를 빌드해 desktop/build/cli/{localscribe, localscribe.cjs}로 스테이징한다.
# electron-builder의 extraResources(from: build)가 그대로 Resources/cli/로 싣고, dev 앱은
# 이 자리를 LOCALSCRIBE_CLI_LAUNCHER로 쓴다. 캐시가 없다 — esbuild 한 번이라 빠르다.

set -euo pipefail

DESKTOP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
REPO="$(cd "$DESKTOP/.." && pwd -P)"
STAGED="$DESKTOP/build/cli"

echo "== build localscribe-cli"
(cd "$REPO" && pnpm --filter localscribe-cli run build)

[ -f "$REPO/cli/dist/localscribe.cjs" ] || { echo "build-cli: cli/dist/localscribe.cjs 가 없다" >&2; exit 1; }

rm -rf "$STAGED"
mkdir -p "$STAGED"
cp "$REPO/cli/dist/localscribe.cjs" "$STAGED/localscribe.cjs"
cp "$DESKTOP/scripts/cli-launcher.sh" "$STAGED/localscribe"
chmod 755 "$STAGED/localscribe"
chmod 644 "$STAGED/localscribe.cjs"
echo "== staged $STAGED"

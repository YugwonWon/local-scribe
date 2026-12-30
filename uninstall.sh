#!/bin/bash
# Removes LocalScribe from this Mac.
#
#   bash uninstall.sh          asks what to remove
#   bash uninstall.sh --app    removes the app only; meetings, voices and models stay
#   bash uninstall.sh --all    removes the app and everything it saved
#
# --yes skips the questions. The same file is inside the app:
#   bash /Applications/LocalScribe.app/Contents/Resources/uninstall.sh
set -euo pipefail

ID="io.github.yugwonwon.localscribe"
APP="${LOCALSCRIBE_APP:-/Applications/LocalScribe.app}"
LIBRARY="${HOME:?}/Library"
DATA="$LIBRARY/Application Support/LocalScribe"
TRACES=(
  "$LIBRARY/Preferences/$ID.plist"
  "$LIBRARY/Caches/$ID"
  "$LIBRARY/HTTPStorages/$ID"
  "$LIBRARY/Saved Application State/$ID.savedState"
)

case "${LOCALSCRIBE_LANG:-$(defaults read -g AppleLanguages 2>/dev/null | sed -n 2p)}" in
  ko* | *\"ko*) korean=1 ;;
  *) korean=0 ;;
esac
say() { if [ "$korean" = 1 ]; then printf '%b\n' "$2"; else printf '%b\n' "$1"; fi; }
ask() { if [ "$korean" = 1 ]; then printf '%s ' "$2"; else printf '%s ' "$1"; fi; read -r reply || reply=""; }
size() { du -sh "$1" 2>/dev/null | awk '{print $1}'; }
running() { pgrep -f "^$APP/Contents/" >/dev/null; }

remove() {
  { [ -e "$1" ] || [ -L "$1" ]; } || return 0
  if rm -rf "$1"; then
    say "  Removed $1" "  삭제함: $1"
  else
    say "  Could not remove $1" "  삭제하지 못함: $1"
    failed=1
  fi
}

quit_app() {
  running || return 0
  say "Quitting LocalScribe…" "LocalScribe를 종료하고 있습니다…"
  pkill -TERM -f "^$APP/Contents/MacOS/LocalScribe" || true
  local i
  for ((i = 0; i < ${LOCALSCRIBE_WAIT:-60}; i++)); do
    running || return 0
    sleep 1
  done
  say "LocalScribe is still open. Quit it with Command-Q, then run this again. Nothing was removed." \
    "LocalScribe가 아직 켜져 있습니다. ⌘Q로 종료한 뒤 다시 실행해 주세요. 아무것도 삭제하지 않았습니다."
  exit 1
}

main() {
  local what="" yes=0 failed=0 reply="" item
  for item in "$@"; do
    case "$item" in
      --app) what=app ;;
      --all) what=all ;;
      --yes | -y) yes=1 ;;
      *)
        echo "usage: bash uninstall.sh [--app | --all] [--yes]"
        [ "$item" = --help ] || [ "$item" = -h ] && exit 0
        exit 2
        ;;
    esac
  done

  if [ ! -e "$APP" ] && [ ! -e "$DATA" ]; then
    say "LocalScribe is not on this Mac." "이 Mac에 LocalScribe가 없습니다."
    exit 0
  fi

  say "LocalScribe on this Mac" "이 Mac의 LocalScribe"
  [ ! -e "$APP" ] || say "  App:   $APP ($(size "$APP"))" "  앱:     $APP ($(size "$APP"))"
  [ ! -e "$DATA" ] || say "  Data:  $DATA ($(size "$DATA"))\n         recordings, minutes, voices, backups and downloaded models" \
    "  데이터: $DATA ($(size "$DATA"))\n          녹음, 회의록, 등록한 목소리, 백업, 다운로드한 모델"
  echo

  if [ -z "$what" ]; then
    say "1) Remove the app only. The data stays on this Mac." "1) 앱만 삭제합니다. 데이터는 이 Mac에 남습니다."
    say "2) Remove the app and all of its data." "2) 앱과 데이터를 모두 삭제합니다."
    say "3) Cancel" "3) 취소"
    ask "Choose 1, 2 or 3:" "1, 2, 3 중에서 선택해 주세요:"
    case "$reply" in
      1) what=app ;;
      2) what=all ;;
      *)
        say "\nCancelled. Nothing was removed." "\n취소했습니다. 아무것도 삭제하지 않았습니다."
        exit 0
        ;;
    esac
  fi

  if [ "$what" = all ] && [ "$yes" = 0 ]; then
    say "Every recording, meeting and voice will be deleted, including the backups. This cannot be undone." \
      "녹음, 회의록, 등록한 목소리와 백업을 모두 삭제합니다. 되돌릴 수 없습니다."
    ask "Type \"delete\" to continue:" "계속하려면 \"삭제\"를 입력해 주세요:"
    if [ "$reply" != delete ] && [ "$reply" != 삭제 ]; then
      say "\nCancelled. Nothing was removed." "\n취소했습니다. 아무것도 삭제하지 않았습니다."
      exit 0
    fi
  fi

  quit_app
  # The microphone and system-audio permissions. macOS finds the app by its ID, so this comes before the app goes.
  tccutil reset All "$ID" >/dev/null 2>&1 || true
  remove "$APP"
  if [ "$what" = all ]; then
    remove "$DATA"
    defaults delete "$ID" >/dev/null 2>&1 || true
    for item in "${TRACES[@]}"; do remove "$item"; done
  fi

  if [ "$failed" = 1 ]; then
    say "\nSome items are still there. Move them to the Trash in Finder." "\n남은 항목이 있습니다. Finder에서 휴지통으로 옮겨 주세요."
    exit 1
  fi
  if [ "$what" = app ] && [ -e "$DATA" ]; then
    say "\nDone. Your meetings are still on this Mac and come back when you install LocalScribe again." \
      "\n삭제했습니다. 회의록은 이 Mac에 남아 있으며, LocalScribe를 다시 설치하면 그대로 나타납니다."
  else
    say "\nDone." "\n삭제했습니다."
  fi
}

main "$@"

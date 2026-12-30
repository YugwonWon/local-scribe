# 업데이트 전 데이터로 직접 되돌리기

[English](RESTORE.md) · 한국어

먼저 앱 메뉴의 **LocalScribe → 업데이트 전으로 되돌리기**를 사용해 주세요. 이 문서는 창이 열리지 않거나 메뉴를 선택할 수 없을 때 터미널에서 직접 되돌리는 방법입니다. 앱은 버전이 바뀔 때마다 업데이트 직전 데이터를 `snapshots/` 아래에 복사해 둡니다.

데이터 폴더는 `~/Library/Application Support/LocalScribe`이며, 아래에서는 `$D`로 적습니다.

```bash
D="$HOME/Library/Application Support/LocalScribe"
```

## 1. 앱과 관련 프로그램을 모두 종료합니다

```bash
pgrep -fl "LocalScribe.app/Contents|bin/postgres -D .*LocalScribe|localscribe_worker|mlx_lm"
```

아무것도 표시되지 않아야 합니다. 앱이 켜져 있으면 종료합니다. 데이터베이스(`bin/postgres`)만 남아 있으면 다음 명령으로 종료합니다.

```bash
"/Applications/LocalScribe.app/Contents/Resources/postgres/bin/pg_ctl" -D "$D/data/postgres" -m fast stop
```

데이터베이스를 `kill -9`로 종료하지 마세요.

## 2. 되돌릴 시점을 고릅니다

```bash
for m in "$D"/snapshots/*/manifest.json; do echo "$m"; cat "$m"; echo; done
```

`fromBuild`는 업데이트 전 버전, `toBuild`는 업데이트한 버전, `createdAt`은 복사한 시각입니다.

## 3. 현재 데이터를 옮기고 복사본을 넣습니다

```bash
SID=20260924T084933Z          # 2번에서 고른 폴더 이름
mv "$D/data" "$D/data.replaced-manual-$(date +%Y%m%d%H%M%S)"
cp -c -R "$D/snapshots/$SID/data" "$D/data"
printf '{"build":null,"snapshot":null,"restoredFrom":"manual-%s"}\n' "$(date +%Y%m%d%H%M%S)" > "$D/data/.localscribe-generation"
```

마지막 줄은 이 데이터가 되돌린 데이터라는 표시를 남깁니다. 표시가 있어야 나중에 새 버전을 다시 열 때 앱이 이전 복사본을 재사용하지 않고 새로 복사합니다.

`cp -c`로 만든 복사본은 공간을 거의 차지하지 않습니다. 옮겨 둔 `data.replaced-…` 폴더는 직접 지우기 전까지 그대로 남습니다.

`restore-journal.json`이 있으면 지웁니다. 앱에서 되돌리다가 중간에 멈춘 기록이며, 위 작업이 그 일을 대신했습니다.

```bash
rm -f "$D/restore-journal.json"
```

`restore-staging/` 폴더가 남아 있을 수도 있습니다. 그대로 두어도 앱을 사용하는 데 문제가 없으며, 공간을 확보하려면 지웁니다.

```bash
rm -rf "$D/restore-staging"
```

## 4. 이전 버전을 설치하고 엽니다

[릴리스 페이지](https://github.com/YugwonWon/local-scribe/releases)에서 `fromBuild`에 적힌 버전을 다운로드하여 설치합니다.

## `snapshots/`가 없고 `backups/`만 있을 때

`backups/*-before-*.dump`에는 데이터베이스만 있고 녹음 파일은 없습니다. 복원하면 회의 번호가 백업한 시점으로 돌아갑니다. 그 뒤에 생긴 녹음 폴더를 먼저 옮겨야 새 회의가 그 파일을 덮어쓰지 않습니다.

```bash
mkdir -p "$D/storage-after-dump"
# 백업 뒤에 생긴 회의 폴더(meetings/mtg_N)를 옮깁니다. 어느 것이 뒤에 생겼는지 모르면 모두 옮깁니다.
# 오류가 표시되면 여기서 멈추고 원인을 확인합니다.
if [ -n "$(ls -A "$D/data/storage/meetings" 2>/dev/null)" ]; then
  mv "$D/data/storage/meetings/"* "$D/storage-after-dump/"
fi
B=/Applications/LocalScribe.app/Contents/Resources/postgres/bin
SQL="$HOME/localscribe-restore-$(date +%Y%m%d%H%M%S).sql"
# SQL 파일을 먼저 만들고 성공했는지 확인합니다. 바로 psql로 넘기면 pg_restore가 도중에 실패했을 때
# 잘린 내용이 적용될 수 있습니다.
( echo "drop schema public cascade; create schema public authorization pg_database_owner; grant usage on schema public to public;";
  "$B/pg_restore" -f - "$D/backups/<파일>.dump" || { echo "pg_restore 실패" >&2; exit 1; } ) > "$SQL" && echo "SQL 준비됨: $SQL"
# pg_ctl -o는 값을 공백에서 나누므로, 공백이 없는 임시 폴더를 소켓 자리로 사용합니다.
SOCK="$(mktemp -d /tmp/localscribe-restore.XXXXXX)"
"$B/pg_ctl" -D "$D/data/postgres" -o "-c listen_addresses= -c unix_socket_directories=$SOCK" -w start
"$B/psql" -h "$SOCK" -U localscribe localscribe -X -q -1 -v ON_ERROR_STOP=1 -f "$SQL"
"$B/pg_ctl" -D "$D/data/postgres" -m fast stop
rmdir "$SOCK"
```

`SQL 준비됨`이 표시되지 않으면 멈춥니다. `psql -1 -f`는 파일 전체를 한 번에 적용하므로, 도중에 실패하면 아무것도 바뀌지 않습니다.

`DROP DATABASE`로 지우고 다시 만들지 마세요. 앱이 다른 데이터베이스로 판단하여 열지 않습니다.

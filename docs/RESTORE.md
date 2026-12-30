# Restore the data from before an update, by hand

English · [한국어](RESTORE.ko.md)

Try **LocalScribe → Restore previous version…** in the app's menu first. This page is for when no window opens or the menu item can't be selected. Each time the version changes, the app copies the data from just before the update into `snapshots/`.

The data folder is `~/Library/Application Support/LocalScribe`, written as `$D` below.

```bash
D="$HOME/Library/Application Support/LocalScribe"
```

## 1. Quit the app and everything it started

```bash
pgrep -fl "LocalScribe.app/Contents|bin/postgres -D .*LocalScribe|localscribe_worker|mlx_lm"
```

This should print nothing. If the app is open, quit it. If only the database (`bin/postgres`) is left, stop it with:

```bash
"/Applications/LocalScribe.app/Contents/Resources/postgres/bin/pg_ctl" -D "$D/data/postgres" -m fast stop
```

Don't stop the database with `kill -9`.

## 2. Choose the copy to restore

```bash
for m in "$D"/snapshots/*/manifest.json; do echo "$m"; cat "$m"; echo; done
```

`fromBuild` is the version before the update, `toBuild` the version after it, and `createdAt` the time of the copy.

## 3. Move the current data aside and put the copy in place

```bash
SID=20260924T084933Z          # the folder name from step 2
mv "$D/data" "$D/data.replaced-manual-$(date +%Y%m%d%H%M%S)"
cp -c -R "$D/snapshots/$SID/data" "$D/data"
printf '{"build":null,"snapshot":null,"restoredFrom":"manual-%s"}\n' "$(date +%Y%m%d%H%M%S)" > "$D/data/.localscribe-generation"
```

The last line marks this data as restored. With the mark, the app makes a new copy when you open the newer version again, instead of reusing the old one.

A copy made with `cp -c` takes almost no space. The `data.replaced-…` folder stays until you delete it.

If there is a `restore-journal.json`, delete it. It is left over from a restore in the app that stopped halfway, and the steps above have done that work.

```bash
rm -f "$D/restore-journal.json"
```

There may also be a `restore-staging/` folder. It does no harm. Delete it if you want the space back.

```bash
rm -rf "$D/restore-staging"
```

## 4. Install the earlier version and open it

Download the version named in `fromBuild` from the [releases page](https://github.com/YugwonWon/local-scribe/releases) and install it.

## If there is no `snapshots/`, only `backups/`

`backups/*-before-*.dump` holds the database only, not the recordings. Restoring it sets the meeting numbers back to the time of the backup, so move the recording folders made since then out of the way first. Otherwise new meetings would overwrite them.

```bash
mkdir -p "$D/storage-after-dump"
# Move the meeting folders (meetings/mtg_N) made after the backup. If you can't tell which, move them all.
# If this prints an error, stop and find out why.
if [ -n "$(ls -A "$D/data/storage/meetings" 2>/dev/null)" ]; then
  mv "$D/data/storage/meetings/"* "$D/storage-after-dump/"
fi
B=/Applications/LocalScribe.app/Contents/Resources/postgres/bin
SQL="$HOME/localscribe-restore-$(date +%Y%m%d%H%M%S).sql"
# Write the SQL to a file first and check that it worked. If it went straight to psql and pg_restore failed
# halfway, the cut-off part could be applied.
( echo "drop schema public cascade; create schema public authorization pg_database_owner; grant usage on schema public to public;";
  "$B/pg_restore" -f - "$D/backups/<file>.dump" || { echo "pg_restore failed" >&2; exit 1; } ) > "$SQL" && echo "SQL ready: $SQL"
# pg_ctl -o splits its value at spaces, so the socket goes in a temporary folder without any.
SOCK="$(mktemp -d /tmp/localscribe-restore.XXXXXX)"
"$B/pg_ctl" -D "$D/data/postgres" -o "-c listen_addresses= -c unix_socket_directories=$SOCK" -w start
"$B/psql" -h "$SOCK" -U localscribe localscribe -X -q -1 -v ON_ERROR_STOP=1 -f "$SQL"
"$B/pg_ctl" -D "$D/data/postgres" -m fast stop
rmdir "$SOCK"
```

If `SQL ready` doesn't appear, stop. `psql -1 -f` applies the whole file at once, so if it fails halfway nothing changes.

Don't drop and recreate the database. The app would take it for a different one and refuse to open it.

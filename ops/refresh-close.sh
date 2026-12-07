#!/bin/sh
# Every 15 min (cron on the VPS): copy pegwatch to a .backup file the strena server reads. The server never opens the live DB.
set -eu
SRC=/opt/pegwatch/pegwatch.db
DST=/opt/strena/data/pegwatch.backup.db
TMP="$DST.tmp"
mkdir -p /opt/strena/data
rm -f "$TMP"
sqlite3 "$SRC" ".backup '$TMP'"
[ -s "$TMP" ] && mv "$TMP" "$DST"

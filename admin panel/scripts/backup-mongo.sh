#!/usr/bin/env bash
#
# Nightly backup of the laundry service: the database, and the pictures that
# are not in it.
#
# Keeps one gzipped archive per night under ~/backups, throws away anything
# older than the retention window, mirrors public/uploads beside it, and
# writes a line to a log either way so a run that fails is visible rather
# than silent.
#
# Scheduled by PM2, not cron: `pm2 describe mongo-backup` shows the entry,
# which runs ~/run-mongo-backup.sh at 02:15 and execs this file. A PM2 cron
# job reads as "stopped" between runs, which is what a finished job looks
# like -- check the log below, not that word.
#
# A copy sitting on the same disk as the original is not a backup -- it
# survives a bad migration, not a dead server -- so the copy off the machine
# still matters. That step is deliberately left to the operator, since where
# it goes depends on which storage account the business wants it in.

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-$HOME/backups}"
LOG="${BACKUP_LOG:-$HOME/backups/backup.log}"
KEEP_DAYS="${KEEP_DAYS:-14}"
ENV_FILE="${ENV_FILE:-/var/www/laundry-admin/admin panel/.env.production}"

mkdir -p "$BACKUP_DIR"

say() { printf '%s  %s\n' "$(date -u '+%Y-%m-%d %H:%M:%SZ')" "$1" >> "$LOG"; }

# The URI lives in the app's own env file, so the backup can never drift onto a
# different database from the one being served.
if [ -r "$ENV_FILE" ]; then
  URI="$(grep -E '^MONGODB_URI=' "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '"'"'"'')"
else
  URI="${MONGODB_URI:-}"
fi

if [ -z "${URI:-}" ]; then
  say "FAILED: no MONGODB_URI (looked in $ENV_FILE)"
  exit 1
fi

STAMP="$(date -u '+%Y%m%d-%H%M%S')"
OUT="$BACKUP_DIR/laundry-$STAMP.archive.gz"

if mongodump --uri="$URI" --archive="$OUT" --gzip --quiet 2>>"$LOG"; then
  SIZE="$(du -h "$OUT" | cut -f1)"
  # A dump that writes almost nothing is a failure wearing a success exit code.
  BYTES="$(stat -c%s "$OUT")"
  if [ "$BYTES" -lt 10000 ]; then
    say "FAILED: $OUT is only $BYTES bytes, treating as a bad dump"
    exit 1
  fi
  say "ok: $OUT ($SIZE)"
else
  say "FAILED: mongodump returned non-zero"
  rm -f "$OUT"
  exit 1
fi

# Retention. -mtime +N deletes strictly older than N days.
DELETED="$(find "$BACKUP_DIR" -name 'laundry-*.archive.gz' -mtime "+$KEEP_DAYS" -print -delete | wc -l)"
[ "$DELETED" -gt 0 ] && say "pruned $DELETED archive(s) older than $KEEP_DAYS days"

say "kept: $(find "$BACKUP_DIR" -name 'laundry-*.archive.gz' | wc -l) archive(s)"

# The pictures are not in the dump.
#
# Pickup photos, the KYC scans a captain uploads -- Aadhaar and driving
# licence -- and the catalogue and banner images are written to
# public/uploads as files. The database keeps only their URLs. So restoring a
# dump on a fresh machine gives back every order with its photos missing and
# every captain with their documents missing, and nothing would say so until
# someone opened one. That folder is 226 MB as of December 2026 and is in
# neither git nor the dump.
#
# Mirrored rather than archived, because it is append-mostly: rsync copies
# only what is new, so this costs its size once rather than once a night.
#
# No --delete, on purpose. A file that disappears from the live folder -- by
# a bug, a bad deploy, or a hand slipping -- stays in the mirror. Propagating
# the deletion would defeat the reason for keeping it.
UPLOADS="${UPLOADS:-/var/www/laundry-admin/admin panel/public/uploads}"
UPLOADS_MIRROR="$BACKUP_DIR/uploads"

if [ -d "$UPLOADS" ]; then
  mkdir -p "$UPLOADS_MIRROR"
  if rsync -a "$UPLOADS/" "$UPLOADS_MIRROR/" 2>>"$LOG"; then
    say "uploads mirrored: $(find "$UPLOADS_MIRROR" -type f | wc -l) file(s), $(du -sh "$UPLOADS_MIRROR" | cut -f1)"
  else
    say "WARNING: rsync of uploads returned non-zero -- the pictures are not backed up tonight"
  fi
else
  say "WARNING: no uploads folder at $UPLOADS -- the pictures are not backed up"
fi

# HOW IT IS SCHEDULED
#
# By PM2, which is already managing the app, rather than cron -- so one place
# shows whether it ran. The crontab line this file used to suggest is not what
# is installed; the user crontab is empty.
#
#   pm2 describe mongo-backup      the entry: 15 2 * * *, ~/run-mongo-backup.sh
#   pm2 start ~/run-mongo-backup.sh --name mongo-backup --cron "15 2 * * *" --no-autorestart
#   tail ~/backups/backup.log      whether last night worked
#
# --no-autorestart matters: without it PM2 treats the script finishing as a
# crash and runs it again immediately, around the clock.
#
#
# HOW TO RESTORE
#
# The database:
#   mongorestore --uri="$MONGODB_URI" --archive=/path/laundry-YYYYMMDD-HHMMSS.archive.gz --gzip --drop
#
# The pictures -- do this too, or every order comes back without its photos
# and every captain without their documents:
#   rsync -a ~/backups/uploads/ "/var/www/laundry-admin/admin panel/public/uploads/"
#
#
# STILL MISSING: THE COPY OFF THIS MACHINE
#
# Both of the above sit on the same disk as what they protect. They survive a
# bad migration or a deletion; they do not survive this server dying. Pick a
# destination the business controls and add one line, for example:
#
#   rclone sync ~/backups remote:urbansteam-backups
#
# Until that exists, the honest description of this script is "a second copy
# on the same disk", not "a backup".

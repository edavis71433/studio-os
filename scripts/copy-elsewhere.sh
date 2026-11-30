#!/usr/bin/env bash
# ── Builder item 552: each encrypted copy also goes to a second place the studio owns ──
#   bash scripts/copy-elsewhere.sh <encrypted file> <folder in the bucket>
# The copies were kept only on GitHub's run pages for 35 days (whole-product check of Nov 29
# 2026), so on a day GitHub is the thing that failed there would be none. This puts the
# encrypted file, as it is, into a bucket the studio owns that speaks the S3 protocol
# (Cloudflare R2, Backblaze B2 or Amazon S3), under <folder>/<file name>, and reads its size
# back. It sends only an encrypted file (.enc): the bucket never holds a readable byte, and
# opening a copy still needs BACKUP_PASSPHRASE (docs/RUN-SHEET.md, "Backups").
# Settings, as repository secrets: COPY_BUCKET, COPY_ACCESS_KEY_ID, COPY_SECRET_ACCESS_KEY, and
# for R2 or B2 COPY_ENDPOINT (https://<account id>.r2.cloudflarestorage.com); COPY_REGION is
# "auto" unless set. Without the first three it says so and does nothing, so the copy on the
# run's page still stands. The bucket keeps 35 days with its own lifecycle rule.
# Uses the aws command line, which GitHub's runners carry.
set -euo pipefail
FILE="${1:?the encrypted file}"
FOLDER="${2:?the folder in the bucket}"
if [ -z "${COPY_BUCKET:-}" ] || [ -z "${COPY_ACCESS_KEY_ID:-}" ] || [ -z "${COPY_SECRET_ACCESS_KEY:-}" ]; then
  echo "::warning title=Second place::No second place is set up yet, so this copy is only on this run's page. docs/RUN-SHEET.md, \"Backups\", says how to set one up."
  exit 0
fi
case "$FILE" in
  *.enc) ;;
  *) echo "::error title=Second place::Only an encrypted copy (.enc) goes to the second place. Nothing was sent."; exit 1 ;;
esac
if [ ! -s "$FILE" ]; then echo "::error title=Second place::The copy is missing or empty. Nothing was sent."; exit 1; fi
case "$FOLDER" in
  *[!A-Za-z0-9._/-]*|/*|*..*) echo "::error title=Second place::The folder name may hold letters, digits, dots, dashes and slashes only. Nothing was sent."; exit 1 ;;
esac
export AWS_ACCESS_KEY_ID="$COPY_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$COPY_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION="${COPY_REGION:-auto}"
EP=()
if [ -n "${COPY_ENDPOINT:-}" ]; then EP=(--endpoint-url "$COPY_ENDPOINT"); fi
NAME="$(basename "$FILE")"
KEY="$FOLDER/$NAME"
aws s3 cp "$FILE" "s3://$COPY_BUCKET/$KEY" ${EP[@]+"${EP[@]}"} --only-show-errors
here="$(wc -c < "$FILE" | tr -d ' ')"
there="$(aws s3api head-object --bucket "$COPY_BUCKET" --key "$KEY" ${EP[@]+"${EP[@]}"} --query ContentLength --output text)"
if [ "$here" != "$there" ]; then
  echo "::error title=Second place::The second place holds $there bytes of $KEY, not $here. Look at the bucket before relying on this copy."
  exit 1
fi
echo "The copy is in the second place too: $KEY, $here bytes."
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- In the second place too: \`$KEY\`, $here bytes." >> "$GITHUB_STEP_SUMMARY"; fi

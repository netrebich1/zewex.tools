#!/usr/bin/env bash
# Nightly storage cleanup (only step 3 touches the DB: it empties thumbPath of the thumbnails it deletes):
# 1) the pins photo cache (storage/pins/photos/*.jpg, re-downloaded on demand by cachedPhoto) is kept under CAP_GB,
#    least recently read files go first; the .json files next to them (subject boxes, rankings) are kept;
# 2) full pin images already in the WP media library (PinRunItem.wpMediaUrl) are deleted, thumbnails stay.
# Installed on the server by deploy/deploy.sh, run daily by cron. Usage: prune-photo-cache.sh [cap_gb]
set -euo pipefail
STORAGE=/var/www/zewex_tools_usr/data/storage
DIR=$STORAGE/pins/photos
CAP_GB=${1:-5}
CAP=$((CAP_GB * 1000000000))
# Files read in the last 6 hours stay even over the cap (2026-12-22: with "last day" the cache grew to 41 GB during mass Canvas runs and filled the disk).
find "$DIR" -maxdepth 1 -name '*.jpg' -printf '%A@ %s %p\n' | sort -n | awk -v cap="$CAP" -v fresh="$(( $(date +%s) - 21600 ))" '
  { t[NR] = $1; s[NR] = $2; p[NR] = substr($0, index($0, $3)); total += $2 }
  END { for (i = 1; i <= NR && total > cap && t[i] < fresh; i++) { print p[i]; total -= s[i] } }
' | while read -r f; do rm -f -- "$f"; done
echo "photo cache: $(du -sh "$DIR" | cut -f1)"

# A file is deleted only if no item without a WP copy points to it, and it is nobody's thumbnail.
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mariadb -N zewex_tools -e "SELECT DISTINCT imagePath FROM PinRunItem WHERE wpMediaUrl <> '' AND imagePath LIKE 'pins/runs/%' AND imagePath <> thumbPath" | sort > "$TMP/wp"
mariadb -N zewex_tools -e "SELECT DISTINCT imagePath FROM PinRunItem WHERE wpMediaUrl = '' AND imagePath <> '' UNION SELECT DISTINCT thumbPath FROM PinRunItem WHERE thumbPath <> ''" | sort > "$TMP/keep"
cd "$STORAGE"
comm -23 "$TMP/wp" "$TMP/keep" | while read -r f; do [ -f "$f" ] && echo "$f"; done > "$TMP/del" || true
xargs -a "$TMP/del" -d '\n' -r rm -f --
echo "pin images on WP removed: $(wc -l < "$TMP/del"), pins/runs: $(du -sh pins/runs | cut -f1)"

# 3) Article photo thumbnails 3+ days after publication (owner's decision 2026-12-25, after a backup and a test):
#    nothing reads them once the article is out: mashup, the Google articles tool and recheck take photos by wpUrl/sourceUrl
#    and fingerprints from the DB, and the portal screens fall back to wpUrl/thumbUrl when thumbPath is empty.
#    Window 3–14 days, so a missed night is caught up; the backlog before 2026-12-25 was removed by hand.
mariadb -N zewex_tools -e "SELECT id FROM Article WHERE publishedAt IS NOT NULL AND publishedAt < NOW() - INTERVAL 3 DAY AND publishedAt > NOW() - INTERVAL 14 DAY" > "$TMP/art"
n=0
split -l 300 "$TMP/art" "$TMP/part-"
for part in "$TMP"/part-*; do
  [ -s "$part" ] || continue
  ids=$(sed "s/.*/'&'/" "$part" | paste -sd,)
  mariadb zewex_tools -e "UPDATE ArtPhoto SET thumbPath='' WHERE articleId IN ($ids) AND thumbPath<>''; UPDATE ArtPhotoCandidate SET thumbPath='' WHERE articleId IN ($ids) AND thumbPath<>''"
  while read -r id; do
    if [ -d "articles/$id" ]; then n=$((n + $(find "articles/$id" -name '*.thumb.webp' -delete -print | wc -l))); fi
  done < "$part"
done
echo "article thumbnails removed: $n, articles: $(du -sh articles | cut -f1)"

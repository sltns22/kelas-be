#!/usr/bin/env bash
# Backup database KELAS ke berkas .dump (format custom pg_dump).
# Pemakaian: deploy/backup.sh <nama-proyek> <berkas-env> [folder-tujuan]
# Contoh:    deploy/backup.sh kelas-prod .env.production /srv/kelas-backups
# Simpan salinan folder tujuan di lokasi lain (flashdisk atau cloud). Backup di server yang sama bukan backup.
set -euo pipefail

PROJECT="${1:?nama proyek compose}"
ENV_FILE="${2:?berkas env}"
OUT_DIR="${3:-./backups}"
KEEP="${KEEP:-14}"
COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f deploy/compose.server.yml)

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

mkdir -p "$OUT_DIR"
FILE="$OUT_DIR/kelas-$(date +%Y%m%d-%H%M%S).dump"

"${COMPOSE[@]}" exec -T db pg_dump -U kelas -Fc "$DB_NAME" > "$FILE.tmp"
# Pastikan berkas bisa dibaca kembali sebelum dianggap berhasil.
"${COMPOSE[@]}" exec -T db pg_restore --list < "$FILE.tmp" > /dev/null
mv "$FILE.tmp" "$FILE"
echo "Backup tersimpan: $FILE ($(wc -c < "$FILE") byte)"

# Hapus backup lama, sisakan $KEEP terbaru.
# shellcheck disable=SC2012
ls -1t "$OUT_DIR"/kelas-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f

#!/usr/bin/env bash
# Backup KELAS: database (.dump) dan gambar website (.media.tar), dengan awalan waktu yang sama.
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
STAMP="$(date +%Y%m%d-%H%M%S)"
DUMP="$OUT_DIR/kelas-$STAMP.dump"
MEDIA="$OUT_DIR/kelas-$STAMP.media.tar"

"${COMPOSE[@]}" exec -T db pg_dump -U kelas -Fc "$DB_NAME" > "$DUMP.tmp"
# Pastikan berkas bisa dibaca kembali sebelum dianggap berhasil.
"${COMPOSE[@]}" exec -T db pg_restore --list < "$DUMP.tmp" > /dev/null
mv "$DUMP.tmp" "$DUMP"

"${COMPOSE[@]}" exec -T api tar -C /data -cf - media > "$MEDIA.tmp"
tar -tf "$MEDIA.tmp" > /dev/null
mv "$MEDIA.tmp" "$MEDIA"

echo "Backup basis data : $DUMP ($(wc -c < "$DUMP") byte)"
echo "Backup gambar     : $MEDIA ($(wc -c < "$MEDIA") byte)"

# Hapus backup lama, sisakan $KEEP terbaru untuk masing-masing jenis.
# shellcheck disable=SC2012
ls -1t "$OUT_DIR"/kelas-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f
# shellcheck disable=SC2012
ls -1t "$OUT_DIR"/kelas-*.media.tar 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f

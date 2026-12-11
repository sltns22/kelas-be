#!/usr/bin/env bash
# Pulihkan KELAS dari backup. MENIMPA basis data dan gambar website yang ada.
# Pemakaian: deploy/restore.sh <nama-proyek> <berkas-env> <berkas.dump> [berkas.media.tar] [--yes]
# Bila berkas gambar tidak disebut, dicari yang berpasangan (nama sama: kelas-WAKTU.media.tar).
# Uji dulu di staging, bukan di production.
set -euo pipefail

PROJECT="${1:?nama proyek compose}"
ENV_FILE="${2:?berkas env}"
DUMP="${3:?berkas .dump}"
shift 3

MEDIA=""
CONFIRM=""
for arg in "$@"; do
  case "$arg" in
    --yes) CONFIRM="yes" ;;
    *) MEDIA="$arg" ;;
  esac
done
[ -n "$MEDIA" ] || MEDIA="${DUMP%.dump}.media.tar"

COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f deploy/compose.server.yml)

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

[ -f "$DUMP" ] || { echo "Berkas tidak ditemukan: $DUMP" >&2; exit 1; }
if [ -f "$MEDIA" ]; then
  echo "Gambar website akan dipulihkan dari: $MEDIA"
else
  echo "PERINGATAN: berkas gambar tidak ditemukan ($MEDIA). Hanya basis data yang dipulihkan." >&2
  MEDIA=""
fi

if [ "$CONFIRM" != "yes" ]; then
  echo "Ini akan MENIMPA database '$DB_NAME' (dan gambar website) pada proyek '$PROJECT'."
  read -r -p "Ketik nama proyek untuk melanjutkan: " answer
  [ "$answer" = "$PROJECT" ] || { echo "Dibatalkan."; exit 1; }
fi

"${COMPOSE[@]}" stop api web
"${COMPOSE[@]}" exec -T db pg_restore -U kelas -d "$DB_NAME" --clean --if-exists --no-owner < "$DUMP"

if [ -n "$MEDIA" ]; then
  # Kosongkan folder gambar lalu isi dari backup, supaya gambar yang dihapus tidak muncul kembali.
  "${COMPOSE[@]}" run --rm --no-deps -T --entrypoint sh api -c 'find /data/media -mindepth 1 -delete && tar -C /data -xf -' < "$MEDIA"
fi

"${COMPOSE[@]}" start api web
echo "Pemulihan selesai. Periksa /api/ready, buka website, dan masuk dengan satu akun."

#!/usr/bin/env bash
# Pulihkan database KELAS dari berkas backup. MENIMPA data yang ada di database tujuan.
# Pemakaian: deploy/restore.sh <nama-proyek> <berkas-env> <berkas.dump> [--yes]
# Uji dulu di staging, bukan di production.
set -euo pipefail

PROJECT="${1:?nama proyek compose}"
ENV_FILE="${2:?berkas env}"
DUMP="${3:?berkas .dump}"
COMPOSE=(docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f deploy/compose.server.yml)

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

[ -f "$DUMP" ] || { echo "Berkas tidak ditemukan: $DUMP" >&2; exit 1; }

if [ "${4:-}" != "--yes" ]; then
  echo "Ini akan MENIMPA database '$DB_NAME' pada proyek '$PROJECT' dengan isi $DUMP."
  read -r -p "Ketik nama proyek untuk melanjutkan: " answer
  [ "$answer" = "$PROJECT" ] || { echo "Dibatalkan."; exit 1; }
fi

"${COMPOSE[@]}" stop api
"${COMPOSE[@]}" exec -T db pg_restore -U kelas -d "$DB_NAME" --clean --if-exists --no-owner < "$DUMP"
"${COMPOSE[@]}" start api
echo "Pemulihan selesai. Periksa /api/ready dan masuk dengan satu akun."

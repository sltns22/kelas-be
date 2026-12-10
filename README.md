# kelas-backend

API KELAS (Kelola Layanan dan Akademik Sekolah). Fastify, TypeScript, PostgreSQL.

Standar kode: [`docs/STANDAR.md`](docs/STANDAR.md).

## Menjalankan (development)

```
docker compose -f deploy/compose.dev.yml up -d   # PostgreSQL
npm ci
npm run migrate
npm run dev                                      # http://127.0.0.1:3000/api/health
```

## Perintah

| Perintah | Fungsi |
|---|---|
| `npm run typecheck` / `lint` / `test` | Wajib hijau sebelum commit |
| `npm run openapi` | Tulis `openapi.json` (kontrak untuk frontend) |
| `npm run migrate` / `migrate:down` / `migrate:create <nama>` | Migrasi database |
| `npm run build` | Hasil di `dist/` |

## Environment

`APP_ENV` = `development`, `staging`, atau `production`. Salin `.env.example` ke `.env.<env>`. Berkas itu tidak masuk git.
Server: `docker compose -p kelas-<env> --env-file .env.<env> -f deploy/compose.server.yml up -d`.

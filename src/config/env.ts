import { z } from 'zod';

const schema = z.object({
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  /** Batas percobaan login per IP per menit. Jangan dinaikkan di production. */
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  /** true bila situs dilayani lewat HTTPS. Cookie sesi lalu ditandai Secure. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Folder penyimpanan gambar website. Harus ikut dibackup. Di Docker: volume. */
  MEDIA_DIR: z.string().default('./data/media'),
  /** Isi true hanya bila berada di belakang Caddy, agar IP klien dibaca dengan benar. */
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof schema>;

/** Validasi konfigurasi saat start. Gagal cepat bila ada yang salah (12-factor). */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return schema.parse(source);
}

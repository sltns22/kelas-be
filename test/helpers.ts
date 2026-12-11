import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { loadEnv } from '../src/config/env.js';
import { DEMO_PASSWORD } from '../src/dev/seed-demo.js';
import { createDb, type Db } from '../src/shared/db.js';
import { TEST_DB_URL } from './global-setup.js';

export const testEnv = loadEnv({
  APP_ENV: 'development',
  LOG_LEVEL: 'silent',
  DATABASE_URL: TEST_DB_URL,
  SESSION_SECRET: 'x'.repeat(32),
  LOGIN_RATE_LIMIT_MAX: '1000',
  MEDIA_DIR: mkdtempSync(join(tmpdir(), 'kelas-media-')),
});

export function fakeDb(overrides: Partial<Db> = {}): Db {
  return {
    query: async () => ({ rows: [] }),
    tx: async (fn) => fn(fakeDb(overrides)),
    end: async () => undefined,
    ...overrides,
  };
}

export function realDb(): Db {
  return createDb(TEST_DB_URL);
}

/** Masuk lewat API sungguhan dan kembalikan header cookie untuk permintaan berikutnya. */
export async function loginAs(app: FastifyInstance, loginId: string): Promise<{ cookie: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { loginId, password: DEMO_PASSWORD },
  });
  if (res.statusCode !== 200) throw new Error(`Login ${loginId} gagal: ${res.statusCode} ${res.body}`);
  const sid = res.cookies.find((c) => c.name === 'kelas_sid');
  if (!sid) throw new Error('Cookie sesi tidak dikirim');
  return { cookie: `kelas_sid=${sid.value}` };
}

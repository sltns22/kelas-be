import { loadEnv } from '../src/config/env.js';
import type { Db } from '../src/shared/db.js';

export const testEnv = loadEnv({
  APP_ENV: 'development',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgres://unused',
  SESSION_SECRET: 'x'.repeat(32),
});

export function fakeDb(overrides: Partial<Db> = {}): Db {
  return {
    query: async () => ({ rows: [] }),
    end: async () => undefined,
    ...overrides,
  };
}

import pg from 'pg';
import { runner } from 'node-pg-migrate';

export const TEST_DB_URL =
  process.env['TEST_DATABASE_URL'] ?? 'postgres://kelas:kelas@127.0.0.1:5432/kelas_test';

/** Membuat database uji bila belum ada, lalu menjalankan semua migrasi. */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DB_URL);
  const dbName = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(dbName)) throw new Error('Nama database uji tidak valid');

  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  await runner({
    databaseUrl: TEST_DB_URL,
    dir: 'migrations',
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => undefined,
  });
}

import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnv } from '../config/env.js';
import { createDb } from '../shared/db.js';
import { DEMO_PASSWORD, resetData, seedDemo } from './seed-demo.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Hapus hanya folder sekolah (nama UUID) di folder gambar, tidak menyentuh berkas lain. */
async function clearMedia(dir: string): Promise<void> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return;
  }
  await Promise.all(entries.filter((e) => UUID.test(e)).map((e) => rm(join(dir, e), { recursive: true, force: true })));
}

const env = loadEnv();
if (env.APP_ENV === 'production') {
  console.error('Seed demo ditolak di production.');
  process.exit(1);
}

const db = createDb(env.DATABASE_URL);
try {
  await resetData(db);
  await clearMedia(env.MEDIA_DIR);
  await seedDemo(db, { mediaDir: env.MEDIA_DIR });
  console.log('Data demo siap. Kata sandi semua akun:', DEMO_PASSWORD);
  console.log('Akun: admin, kepsek, guru1, guru2, ortu1, ortu2, ortu3, siswa1, guru-b');
  console.log('Website contoh: sekolah "sd-negeri-demo"');
} finally {
  await db.end();
}

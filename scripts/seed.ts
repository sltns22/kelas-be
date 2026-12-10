import { loadEnv } from '../src/config/env.js';
import { DEMO_PASSWORD, resetData, seedDemo } from '../src/dev/seed-demo.js';
import { createDb } from '../src/shared/db.js';

const env = loadEnv();
if (env.APP_ENV === 'production') {
  console.error('Seed demo ditolak di production.');
  process.exit(1);
}

const db = createDb(env.DATABASE_URL);
try {
  await resetData(db);
  await seedDemo(db);
  console.log('Data demo siap. Kata sandi semua akun:', DEMO_PASSWORD);
  console.log('Akun: admin, kepsek, guru1, guru2, ortu1, ortu2, ortu3, siswa1, guru-b');
} finally {
  await db.end();
}

import { writeFileSync } from 'node:fs';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

const env = loadEnv({
  ...process.env,
  DATABASE_URL: process.env['DATABASE_URL'] ?? 'postgres://unused',
  SESSION_SECRET: process.env['SESSION_SECRET'] ?? 'x'.repeat(32),
});
const app = await buildApp(env);
await app.ready();
writeFileSync('openapi.json', JSON.stringify(app.swagger(), null, 2) + '\n');
await app.close();
console.log('openapi.json ditulis');

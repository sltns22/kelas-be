import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { fakeDb, testEnv } from './helpers.js';

describe('kesehatan layanan', () => {
  it('GET /api/health -> ok', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });

  it('GET /api/ready -> ready bila database menjawab', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    const res = await app.inject({ method: 'GET', url: '/api/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ready' });
    await app.close();
  });

  it('GET /api/ready -> 503 bila database gagal, tanpa membocorkan rincian', async () => {
    const db = fakeDb({
      query: async () => {
        throw new Error('password authentication failed');
      },
    });
    const app = await buildApp(testEnv, { db });
    const res = await app.inject({ method: 'GET', url: '/api/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain('password');
    await app.close();
  });
});

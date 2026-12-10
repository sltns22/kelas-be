import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { ForbiddenError } from '../src/shared/errors.js';
import { fakeDb, testEnv } from './helpers.js';

describe('penanganan galat', () => {
  it('alamat tidak ada -> 404 dengan bentuk standar', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    const res = await app.inject({ method: 'GET', url: '/api/tidak-ada' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
    await app.close();
  });

  it('AppError -> status dan kode sesuai', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    app.get('/api/uji-izin', () => {
      throw new ForbiddenError();
    });
    const res = await app.inject({ method: 'GET', url: '/api/uji-izin' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('FORBIDDEN');
    await app.close();
  });

  it('bug tak terduga -> 500 tanpa membocorkan rincian', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    app.get('/api/uji-bug', () => {
      throw new Error('rahasia internal');
    });
    const res = await app.inject({ method: 'GET', url: '/api/uji-bug' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('rahasia internal');
    await app.close();
  });
});

describe('keamanan dasar', () => {
  it('mengirim header keamanan', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    await app.close();
  });

  it('membatasi laju permintaan -> 429 bentuk standar', async () => {
    const app = await buildApp(testEnv, { db: fakeDb() });
    let last = 200;
    for (let i = 0; i < 301; i++) {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      last = res.statusCode;
      if (last === 429) {
        expect(res.json().error.code).toBe('RATE_LIMITED');
        break;
      }
    }
    expect(last).toBe(429);
    await app.close();
  });
});

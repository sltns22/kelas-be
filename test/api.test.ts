import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { CURRENT_TERM } from '../src/config/academic.js';
import { DEMO_PASSWORD, resetData, seedDemo, type DemoIds } from '../src/dev/seed-demo.js';
import type { Db } from '../src/shared/db.js';
import { loginAs, realDb, testEnv } from './helpers.js';

let db: Db;
let app: FastifyInstance;
let ids: DemoIds;
const TODAY = '2030-01-15';
const sessions = new Map<string, { cookie: string }>();

async function call(
  loginId: string,
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  payload?: object,
) {
  let session = sessions.get(loginId);
  if (!session) {
    session = await loginAs(app, loginId);
    sessions.set(loginId, session);
  }
  return app.inject({ method, url, headers: { cookie: session.cookie }, ...(payload ? { payload } : {}) });
}

beforeAll(async () => {
  db = realDb();
  await resetData(db);
  ids = await seedDemo(db);
  app = await buildApp(testEnv, { db });
});

afterAll(async () => {
  await app.close();
  await db.end();
});

describe('login dan sesi', () => {
  it('login benar mengirim cookie HttpOnly dan data pengguna', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId: 'GURU1', password: DEMO_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().roles).toEqual(['homeroom_teacher']);
    const cookie = res.cookies.find((c) => c.name === 'kelas_sid');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');
  });

  it('kata sandi salah dan pengguna tidak ada dijawab sama persis', async () => {
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId: 'guru1', password: 'salah' } });
    const none = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId: 'tidak-ada', password: 'salah' } });
    expect(wrong.statusCode).toBe(401);
    expect(none.statusCode).toBe(401);
    expect(wrong.json().error.message).toBe(none.json().error.message);
  });

  it('tanpa cookie ditolak, dan logout mencabut sesi', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/classes' })).statusCode).toBe(401);

    const { cookie } = await loginAs(app, 'guru1');
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(401);
  });

  it('menolak permintaan ubah-data dari asal lain', async () => {
    const { cookie } = await loginAs(app, 'admin');
    const res = await app.inject({
      method: 'POST',
      url: '/api/classes',
      headers: { cookie, origin: 'https://situs-jahat.example', host: 'kelas.local' },
      payload: { name: 'Kelas X', gradeLevel: 1 },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('isolasi antar sekolah', () => {
  it('guru sekolah lain hanya melihat kelasnya sendiri', async () => {
    const res = await call('guru-b', 'GET', '/api/classes');
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { id: string }) => c.id)).toEqual([ids.classB]);
  });

  it('guru sekolah lain tidak bisa membaca kelas, siswa, atau absensi sekolah A', async () => {
    expect((await call('guru-b', 'GET', `/api/classes/${ids.class4A}/students`)).statusCode).toBe(404);
    const studentId = ids.students4A[0] ?? '';
    expect((await call('guru-b', 'GET', `/api/students/${studentId}`)).statusCode).toBe(404);
    expect((await call('guru-b', 'GET', `/api/attendance?classId=${ids.class4A}&date=${TODAY}`)).statusCode).toBe(404);
  });
});

describe('peran dan izin', () => {
  it('wali tidak boleh membuka daftar kelas', async () => {
    expect((await call('ortu1', 'GET', '/api/classes')).statusCode).toBe(403);
  });

  it('wali hanya melihat anaknya sendiri', async () => {
    const mine = await call('ortu1', 'GET', '/api/me/students');
    expect(mine.json()).toHaveLength(2);
    const otherChild = ids.students4A[2] ?? '';
    expect((await call('ortu1', 'GET', `/api/students/${otherChild}/attendance`)).statusCode).toBe(404);
    const ownChild = ids.students4A[0] ?? '';
    expect((await call('ortu1', 'GET', `/api/students/${ownChild}/attendance`)).statusCode).toBe(200);
  });

  it('siswa tidak boleh menyimpan absensi', async () => {
    const res = await call('siswa1', 'PUT', '/api/attendance', {
      classId: ids.class4A,
      date: TODAY,
      records: [{ studentId: ids.students4A[0], status: 'hadir' }],
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('absensi', () => {
  it('wali kelas menyimpan dan membaca absensi', async () => {
    const [a, b, c] = ids.students4A;
    const save = await call('guru1', 'PUT', '/api/attendance', {
      classId: ids.class4A,
      date: TODAY,
      records: [
        { studentId: a, status: 'hadir' },
        { studentId: b, status: 'sakit', note: 'demam' },
        { studentId: c, status: 'alpa' },
      ],
    });
    expect(save.statusCode).toBe(200);

    const read = await call('guru1', 'GET', `/api/attendance?classId=${ids.class4A}&date=${TODAY}`);
    const lines = read.json() as { studentId: string; status: string | null; note: string | null }[];
    expect(lines).toHaveLength(8);
    expect(lines.find((l) => l.studentId === b)).toMatchObject({ status: 'sakit', note: 'demam' });
    expect(lines.filter((l) => l.status === null)).toHaveLength(5);
  });

  it('menyimpan ulang memperbarui, bukan menggandakan', async () => {
    const a = ids.students4A[0];
    await call('guru1', 'PUT', '/api/attendance', { classId: ids.class4A, date: TODAY, records: [{ studentId: a, status: 'izin' }] });
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM attendance_records WHERE student_id = $1 AND date = $2', [a, TODAY]);
    expect(rows[0]?.n).toBe(1);
  });

  it('guru tidak boleh menyimpan absensi kelas yang bukan miliknya', async () => {
    const res = await call('guru1', 'PUT', '/api/attendance', {
      classId: ids.class5A,
      date: TODAY,
      records: [{ studentId: ids.students5A[0], status: 'hadir' }],
    });
    expect(res.statusCode).toBe(403);
  });

  it('menolak siswa yang bukan anggota kelas', async () => {
    const res = await call('guru1', 'PUT', '/api/attendance', {
      classId: ids.class4A,
      date: TODAY,
      records: [{ studentId: ids.students5A[0], status: 'hadir' }],
    });
    expect(res.statusCode).toBe(400);
  });

  it('menolak status dan tanggal yang tidak valid', async () => {
    const res = await call('guru1', 'PUT', '/api/attendance', {
      classId: ids.class4A,
      date: 'kemarin',
      records: [{ studentId: ids.students4A[0], status: 'bolos' }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('nilai', () => {
  it('guru mengisi nilai dan nilai akhir terhitung; nilai kosong bukan nol', async () => {
    const studentId = ids.students4A[3] ?? '';
    const q = `classId=${ids.class4A}&subjectId=${ids.subjects.indonesia}&term=${encodeURIComponent(CURRENT_TERM)}`;

    const save = await call('guru1', 'PUT', '/api/grades', {
      classId: ids.class4A,
      subjectId: ids.subjects.indonesia,
      term: CURRENT_TERM,
      entries: [
        { studentId, component: 'harian', score: 80 },
        { studentId, component: 'uts', score: 70 },
      ],
    });
    expect(save.statusCode).toBe(200);

    const partial = (await call('guru1', 'GET', `/api/grades?${q}`)).json() as { studentId: string; finalScore: number | null }[];
    expect(partial.find((r) => r.studentId === studentId)?.finalScore).toBeNull();

    await call('guru1', 'PUT', '/api/grades', {
      classId: ids.class4A,
      subjectId: ids.subjects.indonesia,
      term: CURRENT_TERM,
      entries: [{ studentId, component: 'uas', score: 90 }],
    });
    const full = (await call('guru1', 'GET', `/api/grades?${q}`)).json() as { studentId: string; finalScore: number | null }[];
    expect(full.find((r) => r.studentId === studentId)?.finalScore).toBe(80);

    await call('guru1', 'PUT', '/api/grades', {
      classId: ids.class4A,
      subjectId: ids.subjects.indonesia,
      term: CURRENT_TERM,
      entries: [{ studentId, component: 'uas', score: null }],
    });
    const cleared = (await call('guru1', 'GET', `/api/grades?${q}`)).json() as { studentId: string; finalScore: number | null }[];
    expect(cleared.find((r) => r.studentId === studentId)?.finalScore).toBeNull();
  });

  it('guru tidak boleh mengisi mata pelajaran yang bukan penugasannya', async () => {
    const res = await call('guru1', 'PUT', '/api/grades', {
      classId: ids.class4A,
      subjectId: ids.subjects.ipas,
      term: CURRENT_TERM,
      entries: [{ studentId: ids.students4A[0], component: 'harian', score: 90 }],
    });
    expect(res.statusCode).toBe(403);
  });

  it('menolak nilai di luar 0-100', async () => {
    const res = await call('guru1', 'PUT', '/api/grades', {
      classId: ids.class4A,
      subjectId: ids.subjects.matematika,
      term: CURRENT_TERM,
      entries: [{ studentId: ids.students4A[0], component: 'harian', score: 101 }],
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('rapor', () => {
  const term = encodeURIComponent(CURRENT_TERM);

  it('wali tidak melihat rapor yang belum terbit; staf melihat drafnya', async () => {
    const child = ids.students4A[0] ?? '';
    expect((await call('ortu1', 'GET', `/api/students/${child}/report?term=${term}`)).statusCode).toBe(404);
    const draft = await call('guru1', 'GET', `/api/students/${child}/report?term=${term}`);
    expect(draft.statusCode).toBe(200);
    expect(draft.json().status).toBe('draft');
  });

  it('wali kelas lain tidak boleh menerbitkan rapor kelas ini', async () => {
    const res = await call('guru2', 'POST', `/api/classes/${ids.class4A}/reports/publish`, { term: CURRENT_TERM });
    expect(res.statusCode).toBe(403);
  });

  it('setelah diterbitkan wali melihat rapor sesuai template sekolah', async () => {
    const child = ids.students4A[0] ?? '';
    const note = await call('guru1', 'PUT', `/api/students/${child}/report-note`, { term: CURRENT_TERM, note: 'Rajin dan aktif.' });
    expect(note.statusCode).toBe(200);

    const publish = await call('guru1', 'POST', `/api/classes/${ids.class4A}/reports/publish`, { term: CURRENT_TERM });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().published).toBe(8);

    const res = await call('ortu1', 'GET', `/api/students/${child}/report?term=${term}`);
    expect(res.statusCode).toBe(200);
    const report = res.json();
    expect(report.status).toBe('published');
    expect(report.template.id).toBe('A');
    expect(report.homeroomNote).toBe('Rajin dan aktif.');
    const math = report.subjects.find((s: { subjectName: string }) => s.subjectName === 'Matematika');
    expect(math.finalScore).toBe(87.7);
    expect(math.description).toContain('Matematika');
  });
});

describe('pengumuman', () => {
  it('wali hanya melihat pengumuman umum dan untuk kelas anaknya', async () => {
    const ortu1 = (await call('ortu1', 'GET', '/api/announcements')).json() as { title: string }[];
    expect(ortu1.map((a) => a.title).sort()).toEqual(['Bawa alat gambar', 'Selamat datang di KELAS']);

    const ortu3 = (await call('ortu3', 'GET', '/api/announcements')).json() as { title: string }[];
    expect(ortu3.map((a) => a.title)).toEqual(['Selamat datang di KELAS']);
  });

  it('wali tidak boleh membuat pengumuman; kepala sekolah boleh', async () => {
    const body = { title: 'Libur', body: 'Besok libur.' };
    expect((await call('ortu1', 'POST', '/api/announcements', body)).statusCode).toBe(403);
    expect((await call('kepsek', 'POST', '/api/announcements', body)).statusCode).toBe(201);
  });
});

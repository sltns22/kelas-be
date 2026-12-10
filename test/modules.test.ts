import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { addDays, todayInSchool } from '../src/config/academic.js';
import { resetData, seedDemo, type DemoIds } from '../src/dev/seed-demo.js';
import type { Db } from '../src/shared/db.js';
import { loginAs, realDb, testEnv } from './helpers.js';

let db: Db;
let app: FastifyInstance;
let ids: DemoIds;
const sessions = new Map<string, { cookie: string }>();
const today = todayInSchool();

async function call(loginId: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) {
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

describe('izin', () => {
  it('wali tidak bisa mengajukan izin untuk anak orang lain', async () => {
    const res = await call('ortu1', 'POST', '/api/leave-requests', {
      studentId: ids.students4A[2], dateFrom: today, dateTo: today, type: 'sakit', reason: 'Demam tinggi',
    });
    expect(res.statusCode).toBe(404);
  });

  it('menolak rentang terlalu panjang dan tanggal terbalik', async () => {
    const long = await call('ortu2', 'POST', '/api/leave-requests', {
      studentId: ids.students4A[2], dateFrom: today, dateTo: addDays(today, 20), type: 'izin', reason: 'Pulang kampung',
    });
    expect(long.statusCode).toBe(400);
    expect(long.json().error.code).toBe('RANGE_TOO_LONG');
    const reversed = await call('ortu2', 'POST', '/api/leave-requests', {
      studentId: ids.students4A[2], dateFrom: addDays(today, 2), dateTo: today, type: 'izin', reason: 'Pulang kampung',
    });
    expect(reversed.statusCode).toBe(400);
  });

  it('wali kelas lain tidak bisa memutuskan; wali kelas yang bersangkutan menyetujui dan absensi tercatat', async () => {
    expect((await call('guru2', 'POST', `/api/leave-requests/${ids.leaveId}/decision`, { decision: 'approved' })).statusCode).toBe(403);

    const pending = await call('guru1', 'GET', '/api/leave-requests?status=pending');
    expect((pending.json() as { id: string }[]).map((l) => l.id)).toContain(ids.leaveId);
    // Wali kelas 5A tidak melihat izin kelas 4A.
    const other = await call('guru2', 'GET', '/api/leave-requests');
    expect((other.json() as { id: string }[]).map((l) => l.id)).not.toContain(ids.leaveId);

    const ok = await call('guru1', 'POST', `/api/leave-requests/${ids.leaveId}/decision`, { decision: 'approved', note: 'Disetujui' });
    expect(ok.statusCode).toBe(200);

    const from = addDays(today, 1);
    const to = addDays(today, 2);
    const workdays = [from, to].filter((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 0).length;
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM attendance_records WHERE student_id = $1 AND date BETWEEN $2 AND $3 AND status = 'izin'`,
      [ids.students4A[2], from, to],
    );
    expect(rows[0]?.n).toBe(workdays);

    const again = await call('guru1', 'POST', `/api/leave-requests/${ids.leaveId}/decision`, { decision: 'rejected' });
    expect(again.statusCode).toBe(409);

    const mine = (await call('ortu2', 'GET', '/api/leave-requests')).json() as { id: string; status: string }[];
    expect(mine.find((l) => l.id === ids.leaveId)?.status).toBe('approved');
  });
});

describe('tugas dan PR', () => {
  it('guru hanya membuat tugas untuk mata pelajaran yang diampunya', async () => {
    const mine = await call('guru1', 'POST', '/api/assignments', {
      classId: ids.class4A, subjectId: ids.subjects.matematika, title: 'Latihan perkalian', dueDate: addDays(today, 5),
    });
    expect(mine.statusCode).toBe(201);
    const notMine = await call('guru1', 'POST', '/api/assignments', {
      classId: ids.class4A, subjectId: ids.subjects.ipas, title: 'Tidak boleh', dueDate: addDays(today, 5),
    });
    expect(notMine.statusCode).toBe(403);
  });

  it('wali mengumpulkan untuk anaknya, tidak untuk anak lain', async () => {
    const [s1, s2, s3] = ids.students4A;
    const other = await call('ortu1', 'PUT', `/api/assignments/${ids.mathTask}/submission`, { studentId: s3, content: 'Curang' });
    expect(other.statusCode).toBe(404);
    // s1 sudah dinilai di data demo, jadi tidak bisa diubah.
    const graded = await call('ortu1', 'PUT', `/api/assignments/${ids.mathTask}/submission`, { studentId: s1, content: 'Ubah' });
    expect(graded.statusCode).toBe(409);
    // s2 belum dinilai, boleh diperbarui.
    const ok = await call('ortu1', 'PUT', `/api/assignments/${ids.mathTask}/submission`, { studentId: s2, content: 'Sudah paham sekarang.' });
    expect(ok.statusCode).toBe(200);
  });

  it('guru menilai dan wali melihat nilai serta umpan balik; wali lain tidak', async () => {
    const s2 = ids.students4A[1];
    const grade = await call('guru1', 'PUT', `/api/assignments/${ids.mathTask}/grade`, { studentId: s2, score: 85, feedback: 'Sudah baik' });
    expect(grade.statusCode).toBe(200);

    const view = (await call('ortu1', 'GET', `/api/students/${s2}/assignments`)).json() as { id: string; score: number | null; feedback: string | null }[];
    expect(view.find((a) => a.id === ids.mathTask)).toMatchObject({ score: 85, feedback: 'Sudah baik' });

    expect((await call('ortu3', 'GET', `/api/students/${s2}/assignments`)).statusCode).toBe(404);

    const list = (await call('guru1', 'GET', `/api/assignments/${ids.mathTask}/submissions`)).json() as unknown[];
    expect(list).toHaveLength(8);
  });

  it('detail tugas memuat judul dan mata pelajaran, dan tertutup untuk guru sekolah lain', async () => {
    const res = await call('guru1', 'GET', `/api/assignments/${ids.mathTask}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ title: 'PR Pecahan halaman 24', subjectName: 'Matematika', className: 'Kelas 4A', studentCount: 8 });
    expect((await call('guru-b', 'GET', `/api/assignments/${ids.mathTask}`)).statusCode).toBe(404);
    expect((await call('ortu1', 'GET', `/api/assignments/${ids.mathTask}`)).statusCode).toBe(403);
  });

  it('guru kelas lain tidak bisa melihat tugas kelas ini', async () => {
    expect((await call('guru-b', 'GET', `/api/assignments?classId=${ids.class4A}`)).statusCode).toBe(404);
    expect((await call('guru-b', 'GET', `/api/assignments/${ids.mathTask}/submissions`)).statusCode).toBe(404);
  });
});

describe('jadwal', () => {
  it('wali melihat jadwal kelas anaknya saja', async () => {
    const ok = await call('ortu1', 'GET', `/api/schedule?classId=${ids.class4A}`);
    expect(ok.statusCode).toBe(200);
    expect((ok.json() as unknown[]).length).toBeGreaterThan(0);
    expect((await call('ortu3', 'GET', `/api/schedule?classId=${ids.class4A}`)).statusCode).toBe(404);
  });

  it('admin menambah jam; jam bertabrakan ditolak; guru tidak boleh mengubah', async () => {
    const clash = await call('admin', 'POST', '/api/schedule', {
      classId: ids.class4A, subjectId: ids.subjects.ipas, dayOfWeek: 1, startTime: '08:00', endTime: '08:45',
    });
    expect(clash.statusCode).toBe(409);
    const ok = await call('admin', 'POST', '/api/schedule', {
      classId: ids.class4A, subjectId: ids.subjects.ppkn, dayOfWeek: 6, startTime: '07:30', endTime: '09:00',
    });
    expect(ok.statusCode).toBe(201);
    const badTime = await call('admin', 'POST', '/api/schedule', {
      classId: ids.class4A, subjectId: ids.subjects.ppkn, dayOfWeek: 6, startTime: '10:00', endTime: '09:00',
    });
    expect(badTime.statusCode).toBe(400);
    expect((await call('guru1', 'POST', '/api/schedule', {
      classId: ids.class4A, subjectId: ids.subjects.ppkn, dayOfWeek: 6, startTime: '11:00', endTime: '12:00',
    })).statusCode).toBe(403);
    const id = (ok.json() as { id: string }).id;
    expect((await call('admin', 'DELETE', `/api/schedule/${id}`)).statusCode).toBe(204);
  });
});

describe('kelola akun', () => {
  it('hanya admin yang boleh', async () => {
    expect((await call('guru1', 'GET', '/api/admin/users')).statusCode).toBe(403);
    expect((await call('kepsek', 'GET', '/api/admin/users')).statusCode).toBe(403);
    expect((await call('admin', 'GET', '/api/admin/users')).statusCode).toBe(200);
  });

  it('akun baru wajib ganti kata sandi sebelum memakai fitur lain', async () => {
    const weak = await call('admin', 'POST', '/api/admin/users', { loginId: 'guru3', fullName: 'Guru Baru', password: 'pendek', role: 'teacher' });
    expect(weak.statusCode).toBe(400);

    const created = await call('admin', 'POST', '/api/admin/users', { loginId: 'guru3', fullName: 'Guru Baru', password: 'sementara-123', role: 'teacher' });
    expect(created.statusCode).toBe(201);
    const dup = await call('admin', 'POST', '/api/admin/users', { loginId: 'GURU3', fullName: 'Dobel', password: 'sementara-123', role: 'teacher' });
    expect(dup.statusCode).toBe(409);

    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId: 'guru3', password: 'sementara-123' } });
    expect(login.statusCode).toBe(200);
    expect(login.json().mustChangePassword).toBe(true);
    const cookie = `kelas_sid=${login.cookies.find((c) => c.name === 'kelas_sid')?.value ?? ''}`;

    const blocked = await app.inject({ method: 'GET', url: '/api/classes', headers: { cookie } });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(200);

    const wrong = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: { cookie }, payload: { currentPassword: 'salah-banget', newPassword: 'rahasia-baru-99' } });
    expect(wrong.statusCode).toBe(400);
    const same = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: { cookie }, payload: { currentPassword: 'sementara-123', newPassword: 'sementara-123' } });
    expect(same.statusCode).toBe(400);
    const changed = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: { cookie }, payload: { currentPassword: 'sementara-123', newPassword: 'rahasia-baru-99' } });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().mustChangePassword).toBe(false);

    expect((await app.inject({ method: 'GET', url: '/api/classes', headers: { cookie } })).statusCode).toBe(200);
  });

  it('reset kata sandi mencabut sesi lama dan mewajibkan ganti lagi', async () => {
    const users = (await call('admin', 'GET', '/api/admin/users')).json() as { id: string; loginId: string }[];
    const guru3 = users.find((u) => u.loginId === 'guru3');
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId: 'guru3', password: 'rahasia-baru-99' } });
    const cookie = `kelas_sid=${login.cookies.find((c) => c.name === 'kelas_sid')?.value ?? ''}`;
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(200);

    const reset = await call('admin', 'POST', `/api/admin/users/${guru3?.id}/reset-password`, { password: 'sementara-baru-1' });
    expect(reset.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).statusCode).toBe(401);
  });

  it('akun nonaktif tidak bisa masuk; admin tidak bisa menonaktifkan diri atau mencabut admin terakhir', async () => {
    const users = (await call('admin', 'GET', '/api/admin/users')).json() as { id: string; loginId: string }[];
    const admin = users.find((u) => u.loginId === 'admin');
    const guru3 = users.find((u) => u.loginId === 'guru3');

    expect((await call('admin', 'PATCH', `/api/admin/users/${admin?.id}`, { isActive: false })).statusCode).toBe(400);
    expect((await call('admin', 'DELETE', `/api/admin/users/${admin?.id}/roles/school_admin`)).statusCode).toBe(400);

    expect((await call('admin', 'PATCH', `/api/admin/users/${guru3?.id}`, { isActive: false })).statusCode).toBe(200);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId: 'guru3', password: 'sementara-baru-1' } });
    expect(login.statusCode).toBe(401);
  });

  it('pengguna sekolah lain tidak bisa dikelola admin sekolah ini', async () => {
    const { rows } = await db.query<{ id: string }>("SELECT id FROM users WHERE login_id = 'guru-b'");
    const res = await call('admin', 'POST', `/api/admin/users/${rows[0]?.id}/reset-password`, { password: 'sementara-baru-1' });
    expect(res.statusCode).toBe(404);
  });

  it('menghubungkan wali dan menugaskan guru mengajar', async () => {
    const users = (await call('admin', 'GET', '/api/admin/users')).json() as { id: string; loginId: string }[];
    const ortu2 = users.find((u) => u.loginId === 'ortu2');
    const guru1 = users.find((u) => u.loginId === 'guru1');
    const student = ids.students5A[1];

    expect((await call('admin', 'POST', `/api/admin/students/${student}/guardians`, { userId: guru1?.id })).statusCode).toBe(400);
    expect((await call('admin', 'POST', `/api/admin/students/${student}/guardians`, { userId: ortu2?.id, relation: 'ayah' })).statusCode).toBe(200);
    const links = (await call('admin', 'GET', `/api/admin/students/${student}/guardians`)).json() as { loginId: string }[];
    expect(links.map((l) => l.loginId)).toEqual(['ortu2']);
    const kids = (await call('ortu2', 'GET', '/api/me/students')).json() as { id: string }[];
    expect(kids.map((k) => k.id)).toContain(student);

    const ok = await call('admin', 'PUT', '/api/admin/teaching-assignments', { classId: ids.class5A, subjectId: ids.subjects.ipas, teacherUserId: guru1?.id });
    expect(ok.statusCode).toBe(200);
    const notTeacher = await call('admin', 'PUT', '/api/admin/teaching-assignments', { classId: ids.class5A, subjectId: ids.subjects.ppkn, teacherUserId: ortu2?.id });
    expect(notTeacher.statusCode).toBe(400);
  });
});

describe('impor siswa', () => {
  const csv = [
    'nis,nama,kelas',
    '9001,Putri Anjani,Kelas 4A',
    '9002,"Rizky, Maulana",Kelas 5A',
    '9003,Salah Kelas,Kelas 9Z',
    '9001,Nis Dobel,Kelas 4A',
    '4001,Sudah Ada,Kelas 4A',
  ].join('\n');

  it('pratinjau melaporkan baris bermasalah dan tidak menyimpan apa pun', async () => {
    const res = await call('admin', 'POST', '/api/admin/students/import', { csv, apply: false });
    expect(res.statusCode).toBe(200);
    const report = res.json() as { total: number; valid: number; invalid: number; imported: number; lines: { line: number; error: string | null }[] };
    expect(report).toMatchObject({ total: 5, valid: 2, invalid: 3, imported: 0 });
    expect(report.lines.find((l) => l.line === 4)?.error).toContain('Kelas 9Z');
    expect(report.lines.find((l) => l.line === 5)?.error).toContain('dobel');
    expect(report.lines.find((l) => l.line === 6)?.error).toContain('terdaftar');
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM students WHERE nis = '9001'");
    expect(rows[0]?.n).toBe(0);
  });

  it('terapkan hanya memasukkan baris yang valid', async () => {
    const res = await call('admin', 'POST', '/api/admin/students/import', { csv, apply: true });
    expect(res.json().imported).toBe(2);
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM students WHERE nis IN ('9001', '9002')");
    expect(rows[0]?.n).toBe(2);
  });

  it('menolak header salah dan hanya untuk admin', async () => {
    const bad = await call('admin', 'POST', '/api/admin/students/import', { csv: 'a,b\n1,2', apply: false });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('BAD_HEADER');
    expect((await call('guru1', 'POST', '/api/admin/students/import', { csv, apply: false })).statusCode).toBe(403);
  });
});

describe('rekap kehadiran', () => {
  it('kepala sekolah melihat rekap per kelas', async () => {
    const res = await call('kepsek', 'GET', `/api/attendance/summary?date=${addDays(today, -1)}`);
    expect(res.statusCode).toBe(200);
    const rows = res.json() as { className: string; total: number }[];
    expect(rows.map((r) => r.className)).toEqual(['Kelas 4A', 'Kelas 5A']);
    expect(rows[0]?.total).toBeGreaterThan(0);
  });

  it('wali tidak boleh membuka rekap sekolah', async () => {
    expect((await call('ortu1', 'GET', `/api/attendance/summary?date=${today}`)).statusCode).toBe(403);
  });
});

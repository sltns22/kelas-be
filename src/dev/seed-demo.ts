import { addDays, CURRENT_ACADEMIC_YEAR, CURRENT_TERM, todayInSchool } from '../config/academic.js';
import { hashPassword } from '../modules/identity/password.js';
import type { Role } from '../modules/identity/permissions.js';
import type { Db } from '../shared/db.js';
import { seedSite } from './seed-site.js';

/** Kata sandi semua akun demo. Hanya untuk development dan pengujian. */
export const DEMO_PASSWORD = 'demo12345';

export interface DemoIds {
  schoolA: string;
  schoolB: string;
  class4A: string;
  class5A: string;
  classB: string;
  subjects: Record<'matematika' | 'indonesia' | 'ipas' | 'ppkn', string>;
  students4A: string[];
  students5A: string[];
  studentB: string;
  mathTask: string;
  leaveId: string;
}

async function insertId(db: Db, text: string, params: unknown[]): Promise<string> {
  const { rows } = await db.query<{ id: string }>(text, params);
  const id = rows[0]?.id;
  if (!id) throw new Error(`INSERT gagal: ${text.slice(0, 40)}`);
  return id;
}

/** Hapus semua data sekolah dan pengguna. Tabel peran (roles) tidak disentuh. */
export async function resetData(db: Db): Promise<void> {
  await db.query('TRUNCATE TABLE schools, users RESTART IDENTITY CASCADE');
}

export interface SeedOptions {
  /** Folder gambar website. Bila kosong, website contoh dibuat tanpa gambar. */
  mediaDir?: string | undefined;
}

export async function seedDemo(db: Db, options: SeedOptions = {}): Promise<DemoIds> {
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  async function addUser(loginId: string, fullName: string): Promise<string> {
    return insertId(
      db,
      'INSERT INTO users (login_id, password_hash, full_name) VALUES ($1, $2, $3) RETURNING id',
      [loginId, passwordHash, fullName],
    );
  }

  async function join(userId: string, schoolId: string, role: Role): Promise<void> {
    const membershipId = await insertId(
      db,
      `INSERT INTO school_memberships (user_id, school_id) VALUES ($1, $2)
       ON CONFLICT (user_id, school_id) DO UPDATE SET status = 'active' RETURNING id`,
      [userId, schoolId],
    );
    await db.query('INSERT INTO role_assignments (membership_id, role_code) VALUES ($1, $2)', [
      membershipId,
      role,
    ]);
  }

  const schoolA = await insertId(
    db,
    `INSERT INTO schools (name, level, report_template, slug) VALUES ('SD Negeri Demo', 'SD', 'A', 'sd-negeri-demo') RETURNING id`,
    [],
  );
  const schoolB = await insertId(
    db,
    `INSERT INTO schools (name, level, report_template, slug) VALUES ('SD Lain', 'SD', 'B', 'sd-lain') RETURNING id`,
    [],
  );

  const admin = await addUser('admin', 'Admin Sekolah');
  const kepsek = await addUser('kepsek', 'Bu Kepala Sekolah');
  const guru1 = await addUser('guru1', 'Bu Sari');
  const guru2 = await addUser('guru2', 'Pak Budi');
  const ortu1 = await addUser('ortu1', 'Ibu Ani');
  const ortu2 = await addUser('ortu2', 'Bapak Joko');
  const ortu3 = await addUser('ortu3', 'Ibu Rina');
  const siswa1 = await addUser('siswa1', 'Dewi Lestari');
  const guruB = await addUser('guru-b', 'Guru Sekolah Lain');

  await join(admin, schoolA, 'school_admin');
  await join(kepsek, schoolA, 'principal');
  await join(guru1, schoolA, 'homeroom_teacher');
  await join(guru2, schoolA, 'homeroom_teacher');
  await join(ortu1, schoolA, 'guardian');
  await join(ortu2, schoolA, 'guardian');
  await join(ortu3, schoolA, 'guardian');
  await join(siswa1, schoolA, 'student');
  await join(guruB, schoolB, 'teacher');

  const class4A = await insertId(
    db,
    `INSERT INTO classes (school_id, name, grade_level, academic_year, homeroom_user_id)
     VALUES ($1, 'Kelas 4A', 4, $2, $3) RETURNING id`,
    [schoolA, CURRENT_ACADEMIC_YEAR, guru1],
  );
  const class5A = await insertId(
    db,
    `INSERT INTO classes (school_id, name, grade_level, academic_year, homeroom_user_id)
     VALUES ($1, 'Kelas 5A', 5, $2, $3) RETURNING id`,
    [schoolA, CURRENT_ACADEMIC_YEAR, guru2],
  );
  const classB = await insertId(
    db,
    `INSERT INTO classes (school_id, name, grade_level, academic_year, homeroom_user_id)
     VALUES ($1, 'Kelas 4A', 4, $2, $3) RETURNING id`,
    [schoolB, CURRENT_ACADEMIC_YEAR, guruB],
  );

  const subjects = {
    matematika: await insertId(db, `INSERT INTO subjects (school_id, name) VALUES ($1, 'Matematika') RETURNING id`, [schoolA]),
    indonesia: await insertId(db, `INSERT INTO subjects (school_id, name) VALUES ($1, 'Bahasa Indonesia') RETURNING id`, [schoolA]),
    ipas: await insertId(db, `INSERT INTO subjects (school_id, name) VALUES ($1, 'IPAS') RETURNING id`, [schoolA]),
    ppkn: await insertId(db, `INSERT INTO subjects (school_id, name) VALUES ($1, 'PPKn') RETURNING id`, [schoolA]),
  };

  const assign = (classId: string, subjectId: string, teacher: string) =>
    db.query(
      `INSERT INTO teaching_assignments (school_id, class_id, subject_id, teacher_user_id)
       VALUES ($1, $2, $3, $4)`,
      [schoolA, classId, subjectId, teacher],
    );
  await assign(class4A, subjects.matematika, guru1);
  await assign(class4A, subjects.indonesia, guru1);
  await assign(class4A, subjects.ipas, guru2);
  await assign(class4A, subjects.ppkn, guru2);
  await assign(class5A, subjects.matematika, guru2);

  async function addStudent(schoolId: string, classId: string, nis: string, name: string, userId?: string) {
    return insertId(
      db,
      `INSERT INTO students (school_id, class_id, nis, full_name, user_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [schoolId, classId, nis, name, userId ?? null],
    );
  }

  const names4A = ['Adi Nugroho', 'Bunga Citra', 'Cahyo Pratama', 'Dewi Lestari', 'Eko Prasetyo', 'Fitri Handayani', 'Galih Saputra', 'Hana Permata'];
  const students4A: string[] = [];
  for (const [i, name] of names4A.entries()) {
    students4A.push(await addStudent(schoolA, class4A, `4${String(i + 1).padStart(3, '0')}`, name, name === 'Dewi Lestari' ? siswa1 : undefined));
  }
  const names5A = ['Indra Wijaya', 'Jihan Aulia', 'Kevin Santoso', 'Laras Ayu', 'Mario Putra', 'Nadia Safitri'];
  const students5A: string[] = [];
  for (const [i, name] of names5A.entries()) {
    students5A.push(await addStudent(schoolA, class5A, `5${String(i + 1).padStart(3, '0')}`, name));
  }
  const studentB = await addStudent(schoolB, classB, 'B001', 'Siswa Sekolah Lain');

  const link = (studentId: string, userId: string, relation: string) =>
    db.query('INSERT INTO student_guardians (student_id, guardian_user_id, relation) VALUES ($1, $2, $3)', [
      studentId,
      userId,
      relation,
    ]);
  const [s1, s2, s3] = students4A;
  const [t1] = students5A;
  if (!s1 || !s2 || !s3 || !t1) throw new Error('Data siswa demo tidak lengkap');
  await link(s1, ortu1, 'ibu');
  await link(s2, ortu1, 'ibu');
  await link(s3, ortu2, 'ayah');
  await link(t1, ortu3, 'ibu');

  // Contoh nilai Matematika kelas 4A, sebagian lengkap dan sebagian belum.
  const sampleScores: [string, number, number, number][] = [
    [s1, 88, 85, 90],
    [s2, 92, 95, 94],
    [s3, 75, 70, 78],
  ];
  for (const [studentId, harian, uts, uas] of sampleScores) {
    for (const [component, score] of [['harian', harian], ['uts', uts], ['uas', uas]] as const) {
      await db.query(
        `INSERT INTO grade_records (school_id, student_id, subject_id, term, component, score, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [schoolA, studentId, subjects.matematika, CURRENT_TERM, component, score, guru1],
      );
    }
  }

  // Jadwal Senin sampai Jumat untuk kelas 4A.
  const timetable: [number, string, string, keyof typeof subjects, string][] = [
    [1, '07:30', '09:00', 'matematika', guru1],
    [1, '09:30', '11:00', 'indonesia', guru1],
    [2, '07:30', '09:00', 'ipas', guru2],
    [2, '09:30', '11:00', 'ppkn', guru2],
    [3, '07:30', '09:00', 'matematika', guru1],
    [3, '09:30', '11:00', 'ipas', guru2],
    [4, '07:30', '09:00', 'indonesia', guru1],
    [4, '09:30', '11:00', 'ppkn', guru2],
    [5, '07:30', '09:00', 'matematika', guru1],
  ];
  for (const [day, start, end, subject, teacher] of timetable) {
    await db.query(
      `INSERT INTO schedule_entries (school_id, class_id, subject_id, teacher_user_id, day_of_week, start_time, end_time)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [schoolA, class4A, subjects[subject], teacher, day, start, end],
    );
  }

  // Kehadiran 10 hari terakhir untuk kelas 4A, supaya dasbor dan rekap tidak kosong.
  const today = todayInSchool();
  for (let back = 1; back <= 10; back++) {
    const date = addDays(today, -back);
    if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue;
    for (const [i, studentId] of students4A.entries()) {
      const status = (i + back) % 11 === 0 ? 'sakit' : (i * 3 + back) % 13 === 0 ? 'izin' : (i + back * 2) % 17 === 0 ? 'alpa' : 'hadir';
      await db.query(
        `INSERT INTO attendance_records (school_id, student_id, class_id, date, status, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [schoolA, studentId, class4A, date, status, guru1],
      );
    }
  }

  // Dua tugas. Adi sudah mengumpulkan dan dinilai; Bunga mengumpulkan dan menunggu nilai.
  const mathTask = await insertId(
    db,
    `INSERT INTO assignments (school_id, class_id, subject_id, title, description, due_date, created_by)
     VALUES ($1, $2, $3, 'PR Pecahan halaman 24', 'Kerjakan soal nomor 1 sampai 10 di buku latihan.', $4, $5) RETURNING id`,
    [schoolA, class4A, subjects.matematika, addDays(today, 3), guru1],
  );
  await db.query(
    `INSERT INTO assignments (school_id, class_id, subject_id, title, description, due_date, created_by)
     VALUES ($1, $2, $3, 'Menulis cerita liburan', 'Tulis cerita liburanmu minimal 10 kalimat.', $4, $5)`,
    [schoolA, class4A, subjects.indonesia, addDays(today, 7), guru1],
  );
  await db.query(
    `INSERT INTO submissions (school_id, assignment_id, student_id, content, submitted_by, score, feedback, graded_by, graded_at)
     VALUES ($1, $2, $3, 'Sudah dikerjakan semua, nomor 7 dibantu ibu.', $4, 90, 'Bagus, teliti.', $5, now())`,
    [schoolA, mathTask, s1, ortu1, guru1],
  );
  await db.query(
    `INSERT INTO submissions (school_id, assignment_id, student_id, content, submitted_by)
     VALUES ($1, $2, $3, 'Selesai, ada satu soal yang belum paham.', $4)`,
    [schoolA, mathTask, s2, ortu1],
  );

  // Satu pengajuan izin yang menunggu keputusan wali kelas.
  const leaveId = await insertId(
    db,
    `INSERT INTO leave_requests (school_id, student_id, date_from, date_to, type, reason, requested_by)
     VALUES ($1, $2, $3, $4, 'izin', 'Mengikuti acara keluarga di luar kota.', $5) RETURNING id`,
    [schoolA, s3, addDays(today, 1), addDays(today, 2), ortu2],
  );

  await db.query(
    `INSERT INTO announcements (school_id, title, body, created_by)
     VALUES ($1, 'Selamat datang di KELAS', 'Ini pengumuman contoh untuk seluruh sekolah.', $2)`,
    [schoolA, kepsek],
  );
  await db.query(
    `INSERT INTO announcements (school_id, class_id, title, body, created_by)
     VALUES ($1, $2, 'Bawa alat gambar', 'Kelas 4A membawa pensil warna hari Senin.', $3)`,
    [schoolA, class4A, guru1],
  );

  await seedSite(db, schoolA, admin, { mediaDir: options.mediaDir });

  return { schoolA, schoolB, class4A, class5A, classB, subjects, students4A, students5A, studentB, mathTask, leaveId };
}

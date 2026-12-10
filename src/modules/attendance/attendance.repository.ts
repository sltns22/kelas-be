import type { Db } from '../../shared/db.js';

export const ATTENDANCE_STATUSES = ['hadir', 'izin', 'sakit', 'alpa'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceLine {
  studentId: string;
  nis: string;
  fullName: string;
  status: AttendanceStatus | null;
  note: string | null;
}

export interface AttendanceInput {
  studentId: string;
  status: AttendanceStatus;
  note: string | null;
}

export interface ClassAttendanceSummary {
  classId: string;
  className: string;
  total: number;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
  belumDicatat: number;
}

export interface AttendanceDay {
  date: string;
  status: AttendanceStatus;
  note: string | null;
}

export const attendanceRepository = {
  async listForClassDate(db: Db, schoolId: string, classId: string, date: string): Promise<AttendanceLine[]> {
    const { rows } = await db.query<AttendanceLine>(
      `SELECT s.id AS "studentId", s.nis, s.full_name AS "fullName", a.status, a.note
         FROM students s
         LEFT JOIN attendance_records a ON a.student_id = s.id AND a.date = $3::date
        WHERE s.school_id = $1 AND s.class_id = $2 AND s.is_active
        ORDER BY s.full_name`,
      [schoolId, classId, date],
    );
    return rows;
  },

  /** Jumlah siswa aktif dari daftar yang memang berada di kelas dan sekolah ini. */
  async countStudentsInClass(db: Db, schoolId: string, classId: string, studentIds: string[]): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM students
        WHERE school_id = $1 AND class_id = $2 AND is_active AND id = ANY($3::uuid[])`,
      [schoolId, classId, studentIds],
    );
    return rows[0]?.n ?? 0;
  },

  async upsert(
    db: Db,
    schoolId: string,
    classId: string,
    date: string,
    userId: string,
    records: AttendanceInput[],
  ): Promise<void> {
    await db.query(
      `INSERT INTO attendance_records (school_id, student_id, class_id, date, status, note, recorded_by)
       SELECT s.school_id, s.id, s.class_id, $3::date, u.status, u.note, $4
         FROM unnest($5::uuid[], $6::text[], $7::text[]) AS u(student_id, status, note)
         JOIN students s ON s.id = u.student_id AND s.school_id = $1 AND s.class_id = $2
       ON CONFLICT (student_id, date) DO UPDATE
         SET status = EXCLUDED.status, note = EXCLUDED.note,
             recorded_by = EXCLUDED.recorded_by, updated_at = now()`,
      [
        schoolId,
        classId,
        date,
        userId,
        records.map((r) => r.studentId),
        records.map((r) => r.status),
        records.map((r) => r.note),
      ],
    );
  },

  /** Rekap per kelas pada satu tanggal untuk dasbor kepala sekolah dan admin. */
  async classSummary(db: Db, schoolId: string, date: string): Promise<ClassAttendanceSummary[]> {
    const { rows } = await db.query<ClassAttendanceSummary>(
      `SELECT c.id AS "classId", c.name AS "className",
              count(s.id)::int AS total,
              count(*) FILTER (WHERE a.status = 'hadir')::int AS hadir,
              count(*) FILTER (WHERE a.status = 'izin')::int AS izin,
              count(*) FILTER (WHERE a.status = 'sakit')::int AS sakit,
              count(*) FILTER (WHERE a.status = 'alpa')::int AS alpa,
              count(*) FILTER (WHERE s.id IS NOT NULL AND a.status IS NULL)::int AS "belumDicatat"
         FROM classes c
         LEFT JOIN students s ON s.class_id = c.id AND s.is_active
         LEFT JOIN attendance_records a ON a.student_id = s.id AND a.date = $2::date
        WHERE c.school_id = $1
        GROUP BY c.id, c.name, c.grade_level
        ORDER BY c.grade_level, c.name`,
      [schoolId, date],
    );
    return rows;
  },

  async summaryForStudent(db: Db, schoolId: string, studentId: string): Promise<Record<AttendanceStatus, number>> {
    const { rows } = await db.query<{ status: AttendanceStatus; n: number }>(
      `SELECT status, count(*)::int AS n FROM attendance_records
        WHERE school_id = $1 AND student_id = $2 GROUP BY status`,
      [schoolId, studentId],
    );
    const summary: Record<AttendanceStatus, number> = { hadir: 0, izin: 0, sakit: 0, alpa: 0 };
    for (const row of rows) summary[row.status] = row.n;
    return summary;
  },

  async recentForStudent(db: Db, schoolId: string, studentId: string, limit: number): Promise<AttendanceDay[]> {
    const { rows } = await db.query<AttendanceDay>(
      `SELECT date, status, note FROM attendance_records
        WHERE school_id = $1 AND student_id = $2 ORDER BY date DESC LIMIT $3`,
      [schoolId, studentId, limit],
    );
    return rows;
  },
};

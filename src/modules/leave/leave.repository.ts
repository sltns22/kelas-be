import type { Db } from '../../shared/db.js';

export type LeaveType = 'izin' | 'sakit';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRow {
  id: string;
  studentId: string;
  studentName: string;
  className: string | null;
  dateFrom: string;
  dateTo: string;
  type: LeaveType;
  reason: string;
  status: LeaveStatus;
  decisionNote: string | null;
  requestedByName: string | null;
  createdAt: Date;
}

export interface LeaveDetail {
  id: string;
  studentId: string;
  classId: string | null;
  dateFrom: string;
  dateTo: string;
  type: LeaveType;
  reason: string;
  status: LeaveStatus;
}

const SELECT = `SELECT lr.id, lr.student_id AS "studentId", s.full_name AS "studentName",
       c.name AS "className", lr.date_from AS "dateFrom", lr.date_to AS "dateTo",
       lr.type, lr.reason, lr.status, lr.decision_note AS "decisionNote",
       u.full_name AS "requestedByName", lr.created_at AS "createdAt"
  FROM leave_requests lr
  JOIN students s ON s.id = lr.student_id
  LEFT JOIN classes c ON c.id = s.class_id
  LEFT JOIN users u ON u.id = lr.requested_by`;

const LIST_LIMIT = 100;

export const leaveRepository = {
  async create(
    db: Db,
    schoolId: string,
    input: { studentId: string; dateFrom: string; dateTo: string; type: LeaveType; reason: string; requestedBy: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO leave_requests (school_id, student_id, date_from, date_to, type, reason, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [schoolId, input.studentId, input.dateFrom, input.dateTo, input.type, input.reason, input.requestedBy],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT leave_requests tidak mengembalikan baris');
    return id;
  },

  /** Untuk staf. `seesAll` bagi admin dan kepala sekolah; wali kelas hanya kelasnya sendiri. */
  async listForStaff(
    db: Db,
    schoolId: string,
    userId: string,
    seesAll: boolean,
    status: LeaveStatus | undefined,
  ): Promise<LeaveRow[]> {
    const { rows } = await db.query<LeaveRow>(
      `${SELECT}
        WHERE lr.school_id = $1
          AND ($2::text IS NULL OR lr.status = $2)
          AND ($3::boolean OR c.homeroom_user_id = $4)
        ORDER BY (lr.status = 'pending') DESC, lr.created_at DESC
        LIMIT ${LIST_LIMIT}`,
      [schoolId, status ?? null, seesAll, userId],
    );
    return rows;
  },

  /** Untuk wali dan siswa: hanya izin untuk siswa miliknya. */
  async listForOwner(db: Db, schoolId: string, userId: string): Promise<LeaveRow[]> {
    const { rows } = await db.query<LeaveRow>(
      `${SELECT}
        WHERE lr.school_id = $1
          AND (s.user_id = $2
               OR EXISTS (SELECT 1 FROM student_guardians g
                           WHERE g.student_id = s.id AND g.guardian_user_id = $2))
        ORDER BY lr.created_at DESC
        LIMIT ${LIST_LIMIT}`,
      [schoolId, userId],
    );
    return rows;
  },

  async find(db: Db, schoolId: string, id: string): Promise<LeaveDetail | undefined> {
    const { rows } = await db.query<LeaveDetail>(
      `SELECT lr.id, lr.student_id AS "studentId", s.class_id AS "classId",
              lr.date_from AS "dateFrom", lr.date_to AS "dateTo", lr.type, lr.reason, lr.status
         FROM leave_requests lr JOIN students s ON s.id = lr.student_id
        WHERE lr.id = $1 AND lr.school_id = $2`,
      [id, schoolId],
    );
    return rows[0];
  },

  /** Hanya berhasil bila masih menunggu. Mengembalikan false bila sudah diputuskan. */
  async decide(
    db: Db,
    schoolId: string,
    id: string,
    decision: 'approved' | 'rejected',
    note: string | null,
    userId: string,
  ): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE leave_requests
          SET status = $3, decision_note = $4, decided_by = $5, decided_at = now()
        WHERE id = $1 AND school_id = $2 AND status = 'pending'
        RETURNING id`,
      [id, schoolId, decision, note, userId],
    );
    return rows.length > 0;
  },

  /** Mencatat absensi untuk setiap hari dalam rentang (hari Minggu dilewati). */
  async applyToAttendance(db: Db, schoolId: string, leave: LeaveDetail, userId: string): Promise<void> {
    await db.query(
      `INSERT INTO attendance_records (school_id, student_id, class_id, date, status, note, recorded_by)
       SELECT $1, s.id, s.class_id, d::date, $4, $5, $6
         FROM students s,
              generate_series($2::date, $3::date, interval '1 day') AS d
        WHERE s.id = $7 AND s.school_id = $1 AND s.class_id IS NOT NULL
          AND extract(isodow FROM d) <> 7
       ON CONFLICT (student_id, date) DO UPDATE
         SET status = EXCLUDED.status, note = EXCLUDED.note,
             recorded_by = EXCLUDED.recorded_by, updated_at = now()`,
      [schoolId, leave.dateFrom, leave.dateTo, leave.type, leave.reason, userId, leave.studentId],
    );
  },
};

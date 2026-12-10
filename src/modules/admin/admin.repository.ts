import type { Db } from '../../shared/db.js';
import type { Role } from '../identity/permissions.js';

export interface UserRow {
  id: string;
  loginId: string;
  fullName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  roles: Role[];
}

export interface AssignmentLine {
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  teacherUserId: string;
  teacherName: string;
}

export interface GuardianLine {
  userId: string;
  fullName: string;
  loginId: string;
  relation: string;
}

export const adminRepository = {
  async listUsers(db: Db, schoolId: string): Promise<UserRow[]> {
    const { rows } = await db.query<UserRow>(
      `SELECT u.id, u.login_id AS "loginId", u.full_name AS "fullName", u.is_active AS "isActive",
              u.must_change_password AS "mustChangePassword",
              COALESCE(array_agg(ra.role_code ORDER BY ra.role_code)
                       FILTER (WHERE ra.role_code IS NOT NULL), '{}') AS roles
         FROM school_memberships m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN role_assignments ra
           ON ra.membership_id = m.id
          AND ra.valid_from <= current_date
          AND (ra.valid_until IS NULL OR ra.valid_until >= current_date)
        WHERE m.school_id = $1
        GROUP BY u.id
        ORDER BY u.full_name`,
      [schoolId],
    );
    return rows;
  },

  async membershipId(db: Db, schoolId: string, userId: string): Promise<string | undefined> {
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM school_memberships WHERE school_id = $1 AND user_id = $2',
      [schoolId, userId],
    );
    return rows[0]?.id;
  },

  async hasRole(db: Db, schoolId: string, userId: string, roles: Role[]): Promise<boolean> {
    const { rows } = await db.query(
      `SELECT 1 FROM school_memberships m
         JOIN role_assignments ra ON ra.membership_id = m.id
        WHERE m.school_id = $1 AND m.user_id = $2 AND ra.role_code = ANY($3::text[])
          AND ra.valid_from <= current_date AND (ra.valid_until IS NULL OR ra.valid_until >= current_date)`,
      [schoolId, userId, roles],
    );
    return rows.length > 0;
  },

  /** Membuat pengguna, keanggotaan sekolah, dan satu peran dalam satu transaksi. */
  async createUser(
    db: Db,
    schoolId: string,
    input: { loginId: string; fullName: string; passwordHash: string; role: Role },
  ): Promise<string> {
    return db.tx(async (tx) => {
      const user = await tx.query<{ id: string }>(
        `INSERT INTO users (login_id, password_hash, full_name, must_change_password)
         VALUES ($1, $2, $3, true) RETURNING id`,
        [input.loginId, input.passwordHash, input.fullName],
      );
      const userId = user.rows[0]?.id;
      if (!userId) throw new Error('INSERT users tidak mengembalikan baris');
      const membership = await tx.query<{ id: string }>(
        'INSERT INTO school_memberships (user_id, school_id) VALUES ($1, $2) RETURNING id',
        [userId, schoolId],
      );
      const membershipId = membership.rows[0]?.id;
      if (!membershipId) throw new Error('INSERT school_memberships tidak mengembalikan baris');
      await tx.query('INSERT INTO role_assignments (membership_id, role_code) VALUES ($1, $2)', [membershipId, input.role]);
      return userId;
    });
  },

  async addRole(db: Db, membershipId: string, role: Role): Promise<void> {
    await db.query(
      `INSERT INTO role_assignments (membership_id, role_code) VALUES ($1, $2)
       ON CONFLICT (membership_id, role_code, valid_from) DO NOTHING`,
      [membershipId, role],
    );
  },

  async removeRole(db: Db, membershipId: string, role: Role): Promise<void> {
    await db.query('DELETE FROM role_assignments WHERE membership_id = $1 AND role_code = $2', [membershipId, role]);
  },

  async countAdmins(db: Db, schoolId: string): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(DISTINCT m.user_id)::int AS n
         FROM school_memberships m
         JOIN users u ON u.id = m.user_id AND u.is_active
         JOIN role_assignments ra ON ra.membership_id = m.id AND ra.role_code = 'school_admin'
        WHERE m.school_id = $1`,
      [schoolId],
    );
    return rows[0]?.n ?? 0;
  },

  async setPassword(db: Db, userId: string, passwordHash: string): Promise<void> {
    await db.tx(async (tx) => {
      await tx.query('UPDATE users SET password_hash = $2, must_change_password = true, updated_at = now() WHERE id = $1', [userId, passwordHash]);
      await tx.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    });
  },

  async setActive(db: Db, userId: string, active: boolean): Promise<void> {
    await db.tx(async (tx) => {
      await tx.query('UPDATE users SET is_active = $2, updated_at = now() WHERE id = $1', [userId, active]);
      if (!active) await tx.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    });
  },

  async createSubject(db: Db, schoolId: string, name: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      'INSERT INTO subjects (school_id, name) VALUES ($1, $2) RETURNING id',
      [schoolId, name],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT subjects tidak mengembalikan baris');
    return id;
  },

  async setHomeroom(db: Db, schoolId: string, classId: string, userId: string | null): Promise<boolean> {
    const { rows } = await db.query(
      'UPDATE classes SET homeroom_user_id = $3 WHERE id = $1 AND school_id = $2 RETURNING id',
      [classId, schoolId, userId],
    );
    return rows.length > 0;
  },

  async listAssignments(db: Db, schoolId: string): Promise<AssignmentLine[]> {
    const { rows } = await db.query<AssignmentLine>(
      `SELECT t.class_id AS "classId", c.name AS "className", t.subject_id AS "subjectId",
              s.name AS "subjectName", t.teacher_user_id AS "teacherUserId", u.full_name AS "teacherName"
         FROM teaching_assignments t
         JOIN classes c ON c.id = t.class_id
         JOIN subjects s ON s.id = t.subject_id
         JOIN users u ON u.id = t.teacher_user_id
        WHERE t.school_id = $1
        ORDER BY c.grade_level, c.name, s.name`,
      [schoolId],
    );
    return rows;
  },

  async upsertAssignment(db: Db, schoolId: string, classId: string, subjectId: string, teacherUserId: string): Promise<void> {
    await db.query(
      `INSERT INTO teaching_assignments (school_id, class_id, subject_id, teacher_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (class_id, subject_id) DO UPDATE SET teacher_user_id = EXCLUDED.teacher_user_id`,
      [schoolId, classId, subjectId, teacherUserId],
    );
  },

  async removeAssignment(db: Db, schoolId: string, classId: string, subjectId: string): Promise<boolean> {
    const { rows } = await db.query(
      'DELETE FROM teaching_assignments WHERE school_id = $1 AND class_id = $2 AND subject_id = $3 RETURNING id',
      [schoolId, classId, subjectId],
    );
    return rows.length > 0;
  },

  async patchStudent(
    db: Db,
    schoolId: string,
    studentId: string,
    patch: { fullName?: string | undefined; classId?: string | undefined; isActive?: boolean | undefined },
  ): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE students
          SET full_name = COALESCE($3, full_name),
              class_id = COALESCE($4::uuid, class_id),
              is_active = COALESCE($5, is_active)
        WHERE id = $1 AND school_id = $2
        RETURNING id`,
      [studentId, schoolId, patch.fullName ?? null, patch.classId ?? null, patch.isActive ?? null],
    );
    return rows.length > 0;
  },

  async listGuardians(db: Db, schoolId: string, studentId: string): Promise<GuardianLine[]> {
    const { rows } = await db.query<GuardianLine>(
      `SELECT g.guardian_user_id AS "userId", u.full_name AS "fullName", u.login_id AS "loginId", g.relation
         FROM student_guardians g
         JOIN students s ON s.id = g.student_id AND s.school_id = $1
         JOIN users u ON u.id = g.guardian_user_id
        WHERE g.student_id = $2
        ORDER BY u.full_name`,
      [schoolId, studentId],
    );
    return rows;
  },

  async addGuardian(db: Db, studentId: string, userId: string, relation: string): Promise<void> {
    await db.query(
      `INSERT INTO student_guardians (student_id, guardian_user_id, relation) VALUES ($1, $2, $3)
       ON CONFLICT (student_id, guardian_user_id) DO UPDATE SET relation = EXCLUDED.relation`,
      [studentId, userId, relation],
    );
  },

  async removeGuardian(db: Db, studentId: string, userId: string): Promise<void> {
    await db.query('DELETE FROM student_guardians WHERE student_id = $1 AND guardian_user_id = $2', [studentId, userId]);
  },

  async classIdsByName(db: Db, schoolId: string): Promise<Map<string, string>> {
    const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM classes WHERE school_id = $1', [schoolId]);
    return new Map(rows.map((r) => [r.name.toLowerCase(), r.id]));
  },

  async existingNis(db: Db, schoolId: string, nis: string[]): Promise<Set<string>> {
    const { rows } = await db.query<{ nis: string }>(
      'SELECT nis FROM students WHERE school_id = $1 AND nis = ANY($2::text[])',
      [schoolId, nis],
    );
    return new Set(rows.map((r) => r.nis));
  },

  async insertStudents(db: Db, schoolId: string, rows: { nis: string; fullName: string; classId: string }[]): Promise<void> {
    await db.query(
      `INSERT INTO students (school_id, class_id, nis, full_name)
       SELECT $1, u.class_id, u.nis, u.full_name
         FROM unnest($2::text[], $3::text[], $4::uuid[]) AS u(nis, full_name, class_id)`,
      [schoolId, rows.map((r) => r.nis), rows.map((r) => r.fullName), rows.map((r) => r.classId)],
    );
  },
};

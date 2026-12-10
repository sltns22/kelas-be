import type { Db } from '../../shared/db.js';

export interface ClassRow {
  id: string;
  name: string;
  gradeLevel: number;
  academicYear: string;
  homeroomUserId: string | null;
  homeroomName: string | null;
  studentCount: number;
}

export interface StudentRow {
  id: string;
  classId: string | null;
  userId: string | null;
  nis: string;
  fullName: string;
  className: string | null;
}

export interface SubjectRow {
  id: string;
  name: string;
}

const STUDENT_COLUMNS = `s.id, s.class_id AS "classId", s.user_id AS "userId", s.nis,
  s.full_name AS "fullName", c.name AS "className"`;

export const academicRepository = {
  async listClasses(db: Db, schoolId: string): Promise<ClassRow[]> {
    const { rows } = await db.query<ClassRow>(
      `SELECT c.id, c.name, c.grade_level AS "gradeLevel", c.academic_year AS "academicYear",
              c.homeroom_user_id AS "homeroomUserId", u.full_name AS "homeroomName",
              (SELECT count(*)::int FROM students s
                WHERE s.class_id = c.id AND s.is_active) AS "studentCount"
         FROM classes c LEFT JOIN users u ON u.id = c.homeroom_user_id
        WHERE c.school_id = $1 ORDER BY c.grade_level, c.name`,
      [schoolId],
    );
    return rows;
  },

  async findClass(db: Db, schoolId: string, classId: string): Promise<{ id: string; name: string; homeroomUserId: string | null } | undefined> {
    const { rows } = await db.query<{ id: string; name: string; homeroomUserId: string | null }>(
      `SELECT id, name, homeroom_user_id AS "homeroomUserId"
         FROM classes WHERE id = $1 AND school_id = $2`,
      [classId, schoolId],
    );
    return rows[0];
  },

  async createClass(
    db: Db,
    schoolId: string,
    input: { name: string; gradeLevel: number; academicYear: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO classes (school_id, name, grade_level, academic_year)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [schoolId, input.name, input.gradeLevel, input.academicYear],
    );
    const row = rows[0];
    if (!row) throw new Error('INSERT classes tidak mengembalikan baris');
    return row.id;
  },

  async listSubjects(db: Db, schoolId: string): Promise<SubjectRow[]> {
    const { rows } = await db.query<SubjectRow>(
      'SELECT id, name FROM subjects WHERE school_id = $1 ORDER BY name',
      [schoolId],
    );
    return rows;
  },

  async findSubject(db: Db, schoolId: string, subjectId: string): Promise<SubjectRow | undefined> {
    const { rows } = await db.query<SubjectRow>(
      'SELECT id, name FROM subjects WHERE id = $1 AND school_id = $2',
      [subjectId, schoolId],
    );
    return rows[0];
  },

  async listStudentsByClass(db: Db, schoolId: string, classId: string): Promise<StudentRow[]> {
    const { rows } = await db.query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
        WHERE s.school_id = $1 AND s.class_id = $2 AND s.is_active
        ORDER BY s.full_name`,
      [schoolId, classId],
    );
    return rows;
  },

  async findStudent(db: Db, schoolId: string, studentId: string): Promise<StudentRow | undefined> {
    const { rows } = await db.query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
        WHERE s.id = $1 AND s.school_id = $2`,
      [studentId, schoolId],
    );
    return rows[0];
  },

  async createStudent(
    db: Db,
    schoolId: string,
    input: { nis: string; fullName: string; classId: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO students (school_id, class_id, nis, full_name)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [schoolId, input.classId, input.nis, input.fullName],
    );
    const row = rows[0];
    if (!row) throw new Error('INSERT students tidak mengembalikan baris');
    return row.id;
  },

  /** Anak milik wali, atau diri sendiri bila akun ini akun siswa. */
  async listOwnStudents(db: Db, schoolId: string, userId: string): Promise<StudentRow[]> {
    const { rows } = await db.query<StudentRow>(
      `SELECT ${STUDENT_COLUMNS}
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
        WHERE s.school_id = $1 AND s.is_active
          AND (s.user_id = $2
               OR EXISTS (SELECT 1 FROM student_guardians g
                           WHERE g.student_id = s.id AND g.guardian_user_id = $2))
        ORDER BY s.full_name`,
      [schoolId, userId],
    );
    return rows;
  },

  async isHomeroom(db: Db, schoolId: string, userId: string, classId: string): Promise<boolean> {
    const { rows } = await db.query(
      'SELECT 1 FROM classes WHERE id = $1 AND school_id = $2 AND homeroom_user_id = $3',
      [classId, schoolId, userId],
    );
    return rows.length > 0;
  },

  async hasAssignment(
    db: Db,
    schoolId: string,
    userId: string,
    classId: string,
    subjectId?: string,
  ): Promise<boolean> {
    const { rows } = await db.query(
      `SELECT 1 FROM teaching_assignments
        WHERE school_id = $1 AND teacher_user_id = $2 AND class_id = $3
          AND ($4::uuid IS NULL OR subject_id = $4::uuid)`,
      [schoolId, userId, classId, subjectId ?? null],
    );
    return rows.length > 0;
  },
};

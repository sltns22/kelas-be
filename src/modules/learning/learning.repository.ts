import type { Db } from '../../shared/db.js';

export interface AssignmentRow {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  title: string;
  description: string;
  dueDate: string;
  submittedCount: number;
  studentCount: number;
}

export interface SubmissionLine {
  studentId: string;
  nis: string;
  fullName: string;
  content: string | null;
  submittedAt: Date | null;
  score: number | null;
  feedback: string | null;
}

export interface StudentAssignmentRow {
  id: string;
  subjectName: string;
  title: string;
  description: string;
  dueDate: string;
  content: string | null;
  submittedAt: Date | null;
  score: number | null;
  feedback: string | null;
}

const LIST_LIMIT = 100;

export const learningRepository = {
  async create(
    db: Db,
    schoolId: string,
    input: { classId: string; subjectId: string; title: string; description: string; dueDate: string; createdBy: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO assignments (school_id, class_id, subject_id, title, description, due_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [schoolId, input.classId, input.subjectId, input.title, input.description, input.dueDate, input.createdBy],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT assignments tidak mengembalikan baris');
    return id;
  },

  async find(db: Db, schoolId: string, id: string): Promise<{ id: string; classId: string; subjectId: string; dueDate: string } | undefined> {
    const { rows } = await db.query<{ id: string; classId: string; subjectId: string; dueDate: string }>(
      `SELECT id, class_id AS "classId", subject_id AS "subjectId", due_date AS "dueDate"
         FROM assignments WHERE id = $1 AND school_id = $2`,
      [id, schoolId],
    );
    return rows[0];
  },

  async listForClass(db: Db, schoolId: string, classId: string): Promise<AssignmentRow[]> {
    const { rows } = await db.query<AssignmentRow>(
      `SELECT a.id, a.class_id AS "classId", c.name AS "className", a.subject_id AS "subjectId",
              sub.name AS "subjectName", a.title, a.description, a.due_date AS "dueDate",
              (SELECT count(*)::int FROM submissions x
                WHERE x.assignment_id = a.id AND x.submitted_by IS NOT NULL) AS "submittedCount",
              (SELECT count(*)::int FROM students s
                WHERE s.class_id = a.class_id AND s.is_active) AS "studentCount"
         FROM assignments a
         JOIN classes c ON c.id = a.class_id
         JOIN subjects sub ON sub.id = a.subject_id
        WHERE a.school_id = $1 AND a.class_id = $2
        ORDER BY a.due_date DESC, a.created_at DESC
        LIMIT ${LIST_LIMIT}`,
      [schoolId, classId],
    );
    return rows;
  },

  async detail(db: Db, schoolId: string, id: string): Promise<AssignmentRow | undefined> {
    const { rows } = await db.query<AssignmentRow>(
      `SELECT a.id, a.class_id AS "classId", c.name AS "className", a.subject_id AS "subjectId",
              sub.name AS "subjectName", a.title, a.description, a.due_date AS "dueDate",
              (SELECT count(*)::int FROM submissions x
                WHERE x.assignment_id = a.id AND x.submitted_by IS NOT NULL) AS "submittedCount",
              (SELECT count(*)::int FROM students s
                WHERE s.class_id = a.class_id AND s.is_active) AS "studentCount"
         FROM assignments a
         JOIN classes c ON c.id = a.class_id
         JOIN subjects sub ON sub.id = a.subject_id
        WHERE a.id = $1 AND a.school_id = $2`,
      [id, schoolId],
    );
    return rows[0];
  },

  async listSubmissions(db: Db, schoolId: string, assignmentId: string): Promise<SubmissionLine[]> {
    const { rows } = await db.query<SubmissionLine>(
      `SELECT s.id AS "studentId", s.nis, s.full_name AS "fullName", x.content,
              x.submitted_at AS "submittedAt", x.score, x.feedback
         FROM assignments a
         JOIN students s ON s.class_id = a.class_id AND s.school_id = a.school_id AND s.is_active
         LEFT JOIN submissions x ON x.assignment_id = a.id AND x.student_id = s.id
        WHERE a.id = $1 AND a.school_id = $2
        ORDER BY s.full_name`,
      [assignmentId, schoolId],
    );
    return rows;
  },

  async listForStudent(db: Db, schoolId: string, studentId: string): Promise<StudentAssignmentRow[]> {
    const { rows } = await db.query<StudentAssignmentRow>(
      `SELECT a.id, sub.name AS "subjectName", a.title, a.description, a.due_date AS "dueDate",
              x.content, x.submitted_at AS "submittedAt", x.score, x.feedback
         FROM students st
         JOIN assignments a ON a.class_id = st.class_id AND a.school_id = st.school_id
         JOIN subjects sub ON sub.id = a.subject_id
         LEFT JOIN submissions x ON x.assignment_id = a.id AND x.student_id = st.id
        WHERE st.id = $2 AND st.school_id = $1
        ORDER BY a.due_date DESC, a.created_at DESC
        LIMIT ${LIST_LIMIT}`,
      [schoolId, studentId],
    );
    return rows;
  },

  /** Siswa (atau walinya) mengumpulkan. Tidak bisa diubah lagi setelah dinilai. Mengembalikan false bila sudah dinilai. */
  async submit(db: Db, schoolId: string, assignmentId: string, studentId: string, content: string, userId: string): Promise<boolean> {
    const { rows } = await db.query(
      `INSERT INTO submissions (school_id, assignment_id, student_id, content, submitted_by)
       SELECT a.school_id, a.id, s.id, $4, $5
         FROM assignments a JOIN students s ON s.class_id = a.class_id AND s.school_id = a.school_id
        WHERE a.id = $2 AND a.school_id = $1 AND s.id = $3
       ON CONFLICT (assignment_id, student_id) DO UPDATE
         SET content = EXCLUDED.content, submitted_by = EXCLUDED.submitted_by, submitted_at = now()
         WHERE submissions.score IS NULL
       RETURNING id`,
      [schoolId, assignmentId, studentId, content, userId],
    );
    return rows.length > 0;
  },

  /** Guru menilai, juga untuk tugas kertas yang tidak dikumpulkan lewat aplikasi. */
  async grade(
    db: Db,
    schoolId: string,
    assignmentId: string,
    studentId: string,
    score: number | null,
    feedback: string | null,
    userId: string,
  ): Promise<boolean> {
    const { rows } = await db.query(
      `INSERT INTO submissions (school_id, assignment_id, student_id, content, score, feedback, graded_by, graded_at)
       SELECT a.school_id, a.id, s.id, '', $4, $5, $6, now()
         FROM assignments a JOIN students s ON s.class_id = a.class_id AND s.school_id = a.school_id
        WHERE a.id = $2 AND a.school_id = $1 AND s.id = $3
       ON CONFLICT (assignment_id, student_id) DO UPDATE
         SET score = EXCLUDED.score, feedback = EXCLUDED.feedback,
             graded_by = EXCLUDED.graded_by, graded_at = now()
       RETURNING id`,
      [schoolId, assignmentId, studentId, score, feedback, userId],
    );
    return rows.length > 0;
  },
};

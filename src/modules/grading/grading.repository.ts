import type { Db } from '../../shared/db.js';
import type { GradeComponent } from './grading.rules.js';

export interface GradeCell {
  studentId: string;
  nis: string;
  fullName: string;
  component: GradeComponent | null;
  score: number | null;
}

export interface GradeEntry {
  studentId: string;
  component: GradeComponent;
  score: number | null;
}

export interface SubjectGradeCell {
  subjectId: string;
  subjectName: string;
  component: GradeComponent | null;
  score: number | null;
}

export interface ReportCardRow {
  status: 'draft' | 'published';
  homeroomNote: string | null;
}

export const gradingRepository = {
  async listForClass(db: Db, schoolId: string, classId: string, subjectId: string, term: string): Promise<GradeCell[]> {
    const { rows } = await db.query<GradeCell>(
      `SELECT s.id AS "studentId", s.nis, s.full_name AS "fullName", g.component, g.score
         FROM students s
         LEFT JOIN grade_records g
           ON g.student_id = s.id AND g.subject_id = $3 AND g.term = $4
        WHERE s.school_id = $1 AND s.class_id = $2 AND s.is_active
        ORDER BY s.full_name`,
      [schoolId, classId, subjectId, term],
    );
    return rows;
  },

  async countStudentsInClass(db: Db, schoolId: string, classId: string, studentIds: string[]): Promise<number> {
    const { rows } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM students
        WHERE school_id = $1 AND class_id = $2 AND is_active AND id = ANY($3::uuid[])`,
      [schoolId, classId, studentIds],
    );
    return rows[0]?.n ?? 0;
  },

  /** Nilai bertanda null dihapus (kembali kosong); sisanya disimpan atau diperbarui. */
  async save(
    db: Db,
    schoolId: string,
    classId: string,
    subjectId: string,
    term: string,
    userId: string,
    entries: GradeEntry[],
  ): Promise<void> {
    const toSet = entries.filter((e): e is GradeEntry & { score: number } => e.score !== null);
    const toClear = entries.filter((e) => e.score === null);

    if (toSet.length > 0) {
      await db.query(
        `INSERT INTO grade_records (school_id, student_id, subject_id, term, component, score, updated_by)
         SELECT s.school_id, s.id, $3::uuid, $4, u.component, u.score, $5
           FROM unnest($6::uuid[], $7::text[], $8::numeric[]) AS u(student_id, component, score)
           JOIN students s ON s.id = u.student_id AND s.school_id = $1 AND s.class_id = $2
         ON CONFLICT (student_id, subject_id, term, component) DO UPDATE
           SET score = EXCLUDED.score, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [
          schoolId,
          classId,
          subjectId,
          term,
          userId,
          toSet.map((e) => e.studentId),
          toSet.map((e) => e.component),
          toSet.map((e) => e.score),
        ],
      );
    }

    if (toClear.length > 0) {
      await db.query(
        `DELETE FROM grade_records g
          USING unnest($5::uuid[], $6::text[]) AS u(student_id, component)
          WHERE g.student_id = u.student_id AND g.component = u.component
            AND g.school_id = $1 AND g.subject_id = $3 AND g.term = $4
            AND g.student_id IN (SELECT id FROM students WHERE school_id = $1 AND class_id = $2)`,
        [schoolId, classId, subjectId, term, toClear.map((e) => e.studentId), toClear.map((e) => e.component)],
      );
    }
  },

  async listForStudent(db: Db, schoolId: string, studentId: string, term: string): Promise<SubjectGradeCell[]> {
    const { rows } = await db.query<SubjectGradeCell>(
      `SELECT sub.id AS "subjectId", sub.name AS "subjectName", g.component, g.score
         FROM subjects sub
         LEFT JOIN grade_records g
           ON g.subject_id = sub.id AND g.student_id = $2 AND g.term = $3
        WHERE sub.school_id = $1
        ORDER BY sub.name`,
      [schoolId, studentId, term],
    );
    return rows;
  },

  async getReportCard(db: Db, schoolId: string, studentId: string, term: string): Promise<ReportCardRow | undefined> {
    const { rows } = await db.query<ReportCardRow>(
      `SELECT status, homeroom_note AS "homeroomNote" FROM report_cards
        WHERE school_id = $1 AND student_id = $2 AND term = $3`,
      [schoolId, studentId, term],
    );
    return rows[0];
  },

  async saveNote(db: Db, schoolId: string, studentId: string, term: string, note: string | null): Promise<void> {
    await db.query(
      `INSERT INTO report_cards (school_id, student_id, term, homeroom_note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (student_id, term) DO UPDATE SET homeroom_note = EXCLUDED.homeroom_note, updated_at = now()`,
      [schoolId, studentId, term, note],
    );
  },

  async publishClass(db: Db, schoolId: string, classId: string, term: string): Promise<number> {
    const { rows } = await db.query<{ student_id: string }>(
      `INSERT INTO report_cards (school_id, student_id, term, status)
       SELECT school_id, id, $3, 'published' FROM students
        WHERE school_id = $1 AND class_id = $2 AND is_active
       ON CONFLICT (student_id, term) DO UPDATE SET status = 'published', updated_at = now()
       RETURNING student_id`,
      [schoolId, classId, term],
    );
    return rows.length;
  },

  async schoolTemplate(db: Db, schoolId: string): Promise<'A' | 'B'> {
    const { rows } = await db.query<{ report_template: 'A' | 'B' }>(
      'SELECT report_template FROM schools WHERE id = $1',
      [schoolId],
    );
    return rows[0]?.report_template ?? 'A';
  },
};

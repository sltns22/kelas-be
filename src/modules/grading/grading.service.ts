import type { Db } from '../../shared/db.js';
import { attendanceRepository } from '../attendance/attendance.repository.js';
import { gradingRepository, type GradeCell, type SubjectGradeCell } from './grading.repository.js';
import {
  bandFor,
  describe,
  finalScore,
  REPORT_TEMPLATES,
  type ComponentScores,
  type ReportTemplateId,
} from './grading.rules.js';

export interface StudentGradeRow {
  studentId: string;
  nis: string;
  fullName: string;
  scores: ComponentScores;
  finalScore: number | null;
}

/** Mengelompokkan sel nilai per siswa. Siswa tanpa nilai tetap muncul dengan skor kosong. */
export function groupClassGrades(cells: GradeCell[]): StudentGradeRow[] {
  const byStudent = new Map<string, StudentGradeRow>();
  for (const cell of cells) {
    let row = byStudent.get(cell.studentId);
    if (!row) {
      row = { studentId: cell.studentId, nis: cell.nis, fullName: cell.fullName, scores: {}, finalScore: null };
      byStudent.set(cell.studentId, row);
    }
    if (cell.component !== null && cell.score !== null) row.scores[cell.component] = cell.score;
  }
  for (const row of byStudent.values()) row.finalScore = finalScore(row.scores);
  return [...byStudent.values()];
}

export interface ReportSubjectLine {
  subjectId: string;
  subjectName: string;
  scores: ComponentScores;
  finalScore: number | null;
  label: string | null;
  description: string | null;
}

export interface ReportCard {
  term: string;
  status: 'draft' | 'published';
  template: { id: ReportTemplateId; name: string; style: 'deskriptif' | 'angka' };
  subjects: ReportSubjectLine[];
  attendance: { hadir: number; izin: number; sakit: number; alpa: number };
  homeroomNote: string | null;
  complete: boolean;
}

function groupSubjectGrades(cells: SubjectGradeCell[]): Map<string, { name: string; scores: ComponentScores }> {
  const bySubject = new Map<string, { name: string; scores: ComponentScores }>();
  for (const cell of cells) {
    let entry = bySubject.get(cell.subjectId);
    if (!entry) {
      entry = { name: cell.subjectName, scores: {} };
      bySubject.set(cell.subjectId, entry);
    }
    if (cell.component !== null && cell.score !== null) entry.scores[cell.component] = cell.score;
  }
  return bySubject;
}

export async function buildReportCard(
  db: Db,
  schoolId: string,
  studentId: string,
  term: string,
): Promise<ReportCard> {
  const templateId = await gradingRepository.schoolTemplate(db, schoolId);
  const template = REPORT_TEMPLATES[templateId];
  const [cells, card, attendance] = await Promise.all([
    gradingRepository.listForStudent(db, schoolId, studentId, term),
    gradingRepository.getReportCard(db, schoolId, studentId, term),
    attendanceRepository.summaryForStudent(db, schoolId, studentId),
  ]);

  const subjects: ReportSubjectLine[] = [...groupSubjectGrades(cells).entries()].map(([subjectId, entry]) => {
    const score = finalScore(entry.scores);
    return {
      subjectId,
      subjectName: entry.name,
      scores: entry.scores,
      finalScore: score,
      label: score === null ? null : bandFor(template, score).label,
      description: score === null ? null : describe(template, entry.name, score),
    };
  });

  return {
    term,
    status: card?.status ?? 'draft',
    template: { id: template.id, name: template.name, style: template.style },
    subjects,
    attendance,
    homeroomNote: card?.homeroomNote ?? null,
    complete: subjects.length > 0 && subjects.every((s) => s.finalScore !== null),
  };
}

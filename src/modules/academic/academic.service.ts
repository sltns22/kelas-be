import type { Db } from '../../shared/db.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors.js';
import { can } from '../identity/permissions.js';
import type { AuthContext } from '../identity/session.service.js';
import { academicRepository, type StudentRow } from './academic.repository.js';

/**
 * Siswa boleh dilihat oleh: staf berizin `student:read` (se-sekolah), wali siswa itu,
 * atau siswa itu sendiri. Selain itu dijawab "tidak ditemukan" agar keberadaan data tidak bocor.
 */
export async function assertCanViewStudent(
  db: Db,
  auth: AuthContext,
  studentId: string,
): Promise<StudentRow> {
  const student = await academicRepository.findStudent(db, auth.schoolId, studentId);
  if (!student) throw new NotFoundError('Siswa tidak ditemukan');
  if (can(auth.roles, 'student:read')) return student;
  if (student.userId === auth.userId) return student;
  const own = await academicRepository.listOwnStudents(db, auth.schoolId, auth.userId);
  if (own.some((s) => s.id === student.id)) return student;
  throw new NotFoundError('Siswa tidak ditemukan');
}

/** Admin selalu boleh. Guru boleh bila wali kelas atau punya penugasan mengajar di kelas itu. */
export async function assertCanTeachClass(
  db: Db,
  auth: AuthContext,
  classId: string,
  subjectId?: string,
): Promise<void> {
  const klass = await academicRepository.findClass(db, auth.schoolId, classId);
  if (!klass) throw new NotFoundError('Kelas tidak ditemukan');
  if (can(auth.roles, 'school:manage')) return;
  if (subjectId === undefined && klass.homeroomUserId === auth.userId) return;
  if (await academicRepository.hasAssignment(db, auth.schoolId, auth.userId, classId, subjectId)) {
    return;
  }
  throw new ForbiddenError('Anda tidak mengajar di kelas ini');
}

/** Wali kelas yang bersangkutan, kepala sekolah, atau admin. */
export async function assertCanManageReports(
  db: Db,
  auth: AuthContext,
  classId: string,
): Promise<void> {
  const klass = await academicRepository.findClass(db, auth.schoolId, classId);
  if (!klass) throw new NotFoundError('Kelas tidak ditemukan');
  if (can(auth.roles, 'school:manage') || auth.roles.includes('principal')) return;
  if (klass.homeroomUserId === auth.userId) return;
  throw new ForbiddenError('Hanya wali kelas yang bersangkutan yang boleh mengelola rapor');
}

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CURRENT_ACADEMIC_YEAR } from '../../config/academic.js';
import type { Db } from '../../shared/db.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { academicRepository } from './academic.repository.js';
import { assertCanViewStudent } from './academic.service.js';

const UNIQUE_VIOLATION = '23505';

const classSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  gradeLevel: z.number().int(),
  academicYear: z.string(),
  homeroomName: z.string().nullable(),
  studentCount: z.number().int(),
});

const studentSchema = z.object({
  id: z.uuid(),
  classId: z.uuid().nullable(),
  nis: z.string(),
  fullName: z.string(),
  className: z.string().nullable(),
});

const idParams = z.object({ id: z.uuid() });

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === UNIQUE_VIOLATION;
}

export const academicRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    '/classes',
    {
      preHandler: needs('class:read'),
      schema: { tags: ['akademik'], summary: 'Daftar kelas', response: { 200: z.array(classSchema) } },
    },
    async (req) => academicRepository.listClasses(db, requireAuth(req).schoolId),
  );

  app.post(
    '/classes',
    {
      preHandler: needs('school:manage'),
      schema: {
        tags: ['akademik'],
        summary: 'Buat kelas',
        body: z.object({
          name: z.string().trim().min(1).max(50),
          gradeLevel: z.number().int().min(1).max(12),
        }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      try {
        const id = await academicRepository.createClass(db, auth.schoolId, {
          ...req.body,
          academicYear: CURRENT_ACADEMIC_YEAR,
        });
        await writeAudit(db, {
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          action: 'class.create',
          entity: 'class',
          entityId: id,
        });
        return reply.status(201).send({ id });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError('Nama kelas sudah dipakai');
        throw err;
      }
    },
  );

  app.get(
    '/classes/:id/students',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['akademik'],
        summary: 'Siswa dalam kelas',
        params: idParams,
        response: { 200: z.array(studentSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const klass = await academicRepository.findClass(db, auth.schoolId, req.params.id);
      if (!klass) throw new NotFoundError('Kelas tidak ditemukan');
      return academicRepository.listStudentsByClass(db, auth.schoolId, klass.id);
    },
  );

  app.post(
    '/students',
    {
      preHandler: needs('school:manage'),
      schema: {
        tags: ['akademik'],
        summary: 'Tambah siswa',
        body: z.object({
          nis: z.string().trim().min(1).max(30),
          fullName: z.string().trim().min(1).max(100),
          classId: z.uuid(),
        }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const klass = await academicRepository.findClass(db, auth.schoolId, req.body.classId);
      if (!klass) throw new NotFoundError('Kelas tidak ditemukan');
      try {
        const id = await academicRepository.createStudent(db, auth.schoolId, req.body);
        await writeAudit(db, {
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          action: 'student.create',
          entity: 'student',
          entityId: id,
        });
        return reply.status(201).send({ id });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError('NIS sudah dipakai');
        throw err;
      }
    },
  );

  app.get(
    '/subjects',
    {
      preHandler: authenticated,
      schema: {
        tags: ['akademik'],
        summary: 'Daftar mata pelajaran',
        response: { 200: z.array(z.object({ id: z.uuid(), name: z.string() })) },
      },
    },
    async (req) => academicRepository.listSubjects(db, requireAuth(req).schoolId),
  );

  /** Anak untuk wali, atau diri sendiri untuk siswa. Staf mendapat daftar kosong. */
  app.get(
    '/me/students',
    {
      preHandler: authenticated,
      schema: {
        tags: ['akademik'],
        summary: 'Siswa milik saya (anak atau diri sendiri)',
        response: { 200: z.array(studentSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      return academicRepository.listOwnStudents(db, auth.schoolId, auth.userId);
    },
  );

  app.get(
    '/students/:id',
    {
      preHandler: authenticated,
      schema: {
        tags: ['akademik'],
        summary: 'Detail siswa',
        params: idParams,
        response: { 200: studentSchema },
      },
    },
    async (req) => assertCanViewStudent(db, requireAuth(req), req.params.id),
  );
};

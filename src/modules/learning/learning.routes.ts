import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import { assertCanTeachClass, assertCanViewStudent } from '../academic/academic.service.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { learningRepository } from './learning.repository.js';

const assignmentSchema = z.object({
  id: z.uuid(),
  classId: z.uuid(),
  className: z.string(),
  subjectId: z.uuid(),
  subjectName: z.string(),
  title: z.string(),
  description: z.string(),
  dueDate: z.string(),
  submittedCount: z.number().int(),
  studentCount: z.number().int(),
});

const submissionLineSchema = z.object({
  studentId: z.uuid(),
  nis: z.string(),
  fullName: z.string(),
  content: z.string().nullable(),
  submittedAt: z.string().nullable(),
  score: z.number().nullable(),
  feedback: z.string().nullable(),
});

const studentAssignmentSchema = z.object({
  id: z.uuid(),
  subjectName: z.string(),
  title: z.string(),
  description: z.string(),
  dueDate: z.string(),
  content: z.string().nullable(),
  submittedAt: z.string().nullable(),
  score: z.number().nullable(),
  feedback: z.string().nullable(),
});

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const learningRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.post(
    '/assignments',
    {
      preHandler: needs('grade:write'),
      schema: {
        tags: ['tugas'],
        summary: 'Buat tugas atau PR untuk satu kelas dan mata pelajaran',
        body: z.object({
          classId: z.uuid(),
          subjectId: z.uuid(),
          title: z.string().trim().min(1).max(150),
          description: z.string().trim().max(2000).default(''),
          dueDate: z.iso.date(),
        }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const body = req.body;
      await assertCanTeachClass(db, auth, body.classId, body.subjectId);
      if (!(await academicRepository.findSubject(db, auth.schoolId, body.subjectId))) {
        throw new NotFoundError('Mata pelajaran tidak ditemukan');
      }
      const id = await learningRepository.create(db, auth.schoolId, { ...body, createdBy: auth.userId });
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'assignment.create', entity: 'assignment', entityId: id });
      return reply.status(201).send({ id });
    },
  );

  app.get(
    '/assignments',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['tugas'],
        summary: 'Daftar tugas satu kelas',
        querystring: z.object({ classId: z.uuid() }),
        response: { 200: z.array(assignmentSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId } = req.query;
      if (auth.roles.includes('principal')) {
        if (!(await academicRepository.findClass(db, auth.schoolId, classId))) throw new NotFoundError('Kelas tidak ditemukan');
      } else {
        await assertCanTeachClass(db, auth, classId);
      }
      return learningRepository.listForClass(db, auth.schoolId, classId);
    },
  );

  app.get(
    '/assignments/:id',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['tugas'],
        summary: 'Detail satu tugas',
        params: z.object({ id: z.uuid() }),
        response: { 200: assignmentSchema },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const assignment = await learningRepository.detail(db, auth.schoolId, req.params.id);
      if (!assignment) throw new NotFoundError('Tugas tidak ditemukan');
      if (!auth.roles.includes('principal')) {
        await assertCanTeachClass(db, auth, assignment.classId, assignment.subjectId);
      }
      return assignment;
    },
  );

  app.get(
    '/assignments/:id/submissions',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['tugas'],
        summary: 'Pengumpulan tugas per siswa',
        params: z.object({ id: z.uuid() }),
        response: { 200: z.array(submissionLineSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const assignment = await learningRepository.find(db, auth.schoolId, req.params.id);
      if (!assignment) throw new NotFoundError('Tugas tidak ditemukan');
      if (!auth.roles.includes('principal')) {
        await assertCanTeachClass(db, auth, assignment.classId, assignment.subjectId);
      }
      const rows = await learningRepository.listSubmissions(db, auth.schoolId, assignment.id);
      return rows.map((r) => ({ ...r, submittedAt: iso(r.submittedAt) }));
    },
  );

  app.put(
    '/assignments/:id/grade',
    {
      preHandler: needs('grade:write'),
      schema: {
        tags: ['tugas'],
        summary: 'Beri nilai dan umpan balik. Skor null menghapus nilai.',
        params: z.object({ id: z.uuid() }),
        body: z.object({
          studentId: z.uuid(),
          score: z.number().min(0).max(100).nullable(),
          feedback: z.string().trim().max(500).nullable().default(null),
        }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const assignment = await learningRepository.find(db, auth.schoolId, req.params.id);
      if (!assignment) throw new NotFoundError('Tugas tidak ditemukan');
      await assertCanTeachClass(db, auth, assignment.classId, assignment.subjectId);
      const { studentId, score, feedback } = req.body;
      const saved = await learningRepository.grade(db, auth.schoolId, assignment.id, studentId, score, feedback, auth.userId);
      if (!saved) throw new NotFoundError('Siswa tidak ada di kelas tugas ini');
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'assignment.grade', entity: 'assignment', entityId: assignment.id, metadata: { studentId } });
      return { ok: true as const };
    },
  );

  app.get(
    '/students/:id/assignments',
    {
      preHandler: authenticated,
      schema: {
        tags: ['tugas'],
        summary: 'Tugas dan status pengumpulan seorang siswa',
        params: z.object({ id: z.uuid() }),
        response: { 200: z.array(studentAssignmentSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const student = await assertCanViewStudent(db, auth, req.params.id);
      const rows = await learningRepository.listForStudent(db, auth.schoolId, student.id);
      return rows.map((r) => ({ ...r, submittedAt: iso(r.submittedAt) }));
    },
  );

  app.put(
    '/assignments/:id/submission',
    {
      preHandler: authenticated,
      schema: {
        tags: ['tugas'],
        summary: 'Kumpulkan tugas (oleh siswa atau walinya). Tidak bisa diubah setelah dinilai.',
        params: z.object({ id: z.uuid() }),
        body: z.object({ studentId: z.uuid(), content: z.string().trim().min(1).max(4000) }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const assignment = await learningRepository.find(db, auth.schoolId, req.params.id);
      if (!assignment) throw new NotFoundError('Tugas tidak ditemukan');
      const own = await academicRepository.listOwnStudents(db, auth.schoolId, auth.userId);
      const student = own.find((s) => s.id === req.body.studentId);
      if (!student || student.classId !== assignment.classId) throw new NotFoundError('Tugas tidak ditemukan');

      const saved = await learningRepository.submit(db, auth.schoolId, assignment.id, student.id, req.body.content, auth.userId);
      if (!saved) throw new ConflictError('Tugas ini sudah dinilai dan tidak bisa diubah');
      return { ok: true as const };
    },
  );
};

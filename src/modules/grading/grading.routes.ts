import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { AppError, NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import {
  assertCanManageReports,
  assertCanTeachClass,
  assertCanViewStudent,
} from '../academic/academic.service.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';
import { gradingRepository } from './grading.repository.js';
import { GRADE_COMPONENTS } from './grading.rules.js';
import { buildReportCard, groupClassGrades } from './grading.service.js';

const MAX_ENTRIES_PER_REQUEST = 600;

const componentSchema = z.enum(GRADE_COMPONENTS);
const termSchema = z.string().trim().min(1).max(30);
const scoresSchema = z.object({
  harian: z.number().optional(),
  uts: z.number().optional(),
  uas: z.number().optional(),
});

const reportSchema = z.object({
  term: z.string(),
  status: z.enum(['draft', 'published']),
  template: z.object({ id: z.enum(['A', 'B']), name: z.string(), style: z.enum(['deskriptif', 'angka']) }),
  subjects: z.array(
    z.object({
      subjectId: z.uuid(),
      subjectName: z.string(),
      scores: scoresSchema,
      finalScore: z.number().nullable(),
      label: z.string().nullable(),
      description: z.string().nullable(),
    }),
  ),
  attendance: z.object({ hadir: z.number(), izin: z.number(), sakit: z.number(), alpa: z.number() }),
  homeroomNote: z.string().nullable(),
  complete: z.boolean(),
});

export const gradingRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    '/grades',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['nilai'],
        summary: 'Buku nilai satu kelas dan satu mata pelajaran',
        querystring: z.object({ classId: z.uuid(), subjectId: z.uuid(), term: termSchema }),
        response: {
          200: z.array(
            z.object({
              studentId: z.uuid(),
              nis: z.string(),
              fullName: z.string(),
              scores: scoresSchema,
              finalScore: z.number().nullable(),
            }),
          ),
        },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId, subjectId, term } = req.query;
      if (!auth.roles.includes('principal')) await assertCanTeachClass(db, auth, classId, subjectId);
      else if (!(await academicRepository.findClass(db, auth.schoolId, classId))) {
        throw new NotFoundError('Kelas tidak ditemukan');
      }
      if (!(await academicRepository.findSubject(db, auth.schoolId, subjectId))) {
        throw new NotFoundError('Mata pelajaran tidak ditemukan');
      }
      const cells = await gradingRepository.listForClass(db, auth.schoolId, classId, subjectId, term);
      return groupClassGrades(cells);
    },
  );

  app.put(
    '/grades',
    {
      preHandler: needs('grade:write'),
      schema: {
        tags: ['nilai'],
        summary: 'Simpan nilai. Skor null mengosongkan nilai.',
        body: z.object({
          classId: z.uuid(),
          subjectId: z.uuid(),
          term: termSchema,
          entries: z
            .array(
              z.object({
                studentId: z.uuid(),
                component: componentSchema,
                score: z.number().min(0).max(100).nullable(),
              }),
            )
            .min(1)
            .max(MAX_ENTRIES_PER_REQUEST),
        }),
        response: { 200: z.object({ saved: z.number().int() }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId, subjectId, term, entries } = req.body;
      await assertCanTeachClass(db, auth, classId, subjectId);
      if (!(await academicRepository.findSubject(db, auth.schoolId, subjectId))) {
        throw new NotFoundError('Mata pelajaran tidak ditemukan');
      }
      const ids = [...new Set(entries.map((e) => e.studentId))];
      const valid = await gradingRepository.countStudentsInClass(db, auth.schoolId, classId, ids);
      if (valid !== ids.length) {
        throw new AppError(400, 'INVALID_STUDENT', 'Ada siswa yang bukan anggota kelas ini');
      }
      await db.tx((tx) => gradingRepository.save(tx, auth.schoolId, classId, subjectId, term, auth.userId, entries));
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'grades.save',
        entity: 'class',
        entityId: classId,
        metadata: { subjectId, term, count: entries.length },
      });
      return { saved: entries.length };
    },
  );

  app.get(
    '/students/:id/report',
    {
      preHandler: authenticated,
      schema: {
        tags: ['rapor'],
        summary: 'Rapor siswa. Wali dan siswa hanya melihat rapor yang sudah terbit.',
        params: z.object({ id: z.uuid() }),
        querystring: z.object({ term: termSchema }),
        response: { 200: reportSchema },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const student = await assertCanViewStudent(db, auth, req.params.id);
      const report = await buildReportCard(db, auth.schoolId, student.id, req.query.term);
      if (!can(auth.roles, 'student:read') && report.status !== 'published') {
        throw new NotFoundError('Rapor belum diterbitkan');
      }
      return report;
    },
  );

  app.put(
    '/students/:id/report-note',
    {
      preHandler: needs('report:note'),
      schema: {
        tags: ['rapor'],
        summary: 'Catatan wali kelas pada rapor',
        params: z.object({ id: z.uuid() }),
        body: z.object({ term: termSchema, note: z.string().trim().max(1000).nullable() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const student = await assertCanViewStudent(db, auth, req.params.id);
      if (!student.classId) throw new AppError(400, 'NO_CLASS', 'Siswa belum punya kelas');
      await assertCanManageReports(db, auth, student.classId);
      await gradingRepository.saveNote(db, auth.schoolId, student.id, req.body.term, req.body.note);
      return { ok: true as const };
    },
  );

  app.post(
    '/classes/:id/reports/publish',
    {
      preHandler: needs('report:publish'),
      schema: {
        tags: ['rapor'],
        summary: 'Terbitkan rapor satu kelas',
        params: z.object({ id: z.uuid() }),
        body: z.object({ term: termSchema }),
        response: { 200: z.object({ published: z.number().int() }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      await assertCanManageReports(db, auth, req.params.id);
      const published = await gradingRepository.publishClass(db, auth.schoolId, req.params.id, req.body.term);
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'report.publish',
        entity: 'class',
        entityId: req.params.id,
        metadata: { term: req.body.term, count: published },
      });
      return { published };
    },
  );
};

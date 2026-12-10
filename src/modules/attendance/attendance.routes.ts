import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { AppError } from '../../shared/errors.js';
import { assertCanTeachClass, assertCanViewStudent } from '../academic/academic.service.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { ATTENDANCE_STATUSES, attendanceRepository } from './attendance.repository.js';

const MAX_RECORDS_PER_REQUEST = 200;
const RECENT_DAYS = 30;

const statusSchema = z.enum(ATTENDANCE_STATUSES);
const dateSchema = z.iso.date();

const lineSchema = z.object({
  studentId: z.uuid(),
  nis: z.string(),
  fullName: z.string(),
  status: statusSchema.nullable(),
  note: z.string().nullable(),
});

export const attendanceRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get(
    '/attendance',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['absensi'],
        summary: 'Absensi satu kelas pada satu tanggal',
        querystring: z.object({ classId: z.uuid(), date: dateSchema }),
        response: { 200: z.array(lineSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId, date } = req.query;
      // Wali kelas, guru pengampu, atau admin; kepala sekolah boleh membaca.
      if (!auth.roles.includes('principal')) await assertCanTeachClass(db, auth, classId);
      return attendanceRepository.listForClassDate(db, auth.schoolId, classId, date);
    },
  );

  app.get(
    '/attendance/summary',
    {
      preHandler: needs('student:read'),
      schema: {
        tags: ['absensi'],
        summary: 'Rekap kehadiran seluruh kelas pada satu tanggal',
        querystring: z.object({ date: dateSchema }),
        response: {
          200: z.array(
            z.object({
              classId: z.uuid(),
              className: z.string(),
              total: z.number().int(),
              hadir: z.number().int(),
              izin: z.number().int(),
              sakit: z.number().int(),
              alpa: z.number().int(),
              belumDicatat: z.number().int(),
            }),
          ),
        },
      },
    },
    async (req) => attendanceRepository.classSummary(db, requireAuth(req).schoolId, req.query.date),
  );

  app.put(
    '/attendance',
    {
      preHandler: needs('attendance:write'),
      schema: {
        tags: ['absensi'],
        summary: 'Simpan absensi satu kelas',
        body: z.object({
          classId: z.uuid(),
          date: dateSchema,
          records: z
            .array(
              z.object({
                studentId: z.uuid(),
                status: statusSchema,
                note: z.string().trim().max(200).nullable().default(null),
              }),
            )
            .min(1)
            .max(MAX_RECORDS_PER_REQUEST),
        }),
        response: { 200: z.object({ saved: z.number().int() }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId, date, records } = req.body;
      await assertCanTeachClass(db, auth, classId);

      const ids = [...new Set(records.map((r) => r.studentId))];
      const valid = await attendanceRepository.countStudentsInClass(db, auth.schoolId, classId, ids);
      if (valid !== ids.length) {
        throw new AppError(400, 'INVALID_STUDENT', 'Ada siswa yang bukan anggota kelas ini');
      }

      await attendanceRepository.upsert(db, auth.schoolId, classId, date, auth.userId, records);
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'attendance.save',
        entity: 'class',
        entityId: classId,
        metadata: { date, count: records.length },
      });
      return { saved: records.length };
    },
  );

  app.get(
    '/students/:id/attendance',
    {
      preHandler: authenticated,
      schema: {
        tags: ['absensi'],
        summary: 'Rekap dan riwayat absensi seorang siswa',
        params: z.object({ id: z.uuid() }),
        response: {
          200: z.object({
            summary: z.object({ hadir: z.number(), izin: z.number(), sakit: z.number(), alpa: z.number() }),
            recent: z.array(z.object({ date: z.string(), status: statusSchema, note: z.string().nullable() })),
          }),
        },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const student = await assertCanViewStudent(db, auth, req.params.id);
      const [summary, recent] = await Promise.all([
        attendanceRepository.summaryForStudent(db, auth.schoolId, student.id),
        attendanceRepository.recentForStudent(db, auth.schoolId, student.id, RECENT_DAYS),
      ]);
      return { summary, recent };
    },
  );
};

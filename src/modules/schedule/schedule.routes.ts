import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { ConflictError, NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format jam HH:MM');

const entrySchema = z.object({
  id: z.uuid(),
  dayOfWeek: z.number().int().min(1).max(6),
  startTime: z.string(),
  endTime: z.string(),
  subjectId: z.uuid(),
  subjectName: z.string(),
  teacherName: z.string().nullable(),
});

interface EntryRow {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  subjectId: string;
  subjectName: string;
  teacherName: string | null;
}

export const scheduleRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  /** Staf boleh melihat jadwal kelas mana pun; wali dan siswa hanya kelas anaknya. */
  app.get(
    '/schedule',
    {
      preHandler: authenticated,
      schema: {
        tags: ['jadwal'],
        summary: 'Jadwal pelajaran satu kelas',
        querystring: z.object({ classId: z.uuid() }),
        response: { 200: z.array(entrySchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId } = req.query;
      if (can(auth.roles, 'student:read')) {
        if (!(await academicRepository.findClass(db, auth.schoolId, classId))) throw new NotFoundError('Kelas tidak ditemukan');
      } else {
        const own = await academicRepository.listOwnStudents(db, auth.schoolId, auth.userId);
        if (!own.some((s) => s.classId === classId)) throw new NotFoundError('Kelas tidak ditemukan');
      }
      const { rows } = await db.query<EntryRow>(
        `SELECT e.id, e.day_of_week AS "dayOfWeek",
                to_char(e.start_time, 'HH24:MI') AS "startTime", to_char(e.end_time, 'HH24:MI') AS "endTime",
                e.subject_id AS "subjectId", sub.name AS "subjectName", u.full_name AS "teacherName"
           FROM schedule_entries e
           JOIN subjects sub ON sub.id = e.subject_id
           LEFT JOIN users u ON u.id = e.teacher_user_id
          WHERE e.school_id = $1 AND e.class_id = $2
          ORDER BY e.day_of_week, e.start_time`,
        [auth.schoolId, classId],
      );
      return rows;
    },
  );

  app.post(
    '/schedule',
    {
      preHandler: needs('school:manage'),
      schema: {
        tags: ['jadwal'],
        summary: 'Tambah jam pelajaran. Ditolak bila bertabrakan dengan jam lain di kelas dan hari yang sama.',
        body: z
          .object({
            classId: z.uuid(),
            subjectId: z.uuid(),
            teacherUserId: z.uuid().nullable().default(null),
            dayOfWeek: z.number().int().min(1).max(6),
            startTime: timeSchema,
            endTime: timeSchema,
          })
          .refine((v) => v.endTime > v.startTime, { message: 'Jam selesai harus setelah jam mulai', path: ['endTime'] }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const b = req.body;
      if (!(await academicRepository.findClass(db, auth.schoolId, b.classId))) throw new NotFoundError('Kelas tidak ditemukan');
      if (!(await academicRepository.findSubject(db, auth.schoolId, b.subjectId))) throw new NotFoundError('Mata pelajaran tidak ditemukan');

      const id = await db.tx(async (tx) => {
        const clash = await tx.query(
          `SELECT 1 FROM schedule_entries
            WHERE class_id = $1 AND day_of_week = $2 AND start_time < $4::time AND end_time > $3::time`,
          [b.classId, b.dayOfWeek, b.startTime, b.endTime],
        );
        if (clash.rows.length > 0) throw new ConflictError('Jam ini bertabrakan dengan jam pelajaran lain');
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO schedule_entries (school_id, class_id, subject_id, teacher_user_id, day_of_week, start_time, end_time)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [auth.schoolId, b.classId, b.subjectId, b.teacherUserId, b.dayOfWeek, b.startTime, b.endTime],
        );
        const newId = rows[0]?.id;
        if (!newId) throw new Error('INSERT schedule_entries tidak mengembalikan baris');
        return newId;
      });
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'schedule.create', entity: 'class', entityId: b.classId });
      return reply.status(201).send({ id });
    },
  );

  app.delete(
    '/schedule/:id',
    {
      preHandler: needs('school:manage'),
      schema: {
        tags: ['jadwal'],
        summary: 'Hapus jam pelajaran',
        params: z.object({ id: z.uuid() }),
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const { rows } = await db.query('DELETE FROM schedule_entries WHERE id = $1 AND school_id = $2 RETURNING id', [req.params.id, auth.schoolId]);
      if (rows.length === 0) throw new NotFoundError('Jam pelajaran tidak ditemukan');
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'schedule.delete', entity: 'schedule_entry', entityId: req.params.id });
      return reply.status(204).send(null);
    },
  );
};

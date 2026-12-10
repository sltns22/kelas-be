import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { addDays, daysBetween, todayInSchool } from '../../config/academic.js';
import type { Db } from '../../shared/db.js';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import { assertCanManageReports } from '../academic/academic.service.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, requireAuth } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';
import { leaveRepository, type LeaveRow, type LeaveStatus } from './leave.repository.js';

const MAX_RANGE_DAYS = 14;
const MAX_PAST_DAYS = 30;
const MAX_FUTURE_DAYS = 60;

const leaveSchema = z.object({
  id: z.uuid(),
  studentId: z.uuid(),
  studentName: z.string(),
  className: z.string().nullable(),
  dateFrom: z.string(),
  dateTo: z.string(),
  type: z.enum(['izin', 'sakit']),
  reason: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']),
  decisionNote: z.string().nullable(),
  requestedByName: z.string().nullable(),
  createdAt: z.string(),
});

const toDto = (row: LeaveRow) => ({ ...row, createdAt: row.createdAt.toISOString() });

export const leaveRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.post(
    '/leave-requests',
    {
      preHandler: authenticated,
      schema: {
        tags: ['izin'],
        summary: 'Ajukan izin atau sakit untuk anak (oleh wali) atau diri sendiri (siswa)',
        body: z.object({
          studentId: z.uuid(),
          dateFrom: z.iso.date(),
          dateTo: z.iso.date(),
          type: z.enum(['izin', 'sakit']),
          reason: z.string().trim().min(3).max(300),
        }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const body = req.body;

      // Hanya wali atau siswa yang bersangkutan, bukan staf atas nama orang lain.
      const own = await academicRepository.listOwnStudents(db, auth.schoolId, auth.userId);
      if (!own.some((s) => s.id === body.studentId)) throw new NotFoundError('Siswa tidak ditemukan');

      const today = todayInSchool();
      if (body.dateTo < body.dateFrom) throw new AppError(400, 'INVALID_RANGE', 'Tanggal selesai sebelum tanggal mulai');
      if (daysBetween(body.dateFrom, body.dateTo) + 1 > MAX_RANGE_DAYS) {
        throw new AppError(400, 'RANGE_TOO_LONG', `Izin paling lama ${MAX_RANGE_DAYS} hari. Ajukan lagi bila perlu.`);
      }
      if (body.dateFrom < addDays(today, -MAX_PAST_DAYS) || body.dateTo > addDays(today, MAX_FUTURE_DAYS)) {
        throw new AppError(400, 'DATE_OUT_OF_RANGE', 'Tanggal terlalu jauh dari hari ini');
      }

      const id = await leaveRepository.create(db, auth.schoolId, { ...body, requestedBy: auth.userId });
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'leave.request',
        entity: 'leave_request',
        entityId: id,
      });
      return reply.status(201).send({ id });
    },
  );

  app.get(
    '/leave-requests',
    {
      preHandler: authenticated,
      schema: {
        tags: ['izin'],
        summary: 'Daftar izin. Wali melihat miliknya, wali kelas melihat kelasnya, admin dan kepala sekolah semuanya.',
        querystring: z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional() }),
        response: { 200: z.array(leaveSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const isStaffReviewer = can(auth.roles, 'report:publish') || can(auth.roles, 'school:manage');
      if (!isStaffReviewer) {
        const rows = await leaveRepository.listForOwner(db, auth.schoolId, auth.userId);
        return rows.map(toDto);
      }
      const seesAll = can(auth.roles, 'school:manage') || auth.roles.includes('principal');
      const status: LeaveStatus | undefined = req.query.status;
      const rows = await leaveRepository.listForStaff(db, auth.schoolId, auth.userId, seesAll, status);
      return rows.map(toDto);
    },
  );

  app.post(
    '/leave-requests/:id/decision',
    {
      preHandler: authenticated,
      schema: {
        tags: ['izin'],
        summary: 'Setujui atau tolak izin. Bila disetujui, absensi tercatat otomatis.',
        params: z.object({ id: z.uuid() }),
        body: z.object({
          decision: z.enum(['approved', 'rejected']),
          note: z.string().trim().max(300).nullable().default(null),
        }),
        response: { 200: z.object({ status: z.enum(['approved', 'rejected']) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const leave = await leaveRepository.find(db, auth.schoolId, req.params.id);
      if (!leave) throw new NotFoundError('Pengajuan tidak ditemukan');
      if (!leave.classId) throw new AppError(400, 'NO_CLASS', 'Siswa belum punya kelas');
      await assertCanManageReports(db, auth, leave.classId);

      const { decision, note } = req.body;
      await db.tx(async (tx) => {
        const changed = await leaveRepository.decide(tx, auth.schoolId, leave.id, decision, note, auth.userId);
        if (!changed) throw new ConflictError('Pengajuan ini sudah diputuskan');
        if (decision === 'approved') await leaveRepository.applyToAttendance(tx, auth.schoolId, leave, auth.userId);
      });
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: `leave.${decision}`,
        entity: 'leave_request',
        entityId: leave.id,
      });
      return { status: decision };
    },
  );
};

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import { writeAudit } from '../identity/audit.js';
import { needs, requireAuth } from '../identity/auth.guard.js';
import { MIN_PASSWORD_LENGTH } from '../identity/auth.routes.js';
import { hashPassword } from '../identity/password.js';
import { ROLES } from '../identity/permissions.js';
import { adminRepository } from './admin.repository.js';
import { importStudents, MAX_IMPORT_ROWS } from './student-import.js';

const UNIQUE_VIOLATION = '23505';
const MAX_CSV_CHARS = 200_000;

const roleSchema = z.enum(ROLES);
const loginIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(50)
  .regex(/^[a-z0-9._@-]+$/, 'Hanya huruf kecil, angka, titik, garis bawah, strip, dan @');
const passwordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(200);
const idParams = z.object({ id: z.uuid() });

const userSchema = z.object({
  id: z.uuid(),
  loginId: z.string(),
  fullName: z.string(),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  roles: z.array(roleSchema),
});

const importReportSchema = z.object({
  total: z.number().int(),
  valid: z.number().int(),
  invalid: z.number().int(),
  imported: z.number().int(),
  lines: z.array(
    z.object({ line: z.number().int(), nis: z.string(), fullName: z.string(), className: z.string(), error: z.string().nullable() }),
  ),
});

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === UNIQUE_VIOLATION;
}

export const adminRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  const adminOnly = { preHandler: needs('school:manage') };

  async function requireMember(schoolId: string, userId: string): Promise<string> {
    const membershipId = await adminRepository.membershipId(db, schoolId, userId);
    if (!membershipId) throw new NotFoundError('Pengguna tidak ditemukan');
    return membershipId;
  }

  // --- Pengguna ---------------------------------------------------------------

  app.get(
    '/admin/users',
    { ...adminOnly, schema: { tags: ['admin'], summary: 'Daftar pengguna sekolah', response: { 200: z.array(userSchema) } } },
    async (req) => adminRepository.listUsers(db, requireAuth(req).schoolId),
  );

  app.post(
    '/admin/users',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Buat akun. Pengguna wajib mengganti kata sandi saat masuk pertama kali.',
        body: z.object({ loginId: loginIdSchema, fullName: z.string().trim().min(1).max(100), password: passwordSchema, role: roleSchema }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const { loginId, fullName, password, role } = req.body;
      try {
        const id = await adminRepository.createUser(db, auth.schoolId, { loginId, fullName, role, passwordHash: await hashPassword(password) });
        await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'user.create', entity: 'user', entityId: id, metadata: { role } });
        return reply.status(201).send({ id });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError('ID pengguna sudah dipakai');
        throw err;
      }
    },
  );

  app.post(
    '/admin/users/:id/reset-password',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Atur ulang kata sandi. Semua sesi pengguna dicabut dan pengguna wajib menggantinya.',
        params: idParams,
        body: z.object({ password: passwordSchema }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      await requireMember(auth.schoolId, req.params.id);
      await adminRepository.setPassword(db, req.params.id, await hashPassword(req.body.password));
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'user.reset_password', entity: 'user', entityId: req.params.id });
      return { ok: true as const };
    },
  );

  app.patch(
    '/admin/users/:id',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Aktifkan atau nonaktifkan akun. Menonaktifkan mencabut semua sesinya.',
        params: idParams,
        body: z.object({ isActive: z.boolean() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      await requireMember(auth.schoolId, req.params.id);
      if (req.params.id === auth.userId && !req.body.isActive) {
        throw new AppError(400, 'SELF_DEACTIVATE', 'Anda tidak bisa menonaktifkan akun sendiri');
      }
      await adminRepository.setActive(db, req.params.id, req.body.isActive);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: req.body.isActive ? 'user.activate' : 'user.deactivate', entity: 'user', entityId: req.params.id });
      return { ok: true as const };
    },
  );

  app.post(
    '/admin/users/:id/roles',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Tambah peran',
        params: idParams,
        body: z.object({ role: roleSchema }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const membershipId = await requireMember(auth.schoolId, req.params.id);
      await adminRepository.addRole(db, membershipId, req.body.role);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'role.add', entity: 'user', entityId: req.params.id, metadata: { role: req.body.role } });
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/users/:id/roles/:role',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Cabut peran. Admin terakhir tidak bisa dicabut.',
        params: z.object({ id: z.uuid(), role: roleSchema }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const membershipId = await requireMember(auth.schoolId, req.params.id);
      if (req.params.role === 'school_admin' && (await adminRepository.countAdmins(db, auth.schoolId)) <= 1) {
        throw new AppError(400, 'LAST_ADMIN', 'Sekolah harus punya minimal satu admin');
      }
      await adminRepository.removeRole(db, membershipId, req.params.role);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'role.remove', entity: 'user', entityId: req.params.id, metadata: { role: req.params.role } });
      return { ok: true as const };
    },
  );

  // --- Akademik ---------------------------------------------------------------

  app.post(
    '/admin/subjects',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Tambah mata pelajaran',
        body: z.object({ name: z.string().trim().min(1).max(80) }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      try {
        const id = await adminRepository.createSubject(db, auth.schoolId, req.body.name);
        await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'subject.create', entity: 'subject', entityId: id });
        return reply.status(201).send({ id });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError('Mata pelajaran sudah ada');
        throw err;
      }
    },
  );

  app.put(
    '/admin/classes/:id/homeroom',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Tetapkan wali kelas. userId null menghapus wali kelas.',
        params: idParams,
        body: z.object({ userId: z.uuid().nullable() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { userId } = req.body;
      if (userId && !(await adminRepository.hasRole(db, auth.schoolId, userId, ['homeroom_teacher']))) {
        throw new AppError(400, 'NOT_HOMEROOM', 'Pengguna ini belum berperan Wali kelas');
      }
      if (!(await adminRepository.setHomeroom(db, auth.schoolId, req.params.id, userId))) throw new NotFoundError('Kelas tidak ditemukan');
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'class.homeroom', entity: 'class', entityId: req.params.id });
      return { ok: true as const };
    },
  );

  app.get(
    '/admin/teaching-assignments',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Penugasan guru per kelas dan mata pelajaran',
        response: {
          200: z.array(
            z.object({
              classId: z.uuid(),
              className: z.string(),
              subjectId: z.uuid(),
              subjectName: z.string(),
              teacherUserId: z.uuid(),
              teacherName: z.string(),
            }),
          ),
        },
      },
    },
    async (req) => adminRepository.listAssignments(db, requireAuth(req).schoolId),
  );

  app.put(
    '/admin/teaching-assignments',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Tugaskan guru mengajar satu mata pelajaran di satu kelas',
        body: z.object({ classId: z.uuid(), subjectId: z.uuid(), teacherUserId: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { classId, subjectId, teacherUserId } = req.body;
      if (!(await academicRepository.findClass(db, auth.schoolId, classId))) throw new NotFoundError('Kelas tidak ditemukan');
      if (!(await academicRepository.findSubject(db, auth.schoolId, subjectId))) throw new NotFoundError('Mata pelajaran tidak ditemukan');
      if (!(await adminRepository.hasRole(db, auth.schoolId, teacherUserId, ['teacher', 'homeroom_teacher']))) {
        throw new AppError(400, 'NOT_TEACHER', 'Pengguna ini bukan guru');
      }
      await adminRepository.upsertAssignment(db, auth.schoolId, classId, subjectId, teacherUserId);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'assignment.set', entity: 'class', entityId: classId, metadata: { subjectId, teacherUserId } });
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/teaching-assignments',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Hapus penugasan guru',
        querystring: z.object({ classId: z.uuid(), subjectId: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await adminRepository.removeAssignment(db, auth.schoolId, req.query.classId, req.query.subjectId))) {
        throw new NotFoundError('Penugasan tidak ditemukan');
      }
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'assignment.remove', entity: 'class', entityId: req.query.classId });
      return { ok: true as const };
    },
  );

  // --- Siswa dan wali ---------------------------------------------------------

  app.patch(
    '/admin/students/:id',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Ubah nama, pindah kelas, atau nonaktifkan siswa',
        params: idParams,
        body: z.object({ fullName: z.string().trim().min(1).max(100).optional(), classId: z.uuid().optional(), isActive: z.boolean().optional() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      if (req.body.classId && !(await academicRepository.findClass(db, auth.schoolId, req.body.classId))) {
        throw new NotFoundError('Kelas tidak ditemukan');
      }
      if (!(await adminRepository.patchStudent(db, auth.schoolId, req.params.id, req.body))) throw new NotFoundError('Siswa tidak ditemukan');
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'student.update', entity: 'student', entityId: req.params.id });
      return { ok: true as const };
    },
  );

  const guardianSchema = z.object({ userId: z.uuid(), fullName: z.string(), loginId: z.string(), relation: z.string() });

  app.get(
    '/admin/students/:id/guardians',
    { ...adminOnly, schema: { tags: ['admin'], summary: 'Wali seorang siswa', params: idParams, response: { 200: z.array(guardianSchema) } } },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await academicRepository.findStudent(db, auth.schoolId, req.params.id))) throw new NotFoundError('Siswa tidak ditemukan');
      return adminRepository.listGuardians(db, auth.schoolId, req.params.id);
    },
  );

  app.post(
    '/admin/students/:id/guardians',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Hubungkan akun wali dengan siswa',
        params: idParams,
        body: z.object({ userId: z.uuid(), relation: z.string().trim().min(1).max(30).default('wali') }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await academicRepository.findStudent(db, auth.schoolId, req.params.id))) throw new NotFoundError('Siswa tidak ditemukan');
      if (!(await adminRepository.hasRole(db, auth.schoolId, req.body.userId, ['guardian']))) {
        throw new AppError(400, 'NOT_GUARDIAN', 'Pengguna ini belum berperan Orang tua/wali');
      }
      await adminRepository.addGuardian(db, req.params.id, req.body.userId, req.body.relation);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'guardian.link', entity: 'student', entityId: req.params.id, metadata: { userId: req.body.userId } });
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/students/:id/guardians/:userId',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: 'Putuskan hubungan wali dengan siswa',
        params: z.object({ id: z.uuid(), userId: z.uuid() }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await academicRepository.findStudent(db, auth.schoolId, req.params.id))) throw new NotFoundError('Siswa tidak ditemukan');
      await adminRepository.removeGuardian(db, req.params.id, req.params.userId);
      await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'guardian.unlink', entity: 'student', entityId: req.params.id, metadata: { userId: req.params.userId } });
      return { ok: true as const };
    },
  );

  app.post(
    '/admin/students/import',
    {
      ...adminOnly,
      schema: {
        tags: ['admin'],
        summary: `Impor siswa dari CSV (kolom: nis, nama, kelas; paling banyak ${MAX_IMPORT_ROWS} baris). apply=false hanya pratinjau.`,
        body: z.object({ csv: z.string().min(1).max(MAX_CSV_CHARS), apply: z.boolean() }),
        response: { 200: importReportSchema },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const report = await importStudents(db, auth.schoolId, req.body.csv, req.body.apply);
      if (req.body.apply) {
        await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action: 'student.import', entity: 'student', metadata: { imported: report.imported, invalid: report.invalid } });
      }
      return report;
    },
  );
};

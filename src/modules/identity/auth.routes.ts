import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CURRENT_TERM } from '../../config/academic.js';
import type { Env } from '../../config/env.js';
import type { Db } from '../../shared/db.js';
import { AppError, UnauthorizedError } from '../../shared/errors.js';
import { writeAudit } from './audit.js';
import { requireAuth, sessionOnly } from './auth.guard.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { ROLES } from './permissions.js';
import {
  createSession,
  findSession,
  hashToken,
  revokeSession,
  SESSION_COOKIE,
  SESSION_TTL_HOURS,
} from './session.service.js';

const LOGIN_RATE_WINDOW = '1 minute';
export const MIN_PASSWORD_LENGTH = 10;
const INVALID_LOGIN = 'ID atau kata sandi salah';

const meSchema = z.object({
  userId: z.uuid(),
  fullName: z.string(),
  schoolId: z.uuid(),
  schoolName: z.string(),
  reportTemplate: z.enum(['A', 'B']),
  term: z.string(),
  roles: z.array(z.enum(ROLES)),
  mustChangePassword: z.boolean(),
});

interface UserRow {
  id: string;
  password_hash: string;
  is_active: boolean;
}

export const authRoutes: FastifyPluginAsyncZod<{ db: Db; env: Env }> = async (app, { db, env }) => {
  async function describeMe(auth: ReturnType<typeof requireAuth>) {
    const { rows } = await db.query<{ name: string; report_template: 'A' | 'B' }>(
      'SELECT name, report_template FROM schools WHERE id = $1',
      [auth.schoolId],
    );
    const school = rows[0];
    if (!school) throw new UnauthorizedError();
    return {
      userId: auth.userId,
      fullName: auth.fullName,
      schoolId: auth.schoolId,
      schoolName: school.name,
      reportTemplate: school.report_template,
      term: CURRENT_TERM,
      roles: auth.roles,
      mustChangePassword: auth.mustChangePassword,
    };
  }

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: env.LOGIN_RATE_LIMIT_MAX, timeWindow: LOGIN_RATE_WINDOW } },
      schema: {
        tags: ['auth'],
        summary: 'Masuk',
        body: z.object({
          loginId: z.string().trim().toLowerCase().min(1).max(100),
          password: z.string().min(1).max(200),
        }),
        response: { 200: meSchema },
      },
    },
    async (req, reply) => {
      const { loginId, password } = req.body;
      const { rows } = await db.query<UserRow>(
        'SELECT id, password_hash, is_active FROM users WHERE login_id = $1',
        [loginId],
      );
      const user = rows[0];

      const passwordOk = user
        ? await verifyPassword(user.password_hash, password)
        : await verifyAgainstDummy(password);

      if (!user || !user.is_active || !passwordOk) {
        await writeAudit(db, {
          schoolId: null,
          actorUserId: user?.id ?? null,
          action: 'login.failed',
          entity: 'user',
          metadata: { ip: req.ip },
        });
        throw new UnauthorizedError(INVALID_LOGIN);
      }

      const membership = await db.query<{ school_id: string }>(
        `SELECT school_id FROM school_memberships
          WHERE user_id = $1 AND status = 'active' ORDER BY created_at LIMIT 1`,
        [user.id],
      );
      const schoolId = membership.rows[0]?.school_id;
      if (!schoolId) throw new UnauthorizedError(INVALID_LOGIN);

      const token = await createSession(db, {
        userId: user.id,
        schoolId,
        ip: req.ip,
        userAgent: req.headers['user-agent'],
      });
      void reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: env.COOKIE_SECURE,
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_TTL_HOURS * 3600,
      });
      await writeAudit(db, {
        schoolId,
        actorUserId: user.id,
        action: 'login.success',
        entity: 'user',
        entityId: user.id,
      });

      // Konteks yang sama persis dengan yang dipakai permintaan berikutnya.
      const auth = await findSession(db, token);
      if (!auth) throw new UnauthorizedError(INVALID_LOGIN);
      return describeMe(auth);
    },
  );

  app.post(
    '/auth/logout',
    {
      schema: { tags: ['auth'], summary: 'Keluar', response: { 204: z.null() } },
    },
    async (req, reply) => {
      const token = req.cookies[SESSION_COOKIE];
      if (token) await revokeSession(db, token);
      void reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/auth/me',
    {
      preHandler: sessionOnly,
      schema: { tags: ['auth'], summary: 'Pengguna saat ini', response: { 200: meSchema } },
    },
    async (req) => describeMe(requireAuth(req)),
  );

  app.post(
    '/auth/change-password',
    {
      preHandler: sessionOnly,
      config: { rateLimit: { max: env.LOGIN_RATE_LIMIT_MAX, timeWindow: LOGIN_RATE_WINDOW } },
      schema: {
        tags: ['auth'],
        summary: 'Ganti kata sandi sendiri. Sesi lain dicabut.',
        body: z.object({
          currentPassword: z.string().min(1).max(200),
          newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(200),
        }),
        response: { 200: meSchema },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { currentPassword, newPassword } = req.body;
      if (newPassword === currentPassword) {
        throw new AppError(400, 'SAME_PASSWORD', 'Kata sandi baru harus berbeda dari yang lama');
      }
      const { rows } = await db.query<{ password_hash: string; login_id: string }>(
        'SELECT password_hash, login_id FROM users WHERE id = $1',
        [auth.userId],
      );
      const user = rows[0];
      if (!user || !(await verifyPassword(user.password_hash, currentPassword))) {
        throw new AppError(400, 'WRONG_PASSWORD', 'Kata sandi lama salah');
      }
      if (newPassword.toLowerCase().includes(user.login_id)) {
        throw new AppError(400, 'WEAK_PASSWORD', 'Kata sandi tidak boleh memuat ID pengguna');
      }

      await db.query(
        'UPDATE users SET password_hash = $2, must_change_password = false, updated_at = now() WHERE id = $1',
        [auth.userId, await hashPassword(newPassword)],
      );
      const current = req.cookies[SESSION_COOKIE];
      await db.query(
        `UPDATE sessions SET revoked_at = now()
          WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
        [auth.userId, current ? hashToken(current) : ''],
      );
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'password.change',
        entity: 'user',
        entityId: auth.userId,
      });
      return describeMe({ ...auth, mustChangePassword: false });
    },
  );
};

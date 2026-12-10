import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from '../../shared/db.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../../shared/errors.js';
import { can, type Permission } from './permissions.js';
import { findSession, SESSION_COOKIE, type AuthContext } from './session.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Mengisi request.auth dari cookie sesi, dan menolak permintaan ubah-data dari asal lain. */
export function registerAuth(app: FastifyInstance, db: Db): void {
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (req) => {
    if (!SAFE_METHODS.has(req.method)) assertSameOrigin(req);
    const token = req.cookies[SESSION_COOKIE];
    if (token) req.auth = await findSession(db, token);
  });
}

function assertSameOrigin(req: FastifyRequest): void {
  const origin = req.headers.origin;
  if (!origin) return;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    throw new ForbiddenError('Asal permintaan tidak valid');
  }
  if (host !== req.headers.host) throw new ForbiddenError('Asal permintaan tidak diizinkan');
}

/** Pengguna sudah masuk. Tidak memeriksa kewajiban ganti kata sandi. */
export function requireAuth(req: FastifyRequest): AuthContext {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

function requireReadyAuth(req: FastifyRequest): AuthContext {
  const auth = requireAuth(req);
  if (auth.mustChangePassword) {
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Anda harus mengganti kata sandi dulu');
  }
  return auth;
}

/** preHandler: sudah masuk, tanpa syarat lain. Dipakai /auth/me, ganti kata sandi, dan keluar. */
export async function sessionOnly(req: FastifyRequest): Promise<void> {
  requireAuth(req);
}

/** preHandler: sudah masuk dan tidak sedang wajib ganti kata sandi. */
export async function authenticated(req: FastifyRequest): Promise<void> {
  requireReadyAuth(req);
}

/** preHandler: pengguna harus punya izin tertentu. */
export function needs(permission: Permission) {
  return async (req: FastifyRequest): Promise<void> => {
    const auth = requireReadyAuth(req);
    if (!can(auth.roles, permission)) throw new ForbiddenError();
  };
}

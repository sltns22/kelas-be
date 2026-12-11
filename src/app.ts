import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import Fastify from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { Env } from './config/env.js';
import { academicRoutes } from './modules/academic/academic.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { announcementRoutes } from './modules/announcement/announcement.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { gradingRoutes } from './modules/grading/grading.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { leaveRoutes } from './modules/leave/leave.routes.js';
import { learningRoutes } from './modules/learning/learning.routes.js';
import { scheduleRoutes } from './modules/schedule/schedule.routes.js';
import { siteAdminRoutes } from './modules/site/site.admin.routes.js';
import { sitePublicRoutes } from './modules/site/site.public.routes.js';
import { registerAuth } from './modules/identity/auth.guard.js';
import { authRoutes } from './modules/identity/auth.routes.js';
import { createDb, type Db } from './shared/db.js';
import { registerErrorHandler } from './shared/error-handler.js';
import { hasInternalKey } from './shared/internal-key.js';

export interface AppDeps {
  /** Untuk pengujian. Bila kosong, pool PostgreSQL dibuat dari DATABASE_URL. */
  db?: Db;
}

const GLOBAL_RATE_LIMIT = { max: 300, timeWindow: '1 minute' } as const;
const BODY_LIMIT_BYTES = 1_048_576;

export async function buildApp(env: Env, deps: AppDeps = {}) {
  const app = Fastify({
    trustProxy: env.TRUST_PROXY,
    bodyLimit: BODY_LIMIT_BYTES,
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
  });

  const ownsDb = deps.db === undefined;
  const db = deps.db ?? createDb(env.DATABASE_URL);
  if (ownsDb) app.addHook('onClose', async () => db.end());

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);

  await app.register(helmet);
  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(rateLimit, {
    ...GLOBAL_RATE_LIMIT,
    // Server website memanggil API dari satu alamat. Tanpa pengecualian ini semua pengunjung
    // berbagi satu jatah dan website menampilkan galat saat ramai.
    allowList: (req) => hasInternalKey(req, env.INTERNAL_API_KEY),
  });
  await app.register(swagger, {
    openapi: { info: { title: 'KELAS API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
  });

  registerAuth(app, db);

  await app.register(healthRoutes, { prefix: '/api', db });
  await app.register(authRoutes, { prefix: '/api', db, env });
  await app.register(academicRoutes, { prefix: '/api', db });
  await app.register(attendanceRoutes, { prefix: '/api', db });
  await app.register(gradingRoutes, { prefix: '/api', db });
  await app.register(announcementRoutes, { prefix: '/api', db });
  await app.register(leaveRoutes, { prefix: '/api', db });
  await app.register(learningRoutes, { prefix: '/api', db });
  await app.register(scheduleRoutes, { prefix: '/api', db });
  await app.register(adminRoutes, { prefix: '/api', db });
  await app.register(siteAdminRoutes, { prefix: '/api', db, env });
  await app.register(sitePublicRoutes, { prefix: '/api', db, env });

  return app;
}

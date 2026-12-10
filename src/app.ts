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
import { healthRoutes } from './modules/health/health.routes.js';
import { createDb, type Db } from './shared/db.js';
import { registerErrorHandler } from './shared/error-handler.js';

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
  await app.register(rateLimit, GLOBAL_RATE_LIMIT);
  await app.register(swagger, {
    openapi: { info: { title: 'KELAS API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
  });

  await app.register(healthRoutes, { prefix: '/api', db });

  return app;
}

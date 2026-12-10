import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { AppError } from '../../shared/errors.js';

export const healthRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  // Liveness: proses hidup. Tanpa akses database.
  app.get(
    '/health',
    {
      schema: {
        tags: ['sistem'],
        summary: 'Cek proses hidup',
        response: { 200: z.object({ status: z.literal('ok') }) },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  // Readiness: siap melayani, termasuk database.
  app.get(
    '/ready',
    {
      schema: {
        tags: ['sistem'],
        summary: 'Cek siap melayani',
        response: { 200: z.object({ status: z.literal('ready') }) },
      },
    },
    async (req) => {
      try {
        await db.query('select 1');
      } catch (err) {
        req.log.error({ err }, 'database tidak siap');
        throw new AppError(503, 'UNAVAILABLE', 'Layanan belum siap');
      }
      return { status: 'ready' as const };
    },
  );
};

import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from './errors.js';

/** Bentuk galat tunggal untuk seluruh API: { error: { code, message, requestId } }. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setNotFoundHandler((req, reply) =>
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'Alamat tidak ditemukan', requestId: req.id },
    }),
  );

  app.setErrorHandler((err: unknown, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Input tidak valid',
          details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
          requestId: req.id,
        },
      });
    }

    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: { code: err.code, message: err.message, requestId: req.id },
      });
    }

    // Galat klien dari Fastify sendiri (JSON rusak, badan terlalu besar, dan sebagainya).
    const status = (err as { statusCode?: unknown }).statusCode;
    if (status === 429) {
      return reply.status(429).send({
        error: {
          code: 'RATE_LIMITED',
          message: 'Terlalu banyak permintaan, coba lagi nanti',
          requestId: req.id,
        },
      });
    }
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.status(status).send({
        error: { code: 'BAD_REQUEST', message: 'Permintaan tidak valid', requestId: req.id },
      });
    }

    // Bug atau gangguan: catat lengkap di log, jangan bocorkan rincian ke klien.
    req.log.error({ err }, 'kesalahan tidak terduga');
    return reply.status(500).send({
      error: { code: 'INTERNAL', message: 'Terjadi kesalahan pada server', requestId: req.id },
    });
  });
}

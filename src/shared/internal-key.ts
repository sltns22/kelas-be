import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

export const INTERNAL_KEY_HEADER = 'x-internal-key';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Benar bila permintaan membawa kunci internal yang sama dengan konfigurasi.
 * Dibandingkan dengan cara yang tidak membocorkan panjang atau isi lewat waktu respons.
 */
export function hasInternalKey(req: FastifyRequest, expected: string | undefined): boolean {
  if (!expected) return false;
  const given = req.headers[INTERNAL_KEY_HEADER];
  if (typeof given !== 'string' || given === '') return false;
  return timingSafeEqual(digest(given), digest(expected));
}

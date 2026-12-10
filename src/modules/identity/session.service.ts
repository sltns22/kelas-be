import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../../shared/db.js';
import type { Role } from './permissions.js';

export const SESSION_COOKIE = 'kelas_sid';
export const SESSION_TTL_HOURS = 8;

export interface AuthContext {
  userId: string;
  fullName: string;
  schoolId: string;
  roles: Role[];
  mustChangePassword: boolean;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface NewSession {
  userId: string;
  schoolId: string;
  ip: string;
  userAgent: string | undefined;
}

/** Mengembalikan token mentah untuk cookie. Basis data hanya menyimpan hash-nya. */
export async function createSession(db: Db, input: NewSession): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, school_id, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4), $5, $6)`,
    [hashToken(token), input.userId, input.schoolId, SESSION_TTL_HOURS, input.ip, input.userAgent ?? null],
  );
  return token;
}

export async function revokeSession(db: Db, token: string): Promise<void> {
  await db.query('UPDATE sessions SET revoked_at = now() WHERE token_hash = $1', [hashToken(token)]);
}

interface SessionRow {
  user_id: string;
  school_id: string;
  full_name: string;
  must_change_password: boolean;
  roles: Role[];
}

/** Sesi hanya sah bila belum dicabut, belum kedaluwarsa, pengguna aktif, dan keanggotaan aktif. */
export async function findSession(db: Db, token: string): Promise<AuthContext | null> {
  const { rows } = await db.query<SessionRow>(
    `SELECT s.user_id, s.school_id, u.full_name, u.must_change_password,
            COALESCE(array_agg(ra.role_code) FILTER (WHERE ra.role_code IS NOT NULL), '{}') AS roles
       FROM sessions s
       JOIN users u ON u.id = s.user_id AND u.is_active
       JOIN school_memberships m
         ON m.user_id = s.user_id AND m.school_id = s.school_id AND m.status = 'active'
       LEFT JOIN role_assignments ra
         ON ra.membership_id = m.id
        AND ra.valid_from <= current_date
        AND (ra.valid_until IS NULL OR ra.valid_until >= current_date)
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
      GROUP BY s.user_id, s.school_id, u.full_name, u.must_change_password`,
    [hashToken(token)],
  );
  const row = rows[0];
  if (!row || row.roles.length === 0) return null;
  return {
    userId: row.user_id,
    schoolId: row.school_id,
    fullName: row.full_name,
    roles: row.roles,
    mustChangePassword: row.must_change_password,
  };
}

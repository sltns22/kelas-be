import type { Db } from '../../shared/db.js';

export interface AuditEntry {
  schoolId: string | null;
  actorUserId: string | null;
  action: string;
  entity: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}

/** Catatan audit. Jangan memasukkan kata sandi, token, atau data pribadi berlebihan ke metadata. */
export async function writeAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (school_id, actor_user_id, action, entity, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.schoolId,
      entry.actorUserId,
      entry.action,
      entry.entity,
      entry.entityId ?? null,
      JSON.stringify(entry.metadata ?? {}),
    ],
  );
}

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../shared/db.js';
import { NotFoundError } from '../../shared/errors.js';
import { academicRepository } from '../academic/academic.repository.js';
import { writeAudit } from '../identity/audit.js';
import { authenticated, needs, requireAuth } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';

const LIST_LIMIT = 50;

const announcementSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  body: z.string(),
  classId: z.uuid().nullable(),
  className: z.string().nullable(),
  authorName: z.string().nullable(),
  createdAt: z.string(),
});

function toDto(row: AnnouncementRow) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  classId: string | null;
  className: string | null;
  authorName: string | null;
  createdAt: Date;
}

const BASE_SELECT = `SELECT a.id, a.title, a.body, a.class_id AS "classId", c.name AS "className",
       u.full_name AS "authorName", a.created_at AS "createdAt"
  FROM announcements a
  LEFT JOIN classes c ON c.id = a.class_id
  LEFT JOIN users u ON u.id = a.created_by`;

export const announcementRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  /**
   * Staf melihat semua pengumuman sekolah. Wali dan siswa melihat pengumuman umum
   * dan pengumuman untuk kelas anaknya (atau kelasnya sendiri).
   */
  app.get(
    '/announcements',
    {
      preHandler: authenticated,
      schema: {
        tags: ['pengumuman'],
        summary: 'Daftar pengumuman',
        response: { 200: z.array(announcementSchema) },
      },
    },
    async (req) => {
      const auth = requireAuth(req);
      if (can(auth.roles, 'student:read')) {
        const { rows } = await db.query<AnnouncementRow>(
          `${BASE_SELECT} WHERE a.school_id = $1 ORDER BY a.created_at DESC LIMIT $2`,
          [auth.schoolId, LIST_LIMIT],
        );
        return rows.map(toDto);
      }
      const { rows } = await db.query<AnnouncementRow>(
        `${BASE_SELECT}
          WHERE a.school_id = $1
            AND (a.class_id IS NULL
                 OR a.class_id IN (
                      SELECT s.class_id FROM students s
                       WHERE s.school_id = $1 AND s.class_id IS NOT NULL
                         AND (s.user_id = $2
                              OR EXISTS (SELECT 1 FROM student_guardians g
                                          WHERE g.student_id = s.id AND g.guardian_user_id = $2))))
          ORDER BY a.created_at DESC LIMIT $3`,
        [auth.schoolId, auth.userId, LIST_LIMIT],
      );
      return rows.map(toDto);
    },
  );

  app.post(
    '/announcements',
    {
      preHandler: needs('announcement:write'),
      schema: {
        tags: ['pengumuman'],
        summary: 'Buat pengumuman. classId kosong berarti untuk seluruh sekolah.',
        body: z.object({
          title: z.string().trim().min(1).max(120),
          body: z.string().trim().min(1).max(2000),
          classId: z.uuid().nullable().default(null),
        }),
        response: { 201: z.object({ id: z.uuid() }) },
      },
    },
    async (req, reply) => {
      const auth = requireAuth(req);
      const { title, body, classId } = req.body;
      if (classId && !(await academicRepository.findClass(db, auth.schoolId, classId))) {
        throw new NotFoundError('Kelas tidak ditemukan');
      }
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO announcements (school_id, class_id, title, body, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [auth.schoolId, classId, title, body, auth.userId],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error('INSERT announcements tidak mengembalikan baris');
      await writeAudit(db, {
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        action: 'announcement.create',
        entity: 'announcement',
        entityId: id,
      });
      return reply.status(201).send({ id });
    },
  );
};

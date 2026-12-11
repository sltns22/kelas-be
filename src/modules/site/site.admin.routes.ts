import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Db } from '../../shared/db.js';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.js';
import { writeAudit } from '../identity/audit.js';
import { needs, requireAuth } from '../identity/auth.guard.js';
import { achievementDto, achievementSchema, albumPhotoSchema, albumSummarySchema, postDetailSchema, postDto, postSummarySchema, staffSchema } from './site.dto.js';
import { ALLOWED_MIME, inspectImage, MAX_UPLOAD_BYTES, readMedia, removeMedia, writeMedia } from './site.media.js';
import { siteRepository } from './site.repository.js';
import {
  achievementInputSchema,
  albumInputSchema,
  albumPhotosInputSchema,
  mediaRefSchema,
  pageInputSchema,
  pageSlugSchema,
  postInputSchema,
  SITE_PAGE_SLUGS,
  settingsInputSchema,
  staffInputSchema,
} from './site.schemas.js';
import { uniqueSlug } from './site.util.js';

const UNIQUE_VIOLATION = '23505';
const idParams = z.object({ id: z.uuid() });
const okSchema = z.object({ ok: z.literal(true) });

const mediaItemSchema = mediaRefSchema.extend({ sizeBytes: z.number().int(), createdAt: z.string() });

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === UNIQUE_VIOLATION;
}

export const siteAdminRoutes: FastifyPluginAsyncZod<{ db: Db; env: Env }> = async (app, { db, env }) => {
  const guard = { preHandler: needs('site:manage') };
  const tag = ['situs-web'];

  /** Semua id gambar yang dikirim harus milik sekolah ini. */
  async function assertOwnedMedia(schoolId: string, ids: (string | null)[]): Promise<void> {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))];
    if (unique.length === 0) return;
    if ((await siteRepository.countOwnedMedia(db, schoolId, unique)) !== unique.length) {
      throw new AppError(400, 'INVALID_MEDIA', 'Ada gambar yang tidak ditemukan');
    }
  }

  async function audit(req: Parameters<typeof requireAuth>[0], action: string, entity: string, entityId?: string) {
    const auth = requireAuth(req);
    await writeAudit(db, { schoolId: auth.schoolId, actorUserId: auth.userId, action, entity, ...(entityId ? { entityId } : {}) });
  }

  // --- Gambar ----------------------------------------------------------------
  // Isi berkas dikirim apa adanya (bukan multipart). Peramban memperkecil gambar dulu.

  await app.register(async (instance) => {
    const upload = instance.withTypeProvider<ZodTypeProvider>();
    for (const mime of ALLOWED_MIME) {
      upload.addContentTypeParser(mime, { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES }, (_req, body, done) => done(null, body));
    }
    upload.post(
      '/admin/site/media',
      {
        ...guard,
        bodyLimit: MAX_UPLOAD_BYTES,
        schema: {
          tags: tag,
          summary: 'Unggah satu gambar (JPEG, PNG, atau WebP, paling besar 4 MB). Isi berkas dikirim sebagai badan permintaan.',
          querystring: z.object({ alt: z.string().trim().max(200).default('') }),
          response: { 201: mediaRefSchema },
        },
      },
      async (req, reply) => {
        const auth = requireAuth(req);
        const data = req.body;
        if (!Buffer.isBuffer(data)) throw new AppError(415, 'UNSUPPORTED_MEDIA', 'Kirim berkas gambar JPEG, PNG, atau WebP');
        const info = inspectImage(data);
        if (!info) throw new AppError(400, 'INVALID_IMAGE', 'Berkas bukan gambar JPEG, PNG, atau WebP yang valid');

        const alt = req.query.alt;
        const id = await siteRepository.insertMedia(db, auth.schoolId, {
          mime: info.mime, sizeBytes: data.length, width: info.width, height: info.height, alt, createdBy: auth.userId,
        });
        try {
          await writeMedia(env.MEDIA_DIR, auth.schoolId, id, info.mime, data);
        } catch (err) {
          await siteRepository.deleteMediaRow(db, auth.schoolId, id);
          throw err;
        }
        await audit(req, 'site.media.upload', 'media', id);
        return reply.status(201).send({ id, alt, width: info.width, height: info.height });
      },
    );
  });

  app.get(
    '/admin/site/media',
    { ...guard, schema: { tags: tag, summary: 'Gambar yang sudah diunggah (100 terbaru)', response: { 200: z.array(mediaItemSchema) } } },
    async (req) => {
      const rows = await siteRepository.listMedia(db, requireAuth(req).schoolId);
      return rows.map((m) => ({ id: m.id, alt: m.alt, width: m.width, height: m.height, sizeBytes: m.sizeBytes, createdAt: m.createdAt.toISOString() }));
    },
  );

  app.get(
    '/admin/site/media/:id/file',
    { ...guard, schema: { tags: tag, summary: 'Isi gambar untuk pratinjau admin, termasuk yang belum terbit', params: idParams } },
    async (req, reply) => {
      const auth = requireAuth(req);
      const media = await siteRepository.findMedia(db, auth.schoolId, req.params.id);
      if (!media) throw new NotFoundError('Gambar tidak ditemukan');
      const data = await readMedia(env.MEDIA_DIR, media.schoolId, media.id, media.mime);
      return reply.header('Content-Type', media.mime).header('Cache-Control', 'private, max-age=300').send(data);
    },
  );

  app.put(
    '/admin/site/media/:id',
    {
      ...guard,
      schema: { tags: tag, summary: 'Ubah teks alternatif gambar', params: idParams, body: z.object({ alt: z.string().trim().max(200) }), response: { 200: okSchema } },
    },
    async (req) => {
      const auth = requireAuth(req);
      const { rows } = await db.query('UPDATE media SET alt = $3 WHERE id = $1 AND school_id = $2 RETURNING id', [req.params.id, auth.schoolId, req.body.alt]);
      if (rows.length === 0) throw new NotFoundError('Gambar tidak ditemukan');
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/site/media/:id',
    { ...guard, schema: { tags: tag, summary: 'Hapus gambar. Konten yang memakainya kehilangan gambar itu.', params: idParams, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      const media = await siteRepository.deleteMediaRow(db, auth.schoolId, req.params.id);
      if (!media) throw new NotFoundError('Gambar tidak ditemukan');
      await removeMedia(env.MEDIA_DIR, media.schoolId, media.id, media.mime);
      await audit(req, 'site.media.delete', 'media', media.id);
      return { ok: true as const };
    },
  );

  // --- Pengaturan dan halaman ------------------------------------------------

  const settingsOutSchema = settingsInputSchema.extend({ heroMedia: mediaRefSchema.nullable() });

  app.get(
    '/admin/site/settings',
    { ...guard, schema: { tags: tag, summary: 'Pengaturan website', response: { 200: settingsOutSchema } } },
    async (req) => siteRepository.getSettings(db, requireAuth(req).schoolId),
  );

  app.put(
    '/admin/site/settings',
    { ...guard, schema: { tags: tag, summary: 'Simpan pengaturan website', body: settingsInputSchema, response: { 200: settingsOutSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.heroMediaId]);
      await siteRepository.saveSettings(db, auth.schoolId, req.body);
      await audit(req, 'site.settings.save', 'site_settings');
      return siteRepository.getSettings(db, auth.schoolId);
    },
  );

  const pageOutSchema = z.object({ slug: pageSlugSchema, title: z.string(), body: z.string(), updatedAt: z.string().nullable() });

  app.get(
    '/admin/site/pages',
    { ...guard, schema: { tags: tag, summary: 'Halaman tetap: profil, visi dan misi, PPDB', response: { 200: z.array(pageOutSchema) } } },
    async (req) => {
      const auth = requireAuth(req);
      const pages = await Promise.all(SITE_PAGE_SLUGS.map((slug) => siteRepository.getPage(db, auth.schoolId, slug)));
      return pages.map((p, i) => ({ slug: SITE_PAGE_SLUGS[i] ?? 'profil', title: p.title, body: p.body, updatedAt: p.updatedAt ? p.updatedAt.toISOString() : null }));
    },
  );

  app.put(
    '/admin/site/pages/:slug',
    { ...guard, schema: { tags: tag, summary: 'Simpan satu halaman tetap', params: z.object({ slug: pageSlugSchema }), body: pageInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      await siteRepository.savePage(db, auth.schoolId, req.params.slug, req.body.title, req.body.body);
      await audit(req, 'site.page.save', 'site_page', req.params.slug);
      return { ok: true as const };
    },
  );

  // --- Berita ----------------------------------------------------------------

  app.get(
    '/admin/site/posts',
    { ...guard, schema: { tags: tag, summary: 'Semua berita dan pengumuman, termasuk draf', response: { 200: z.array(postSummarySchema) } } },
    async (req) => (await siteRepository.listPostsAdmin(db, requireAuth(req).schoolId)).map(postDto),
  );

  app.get(
    '/admin/site/posts/:id',
    { ...guard, schema: { tags: tag, summary: 'Satu berita lengkap', params: idParams, response: { 200: postDetailSchema } } },
    async (req) => {
      const post = await siteRepository.getPostAdmin(db, requireAuth(req).schoolId, req.params.id);
      if (!post) throw new NotFoundError('Berita tidak ditemukan');
      return { ...postDto(post), body: post.body, coverMediaId: post.coverMediaId };
    },
  );

  app.post(
    '/admin/site/posts',
    { ...guard, schema: { tags: tag, summary: 'Buat berita atau pengumuman', body: postInputSchema, response: { 201: z.object({ id: z.uuid(), slug: z.string() }) } } },
    async (req, reply) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.coverMediaId]);
      try {
        const slug = await uniqueSlug(db, 'posts', auth.schoolId, req.body.title);
        const id = await siteRepository.insertPost(db, auth.schoolId, slug, req.body, auth.userId);
        await audit(req, req.body.status === 'published' ? 'site.post.publish' : 'site.post.create', 'post', id);
        return reply.status(201).send({ id, slug });
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError('Judul bentrok, coba ubah sedikit');
        throw err;
      }
    },
  );

  app.put(
    '/admin/site/posts/:id',
    { ...guard, schema: { tags: tag, summary: 'Ubah berita. Status draf menyembunyikannya dari umum.', params: idParams, body: postInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      const current = await siteRepository.getPostAdmin(db, auth.schoolId, req.params.id);
      if (!current) throw new NotFoundError('Berita tidak ditemukan');
      await assertOwnedMedia(auth.schoolId, [req.body.coverMediaId]);
      // Alamat (slug) tetap selama judul tidak berubah, supaya tautan lama tidak putus.
      const slug = current.title === req.body.title ? current.slug : await uniqueSlug(db, 'posts', auth.schoolId, req.body.title, current.id);
      await siteRepository.updatePost(db, auth.schoolId, current.id, slug, req.body);
      await audit(req, req.body.status === 'published' ? 'site.post.publish' : 'site.post.update', 'post', current.id);
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/site/posts/:id',
    { ...guard, schema: { tags: tag, summary: 'Hapus berita', params: idParams, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await siteRepository.deletePost(db, auth.schoolId, req.params.id))) throw new NotFoundError('Berita tidak ditemukan');
      await audit(req, 'site.post.delete', 'post', req.params.id);
      return { ok: true as const };
    },
  );

  // --- Kegiatan dan galeri ---------------------------------------------------

  const albumDetailSchema = albumSummarySchema.extend({ coverMediaId: z.uuid().nullable(), photos: z.array(albumPhotoSchema) });

  app.get(
    '/admin/site/albums',
    { ...guard, schema: { tags: tag, summary: 'Semua album kegiatan, termasuk draf', response: { 200: z.array(albumSummarySchema) } } },
    async (req) => siteRepository.listAlbumsAdmin(db, requireAuth(req).schoolId),
  );

  app.get(
    '/admin/site/albums/:id',
    { ...guard, schema: { tags: tag, summary: 'Satu album beserta fotonya', params: idParams, response: { 200: albumDetailSchema } } },
    async (req) => {
      const album = await siteRepository.getAlbumAdmin(db, requireAuth(req).schoolId, req.params.id);
      if (!album) throw new NotFoundError('Album tidak ditemukan');
      return { ...album, photos: await siteRepository.getAlbumPhotos(db, album.id) };
    },
  );

  app.post(
    '/admin/site/albums',
    { ...guard, schema: { tags: tag, summary: 'Buat album kegiatan', body: albumInputSchema, response: { 201: z.object({ id: z.uuid(), slug: z.string() }) } } },
    async (req, reply) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.coverMediaId]);
      const slug = await uniqueSlug(db, 'albums', auth.schoolId, req.body.title);
      const id = await siteRepository.insertAlbum(db, auth.schoolId, slug, req.body, auth.userId);
      await audit(req, 'site.album.create', 'album', id);
      return reply.status(201).send({ id, slug });
    },
  );

  app.put(
    '/admin/site/albums/:id',
    { ...guard, schema: { tags: tag, summary: 'Ubah data album', params: idParams, body: albumInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      const current = await siteRepository.getAlbumAdmin(db, auth.schoolId, req.params.id);
      if (!current) throw new NotFoundError('Album tidak ditemukan');
      await assertOwnedMedia(auth.schoolId, [req.body.coverMediaId]);
      const slug = current.title === req.body.title ? current.slug : await uniqueSlug(db, 'albums', auth.schoolId, req.body.title, current.id);
      await siteRepository.updateAlbum(db, auth.schoolId, current.id, slug, req.body);
      await audit(req, req.body.status === 'published' ? 'site.album.publish' : 'site.album.update', 'album', current.id);
      return { ok: true as const };
    },
  );

  app.put(
    '/admin/site/albums/:id/photos',
    { ...guard, schema: { tags: tag, summary: 'Ganti seluruh foto album sesuai urutan yang dikirim', params: idParams, body: albumPhotosInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      const album = await siteRepository.getAlbumAdmin(db, auth.schoolId, req.params.id);
      if (!album) throw new NotFoundError('Album tidak ditemukan');
      const ids = req.body.photos.map((p) => p.mediaId);
      if (new Set(ids).size !== ids.length) throw new AppError(400, 'DUPLICATE_PHOTO', 'Satu foto dipakai dua kali di album ini');
      await assertOwnedMedia(auth.schoolId, ids);
      await siteRepository.setAlbumPhotos(db, album.id, req.body.photos);
      await audit(req, 'site.album.photos', 'album', album.id);
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/site/albums/:id',
    { ...guard, schema: { tags: tag, summary: 'Hapus album. Gambarnya tetap ada di daftar gambar.', params: idParams, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await siteRepository.deleteAlbum(db, auth.schoolId, req.params.id))) throw new NotFoundError('Album tidak ditemukan');
      await audit(req, 'site.album.delete', 'album', req.params.id);
      return { ok: true as const };
    },
  );

  // --- Guru dan prestasi -----------------------------------------------------

  app.get(
    '/admin/site/staff',
    { ...guard, schema: { tags: tag, summary: 'Guru dan tenaga kependidikan di website', response: { 200: z.array(staffSchema) } } },
    async (req) => siteRepository.listStaff(db, requireAuth(req).schoolId, false),
  );

  app.post(
    '/admin/site/staff',
    { ...guard, schema: { tags: tag, summary: 'Tambah profil guru', body: staffInputSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (req, reply) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.photoMediaId]);
      const id = await siteRepository.insertStaff(db, auth.schoolId, req.body);
      await audit(req, 'site.staff.create', 'staff', id);
      return reply.status(201).send({ id });
    },
  );

  app.put(
    '/admin/site/staff/:id',
    { ...guard, schema: { tags: tag, summary: 'Ubah profil guru', params: idParams, body: staffInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.photoMediaId]);
      if (!(await siteRepository.updateStaff(db, auth.schoolId, req.params.id, req.body))) throw new NotFoundError('Profil tidak ditemukan');
      await audit(req, 'site.staff.update', 'staff', req.params.id);
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/site/staff/:id',
    { ...guard, schema: { tags: tag, summary: 'Hapus profil guru', params: idParams, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await siteRepository.deleteStaff(db, auth.schoolId, req.params.id))) throw new NotFoundError('Profil tidak ditemukan');
      await audit(req, 'site.staff.delete', 'staff', req.params.id);
      return { ok: true as const };
    },
  );

  app.get(
    '/admin/site/achievements',
    { ...guard, schema: { tags: tag, summary: 'Prestasi sekolah', response: { 200: z.array(achievementSchema) } } },
    async (req) => (await siteRepository.listAchievements(db, requireAuth(req).schoolId, false)).map(achievementDto),
  );

  app.post(
    '/admin/site/achievements',
    { ...guard, schema: { tags: tag, summary: 'Tambah prestasi', body: achievementInputSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (req, reply) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.mediaId]);
      const id = await siteRepository.insertAchievement(db, auth.schoolId, req.body);
      await audit(req, 'site.achievement.create', 'achievement', id);
      return reply.status(201).send({ id });
    },
  );

  app.put(
    '/admin/site/achievements/:id',
    { ...guard, schema: { tags: tag, summary: 'Ubah prestasi', params: idParams, body: achievementInputSchema, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      await assertOwnedMedia(auth.schoolId, [req.body.mediaId]);
      if (!(await siteRepository.updateAchievement(db, auth.schoolId, req.params.id, req.body))) throw new NotFoundError('Prestasi tidak ditemukan');
      await audit(req, 'site.achievement.update', 'achievement', req.params.id);
      return { ok: true as const };
    },
  );

  app.delete(
    '/admin/site/achievements/:id',
    { ...guard, schema: { tags: tag, summary: 'Hapus prestasi', params: idParams, response: { 200: okSchema } } },
    async (req) => {
      const auth = requireAuth(req);
      if (!(await siteRepository.deleteAchievement(db, auth.schoolId, req.params.id))) throw new NotFoundError('Prestasi tidak ditemukan');
      await audit(req, 'site.achievement.delete', 'achievement', req.params.id);
      return { ok: true as const };
    },
  );
};

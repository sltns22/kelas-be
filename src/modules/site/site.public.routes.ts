import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Db } from '../../shared/db.js';
import { NotFoundError } from '../../shared/errors.js';
import {
  achievementDto,
  achievementSchema,
  albumPhotoSchema,
  albumSummarySchema,
  postDto,
  postSummarySchema,
  staffSchema,
} from './site.dto.js';
import { readMedia } from './site.media.js';
import { siteRepository, type SettingsRow } from './site.repository.js';
import { mediaRefSchema, pageSlugSchema, postKindSchema } from './site.schemas.js';

const PUBLIC_RATE = { max: 600, timeWindow: '1 minute' } as const;
const JSON_CACHE = 'public, max-age=60';
const MEDIA_CACHE = 'public, max-age=3600';
const DEFAULT_PAGE_SIZE = 9;
const MAX_PAGE_SIZE = 30;
const HOME_ITEMS = 6;

const schoolParams = z.object({ school: z.string().min(1).max(80) });

/** Hanya yang memang untuk umum. Tanpa id internal pengguna atau data siswa. */
const publicSettingsSchema = z.object({
  tagline: z.string(),
  heroTitle: z.string(),
  heroSubtitle: z.string(),
  heroMedia: mediaRefSchema.nullable(),
  address: z.string(),
  phone: z.string(),
  whatsapp: z.string(),
  email: z.string(),
  mapsUrl: z.string(),
  facebookUrl: z.string(),
  instagramUrl: z.string(),
  youtubeUrl: z.string(),
  ppdbOpen: z.boolean(),
  foundedYear: z.number().int().nullable(),
});

/** Angka agregat untuk beranda. Hanya jumlah; tidak ada nama atau data pribadi. */
const publicStatsSchema = z.object({
  students: z.number().int(),
  staff: z.number().int(),
  achievements: z.number().int(),
  albums: z.number().int(),
  posts: z.number().int(),
});

const schoolSchema = z.object({ name: z.string(), level: z.string(), slug: z.string() });

const pagingQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

const toPublicSettings = (s: SettingsRow) => ({
  tagline: s.tagline,
  heroTitle: s.heroTitle,
  heroSubtitle: s.heroSubtitle,
  heroMedia: s.heroMedia,
  address: s.address,
  phone: s.phone,
  whatsapp: s.whatsapp,
  email: s.email,
  mapsUrl: s.mapsUrl,
  facebookUrl: s.facebookUrl,
  instagramUrl: s.instagramUrl,
  youtubeUrl: s.youtubeUrl,
  ppdbOpen: s.ppdbOpen,
  foundedYear: s.foundedYear,
});

/** Semua rute tanpa login. Hanya konten yang sudah terbit, dengan batas laju dan cache singkat. */
export const sitePublicRoutes: FastifyPluginAsyncZod<{ db: Db; env: Env }> = async (app, { db, env }) => {
  const tag = ['website-publik'];
  const base = { config: { rateLimit: PUBLIC_RATE } };

  async function schoolOr404(slug: string) {
    const school = await siteRepository.findSchoolBySlug(db, slug);
    if (!school) throw new NotFoundError('Sekolah tidak ditemukan');
    return school;
  }

  app.get(
    '/public/schools/:school/home',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Data beranda: pengaturan, berita terbaru, kegiatan terbaru, prestasi, dan angka agregat',
        params: schoolParams,
        response: {
          200: z.object({
            school: schoolSchema,
            settings: publicSettingsSchema,
            posts: z.array(postSummarySchema),
            albums: z.array(albumSummarySchema),
            achievements: z.array(achievementSchema),
            stats: publicStatsSchema,
          }),
        },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const [settings, posts, albums, achievements, stats] = await Promise.all([
        siteRepository.getSettings(db, school.id),
        siteRepository.listPostsPublic(db, school.id, undefined, HOME_ITEMS, 0),
        siteRepository.listAlbumsPublic(db, school.id, HOME_ITEMS, 0),
        siteRepository.listAchievements(db, school.id, true),
        siteRepository.publicStats(db, school.id),
      ]);
      void reply.header('Cache-Control', JSON_CACHE);
      return {
        school: { name: school.name, level: school.level, slug: school.slug },
        settings: toPublicSettings(settings),
        posts: posts.items.map(postDto),
        albums: albums.items,
        achievements: achievements.slice(0, 3).map(achievementDto),
        stats,
      };
    },
  );

  app.get(
    '/public/schools/:school',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Identitas sekolah dan pengaturan website',
        params: schoolParams,
        response: { 200: z.object({ school: schoolSchema, settings: publicSettingsSchema }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      void reply.header('Cache-Control', JSON_CACHE);
      return {
        school: { name: school.name, level: school.level, slug: school.slug },
        settings: toPublicSettings(await siteRepository.getSettings(db, school.id)),
      };
    },
  );

  app.get(
    '/public/schools/:school/pages/:slug',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Halaman tetap: profil, visi dan misi, PPDB',
        params: schoolParams.extend({ slug: pageSlugSchema }),
        response: { 200: z.object({ slug: z.string(), title: z.string(), body: z.string() }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const page = await siteRepository.getPage(db, school.id, req.params.slug);
      void reply.header('Cache-Control', JSON_CACHE);
      return { slug: page.slug, title: page.title, body: page.body };
    },
  );

  app.get(
    '/public/schools/:school/posts',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Berita dan pengumuman yang sudah terbit, terbaru dulu',
        params: schoolParams,
        querystring: pagingQuery.extend({ kind: postKindSchema.optional() }),
        response: { 200: z.object({ items: z.array(postSummarySchema), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const { page, pageSize, kind } = req.query;
      const result = await siteRepository.listPostsPublic(db, school.id, kind, pageSize, (page - 1) * pageSize);
      void reply.header('Cache-Control', JSON_CACHE);
      return { items: result.items.map(postDto), total: result.total, page, pageSize };
    },
  );

  app.get(
    '/public/schools/:school/posts/:slug',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Satu berita yang sudah terbit',
        params: schoolParams.extend({ slug: z.string().min(1).max(80) }),
        response: { 200: postSummarySchema.extend({ body: z.string() }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const post = await siteRepository.getPostPublic(db, school.id, req.params.slug);
      if (!post) throw new NotFoundError('Berita tidak ditemukan');
      void reply.header('Cache-Control', JSON_CACHE);
      return { ...postDto(post), body: post.body };
    },
  );

  app.get(
    '/public/schools/:school/albums',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Album kegiatan yang sudah terbit, terbaru dulu',
        params: schoolParams,
        querystring: pagingQuery,
        response: { 200: z.object({ items: z.array(albumSummarySchema), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const { page, pageSize } = req.query;
      const result = await siteRepository.listAlbumsPublic(db, school.id, pageSize, (page - 1) * pageSize);
      void reply.header('Cache-Control', JSON_CACHE);
      return { items: result.items, total: result.total, page, pageSize };
    },
  );

  app.get(
    '/public/schools/:school/albums/:slug',
    {
      ...base,
      schema: {
        tags: tag,
        summary: 'Satu album kegiatan beserta fotonya',
        params: schoolParams.extend({ slug: z.string().min(1).max(80) }),
        response: { 200: albumSummarySchema.extend({ photos: z.array(albumPhotoSchema) }) },
      },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      const album = await siteRepository.getAlbumPublic(db, school.id, req.params.slug);
      if (!album) throw new NotFoundError('Album tidak ditemukan');
      void reply.header('Cache-Control', JSON_CACHE);
      return { ...album, photos: await siteRepository.getAlbumPhotos(db, album.id) };
    },
  );

  app.get(
    '/public/schools/:school/staff',
    {
      ...base,
      schema: { tags: tag, summary: 'Guru dan tenaga kependidikan yang ditampilkan', params: schoolParams, response: { 200: z.array(staffSchema) } },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      void reply.header('Cache-Control', JSON_CACHE);
      return siteRepository.listStaff(db, school.id, true);
    },
  );

  app.get(
    '/public/schools/:school/achievements',
    {
      ...base,
      schema: { tags: tag, summary: 'Prestasi sekolah yang ditampilkan', params: schoolParams, response: { 200: z.array(achievementSchema) } },
    },
    async (req, reply) => {
      const school = await schoolOr404(req.params.school);
      void reply.header('Cache-Control', JSON_CACHE);
      return (await siteRepository.listAchievements(db, school.id, true)).map(achievementDto);
    },
  );

  /**
   * Isi gambar. Hanya gambar yang dipakai konten terbit yang boleh dilihat umum.
   * Gambar draf dijawab 404 yang sama dengan gambar yang tidak ada.
   */
  app.get(
    '/public/media/:id',
    {
      config: { rateLimit: PUBLIC_RATE },
      schema: { tags: tag, summary: 'Isi gambar untuk umum', params: z.object({ id: z.uuid() }) },
    },
    async (req, reply) => {
      const media = await siteRepository.findMediaAnySchool(db, req.params.id);
      if (!media || !(await siteRepository.isMediaPublic(db, media.id))) throw new NotFoundError('Gambar tidak ditemukan');
      let data: Buffer;
      try {
        data = await readMedia(env.MEDIA_DIR, media.schoolId, media.id, media.mime);
      } catch {
        throw new NotFoundError('Gambar tidak ditemukan');
      }
      return reply
        .header('Content-Type', media.mime)
        .header('Cache-Control', MEDIA_CACHE)
        .header('Cross-Origin-Resource-Policy', 'cross-origin')
        .send(data);
    },
  );
};
